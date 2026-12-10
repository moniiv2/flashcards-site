import * as pdfjsLib from '../../vendor/pdfjs/pdf.min.mjs';
import type { ExtractedPdfData, PdfExtractionProgress, PdfPageText, PdfSection } from '../types.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  '../../vendor/pdfjs/pdf.worker.min.mjs',
  import.meta.url
).href;

export const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB

export function validatePdfFile(file: File | null | undefined): { valid: boolean; error?: string } {
  if (!file) {
    return { valid: false, error: 'Please select a PDF file.' };
  }
  const isPdfType = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdfType) {
    return { valid: false, error: 'Only PDF documents (.pdf) are supported.' };
  }
  if (file.size === 0) {
    return { valid: false, error: 'The selected PDF file is empty.' };
  }
  if (file.size > MAX_PDF_BYTES) {
    return {
      valid: false,
      error: `PDF exceeds the ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB upload limit.`
    };
  }
  return { valid: true };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function resolveOutlineSections(
  pdfDoc: Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>
): Promise<PdfSection[]> {
  const sections: PdfSection[] = [];
  try {
    const outline = await pdfDoc.getOutline();
    if (!Array.isArray(outline)) return sections;
    for (const item of outline.slice(0, 24)) {
      if (!item?.title) continue;
      let pageNumber: number | null = null;
      try {
        let dest = item.dest;
        if (typeof dest === 'string') {
          dest = await pdfDoc.getDestination(dest);
        }
        if (Array.isArray(dest) && dest[0]) {
          const idx = await pdfDoc.getPageIndex(dest[0]);
          pageNumber = idx + 1;
        }
      } catch {
        pageNumber = null;
      }
      sections.push({
        title: item.title.trim(),
        pageNumber
      });
    }
  } catch {
    // PDF may not define an outline
  }
  return sections;
}

export async function extractPdfDocument(
  file: File,
  onProgress: (progress: PdfExtractionProgress) => void = () => {}
): Promise<ExtractedPdfData> {
  const validation = validatePdfFile(file);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  onProgress({ stage: 'reading', percent: 8, message: 'Reading PDF file...' });
  const arrayBuffer = await file.arrayBuffer();
  const dataCopy = new Uint8Array(arrayBuffer.slice(0));

  let pdfDoc: Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;
  try {
    pdfDoc = await pdfjsLib.getDocument({ data: dataCopy }).promise;
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    throw new Error(
      errName === 'PasswordException'
        ? 'This PDF is password-protected. Please unlock it before uploading.'
        : 'Could not open this PDF. The file may be corrupted or unsupported.'
    );
  }

  const pageCount = pdfDoc.numPages;
  const pages: PdfPageText[] = [];
  let totalChars = 0;

  for (let i = 1; i <= pageCount; i++) {
    const page = await pdfDoc.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items.map((item) => item.str || '').filter(Boolean);
    const text = strings.join(' ').replace(/\s+/g, ' ').trim();
    totalChars += text.length;
    pages.push({ pageNumber: i, text });

    const percent = Math.min(92, 12 + Math.round((i / pageCount) * 80));
    onProgress({
      stage: 'extracting',
      percent,
      message: `Extracting text from page ${i} of ${pageCount}...`
    });
  }

  if (totalChars < 30) {
    throw new Error(
      'No selectable text was found in this PDF (it may be a scanned image). Please upload a text-based PDF so Gemini can stay strictly grounded in its content.'
    );
  }

  onProgress({ stage: 'indexing', percent: 96, message: 'Indexing document sections...' });
  const sections = await resolveOutlineSections(pdfDoc);
  onProgress({ stage: 'complete', percent: 100, message: 'PDF ready!' });

  return {
    name: file.name,
    size: file.size,
    pageCount,
    totalChars,
    pages,
    sections,
    fileData: arrayBuffer
  };
}

export async function renderPdfPageToCanvas(
  arrayBuffer: ArrayBuffer | undefined,
  pageNumber: number,
  canvas: HTMLCanvasElement | null,
  maxWidth = 720
): Promise<{ totalPages: number; renderedPage: number } | undefined> {
  if (!arrayBuffer || !canvas) return undefined;
  const pdfDoc = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer.slice(0)) }).promise;
  const safePage = Math.min(Math.max(1, Number(pageNumber) || 1), pdfDoc.numPages);
  const page = await pdfDoc.getPage(safePage);

  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(2, Math.max(0.75, maxWidth / baseViewport.width));
  const viewport = page.getViewport({ scale });

  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return { totalPages: pdfDoc.numPages, renderedPage: safePage };
}

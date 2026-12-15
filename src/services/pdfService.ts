import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import type { ExtractedPdfPage, ExtractedPdfResult } from '../types.ts';

GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_CHUNK_CHARS = 12000;
const BLOB_DB_NAME = 'flashlearn-pdf-blobs';
const BLOB_STORE_NAME = 'files';

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validatePdfFile(file: File): string | null {
  const isPdfType =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdfType) {
    return 'Please select a valid PDF (.pdf) file.';
  }
  if (file.size === 0) {
    return 'This PDF file appears to be empty (0 bytes).';
  }
  if (file.size > MAX_PDF_BYTES) {
    return `PDF is too large (${formatFileSize(file.size)}). Maximum supported size is 25 MB.`;
  }
  return null;
}

export async function extractPdfContent(
  file: File,
  onProgress?: (currentPage: number, totalPages: number) => void
): Promise<{ extracted: ExtractedPdfResult; buffer: ArrayBuffer }> {
  const validationError = validatePdfFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const buffer = await file.arrayBuffer();
  const dataCopy = new Uint8Array(buffer.slice(0));
  const loadingTask = getDocument({ data: dataCopy });
  const pdf = await loadingTask.promise;

  const pageCount = pdf.numPages;
  if (pageCount < 1) {
    throw new Error('This PDF has no readable pages.');
  }

  const pages: ExtractedPdfPage[] = [];
  let totalChars = 0;

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const textContent = await page.getTextContent();
    const parts: string[] = [];

    for (const item of textContent.items) {
      if ('str' in item && typeof item.str === 'string') {
        parts.push(item.str);
      }
    }

    const normalized = parts.join(' ').replace(/\s+/g, ' ').trim();
    totalChars += normalized.length;
    pages.push({ pageNumber, text: normalized });
    onProgress?.(pageNumber, pageCount);
  }

  if (totalChars < 25) {
    throw new Error(
      'No readable text could be extracted from this PDF. It may be a scanned image-only PDF without embedded text.'
    );
  }

  const chunks: ExtractedPdfResult['chunks'] = [];
  let currentText = '';
  let startPage = 1;
  let endPage = 1;

  for (const page of pages) {
    const pageBlock = page.text
      ? `[Page ${page.pageNumber}] ${page.text}`
      : `[Page ${page.pageNumber}] (No extractable text on this page)`;

    if (currentText.length === 0) {
      currentText = pageBlock;
      startPage = page.pageNumber;
      endPage = page.pageNumber;
      continue;
    }

    if (currentText.length + pageBlock.length + 2 > MAX_CHUNK_CHARS) {
      chunks.push({
        chunkIndex: chunks.length,
        startPage,
        endPage,
        text: currentText
      });
      currentText = pageBlock.slice(0, 29000);
      startPage = page.pageNumber;
      endPage = page.pageNumber;
    } else {
      currentText = `${currentText}\n\n${pageBlock}`;
      endPage = page.pageNumber;
    }
  }

  if (currentText.length > 0) {
    chunks.push({
      chunkIndex: chunks.length,
      startPage,
      endPage,
      text: currentText.slice(0, 29000)
    });
  }

  const firstReadable = pages.find((p) => p.text.length > 0)?.text ?? '';
  const summaryExcerpt = firstReadable.slice(0, 280);
  const title = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded PDF';

  return {
    buffer,
    extracted: {
      title,
      fileName: file.name,
      fileSize: file.size,
      pageCount,
      totalChars,
      summaryExcerpt,
      pages,
      chunks
    }
  };
}

function openBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(BLOB_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(BLOB_STORE_NAME)) {
        db.createObjectStore(BLOB_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function cachePdfBlobLocally(docId: string, buffer: ArrayBuffer): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BLOB_STORE_NAME, 'readwrite');
      tx.objectStore(BLOB_STORE_NAME).put(buffer, docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal if IndexedDB quota or private browsing blocks blob caching
  }
}

export async function loadCachedPdfBlob(docId: string): Promise<ArrayBuffer | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openBlobDb();
    return await new Promise<ArrayBuffer | null>((resolve, reject) => {
      const tx = db.transaction(BLOB_STORE_NAME, 'readonly');
      const req = tx.objectStore(BLOB_STORE_NAME).get(docId);
      req.onsuccess = () => {
        resolve(req.result instanceof ArrayBuffer ? req.result : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteCachedPdfBlob(docId: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BLOB_STORE_NAME, 'readwrite');
      tx.objectStore(BLOB_STORE_NAME).delete(docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore local cleanup failure
  }
}

export async function renderPdfPageToCanvas(
  buffer: ArrayBuffer,
  pageNumber: number,
  canvas: HTMLCanvasElement
): Promise<void> {
  const dataCopy = new Uint8Array(buffer.slice(0));
  const pdf = await getDocument({ data: dataCopy }).promise;
  const clampedPage = Math.min(pdf.numPages, Math.max(1, pageNumber));
  const page = await pdf.getPage(clampedPage);
  const viewport = page.getViewport({ scale: 1.25 });
  const context = canvas.getContext('2d');
  if (!context) return;

  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);

  await page.render({
    canvasContext: context,
    viewport,
    canvas
  }).promise;
}

export interface PdfOutlineItem {
  title?: string;
  dest?: unknown;
}

export interface PdfViewport {
  width: number;
  height: number;
}

export interface PdfPageProxy {
  getTextContent(): Promise<{ items: Array<{ str?: string }> }>;
  getViewport(params: { scale: number }): PdfViewport;
  render(params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfViewport;
  }): { promise: Promise<void> };
}

export interface PdfDocumentProxy {
  numPages: number;
  getOutline(): Promise<PdfOutlineItem[] | null>;
  getDestination(dest: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
  getPage(pageNumber: number): Promise<PdfPageProxy>;
}

export const GlobalWorkerOptions: {
  workerSrc: string;
};

export function getDocument(src: { data: Uint8Array }): {
  promise: Promise<PdfDocumentProxy>;
};

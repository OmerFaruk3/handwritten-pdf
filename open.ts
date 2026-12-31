import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

export type { PDFDocumentProxy, PDFPageProxy };

export function setWorker(url: string) {
  pdfjs.GlobalWorkerOptions.workerSrc = url;
}

/** `assets`: cmaps, standard_fonts ve wasm klasörlerini içeren adres, sonunda `/` ile. */
export function openPdf(data: Uint8Array, assets: string): Promise<PDFDocumentProxy> {
  return pdfjs.getDocument({
    data,
    cMapUrl: `${assets}cmaps/`,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    // Font adı yalnızca bununla gelir; sembol tanıma font adına dayanır.
    fontExtraProperties: true,
    // Karakterlerin çizim yolları yalnızca bununla gelir.
    disableFontFace: true,
    verbosity: 0,
  }).promise;
}

/** Sayfayı tuvale çizer; dönen işlev yarım kalan çizimi durdurur. */
export function renderPage(page: PDFPageProxy, canvas: HTMLCanvasElement, width: number): () => void {
  const scale = width / page.getViewport({ scale: 1 }).width;
  const viewport = page.getViewport({ scale: scale * (window.devicePixelRatio || 1) });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const task = page.render({ canvas, viewport });
  task.promise.catch((error: Error) => {
    if (error.name !== 'RenderingCancelledException') console.error(error);
  });
  return () => task.cancel();
}

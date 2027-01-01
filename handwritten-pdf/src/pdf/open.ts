import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { Box } from '../scene/geometry.ts';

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

/** Sayfanın bir parçasını, zemini saydam olarak yeni bir tuvale çizer. `scale`: bir puntonun kaç nokta olduğu. */
export function renderPart(page: PDFPageProxy, from: Box, scale: number): { canvas: HTMLCanvasElement; done: Promise<void>; cancel: () => void } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((from.x1 - from.x0) * scale));
  canvas.height = Math.max(1, Math.ceil((from.y1 - from.y0) * scale));
  // pdf.js tuvali saydamlıksız açar, zemin siyah kalır; önce biz açarsak bizimki geçerli olur.
  canvas.getContext('2d');
  const viewport = page.getViewport({ scale, offsetX: -from.x0 * scale, offsetY: -from.y0 * scale });
  const task = page.render({ canvas, viewport, background: 'rgba(0,0,0,0)' });
  return { canvas, done: task.promise, cancel: () => task.cancel() };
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

import type { PDFPageProxy } from '../pdf/open.ts';
import { centerX, centerY } from '../scene/geometry.ts';
import type { Scene } from '../scene/merge.ts';
import type { Color } from './image.ts';
import type { Piece } from './read.ts';
import type { Written } from './scene.ts';

/** Modellerin alıştığı çözünürlük. */
const DPI = 200;
/** Okunan görüntüde bir nokta kaç punto? */
export const POINT = 72 / DPI;

/**
 * Sayfa bir resimden mi ibaret? Dergi siteleri taranmış sayfanın kenarına yazı basar; onlar sayılmaz.
 * Harfleri çizgiye dönüştürülmüş PDF'ler de buraya düşer: içlerinde okunacak yazı yoktur ama sayfa doludur.
 */
export function isScanned({ width, height, glyphs, graphics }: Scene): boolean {
  const inside = glyphs.filter((g) => {
    const [x, y] = [centerX(g.box) / width, centerY(g.box) / height];
    return x > 0.08 && x < 0.92 && y > 0.08 && y < 0.92;
  });
  if (inside.length >= 10) return false;
  // Bazı tarayıcılar sayfayı şeritlere böler; kaplanan alan birlikte ölçülür.
  const N = 40;
  let covered = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const [x, y] = [((i + 0.5) / N) * width, ((j + 0.5) / N) * height];
      if (graphics.some(({ box }) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1)) covered++;
    }
  }
  return covered > 0.4 * N * N;
}

/** Bazı tarayıcılar noktayı punto sanıp dev sayfa yazar; öylesi A4 boyuna çekilir. */
function shrink(width: number, height: number): number {
  const long = Math.max(width, height);
  return long > 1300 || long < 300 ? 842 / long : 1;
}

export type MakeCanvas = (width: number, height: number) => HTMLCanvasElement;

/** Sayfayı okunacak çözünürlükte çizer. */
export async function pageImage(page: PDFPageProxy, makeCanvas: MakeCanvas): Promise<Color> {
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: shrink(size.width, size.height) / POINT });
  const [width, height] = [Math.round(viewport.width), Math.round(viewport.height)];
  const canvas = makeCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  await page.render({ canvas, viewport }).promise;
  const { data } = context.getImageData(0, 0, width, height);
  canvas.width = canvas.height = 0;
  return { width, height, data };
}

/** Kullanıcının bakması gereken parça: yazılamadı ya da yanlış okunmuş olabilir. */
export const isDoubtful = (piece: Piece, written: Written | null) => piece.verdict === null && (written === null || written.doubt);

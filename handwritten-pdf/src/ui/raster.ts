import { writePage, writeSheet, type Doc, type DocPage } from '../document';
import type { Hand, Placed } from '../hand/write';
import type { Clip, NotebookPage } from '../notebook/layout';
import { PAPER, paperLines, type Paper } from '../notebook/paper';
import { renderPart } from '../pdf/open';
import type { PageImage } from '../pdf/export';
import { addInk } from './ink-view';
import { GROW, paperTexture, poseOf } from './texture';

/** İyi bir tarayıcının sıklığı: inçte 200 nokta. */
const SCALE = 200 / 72;
/** Telefon tarayıcıları daha büyük tuvali açamaz. */
const MOST = 12e6;

interface Picture {
  number: number;
  width: number;
  height: number;
  /** Yazının altındakiler: basılı kalan şekiller. */
  under: { page: DocPage; clip: Pick<Clip, 'from' | 'x' | 'y' | 'scale'> }[];
  lines: ReturnType<typeof paperLines>;
  placed: Placed[];
}

/** İndirilecek sayfalar; el yazısı, sayfa resmi yapılırken yazılır. */
export const pagePictures = (doc: Doc, hand: Hand): (() => Picture)[] =>
  doc.pages.map((page) => () => {
    const { width, height } = page.scene;
    return { number: page.number, width, height, lines: [], under: [{ page, clip: { from: { x0: 0, y0: 0, x1: width, y1: height }, x: 0, y: 0, scale: 1 } }], placed: writePage(page, hand) };
  });

export const sheetPictures = (doc: Doc, sheets: NotebookPage[], paper: Paper, hand: Hand): (() => Picture)[] =>
  sheets.map((sheet) => () => ({
    number: sheet.number,
    width: PAPER.width,
    height: PAPER.height,
    lines: paperLines(paper),
    under: sheet.clips.map((clip) => ({ page: doc.pages[clip.page]!, clip })),
    placed: writeSheet(sheet, hand),
  }));

/** Sayfanın JPEG resmi. `aged`: taranmış kâğıt gibi. */
export async function drawPicture({ number, width, height, under, lines, placed }: Picture, aged: boolean): Promise<PageImage> {
  const scale = Math.min(SCALE, Math.sqrt(MOST / (width * height)));
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
  const blank = () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, w, h);
    return { canvas, context };
  };
  let { canvas, context } = blank();
  for (const { box, color } of lines) {
    context.fillStyle = color;
    context.fillRect(box.x0 * scale, box.y0 * scale, (box.x1 - box.x0) * scale, (box.y1 - box.y0) * scale);
  }
  for (const { page, clip } of under) {
    const part = renderPart(page.background, clip.from, clip.scale * scale);
    await part.done;
    context.drawImage(part.canvas, clip.x * scale, clip.y * scale);
    free(part.canvas);
  }
  addInk(context, placed, scale);
  if (aged) {
    const flat = canvas;
    ({ canvas, context } = blank());
    const { tilt, mirrored } = poseOf(number);
    context.translate(w / 2, h / 2);
    context.rotate(tilt);
    context.scale(GROW, GROW);
    context.drawImage(flat, -w / 2, -h / 2);
    free(flat);
    context.setTransform(mirrored ? -1 : 1, 0, 0, 1, mirrored ? w : 0, 0);
    context.drawImage(paperTexture(), 0, 0, w, h);
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  free(canvas);
  if (!blob) throw new Error(`Sayfa ${number} resme çevrilemedi`);
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width, height };
}

/** Safari tuvalin belleğini ancak küçültülünce geri verir. */
function free(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0;
}

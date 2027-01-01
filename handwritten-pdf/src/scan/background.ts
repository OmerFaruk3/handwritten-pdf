import { PDFDict, PDFDocument, PDFName, type PDFRef } from '@cantoo/pdf-lib';
import type { Gray } from '../paper/image.ts';
import { num } from '../pdf/export.ts';
import type { Color } from './image.ts';
import type { ReadPage } from './read.ts';
import type { Written } from './scene.ts';

const name = (key: string) => PDFName.of(key);

/**
 * Okunan sayfanın el yazısı altına gelecek hâli: bembeyaz kâğıt, şekiller ve yazıya çevrilemeyen yerler.
 * Taranmış resim dosyaya girmez; böylece eski yazı altta kalmaz ve dosya küçülür.
 */
export async function makeBackground(page: ReadPage, written: Map<number, Written | null>, scale: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const [width, height] = [page.width * scale, page.height * scale];
  const sheet = doc.addPage([width, height]);
  const objects = PDFDict.withContext(context);
  const out: string[] = [];
  const put = (image: PDFRef, x: number, y: number, w: number, h: number) => {
    const key = `R${out.length}`;
    objects.set(name(key), image);
    const [a, d, e, f] = [w * scale, h * scale, x * scale, height - (y + h) * scale].map((v) => num(v, 3));
    out.push(`q ${a} 0 0 ${d} ${e} ${f} cm /${key} Do Q`);
  };
  const plane = (data: Uint8Array, w: number, h: number, space: string, mask?: PDFRef) =>
    context.register(
      context.flateStream(data, { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, BitsPerComponent: 8, ColorSpace: space, ...(mask && { SMask: mask }) }),
    );
  for (const { box, image } of page.figures) {
    const { rgb, alpha } = clear(image);
    put(plane(rgb, image.width, image.height, 'DeviceRGB', plane(alpha, image.width, image.height, 'DeviceGray')), Math.floor(box.x0), Math.floor(box.y0), image.width, image.height);
  }
  const black = new Uint8Array(1);
  for (const piece of page.pieces) {
    if (piece.verdict === 'gone' || written.get(piece.id)) continue;
    const { width: w, height: h } = piece.image;
    put(plane(black, 1, 1, 'DeviceGray', plane(ink(piece.image), w, h, 'DeviceGray')), Math.floor(piece.box.x0), Math.floor(piece.box.y0), w, h);
  }
  sheet.node.set(name('Resources'), context.obj({ XObject: objects }));
  sheet.node.set(name('Contents'), context.register(context.flateStream(out.join('\n'))));
  return doc.save({ addDefaultPage: false });
}

const ink = ({ data }: Gray) => data.map((v) => 255 - v);

/** Resmin beyazını saydam yapar: defter çizgileri şeklin boş yerlerinde görünür. Beyaz kâğıtta görüntü aynı kalır. */
function clear({ data, width, height }: Color): { rgb: Uint8Array; alpha: Uint8Array } {
  const n = width * height;
  const rgb = new Uint8Array(n * 3);
  const alpha = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const least = Math.min(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!);
    const cover = Math.min(1, (255 - least) / 60);
    alpha[i] = Math.round(cover * 255);
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = cover > 0 ? Math.max(0, 255 - (255 - data[i * 4 + c]!) / cover) : 255;
  }
  return { rgb, alpha };
}

/** Yeni belge kurar: sayıyla verilen sayfalar `data` içinden alınır, öbürleri tek sayfalık PDF olarak verilmiştir. */
export async function replacePages(data: Uint8Array, pages: (number | Uint8Array)[]): Promise<Uint8Array> {
  const source = await PDFDocument.load(data, { updateMetadata: false });
  const doc = await PDFDocument.create();
  // Eski belgenin sayfaları tek seferde alınır ki ortak fontları ve resimleri çoğalmasın.
  const kept = pages.filter((p) => typeof p === 'number');
  const old = await doc.copyPages(source, kept);
  for (const page of pages) doc.addPage(typeof page === 'number' ? old.shift()! : (await doc.copyPages(await PDFDocument.load(page, { updateMetadata: false }), [0]))[0]!);
  return doc.save({ addDefaultPage: false, updateFieldAppearances: false });
}

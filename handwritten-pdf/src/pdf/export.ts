import { PDFDict, PDFDocument, PDFName, type PDFPage, type PDFRef } from '@cantoo/pdf-lib';
import { Draw, type Matrix } from '../scene/geometry.ts';
import type { Placed, Stamp } from '../hand/write.ts';
import type { Clip } from '../notebook/layout.ts';
import { PAPER, paperLines, type Paper } from '../notebook/paper.ts';

export interface HandPage {
  /** PDF koordinatlarını sayfanın görünen koordinatlarına taşıyan dönüşüm. */
  transform: Matrix;
  placed: Placed[];
}

export interface SheetPage {
  placed: Placed[];
  /** Yazının altına konacak, kaynak PDF'ten kırpılmış şekiller. */
  clips: Clip[];
}

const name = (key: string) => PDFName.of(key);
/** Yazı boyu. 1 olursa Firefox harfin boyunu fontun en uzun parantezinden hesaplar ve satır sonlarını kaçırır. */
const SIZE = 10;
/** Bir fonttaki en çok harf çeşidi. */
const FONT_SIZE = 250;

/**
 * El yazısını, yazısı silinmiş PDF'in üstüne yazar. Harf çeşitleri fonta dönüştürülür:
 * dosya küçük kalır, yazı büyütünce bozulmaz, aranabilir ve kopyalanabilir.
 */
export async function writePdf(background: Uint8Array, pages: HandPage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(background, { updateMetadata: false });
  const ink = inkWriter(doc);
  doc.getPages().forEach((page, i) => {
    const content = pages[i];
    if (content) ink.add(page, content.placed, invert(content.transform), '');
  });
  ink.finish();
  return doc.save({ addDefaultPage: false, updateFieldAppearances: false });
}

/** Defter sayfaları: kâğıdın çizgileri, kaynak PDF'ten kırpılan şekiller ve üstlerinde el yazısı. */
export async function writeNotebook(background: Uint8Array, transforms: Matrix[], sheets: SheetPage[], paper: Paper): Promise<Uint8Array> {
  const source = await PDFDocument.load(background, { updateMetadata: false });
  const doc = await PDFDocument.create();
  const { context } = doc;
  const pages = source.getPages();
  const used = [...new Set(sheets.flatMap((s) => s.clips.map((c) => c.page)))];
  const forms = new Map<number, PDFRef>();
  for (const n of used) {
    const { x, y, width, height } = pages[n]!.getMediaBox();
    const form = await doc.embedPage(pages[n]!, { left: x, bottom: y, right: x + width, top: y + height }, [1, 0, 0, 1, 0, 0]);
    await form.embed();
    forms.set(n, form.ref);
  }
  const lines = paperLines(paper).map(({ box, color }) => `${rgb(color)} rg ${[box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0].map((v) => num(v, 2)).join(' ')} re f`);
  const ruled = context.register(context.flateStream(lines.join('\n'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, PAPER.width, PAPER.height] }));
  const ink = inkWriter(doc);
  for (const { placed, clips } of sheets) {
    const page = doc.addPage([PAPER.width, PAPER.height]);
    const objects = PDFDict.withContext(context);
    objects.set(name('Kagit'), ruled);
    const before = ['/Kagit Do'];
    for (const { page: n, from, x, y, scale } of clips) {
      objects.set(name(`S${n}`), forms.get(n)!);
      const area = [x, y, (from.x1 - from.x0) * scale, (from.y1 - from.y0) * scale].map((v) => num(v, 2)).join(' ');
      const move = [scale, 0, 0, scale, x - from.x0 * scale, y - from.y0 * scale].map((v) => num(v, 5)).join(' ');
      before.push(`q ${area} re W n ${move} cm ${transforms[n]!.map((v) => num(v, 5)).join(' ')} cm /S${n} Do Q`);
    }
    page.node.set(name('Resources'), context.obj({ XObject: objects }));
    ink.add(page, placed, [1, 0, 0, -1, 0, PAPER.height], before.join('\n'));
  }
  ink.finish();
  return doc.save({ addDefaultPage: false, updateFieldAppearances: false });
}

/** Resme çevrilmiş sayfa; eni ve boyu punto. */
export interface PageImage {
  jpeg: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

/** Her sayfası tek resim olan PDF: taranmış defter gibi. */
export async function writeImages(pages: PageImage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const { jpeg, width, height } of pages) doc.addPage([width, height]).drawImage(await doc.embedJpg(jpeg), { x: 0, y: 0, width, height });
  return doc.save({ addDefaultPage: false });
}

/** Harf çeşitlerini belge boyunca ortak fontlarda toplar ve sayfalara yazar. */
function inkWriter(doc: PDFDocument) {
  const { context } = doc;
  const slots = new Map<Stamp, { font: number; code: number }>();
  const stamps: Stamp[] = [];
  const pending: { page: PDFPage; fonts: Set<number> }[] = [];
  const slot = (stamp: Stamp) => {
    let found = slots.get(stamp);
    if (!found) {
      found = { font: Math.floor(stamps.length / FONT_SIZE), code: (stamps.length % FONT_SIZE) + 1 };
      slots.set(stamp, found);
      stamps.push(stamp);
    }
    return found;
  };
  return {
    /** `matrix`: yazının koordinatlarından PDF koordinatlarına dönüşüm. `before`: yazının altına gelecek komutlar. */
    add(page: PDFPage, placed: Placed[], matrix: Matrix, before: string) {
      const fonts = new Set<number>();
      const out: string[] = ['q', `${matrix.map((v) => num(v, 5)).join(' ')} cm`, before];
      let color = '';
      let font = -1;
      let inText = false;
      for (const item of placed) {
        if (item.color !== color) {
          color = item.color;
          out.push(`${rgb(color)} rg`);
        }
        if (item.stamp) {
          const { font: f, code } = slot(item.stamp);
          if (!inText) out.push('BT');
          inText = true;
          if (f !== font) {
            font = f;
            fonts.add(f);
            out.push(`/EY${f} ${SIZE} Tf`);
          }
          const [a, b, c, d, e, g] = item.matrix;
          out.push(`${[a, b, -c, -d].map((v) => num(v / SIZE, 4)).join(' ')} ${num(e, 2)} ${num(g, 2)} Tm <${hex(code, 2)}> Tj`);
        } else {
          if (inText) out.push('ET');
          inText = false;
          out.push(pathCommands(item.path, 1, 1, 2), 'f');
        }
      }
      if (inText) out.push('ET');
      out.push('Q');
      page.node.addContentStream(context.register(context.flateStream(out.join('\n'))));
      pending.push({ page, fonts });
    },
    /** Bütün sayfalar yazıldıktan sonra fontları kurar ve sayfalara bağlar. */
    finish() {
      const fonts: PDFRef[] = [];
      for (let i = 0; i < stamps.length; i += FONT_SIZE) fonts.push(buildFont(doc, stamps.slice(i, i + FONT_SIZE)));
      for (const { page, fonts: used } of pending) {
        const own = (page.node.Resources() ?? context.obj({})).clone(context);
        const dict = PDFDict.withContext(context);
        for (const f of used) dict.set(name(`EY${f}`), fonts[f]!);
        own.set(name('Font'), dict);
        page.node.set(name('Resources'), own);
      }
    },
  };
}

function buildFont(doc: PDFDocument, stamps: Stamp[]): PDFRef {
  const { context } = doc;
  const procs = PDFDict.withContext(context);
  const all = { x0: 0, y0: 0, x1: 0, y1: 0 };
  const widths: number[] = [];
  stamps.forEach((stamp, i) => {
    const { x0, y0, x1, y1 } = stamp.box;
    const box = [x0, -y1, x1, -y0].map((v) => Math.round(v * 1000)) as [number, number, number, number];
    all.x0 = Math.min(all.x0, box[0]);
    all.y0 = Math.min(all.y0, box[1]);
    all.x1 = Math.max(all.x1, box[2]);
    all.y1 = Math.max(all.y1, box[3]);
    // Harf aralığı genişliğe dahildir; yoksa kopyalanan metinde kelimeler bölünür.
    widths.push(Math.max(0, box[2]) + 90);
    // d1: rengi sayfa belirler, harf yalnızca biçimdir.
    const body = `${widths[i]} 0 ${box.join(' ')} d1\n${pathCommands(stamp.path, 1000, -1000, 0)}\nf`;
    procs.set(name(`g${i + 1}`), context.register(context.flateStream(body)));
  });
  const map = stamps.map((s, i) => `<${hex(i + 1, 2)}> <${utf16(s.sym)}>`);
  const lists: string[] = [];
  for (let i = 0; i < map.length; i += 100) {
    const part = map.slice(i, i + 100);
    lists.push(`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar`);
  }
  const toUnicode = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /ElYazisi def /CMapType 2 def
1 begincodespacerange <00> <FF> endcodespacerange
${lists.join('\n')}
endcmap CMapName currentdict /CMap defineresource pop end end`;
  const font = context.obj({
    Type: 'Font',
    Subtype: 'Type3',
    FontBBox: [all.x0, all.y0, all.x1, all.y1],
    FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    FirstChar: 1,
    LastChar: stamps.length,
    Widths: widths,
    Encoding: { Type: 'Encoding', Differences: [1, ...stamps.map((_, i) => `g${i + 1}`)] },
    Resources: {},
  }) as PDFDict;
  font.set(name('CharProcs'), procs);
  font.set(name('ToUnicode'), context.register(context.flateStream(toUnicode)));
  font.set(name('Name'), name('ElYazisi'));
  return context.register(font);
}

/** Yolu PDF komutlarına çevirir. İkinci derece eğriler PDF'te olmadığı için üçüncü dereceye yükseltilir. */
export function pathCommands(path: number[], sx: number, sy: number, digits: number): string {
  const out: string[] = [];
  let px = 0;
  let py = 0;
  const p = (x: number, y: number) => `${num(x * sx, digits)} ${num(y * sy, digits)}`;
  for (let i = 0; i < path.length; ) {
    const op = path[i++];
    if (op === Draw.Close) {
      out.push('h');
      continue;
    }
    if (op === Draw.Move || op === Draw.Line) {
      [px, py] = [path[i]!, path[i + 1]!];
      i += 2;
      out.push(`${p(px, py)} ${op === Draw.Move ? 'm' : 'l'}`);
    } else if (op === Draw.Quadratic) {
      const [cx, cy, x, y] = [path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!];
      i += 4;
      out.push(`${p(px + (2 / 3) * (cx - px), py + (2 / 3) * (cy - py))} ${p(x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y))} ${p(x, y)} c`);
      [px, py] = [x, y];
    } else {
      const c = path.slice(i, i + 6);
      i += 6;
      out.push(`${p(c[0]!, c[1]!)} ${p(c[2]!, c[3]!)} ${p(c[4]!, c[5]!)} c`);
      [px, py] = [c[4]!, c[5]!];
    }
  }
  return out.join('\n');
}

export const num = (v: number, digits: number) => String(Number(v.toFixed(digits)) || 0);
const hex = (v: number, size: number) => v.toString(16).padStart(size, '0');
const utf16 = (text: string) => Array.from({ length: text.length }, (_, i) => hex(text.charCodeAt(i), 4)).join('');
const rgb = (color: string) => [1, 3, 5].map((i) => num(parseInt(color.slice(i, i + 2), 16) / 255, 3)).join(' ');

function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const k = a * d - b * c;
  return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
}

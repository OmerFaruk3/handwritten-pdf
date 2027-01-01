import { PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib';
import { encodeQR } from 'qr';
import { reader } from '../hand/alphabet.ts';
import { drawingBox, inkPath, type Drawing } from '../hand/ink.ts';
import { transformPath } from '../hand/write.ts';
import { num, pathCommands } from '../pdf/export.ts';
import type { Matrix } from '../scene/geometry.ts';
import type { Entry } from '../scene/inventory.ts';
import { isLined, wanted } from '../ui/letters.ts';
import { CELL, cellsOf, CODE, CORNERS, EM, encodeSheet, LABEL, MARKER, PAGE, type Sheet } from './layout.ts';

export interface TemplateTexts {
  title: string;
  steps: string[];
  page: (n: number, total: number) => string;
  /** Birbirine benzeyen semboller için kısa açıklama. */
  names: Record<string, string>;
}

const PT = 72 / 25.4;
/** Basit harfler okunaklı bir kitap fontuyla gösterilir; font her PDF okuyucuda hazır bulunur. */
const PLAIN = /^[\w.,;:!?"()[\]{}+/<>=#%&*]$/;

/** Doldurulacak şablonu üretir. `printed`: açık PDF'teki sembollerin basılı biçimleri. */
export async function makeTemplate(sheets: Sheet[], printed: ReadonlyMap<string, Entry['sample']>, t: TemplateTexts): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(t.title);
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const ready = reader({});
  /** Harflerin satırdaki yerleri, em. */
  const spread = (text: string) => {
    let width = 0;
    const letters: { sample: Drawing; at: number }[] = [];
    for (const char of text) {
      const sample = ready(char)?.samples[0];
      if (!sample) {
        width += 0.32;
        continue;
      }
      const box = drawingBox(sample);
      letters.push({ sample, at: width - box.x0 });
      width += box.x1 - box.x0 + 0.13;
    }
    return { letters, width };
  };
  const widthOf = (text: string) => spread(text).width;

  for (const sheet of sheets) {
    const page = doc.addPage([PAGE.width * PT, PAGE.height * PT]);
    page.node.setFontDictionary(PDFName.of('F1'), font.ref);
    // Bundan sonra birim milimetre, y aşağı doğru.
    const out: string[] = [`q ${num(PT, 5)} 0 0 ${num(-PT, 5)} 0 ${num(PAGE.height * PT, 3)} cm 0 g 0 G`];
    const rect = (x: number, y: number, w: number, h: number) => `${num(x, 3)} ${num(y, 3)} ${num(w, 3)} ${num(h, 3)} re`;
    const line = (x0: number, y0: number, x1: number, y1: number) => `${num(x0, 3)} ${num(y0, 3)} m ${num(x1, 3)} ${num(y1, 3)} l S`;
    const draw = (path: number[], matrix: Matrix) => out.push(pathCommands(transformPath(path, matrix), 1, 1, 3), 'f');

    /** Açıklamalar hazır el yazısıyla yazılır; Türkçe harfler için dosyaya font gömmek gerekmez. */
    const write = (text: string, x: number, y: number, size: number, pen = 0.07) => {
      for (const { sample, at } of spread(text).letters) draw(inkPath(sample, pen), [size, 0, 0, size, x + at * size, y]);
    };

    for (const [x, y] of CORNERS) {
      const square = (size: number) => rect(x - size / 2, y - size / 2, size, size);
      out.push(square(MARKER.outer), square(MARKER.inner), 'f*', square(MARKER.core), 'f');
    }
    // Kütüphane en az bir birim boş kenar bırakır; kâğıtta çevresi zaten boş.
    const code = encodeQR(encodeSheet(sheet), 'raw', { ecc: 'low', border: 1 })
      .slice(1, -1)
      .map((row) => row.slice(1, -1));
    const unit = CODE.size / code.length;
    code.forEach((row, y) => row.forEach((on, x) => on && out.push(rect(CODE.x + x * unit, CODE.y + y * unit, unit + 0.01, unit + 0.01))));
    out.push('f');

    write(t.title, 24, 15, 6, 0.09);
    t.steps.forEach((step, i) => write(step, 24, 21.5 + i * 4.6, 3.3));
    write(t.page(sheet.page, sheet.total), 95, 284, 3.3);

    const cells = cellsOf(sheet.symbols);
    for (const { sym, sample, x, y } of cells) {
      if (isLined(sym)) {
        // Fotoğrafta mürekkepten ayrılabilmesi için açık gri ve ince.
        const base = y + CELL.baseline;
        out.push('0.72 G 0.2 w', line(x, base, x + CELL.width, base));
        out.push('0.85 G 0.15 w [1 1] 0 d', line(x, base - 0.45 * EM, x + CELL.width, base - 0.45 * EM), '[] 0 d');
      }
      out.push('0.4 G 0.25 w', rect(x, y, CELL.width, CELL.height), 'S 0 G');
      if (sample > 0) continue;

      const [left, base] = [x + 0.8, y - 1.3];
      let end = left;
      const shape = ready(sym)?.samples[0];
      const outline = printed.get(sym);
      if (PLAIN.test(sym)) {
        const code = sym.charCodeAt(0).toString(16).padStart(2, '0');
        out.push(`BT /F1 4.6 Tf 1 0 0 -1 ${num(left, 3)} ${num(base, 3)} Tm <${code}> Tj ET`);
        end += font.widthOfTextAtSize(sym, 4.6);
      } else if (outline && outline.outline.length > 0) {
        const size = 4.2 / outline.size;
        const { x0, y0, y1 } = outline.box;
        const x1 = outline.barFrom ?? outline.box.x1;
        // Uzayan işaretler etiket şeridine sığacak kadar küçültülür.
        const scale = Math.min(size, (LABEL - 1.4) / (y1 - y0), 8 / (x1 - x0));
        const drop = scale < size || !isLined(sym) ? base + 0.3 - y1 * scale : base - outline.origin[1] * scale;
        for (const { path, matrix } of outline.outline) {
          const m: Matrix = [matrix[0] * scale, matrix[1] * scale, matrix[2] * scale, matrix[3] * scale, matrix[4] * scale + left - x0 * scale, matrix[5] * scale + drop];
          draw(Array.from(path), m);
        }
        end += (x1 - x0) * scale;
      } else if (shape) {
        end += label(shape, left, base, draw);
      }
      const name = t.names[sym];
      // Açıklama yandaki sembolün etiketine taşmaz.
      if (name) write(name, end + 0.8, base, Math.min(2.5, (x + wanted(sym) * CELL.width - end - 1.4) / widthOf(name)), 0.08);
    }
    out.push('Q');
    page.node.addContentStream(doc.context.register(doc.context.flateStream(out.join('\n'))));
  }
  return doc.save();
}

/** Hazır çizimi etiket şeridine sığdırır, genişliğini döner. */
function label(shape: Drawing, x: number, base: number, draw: (path: number[], matrix: Matrix) => void): number {
  const box = drawingBox(shape);
  const size = Math.min(4.4, (LABEL - 1.6) / Math.max(box.y1 - box.y0, 0.01), 8 / Math.max(box.x1 - box.x0, 0.01));
  // Taban çizgisinin altına inen işaretler yukarı alınır ki kutuya değmesin.
  const y = base - Math.max(0, box.y1 * size - 0.6);
  draw(inkPath(shape, 0.27 / size), [size, 0, 0, size, x - box.x0 * size, y]);
  return (box.x1 - box.x0) * size;
}

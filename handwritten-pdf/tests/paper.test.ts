import { beforeAll, describe, expect, test } from 'vitest';
import { reader } from '../src/hand/alphabet.ts';
import { densify, drawingBox, mapDrawing, type Drawing } from '../src/hand/ink.ts';
import { texts } from '../src/i18n.ts';
import { toGray } from '../src/paper/image.ts';
import { cellsOf, decodeSheet, encodeSheet, sheetsOf, STANDARD } from '../src/paper/layout.ts';
import { readSheet, type Reading } from '../src/paper/read.ts';
import { makeTemplate } from '../src/paper/template.ts';
import { trace } from '../src/paper/trace.ts';
import { SHEET } from '../src/ui/letters.ts';
import { fill, FLAT, PHONE, photograph, type Shot } from './photo.ts';

const ready = reader({});
/** Kutuya yazılan harf: hazır çizimin eğilmiş ve ortalanmış hâli. */
function written(sym: string): Drawing {
  const drawing = ready(sym)!.samples[0]!;
  const box = drawingBox(drawing);
  const scale = Math.min(0.85, 0.9 / (box.x1 - box.x0));
  return mapDrawing(drawing, (x, y) => [0.63 + (x - (box.x0 + box.x1) / 2) * scale - 0.12 * (y + 0.3), y * scale]);
}

/** İki çizimin birbirine en uzak yeri, em. */
function distance(a: Drawing, b: Drawing): number {
  const points = (d: Drawing) =>
    d.flatMap((stroke) => {
      const dense = densify(stroke, 0.02);
      return Array.from({ length: dense.length / 3 }, (_, i) => [dense[3 * i]!, dense[3 * i + 1]!] as const);
    });
  const far = (from: ReturnType<typeof points>, to: ReturnType<typeof points>) =>
    Math.max(...from.map(([x, y]) => Math.min(...to.map(([u, v]) => Math.hypot(x - u, y - v)))));
  const [p, q] = [points(a), points(b)];
  return Math.max(far(p, q), far(q, p));
}

describe('şablon', () => {
  test('sayfa kendi içeriğini taşır', () => {
    expect(STANDARD).toHaveLength(2);
    expect(STANDARD.flatMap((s) => s.symbols)).toEqual(SHEET);
    const own = sheetsOf([...SHEET, '𝒞', '⃗']);
    expect(own.length).toBeGreaterThan(1);
    for (const sheet of [...STANDARD, ...own]) expect(decodeSheet(encodeSheet(sheet))).toEqual(sheet);
    expect(decodeSheet('https://example.com')).toBeNull();
  });

  test('kutular üst üste binmez, bir harfin kutuları yan yana kalır', () => {
    for (const sheet of STANDARD) {
      const cells = cellsOf(sheet.symbols);
      expect(new Set(cells.map((c) => `${c.x},${c.y}`)).size).toBe(cells.length);
      for (const cell of cells) expect(cells.find((c) => c.sym === cell.sym)!.y).toBe(cell.y);
    }
  });

  test('basılmış şablonların düzeni değişmez', () => {
    // Bu değerler değişirse eski şablonlar okunamaz: `layout.ts` içindeki açıklamalara bak.
    expect(STANDARD.map((s) => s.symbols.join(''))).toMatchInlineSnapshot(`
      [
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ01234567",
        "89.,;?!’"(-/˘¨¸+−×√∑∫∂∞<→∈∪[{αβγδεθλμπσφωζηκνξρτχψϵϕΓΔΛΞΠΦΨΩ∇○⊂∧∼∝⇒⇔↔|•∗ℓ′&□",
      ]
    `);
    const cells = cellsOf([...'a∑bcdeα']);
    expect(cells.map((c) => `${c.sym}${Math.round(c.x * 10)},${Math.round(c.y * 10)}`)).toMatchInlineSnapshot(`
      [
        "a105,465",
        "a231,465",
        "a357,465",
        "∑483,465",
        "b609,465",
        "b735,465",
        "b861,465",
        "c987,465",
        "c1113,465",
        "c1239,465",
        "d1365,465",
        "d1491,465",
        "d1617,465",
        "e105,656",
        "e231,656",
        "e357,656",
        "α483,656",
      ]
    `);
  });
});

describe('fotoğraf', () => {
  const sheet = STANDARD[1]!;
  let pdf: Uint8Array;
  beforeAll(async () => {
    pdf = await makeTemplate(STANDARD, new Map(), texts.tr.paper.sheetTexts);
  });
  const cells = cellsOf(sheet.symbols);
  /** Her beşinci kutu boş bırakılır. */
  const filled = cells.filter((_, i) => i % 5 !== 4);
  const shoot = async (shot: Shot): Promise<Reading> => {
    const page = await fill(pdf, sheet, (sym, sample) => (filled.some((c) => c.sym === sym && c.sample === sample) ? written(sym) : null), shot.pen);
    const { rgba, width, height } = await photograph(page, shot);
    return readSheet(toGray(rgba, width, height));
  };

  test.each<[string, Shot, number]>([
    ['düz tarama', FLAT, 0.12],
    ['telefonla eğik, gölgeli, kıvrık kâğıt', PHONE, 0.13],
    ['yan çekilmiş, küçük fotoğraf', { ...PHONE, width: 1600, height: 1200, corners: [[0.93, 0.08], [0.95, 0.93], [0.06, 0.96], [0.09, 0.05]] }, 0.16],
    ['kurşun kalem, loş ışık', { ...PHONE, shade: 0.6, light: [170, 140, 100], pen: { color: '#6a6a6e', width: 0.45 } }, 0.13],
  ])('%s: her harf kendi kutusundan okunur', async (_, shot, limit) => {
    const result = await shoot(shot);
    if (!result.ok) throw new Error(result.problem);
    expect(result.samples.map((s) => s.sym).join('')).toBe(filled.map((c) => c.sym).join(''));
    expect(result.empty).toBe(cells.length - filled.length);
    const errors = result.samples.map((s) => ({ sym: s.sym, distance: distance(written(s.sym), s.drawing) }));
    expect(errors.filter((e) => e.distance > limit)).toEqual([]);
  });

  test('köşesi görünmeyen sayfa için ne yapılacağı söylenir', async () => {
    const corners: Shot['corners'] = [[-0.1, 0.02], [0.95, 0.02], [0.95, 0.97], [-0.1, 0.97]];
    expect(await shoot({ ...PHONE, width: 1200, height: 1600, corners })).toEqual({ ok: false, problem: 'corners' });
  });

  test('şablon olmayan fotoğraf okunmaz', () => {
    expect(readSheet({ width: 800, height: 600, data: new Uint8Array(800 * 600).fill(200) })).toEqual({ ok: false, problem: 'corners' });
  });
});

describe('kalem yolu', () => {
  /** Kalın çizgilerden oluşan bir leke. */
  const blob = (lines: [number, number, number, number][], half = 3) => {
    const mask = new Uint8Array(100 * 100);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        for (const [x0, y0, x1, y1] of lines) {
          const [dx, dy] = [x1 - x0, y1 - y0];
          const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
          if (Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= half) mask[y * 100 + x] = 1;
        }
      }
    }
    return trace(mask, 100, 100);
  };
  const ends = (path: number[][]) => [path[0]!, path.at(-1)!].map((p) => [Math.round(p[0]! / 5) * 5, Math.round(p[1]! / 5) * 5]);

  test('kesişen iki çizgi iki kalem hareketidir', () => {
    expect(blob([[20, 20, 80, 80], [20, 80, 80, 20]]).map(ends).sort()).toEqual([[[20, 20], [80, 80]], [[20, 80], [80, 20]]]);
  });

  test('t harfinin kısa kolu kaybolmaz', () => {
    const paths = blob([[50, 10, 50, 90], [38, 30, 75, 30]]);
    expect(paths.map(ends).sort()).toEqual([[[40, 30], [75, 30]], [[50, 10], [50, 90]]]);
  });

  test('sivri köşe kırpılmaz ve tek hareket kalır', () => {
    const paths = blob([[20, 20, 80, 20], [80, 20, 30, 80]]);
    expect(paths).toHaveLength(1);
    expect(Math.min(...paths[0]!.map(([x, y]) => Math.hypot(x - 80, y - 20)))).toBeLessThan(4);
  });
});

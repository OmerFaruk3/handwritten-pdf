import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { looseOf, notebookOf, openDocument, writePage, writeSheet, type Doc } from '../src/document.ts';
import { DEFAULT_STYLE } from '../src/hand/store.ts';
import { NEAT, tiredness } from '../src/hand/sway.ts';
import { createHand, type Style } from '../src/hand/write.ts';
import type { NotebookPage } from '../src/notebook/layout.ts';
import { loosen } from '../src/notebook/loosen.ts';
import { PAPER, type Paper } from '../src/notebook/paper.ts';
import { storyOf, type Story } from '../src/notebook/story.ts';
import { overlapX, overlapY, union, type Box } from '../src/scene/geometry.ts';
import type { Glyph, Scene } from '../src/scene/merge.ts';

const LINED: Paper = { kind: 'lined', pitch: 8 };
const still: Style = { ...DEFAULT_STYLE, ...NEAT, flow: false };
const wild: Style = { ...DEFAULT_STYLE, free: 1, tired: true, strikes: true };
let doc: Doc;
let story: Story;
const sheetsOf = (style: Style) => notebookOf({ story, pace: 1 }, story.blocks.filter((b) => !b.extra), LINED, style);
const real = (scene: Scene) => scene.glyphs.filter((g) => !g.struck);
const syms = (glyphs: Glyph[]) => glyphs.map((g) => g.sym).sort().join('');

beforeAll(async () => {
  doc = (await openDocument(new File([readFileSync('tests/fixtures/iki-sutun.pdf')], 'deneme.pdf'), 'node_modules/pdfjs-dist/', () => {}, () => false))!;
  story = storyOf(doc.pages.map((p) => p.scene));
}, 30_000);

describe('"PDF ile aynı" düzende serbest satırlar', () => {
  test('ayar sıfırken sayfa hiç kıpırdamaz', () => {
    const { scene } = doc.pages[0]!;
    const loose = loosen(scene, NEAT, 1);
    expect(loose.scene.glyphs).toHaveLength(scene.glyphs.length);
    loose.scene.glyphs.forEach((g, i) => {
      expect(g.box.x0).toBeCloseTo(scene.glyphs[i]!.box.x0, 6);
      expect(g.box.y0).toBeCloseTo(scene.glyphs[i]!.box.y0, 6);
    });
  });

  test('hiçbir sembol kaybolmaz, satır başları ayrışır, sütunlar birbirine girmez', () => {
    for (const page of doc.pages) {
      const { scene } = loosen(page.scene, wild, page.number);
      expect(syms(real(scene))).toBe(syms(page.scene.glyphs));
      expect(scene.rules.filter((r) => !r.scribble)).toHaveLength(page.scene.rules.length);
    }
    const { scene } = loosen(doc.pages[0]!.scene, { ...wild, strikes: false }, 1);
    const printed = doc.pages[0]!.scene;
    // Birinci sütunun en solundaki harfler basılıda aynı hizadadır.
    const left = Math.min(...printed.glyphs.map((g) => g.origin[0]));
    const heads = printed.glyphs.flatMap((g, i) => (g.origin[0] - left < 1 ? [scene.glyphs[i]!.origin[0]] : []));
    expect(heads.length).toBeGreaterThan(15);
    expect(Math.max(...heads) - Math.min(...heads)).toBeGreaterThan(4);
    // Basılıda ortadaki boşluğun solunda kalan harf yine solunda kalır.
    const middle = printed.width / 2;
    printed.glyphs.forEach((g, i) => {
      if (g.box.y0 < 250 || g.box.y0 > 700) return;
      if (g.box.x1 < middle) expect(scene.glyphs[i]!.box.x1).toBeLessThan(middle);
      else if (g.box.x0 > middle) expect(scene.glyphs[i]!.box.x0).toBeGreaterThan(middle);
    });
  });

  test('denklem ve tablo tek parça kayar', () => {
    const { scene } = doc.pages[0]!;
    const loose = loosen(scene, wild, 1).scene.glyphs.filter((g) => !g.struck);
    const sum = scene.glyphs.findIndex((g) => g.sym === '∑' && g.origin[0] < 300 && g.size > 9 && g.box.y1 - g.box.y0 > 12);
    const near = scene.glyphs.flatMap((g, i) => (Math.abs(g.box.y0 - scene.glyphs[sum]!.box.y0) < 12 && g.box.x1 < 250 ? [i] : []));
    expect(near.length).toBeGreaterThan(8);
    const shifts = near.map((i) => loose[i]!.origin[0] - scene.glyphs[i]!.origin[0]);
    expect(Math.max(...shifts) - Math.min(...shifts)).toBeLessThan(0.001);
    const cells = scene.glyphs.flatMap((g, i) => (g.box.y0 > 740 && g.box.x0 > 330 && g.box.y1 < 785 ? [i] : []));
    expect(cells.length).toBeGreaterThan(20);
    for (const i of cells) expect(loose[i]!.origin[0]).toBeCloseTo(scene.glyphs[i]!.origin[0], 6);
  });

  test('dokunulan yer mürekkeple birlikte kayar', () => {
    const page = doc.pages[0]!;
    const hand = createHand({}, { ...wild, strikes: false });
    const { scene, shiftAt } = looseOf(page, hand);
    page.scene.glyphs.forEach((g, i) => {
      if (i % 40) return;
      expect(shiftAt(g.box)[0]).toBeCloseTo(scene.glyphs[i]!.origin[0] - g.origin[0], 3);
    });
  });
});

describe('defterde serbest satırlar', () => {
  /** Satırların kutuları; harfler taban çizgilerine göre toplanır. */
  const linesOf = ({ scene }: NotebookPage): Box[] => {
    const lines = new Map<number, Box>();
    const { pitch, top } = PAPER.measures(LINED);
    for (const g of scene.glyphs) {
      const line = Math.round((g.origin[1] - top) / pitch);
      lines.set(line, lines.has(line) ? union(lines.get(line)!, g.box) : g.box);
    }
    return [...lines.values()];
  };

  test('satır başları ayrışır, yazı kâğıttan taşmaz ve kaybolmaz', () => {
    const neat = sheetsOf(still);
    const all = syms(neat.flatMap((s) => s.scene.glyphs));
    for (const seed of [1, 2, 3, 4]) {
      const sheets = sheetsOf({ ...wild, seed });
      expect(syms(sheets.flatMap((s) => real(s.scene)))).toBe(all);
      const starts = new Set(sheets.flatMap(linesOf).map((b) => Math.round(b.x0)));
      expect(starts.size).toBeGreaterThan(20);
      for (const { scene } of sheets) {
        for (const { box } of [...scene.glyphs, ...scene.rules]) {
          // Kırmızı kenar çizgisi 62 puntodadır.
          expect(box.x0).toBeGreaterThan(62);
          expect(box.x1).toBeLessThan(PAPER.width - 8);
          expect(box.y1).toBeLessThan(PAPER.height - 8);
        }
      }
    }
  });

  test('yorulan el sayfanın sonunda daha büyük yazar, yeni sayfada toparlanır', () => {
    expect(tiredness(0, 800)).toBe(0);
    expect(tiredness(800, 800)).toBe(1);
    const sizes = (sheet: NotebookPage) => {
      const letters = sheet.scene.glyphs.filter((g) => g.sym === 'e' && g.size > 12 && g.size < 16);
      return [Math.min(...letters.filter((g) => g.box.y1 < 200).map((g) => g.size)), Math.max(...letters.filter((g) => g.box.y1 > 700).map((g) => g.size))] as const;
    };
    const [first, second] = sheetsOf({ ...still, tired: true });
    expect(sizes(first!)[1]).toBeGreaterThan(sizes(first!)[0] * 1.05);
    expect(sizes(second!)[0]).toBeLessThan(sizes(first!)[1] * 0.96);
  });
});

test('karalanan kelime şekildir, ardından doğrusu eksiksiz yazılır', () => {
  const sheets = [1, 2, 3, 4, 5, 6].flatMap((seed) => sheetsOf({ ...still, strikes: true, seed }));
  const scribbles = sheets.flatMap((s) => s.scene.rules.filter((r) => r.scribble));
  expect(scribbles.length).toBeGreaterThan(3);
  const hand = createHand({}, { ...still, strikes: true });
  for (const sheet of sheets) {
    const placed = writeSheet(sheet, hand);
    expect(placed).toHaveLength(sheet.scene.glyphs.length + sheet.scene.rules.length);
    sheet.scene.glyphs.forEach((g, i) => expect(placed[i]!.stamp === null).toBe(Boolean(g.struck)));
    for (const { box } of sheet.scene.rules.filter((r) => r.scribble)) {
      const under = sheet.scene.glyphs.filter((g) => overlapX(g.box, box) > 0.5 * (g.box.x1 - g.box.x0) && overlapY(g.box, box) > 0);
      expect(under.every((g) => g.struck)).toBe(true);
    }
  }
});

test('karalamalar sayfalara eşit dağılır: hiçbir tohumda ne boş kalır ne de yığılır', () => {
  const count = (scene: Scene) => scene.rules.filter((r) => r.scribble).length;
  for (let seed = 1; seed <= 12; seed++) {
    const style = { ...wild, seed };
    for (const page of doc.pages) {
      const n = count(loosen(page.scene, style, page.number).scene);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(4);
    }
    const sheets = sheetsOf(style).map((s) => count(s.scene));
    expect(sheets[0]).toBeGreaterThanOrEqual(1);
    expect(Math.max(...sheets)).toBeLessThanOrEqual(4);
  }
});

test('satırlar serbest bırakılınca harflerin biçimi değişmez', () => {
  const page = doc.pages[0]!;
  const shapes = (free: number) => writePage(page, createHand({}, { ...still, free })).map((p) => p.stamp?.path.length);
  const [a, b] = [shapes(0), shapes(1)];
  const same = a.filter((v, i) => v === b[i]).length;
  expect(same / a.length).toBeGreaterThan(0.97);
});

test('mürekkep yer yer soluktur ama PDF\'e az sayıda renk girer', () => {
  const colors = (style: Style) => new Set(writePage(doc.pages[0]!, createHand({}, style)).map((p) => p.color));
  expect(colors(still)).toEqual(new Set([still.ink]));
  const many = colors({ ...still, flow: true });
  expect(many.size).toBeGreaterThan(4);
  expect(many.size).toBeLessThanOrEqual(8);
});

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { backgroundOf, openDocument, withEdits, withPages, writePage, type Doc } from '../src/document.ts';
import { compose, latexOf, readingOf } from '../src/edit/compose.ts';
import { formatPages, parsePages } from '../src/edit/pages.ts';
import { printOf, rewrite, segmentsOf, wordsOf, type Edit, type Word } from '../src/edit/rewrite.ts';
import { DEFAULT_STYLE } from '../src/hand/store.ts';
import { createHand } from '../src/hand/write.ts';
import { storyOf } from '../src/notebook/story.ts';
import { writePdf } from '../src/pdf/export.ts';
import { openPdf } from '../src/pdf/open.ts';
import type { Scene } from '../src/scene/merge.ts';
import { printPath } from '../src/scene/svg.ts';

const ASSETS = 'node_modules/pdfjs-dist/';
const open = async (path: string) => (await openDocument(new File([readFileSync(path)], 'deneme.pdf'), ASSETS, () => {}, () => false))!;
const syms = (scene: Scene) => scene.glyphs.map((g) => g.sym).join('');

/** Kelimenin yerine yenisini yazan düzeltme; `value` null ise siler. */
function change({ segment, from, to }: Word, value: string | null, kind: Edit['kind'] = 'word', time = 1): Edit {
  const print = printOf(segment, from, to);
  const ink = value === null ? null : compose(kind, value, print);
  if (value !== null && !ink) throw new Error(`Yazılamadı: ${value}`);
  return { box: print.box, kind, value: value ?? '', ink, time };
}

let doc: Doc;
let scene: Scene;
let words: Word[];
beforeAll(async () => {
  doc = await open('tests/fixtures/iki-sutun.pdf');
  scene = doc.pages[0]!.printed;
  words = wordsOf(scene);
}, 30_000);
const find = (text: string) => words.find((w) => w.text === text)!;

describe('sayfada düzeltme', () => {
  test('her sembol tek bir kelimededir, hiçbiri açıkta kalmaz', () => {
    const all = words.flatMap((w) => w.glyphs);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(scene.glyphs.length);
  });

  test('değişen kelime yerine girer, başka satırlar kıpırdamaz', () => {
    const word = find('preserves');
    const next = rewrite(scene, [change(word, 'korur')]);
    expect(wordsOf(next).filter((w) => w.edit).map((w) => w.text)).toEqual(['korur']);
    expect(next.glyphs.length).toBe(scene.glyphs.length - 'preserves'.length + 'korur'.length);
    expect(next.total - scene.total).toBe(next.glyphs.length - scene.glyphs.length);
    const line = new Set(word.segment.tokens.flatMap((t) => t.glyphs));
    const kept = new Set(next.glyphs);
    expect(scene.glyphs.filter((g) => !line.has(g) && !kept.has(g))).toEqual([]);
    // Satırın başı yerinde, sonu kısalan kelime kadar solda.
    const [first, last] = [word.segment.tokens[0]!, word.segment.tokens.at(-1)!];
    const row = wordsOf(next).filter((w) => w.segment === word.segment);
    expect(row[0]!.box.x0).toBeCloseTo(first.box.x0, 3);
    expect(row.at(-1)!.box.x1).toBeLessThan(last.box.x1);
  });

  test('uzun yazı sütundan taşmaz', () => {
    const word = find('preserves');
    const next = rewrite(scene, [change(word, 'çok ama çok uzun bir başka açıklama')]);
    const row = wordsOf(next).filter((w) => w.segment === word.segment);
    expect(Math.max(...row.map((w) => w.box.x1))).toBeLessThan(word.segment.right + 1);
    // Kelimeler sırasını korur ve üst üste binmez.
    for (let i = 1; i < row.length; i++) expect(row[i]!.box.x0).toBeGreaterThan(row[i - 1]!.box.x1);
  });

  test('silinen kelimenin yeri işaretli kalır, düzeltme kalkınca sayfa ilk hâline döner', () => {
    const word = find('preserves');
    const next = rewrite(scene, [change(word, null)]);
    expect(next.glyphs.length).toBe(scene.glyphs.length - 'preserves'.length);
    const mark = wordsOf(next).find((w) => w.edit)!;
    expect(mark.glyphs).toEqual([]);
    expect([mark.segment, mark.from]).toEqual([word.segment, word.from]);
    expect(rewrite(scene, [])).toBe(scene);
  });

  test('aynı yerin ikinci düzeltmesi birincinin yerini alır', () => {
    const word = find('preserves');
    const next = rewrite(scene, [change(word, 'bir', 'word', 1), change(word, 'iki', 'word', 2)]);
    expect(wordsOf(next).filter((w) => w.edit).map((w) => w.text)).toEqual(['iki']);
  });

  test('kelimenin yerine formül yazılabilir', () => {
    const next = rewrite(scene, [change(find('preserves'), '\\frac{x^2}{3}', 'formula')]);
    const spot = wordsOf(next).find((w) => w.edit)!;
    expect(spot.glyphs.map((g) => g.sym).sort()).toEqual(['2', '3', 'x']);
    expect(next.rules.length).toBe(scene.rules.length + 1);
  });

  test('bir kelime değişince serbest satırlarda öbür satırlar yerinden oynamaz', () => {
    const hand = createHand({}, { ...DEFAULT_STYLE, free: 1 });
    const word = find('preserves');
    const edited = withEdits(doc, 1, [change(word, 'korur')]);
    const lineOf = (page: (typeof doc.pages)[number]) => writePage(page, hand).flatMap((p) => (p.stamp && Math.abs(p.matrix[5] - word.box.y1) > 14 ? [`${p.stamp.sym} ${p.matrix[4].toFixed(3)} ${p.matrix[5].toFixed(3)} ${p.color}`] : []));
    const [before, after] = [lineOf(doc.pages[0]!), lineOf(edited.pages[0]!)];
    expect(before.length).toBeGreaterThan(500);
    expect(after).toEqual(before);
  });

  test('düzeltme, PDF kaydında da yerine geçer', async () => {
    const edited = withEdits(doc, 1, [change(find('preserves'), 'korur')]);
    const hand = createHand({}, DEFAULT_STYLE);
    const bytes = await writePdf(await backgroundOf(edited), edited.pages.map((p) => ({ transform: p.transform, placed: writePage(p, hand) })));
    const pdf = await openPdf(bytes, ASSETS);
    const text = (await (await pdf.getPage(1)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join('');
    expect(text).toContain('korur');
  });
});

test('bitişik basılmış harfler ayrı yazılır ama basılı hâli kaybolmaz', async () => {
  // Örnekteki "harfler" kelimesinin "fl" harfi PDF'te tek işarettir.
  const word = wordsOf((await open('public/ornek.pdf')).pages[0]!.printed).find((w) => w.text === 'harfler')!;
  const [f, l] = [word.glyphs[3]!, word.glyphs[4]!];
  expect([f.sym, l.sym, f.outline, l.outline, l.tied]).toEqual(['f', 'l', [], [], undefined]);
  expect(f.tied!.length).toBeGreaterThan(0);
  expect(printPath(word.glyphs, []).length).toBeGreaterThan(printPath(word.glyphs.filter((g) => g !== f), []).length);
});

describe('basılı formülün LaTeX hâli', () => {
  test('okunan LaTeX yeniden dizilince aynı semboller çıkar', async () => {
    const pages = (await open('tests/fixtures/math-cm.pdf')).pages;
    const formulas = [scene, ...pages.map((p) => p.printed)].flatMap(segmentsOf).flatMap((segment) => segment.tokens.map((token, i) => ({ segment, token, i }))).filter(({ segment, i }) => printOf(segment, i, i).formula);
    const read = formulas.map((f) => ({ ...f, latex: latexOf(f.token) })).filter((f) => f.latex !== null);
    expect(read.length / formulas.length).toBeGreaterThan(0.75);
    for (const { segment, token, i, latex } of read) {
      const ink = compose('formula', latex!, printOf(segment, i, i))!;
      expect(ink.glyphs.map((g) => g.sym).sort(), latex!).toEqual(token.glyphs.map((g) => g.sym).sort());
    }
  });

  test('pencere kelimeyi olduğu gibi, düzeltilmiş yeri son hâliyle açar', () => {
    const { segment, from, to } = find('preserves');
    expect(readingOf(segment, [], from, to)).toEqual({ kind: 'word', value: 'preserves' });
    expect(readingOf(segment, [change(find('preserves'), 'korur')], from, to)).toEqual({ kind: 'word', value: 'korur' });
  });
});

describe('sayfa seçme', () => {
  test('sayfa numaraları', () => {
    expect(parsePages('1-3, 7', 10)).toEqual([1, 2, 3, 7]);
    expect(parsePages('5 – 4 2', 10)).toEqual([2, 4, 5]);
    expect(parsePages('8-99', 10)).toEqual([8, 9, 10]);
    for (const bad of ['', 'abc', '11', '0', '1-', '2.5']) expect(parsePages(bad, 10), bad).toBeNull();
    expect(formatPages([1, 2, 3, 7, 9, 10])).toBe('1-3, 7, 9-10');
  });

  test('yalnızca seçilen sayfa yazılır', async () => {
    const one = withPages(doc, [2]);
    expect(one.pages.map((p) => p.number)).toEqual([2]);
    const pdf = await openPdf(await backgroundOf(one), ASSETS);
    expect(pdf.numPages).toBe(1);
    expect(withPages(one, [1, 2]).pages).toEqual(doc.pages);
    expect(await backgroundOf(doc)).toBe(doc.background);
  });

  test('sayfa seçimi ve düzeltme, defterdeki bölümlerin kimliğini değiştirmez', () => {
    const ids = (pages: Doc['pages']) => storyOf(pages.map((p) => p.scene), pages.map((p) => p.number)).blocks.map((b) => b.id);
    const all = ids(doc.pages);
    expect(new Set(all).size).toBe(all.length);
    const second = ids(withPages(doc, [2]).pages);
    expect(second.filter((id) => !all.includes(id))).toEqual([]);
    expect(ids(withEdits(doc, 1, [change(find('preserves'), 'korur')]).pages)).toEqual(all);
    expect(syms(doc.pages[1]!.scene)).not.toBe('');
  });
});

import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beforeAll, describe, expect, test } from 'vitest';
import { backgroundOf, notebookOf, openDocument, scannedPage, withPage, writePage, type Doc } from '../src/document.ts';
import { DEFAULT_STYLE } from '../src/hand/store.ts';
import { createHand } from '../src/hand/write.ts';
import { storyOf } from '../src/notebook/story.ts';
import { writePdf } from '../src/pdf/export.ts';
import { openPdf } from '../src/pdf/open.ts';
import { turn } from '../src/scan/image.ts';
import { pageImage, type MakeCanvas } from '../src/scan/pages.ts';
import { readPage, type Piece, type ReadPage } from '../src/scan/read.ts';
import { isDoubtful } from '../src/scan/pages.ts';
import { write } from '../src/scan/scene.ts';
import { neat, typeset } from '../src/scan/tex.ts';
import vocab from '../src/scan/vocab.json' with { type: 'json' };
import { overlapX, overlapY } from '../src/scene/geometry.ts';
import { replay } from './replay.ts';

const ASSETS = 'node_modules/pdfjs-dist/';
const hand = createHand({}, DEFAULT_STYLE);
const canvas = createCanvas as unknown as MakeCanvas;

/** Benzer görünen işaretler aynı sayılır: tarama `·` ile `⋅` arasındaki farkı göstermez. */
const SAME: Record<string, string> = { '-': '−', '–': '−', '∣': '|', ϵ: 'ε', '⋅': '·', '□': '' };
const count = (syms: (string | null)[]) => {
  const out = new Map<string, number>();
  for (const s of syms) for (const c of SAME[s ?? '?'] ?? s ?? '?') out.set(c, (out.get(c) ?? 0) + 1);
  return out;
};
/** İlkinde olup ikincisinde olmayan semboller. */
const missing = (a: Map<string, number>, b: Map<string, number>) => [...a].flatMap(([s, n]) => Array<string>(Math.max(0, n - (b.get(s) ?? 0))).fill(s));
const symsOf = (doc: Doc, n: number) => doc.pages[n - 1]!.scene.glyphs.map((g) => g.sym);

describe('taranmış sayfa', () => {
  let empty: Doc;
  let doc: Doc;
  let read: ReadPage;
  let missed: string[];
  beforeAll(async () => {
    empty = (await openDocument(new File([readFileSync('tests/fixtures/taranmis.pdf')], 'taranmis.pdf'), ASSETS, () => {}, () => false))!;
    const played = replay(JSON.parse(readFileSync('tests/fixtures/taranmis-yanitlar.json', 'utf8')));
    missed = played.missed;
    read = await readPage(played.reader, await pageImage(empty.pages[0]!.original, canvas));
    doc = withPage(empty, await scannedPage(empty, 1, read, ASSETS));
  }, 60_000);

  const piece = (value: string | RegExp) => read.pieces.find((p) => (typeof value === 'string' ? p.value === value : value.test(p.value)))!;
  const replaced = async (old: Piece, change: Partial<Piece>) =>
    withPage(doc, await scannedPage(doc, 1, { ...read, pieces: read.pieces.map((p) => (p === old ? { ...p, verdict: 'checked', ...change } : p)) }, ASSETS));

  test('yalnızca resimden ibaret sayfa taranmış sayılır', () => {
    expect(empty.pages.map((p) => p.scan !== null)).toEqual([true, false]);
  });

  test('kayıtlı yanıtlar hâlâ sorulan görüntülere ait', () => {
    expect(missed, 'okuma kodu modellere başka şeritler soruyor: node scripts/tarama-testi.ts').toEqual([]);
  });

  test('aslındaki semboller okunur; okunamayan varsa yeri şüphelidir', () => {
    const [truth, ours] = [count(symsOf(doc, 2)), count(symsOf(doc, 1))];
    expect([missing(truth, ours), missing(ours, truth)]).toEqual([[], []]);
  });

  test('yan yatmış ve baş aşağı sayfa da aynı okunur', async () => {
    const answers = JSON.parse(readFileSync('tests/fixtures/taranmis-yanitlar.json', 'utf8'));
    const image = await pageImage(empty.pages[0]!.original, canvas);
    const words = (r: ReadPage) => r.pieces.map((p) => p.value).sort();
    for (const turned of [turn(image, 1), turn(image, 2), turn(turn(image, 1), 2)]) {
      const again = await readPage(replay(answers).reader, turned);
      expect([again.width, again.height]).toEqual([read.width, read.height]);
      expect(words(again)).toEqual(words(read));
    }
  }, 30_000);

  test('kalın yazı, dipnot numarası, ispat kutusu ve tablo çizgileri', () => {
    expect(read.pieces.filter((p) => p.bold).map((p) => p.value)).toEqual(['1', 'Yakınsama', 've', 'ölçü', 'türevlenebilir']);
    const body = piece('sayfa,').size;
    expect(read.pieces.filter((p) => p.value === '1' && p.size < 0.8 * body)).toHaveLength(2);
    // Tabloda üç, dipnotun üstünde bir, kutuda dört çizgi.
    expect(read.strokes).toHaveLength(8);
    expect(read.figures).toHaveLength(1);
  });

  test('indirilen PDF: taranmış resim gider, hiçbir sembol eksilmez, öbür sayfa durur', async () => {
    const pages = doc.pages.map((page) => ({ transform: page.transform, placed: writePage(page, hand) }));
    const bytes = await writePdf(await backgroundOf(doc), pages);
    const pdf = await openPdf(bytes.slice(), ASSETS);
    expect(pdf.numPages).toBe(2);
    for (const n of [1, 2]) {
      const items = (await (await pdf.getPage(n)).getTextContent()).items;
      const text = items.map((i) => ('str' in i ? i.str : '')).join('').replace(/\s/g, '');
      expect([...text].sort().join('')).toBe([...symsOf(doc, n).join('')].sort().join(''));
    }
    const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 });
    expect(Math.hypot(width - 419.5, height - 595.3)).toBeLessThan(0.5);
    // Geriye tek resim kalır: eğrinin çizildiği şekil.
    const { fnArray } = await (await pdf.getPage(1)).getOperatorList();
    expect(fnArray.filter((op) => op === OPS.paintImageXObject)).toHaveLength(1);
  });

  test('hiçbir şey okunamayan sayfa boş kâğıda çevrilmez', async () => {
    const nothing = withPage(empty, await scannedPage(empty, 1, { width: 1165, height: 1654, pieces: [], strokes: [], figures: [] }, ASSETS));
    expect(nothing.pages[0]!.background).toBe(empty.pages[0]!.background);
    expect(await backgroundOf(nothing)).toBe(empty.background);
  });

  test('defter: okunan formüller bölünmez, akışta sembol kaybolmaz', () => {
    const page = doc.pages[0]!;
    const story = storyOf([page.scene]);
    const sheets = notebookOf({ story, pace: 1 }, story.blocks, { kind: 'lined', pitch: 8 });
    const placed = sheets.flatMap((s) => s.scene.glyphs);
    expect(missing(count(symsOf(doc, 1)), count(placed.map((g) => g.sym)))).toEqual([]);
    const energy = story.blocks.filter((b) => b.kind !== 'text' && b.strips.some((s) => s.glyphs.some((g) => g.sym === '∇')));
    expect(energy).toHaveLength(1);
    const { strips } = energy[0] as { strips: { glyphs: { sym: string | null }[] }[] };
    for (const sym of ['∫', '∑', '√', '≤']) expect(strips.some((s) => s.glyphs.some((g) => g.sym === sym))).toBe(true);
  });

  test('düzeltilen formül baştan dizilir, şüphesi kalkar', async () => {
    const old = piece(/alpha/);
    const { scene, scan } = (await replaced(old, { value: '\\beta + \\gamma > 1' })).pages[0]!;
    const fixed = scan!.read!.pieces.find((p) => p.id === old.id)!;
    expect(isDoubtful(fixed, scan!.written.get(old.id)!)).toBe(false);
    const syms = scene.glyphs.filter((g) => g.unit === old.id).map((g) => g.sym);
    expect(syms.sort()).toEqual(['β', '+', 'γ', '>', '1'].sort());
  });

  test('taranmış hâliyle bırakılan yer sayfada resim olarak kalır, silinen gider', async () => {
    const old = piece('hazırlandı.');
    const inkAt = async (d: Doc) => {
      const page = d.pages[0]!.background;
      const viewport = page.getViewport({ scale: 2 });
      const sheet = canvas(Math.round(viewport.width), Math.round(viewport.height));
      await page.render({ canvas: sheet, viewport }).promise;
      const box = old.box;
      const k = (2 * 72) / 200;
      const { data } = sheet.getContext('2d')!.getImageData(Math.round(box.x0 * k), Math.round(box.y0 * k), Math.round((box.x1 - box.x0) * k), Math.round((box.y1 - box.y0) * k));
      return data.filter((v, i) => i % 4 === 0 && v < 128).length;
    };
    const [kept, gone] = [await replaced(old, { verdict: 'image' }), await replaced(old, { verdict: 'gone' })];
    expect(await inkAt(doc)).toBe(0);
    expect(await inkAt(kept)).toBeGreaterThan(100);
    expect(await inkAt(gone)).toBe(0);
    for (const d of [kept, gone]) expect(missing(count(symsOf(doc, 1)), count(symsOf(d, 1))).sort().join('')).toBe([...'hazırlandı.'].sort().join(''));
  });

  test('okunan parçalar üst üste binmez ve sayfanın içindedir', () => {
    for (const a of read.pieces) {
      expect(a.box.x0 >= 0 && a.box.y0 >= 0 && a.box.x1 <= read.width && a.box.y1 <= read.height).toBe(true);
      for (const b of read.pieces) if (a.id < b.id && a.line === b.line) expect(Math.min(overlapX(a.box, b.box), overlapY(a.box, b.box)), `${a.value} / ${b.value}`).toBeLessThan(4);
    }
  });
});

describe('formül dizgisi', () => {
  const syms = (latex: string, display: boolean) => typeset(latex, display)?.glyphs.map((g) => g.sym).sort();

  test('satır içi formül işaretlerinden bölünmez', () => {
    for (const latex of ['c + \\alpha', 'f ( x ) = x ^ { 2 }', 'x \\to y + z', 'a \\leq b , c \\neq d']) expect(syms(latex, false)).toEqual(syms(latex, true));
    expect(syms('a + b = c', false)).toEqual(['+', '=', 'a', 'b', 'c']);
  });

  test('düzeltirken gösterilen yazım sadedir ve aynı formülü verir', () => {
    expect(neat('x _ { 0 } \\in ( a , b )')).toBe('x_{0} \\in(a,b)');
    expect(neat('f ~ : ~ [ a , b ] \\rarr \\mathbb { R }')).toBe('f:[a,b] \\to\\mathbb{R}');
    expect(neat('\\alpha x = \\operatorname* { l i m } _ { h \\rarr 0 } h')).toBe('\\alpha x = \\operatorname*{lim}_{h \\to0}h');
    const answers: { kind: string; answer: { latex: string } }[] = JSON.parse(readFileSync('tests/fixtures/taranmis-yanitlar.json', 'utf8'));
    for (const { answer } of answers.filter((a) => a.kind === 'formula')) expect(syms(neat(answer.latex), true)).toEqual(syms(answer.latex, true));
    expect(syms(neat('x _ { t } ~ _ { 1 }'), false)).toEqual(['1', 't', 'x']);
  });

  test('bozuk LaTeX yazılmaz', () => {
    for (const latex of ['\\frac { 1', 'x ^ ^ 2', '\\bilinmeyenkomut x', '\\left ( x']) expect(typeset(latex, false)).toBeNull();
  });

  test('modelin yazabildiği her sembol dizilir ve adı bilinir', () => {
    // Tek başına anlamı olan komutlar; kalanı (ayraç, ortam, font komutu) bunlarla birlikte kullanılır.
    const words = vocab.latex.split(' ').filter((w) => /^(\\[a-zA-Z]+|[^\\{}&^_~%#$\s])$/u.test(w));
    const unknown = words.filter((w) => {
      const t = typeset(w, false);
      return t !== null && t.glyphs.some((g) => g.sym === null || g.sym === '');
    });
    expect(words.length).toBeGreaterThan(300);
    expect(unknown).toEqual([]);
  });

  test('eksik okunan kısa kelime şüphelidir', () => {
    const word = { id: 0, kind: 'word', value: ',', verdict: null, box: { x0: 0, y0: 0, x1: 22, y1: 25 }, baseline: 19, size: 31, bold: false, display: false, color: '#000', score: 0.9, line: 0 } as unknown as Piece;
    expect(isDoubtful(word, write(word))).toBe(true);
    expect(isDoubtful({ ...word, value: 'ö,' }, write({ ...word, value: 'ö,' }))).toBe(false);
  });
});

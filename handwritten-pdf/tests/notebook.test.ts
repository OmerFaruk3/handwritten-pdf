import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { notebookOf, openDocument, writeSheet, type Doc } from '../src/document.ts';
import { DEFAULT_STYLE } from '../src/hand/store.ts';
import { createHand, WORD_GAP } from '../src/hand/write.ts';
import type { NotebookPage } from '../src/notebook/layout.ts';
import { PAPER, type Paper } from '../src/notebook/paper.ts';
import { text } from '../src/notebook/rows.ts';
import { storyOf, type Story, type StoryBlock } from '../src/notebook/story.ts';
import { writeNotebook } from '../src/pdf/export.ts';
import { openPdf } from '../src/pdf/open.ts';

const ASSETS = 'node_modules/pdfjs-dist/';
const LINED: Paper = { kind: 'lined', pitch: 8 };

const letters = (s: string) => [...s.replace(/\s/g, '')].sort().join('');
const words = (b: StoryBlock) => (b.kind === 'text' ? [...b.marker, ...b.tokens].map((t) => (t.glue === 'none' ? '' : ' ') + text(t)).join('').trim() : b.strips.map(text).join(' '));
const syms = (glyphs: { sym: string | null }[]) => letters(glyphs.map((g) => g.sym ?? '\ufffd').join(''));
const main = (story: Story) => story.blocks.filter((b) => !b.extra);

async function open(path: string) {
  const doc = (await openDocument(new File([readFileSync(path)], 'deneme.pdf'), ASSETS, () => {}, () => false))!;
  return { doc, story: storyOf(doc.pages.map((p) => p.scene)) };
}

describe('iki sütunlu makale', () => {
  let doc: Doc;
  let story: Story;
  let sheets: NotebookPage[];
  beforeAll(async () => {
    ({ doc, story } = await open('tests/fixtures/iki-sutun.pdf'));
    sheets = notebookOf({ story, pace: 1 }, main(story), LINED);
  }, 30_000);

  const block = (start: string) => main(story).find((b) => words(b).includes(start))!;

  test('okuma sırası: önce sol sütun, sonra sağ sütun', () => {
    // Dipnot (SIRA04) sütunun dibinde, kendi yerinde durur.
    const order = main(story).filter((b) => !(b.kind === 'text' && b.role === 'note')).flatMap((b) => words(b).match(/SIRA\d\d/g) ?? []);
    expect(order).toEqual(['01', '02', '03', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14'].map((n) => `SIRA${n}`));
  });

  test('bölümler doğru tanınır', () => {
    const kinds = main(story).map((b) => b.role);
    const count = (role: string) => kinds.filter((k) => k === role).length;
    expect([count('formula'), count('figure'), count('table'), count('caption'), count('item'), count('note')]).toEqual([2, 1, 1, 2, 2, 1]);
    expect(main(story).filter((b) => b.kind === 'text' && b.role === 'heading').map(words)).toEqual([
      'A Two Column Paper about Convergence',
      'First Author Second Author',
      'Abstract',
      '1 Introduction',
      '1.1 A list',
      '2 Results',
    ]);
    expect(story.blocks.filter((b) => b.extra).map(words)).toEqual(['Twocolumntestpaper', '1', 'Twocolumntestpaper', '2']);
  });

  test('sütunu aşan paragraf birleşir, satır sonu tiresi gider, kelimenin kendi tiresi kalır', () => {
    expect(words(block('SIRA06'))).toMatch(/compact neighbourhood preserves differentiability and the corresponding representation remains bounded\.$/);
    expect(words(block('SIRA01'))).toContain('well-known');
    expect(words(block('SIRA11'))).toContain('well-known');
  });

  test('ispat sonu kutusu paragrafın sonuna yazılır', () => {
    const proof = block('SIRA11');
    expect(proof.kind === 'text' && proof.tokens.at(-1)!.rules.length).toBe(4);
    const drawn = (rules: { box: { x0: number; x1: number; y0: number; y1: number } }[]) => rules.filter((r) => Math.max(r.box.x1 - r.box.x0, r.box.y1 - r.box.y0) < 12).length;
    expect(sheets.reduce((sum, s) => sum + drawn(s.scene.rules), 0)).toBeGreaterThanOrEqual(4);
  });

  test('hiçbir sembol kaybolmaz', () => {
    const printed = doc.pages.reduce((sum, p) => sum + p.scene.glyphs.length, 0);
    const extra = story.blocks.filter((b) => b.extra).reduce((sum, b) => sum + (b.kind === 'solid' ? b.strips.reduce((n, s) => n + s.glyphs.length, 0) : 0), 0);
    expect(sheets.reduce((sum, s) => sum + s.scene.glyphs.length, 0)).toBe(printed - extra - story.dropped);
    expect(story.dropped).toBeGreaterThan(20);
  });

  test('kelimeler bitişmez, bir kelimenin harfleri ayrılmaz', () => {
    // Taşınan sembol, kaynaktaki sıra numaralarını (`raw`) korur; kelimenin ilk harfi oradan bulunur.
    const starts = new Set(main(story).flatMap((b) => (b.kind === 'text' ? b.tokens : [])).filter((t) => t.glue === 'space' && t.glyphs.length > 0).map((t) => t.glyphs.reduce((x, y) => (y.box.x0 < x.box.x0 ? y : x)).raw));
    let [spaces, joints] = [0, 0];
    for (const { scene } of sheets) {
      scene.glyphs.forEach((g, i) => {
        const p = scene.glyphs[i - 1];
        // `fi` tek karakterden gelir, iki harfi aynı numarayı taşır.
        if (!p || p.raw === g.raw || p.math || g.math || Math.abs(p.origin[1] - g.origin[1]) > 0.01 || g.origin[0] < p.origin[0]) return;
        const gap = (g.origin[0] - p.origin[0] - p.advance) / g.size;
        if (starts.has(g.raw)) (spaces++, expect(gap).toBeGreaterThan(WORD_GAP));
        else if (/^\p{L}$/u.test(p.sym!) && /^\p{L}$/u.test(g.sym!) && gap < 1) (joints++, expect(gap).toBeLessThan(WORD_GAP));
      });
    }
    expect(spaces).toBeGreaterThan(300);
    expect(joints).toBeGreaterThan(2000);
  });

  test('satır içi formül iki satıra bölünmez', () => {
    // Toplam, sınırları ve terimleri aynı sayfada ve bir arada durur.
    const page = sheets.find((s) => s.scene.glyphs.some((g) => g.sym === '∑' && g.size < 14))!;
    const sum = page.scene.glyphs.find((g) => g.sym === '∑' && g.size < 14)!;
    const near = page.scene.glyphs.filter((g) => g.box.x0 >= sum.box.x0 - 1 && g.box.x0 < sum.box.x1 + 2.2 * sum.size && Math.abs(g.origin[1] - sum.origin[1]) < 1.5 * sum.size);
    expect([...syms(near)]).toEqual(expect.arrayContaining(['∑', 'n', 'k', '=', '0', 'a']));
  });

  test('istenmeyen bölüm yazılmaz, taşınan bölüm yeni yerinde durur', () => {
    const [last, ...rest] = [...main(story)].reverse();
    const moved = notebookOf({ story, pace: 1 }, [last!, ...rest.reverse().filter((b) => !words(b).includes('SIRA05'))], LINED);
    const all = moved.map((s) => s.scene.glyphs.map((g) => g.sym).join('')).join('');
    expect(all.match(/SIRA\d\d/g)!.slice(0, 2)).toEqual(['SIRA14', 'SIRA01']);
    expect(all).not.toContain('SIRA05');
  });

  test.each([
    ['lined', 6, 0.9],
    ['lined', 11, 1.35],
    ['squared', 8, 1],
    ['plain', 9.5, 1.2],
  ] as const)('%s, %d mm: yazı kâğıdın içinde kalır ve satır çizgisine oturur', (kind, pitch, pace) => {
    const paper: Paper = { kind, pitch };
    const m = PAPER.measures(paper);
    let seated = 0;
    let total = 0;
    for (const { scene } of notebookOf({ story, pace }, main(story), paper)) {
      for (const g of scene.glyphs) {
        expect(g.box.x0).toBeGreaterThan(m.left - 3);
        expect(g.box.x1).toBeLessThan(m.right + 3);
        expect(g.box.y0).toBeGreaterThan(14);
        expect(g.box.y1).toBeLessThan(PAPER.height - 14);
        const line = (g.origin[1] - m.top) / m.pitch;
        total++;
        if (Math.abs(line - Math.round(line)) < 0.02) seated++;
      }
    }
    // Üsler, tablo ve şekil yazıları dışında her şey çizgide durur.
    expect(seated / total).toBeGreaterThan(0.93);
  });
});

for (const [path, kind] of [
  ['public/ornek.pdf', 'squared'],
  ['tests/fixtures/math-cm.pdf', 'plain'],
  ['tests/fixtures/iki-sutun.pdf', 'lined'],
] as const) {
  test(`${path}: indirilen defterdeki yazı geri okunur`, async () => {
    const { doc, story } = await open(path);
    const paper: Paper = { kind, pitch: 8 };
    const hand = createHand({}, DEFAULT_STYLE);
    const sheets = notebookOf({ story, pace: 1 }, main(story), paper);
    const written = sheets.map((sheet) => ({ placed: writeSheet(sheet, hand), clips: sheet.clips }));
    const bytes = await writeNotebook(doc.background, doc.pages.map((p) => p.transform), written, paper);
    const pdf = await openPdf(bytes.slice(), ASSETS);
    expect(pdf.numPages).toBe(sheets.length);
    let found = '';
    for (let n = 1; n <= pdf.numPages; n++) {
      for (const item of (await (await pdf.getPage(n)).getTextContent()).items) if ('str' in item) found += item.str;
    }
    expect(letters(found)).toBe(syms(sheets.flatMap((s) => s.scene.glyphs)));
  }, 30_000);
}

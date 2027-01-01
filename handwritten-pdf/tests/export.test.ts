import { readFileSync } from 'node:fs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { expect, test } from 'vitest';
import { openDocument, writePage } from '../src/document.ts';
import { DEFAULT_STYLE } from '../src/hand/store.ts';
import { createHand } from '../src/hand/write.ts';
import { writePdf } from '../src/pdf/export.ts';
import { openPdf } from '../src/pdf/open.ts';
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

const ASSETS = 'node_modules/pdfjs-dist/';
const hand = createHand({}, DEFAULT_STYLE);

async function convert(data: Uint8Array) {
  const doc = (await openDocument(new File([data as Uint8Array<ArrayBuffer>], 'deneme.pdf'), ASSETS, () => {}, () => false))!;
  const pages = doc.pages.map((page) => ({ transform: page.transform, placed: writePage(page, hand) }));
  return { doc, bytes: await writePdf(doc.background, pages) };
}

const letters = (text: string) => [...text.replace(/\s/g, '')].sort().join('');

async function textOf(data: Uint8Array) {
  const pdf = await openPdf(data.slice(), ASSETS);
  let text = '';
  for (let n = 1; n <= pdf.numPages; n++) {
    for (const item of (await (await pdf.getPage(n)).getTextContent()).items) if ('str' in item) text += item.str;
  }
  return letters(text);
}

for (const name of ['tests/fixtures/math-cm.pdf', 'tests/fixtures/math-nouni.pdf', 'tests/fixtures/math-otf.pdf', 'public/ornek.pdf']) {
  test(`${name}: eski yazı silinir, yeni PDF'te hiçbir sembol eksilmez`, async () => {
    const { doc, bytes } = await convert(new Uint8Array(readFileSync(name)));
    expect(await textOf(doc.background)).toBe('');
    expect(await textOf(bytes)).toBe(letters(doc.pages.flatMap((p) => p.scene.glyphs.map((g) => g.sym)).join('')));
    // Yazı font olarak eklendiği için dosya şişmez.
    expect(bytes.length).toBeLessThan(500_000);
  });
}

test('grafiğin eğrisi ve eksenleri yerinde kalır, tablo ve kesir çizgileri elle çizilir', async () => {
  const { doc } = await convert(new Uint8Array(readFileSync('public/ornek.pdf')));
  const { scene, background } = doc.pages[0]!;
  // Tabloda üç çizgi (dikeyler satır satır parçalıdır), kesirlerde beş çizgi; eksenler bu listede yok.
  const plot = scene.glyphs.find((g) => g.sym === 'x' && g.box.x0 > 390 && g.box.y0 > 500)!;
  expect(scene.rules.filter((r) => Math.abs(r.box.y0 - plot.box.y1) < 6)).toEqual([]);
  expect(scene.rules.length).toBeGreaterThan(5);
  const { fnArray } = await background.getOperatorList();
  expect(fnArray.filter((op) => op === OPS.constructPath).length).toBeGreaterThan(3);
});

test('kopyalamaya karşı korunmuş PDF de çevrilir', async () => {
  const locked = await PDFDocument.load(readFileSync('tests/fixtures/math-cm.pdf'), { updateMetadata: false });
  locked.encrypt({ ownerPassword: 'sahip', userPassword: '' });
  const { doc, bytes } = await convert(await locked.save());
  expect(doc.pages[0]!.scene.glyphs.length).toBeGreaterThan(300);
  expect(await textOf(bytes)).toBe(letters(doc.pages[0]!.scene.glyphs.map((g) => g.sym).join('')));
});

test('kopyalanan metinde kelimeler bölünmez ve birleşmez', async () => {
  // Firefox metni pdf.js'in bulduğu aralıklardan kurar.
  const text = async (data: Uint8Array) => {
    const { items } = await (await (await openPdf(data.slice(), ASSETS)).getPage(1)).getTextContent();
    return items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('');
  };
  const source = new Uint8Array(readFileSync('public/ornek.pdf'));
  const { bytes } = await convert(source);
  const words = (await text(source)).match(/\p{L}{4,}/gu)!;
  const copied = new Set((await text(bytes)).match(/\p{L}+/gu));
  expect(words.length).toBeGreaterThan(30);
  expect(words.filter((w) => !copied.has(w))).toEqual([]);
});

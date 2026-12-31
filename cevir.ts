// Bir PDF'i sitenin yaptığı gibi el yazısına çevirir ve sonucu denetler: yeni PDF geri okunur, sembolleri sayılır.
// Kullanım: node scripts/cevir.ts girdi.pdf çıktı.pdf [harflerim.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { openDocument, writePage } from '../src/document.ts';
import { DEFAULT_STYLE, fromFile } from '../src/hand/store.ts';
import { createHand } from '../src/hand/write.ts';
import { writePdf } from '../src/pdf/export.ts';
import { openPdf } from '../src/pdf/open.ts';

const ASSETS = 'node_modules/pdfjs-dist/';
const [input, output, letters] = process.argv.slice(2);
if (!input || !output) throw new Error('Kullanım: node scripts/cevir.ts girdi.pdf çıktı.pdf [harflerim.json]');

const doc = (await openDocument(new File([readFileSync(input)], basename(input)), ASSETS, () => {}, () => false))!;
const hand = createHand(letters ? fromFile(readFileSync(letters, 'utf8')) : {}, DEFAULT_STYLE);
const pages = doc.pages.map((page) => ({ transform: page.transform, placed: writePage(page, hand) }));
const bytes = await writePdf(doc.background, pages);
writeFileSync(output, bytes);

const result = await openPdf(bytes.slice(), ASSETS);
let symbols = 0;
let lost = 0;
let unknown = 0;
let printed = 0;
for (const [i, { scene, background }] of doc.pages.entries()) {
  const count = new Map<string, number>();
  for (const { sym } of scene.glyphs) {
    symbols++;
    if (sym === null) unknown++;
    else for (const c of sym) count.set(c, (count.get(c) ?? 0) + 1);
  }
  // Yazı olarak eklenemeyen (hazır çizimi olmayan) semboller basılı biçimiyle, şekil olarak durur.
  for (const p of pages[i]!.placed.slice(0, scene.glyphs.length)) if (!p.stamp) printed++;
  for (const item of (await (await result.getPage(i + 1)).getTextContent()).items) {
    if ('str' in item) for (const c of item.str) if (c.trim()) count.set(c, (count.get(c) ?? 0) - 1);
  }
  lost += [...count.values()].reduce((sum, n) => sum + Math.max(0, n), 0);
  const left = (await background.getTextContent()).items.length;
  if (left > 0) console.log(`Sayfa ${i + 1}: eski yazıdan ${left} parça silinmemiş`);
}
console.log(
  `${basename(input)}: ${pages.length} sayfa, ${symbols} sembol | tanınmayan ${unknown}, basılı kalan ${printed}, eksik ${lost - (printed - unknown)}`,
  `| ${Math.round(readFileSync(input).length / 1024)} KB → ${Math.round(bytes.length / 1024)} KB`,
);
process.exit(0);

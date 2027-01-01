// Bir PDF'i sitenin yaptığı gibi el yazısına çevirir ve sonucu denetler: yeni PDF geri okunur, sembolleri sayılır.
// Kullanım: node scripts/cevir.ts girdi.pdf çıktı.pdf [harflerim.json] [--defter cizgili|kareli|duz] [--boy 8]
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { createCanvas } from '@napi-rs/canvas';
import { backgroundOf, looseOf, notebookOf, openDocument, paceFor, scannedPage, unreadPages, withPage, writePage, writeSheet } from '../src/document.ts';
import { DEFAULT_STYLE, fromFile } from '../src/hand/store.ts';
import { createHand, type Placed, type Style } from '../src/hand/write.ts';
import { DEFAULT_PAPER, type Paper } from '../src/notebook/paper.ts';
import { storyOf } from '../src/notebook/story.ts';
import { writeNotebook, writePdf } from '../src/pdf/export.ts';
import { openPdf } from '../src/pdf/open.ts';
import { readerOf } from '../src/scan/infer.ts';
import { pageImage } from '../src/scan/pages.ts';
import { readPage } from '../src/scan/read.ts';
import { isDoubtful } from '../src/scan/pages.ts';
import type { Glyph } from '../src/scene/merge.ts';
import { nodeRun } from './modeller.ts';

const ASSETS = 'node_modules/pdfjs-dist/';
const KINDS: Record<string, Paper['kind']> = { cizgili: 'lined', kareli: 'squared', duz: 'plain' };
const { positionals, values } = parseArgs({ allowPositionals: true, options: { defter: { type: 'string' }, boy: { type: 'string' }, ayar: { type: 'string' } } });
const [input, output, letters] = positionals;
if (!input || !output || (values.defter && !KINDS[values.defter])) {
  throw new Error('Kullanım: node scripts/cevir.ts girdi.pdf çıktı.pdf [harflerim.json] [--defter cizgili|kareli|duz] [--boy 8] [--ayar free=1,strikes=1,tired=0,flow=0]');
}

let doc = (await openDocument(new File([readFileSync(input)], basename(input)), ASSETS, () => {}, () => false))!;
if (unreadPages(doc).length > 0) {
  const reader = readerOf(nodeRun(Math.min(4, availableParallelism())));
  for (const page of unreadPages(doc)) {
    const image = await pageImage(page.original, (w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement);
    doc = withPage(doc, await scannedPage(doc, page.number, await readPage(reader, image), ASSETS));
    const { read, written } = doc.pages[page.number - 1]!.scan!;
    const doubtful = read!.pieces.filter((p) => isDoubtful(p, written.get(p.id)!));
    console.log(`Sayfa ${page.number} tarandı: ${read!.pieces.length} parça, ${doubtful.length} şüpheli: ${doubtful.map((p) => p.value || '(okunamadı)').join(' ¦ ')}`);
  }
}
const background = await backgroundOf(doc);
const alphabet = letters ? fromFile(readFileSync(letters, 'utf8')) : {};
const asked = Object.fromEntries((values.ayar ?? '').split(',').filter(Boolean).map((pair) => {
  const [name, value] = pair.split('=') as [keyof Style, string];
  return [name, typeof DEFAULT_STYLE[name] === 'boolean' ? value !== '0' : Number(value)];
}));
const style: Style = { ...DEFAULT_STYLE, ...asked };
const hand = createHand(alphabet, style);
/** Karalanan yanlış harfler PDF'ten gelmez, sayıma girmez. */
const real = (glyphs: Glyph[]) => glyphs.filter((g) => !g.struck);
const total = doc.pages.reduce((sum, p) => sum + p.scene.glyphs.length, 0);

/** Yazılan sayfalar: hangi semboller, hangi çizimlerle. */
let pages: { glyphs: Glyph[]; placed: Placed[] }[];
let bytes: Uint8Array;
let note = '';
if (values.defter) {
  const paper: Paper = { kind: KINDS[values.defter]!, pitch: Number(values.boy ?? DEFAULT_PAPER.pitch) };
  const story = storyOf(doc.pages.map((p) => p.scene));
  const sheets = notebookOf({ story, pace: paceFor(story, alphabet) }, story.blocks.filter((b) => !b.extra), paper, style);
  const written = sheets.map((sheet) => ({ placed: writeSheet(sheet, hand), clips: sheet.clips }));
  bytes = await writeNotebook(background, doc.pages.map((p) => p.transform), written, paper);
  pages = sheets.map((sheet, i) => ({ glyphs: sheet.scene.glyphs, placed: written[i]!.placed }));
  const extra = story.blocks.reduce((sum, b) => sum + (b.extra && b.kind === 'solid' ? b.strips.reduce((n, s) => n + s.glyphs.length, 0) : 0), 0);
  const missing = total - extra - story.dropped - sheets.reduce((sum, s) => sum + real(s.scene.glyphs).length, 0);
  note = ` | defterde ${sheets.length} sayfa; sayfa kenarında bırakılan ${extra}, birleşen satır sonu tiresi ${story.dropped}, akışta kaybolan ${missing}`;
} else {
  pages = doc.pages.map((page) => ({ glyphs: looseOf(page, hand).scene.glyphs, placed: writePage(page, hand) }));
  bytes = await writePdf(background, doc.pages.map((page, i) => ({ transform: page.transform, placed: pages[i]!.placed })));
}
writeFileSync(output, bytes);

const result = await openPdf(bytes.slice(), ASSETS);
let lost = 0;
let unknown = 0;
let printed = 0;
for (const [i, { glyphs, placed }] of pages.entries()) {
  const count = new Map<string, number>();
  for (const { sym } of real(glyphs)) {
    if (sym === null) unknown++;
    else for (const c of sym) count.set(c, (count.get(c) ?? 0) + 1);
  }
  // Yazı olarak eklenemeyen (hazır çizimi olmayan) semboller basılı biçimiyle, şekil olarak durur.
  for (const [k, p] of placed.slice(0, glyphs.length).entries()) if (!p.stamp && !glyphs[k]!.struck) printed++;
  for (const item of (await (await result.getPage(i + 1)).getTextContent()).items) {
    if ('str' in item) for (const c of item.str) if (c.trim()) count.set(c, (count.get(c) ?? 0) - 1);
  }
  lost += [...count.values()].reduce((sum, n) => sum + Math.max(0, n), 0);
}
for (const { number, background: behind } of doc.pages) {
  const left = (await behind.getTextContent()).items.length;
  if (left > 0) console.log(`Sayfa ${number}: eski yazıdan ${left} parça silinmemiş`);
}
const slips = pages.reduce((sum, { glyphs }) => sum + glyphs.filter((g, k) => g.struck && !glyphs[k - 1]?.struck).length, 0);
if (slips > 0) console.log(`Karalanan kelime: ${slips}`);
console.log(
  `${basename(input)}: ${doc.pages.length} sayfa, ${total} sembol | tanınmayan ${unknown}, basılı kalan ${printed}, eksik ${lost - (printed - unknown)}`,
  `| ${Math.round(readFileSync(input).length / 1024)} KB → ${Math.round(bytes.length / 1024)} KB${note}`,
);
process.exit(0);

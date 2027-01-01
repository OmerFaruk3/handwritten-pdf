// Tarama testlerinin verisini üretir: tests/fixtures/taranmis.pdf ve modellerin o sayfaya verdiği yanıtlar.
// Testler modelleri indirmez, kaydedilen yanıtları kullanır. Okuma kodu modellere bambaşka şeritler
// sormaya başlarsa yeniden çalıştırılır: node scripts/tarama-testi.ts   (pdflatex gerekir)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDocument } from '@cantoo/pdf-lib';
import { openDocument } from '../src/document.ts';
import { turn } from '../src/scan/image.ts';
import { readerOf } from '../src/scan/infer.ts';
import { pageImage, type MakeCanvas } from '../src/scan/pages.ts';
import { readPage } from '../src/scan/read.ts';
import { record } from '../tests/replay.ts';
import { nodeRun } from './modeller.ts';

const FIXTURES = 'tests/fixtures';
const dir = mkdtempSync(join(tmpdir(), 'tarama-'));
execFileSync('pdflatex', ['-interaction=batchmode', '-output-directory', dir, `${FIXTURES}/taranmis.tex`]);
execFileSync('pdftoppm', ['-r', '200', '-png', '-singlefile', join(dir, 'taranmis.pdf'), join(dir, 'sayfa')]);

// Tarayıcıdan çıkmış gibi: hafif eğik, kirli beyaz, grenli, JPEG.
const clean = await loadImage(join(dir, 'sayfa.png'));
const { width, height } = clean;
const canvas = createCanvas(width, height);
const context = canvas.getContext('2d');
context.fillStyle = '#fff';
context.fillRect(0, 0, width, height);
context.translate(width / 2, height / 2);
context.rotate((0.5 * Math.PI) / 180);
context.drawImage(clean, -width / 2, -height / 2);
const image = context.getImageData(0, 0, width, height);
let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < image.data.length; i += 4) {
  const value = 25 + (image.data[i]! / 255) * 215 + (random() + random() - 1) * 14;
  for (let c = 0; c < 3; c++) image.data[i + c] = value;
}
context.putImageData(image, 0, 0);

const original = await PDFDocument.load(readFileSync(join(dir, 'taranmis.pdf')));
const doc = await PDFDocument.create();
const { width: w, height: h } = original.getPage(0).getSize();
doc.addPage([w, h]).drawImage(await doc.embedJpg(await canvas.encode('jpeg', 55)), { x: 0, y: 0, width: w, height: h });
doc.addPage((await doc.copyPages(original, [0]))[0]!);
writeFileSync(`${FIXTURES}/taranmis.pdf`, await doc.save());

const opened = (await openDocument(new File([readFileSync(`${FIXTURES}/taranmis.pdf`)], 'taranmis.pdf'), 'node_modules/pdfjs-dist/', () => {}, () => false))!;
const { reader, answers } = record(readerOf(nodeRun(3)));
const page = await pageImage(opened.pages[0]!.original, createCanvas as unknown as MakeCanvas);
await readPage(reader, page);
// Yan yatmış sayfa da okunur: döndürülünce baş aşağı kalan hâli ayrıca sorulur.
await readPage(reader, turn(page, 1));
writeFileSync(`${FIXTURES}/taranmis-yanitlar.json`, JSON.stringify(answers));
console.log(`${answers.length} yanıt kaydedildi`);
process.exit(0);

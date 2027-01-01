// Sitenin görsellerini kendi koduyla üretir: açılıştaki basılı / el yazısı örneği ve simgeler.
// Kullanım: node scripts/gorseller.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { openDocument, writePage } from '../src/document.ts';
import { reader } from '../src/hand/alphabet.ts';
import { drawingBox, inkPath } from '../src/hand/ink.ts';
import { DEFAULT_STYLE } from '../src/hand/store.ts';
import { createHand, transformPath } from '../src/hand/write.ts';
import { centerX, centerY, height, type Box } from '../src/scene/geometry.ts';
import { svgPath } from '../src/scene/svg.ts';

const INK = '#1b2f7a';
const doc = (await openDocument(new File([readFileSync('public/ornek.pdf')], 'ornek.pdf'), 'node_modules/pdfjs-dist/', () => {}, () => false))!;
const page = doc.pages[0]!;
/** Örnek sayfadaki normal dağılım denklemi. */
const view: Box = { x0: 206, y0: 275, x1: 390, y1: 314 };
const inside = (b: Box) => centerX(b) > view.x0 && centerX(b) < view.x1 && centerY(b) > view.y0 && centerY(b) < view.y1;
const scene = { ...page.scene, glyphs: page.scene.glyphs.filter((g) => inside(g.box)), rules: page.scene.rules.filter((r) => inside(r.box)) };
const round = (d: string) => d.replace(/-?\d*\.\d+(e-?\d+)?/g, (n) => String(Number(Number(n).toFixed(2))));
const svg = (paths: string[], color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.x0} ${view.y0} ${view.x1 - view.x0} ${view.y1 - view.y0}"><path fill="${color}" d="${paths.map(round).join('')}"/></svg>\n`;

const printed = [
  ...scene.glyphs.map((g) => svgPath(g.outline)),
  // Kökün üst çizgisi `rules` içinde yoktur, kök işaretiyle birleşmiştir.
  ...page.scene.allRules.filter((r) => inside(r.box)).map(({ box }) => `M${box.x0} ${box.y0}H${box.x1}V${box.y1}H${box.x0}Z`),
];
writeFileSync('public/basili.svg', svg(printed, '#17181c'));
const placed = writePage({ ...page, scene }, createHand({}, { ...DEFAULT_STYLE, seed: 3 }));
writeFileSync('public/el-yazisi.svg', svg(placed.map((p) => svgPath([{ path: p.stamp ? p.stamp.path : p.path, matrix: p.stamp ? p.matrix : [1, 0, 0, 1, 0, 0] }])), INK));

// Simge: el yazısı bir integral. Telefonlar köşeleri kendileri yuvarladığı için zemin tam karedir.
const drawing = reader({})('∫')!.samples[0]!;
const b = drawingBox(drawing);
const scale = 64 / height(b);
const path = transformPath(inkPath(drawing, 0.09), [scale, 0, 0, scale, 50 - centerX(b) * scale, 50 - centerY(b) * scale]);
const d = round(svgPath([{ path, matrix: [1, 0, 0, 1, 0, 0] }]));
writeFileSync('public/simge.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="${INK}"/><path fill="#fff" d="${d}"/></svg>\n`);
const size = 180;
const canvas = createCanvas(size, size);
const c = canvas.getContext('2d');
c.fillStyle = INK;
c.fillRect(0, 0, size, size);
c.scale(size / 100, size / 100);
c.fillStyle = '#fff';
c.fill(new Path2D(d));
writeFileSync(`public/simge-${size}.png`, canvas.toBuffer('image/png'));
doc.close();

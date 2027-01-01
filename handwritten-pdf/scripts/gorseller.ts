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
/** Örnek sayfanın açılışta gösterilen parçası: başlıktan matrislere kadar. İki resim üst üste oturur. */
const view: Box = { x0: 52, y0: 44, x1: 543, y1: 470 };
const WIDE = 1400;
const zoom = WIDE / (view.x1 - view.x0);

function picture(file: string, paths: { d: string; color: string }[]) {
  const canvas = createCanvas(WIDE, Math.round((view.y1 - view.y0) * zoom));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.setTransform(zoom, 0, 0, zoom, -view.x0 * zoom, -view.y0 * zoom);
  for (const { d, color } of paths) {
    context.fillStyle = color;
    context.fill(new Path2D(d));
  }
  writeFileSync(`public/${file}`, canvas.toBuffer('image/webp', 82));
}

picture('ornek-basili.webp', [
  ...page.scene.glyphs.map((g) => ({ d: svgPath(g.tied ?? g.outline), color: '#17181c' })),
  // Kökün üst çizgisi `rules` içinde yoktur, kök işaretiyle birleşmiştir.
  ...page.scene.allRules.map(({ box }) => ({ d: `M${box.x0} ${box.y0}H${box.x1}V${box.y1}H${box.x0}Z`, color: '#17181c' })),
]);
picture(
  'ornek-el-yazisi.webp',
  writePage(page, createHand({}, { ...DEFAULT_STYLE, seed: 3 })).map((p) => ({
    d: svgPath([{ path: p.stamp ? p.stamp.path : p.path, matrix: p.stamp ? p.matrix : [1, 0, 0, 1, 0, 0] }]),
    color: p.color,
  })),
);

const round = (d: string) => d.replace(/-?\d*\.\d+(e-?\d+)?/g, (n) => String(Number(Number(n).toFixed(2))));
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

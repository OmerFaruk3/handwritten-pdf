import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';
import type { Drawing } from '../src/hand/ink.ts';
import { random } from '../src/hand/random.ts';
import { homography, project } from '../src/paper/image.ts';
import { CELL, cellsOf, EM, PAGE, type Sheet } from '../src/paper/layout.ts';
import { openPdf } from '../src/pdf/open.ts';

/** Doldurulmuş şablonun nasıl fotoğraflandığı. */
export interface Shot {
  width: number;
  height: number;
  /** Kâğıdın köşelerinin fotoğraftaki yeri, 0–1 arası oranlar: sol üst, sağ üst, sağ alt, sol alt. */
  corners: [number, number][];
  /** Kâğıdın kıvrılmasıyla noktaların en çok kaç mm kaydığı. */
  curl: number;
  /** Işığın bir köşeden öbürüne ne kadar azaldığı, 0–1. */
  shade: number;
  /** Işığın rengi: kâğıdın kırmızı, yeşil ve mavi parlaklığı. */
  light: [number, number, number];
  blur: number;
  noise: number;
  quality: number;
  pen: { color: string; width: number };
}

export const FLAT: Shot = {
  width: 2000,
  height: 2829,
  corners: [[0, 0], [1, 0], [1, 1], [0, 1]],
  curl: 0,
  shade: 0,
  light: [255, 255, 255],
  blur: 0,
  noise: 0,
  quality: 95,
  pen: { color: '#1a1a1e', width: 0.55 },
};

export const PHONE: Shot = {
  width: 2400,
  height: 3200,
  corners: [[0.1, 0.09], [0.93, 0.06], [0.97, 0.94], [0.05, 0.91]],
  curl: 1.6,
  shade: 0.45,
  light: [226, 214, 188],
  blur: 0.9,
  noise: 9,
  quality: 80,
  pen: { color: '#23357c', width: 0.5 },
};

const DENSITY = 12;

/** Şablonun bir sayfasını çizer, kutulara verilen çizimleri kalemle yazar. */
export async function fill(pdf: Uint8Array, sheet: Sheet, write: (sym: string, sample: number) => Drawing | null, pen: Shot['pen']): Promise<Canvas> {
  const doc = await openPdf(pdf.slice(), 'node_modules/pdfjs-dist/');
  const page = await doc.getPage(sheet.page);
  const viewport = page.getViewport({ scale: (DENSITY * 25.4) / 72 });
  const canvas = createCanvas(Math.round(PAGE.width * DENSITY), Math.round(PAGE.height * DENSITY));
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
  void doc.loadingTask.destroy();
  const context = canvas.getContext('2d');
  context.setTransform(DENSITY * EM, 0, 0, DENSITY * EM, 0, 0);
  context.lineCap = context.lineJoin = 'round';
  context.strokeStyle = context.fillStyle = pen.color;
  context.lineWidth = pen.width / EM;
  for (const cell of cellsOf(sheet.symbols)) {
    const drawing = write(cell.sym, cell.sample);
    for (const stroke of drawing ?? []) {
      const at = (i: number) => [cell.x / EM + stroke[i]!, (cell.y + CELL.baseline) / EM + stroke[i + 1]!] as const;
      context.beginPath();
      // Hiç uzunluğu olmayan çizgiyi tuval çizmez; kalem ise nokta bırakır.
      context.arc(...at(0), context.lineWidth / 2, 0, 7);
      context.fill();
      context.beginPath();
      for (let i = 0; i < stroke.length; i += 3) context.lineTo(...at(i));
      context.stroke();
    }
  }
  return canvas;
}

/** Sayfayı ahşap bir masanın üstünde, verilen açı ve ışıkla fotoğraflar. Sonuç gerçekten JPEG'e yazılıp okunur. */
export async function photograph(page: Canvas, shot: Shot, seed = 1): Promise<{ jpeg: Buffer; rgba: Uint8ClampedArray; width: number; height: number }> {
  const { width, height } = shot;
  // Tuvalin özelliklerine her noktada sormak benzetimi on kat yavaşlatır.
  const [pageWidth, pageHeight] = [page.width, page.height];
  const flat = page.getContext('2d').getImageData(0, 0, page.width, page.height).data;
  const back = homography(
    shot.corners.map(([x, y]) => [x * width, y * height]),
    [[0, 0], [PAGE.width, 0], [PAGE.width, PAGE.height], [0, PAGE.height]],
  )!;
  const photo = createCanvas(width, height);
  const context = photo.getContext('2d');
  const pixels = new Uint8ClampedArray(width * height * 4);
  const r = random(seed);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let [u, v] = project(back, x + 0.5, y + 0.5);
      const bend = Math.sin((Math.PI * v) / PAGE.height + 0.4) * Math.cos((1.3 * Math.PI * u) / PAGE.width);
      u += shot.curl * bend;
      v += shot.curl * 0.8 * Math.sin((1.6 * Math.PI * u) / PAGE.width) * Math.sin((Math.PI * v) / PAGE.height);
      const light = 1 - shot.shade * (0.6 * (x / width) + 0.4 * (y / height)) - (shot.shade > 0 && x + 0.6 * y < 0.5 * width ? 0.12 : 0);
      const grain = shot.noise * (r() + r() - 1);
      const p = (y * width + x) * 4;
      const [i, j] = [u * DENSITY - 0.5, v * DENSITY - 0.5];
      const [i0, j0] = [Math.floor(i), Math.floor(j)];
      for (let c = 0; c < 3; c++) {
        let value: number;
        if (i0 < 0 || j0 < 0 || i0 >= pageWidth - 1 || j0 >= pageHeight - 1) {
          value = [120, 84, 56][c]! + 18 * Math.sin(y / 7 + 3 * Math.sin(x / 190));
        } else {
          const q = (j0 * pageWidth + i0) * 4 + c;
          const [fx, fy] = [i - i0, j - j0];
          const row = pageWidth * 4;
          value = (flat[q]! * (1 - fx) + flat[q + 4]! * fx) * (1 - fy) + (flat[q + row]! * (1 - fx) + flat[q + row + 4]! * fx) * fy;
          // Hiçbir kalem veya toner fotoğrafta tam siyah çıkmaz.
          value = ((30 + value * 0.88) * shot.light[c]!) / 255;
        }
        pixels[p + c] = value * light + grain;
      }
      pixels[p + 3] = 255;
    }
  }
  const image = context.createImageData(width, height);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  const soft = createCanvas(width, height);
  const ink = soft.getContext('2d');
  if (shot.blur > 0) ink.filter = `blur(${shot.blur}px)`;
  ink.drawImage(photo, 0, 0);
  const jpeg = soft.toBuffer('image/jpeg', shot.quality);
  const loaded = await loadImage(jpeg);
  ink.filter = 'none';
  ink.drawImage(loaded, 0, 0);
  return { jpeg, rgba: ink.getImageData(0, 0, width, height).data, width, height };
}

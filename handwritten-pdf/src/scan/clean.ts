import { blobs, darkSpots, shrink, type Gray } from '../paper/image.ts';
import type { Box } from '../scene/geometry.ts';
import type { Color } from './image.ts';

/** Düzeltilmiş sayfa. Kâğıt beyaz (255), satırlar yatay. */
export interface Clean {
  width: number;
  height: number;
  gray: Gray;
  color: Color;
  /** Mürekkep olan noktalar. */
  ink: Uint8Array;
}

/** Zemin haritasının bir karesi kaç nokta. */
const CELL = 24;

/** Kâğıdın her yerdeki parlaklığı, renk kanalı başına. `skip` içindeki yerler (resimler) çevreden tahmin edilir. */
function paperMap(image: Color, skip: Box[]) {
  const [cols, rows] = [Math.ceil(image.width / CELL), Math.ceil(image.height / CELL)];
  const map = [0, 1, 2].map(() => new Float32Array(cols * rows));
  const known = new Uint8Array(cols * rows);
  const count = new Uint32Array(256);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [x0, y0, x1, y1] = [c * CELL, r * CELL, Math.min(image.width, (c + 1) * CELL), Math.min(image.height, (r + 1) * CELL)];
      if (skip.some((b) => b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0)) continue;
      known[r * cols + c] = 1;
      for (let channel = 0; channel < 3; channel++) {
        count.fill(0);
        for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) count[image.data[(y * image.width + x) * 4 + channel]!]!++;
        // Karenin en parlak beşte biri kâğıttır; en üstteki birkaç nokta gürültü olabilir.
        let left = Math.ceil((y1 - y0) / 2) * Math.ceil((x1 - x0) / 2) * 0.2;
        let v = 255;
        while (v > 0 && (left -= count[v]!) > 0) v--;
        map[channel]![r * cols + c] = v;
      }
    }
  }
  return map.map((cells) => spreadPaper(cells, known, cols, rows));
}

/** Koyu kareler (kalın başlık, resim) çevrelerindeki kâğıdın değerini alır, sonra harita yumuşatılır. */
function spreadPaper(cells: Float32Array, known: Uint8Array, cols: number, rows: number) {
  const sorted = [...cells.filter((_, i) => known[i])].sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length * 0.5)] ?? 255;
  const level = new Float32Array(cells.length);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let [sum, n] = [0, 0];
      for (let reach = 2; n === 0 && reach < Math.max(cols, rows); reach *= 2) {
        const near: number[] = [];
        for (let j = Math.max(0, r - reach); j <= Math.min(rows - 1, r + reach); j++) {
          for (let i = Math.max(0, c - reach); i <= Math.min(cols - 1, c + reach); i++) if (known[j * cols + i]) near.push(cells[j * cols + i]!);
        }
        if (near.length < 4) continue;
        near.sort((a, b) => a - b);
        for (const v of near.slice(Math.floor(near.length * 0.5))) [sum, n] = [sum + v, n + 1];
      }
      level[r * cols + c] = Math.max(40, n > 0 ? sum / n : typical);
    }
  }
  return (x: number, y: number) => {
    const u = Math.min(cols - 1, Math.max(0, x / CELL - 0.5));
    const v = Math.min(rows - 1, Math.max(0, y / CELL - 0.5));
    const [i, j] = [Math.min(cols - 2, Math.floor(u)), Math.min(rows - 2, Math.floor(v))];
    const [a, b] = [Math.max(0, i), Math.max(0, j)];
    const [fx, fy] = [cols > 1 ? u - a : 0, rows > 1 ? v - b : 0];
    const at = (p: number, q: number) => level[Math.min(rows - 1, q) * cols + Math.min(cols - 1, p)]!;
    return (at(a, b) * (1 - fx) + at(a + 1, b) * fx) * (1 - fy) + (at(a, b + 1) * (1 - fx) + at(a + 1, b + 1) * fx) * fy;
  };
}

/** Gölgeyi ve kâğıdın rengini giderir. `pictures`: kâğıt sayılmayacak yerler. */
export function whiten(image: Color, pictures: Box[] = []): Clean {
  const { width, height } = image;
  const paper = paperMap(image, pictures);
  const color: Color = { width, height, data: new Uint8ClampedArray(image.data.length) };
  const gray: Gray = { width, height, data: new Uint8Array(width * height) };
  const scale = new Float32Array(3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      // Harita yavaş değişir; dört noktada bir sormak yeter.
      if (x % 4 === 0) for (let c = 0; c < 3; c++) scale[c] = 262 / paper[c]!(x + 2, y);
      let dark = 255;
      for (let c = 0; c < 3; c++) {
        const v = Math.min(255, image.data[p + c]! * scale[c]!);
        color.data[p + c] = v;
        if (v < dark) dark = v;
      }
      color.data[p + 3] = 255;
      gray.data[y * width + x] = dark;
    }
  }
  return { width, height, gray, color, ink: inkOf(gray) };
}

/** Mürekkep: çevresinden belirgin koyu noktalar ve büyük koyu alanların içi. */
function inkOf(gray: Gray): Uint8Array {
  const ink = darkSpots(gray, 40, 0.82);
  for (let i = 0; i < ink.length; i++) {
    const v = gray.data[i]!;
    if (v < 110) ink[i] = 1;
    else if (v > 205) ink[i] = 0;
  }
  return ink;
}

// ─── Eğrilik ─────────────────────────────────────────────────────────────────

/** Satırların eğimi: sayfanın bütünü ve üstten alta değişimi. */
export interface Tilt {
  /** Radyan; artı değer, satırın sağa doğru aşağı indiğini gösterir. */
  angle: number;
  /** Sayfanın eşit aralıklı yüksekliklerinde kalan eğim. */
  bands: number[];
  /** Satırlar yukarıdan aşağı akıyor: sayfa yan yatmış. */
  sideways: boolean;
}

const BANDS = 7;

/** Satır aralarının en boş göründüğü açıyı arar. */
export function tiltOf(image: Color): Tilt {
  const { gray, ink, width, height } = whiten(image);
  const factor = Math.max(1, Math.round(width / 850));
  const small = shrink({ width, height, data: Uint8Array.from(ink, (v) => (v ? 0 : 255)) }, factor);
  const mask = Uint8Array.from(small.data, (v) => (v < 170 ? 1 : 0));
  // Yalnızca harf boyundaki parçalar: şekiller ve çizgiler açıyı yanıltır.
  const limit = Math.max(gray.width, gray.height) / factor / 25;
  const xs: number[] = [];
  const ys: number[] = [];
  let letters = 0;
  for (const b of blobs(mask, small.width, small.height)) {
    if (Math.min(b.y1 - b.y0, b.x1 - b.x0) > limit || Math.max(b.y1 - b.y0, b.x1 - b.x0) > limit * 6 || b.pixels.length < 4) continue;
    letters++;
    for (const p of b.pixels) {
      // Tam sayı konumlar 0° açıda satırlara kusursuz oturur ve o açıyı kayırır; noktalar bu yüzden dağıtılır.
      const n = xs.length;
      xs.push((p % small.width) + ((n * 0.7548777) % 1));
      ys.push(Math.floor(p / small.width) + ((n * 0.5698403) % 1));
    }
  }
  if (xs.length < 300) return { angle: 0, bands: [], sideways: false };
  const all = xs.map((_, i) => i);
  const across = { at: xs.map((x) => x - small.width / 2), down: ys, length: small.height };
  const upright = { at: ys.map((y) => y - small.height / 2), down: xs, length: small.width };
  const [lying, standing] = [across, upright].map(({ at, down, length }) => search(at, down, all, length, 0, 0.1)) as [Found, Found];
  const angleOf = (own: number[], center: number, range: number) => search(across.at, across.down, own, across.length, center, range).angle;
  const { angle } = lying;
  const bands = Array.from({ length: BANDS }, (_, k) => {
    const middle = ((k + 0.5) / BANDS) * small.height;
    const own = all.filter((i) => Math.abs(ys[i]! - middle) < small.height / BANDS);
    return own.length < 400 ? null : angleOf(own, angle, 0.02) - angle;
  });
  // Birkaç harften yön çıkmaz.
  return { angle, bands: bridge(bands), sideways: letters > 60 && standing.sharpness > 1.3 * lying.sharpness };
}

/** Yazısı az olan bantlar komşularından tahmin edilir; tek başına sapan bant düzeltilir. */
function bridge(bands: (number | null)[]): number[] {
  const filled = bands.map((b, i) => {
    if (b !== null) return b;
    const before = bands.slice(0, i).findLast((v) => v !== null) ?? null;
    const after = bands.slice(i + 1).find((v) => v !== null) ?? null;
    return before === null ? (after ?? 0) : after === null ? before : (before + after) / 2;
  });
  return filled.map((_, i) => {
    const near = [filled[Math.max(0, i - 1)]!, filled[i]!, filled[Math.min(filled.length - 1, i + 1)]!].sort((a, b) => a - b);
    return near[1]!;
  });
}

interface Found {
  angle: number;
  /** Satırlarla araları ne kadar keskin ayrılıyor. */
  sharpness: number;
}

function search(xs: number[], ys: number[], use: number[], height: number, center: number, range: number): Found {
  const rows = new Float64Array(height * 2);
  const score = (angle: number) => {
    rows.fill(0);
    const slope = Math.tan(angle);
    for (const i of use) {
      // Komşu iki satıra paylaştırmak, puanı küçük açılarda da düzgün değiştirir.
      const v = ys[i]! - xs[i]! * slope + height / 2;
      const r = Math.floor(v);
      if (r < 0 || r + 1 >= rows.length) continue;
      rows[r]! += r + 1 - v;
      rows[r + 1]! += v - r;
    }
    let sum = 0;
    for (let r = 1; r < rows.length; r++) sum += (rows[r]! - rows[r - 1]!) ** 2;
    return sum;
  };
  let best = center;
  let sharpness = 0;
  for (let step = range / 8; step > 0.0002; step /= 3) {
    let top = -1;
    const from = best;
    for (let k = -8; k <= 8; k++) {
      const s = score(from + k * step);
      if (s > top) [top, best] = [s, from + k * step];
    }
    sharpness = top;
  }
  return { angle: best, sharpness };
}

/** Düzeltilmiş sayfadaki noktanın taranmış görüntüdeki yeri. */
export function beforeStraighten(tilt: Tilt, width: number, height: number): (x: number, y: number) => [number, number] {
  const [cos, sin] = [Math.cos(tilt.angle), Math.sin(tilt.angle)];
  const [cx, cy] = [width / 2, height / 2];
  let row = NaN;
  let extra = 0;
  return (x, y) => {
    if (y !== row && tilt.bands.length > 0) {
      const at = Math.min(BANDS - 1, Math.max(0, (y / height) * BANDS - 0.5));
      const k = Math.min(BANDS - 2, Math.floor(at));
      extra = Math.tan(tilt.bands[k]! * (1 - at + k) + tilt.bands[k + 1]! * (at - k));
      row = y;
    }
    const [dx, dy] = [x - cx, y - cy + (x - cx) * extra];
    return [cos * dx - sin * dy + cx, sin * dx + cos * dy + cy];
  };
}

/** Sayfayı, satırları yatay olacak biçimde yeniden örnekler. Kâğıdın dışı beyaz olur. */
export function straighten(image: Color, tilt: Tilt): Color {
  const worst = Math.max(Math.abs(tilt.angle), ...tilt.bands.map((b) => Math.abs(b + tilt.angle)));
  // Bir satır boyunca bir noktadan az sapma için görüntüyü bulanıklaştırmaya değmez.
  if (worst * image.width < 1) return image;
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length).fill(255);
  const source = beforeStraighten(tilt, width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [u, v] = source(x, y);
      const [i, j] = [Math.floor(u), Math.floor(v)];
      if (i < 0 || j < 0 || i >= width - 1 || j >= height - 1) continue;
      const [fx, fy] = [u - i, v - j];
      const p = (j * width + i) * 4;
      const q = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        out[q + c] = (data[p + c]! * (1 - fx) + data[p + 4 + c]! * fx) * (1 - fy) + (data[p + width * 4 + c]! * (1 - fx) + data[p + width * 4 + 4 + c]! * fx) * fy;
      }
    }
  }
  return { width, height, data: out };
}

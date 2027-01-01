import { apply, type Matrix } from '../scene/geometry.ts';

/** Gri görüntü. 0 siyah, 255 kâğıt beyazı. */
export interface Gray {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Düzlemi başka açıdan görülen düzleme taşıyan dönüşüm; dokuz sayı, satır satır. */
export type Homography = readonly number[];

/**
 * Renkli fotoğrafı griye çevirir. Her renk kanalı kâğıdın kendi rengine göre ölçeklenir ve en koyusu alınır:
 * sarı ışıkta çekilmiş kâğıt beyaz, mavi veya kırmızı kalem koyu görünür.
 */
export function toGray(rgba: ArrayLike<number>, width: number, height: number): Gray {
  const white = [0, 1, 2].map((channel) => {
    const count = new Uint32Array(256);
    let n = 0;
    for (let i = channel; i < rgba.length; i += 4 * 37) {
      count[rgba[i]!]!++;
      n++;
    }
    let left = n * 0.15;
    let v = 255;
    while (v > 1 && (left -= count[v]!) > 0) v--;
    return Math.max(40, v);
  });
  const scale = white.map((w) => Uint8Array.from({ length: 256 }, (_, v) => Math.min(255, Math.round((v * 255) / w))));
  const data = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    data[i] = Math.min(scale[0]![rgba[p]!]!, scale[1]![rgba[p + 1]!]!, scale[2]![rgba[p + 2]!]!);
  }
  return { width, height, data };
}

/** Görüntüyü tam sayı oranında küçültür; her nokta karşılık geldiği karenin ortalamasıdır. */
export function shrink(image: Gray, factor: number): Gray {
  if (factor <= 1) return image;
  const [width, height] = [Math.floor(image.width / factor), Math.floor(image.height / factor)];
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let j = 0; j < factor; j++) {
        const row = (y * factor + j) * image.width + x * factor;
        for (let i = 0; i < factor; i++) sum += image.data[row + i]!;
      }
      data[y * width + x] = sum / (factor * factor);
    }
  }
  return { width, height, data };
}

/** Çevresine göre belirgin koyu olan noktalar. Eşik yerel ortalamadır, bu yüzden gölge sonucu bozmaz. */
export function darkSpots(image: Gray, window: number, ratio: number): Uint8Array {
  const { width, height, data } = image;
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += data[y * width + x]!;
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1]! + row;
    }
  }
  const out = new Uint8Array(width * height);
  const half = Math.round(window / 2);
  for (let y = 0; y < height; y++) {
    const [y0, y1] = [Math.max(0, y - half), Math.min(height, y + half + 1)];
    for (let x = 0; x < width; x++) {
      const [x0, x1] = [Math.max(0, x - half), Math.min(width, x + half + 1)];
      const sum = sums[y1 * (width + 1) + x1]! - sums[y0 * (width + 1) + x1]! - sums[y1 * (width + 1) + x0]! + sums[y0 * (width + 1) + x0]!;
      if (data[y * width + x]! * (x1 - x0) * (y1 - y0) < sum * ratio) out[y * width + x] = 1;
    }
  }
  return out;
}

export interface Blob {
  pixels: number[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Ağırlık merkezi. */
  cx: number;
  cy: number;
}

/** Birbirine değen noktaları (çapraz dahil) öbeklere ayırır. */
export function blobs(mask: Uint8Array, width: number, height: number): Blob[] {
  const seen = new Uint8Array(mask.length);
  const found: Blob[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const pixels = [start];
    seen[start] = 1;
    const b: Blob = { pixels, x0: width, y0: height, x1: 0, y1: 0, cx: 0, cy: 0 };
    for (let k = 0; k < pixels.length; k++) {
      const p = pixels[k]!;
      const x = p % width;
      const y = (p - x) / width;
      b.x0 = Math.min(b.x0, x);
      b.x1 = Math.max(b.x1, x + 1);
      b.y0 = Math.min(b.y0, y);
      b.y1 = Math.max(b.y1, y + 1);
      b.cx += x + 0.5;
      b.cy += y + 0.5;
      for (let j = Math.max(0, y - 1); j <= Math.min(height - 1, y + 1); j++) {
        for (let i = Math.max(0, x - 1); i <= Math.min(width - 1, x + 1); i++) {
          const q = j * width + i;
          if (!mask[q] || seen[q]) continue;
          seen[q] = 1;
          pixels.push(q);
        }
      }
    }
    b.cx /= pixels.length;
    b.cy /= pixels.length;
    found.push(b);
  }
  return found;
}

/** `from` noktalarını sırasıyla `to` noktalarına taşıyan dönüşüm. Noktalar dörtgen değilse null. */
export function homography(from: [number, number][], to: [number, number][]): Homography | null {
  const rows: number[][] = [];
  from.forEach(([x, y], i) => {
    const [u, v] = to[i]!;
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let c = 0; c < 8; c++) {
    let pivot = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(rows[r]![c]!) > Math.abs(rows[pivot]![c]!)) pivot = r;
    [rows[c], rows[pivot]] = [rows[pivot]!, rows[c]!];
    const top = rows[c]!;
    if (Math.abs(top[c]!) < 1e-9) return null;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = rows[r]![c]! / top[c]!;
      for (let i = c; i < 9; i++) rows[r]![i]! -= k * top[i]!;
    }
  }
  return [...rows.map((row, i) => row[8]! / row[i]!), 1];
}

export function project(h: Homography, x: number, y: number): [number, number] {
  const w = h[6]! * x + h[7]! * y + h[8]!;
  return [(h[0]! * x + h[1]! * y + h[2]!) / w, (h[3]! * x + h[4]! * y + h[5]!) / w];
}

/** Kâğıttaki bir dikdörtgeni düz ve dik bakılmış gibi yeniden örnekler. `at`: çıktının noktasını kâğıda taşır. */
export function unwarp(image: Gray, h: Homography, at: Matrix, width: number, height: number): Gray {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [u, v] = project(h, ...apply(at, x + 0.5, y + 0.5));
      data[y * width + x] = sample(image, u - 0.5, v - 0.5);
    }
  }
  return { width, height, data };
}

/** Dört komşu noktanın ağırlıklı ortalaması; görüntünün dışı beyazdır. */
function sample({ width, height, data }: Gray, x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  if (i < 0 || j < 0 || i >= width - 1 || j >= height - 1) return 255;
  const [fx, fy] = [x - i, y - j];
  const p = j * width + i;
  return (data[p]! * (1 - fx) + data[p + 1]! * fx) * (1 - fy) + (data[p + width]! * (1 - fx) + data[p + width + 1]! * fx) * fy;
}

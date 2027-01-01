import type { Gray } from '../paper/image.ts';

/** Renkli görüntü; her nokta dört bayt. */
export interface Color {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** Saat yönünde çeyrek turlarla döndürür. */
export function turn(image: Color, quarters: 1 | 2): Color {
  const { width: w, height: h } = image;
  const from = new Uint32Array(image.data.buffer, image.data.byteOffset, w * h);
  const to = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) to[quarters === 2 ? w * h - 1 - (y * w + x) : x * h + h - 1 - y] = from[y * w + x]!;
  const data = new Uint8ClampedArray(to.buffer);
  return quarters === 2 ? { width: w, height: h, data } : { width: h, height: w, data };
}

/** Bir yöndeki örnekleme: her çıktı noktası hangi girdilerin hangi ağırlıkla ortalaması. */
function weights(from: number, to: number, sharp: boolean): { start: number; w: Float32Array }[] {
  const scale = from / to;
  // Küçültürken komşuların hepsi katılır; yoksa ince çizgiler kaybolur.
  const step = Math.max(1, scale);
  const reach = step * (sharp ? 2 : 1);
  const weight = sharp ? cubic : (t: number) => Math.max(0, 1 - t);
  return Array.from({ length: to }, (_, i) => {
    const center = (i + 0.5) * scale;
    const start = Math.max(0, Math.floor(center - reach + 0.5));
    const end = Math.min(from, Math.max(start + 1, Math.floor(center + reach + 0.5)));
    const w = new Float32Array(end - start);
    let sum = 0;
    for (let k = start; k < end; k++) sum += w[k - start] = weight(Math.abs(k + 0.5 - center) / step);
    if (sum === 0) w.fill(1 / w.length);
    else for (let k = 0; k < w.length; k++) w[k]! /= sum;
    return { start, w };
  });
}

/** Kenarları keskin tutan örnekleme eğrisi. */
const cubic = (t: number) => (t < 1 ? (1.5 * t - 2.5) * t * t + 1 : t < 2 ? ((-0.5 * t + 2.5) * t - 4) * t + 2 : 0);

/** Yumuşatarak boyutlandırır; sonuç 0-255 arası ondalıklı değerlerdir. `sharp`: ince ayrıntıyı daha iyi korur. */
export function resize(image: Gray, width: number, height: number, sharp = false): Float32Array {
  const across = weights(image.width, width, sharp);
  const down = weights(image.height, height, sharp);
  const wide = new Float32Array(width * image.height);
  for (let y = 0; y < image.height; y++) {
    const row = y * image.width;
    for (let x = 0; x < width; x++) {
      const { start, w } = across[x]!;
      let sum = 0;
      for (let k = 0; k < w.length; k++) sum += image.data[row + start + k]! * w[k]!;
      wide[y * width + x] = sum;
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const { start, w } = down[y]!;
    for (let k = 0; k < w.length; k++) {
      const row = (start + k) * width;
      for (let x = 0; x < width; x++) out[y * width + x]! += wide[row + x]! * w[k]!;
    }
  }
  return out;
}

/** Görüntünün bir parçası; dışarı taşan yer beyazdır. */
export function crop(image: Gray, x0: number, y0: number, x1: number, y1: number): Gray {
  [x0, y0, x1, y1] = [Math.floor(x0), Math.floor(y0), Math.ceil(x1), Math.ceil(y1)];
  const [width, height] = [Math.max(1, x1 - x0), Math.max(1, y1 - y0)];
  const data = new Uint8Array(width * height).fill(255);
  for (let y = Math.max(0, -y0); y < Math.min(height, image.height - y0); y++) {
    const [from, to] = [Math.max(0, x0), Math.min(image.width, x1)];
    if (to > from) data.set(image.data.subarray((y + y0) * image.width + from, (y + y0) * image.width + to), y * width + from - x0);
  }
  return { width, height, data };
}

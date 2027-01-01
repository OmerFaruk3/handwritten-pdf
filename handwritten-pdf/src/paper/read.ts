import type { Drawing } from '../hand/ink.ts';
import { findSheet } from './find.ts';
import { blobs, unwarp, type Gray } from './image.ts';
import { CELL, cellsOf, EM, type Cell, type Sheet } from './layout.ts';
import { isLined } from '../ui/letters.ts';
import { trace, type Point } from './trace.ts';

export interface Sample {
  sym: string;
  drawing: Drawing;
  /** Harf kutunun kenarına değiyor, taşan bölümü kesilmiş olabilir. */
  cut: boolean;
}

export type Reading =
  | { ok: true; sheet: Sheet; samples: Sample[]; /** Boş bırakılan kutu sayısı. */ empty: number }
  | { ok: false; problem: 'corners' | 'code' };

/** Kutular bu çözünürlükte yeniden örneklenir: milimetrede nokta. */
const DENSITY = 12;
/** Kutunun çevresinde aranan pay, mm. */
const MARGIN = 4;
/** Kutu çizgisinin iç kenarına bırakılan pay, mm. */
const INSET = 0.55;

/** Kendisi bir iki benek büyüklüğünde olan semboller. */
const SPECK = /^[.,·˙¨•'’′":;…]$/;

/** Doldurulmuş şablonun fotoğrafından harfleri okur. */
export function readSheet(image: Gray): Reading {
  const found = findSheet(image);
  if (!found.sheet) return { ok: false, problem: found.problem };
  const cells = cellsOf(found.sheet.symbols);
  const patches = cells.map((cell) => {
    const [w, h] = [CELL.width + 2 * MARGIN, CELL.height + 2 * MARGIN].map((v) => Math.round(v * DENSITY)) as [number, number];
    return darkness(unwarp(image, found.toImage, [1 / DENSITY, 0, 0, 1 / DENSITY, cell.x - MARGIN, cell.y - MARGIN], w, h));
  });
  const frames = locate(cells, patches);
  const inks = patches.map((patch, i) => findInk(patch, frames[i]!, isLined(cells[i]!.sym)));

  // Kalemin koyuluğu sayfanın bütününden öğrenilir: arkadan görünen yazı ve lekeler ondan belirgin biçimde açıktır.
  const levels = inks.flatMap((ink) => ink.blobs.map((b) => b.level)).sort((a, b) => a - b);
  const pen = levels[Math.floor(levels.length * 0.6)] ?? 1;
  const traced = inks.map((ink) => {
    const kept = ink.blobs.filter((b) => b.level > (Math.max(b.x1 - b.x0, b.y1 - b.y0) < DENSITY ? 0.36 : 0.5) * pen);
    return { ink, strokes: kept.map((b) => ({ blob: b, paths: trace(b.mask, ink.width, ink.height) })) };
  });
  const widths = traced.flatMap((t) => t.strokes.flatMap((s) => s.paths.flatMap((p) => p.map(([, , r]) => r)))).sort((a, b) => a - b);
  const half = widths[Math.floor(widths.length / 2)] ?? 3;

  const samples: Sample[] = [];
  let empty = 0;
  traced.forEach(({ strokes }, i) => {
    const drawing = strokes.flatMap(({ blob, paths }) => {
      // Kalemin bir kez değdiği yer noktadır.
      const size = Math.max(blob.x1 - blob.x0, blob.y1 - blob.y0);
      if (size < 4.6 * half) return [[blob.cx, blob.cy, half] as Point].map((p) => [p]);
      return paths;
    });
    // Harf kutusunda yalnızca benek varsa o kâğıdın lekesidir, kutu boştur.
    if (drawing.length === 0 || (!SPECK.test(cells[i]!.sym) && drawing.every((path) => path.length === 1))) {
      empty++;
      return;
    }
    samples.push({ sym: cells[i]!.sym, drawing: drawing.map((path) => toStroke(path, half)), cut: strokes.some((s) => s.blob.cut) });
  });
  return { ok: true, sheet: found.sheet, samples, empty };
}

interface Patch {
  width: number;
  height: number;
  /** Kâğıda göre koyuluk: 0 kâğıt, 1 simsiyah. */
  data: Float32Array;
}

/** Kâğıdın yerel parlaklığını bulup koyuluğa çevirir; yumuşak gölgeler böylece silinir. */
function darkness({ width, height, data }: Gray): Patch {
  const n = 4;
  const paper = Array.from({ length: n * n }, (_, k) => {
    const [i, j] = [k % n, Math.floor(k / n)];
    const count = new Uint32Array(256);
    let total = 0;
    for (let y = Math.floor((j * height) / n); y < Math.floor(((j + 1) * height) / n); y += 2) {
      for (let x = Math.floor((i * width) / n); x < Math.floor(((i + 1) * width) / n); x += 2) {
        count[data[y * width + x]!]!++;
        total++;
      }
    }
    let left = total * 0.2;
    let v = 255;
    while (v > 1 && (left -= count[v]!) > 0) v--;
    return v;
  });
  const out = new Float32Array(data.length);
  for (let y = 0; y < height; y++) {
    const v = Math.min(n - 1.001, Math.max(0, ((y + 0.5) * n) / height - 0.5));
    const j = Math.floor(v);
    for (let x = 0; x < width; x++) {
      const u = Math.min(n - 1.001, Math.max(0, ((x + 0.5) * n) / width - 0.5));
      const i = Math.floor(u);
      const [fu, fv] = [u - i, v - j];
      const level =
        (paper[j * n + i]! * (1 - fu) + paper[j * n + i + 1]! * fu) * (1 - fv) + (paper[(j + 1) * n + i]! * (1 - fu) + paper[(j + 1) * n + i + 1]! * fu) * fv;
      out[y * width + x] = Math.max(0, 1 - data[y * width + x]! / Math.max(level, 1));
    }
  }
  return { width, height, data: out };
}

/** Dört komşu noktanın ağırlıklı ortalaması. */
function at({ width, height, data }: Patch, x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  if (i < 0 || j < 0 || i >= width - 1 || j >= height - 1) return 0;
  const [fx, fy] = [x - i, y - j];
  const p = j * width + i;
  return (data[p]! * (1 - fx) + data[p + 1]! * fx) * (1 - fy) + (data[p + width]! * (1 - fx) + data[p + width + 1]! * fx) * fy;
}

/** Kutunun köşelerinin beklenen yerden kayması: sol üst, sağ üst, sağ alt, sol alt; mm. */
type Frame = [x: number, y: number][];

/**
 * Kâğıt kıvrılmışsa kutular hesaplanan yerden kayar. Kutunun basılı çizgileri aranarak gerçek yeri bulunur.
 * `guess` beklenen kayma, `reach` onun iki yanında aranan uzaklıktır; mm.
 */
function findFrame(patch: Patch, guess: [x: number, y: number], reach: [x: number, y: number]): Frame | null {
  const { width, height, data } = patch;
  const [m, w, h] = [MARGIN, CELL.width, CELL.height].map((v) => v * DENSITY) as [number, number, number];
  /** Kutunun boyunca toplanan koyuluk; `from`–`to` kutunun hangi bölümüne bakıldığı, `slope` çizginin eğimi. */
  const profile = (vertical: boolean, from: number, to: number, slope: number) => {
    const line = new Float32Array(vertical ? width : height);
    const size = vertical ? h : w;
    const [start, end] = [Math.round(m + from * size), Math.round(m + to * size)];
    for (let along = start; along < end; along++) {
      const lean = Math.round(slope * (along - m - size / 2));
      for (let across = Math.max(0, -lean); across < line.length - Math.max(0, lean); across++) {
        const at = across + lean;
        // Tek bir kalın harf çizgisi kutu kenarı sanılmasın diye koyuluk sınırlanır.
        line[across]! += Math.min(data[vertical ? along * width + at : at * width + along]!, 0.5) / (end - start);
      }
    }
    return line;
  };
  const strength = (line: Float32Array, at: number) => Math.max(line[at - 1] ?? 0, line[at + 1] ?? 0) + (line[at] ?? 0);

  /** Karşılıklı iki kenar: her birinin iki ucundaki kayma. */
  const sides = (vertical: boolean): [[number, number], [number, number]] | null => {
    const size = vertical ? w : h;
    const [middle, far] = [guess[vertical ? 0 : 1], reach[vertical ? 0 : 1]].map((v) => Math.round(v * DENSITY)) as [number, number];
    let best = { score: 0, from: 0, to: 0, slope: 0 };
    for (const slope of [0, -0.03, 0.03, -0.06, 0.06]) {
      const line = profile(vertical, 0.1, 0.9, slope);
      for (let d = middle - far; d <= middle + far; d++) {
        const from = Math.round(m + d);
        const near = strength(line, from);
        for (let e = -6; e <= 6; e++) {
          const to = Math.round(m + size + d + e);
          // İki çizgi de görünmeli; toplam yerine zayıf olana bakılır. Yakın olan yeğlenir.
          const score = Math.min(near, strength(line, to)) - 0.001 * Math.abs(d - middle) - 0.004 * Math.abs(e) - 0.3 * Math.abs(slope);
          if (score > best.score) best = { score, from, to, slope };
        }
      }
    }
    if (best.score < 0.12) return null;
    // İki yarı ayrı ayrı ölçülünce eğim kesinleşir; yarıların ortasından uçlara uzatılır.
    const halves = [profile(vertical, 0.04, 0.42, best.slope), profile(vertical, 0.58, 0.96, best.slope)];
    const length = vertical ? h : w;
    const ends = (at: number, expected: number): [number, number] => {
      const [a, b] = halves.map((line, half) => {
        let top = { score: 0, at };
        for (let d = -5; d <= 5; d++) {
          const score = strength(line, at + d) - 0.006 * Math.abs(d);
          if (score > top.score) top = { score, at: at + d };
        }
        return top.at + 0.5 - expected + (half === 0 ? -1 : 1) * 0.27 * length * best.slope;
      }) as [number, number];
      const slope = (b - a) / 0.54;
      return [(a - 0.23 * slope) / DENSITY, (b + 0.23 * slope) / DENSITY];
    };
    return [ends(best.from, m), ends(best.to, m + size)];
  };
  const x = sides(true);
  const y = sides(false);
  if (!x || !y) return null;
  const [[leftTop, leftBottom], [rightTop, rightBottom]] = x;
  const [[topLeft, topRight], [bottomLeft, bottomRight]] = y;
  return [[leftTop, topLeft], [rightTop, topRight], [rightBottom, bottomRight], [leftBottom, bottomLeft]];
}

const cornersOf = ({ x, y }: Cell): [number, number][] => [[x, y], [x + CELL.width, y], [x + CELL.width, y + CELL.height], [x, y + CELL.height]];

/** Kutuları bulur. Kâğıdın kıvrımı düzgündür: ona uymayan kutu yanlış bulunmuştur ve kıvrımın gösterdiği yerde yeniden aranır. */
function locate(cells: Cell[], patches: Patch[]): Frame[] {
  const first = patches.map((patch) => findFrame(patch, [0, 0], [MARGIN - 0.8, 2.8]));
  const bend = bendOf(cells, first);
  return cells.map((cell, i) => {
    const expected = cornersOf(cell).map(([x, y]) => bend(x, y));
    const fits = (frame: Frame | null) => frame !== null && frame.every(([x, y], k) => Math.hypot(x - expected[k]![0], y - expected[k]![1]) < 0.7);
    if (fits(first[i]!)) return first[i]!;
    const again = findFrame(patches[i]!, bend(cell.x + CELL.width / 2, cell.y + CELL.height / 2), [0.8, 0.8]);
    return fits(again) ? again! : expected;
  });
}

/** Bulunan kutulardan kâğıdın kıvrımını, yani her yerdeki kaymayı veren üçüncü dereceden yüzeyi çıkarır. */
function bendOf(cells: Cell[], frames: (Frame | null)[]): (x: number, y: number) => [number, number] {
  const terms = (x: number, y: number) => {
    const [u, v] = [(x - 105) / 95, (y - 148) / 120];
    return [1, u, v, u * u, u * v, v * v, u * u * u, u * u * v, u * v * v, v * v * v];
  };
  const points = cells.flatMap((cell, i) => (frames[i] ? cornersOf(cell).map((at, k) => ({ terms: terms(...at), shift: frames[i]![k]! })) : []));
  const value = (c: number[], t: number[]) => t.reduce((sum, v, k) => sum + v * c[k]!, 0);
  let kept = points;
  let surface: [number[], number[]] = [new Array(10).fill(0), new Array(10).fill(0)];
  for (let round = 0; round < 6 && kept.length > 0; round++) {
    surface = [0, 1].map((axis) => leastSquares(kept.map((p) => p.terms), kept.map((p) => p.shift[axis]!))) as [number[], number[]];
    // Önce büyük, sonra küçük aykırılıklar elenir.
    const limit = [2, 1.5, 1.1, 0.8, 0.6, 0.6][round]!;
    kept = points.filter((p) => Math.hypot(value(surface[0], p.terms) - p.shift[0], value(surface[1], p.terms) - p.shift[1]) < limit);
  }
  return (x, y) => [value(surface[0], terms(x, y)), value(surface[1], terms(x, y))];
}

/** En küçük kareler. Yüksek dereceli terimler hafifçe bastırılır ki az kutulu sayfada yüzey savrulmasın. */
function leastSquares(rows: number[][], values: number[]): number[] {
  const n = rows[0]!.length;
  const a = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => rows.reduce((sum, r, k) => sum + r[i]! * (j < n ? r[j]! : values[k]!), 0)));
  for (let i = 0; i < n; i++) a[i]![i]! += rows.length * (i === 0 ? 1e-6 : i < 3 ? 1e-4 : 1e-3);
  for (let c = 0; c < n; c++) {
    // Bastırma terimi sayesinde köşegen hiç sıfır olmaz.
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = a[r]![c]! / a[c]![c]!;
      for (let j = c; j <= n; j++) a[r]![j]! -= k * a[c]![j]!;
    }
  }
  return a.map((row, i) => row[n]! / row[i]!);
}

interface InkBlob {
  mask: Uint8Array;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  /** Lekenin en koyu yerlerinin koyuluğu. */
  level: number;
  /** Kutunun kenarına değiyor. */
  cut: boolean;
}

interface Ink {
  width: number;
  height: number;
  blobs: InkBlob[];
}

/** Kutunun içindeki mürekkep lekeleri. Satır çizgisi, komşu kutudan taşan uçlar ve lekecikler atılır. */
function findInk(patch: Patch, frame: Frame, lined: boolean): Ink {
  const [width, height] = [Math.round((CELL.width - 2 * INSET) * DENSITY), Math.round((CELL.height - 2 * INSET) * DENSITY)];
  // Köşeleri bulunan kutu tam dikdörtgene çevrilir. Kaymalar küçük olduğu için köşeler arasında düz geçiş yeter.
  const straight = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const v = (INSET + (y + 0.5) / DENSITY) / CELL.height;
    for (let x = 0; x < width; x++) {
      const u = (INSET + (x + 0.5) / DENSITY) / CELL.width;
      const shift = (c: 0 | 1) => (frame[0]![c] * (1 - u) + frame[1]![c] * u) * (1 - v) + (frame[3]![c] * (1 - u) + frame[2]![c] * u) * v;
      straight[y * width + x] = at(patch, (MARGIN + u * CELL.width + shift(0)) * DENSITY - 0.5, (MARGIN + v * CELL.height + shift(1)) * DENSITY - 0.5);
    }
  }
  if (lined) {
    // Basılı satır çizgisi kutuyu boydan boya geçer, harf geçmez: her sıranın açık yerlerindeki koyuluk çizginindir.
    for (let y = 0; y < height; y++) {
      const row = straight.subarray(y * width, (y + 1) * width);
      const guide = Math.min(0.3, [...row].sort((a, b) => a - b)[Math.floor(width * 0.2)]!);
      row.forEach((v, x) => (row[x] = Math.max(0, v - guide)));
    }
  }
  // Kâğıdın pürüzü harfin kenarını tırtıklı yapar; 3x3 ortalama bunu yumuşatır.
  const smooth = new Float32Array(width * height);
  const strong: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(height - 1, y + 1); j++) {
        for (let i = Math.max(0, x - 1); i <= Math.min(width - 1, x + 1); i++, n++) sum += straight[j * width + i]!;
      }
      const v = sum / n;
      smooth[y * width + x] = v;
      if (v > 0.24) strong.push(v);
    }
  }
  strong.sort((a, b) => a - b);
  const deep = strong[Math.floor(strong.length * 0.9)] ?? 0;
  const threshold = Math.min(0.5, Math.max(0.17, 0.4 * deep));
  const mask = new Uint8Array(smooth.length);
  smooth.forEach((v, i) => (mask[i] = v > threshold ? 1 : 0));
  fillPinholes(mask, width, height);

  const all = blobs(mask, width, height).filter((b) => b.pixels.length >= 0.06 * DENSITY * DENSITY);
  const largest = Math.max(0, ...all.map((b) => b.pixels.length));
  const kept = all.filter((b) => {
    // Leke hangi kenara değiyorsa, o kenardan içeriye ne kadar girdiği ve kenar boyunca uzunluğu; mm.
    const edges = [
      b.x0 === 0 && [b.x1, b.y1 - b.y0],
      b.x1 === width && [width - b.x0, b.y1 - b.y0],
      b.y0 === 0 && [b.y1, b.x1 - b.x0],
      b.y1 === height && [height - b.y0, b.x1 - b.x0],
    ].filter((e) => e !== false).map(([depth, along]) => [depth! / DENSITY, along! / DENSITY]);
    if (edges.length === 0) return true;
    // Kutu çizgisinin artığı ince uzundur; komşu kutudan taşan uç kısa ve küçüktür.
    return !edges.some(([depth, along]) => depth! < 0.5 || (depth! < 1.4 && along! < 3.5)) && b.pixels.length > 0.15 * largest;
  });
  return {
    width,
    height,
    blobs: kept.map((b) => {
      const own = new Uint8Array(mask.length);
      const values = b.pixels.map((p) => smooth[p]!).sort((p, q) => p - q);
      for (const p of b.pixels) own[p] = 1;
      return { mask: own, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, cx: b.cx, cy: b.cy, level: values[Math.floor(values.length * 0.85)]!, cut: b.x0 === 0 || b.y0 === 0 || b.x1 === width || b.y1 === height };
    }),
  };
}

/** Kalemin boş geçtiği iğne ucu kadar delikler, inceltmede sahte halkaya dönüşür. */
function fillPinholes(mask: Uint8Array, width: number, height: number) {
  const paper = mask.map((v) => 1 - v);
  for (const hole of blobs(paper, width, height)) if (hole.pixels.length < 0.03 * DENSITY * DENSITY) for (const p of hole.pixels) mask[p] = 1;
}

/** İskelet yolunu yumuşatıp seyreltir ve kalem yoluna çevirir. Çizginin kalınlaşması basınç olur. */
function toStroke(path: Point[], half: number): number[] {
  const smooth = path.length < 5 ? path : blur(path, 0.45 * half + 0.8);
  const out: number[] = [];
  const step = 0.03 * EM * DENSITY;
  let walked = step;
  smooth.forEach((p, i) => {
    if (i > 0) walked += Math.hypot(p[0] - smooth[i - 1]![0], p[1] - smooth[i - 1]![1]);
    if (walked < step && i < smooth.length - 1) return;
    walked = 0;
    const pressure = 0.5 + (p[2] / half - 1) * 0.9;
    out.push((p[0] / DENSITY + INSET) / EM, (p[1] / DENSITY + INSET - CELL.baseline) / EM, Math.min(0.85, Math.max(0.15, pressure)));
  });
  return out;
}

/** Yol boyunca Gauss yumuşatması. Uçlar yerinde kalır. */
function blur(path: Point[], sigma: number): Point[] {
  // Noktalar kavşaklarda seyrektir; ortalama almadan önce eşit aralığa getirilir.
  const even: Point[] = [path[0]!];
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1]!, path[i]!];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let k = 1; k <= n; k++) even.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n]);
  }
  const reach = Math.ceil(2.5 * sigma);
  return even.map((_, i) => {
    // Uçlara yaklaştıkça pencere iki yandan birden daralır ki uç içeri çekilmesin.
    const side = Math.min(reach, i, even.length - 1 - i);
    const sum: Point = [0, 0, 0];
    let total = 0;
    for (let k = -side; k <= side; k++) {
      const weight = Math.exp(-(k * k) / (2 * sigma * sigma));
      const p = even[i + k]!;
      total += weight;
      for (const c of [0, 1, 2] as const) sum[c] += p[c] * weight;
    }
    return [sum[0] / total, sum[1] / total, sum[2] / total];
  });
}


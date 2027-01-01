import { getStroke } from 'perfect-freehand';
import { Draw, type Box } from '../scene/geometry.ts';
import { spread, type Random } from './random.ts';

/**
 * Kalemin tek dokunuşta çizdiği yol: art arda x, y, basınç.
 * Birim em (yazı boyu), taban çizgisi y = 0, y aşağı doğru artar. Basınç 0 ile 1 arasındadır.
 */
export type Stroke = number[];
/** Bir sembolün tek çizimi. */
export type Drawing = Stroke[];

export const EVEN = 0.5;

/** Kalem kalınlığı katılmadan, çizginin ortasından geçen sınırlar. */
export function drawingBox(drawing: Drawing): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const stroke of drawing) {
    for (let i = 0; i < stroke.length; i += 3) {
      box.x0 = Math.min(box.x0, stroke[i]!);
      box.x1 = Math.max(box.x1, stroke[i]!);
      box.y0 = Math.min(box.y0, stroke[i + 1]!);
      box.y1 = Math.max(box.y1, stroke[i + 1]!);
    }
  }
  return box;
}

export const mapDrawing = (drawing: Drawing, to: (x: number, y: number) => [number, number]): Drawing =>
  drawing.map((stroke) => {
    const out: Stroke = [];
    for (let i = 0; i < stroke.length; i += 3) out.push(...to(stroke[i]!, stroke[i + 1]!), stroke[i + 2]!);
    return out;
  });

/** Uzun düz parçalara ara nokta ekler; yoksa bükme iki uçtan ötesini etkileyemez. */
export function densify(stroke: Stroke, step: number): Stroke {
  const out: Stroke = stroke.slice(0, 3);
  for (let i = 3; i < stroke.length; i += 3) {
    const [x, y, p] = [stroke[i - 3]!, stroke[i - 2]!, stroke[i - 1]!];
    const [dx, dy, dp] = [stroke[i]! - x, stroke[i + 1]! - y, stroke[i + 2]! - p];
    const n = Math.min(200, Math.max(1, Math.round(Math.hypot(dx, dy) / step)));
    for (let k = 1; k <= n; k++) out.push(x + (dx * k) / n, y + (dy * k) / n, p + (dp * k) / n);
  }
  return out;
}

/**
 * Çizimi elin doğal sapması kadar büker. Titreme değil, bütün harfe yayılan yavaş bir kayma:
 * eğim, en-boy oranı, hafif kıvrım ve her kalem dokunuşunun küçük kayması.
 */
export function vary(drawing: Drawing, amount: number, r: Random): Drawing {
  if (amount === 0) return drawing;
  const box = drawingBox(drawing);
  const [cx, cy] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
  const reach = Math.max(box.x1 - box.x0, box.y1 - box.y0, 0.1);
  const a = amount * 0.055;
  const [sx, sy, slant, lean] = [1 + spread(r) * a, 1 + spread(r) * a, spread(r) * a * 1.4, spread(r) * a * 0.7];
  const wave = () => {
    const [size, fx, fy, phase] = [spread(r) * a * 0.55 * reach, 2 + r() * 2.5, 2 + r() * 2.5, r() * 6.283];
    return (x: number, y: number) => size * Math.sin((fx * (x - cx) + fy * (y - cy)) / reach + phase);
  };
  const [wx, wy] = [wave(), wave()];
  return drawing.map((stroke) => {
    const [ox, oy] = [spread(r) * a * 0.35 * reach, spread(r) * a * 0.35 * reach];
    return mapDrawing([stroke], (x, y) => [
      cx + (x - cx) * sx - (y - cy) * slant + wx(x, y) + ox,
      cy + (y - cy) * sy + (x - cx) * lean + wy(x, y) + oy,
    ])[0]!;
  });
}

/** Çizimi verilen kalınlıkta mürekkebe çevirir. Sonuç, pdf.js yollarıyla aynı biçimdedir. */
export function inkPath(drawing: Drawing, pen: number): number[] {
  const path: number[] = [];
  for (const sparse of drawing) {
    // Hızlı çizilen harfte tarayıcı az nokta verir; ara nokta eklenmezse köşeler incelip kopar.
    const stroke = densify(sparse, 0.05);
    // Kütüphane ekran noktalarına göre ayarlı; küçük birimlerde yuvarlama yapmasın diye büyütüyoruz.
    const k = 16 / pen;
    const points: [number, number, number][] = [];
    for (let i = 0; i < stroke.length; i += 3) points.push([stroke[i]! * k, stroke[i + 1]! * k, stroke[i + 2]!]);
    const still = points.every((p) => Math.hypot(p[0] - points[0]![0], p[1] - points[0]![1]) < 9);
    const outline = still
      ? circle(points[0]!, 8 * 1.45)
      : getStroke(points, { size: 16, thinning: 0.35, smoothing: 0.5, streamline: 0.25, simulatePressure: false, last: true });
    const kept = simplify(outline as [number, number][], 1.5);
    if (kept.length < 3) continue;
    const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2 / k, (a[1] + b[1]) / 2 / k];
    path.push(Draw.Move, ...mid(kept.at(-1)!, kept[0]!));
    kept.forEach((p, i) => path.push(Draw.Quadratic, p[0] / k, p[1] / k, ...mid(p, kept[(i + 1) % kept.length]!)));
    path.push(Draw.Close);
  }
  return path;
}

const circle = (c: ArrayLike<number>, radius: number): [number, number][] =>
  Array.from({ length: 10 }, (_, i) => [c[0]! + radius * Math.cos((i * Math.PI) / 5), c[1]! + radius * Math.sin((i * Math.PI) / 5)]);

/** Şekli gözle görülür biçimde değiştirmeyen noktaları atar (Douglas-Peucker). */
function simplify(points: [number, number][], tolerance: number): [number, number][] {
  if (points.length < 5) return points;
  const keep = new Set([0, points.length - 1]);
  const visit = (from: number, to: number) => {
    const [a, b] = [points[from]!, points[to]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let worst = tolerance;
    let at = -1;
    for (let i = from + 1; i < to; i++) {
      const p = points[i]!;
      const away =
        length < 1e-6
          ? Math.hypot(p[0] - a[0], p[1] - a[1])
          : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / length;
      if (away > worst) [worst, at] = [away, i];
    }
    if (at < 0) return;
    keep.add(at);
    visit(from, at);
    visit(at, to);
  };
  const middle = Math.floor(points.length / 2);
  keep.add(middle);
  visit(0, middle);
  visit(middle, points.length - 1);
  // Uzun düz kenarda iki uca yakın birer nokta kalmalı, yoksa eğri köşeyi fazla yuvarlar.
  const kept = [...keep].sort((a, b) => a - b);
  const out: [number, number][] = [];
  kept.forEach((index, i) => {
    const [p, next] = [points[index]!, points[kept[(i + 1) % kept.length]!]!];
    out.push(p);
    const length = Math.hypot(next[0] - p[0], next[1] - p[1]);
    if (length < 24) return;
    const t = 8 / length;
    for (const s of [t, 1 - t]) out.push([p[0] + (next[0] - p[0]) * s, p[1] + (next[1] - p[1]) * s]);
  });
  return out;
}

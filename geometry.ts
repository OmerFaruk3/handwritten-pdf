export type Matrix = readonly [number, number, number, number, number, number];

/** Sayfa koordinatları: birim punto, başlangıç sol üst, y aşağı doğru artar. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Önce `b`, sonra `a` uygulanır. */
export const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

export const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

export function transformBox(m: Matrix, b: Box): Box {
  const points = [apply(m, b.x0, b.y0), apply(m, b.x1, b.y0), apply(m, b.x0, b.y1), apply(m, b.x1, b.y1)];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

export const union = (a: Box, b: Box): Box => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});

export const width = (b: Box) => b.x1 - b.x0;
export const height = (b: Box) => b.y1 - b.y0;
export const centerX = (b: Box) => (b.x0 + b.x1) / 2;
export const centerY = (b: Box) => (b.y0 + b.y1) / 2;
/** Ortak uzunluk; ayrıysalar aradaki boşluk eksi değer olarak döner. */
export const overlapX = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
export const overlapY = (a: Box, b: Box) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);

/** pdf.js çizim yolu: komut numarası ve ardından koordinatlar. */
export const Draw = { Move: 0, Line: 1, Curve: 2, Quadratic: 3, Close: 4 } as const;

/** Yolun gerçek sınırları. Eğrinin kontrol noktaları çizginin dışına taşabildiği için uç değerler hesaplanır. */
export function pathBox(path: ArrayLike<number>): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let px = 0;
  let py = 0;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (let i = 0; i < path.length; ) {
    const op = path[i++];
    if (op === Draw.Move) {
      px = path[i++]!;
      py = path[i++]!;
    } else if (op === Draw.Line) {
      const x = path[i++]!;
      const y = path[i++]!;
      // pdf.js harflerin başına taban çizgisinde boyu sıfır bir çizgi ekler. Mürekkep
      // bırakmaz ama sayılırsa aksanların kutusu tabana kadar uzar.
      if (x === px && y === py) continue;
      add(px, py);
      add(x, y);
      px = x;
      py = y;
    } else if (op === Draw.Curve) {
      const c = [px, py, path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!, path[i + 4]!, path[i + 5]!] as const;
      i += 6;
      add(px, py);
      for (const t of [...extrema(c[0], c[2], c[4], c[6]), ...extrema(c[1], c[3], c[5], c[7])]) {
        add(cubic(t, c[0], c[2], c[4], c[6]), cubic(t, c[1], c[3], c[5], c[7]));
      }
      px = c[6];
      py = c[7];
      add(px, py);
    } else if (op === Draw.Quadratic) {
      const [cx, cy, x, y] = [path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!];
      i += 4;
      add(px, py);
      for (const t of [(px - cx) / (px - 2 * cx + x), (py - cy) / (py - 2 * cy + y)]) {
        if (t > 0 && t < 1) {
          const u = 1 - t;
          add(u * u * px + 2 * u * t * cx + t * t * x, u * u * py + 2 * u * t * cy + t * t * y);
        }
      }
      px = x;
      py = y;
      add(px, py);
    }
  }
  return x1 >= x0 ? { x0, y0, x1, y1 } : null;
}

const cubic = (t: number, a: number, b: number, c: number, d: number) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

/** Kübik eğrinin yön değiştirdiği yerler: türevin 0 ile 1 arasındaki kökleri. */
function extrema(a: number, b: number, c: number, d: number): number[] {
  const A = d - 3 * c + 3 * b - a;
  const B = 2 * (c - 2 * b + a);
  const C = b - a;
  if (Math.abs(A) < 1e-9) return Math.abs(B) < 1e-9 ? [] : [-C / B].filter((t) => t > 0 && t < 1);
  const disc = B * B - 4 * A * C;
  if (disc < 0) return [];
  const root = Math.sqrt(disc);
  return [(-B + root) / (2 * A), (-B - root) / (2 * A)].filter((t) => t > 0 && t < 1);
}

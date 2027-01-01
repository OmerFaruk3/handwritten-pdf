import { Draw } from '../scene/geometry.ts';
import { svgPath } from '../scene/svg.ts';
import { drawingBox, inkPath, type Drawing } from '../hand/ink.ts';
import type { Placed, Stamp } from '../hand/write.ts';

const shapes = new WeakMap<Stamp, Path2D>();

function toPath2D(path: number[]): Path2D {
  const out = new Path2D();
  for (let i = 0; i < path.length; ) {
    const op = path[i++];
    if (op === Draw.Close) out.closePath();
    else if (op === Draw.Move) out.moveTo(path[i++]!, path[i++]!);
    else if (op === Draw.Line) out.lineTo(path[i++]!, path[i++]!);
    else if (op === Draw.Quadratic) out.quadraticCurveTo(path[i++]!, path[i++]!, path[i++]!, path[i++]!);
    else out.bezierCurveTo(path[i++]!, path[i++]!, path[i++]!, path[i++]!, path[i++]!, path[i++]!);
  }
  return out;
}

/** El yazısını boş tuvale çizer. `scale`: bir puntonun kaç nokta olduğu. */
export function paintInk(canvas: HTMLCanvasElement, placed: Placed[], scale: number) {
  const context = canvas.getContext('2d')!;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  addInk(context, placed, scale);
}

/** El yazısını tuvaldekinin üstüne çizer. */
export function addInk(context: CanvasRenderingContext2D, placed: Placed[], scale: number) {
  for (const item of placed) {
    context.fillStyle = item.color;
    if (item.stamp) {
      const [a, b, c, d, e, f] = item.matrix;
      let shape = shapes.get(item.stamp);
      if (!shape) shapes.set(item.stamp, (shape = toPath2D(item.stamp.path)));
      context.setTransform(a * scale, b * scale, c * scale, d * scale, e * scale, f * scale);
      context.fill(shape);
    } else {
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.fill(toPath2D(item.path));
    }
  }
}

/** Yazıyı sayfada kaydırır. */
export const shiftInk = (placed: Placed[], dx: number, dy: number): Placed[] =>
  placed.map((p) => {
    if (!p.stamp) return { ...p, path: shift(p.path, dx, dy) };
    const [a, b, c, d, e, f] = p.matrix;
    return { ...p, matrix: [a, b, c, d, e + dx, f + dy] };
  });

/** Yolu kaydırır; sayılar komuttan sonra x, y çiftleri hâlinde gelir. */
function shift(path: number[], dx: number, dy: number): number[] {
  const out = [...path];
  for (let i = 0; i < out.length; ) {
    const count = [2, 2, 6, 4, 0][out[i++]!]!;
    for (let k = 0; k < count; k += 2) {
      out[i + k]! += dx;
      out[i + k + 1]! += dy;
    }
    i += count;
  }
  return out;
}

/** Çizimin SVG yolu; 1 em = 100 birim. */
export const drawingPath = (drawing: Drawing, pen: number) =>
  drawing.length === 0 ? '' : svgPath([{ path: inkPath(drawing, pen), matrix: [100, 0, 0, 100, 0, 0] }]);

/** Küçük resim için, çizimi ortalayan kare görünüm. `least`: nokta gibi küçük çizimler kutuyu doldurmasın. */
export function thumbView(drawing: Drawing, least = 0.72): string {
  const b = drawingBox(drawing);
  const side = 100 * Math.max(b.x1 - b.x0, b.y1 - b.y0, least) + 14;
  return `${50 * (b.x0 + b.x1) - side / 2} ${50 * (b.y0 + b.y1) - side / 2} ${side} ${side}`;
}

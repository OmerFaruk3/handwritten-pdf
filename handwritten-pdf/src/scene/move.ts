import { multiply, type Matrix } from './geometry.ts';
import type { Glyph } from './merge.ts';

/** Sembolü döndürmeden taşır ve ölçekler. */
export function moved(g: Glyph, m: Matrix): Glyph {
  const [kx, , , ky, dx, dy] = m;
  return {
    ...g,
    size: g.size * ky,
    box: { x0: kx * g.box.x0 + dx, x1: kx * g.box.x1 + dx, y0: ky * g.box.y0 + dy, y1: ky * g.box.y1 + dy },
    origin: [kx * g.origin[0] + dx, ky * g.origin[1] + dy],
    outline: g.outline.map((o) => ({ path: o.path, matrix: multiply(m, o.matrix) })),
    ...(g.tied && { tied: g.tied.map((o) => ({ path: o.path, matrix: multiply(m, o.matrix) })) }),
    advance: g.advance * kx,
    ...(g.barFrom === undefined ? {} : { barFrom: kx * g.barFrom + dx }),
    from: g,
  };
}

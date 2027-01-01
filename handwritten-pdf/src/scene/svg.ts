import { apply, Draw } from './geometry.ts';
import type { Glyph } from './merge.ts';
import type { Mark, Rule } from './read.ts';

/** Karakterin PDF'teki dış hattı, sayfa koordinatlarında SVG yolu olarak. */
export function svgPath(outline: Mark['outline']): string {
  const out: string[] = [];
  for (const { path, matrix } of outline) {
    const point = (i: number) => {
      const [x, y] = apply(matrix, path[i]!, path[i + 1]!);
      return `${x.toFixed(2)} ${y.toFixed(2)}`;
    };
    for (let i = 0; i < path.length; ) {
      const op = path[i++];
      if (op === Draw.Close) {
        out.push('Z');
        continue;
      }
      const points = op === Draw.Curve ? 3 : op === Draw.Quadratic ? 2 : 1;
      const letter = op === Draw.Move ? 'M' : op === Draw.Line ? 'L' : op === Draw.Curve ? 'C' : 'Q';
      out.push(letter + Array.from({ length: points }, (_, k) => point(i + 2 * k)).join(' '));
      i += 2 * points;
    }
  }
  return out.join('');
}

/** Basılı yazının bir parçası, çizgileriyle birlikte. Kökün üst çizgisi sembolün dış hattında yoktur, ayrıca eklenir. */
export function printPath(glyphs: Glyph[], rules: Rule[]): string {
  const bars = glyphs.flatMap(({ barFrom, box, size }) => (barFrom === undefined ? [] : [{ x0: barFrom - 0.02 * size, y0: box.y0, x1: box.x1, y1: box.y0 + 0.04 * size }]));
  const lines = [...rules.map((r) => r.box), ...bars].map(({ x0, y0, x1, y1 }) => `M${x0} ${y0}H${x1}V${y1}H${x0}Z`);
  return svgPath(glyphs.flatMap((g) => g.tied ?? g.outline)) + lines.join('');
}

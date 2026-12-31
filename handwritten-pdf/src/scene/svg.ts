import { apply, Draw } from './geometry.ts';
import type { Mark } from './read.ts';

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

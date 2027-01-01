import { hash, random } from '../hand/random.ts';
import type { Box } from '../scene/geometry.ts';
import type { Rule } from '../scene/read.ts';
import { moved } from '../scene/move.ts';
import { boxOf, isLetter, type Token } from './rows.ts';

/** Yanlış başlanan kelimelerin payı. Kısa kelime ve formül hiç karalanmaz, bu yüzden sayfada bir iki tanedir. */
const OFTEN = 1 / 80;

/**
 * Yanlış başlanıp karalanacak harfler: kelimenin başı, bazen bir harfi atlanmış. Doğrusu ardından eksiksiz
 * yazılır. Çoğu kelimede null. Hangi kelimede olduğu PDF'teki yerine bağlıdır, sayfa düzeni değişince değişmez.
 */
export function slipOf(token: Token, seed: number, page: number, often = OFTEN): Token | null {
  const r = random(hash(seed, 'karalama', page, Math.round(token.box.x0), Math.round(token.base)));
  if (r() > often || token.rules.length > 0) return null;
  let count = 0;
  while (count < token.glyphs.length && plain(token, count)) count++;
  if (count < 4) return null;
  const length = 3 + Math.floor(r() * (Math.min(count, 7) - 2));
  let glyphs = token.glyphs.slice(0, length);
  if (length > 3 && r() < 0.5) {
    const skip = 1 + Math.floor(r() * (length - 2));
    const back = glyphs[skip + 1]!.origin[0] - glyphs[skip]!.origin[0];
    glyphs = glyphs.flatMap((g, i) => (i === skip ? [] : i > skip ? [moved(g, [1, 0, 0, 1, -back, 0])] : [g]));
  }
  glyphs = glyphs.map((g) => ({ ...g, struck: true }));
  return { ...token, glyphs, rules: [], box: boxOf(glyphs), glue: 'space', gap: token.gap };
}

const plain = ({ glyphs, base, size }: Token, i: number) => {
  const g = glyphs[i]!;
  return isLetter(g) && Math.abs(g.origin[1] - base) < 0.05 * size && Math.abs(g.size - size) < 0.05 * size;
};

/** Yanlış harflerin üstündeki karalama. `box`: harflerin yeni yeri. */
export const scribbleOver = (box: Box, base: number, size: number, color: string): Rule => ({
  box: { x0: box.x0 - 0.06 * size, x1: box.x1 + 0.08 * size, y0: base - 0.5 * size, y1: base + 0.02 * size },
  color,
  scribble: true,
});

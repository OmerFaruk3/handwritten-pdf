import { hash, random } from '../hand/random.ts';
import type { Box } from '../scene/geometry.ts';
import type { Rule } from '../scene/read.ts';
import { moved } from '../scene/move.ts';
import { boxOf, isLetter, type Token } from './rows.ts';

/** Kelimenin PDF'teki yerinden gelen sayı: sayfa düzeni değişince aynı kelime karalanır. */
const luck = (token: Token, seed: number, page: number, name: string) => hash(seed, name, page, Math.round(token.box.x0), Math.round(token.base));

/**
 * Karalamaları yazıya eşit dağıtır: art arda gelen her `size` adaydan biri seçilir. Her kelimede ayrı zar
 * atılsaydı kimi sayfaya hiç düşmez, kimine üst üste düşerdi. Aday varsa en az biri seçilir.
 */
export function spreadOut<T>(items: T[], size: number, chance: (item: T) => number): T[] {
  const groups = Math.max(1, Math.round(items.length / size));
  return Array.from({ length: items.length > 0 ? groups : 0 }, (_, i) =>
    items.slice(Math.floor((i * items.length) / groups), Math.floor(((i + 1) * items.length) / groups)).reduce((a, b) => (chance(b) < chance(a) ? b : a)),
  );
}

export const chanceOf = (token: Token, seed: number, page: number) => luck(token, seed, page, 'seçim');

/** Yanına başka parça yapışık olmayan, karalanmaya uygun kelimeler. */
export const loneWords = (tokens: Token[]) => tokens.filter((t, i) => (i === 0 || t.glue === 'space') && (tokens[i + 1]?.glue ?? 'space') === 'space' && slipOf(t, 0, 0) !== null);

/**
 * Yanlış başlanıp karalanacak harfler: kelimenin başı, bazen bir harfi atlanmış. Doğrusu ardından eksiksiz
 * yazılır. Kısa kelimede ve formülde null.
 */
export function slipOf(token: Token, seed: number, page: number): Token | null {
  if (token.rules.length > 0) return null;
  const r = random(luck(token, seed, page, 'karalama'));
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

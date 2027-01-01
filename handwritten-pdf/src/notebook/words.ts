import type { Glyph } from '../scene/merge.ts';
import { boxOf, endsWithOperator, isFormula, isLetter, text, type Token } from './rows.ts';

const isHyphen = (g: Glyph | undefined): g is Glyph => g?.sym === '-' || g?.sym === '‐' || g?.sym === '\u00ad';
/** İspat sonu kutusu gibi yalnızca çizgiden oluşan parçada harf yoktur. */
export const last = (t: Token | undefined): Glyph | undefined => t?.glyphs.reduce<Glyph | undefined>((a, b) => (a && a.box.x1 >= b.box.x1 ? a : b), undefined);
export const first = (t: Token | undefined): Glyph | undefined => t?.glyphs.reduce<Glyph | undefined>((a, b) => (a && a.box.x0 <= b.box.x0 ? a : b), undefined);
const bare = (word: string) => word.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');

/** Belgede geçen kelimeler; satır sonunda bölünenler hariç. */
export function vocabulary(paragraphs: Token[][][]): Set<string> {
  const words = new Set<string>();
  for (const rows of paragraphs) {
    for (const [i, row] of rows.entries()) {
      row.forEach((token, k) => {
        if (k === row.length - 1 && isHyphen(last(token))) return;
        if (k === 0 && i > 0 && isHyphen(last(rows[i - 1]!.at(-1)))) return;
        const word = bare(text(token));
        if (word.length > 1) words.add(word);
        for (const part of word.split('-')) if (part.length > 1) words.add(part);
      });
    }
  }
  return words;
}

/**
 * Satırları art arda ekler ve satır sonunda bölünmüş kelimeyi birleştirir. `con-` + `vergence` tiresini
 * kaybeder; belgede tireli geçen ya da iki ayrı kelimeden oluşan `sampling-` + `based` tiresini korur.
 */
export function joinRows(rows: Token[][], known: Set<string>): { tokens: Token[]; dropped: Glyph[] } {
  const tokens: Token[] = [];
  const dropped: Glyph[] = [];
  for (const row of rows) {
    const next = row[0];
    const previous = tokens.at(-1);
    if (!next) continue;
    if (!previous) {
      tokens.push(...row);
      continue;
    }
    const tail = last(previous);
    if (isHyphen(tail) && previous.glyphs.length > 1 && !isFormula(next)) {
      const rest = { ...previous, glyphs: previous.glyphs.filter((g) => g !== tail) };
      if (isLetter(last(rest)!) && isLetter(first(next)!) && !keepsHyphen(bare(text(rest)), text(next), known)) {
        dropped.push(tail);
        tokens[tokens.length - 1] = { ...rest, box: boxOf([...rest.glyphs, ...rest.rules]) };
      }
      tokens.push({ ...next, glue: 'none', gap: 0.05 * next.size }, ...row.slice(1));
      continue;
    }
    const tie = endsWithOperator(previous) && isFormula(next);
    const glue = tie ? 'tie' : /[–—/]$/.test(tail?.sym ?? '') ? 'none' : 'space';
    tokens.push({ ...next, glue, gap: tie ? 0.28 * next.size : glue === 'none' ? 0.05 * next.size : 0 }, ...row.slice(1));
  }
  return { tokens, dropped };
}

function keepsHyphen(head: string, rest: string, known: Set<string>): boolean {
  if (/^\p{Lu}/u.test(rest)) return true;
  const end = bare(rest);
  if (known.has(`${head}-${end}`)) return true;
  if (known.has(head + end)) return false;
  const part = head.split(/[-/]/).at(-1)!;
  // `end-to-` + `end`: zaten tireli.
  return head.includes('-') ? !known.has(part + end) && known.has(end) : part.length > 2 && end.length > 2 && known.has(part) && known.has(end);
}

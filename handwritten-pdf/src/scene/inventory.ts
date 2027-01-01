import type { Glyph, Scene } from './merge.ts';

export type Group = 'letters' | 'digits' | 'greek' | 'math' | 'marks' | 'unknown';

export interface Entry {
  sym: string | null;
  count: number;
  /** Listede göstermek için seçilen örnek: en büyük yazılmış olanı. */
  sample: Glyph;
}

export const GROUPS: Group[] = ['unknown', 'math', 'greek', 'letters', 'digits', 'marks'];

export function groupOf(sym: string | null): Group {
  if (sym === null) return 'unknown';
  if (/^\p{Script=Greek}$/u.test(sym)) return 'greek';
  if (/^\d$/.test(sym)) return 'digits';
  if (/^\p{Script=Latin}$/u.test(sym) && sym.codePointAt(0)! < 0x250) return 'letters';
  if (/^[⃗.,:;!?'"’‘“”()[\]\-–—&%#@*/•ˆ˜¯˙¨´`˘ˇ˚¸§†‡©®$€…]$/u.test(sym)) return 'marks';
  return 'math';
}

/** Belgede hangi sembollerin kaç kez geçtiği; sık geçen önce gelir. */
export function inventory(scenes: Scene[]): Map<Group, Entry[]> {
  const entries = new Map<string, Entry>();
  for (const scene of scenes) {
    for (const glyph of scene.glyphs) {
      const key = glyph.sym ?? `?${glyph.font}:${glyph.code}`;
      const entry = entries.get(key);
      if (!entry) entries.set(key, { sym: glyph.sym, count: 1, sample: glyph });
      else {
        entry.count++;
        const better = glyph.outline.length > 0 && (entry.sample.outline.length === 0 || glyph.size > entry.sample.size);
        if (better) entry.sample = glyph;
      }
    }
  }
  const groups = new Map<Group, Entry[]>(GROUPS.map((g) => [g, []]));
  for (const entry of entries.values()) groups.get(groupOf(entry.sym))!.push(entry);
  for (const list of groups.values()) list.sort((a, b) => b.count - a.count);
  return groups;
}

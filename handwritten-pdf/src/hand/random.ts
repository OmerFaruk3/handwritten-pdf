/** Aynı tohumdan hep aynı diziyi üretir; önizleme ile indirilen PDF bu sayede birebir aynı olur. */
export type Random = () => number;

export function random(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Metin ve sayılardan tohum üretir. */
export function hash(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const char of parts.join('\u0001')) h = Math.imul(h ^ char.codePointAt(0)!, 16777619);
  return h >>> 0;
}

/** -1 ile 1 arasında, ortaya yakın değerleri daha sık veren sayı. */
export const spread = (r: Random) => r() + r() - 1;

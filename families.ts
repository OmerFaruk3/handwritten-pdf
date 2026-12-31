import type { LetterStyle } from './normalize.ts';

/**
 * Font adını ailesine indirger: `UPPAOB+CMEX10` -> `CMEX`.
 * Boy ve alt küme öneki, karakter kodlarını değiştirmediği için atılır.
 */
export function fontFamily(name: string): string {
  return name
    .replace(/^[A-Z]{6}\+/, '')
    .replace(/-Identity-[HV]$/, '')
    .replace(/-(Slant|Extend)_\d+/g, '')
    .replace(/\d+$/, '')
    .toUpperCase();
}

const STYLES: [RegExp, LetterStyle][] = [
  [/^(CMSY|CMBSY|[TP]XB?SY$|EUSM|EUSB|RSFS|LMMATHSYMBOLS)/, 'script'],
  [/^(EUFM|EUFB|TXMIA|TXBMIA|PXMIA|PXBMIA)/, 'fraktur'],
  [/^(MSBM|[TP]XB?SYB|PAZOMATHBLACKBOARD|DSROM|DSSS|DSFONT|BBOLD|BBM)/, 'double'],
];

/** Bu fontta düz `R` kodu aslında `ℛ`, `ℜ` veya `ℝ` çizer. */
export function familyStyle(family: string): LetterStyle | null {
  return STYLES.find(([pattern]) => pattern.test(family))?.[1] ?? null;
}

/** Kalın yazı elde daha bastırılmış kalemle gösterilir. */
export const isBoldFont = (name: string) =>
  /bold|black|heavy|-medi|^CM(BX|B|MIB|BSY|SSBX)\d*$|^(EUFB|EUSB|EURB|[RT]?[PT]?XB)/i.test(name.replace(/^[A-Z]{6}\+/, ''));

/** Formül italiği fontları: harfleri kelime değil değişkendir. */
export const isMathItalic = (family: string) => /^(CMMI|CMMIB|LMMATHITALIC|[RT]*[PT]XB?MIA?|PAZOMATH|EURM|EURB)/.test(family);

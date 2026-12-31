/** Tek bir sembol kimliği. Aynı elle aynı çizilen karakterler aynı kimliği taşır. */
export interface Symbol {
  sym: string;
  bold: boolean;
  /** Formül italiği (`𝑓`); düz yazıdaki `f` ile aynı sembol ama farklı bağlam. */
  math: boolean;
}

export type LetterStyle = 'script' | 'fraktur' | 'double';

/** Elle yazarken farkı olmayan karakterler. */
const SAME: Record<string, string> = {
  '^': 'ˆ',
  '~': '∼',
  '\u00B5': 'μ',
  '\u2126': 'Ω',
  '\u2206': 'Δ',
  '\u2223': '|',
  '\u2016': '∥',
  '\u2215': '/',
  '\u2044': '/',
  '\u2216': '\\',
  '\u29F5': '\\',
  '\u2236': ':',
  '\u22C5': '·',
  '\u2219': '·',
  '\u2024': '.',
  '\u22B2': '◁',
  '\u22B3': '▷',
  '\u229D': '⊖',
  '\u2A67': '⊨',
  '\u22A7': '⊨',
  '\u21BA': '⟲',
  '\u21BB': '⟳',
  '\u{1D7CB}': 'ϝ',
  '\u25E6': '∘',
  '\u20DD': '○',
  '\u25EF': '○',
  '\u05D2': 'ℷ',
  '\u05D1': 'ℶ',
  '\u2329': '⟨',
  '\u232A': '⟩',
  '\u3008': '⟨',
  '\u3009': '⟩',
  '\u27C2': '⊥',
  '\u2010': '-',
  '\u2011': '-',
  '\u00AD': '-',
  '\u210E': 'h',
  '\u22C3': '∪',
  '\u22C2': '∩',
  '\u2A01': '⊕',
  '\u2A02': '⊗',
  '\u2A00': '⊙',
  '\u2A04': '⊎',
  '\u2A06': '⊔',
  '\u2A05': '⊓',
  '\u22C0': '∧',
  '\u22C1': '∨',
  '\u0302': 'ˆ',
  '\u0303': '˜',
  '\u0304': '¯',
  '\u0305': '¯',
  '\u02C9': '¯',
  '\u0307': '˙',
  '\u0308': '¨',
  '\u0301': '´',
  '\u02CA': '´',
  '\u0300': '`',
  '\u02CB': '`',
  '\u030C': 'ˇ',
  '\u0306': '˘',
  '\u030A': '˚',
  '\u20D7': '⃗',
  '\u00A0': ' ',
  '\u2002': ' ',
  '\u2003': ' ',
  '\u2009': ' ',
};

/** Matematik alfabesinin (U+1D400 bloğu) ardışık Latin dizileri. */
const LATIN: [start: number, style: LetterStyle | null, bold: boolean][] = [
  [0x1d400, null, true],
  [0x1d434, null, false],
  [0x1d468, null, true],
  [0x1d49c, 'script', false],
  [0x1d4d0, 'script', true],
  [0x1d504, 'fraktur', false],
  [0x1d538, 'double', false],
  [0x1d56c, 'fraktur', true],
  [0x1d5a0, null, false],
  [0x1d5d4, null, true],
  [0x1d608, null, false],
  [0x1d63c, null, true],
  [0x1d670, null, false],
];

const GREEK_UPPER = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΘΣΤΥΦΧΨΩ∇';
const GREEK_LOWER = 'αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ';
const GREEK: [start: number, bold: boolean][] = [
  [0x1d6a8, true],
  [0x1d6e2, false],
  [0x1d71c, true],
  [0x1d756, true],
  [0x1d790, true],
];
const DIGITS: [start: number, bold: boolean, double: boolean][] = [
  [0x1d7ce, true, false],
  [0x1d7d8, false, true],
  [0x1d7e2, false, false],
  [0x1d7ec, true, false],
  [0x1d7f6, false, false],
];

/** Unicode'un matematik bloğunun dışında bıraktığı özel harfler. */
const LETTERLIKE: Record<LetterStyle, Record<string, string>> = {
  script: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' },
  fraktur: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' },
  double: { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
};
const STYLE_START: Record<LetterStyle, number> = { script: 0x1d49c, fraktur: 0x1d504, double: 0x1d538 };

/** `R` harfini istenen yazı türündeki karşılığına çevirir: `ℝ`, `ℛ`, `ℜ`. Harf değilse dokunmaz. */
export function styled(letter: string, style: LetterStyle): string {
  if (!/^[A-Za-z]$/.test(letter)) return letter === '1' && style === 'double' ? '𝟙' : letter;
  const special = LETTERLIKE[style][letter];
  if (special) return special;
  const code = letter.charCodeAt(0);
  return String.fromCodePoint(STYLE_START[style] + (code >= 97 ? code - 97 + 26 : code - 65));
}

/** Tek karakteri ortak kimliğine indirger: `𝑓` -> `f`, `𝛼` -> `α`, `⋃` -> `∪`. */
export function normalize(char: string): Symbol {
  const code = char.codePointAt(0) ?? 0;
  if (code >= 0x1d400 && code <= 0x1d7ff && SAME[char]) return { sym: SAME[char], bold: false, math: true };
  if (code >= 0x1d400 && code <= 0x1d7ff && char.length === 2) {
    for (const [start, style, bold] of LATIN) {
      const i = code - start;
      if (i >= 0 && i < 52) {
        const letter = String.fromCharCode(i < 26 ? 65 + i : 97 + i - 26);
        return { sym: style ? styled(letter, style) : letter, bold, math: true };
      }
    }
    if (code === 0x1d6a4) return { sym: 'ı', bold: false, math: true };
    if (code === 0x1d6a5) return { sym: 'ȷ', bold: false, math: true };
    const greek = [...GREEK_UPPER, ...GREEK_LOWER];
    for (const [start, bold] of GREEK) {
      const sym = greek[code - start];
      if (code >= start && sym) return { sym, bold, math: true };
    }
    for (const [start, bold, double] of DIGITS) {
      const i = code - start;
      if (i >= 0 && i < 10) return { sym: double ? char : String(i), bold, math: true };
    }
  }
  return { sym: SAME[char] ?? char, bold: false, math: false };
}

/**
 * Word ve benzeri programlar Symbol ve Wingdings karakterlerini Unicode'un özel bölgesinde,
 * U+F000 + fontun kendi kodu olarak yazar. Madde işaretleri ve eski Word denklemleri böyle gelir.
 */
const SYMBOL: Record<number, string> = Object.fromEntries([
  ...[...'!∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_¯αβχδεϕγηιφκλμνοπθρστυϖωξψζ{|}∼'].map((c, i) => [0x21 + i, c]),
  ...[...'€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…|−↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊⟨®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪'].map((c, i) => [0xa0 + i, c]),
  ...[...'⟩∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭'].map((c, i) => [0xf1 + i, c]),
]);

const WINGDINGS: Record<number, string> = {
  0x6c: '●', 0x6e: '■', 0x6f: '□', 0x71: '□', 0x75: '◆', 0x76: '◆', 0x9f: '•', 0xa7: '▪', 0xa8: '□', 0xd8: '‣', 0xdf: '←', 0xe0: '→',
  0xe1: '↑', 0xe2: '↓', 0xe8: '→', 0xf0: '⇒', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑',
};

/** Özel bölgedeki karakterin gerçek karşılığı; o bölgede değilse veya bilinmiyorsa null. */
export function officeSymbol(fontName: string, char: string): string | null {
  const code = char.codePointAt(0)! - 0xf000;
  if (code < 0x20 || code > 0xff) return null;
  if (/wingdings$/i.test(fontName.replace(/-regular|[^a-z0-9]mt$/i, ''))) return WINGDINGS[code] ?? null;
  // Wingdings 2, Wingdings 3 ve Webdings'in kodları farklı; yanlış sembol yazmaktansa tanınmadı deriz.
  return /dings/i.test(fontName) ? null : (SYMBOL[code] ?? null);
}

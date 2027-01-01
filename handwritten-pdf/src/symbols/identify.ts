import { familyStyle, fontFamily, isBoldFont, isMathItalic } from './families.ts';
import { symbolFromGlyphName } from './glyph-names.ts';
import { officeSymbol } from './office.ts';
import { normalize, styled } from './normalize.ts';
import data from './tex-fonts.json' with { type: 'json' };

const families = data.families as Record<string, number>;
const tables = data.tables as Record<string, string>[];
const names = data.names as Record<string, string>;
const widthTables = Object.entries(data.widths as Record<string, Record<string, number>>);

export interface FontFacts {
  name: string;
  /** Çok baytlı fontta kod, TeX kodu değil glif numarasıdır. */
  composite: boolean;
  /** Kod -> genişlik. Birimi önemli değil, yalnızca oranlara bakılır. */
  widths: ReadonlyMap<number, number>;
  /** Kod -> PDF'in verdiği karakter adı. */
  differences?: ReadonlyMap<number, string> | undefined;
}

export interface Identify {
  (code: number, unicode: string): { sym: string; bold: boolean; math: boolean } | null;
  /** Yazı boyunun, genişliklerin birimiyle uzunluğu. */
  em: number;
}

const usable = (s: string) => s !== '' && !/[\p{Cc}\p{Co}\p{Cn}\p{Cs}\uFFFD]/u.test(s);

/** Bir font için, karakter kodunu sembole çeviren işlevi hazırlar. */
export function identifier(font: FontFacts): Identify {
  const family = fontFamily(font.name);
  const named = !font.composite && family in families;
  const match = font.composite ? null : matchWidths(font.widths, named ? family : null);
  const measured = match?.family ?? null;
  // TeX dışı fontta aynı ad başka sembolü gösterebilir (`phi`), orada Unicode'a güvenilir.
  const texNames = named || measured !== null || /^LM/.test(family);
  const table = measured ?? (named && !font.differences?.size ? family : null);
  const style = familyStyle(measured ?? family);
  const bold = isBoldFont(font.name) || isBoldFont(measured ?? '');
  const math = isMathItalic(measured ?? family);
  const byCode = table ? tables[families[table]!] : undefined;

  const identify = (code: number, given: string) => {
    const unicode = [...given].map((c) => officeSymbol(font.name, c) ?? c).join('');
    let sym = byCode?.[code] ?? null;
    if (!sym && texNames && !font.composite) {
      const name = font.differences?.get(code);
      if (name) sym = symbolFromGlyphName(name) ?? names[name] ?? null;
    }
    // Fontun kendi tablosu var ama kod onda yoksa, pdf.js'in tahmini de rastgeledir.
    if (!sym && byCode) return null;
    let isBold = bold;
    let isMath = math;
    if (!sym && usable(unicode)) {
      const parts = [...unicode].map(normalize);
      sym = parts.map((p) => p.sym).join('');
      isBold ||= parts.some((p) => p.bold);
      isMath ||= parts.some((p) => p.math);
    }
    if (!sym) return null;
    return { sym: style ? styled(sym, style) : sym, bold: isBold, math: isMath };
  };
  return Object.assign(identify, { em: match ? match.scale * 1000 : Math.max(1, ...font.widths.values()) });
}

/**
 * Genişlikleri TeX fontlarının genişlikleriyle karşılaştırır, uyan ailenin adını verir.
 * `expected` verilirse yalnızca o aile denenir: tablonun bu fonta gerçekten uyduğunu doğrular.
 */
export function matchWidths(
  widths: ReadonlyMap<number, number>,
  expected: string | null,
): { family: string; scale: number } | null {
  const used = [...widths].filter(([code, w]) => w > 0 && (code < 128 || !expected));
  // Adı olmayan fontta birkaç karakterle karar vermek şansa kalır.
  if (used.length < (expected ? 1 : 5)) return null;
  let best: { family: string; scale: number; error: number } | null = null;
  for (const [font, table] of widthTables) {
    const family = fontFamily(font);
    if (expected && family !== expected) continue;
    let wt = 0;
    let tt = 0;
    let known = 0;
    for (const [code, w] of used) {
      const t = table[code];
      if (!t) continue;
      known++;
      wt += w * t;
      tt += t * t;
    }
    if (known < used.length * 0.95) continue;
    // Adı bilinen fontta birim bellidir (1000'lik em); bilinmeyende en uygun ölçek aranır.
    const scale = expected ? 1 : wt / tt;
    let error = 0;
    for (const [code, w] of used) error = Math.max(error, table[code] ? Math.abs(w - scale * table[code]) : 0);
    // Piksele yuvarlanmış genişlikte bir birime kadar sapma olur.
    const limit = expected ? 3 : Math.max(1.05, scale * 4);
    if (error <= limit && (!best || error < best.error)) best = { family, scale, error };
  }
  return best;
}

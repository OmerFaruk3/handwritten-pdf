import * as P from '../symbols/pieces.ts';
import { IDENTITY, Draw, centerX, centerY, height, overlapX, overlapY, union, width, type Box } from './geometry.ts';
import type { Graphic, Mark, RawScene, Rule } from './read.ts';

/** Yazılmaya hazır tek sembol. */
export interface Glyph extends Mark {
  /** Yalnızca kökte: kök işaretinin bitip üst çizginin başladığı yer. */
  barFrom?: number;
  /** Taranmış sayfada tek formül olarak okunan semboller aynı numarayı taşır; satırlara bölünmezler. */
  unit?: number;
  /** Yalnızca bitişik basılmış harflerin (`ﬁ`) ilkinde: hepsinin PDF'teki ortak dış hattı. Tek harfin örneği olamaz, bu yüzden `outline` boştur. */
  tied?: Mark['outline'];
  /** PDF'te yoktur: yanlış yazılıp karalanan kelimenin harfi. Sembol sayımına ve kopyalanan metne girmez. */
  struck?: true;
  /** Başka yere taşınmış sembolün aslı; defterdeki kelimenin PDF'teki yeri bununla bulunur. */
  from?: Glyph;
}

export interface Scene {
  width: number;
  height: number;
  glyphs: Glyph[];
  rules: Rule[];
  /** Sembollere katılanlar (kök üst çizgisi gibi) dahil, sayfadaki bütün düz çizgiler. */
  allRules: Rule[];
  graphics: Graphic[];
  total: number;
  blank: number;
}

/** Uzaklık eşikleri yazı boyuna göre ölçeklenir. */
const em = (m: Mark) => m.size;

const join = (sym: string, parts: Mark[]): Glyph => {
  const largest = parts.reduce((a, b) => (em(b) > em(a) ? b : a));
  return {
    ...largest,
    advance: Math.max(...parts.map((p) => p.origin[0] + p.advance)) - largest.origin[0],
    sym,
    bold: parts.some((p) => p.bold),
    box: parts.map((p) => p.box).reduce(union),
    outline: parts.flatMap((p) => p.outline),
    raw: parts.flatMap((p) => p.raw),
  };
};

/** TeX'in parçalardan kurduğu sembolleri tek sembole indirger. */
export function mergeScene(raw: RawScene): Scene {
  const rules = new Set(raw.rules);
  let glyphs: Glyph[] = raw.marks;
  glyphs = mergeColumns(glyphs);
  glyphs = mergeBraces(glyphs, rules);
  glyphs = mergePairs(glyphs);
  glyphs = glyphs.map((g) => attachRadicalBar(g, rules));
  glyphs = glyphs.flatMap(splitLigature);
  return { width: raw.width, height: raw.height, glyphs, rules: [...rules], allRules: raw.rules, graphics: raw.graphics, total: raw.total, blank: raw.blank };
}

// ─── Uzayan ayraçlar ─────────────────────────────────────────────────────────

const COLUMN = new Set([
  ...'⎛⎜⎝⎞⎟⎠⎡⎢⎣⎤⎥⎦⎧⎨⎩⎪⎫⎬⎭⎷⏐|∥',
  // OpenType fontlar bütün parçalara sembolün kendi kodunu verir.
  ...'(){}[]⌊⌋⌈⌉√↑↓↕⇑⇓⇕',
  P.RADICAL_EXT,
  P.RADICAL_TOP,
  P.DOUBLE_EXT,
  P.ARROW_TOP,
  P.ARROW_BOTTOM,
  P.DOUBLE_ARROW_TOP,
  P.DOUBLE_ARROW_BOTTOM,
]);

/** Alt alta duran parçaların birlikte gösterdiği sembol. */
export function columnSymbol(parts: string[]): string | null {
  const whole = parts.filter((s) => /[(){}[\]⌊⌋⌈⌉√↑↓↕⇑⇓⇕]/.test(s));
  if (whole.length > 0) return whole.find((s) => /[{}√]/.test(s)) ?? whole[0]!;
  const has = (sym: string) => parts.includes(sym);
  if (has('⎷') || has(P.RADICAL_TOP) || has(P.RADICAL_EXT)) return '√';
  if (has('⎨')) return '{';
  if (has('⎬')) return '}';
  // Ortasız süslü parantez parçaları: \lgroup, \rgroup ve \lmoustache, \rmoustache
  if (has('⎧') && has('⎭')) return '⎰';
  if (has('⎫') && has('⎩')) return '⎱';
  if (has('⎧') || has('⎩')) return '(';
  if (has('⎫') || has('⎭')) return ')';
  if (has('⎛') || has('⎝')) return '(';
  if (has('⎞') || has('⎠')) return ')';
  if (has('⎡')) return has('⎣') ? '[' : '⌈';
  if (has('⎣')) return '⌊';
  if (has('⎤')) return has('⎦') ? ']' : '⌉';
  if (has('⎦')) return '⌋';
  if (has(P.ARROW_TOP)) return has(P.ARROW_BOTTOM) ? '↕' : '↑';
  if (has(P.ARROW_BOTTOM)) return '↓';
  if (has(P.DOUBLE_ARROW_TOP)) return has(P.DOUBLE_ARROW_BOTTOM) ? '⇕' : '⇑';
  if (has(P.DOUBLE_ARROW_BOTTOM)) return '⇓';
  if (has(P.DOUBLE_EXT) || has('∥')) return '∥';
  if (has('⏐') || has('|') || has('⎢') || has('⎥') || has('⎜') || has('⎟') || has('⎪')) return '|';
  return null;
}

/** Alt alta değen parçaları (⎛ ⎜ ⎝) tek ayraçta toplar. */
function mergeColumns(marks: Mark[]): Glyph[] {
  const out: Glyph[] = [];
  let column: Mark[] = [];
  let area: Box | null = null;
  const flush = () => {
    const sym = column.length > 0 ? columnSymbol(column.map((p) => p.sym!)) : null;
    if (sym && (column.length > 1 || sym !== column[0]!.sym)) out.push(join(sym, column));
    else out.push(...column);
    column = [];
    area = null;
  };
  for (const mark of marks) {
    if (!mark.sym || !COLUMN.has(mark.sym)) {
      flush();
      out.push(mark);
      continue;
    }
    const touches =
      area !== null &&
      overlapY(area, mark.box) > -0.06 * em(mark) &&
      overlapY(area, mark.box) < 0.7 * Math.min(height(area), height(mark.box)) &&
      overlapX(area, mark.box) > -0.02 * em(mark);
    if (!touches) flush();
    column.push(mark);
    area = area ? union(area, mark.box) : mark.box;
  }
  flush();
  return out;
}

// ─── Yatay süslü parantez ────────────────────────────────────────────────────

const TIPS = new Set<string>([P.TIP_DOWN_LEFT, P.TIP_DOWN_RIGHT, P.TIP_UP_LEFT, P.TIP_UP_RIGHT, P.BRACE_EXT]);

/** Dört uç ve aralarındaki iki çizgi: `\overbrace` ya da `\underbrace`. */
function mergeBraces(glyphs: Glyph[], rules: Set<Rule>): Glyph[] {
  const out: Glyph[] = [];
  for (let i = 0; i < glyphs.length; i++) {
    // Bazı fontlarda aradaki çizgi de küçük karakterlerin yan yana dizilmesiyle oluşur.
    let end = i;
    for (let tips = 0; end < glyphs.length && tips < 4 && TIPS.has(glyphs[end]!.sym ?? ''); end++) {
      if (glyphs[end]!.sym !== P.BRACE_EXT) tips++;
    }
    const parts = glyphs.slice(i, end);
    if (parts.filter((g) => g.sym !== P.BRACE_EXT).length < 4) {
      out.push(glyphs[i]!);
      continue;
    }
    const sorted = [...parts].sort((a, b) => a.box.x0 - b.box.x0);
    const brace = join(sorted[0]!.sym === P.TIP_UP_LEFT ? '⏟' : '⏞', sorted);
    for (const rule of rules) {
      const inside = overlapX(rule.box, brace.box) > 0.98 * width(rule.box) && overlapY(rule.box, brace.box) > 0;
      if (!inside) continue;
      rules.delete(rule);
      // Aradaki çizgi de sembolün basılı biçimine girer.
      const { x0, y0, x1, y1 } = rule.box;
      brace.outline.push({ path: [Draw.Move, x0, y0, Draw.Line, x1, y0, Draw.Line, x1, y1, Draw.Line, x0, y1, Draw.Close], matrix: IDENTITY });
    }
    out.push(brace);
    i = end - 1;
  }
  return out;
}

// ─── Üst üste veya yan yana binen ikililer ───────────────────────────────────

type Relation = 'over' | 'touching' | 'near' | 'stacked';

/** [ilk, ikinci, sonuç, konum]. `over`: üst üste, `touching`: yan yana değiyor, `near`: arada az boşluk var, `stacked`: alt alta. */
const PAIRS: [string, string, string, Relation][] = [
  [P.MAPS_BAR, '→', '↦', 'touching'],
  [P.MAPS_BAR, '⟶', '⟼', 'touching'],
  [P.HOOK_LEFT, '→', '↪', 'touching'],
  ['←', P.HOOK_RIGHT, '↩', 'touching'],
  ['−', '→', '⟶', 'touching'],
  ['←', '−', '⟵', 'touching'],
  ['−', '−', '−', 'touching'],
  ['−', '⟶', '⟶', 'touching'],
  ['⟵', '−', '⟵', 'touching'],
  ['⃗', '⃗', '⃗', 'touching'],
  ['=', '⇒', '⟹', 'touching'],
  ['⇐', '=', '⟸', 'touching'],
  ['←', '→', '⟷', 'touching'],
  ['⇐', '⇒', '⟺', 'touching'],
  ['|', '=', '⊨', 'touching'],
  ['▷', '◁', '⋈', 'touching'],
  [P.DASH, P.DASH, P.DASH, 'near'],
  [P.DASH, P.DASH_HEAD_RIGHT, '⇢', 'near'],
  [P.DASH_HEAD_LEFT, P.DASH, '⇠', 'near'],
  ['⇠', P.DASH, '⇠', 'near'],
  ['/', '0', '∅', 'over'],
  ['0', '/', '∅', 'over'],
  ['¯', 'h', 'ℏ', 'over'],
  [P.L_STROKE, 'l', 'ł', 'over'],
  [P.L_STROKE, 'L', 'Ł', 'over'],
  ['∼', '=', '≅', 'stacked'],
  ['·', '=', '≐', 'stacked'],
  ['.', '=', '≐', 'stacked'],
  ['⇀', '↽', '⇌', 'stacked'],
];

const PAIR_MAP = new Map<string, [string, Relation][]>();
for (const [a, b, result, relation] of PAIRS) {
  const key = a + b;
  PAIR_MAP.set(key, [...(PAIR_MAP.get(key) ?? []), [result, relation]]);
}

/** Harfin üstüne binen işaretler. Yalnızca hazır bir harf oluşuyorsa birleştirilir: `g` + `˘` -> `ğ`. */
const ACCENTS: Record<string, string> = {
  '`': '\u0300',
  '´': '\u0301',
  'ˆ': '\u0302',
  '˜': '\u0303',
  '¯': '\u0304',
  '˘': '\u0306',
  '˙': '\u0307',
  '¨': '\u0308',
  '˚': '\u030A',
  '˝': '\u030B',
  'ˇ': '\u030C',
  '¸': '\u0327',
};

function mergePairs(glyphs: Glyph[]): Glyph[] {
  const out: Glyph[] = [];
  for (const glyph of glyphs) {
    let current = glyph;
    // Sonuç yeni bir ikilinin parçası olabilir: `|` + (`−` + `→`) -> `⟼`
    for (let previous = out.at(-1); previous; previous = out.at(-1)) {
      const merged = pair(previous, current);
      if (!merged) break;
      out.pop();
      current = merged;
    }
    out.push(current);
  }
  return out;
}

const RELATION = /^[=<>∈∋∼≃≅≈≡≤≥⊂⊃⊆⊇⊏⊐→←↔⇒⇐⇔≺≻⊢⊨∥|∃]$/u;

function pair(a: Glyph, b: Glyph): Glyph | null {
  if (!a.sym || !b.sym) return null;
  // Olumsuzluk çizgisi TeX'te sembolden önce, OpenType fontlarda sonra gelir.
  if (a.sym === P.NOT || b.sym === P.NOT) {
    const base = a.sym === P.NOT ? b : a;
    if (base.sym === P.NOT || overlapX(a.box, b.box) < 0.3 * Math.min(width(a.box), width(b.box))) return null;
    return { ...join((base.sym + P.NOT).normalize('NFC'), [a, b]), box: union(a.box, b.box) };
  }
  // `\notin` gibi komutlar düz bölü işaretini sembolün üstüne basar.
  if ((b.sym === '/' && RELATION.test(a.sym)) || (a.sym === '/' && RELATION.test(b.sym))) {
    const base = a.sym === '/' ? b : a;
    if (Math.abs(centerX(a.box) - centerX(b.box)) < 0.15 * em(base) && overlapY(a.box, b.box) > 0) {
      return join((base.sym + P.NOT).normalize('NFC'), [a, b]);
    }
  }
  for (const [sym, relation] of PAIR_MAP.get(a.sym + b.sym) ?? []) {
    if (related(a, b, relation)) return join(sym, [a, b]);
  }
  return accented(a, b) ?? accented(b, a);
}

function related(a: Glyph, b: Glyph, relation: Relation): boolean {
  const size = Math.max(em(a), em(b));
  const x = overlapX(a.box, b.box);
  if (relation === 'touching' || relation === 'near') {
    return x > (relation === 'near' ? -0.4 : -0.06) * size && centerX(a.box) < centerX(b.box) && Math.abs(centerY(a.box) - centerY(b.box)) < 0.15 * size;
  }
  if (relation === 'over') return x > 0.5 * Math.min(width(a.box), width(b.box)) && overlapY(a.box, b.box) > 0;
  return (
    x > 0.9 * Math.min(width(a.box), width(b.box)) &&
    centerY(a.box) < centerY(b.box) &&
    -overlapY(a.box, b.box) < 0.25 * size
  );
}

function accented(accent: Glyph, letter: Glyph): Glyph | null {
  const mark = ACCENTS[accent.sym!];
  // Formüldeki `\hat{H}` iki ayrı işarettir; `ğ` ise tek harf.
  if (!mark || letter.math || !/^\p{L}$/u.test(letter.sym!)) return null;
  const composed = (letter.sym! + mark).normalize('NFC');
  // Alfabelerde yeri olan harfler birleşir; `ẋ` gibi türev işaretli değişkenler ayrı kalır.
  if (composed.length !== 1 || composed.charCodeAt(0) > 0x24f) return null;
  const size = em(letter);
  const centered = Math.abs(centerX(accent.box) - centerX(letter.box)) < 0.3 * size;
  const gap = mark === '\u0327' ? accent.box.y0 - letter.box.y1 : letter.box.y0 - accent.box.y1;
  if (!centered || gap < -0.35 * size || gap > 0.3 * size) return null;
  return { ...join(composed, [accent, letter]), origin: letter.origin, advance: letter.advance };
}

// ─── Kök ─────────────────────────────────────────────────────────────────────

/** Kök işaretini, sağ üst köşesinden başlayan üst çizgiyle birleştirir. */
function attachRadicalBar(glyph: Glyph, rules: Set<Rule>): Glyph {
  if (glyph.sym !== '√') return glyph;
  const near = 0.12 * em(glyph);
  for (const rule of rules) {
    const horizontal = width(rule.box) > height(rule.box);
    if (!horizontal || Math.abs(rule.box.x0 - glyph.box.x1) > near || Math.abs(rule.box.y0 - glyph.box.y0) > near) continue;
    rules.delete(rule);
    return { ...glyph, barFrom: glyph.box.x1, box: union(glyph.box, rule.box) };
  }
  return glyph;
}

// ─── Bitişik harfler ─────────────────────────────────────────────────────────

const LIGATURES: Record<string, string> = { ﬀ: 'ff', ﬁ: 'fi', ﬂ: 'fl', ﬃ: 'ffi', ﬄ: 'ffl', ﬅ: 'st', ﬆ: 'st' };
/** Harflerin göreli genişliği; yalnızca ligatürü bölmeye yarar. */
const SHARE: Record<string, number> = { f: 0.3, i: 0.25, l: 0.25, s: 0.38, t: 0.35, j: 0.28 };

/** Elde bitişik `ﬁ` yazılmaz: harfler ayrılır, kutu aralarında paylaştırılır. */
function splitLigature(glyph: Glyph): Glyph[] {
  const text = [...(glyph.sym ?? '')].map((c) => LIGATURES[c] ?? c).join('');
  const letters = [...text];
  if (letters.length < 2 || !letters.every((c) => /\p{L}/u.test(c))) return [glyph];
  const share = letters.map((c) => SHARE[c] ?? 0.5);
  const sum = share.reduce((a, b) => a + b, 0);
  let x = glyph.box.x0;
  return letters.map((sym, i) => {
    const x0 = x;
    x += (width(glyph.box) * share[i]!) / sum;
    const end = i < letters.length - 1 ? x : glyph.origin[0] + glyph.advance;
    return { ...glyph, sym, box: { ...glyph.box, x0, x1: x }, origin: [x0, glyph.origin[1]], advance: end - x0, outline: [], ...(i === 0 && { tied: glyph.outline }) };
  });
}

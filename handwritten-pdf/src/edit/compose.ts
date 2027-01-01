import { BIG, isFormula, isLetter, text, type Token } from '../notebook/rows.ts';
import { spell, writable } from '../scan/scene.ts';
import { typeset, type Typeset } from '../scan/tex.ts';
import { centerX, centerY, height, multiply, overlapX, transformBox, union, width, type Box, type Matrix } from '../scene/geometry.ts';
import type { Glyph } from '../scene/merge.ts';
import type { Rule } from '../scene/read.ts';
import { styled } from '../symbols/normalize.ts';
import { covers, editsIn, printOf, type Edit, type NewInk, type Segment } from './rewrite.ts';

/** Yeni yazının, yerine geçtiği basılı yazıdan aldığı özellikler. */
type Look = Pick<ReturnType<typeof printOf>, 'size' | 'bold' | 'color' | 'tall'>;

/** Kullanıcının yazdığını basılı yazının boyunda dizer. Yazılamayan bir şey varsa null. */
export function compose(kind: Edit['kind'], value: string, look: Look): NewInk | null {
  const made = kind === 'word' ? composeWord(value.trim(), look) : composeFormula(value, look);
  return made && made.glyphs.length + made.rules.length > 0 && made.glyphs.every(writable) ? made : null;
}

function composeWord(value: string, look: Look): NewInk | null {
  if (value === '') return null;
  const glyphs = spell([...value.replace(/\s+/g, ' ')], [0, 0], 1, look);
  return { glyphs, rules: [], box: glyphs.map((g) => g.box).reduce(union) };
}

function composeFormula(value: string, { size, color, tall }: Look): NewInk | null {
  const [inline, display] = [typeset(value, false), typeset(value, true)];
  // Ayrı satırdaki formülde kesirler ve toplamlar büyük dizilir; basılının yüksekliğine yakın olan seçilir.
  const off = (t: Typeset | null) => (t ? Math.abs(Math.log(height(t.box) / tall)) : Infinity);
  const made = off(display) < off(inline) - 0.05 ? display : inline;
  if (!made) return null;
  const at: Matrix = [size, 0, 0, size, 0, 0];
  const glyphs = made.glyphs.map((g): Glyph => ({
    ...g,
    box: transformBox(at, g.box),
    origin: [g.origin[0] * size, g.origin[1] * size],
    size: g.size * size,
    advance: g.advance * size,
    color,
    outline: g.outline.map((o) => ({ path: o.path, matrix: multiply(at, o.matrix) })),
    ...(g.barFrom !== undefined && { barFrom: g.barFrom * size }),
  }));
  return { glyphs, rules: made.rules.map((box) => ({ box: transformBox(at, box), color })), box: transformBox(at, made.box) };
}

/** Düzeltme penceresinin açılacağı metin: aralıktaki kelimeler ve daha önce yapılmış düzeltmeler. */
export function readingOf(segment: Segment, edits: readonly Edit[], from: number, to: number): { kind: Edit['kind']; value: string } {
  const { edits: old } = editsIn(segment, edits, from, to);
  if (old.length === 1 && segment.tokens.slice(from, to + 1).every((t) => covers(old[0]!, t))) return { kind: old[0]!.kind, value: old[0]!.value };
  const parts: { formula: boolean; value: string | null }[] = [];
  const told = new Set<Edit>();
  for (const token of segment.tokens.slice(from, to + 1)) {
    const edit = old.find((e) => covers(e, token));
    if (edit && told.has(edit)) continue;
    if (edit) told.add(edit);
    if (edit && !edit.ink) continue;
    const formula = edit ? edit.kind === 'formula' : isFormula(token);
    parts.push({ formula, value: edit ? edit.value : formula ? latexOf(token) : text(token) });
  }
  if (!parts.some((p) => p.formula)) return { kind: 'word', value: parts.map((p) => p.value).join(' ') };
  // Formülü LaTeX'e çevrilemeyen yer boş açılır, kullanıcı baştan yazar.
  if (parts.some((p) => p.value === null)) return { kind: 'formula', value: '' };
  const value = parts.map(({ formula, value }, i) => (formula ? value! : `\\text{${i > 0 ? ' ' : ''}${escape(value!)}${i < parts.length - 1 ? ' ' : ''}}`)).join(' ');
  return { kind: 'formula', value: value.replaceAll(' } \\text{ ', ' ') };
}

// ─── Basılı formülden LaTeX ──────────────────────────────────────────────────

const ESCAPED: Record<string, string> = { '\\': '\\backslash ', '{': '\\{', '}': '\\}', '%': '\\%', '#': '\\#', '&': '\\&', $: '\\$', _: '\\_', '~': '\\sim ', '^': '\\hat{}' };
const escape = (value: string) => value.replace(/[{}%#&$_]/g, '\\$&');

/** Kullanıcının tanıyacağı adlar; öbür semboller kendileri olarak yazılır, dizgi onları da anlar. */
const NAMES: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'varepsilon', ϵ: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ϑ: 'vartheta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu',
  ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', υ: 'upsilon', φ: 'varphi', ϕ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
  Γ: 'Gamma', Δ: 'Delta', Θ: 'Theta', Λ: 'Lambda', Ξ: 'Xi', Π: 'Pi', Σ: 'Sigma', Φ: 'Phi', Ψ: 'Psi', Ω: 'Omega',
  '≤': 'leq', '≥': 'geq', '≠': 'neq', '≈': 'approx', '∼': 'sim', '≡': 'equiv', '→': 'to', '⇒': 'Rightarrow', '⇔': 'Leftrightarrow', '↦': 'mapsto', '∈': 'in', '∉': 'notin',
  '⊂': 'subset', '⊆': 'subseteq', '∪': 'cup', '∩': 'cap', '∞': 'infty', '∂': 'partial', '∇': 'nabla', '∀': 'forall', '∃': 'exists', '·': 'cdot', '⋅': 'cdot', '×': 'times', '±': 'pm',
  '∑': 'sum', '∏': 'prod', '∫': 'int', '′': 'prime', '…': 'ldots', '⋯': 'cdots', '‖': '|', '⟨': 'langle', '⟩': 'rangle', ℓ: 'ell',
};
const PLAIN: Record<string, string> = { '−': '-', '∗': '*' };

/** Basılı formül parçasının LaTeX'i. Dizilince aynı sembolleri vermiyorsa null: yanlış bir öneri gösterilmez. */
export function latexOf(token: Token): string | null {
  const made = build(token.glyphs, token.rules, 0);
  if (!made) return null;
  const again = typeset(made.latex, false);
  const list = (glyphs: Glyph[]) => glyphs.map((g) => g.sym).sort().join('\u0001');
  return again && again.rules.length === token.rules.length && list(again.glyphs) === list(token.glyphs) ? made.latex : null;
}

/** Satırda tek parça gibi duran şey: bir sembol, kesir ya da kök. */
interface Item {
  box: Box;
  base: number;
  size: number;
  latex: string;
  glyph: Glyph | null;
  /** Parçanın bütün sembolleri ve çizgileri; üste ya da alta yazılmışsa yeniden çevrilir. */
  ink: { glyphs: Glyph[]; rules: Rule[] };
  /** Kesir: yazısı küçük olabilir, satırda olup olmadığını çizgisinin yeri söyler. */
  bar?: true;
}

interface Built {
  latex: string;
  base: number;
  size: number;
}

const within = (x: number, a: number, z: number) => x > a && x < z;
/** Harfin üstüne konan işaretler. */
const ACCENTS: Record<string, string> = { 'ˆ': 'hat', '˜': 'tilde', '¯': 'bar', '˙': 'dot', '¨': 'ddot', 'ˇ': 'check', '⃗': 'vec' };

function build(glyphs: Glyph[], rules: Rule[], depth: number): Built | null {
  if (glyphs.length === 0 || depth > 6 || glyphs.some((g) => g.sym === null)) return null;
  const free = new Set<Glyph>(glyphs);
  const lines = new Set<Rule>(rules);
  const items: Item[] = [];
  const take = (test: (b: Box) => boolean) => {
    const inside = { glyphs: [...free].filter((g) => test(g.box)), rules: [...lines].filter((r) => test(r.box)) };
    for (const g of inside.glyphs) free.delete(g);
    for (const r of inside.rules) lines.delete(r);
    return inside;
  };
  // Kesirler ve kökler, en genişinden başlayarak: içlerindekiler ayrıca çevrilir.
  const frames = [...rules.map((rule) => ({ box: rule.box, rule, root: null })), ...glyphs.filter((g) => g.sym === '√' && g.barFrom !== undefined).map((root) => ({ box: { ...root.box, x0: root.barFrom! }, rule: null, root }))];
  for (const { box, rule, root } of frames.sort((a, b) => width(b.box) - width(a.box))) {
    const across = (b: Box) => within(centerX(b), box.x0 - 0.5, box.x1 + 0.5);
    if (rule) {
      if (!lines.delete(rule)) continue;
      const y = centerY(box);
      const reach = (side: -1 | 1) => take((b) => across(b) && (side < 0 ? centerY(b) < y : centerY(b) > y));
      const sides = [reach(-1), reach(1)];
      const [top, bottom] = sides.map((part) => build(part.glyphs, part.rules, depth + 1));
      if (!top || !bottom) return null;
      const size = Math.max(top.size, bottom.size);
      items.push({ box, base: y + 0.25 * size, size, latex: `\\frac{${top.latex}}{${bottom.latex}}`, glyph: null, bar: true, ink: { glyphs: sides.flatMap((p) => p.glyphs), rules: [rule, ...sides.flatMap((p) => p.rules)] } });
    } else {
      if (!free.delete(root)) continue;
      const part = take((b) => across(b) && within(centerY(b), box.y0, box.y1 + 0.2 * root.size));
      const inside = build(part.glyphs, part.rules, depth + 1);
      if (!inside) return null;
      items.push({ box: root.box, base: inside.base, size: inside.size, latex: `\\sqrt{${inside.latex}}`, glyph: null, ink: { glyphs: [root, ...part.glyphs], rules: part.rules } });
    }
  }
  for (const mark of [...free].filter((g) => ACCENTS[g.sym!])) {
    const host = [...free].filter((g) => g !== mark && !ACCENTS[g.sym!] && overlapX(g.box, mark.box) > 0 && centerY(g.box) > centerY(mark.box)).sort((a, b) => a.box.y0 - b.box.y0)[0];
    if (!host || !free.delete(mark) || !free.delete(host)) return null;
    items.push({ box: host.box, base: host.origin[1], size: host.size, latex: `\\${ACCENTS[mark.sym!]}{${nameOf(host)}}`, glyph: null, ink: { glyphs: [host, mark], rules: [] } });
  }
  const big = [...free].filter((g) => BIG.has(g.sym!));
  for (const g of big) free.delete(g);
  for (const g of big) {
    const ink: Item['ink'] = { glyphs: [g], rules: [] };
    const reach = (side: -1 | 1) => {
      const middle = (b: Box) => overlapX(b, g.box) > 0 && (side < 0 ? b.y1 < g.box.y0 + 0.1 * g.size : b.y0 > g.box.y1 - 0.1 * g.size);
      const core = [...free].filter((o) => o.size < 0.85 * g.size && middle(o.box));
      if (core.length === 0) return '';
      const row = core.map((o) => o.box).reduce(union);
      const part = take((b) => overlapX(b, { ...row, x0: row.x0 - 0.3 * g.size, x1: row.x1 + 0.3 * g.size }) > 0 && within(centerY(b), row.y0 - 1, row.y1 + 1));
      ink.glyphs.push(...part.glyphs);
      ink.rules.push(...part.rules);
      return build(part.glyphs, part.rules, depth + 1)?.latex ?? null;
    };
    const [over, under] = [reach(-1), reach(1)];
    if (over === null || under === null) return null;
    items.push({ box: g.box, base: centerY(g.box) + 0.25 * g.size, size: g.size, latex: nameOf(g) + (under && `_{${under}}`) + (over && `^{${over}}`), glyph: g, ink });
  }
  if (lines.size > 0) return null;
  for (const g of free) {
    // CMEX'in büyük ayraçları taban çizgisine oturmaz, ortaları satırın ortasındadır.
    const hangs = height(g.box) > 1.15 * g.size;
    items.push({ box: g.box, base: hangs ? centerY(g.box) + 0.25 * g.size : g.origin[1], size: g.size, latex: nameOf(g), glyph: g, ink: { glyphs: [g], rules: [] } });
  }
  items.sort((a, b) => a.box.x0 - b.box.x0);
  const firm = items.some((i) => !i.bar) ? items.filter((i) => !i.bar) : items;
  const size = Math.max(...firm.map((i) => i.size));
  const seats = firm.filter((i) => i.size > 0.85 * size).sort((a, b) => a.base - b.base);
  const { base } = seats[seats.length >> 1]!;
  const isMain = (i: Item) => (i.bar ? Math.abs(centerY(i.box) - base + 0.25 * size) < 0.15 * size : i.size > 0.85 * size && Math.abs(i.base - base) < 0.2 * size);
  // Aynı boyda ama başka hizada duran sembol matris ya da çok satırlı formüldür.
  if (seats.some((i) => !isMain(i))) return null;
  let latex = '';
  let word = '';
  const scripts: { up: Item[]; down: Item[] } = { up: [], down: [] };
  const script = (list: Item[], mark: string) => {
    if (list.length === 0) return true;
    const made = build(list.flatMap((i) => i.ink.glyphs), list.flatMap((i) => i.ink.rules), depth + 1);
    if (made) latex += `${latex === '' ? '{}' : ''}${mark}{${made.latex}}`;
    return made !== null;
  };
  const closeWord = () => {
    if (word !== '') latex += word.length > 1 ? `\\operatorname{${word}}` : `\\mathrm{${word}}`;
    word = '';
  };
  const closeScripts = () => {
    const ok = script(scripts.down, '_') && script(scripts.up, '^');
    [scripts.up, scripts.down] = [[], []];
    return ok;
  };
  for (const item of items) {
    if (!isMain(item)) {
      closeWord();
      (centerY(item.box) < base - 0.25 * size ? scripts.up : scripts.down).push(item);
      continue;
    }
    if (!closeScripts()) return null;
    const { glyph } = item;
    if (glyph && isLetter(glyph) && !glyph.bold && !STYLED.has(glyph.sym!)) {
      word += glyph.sym;
      continue;
    }
    closeWord();
    latex += (/\\[a-zA-Z]+$/.test(latex) && /^[a-zA-Z]/.test(item.latex) ? ' ' : '') + item.latex;
  }
  closeWord();
  return closeScripts() ? { latex: latex.trim(), base, size } : null;
}

/** `ℝ`, `ℱ`, `𝔤` gibi özel biçimli harflerin komutları. */
const STYLED = new Map(
  (['double', 'script', 'fraktur'] as const).flatMap((style) =>
    [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'].map((letter) => [styled(letter, style), `\\${{ double: 'mathbb', script: 'mathcal', fraktur: 'mathfrak' }[style]}{${letter}}`] as const),
  ),
);

function nameOf(g: Glyph): string {
  const sym = g.sym!;
  const plain = STYLED.get(sym) ?? ESCAPED[sym] ?? PLAIN[sym] ?? (NAMES[sym] ? `\\${NAMES[sym]}` : sym);
  const tall = height(g.box) / g.size;
  // Uzayan ayraçlar; eşi başka parçada kalmış olabileceği için `\\left` kullanılmaz.
  if (/^[()[\]{}|‖⟨⟩]$/.test(sym) && tall > 1.15) return `\\${tall < 1.5 ? 'big' : tall < 2.1 ? 'Big' : tall < 2.7 ? 'bigg' : 'Bigg'}${plain}`;
  if (!g.bold) return plain;
  return /^[a-zA-Z\d]$/.test(sym) && !g.math ? `\\mathbf{${sym}}` : `\\boldsymbol{${plain}}`;
}

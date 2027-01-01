import { centerX, centerY, height, overlapX, overlapY, union, width, type Box } from '../scene/geometry.ts';
import type { Glyph } from '../scene/merge.ts';
import type { Rule } from '../scene/read.ts';
import { WORD_GAP } from '../hand/write.ts';

/** Sayfadan birlikte taşınacak parça: semboller, çizgiler ve varsa basılı kalan şekil alanı. */
export interface Ink {
  glyphs: Glyph[];
  rules: Rule[];
  box: Box;
}

/** Aynı satırdaki semboller; kesir, kök, matris gibi yüksek formüller tek satır sayılır. */
export interface Row extends Ink {
  /** Satırın ana yazı boyu ve taban çizgisi. */
  size: number;
  base: number;
  /** Tek başına duran ispat sonu kutusu; dört çizgidir, harfi yoktur. */
  end?: true;
}

/** Satırın, arasında boşluk olmayan parçası: kelime ya da formül parçası. */
export interface Token extends Ink {
  size: number;
  base: number;
  /** Önceki parçayla ilişkisi. `tie`: aynı formülün devamı, satır burada bölünmez. */
  glue: 'space' | 'tie' | 'none';
  /** Önceki parçayla arasındaki basılı boşluk, punto. */
  gap: number;
  /** Parçanın PDF'teki sayfası. */
  page: number;
}

export const boxOf = (items: { box: Box }[]) => items.map((i) => i.box).reduce(union);
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
export const flat = (r: { box: Box }) => width(r.box) > 2 * height(r.box);

/** Formülde iki yanını birbirine bağlayan işaretler. */
const OPERATOR = new Set('=<>≤≥≠≈≡∼≃≅≐∝∈∉∋⊂⊆⊃⊇⊊⊋→←↔⇒⇐⇔↦⟶⟵⟷⟹⟸⟺⟼↪≪≫≺≻⪯⪰⊢⊨∣+−±∓×·∘⊕⊖⊗⊙∪∩∧∨⋅÷∗⋆∖≔⊥∥≲≳');
const RELATION = new Set('=<>≤≥≠≈≡∼≃≅≐∝∈∉⊂⊆⊃⊇→←↔⇒⇐⇔↦⟶⟹⟺≪≫≺≻⪯⪰≔≲≳');
/** Sınırları üstüne ve altına yazılan işaretler. */
export const BIG = new Set('∑∏∐⋃⋂⨁⨂⨀⨄⨆⋁⋀∫∬∭∮');
const SYMBOL = /^[\p{Script=Greek}∑∏∐∫∬∭∮√∂∇∞∀∃∅ℏℓℜℑ⟨⟩‖′″]$/u;

export const isLetter = (g: Glyph) => !g.math && g.sym !== null && /^\p{L}$/u.test(g.sym) && !/\p{Script=Greek}/u.test(g.sym);
const isMath = (g: Glyph) => g.math || (g.sym !== null && (OPERATOR.has(g.sym) || SYMBOL.test(g.sym) || isStyled(g.sym)));
/** `ℝ`, `𝒜`, `𝔤` gibi matematik alfabesinden harf. */
const isStyled = (sym: string) => /^\p{L}$/u.test(sym) && sym.normalize('NFKC') !== sym.normalize('NFC');

/** Aynı taban çizgisindeki semboller. */
interface Line extends Ink {
  size: number;
  base: number;
  weight: number;
  /** Düz yazı harfi sayısı. */
  letters: number;
}

/** Sembolleri satırlara ayırır. Verilen bölge tek sütun olmalıdır. */
export function rowsOf(glyphs: Glyph[], all: Rule[]): Row[] {
  const squares = squaresOf(all, glyphs);
  const rules = all.filter((r) => !squares.some((q) => q.includes(r)));
  const lines: Line[] = [];
  const floating: Glyph[] = [];
  const seated: Glyph[] = [];
  for (const g of glyphs) {
    const drop = g.box.y0 - g.origin[1];
    // CMEX sembolleri taban çizgisine oturmaz, ondan aşağı sarkar.
    const hangs = drop > -0.12 * g.size && height(g.box) > 0.6 * g.size;
    (hangs || height(g.box) > 1.6 * g.size ? floating : seated).push(g);
  }
  seated.sort((a, b) => a.origin[1] - b.origin[1]);
  let group: Glyph[] = [];
  const close = () => {
    if (group.length > 0) lines.push(lineOf(group));
    group = [];
  };
  for (const g of seated) {
    if (group.length > 0 && g.origin[1] - group.at(-1)!.origin[1] > 0.07 * g.size) close();
    group.push(g);
  }
  close();

  // Birbirine ait satırlar kümelenir: kesrin payı ve paydası, toplamın sınırları, matrisin satırları.
  const parent = lines.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const join = (a: number, b: number) => (parent[find(a)] = find(b));
  /** İki ayrı yazı satırı, aralarındaki bir üs yüzünden tek satır sayılmamalı. */
  const wordy = (i: number) => lines.some((l, k) => l.letters > 5 && find(k) === find(i));
  const mayJoin = (a: number, b: number) => find(a) === find(b) || !(wordy(a) && wordy(b));
  const order = lines.map((_, i) => i).sort((a, b) => lines[b]!.weight - lines[a]!.weight);
  // Tek formül olduğu bilinen semboller ayrı taban çizgilerinde de olsa aynı satırdır.
  const units = new Map<number, number>();
  for (const i of order) {
    for (const unit of new Set(lines[i]!.glyphs.flatMap((g) => (g.unit === undefined ? [] : [g.unit])))) {
      const main = units.get(unit);
      if (main === undefined) units.set(unit, i);
      else if (mayJoin(i, main)) join(i, main);
    }
  }
  const axis = (l: Line) => l.base - 0.25 * l.size;

  const loose: Rule[] = [];
  const owners = new Map<object, number>();
  for (const rule of rules) {
    if (!flat(rule)) {
      loose.push(rule);
      continue;
    }
    const y = centerY(rule.box);
    /** Çizginin hemen üstünde veya altında, uçlarının arasında kalan satırlar; en yakını başta. */
    const beside = (side: -1 | 1) =>
      lines
        .map((l, i) => {
          const gaps = l.glyphs.filter((g) => centerX(g.box) > rule.box.x0 - 1 && centerX(g.box) < rule.box.x1 + 1).map((g) => (side < 0 ? y - g.box.y1 : g.box.y0 - y));
          return { i, gap: Math.min(...gaps.filter((gap) => gap > -0.15 * l.size)) };
        })
        .filter(({ i, gap }) => gap < 0.75 * lines[i]!.size)
        .sort((a, b) => a.gap - b.gap)
        .map(({ i }) => i);
    const [above, below] = [beside(-1), beside(1)];
    // Kesrin iki yanındaki yazı aynı eksende durur; altı çizili yazıda böyle bir satır yoktur.
    const main = lines.findIndex(
      (l) =>
        Math.abs(axis(l) - y) < 0.2 * l.size &&
        l.glyphs.some((g) => overlapX(g.box, rule.box) > -1.5 * l.size && overlapX(g.box, rule.box) < 0.3 * l.size),
    );
    // Pay ve payda çizginin uçlarında biter; çizginin üstünden akıp giden yazı pay değildir.
    const [over, under] = [above, below].map((side) => side.filter((i) => i !== main && !runsPast(lines[i]!, rule.box))) as [number[], number[]];
    const [top, bottom] = [above[0] ?? -1, below[0] ?? -1];
    if (over.length > 0 && under.length > 0 && lines[under[0]!]!.base - lines[over[0]!]!.base < 2.6 * Math.max(lines[over[0]!]!.size, lines[under[0]!]!.size)) {
      for (const i of [...over.slice(1), ...under]) join(over[0]!, i);
      if (main >= 0) join(over[0]!, main);
      owners.set(rule, over[0]!);
    } else if (main >= 0 && top < 0 && bottom < 0) owners.set(rule, main);
    else if (top >= 0 && (bottom < 0 || y - lines[top]!.base < 0.4 * lines[top]!.size)) owners.set(rule, top);
    else if (bottom >= 0) owners.set(rule, bottom);
    else loose.push(rule);
  }

  for (const g of floating) {
    const middle = centerY(g.box);
    const inside = lines.map((_, i) => i).filter((i) => {
      const l = lines[i]!;
      return axis(l) > g.box.y0 + 0.1 * g.size && axis(l) < g.box.y1 - 0.1 * g.size && l.glyphs.some((o) => overlapX(o.box, g.box) > -2 * g.size);
    });
    // Toplam işaretinin altındaki ve üstündeki sınırlar.
    const limits = lines.map((_, i) => i).filter((i) => {
      const l = lines[i]!;
      return BIG.has(g.sym ?? '') && l.size < 0.87 * g.size && l.glyphs.some((o) => overlapX(o.box, g.box) > 0 && -overlapY(o.box, g.box) < 0.45 * g.size && overlapY(o.box, g.box) < 0.3 * g.size);
    });
    const nearest = [...inside].sort((a, b) => Math.abs(axis(lines[a]!) - middle) - Math.abs(axis(lines[b]!) - middle));
    const main = nearest[0] ?? order.find((i) => overlapY(lines[i]!.box, g.box) > 0 && overlapX(lines[i]!.box, g.box) > -1.5 * g.size);
    if (main === undefined) {
      lines.push({ ...lineOf([g]), size: g.size, base: middle + 0.25 * g.size });
      parent.push(lines.length - 1);
      order.push(lines.length - 1);
      for (const i of limits) join(i, lines.length - 1);
      continue;
    }
    owners.set(g, main);
    // Yalnızca gerçekten uzayan ayraç (matris, büyük parantez) birden çok satırı bağlar.
    if (height(g.box) > 1.7 * g.size) for (const i of inside) join(i, main);
    for (const i of limits) if (mayJoin(i, main)) join(i, main);
  }

  // Üs, alt simge ve sınırlar kendilerine en yakın ana satıra bağlanır.
  const placed: number[] = [];
  for (const i of order) {
    const l = lines[i]!;
    const near = placed
      .filter((k) => find(i) !== find(k) && Math.abs(l.base - lines[k]!.base) < (l.size < 0.87 * lines[k]!.size ? 1.15 : 0.8) * lines[k]!.size)
      .map((k) => ({ k, far: Math.min(...l.glyphs.map((g) => nearness(g, lines[k]!))) / lines[k]!.size }))
      .filter(({ far }) => far < 1.2)
      .sort((a, b) => a.far - b.far)
      .find(({ k }) => mayJoin(i, k) || (isScript(l, lines[k]!) && !lines.some((o, m) => m !== i && o.letters > 5 && find(m) === find(i))));
    if (near) join(i, near.k);
    placed.push(i);
  }

  const groups = new Map<number, { lines: Line[]; glyphs: Glyph[]; rules: Rule[] }>();
  lines.forEach((l, i) => {
    const key = find(i);
    const g = groups.get(key) ?? { lines: [], glyphs: [], rules: [] };
    g.lines.push(l);
    g.glyphs.push(...l.glyphs);
    groups.set(key, g);
  });
  for (const [item, i] of owners) {
    const g = groups.get(find(i))!;
    if ('sym' in item) g.glyphs.push(item as Glyph);
    else g.rules.push(item as Rule);
  }
  const rows = [...groups.values()].map((g): Row => {
    const main = mainLine(g.lines);
    return { glyphs: g.glyphs, rules: g.rules, box: boxOf([...g.glyphs, ...g.rules]), size: main.size, base: main.base };
  });
  for (const rule of loose) {
    const home = rows
      .filter((r) => overlapX(r.box, rule.box) > -0.3 * r.size && overlapY(r.box, rule.box) > -0.3 * r.size)
      .sort((a, b) => Math.abs(a.base - 0.25 * a.size - centerY(rule.box)) - Math.abs(b.base - 0.25 * b.size - centerY(rule.box)))[0];
    if (!home) {
      rows.push({ glyphs: [], rules: [rule], box: rule.box, size: 0, base: rule.box.y1 });
      continue;
    }
    home.rules.push(rule);
    home.box = union(home.box, rule.box);
  }
  for (const square of squares) {
    const box = boxOf(square.map((r) => ({ box: r.box })));
    const seated = rows.filter((r) => r.glyphs.length > 0 && Math.abs(r.base - box.y1) < 0.4 * r.size).sort((a, b) => Math.abs(a.base - box.y1) - Math.abs(b.base - box.y1))[0];
    if (!seated) {
      const near = [...rows].sort((a, b) => Math.abs(a.base - box.y1) - Math.abs(b.base - box.y1))[0];
      rows.push({ glyphs: [], rules: square, box, size: near?.size || 1.5 * height(box), base: box.y1, end: true });
      continue;
    }
    seated.rules.push(...square);
    seated.box = union(seated.box, box);
  }
  return rows.sort((a, b) => centerY(a.box) - centerY(b.box));
}

/** Dört çizgiden oluşan küçük boş kutu: ispat sonu işareti. Satır sonuna yaslıdır, yazıdan uzakta durur. */
function squaresOf(rules: Rule[], glyphs: Glyph[]): Rule[][] {
  const short = rules.filter((r) => Math.max(width(r.box), height(r.box)) < 12);
  const near = (a: Box, b: Box) => overlapX(a, b) > -0.6 && overlapY(a, b) > -0.6;
  const out: Rule[][] = [];
  for (const top of short.filter(flat)) {
    if (out.some((q) => q.includes(top))) continue;
    const sides = short.filter((r) => !flat(r) && near(r.box, top.box) && Math.abs(r.box.y0 - top.box.y0) < 1);
    const bottom = short.find((r) => flat(r) && r.box.y0 > top.box.y1 + 2 && sides.length === 2 && sides.every((v) => near(v.box, r.box)));
    if (!bottom) continue;
    const square = [top, ...sides, bottom];
    const box = boxOf(square.map((r) => ({ box: r.box })));
    if (!glyphs.some((g) => overlapX(g.box, box) > 0 && overlapY(g.box, box) > 0)) out.push(square);
  }
  return out;
}

/** `d` harfinin altındaki `model` gibi, birbirinden kopuk küçük sözcükler: üssün alt simgesi, ayrı satır değil. */
function isScript(l: Line, host: Line): boolean {
  if (l.size > 0.78 * host.size) return false;
  const sorted = [...l.glyphs].sort((a, b) => a.box.x0 - b.box.x0);
  let run = 0;
  return sorted.every((g, i) => {
    run = i > 0 && g.box.x0 - sorted[i - 1]!.box.x1 < 0.8 * l.size ? run + 1 : 1;
    return run <= 9;
  });
}

function lineOf(glyphs: Glyph[]): Line {
  const box = boxOf(glyphs);
  const largest = Math.max(...glyphs.map((g) => g.size));
  const main = glyphs.filter((g) => g.size > 0.8 * largest);
  const size = median(main.map((g) => g.size));
  return { glyphs, rules: [], box, size, base: median(main.map((g) => g.origin[1])), weight: glyphs.reduce((sum, g) => sum + width(g.box) * g.size ** 2, 0), letters: glyphs.filter(isLetter).length };
}

const runsPast = (l: Line, r: Box) =>
  l.glyphs.filter((g) => isLetter(g) && (g.box.x0 > r.x1 || g.box.x1 < r.x0)).length > 8 ||
  l.glyphs.some((g) => (g.box.x0 < r.x1 + 0.12 * l.size && g.box.x1 > r.x1 + 0.2 * l.size) || (g.box.x1 > r.x0 - 0.12 * l.size && g.box.x0 < r.x0 - 0.2 * l.size));

/** Sembolün satıra uzaklığı: satırdaki en yakın sembole göre. */
function nearness(g: Glyph, line: Line): number {
  let least = Infinity;
  for (const o of line.glyphs) {
    const [dx, dy] = [Math.max(0, -overlapX(g.box, o.box)), Math.max(0, -overlapY(g.box, o.box))];
    // Üs, yanındaki harfe dikeyde değer; üstündeki satıra değmez.
    least = Math.min(least, 0.35 * dx + 2 * dy + 0.4 * Math.abs(centerY(g.box) - (line.base - 0.25 * line.size)));
  }
  return least;
}

/** Yüksek formülde ana satır, bağıntı işaretinin durduğu satırdır; yoksa en dolu satır. */
function mainLine(lines: Line[]): Line {
  const heavy = lines.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (lines.length === 1 || heavy.glyphs.filter(isLetter).length > 12) return heavy;
  const largest = Math.max(...lines.map((l) => l.size));
  const middle = centerY(boxOf(lines));
  const related = lines.filter((l) => l.size > 0.85 * largest && l.glyphs.some((g) => g.sym !== null && RELATION.has(g.sym)));
  if (related.length === 0) return heavy;
  const off = (l: Line) => Math.abs(l.base - 0.25 * l.size - middle);
  return related.reduce((a, b) => (off(b) < off(a) - 0.1 * largest ? b : a));
}

// ─── Kelimeler ───────────────────────────────────────────────────────────────

/** Satırdaki kelimeler ve formül parçaları, soldan sağa. */
export function tokensOf(row: Row, page: number): Token[] {
  const underlines = row.rules.filter((r) => flat(r) && r.box.y0 > row.base && r.box.y0 < row.base + 0.45 * row.size && !row.glyphs.some((g) => overlapX(g.box, r.box) > 0 && centerY(g.box) > r.box.y1));
  const rules = row.rules.filter((r) => !underlines.includes(r));
  const items = [...row.glyphs.map((g) => ({ box: g.box, g })), ...rules.map((r) => ({ box: r.box, r }))].sort((a, b) => a.box.x0 - b.box.x0);
  const tokens: Token[] = [];
  /** Önceki harfin bittiği yer; mürekkebin değil, harfin yer tuttuğu alanın sonu. */
  let end = -Infinity;
  let worded = false;
  for (const item of items) {
    const g = 'g' in item ? item.g : null;
    const gap = (g ? Math.max(g.origin[0], item.box.x0 - 0.3 * row.size) : item.box.x0) - end;
    let token = tokens.at(-1);
    const letter = g !== null && !isMath(g);
    if (!token || gap > (letter && worded ? WORD_GAP : MATH_GAP) * row.size) {
      token = { glyphs: [], rules: [], box: item.box, size: row.size, base: row.base, glue: 'space', gap: tokens.length > 0 ? gap : 0, page };
      tokens.push(token);
    }
    if ('g' in item) token.glyphs.push(item.g);
    else token.rules.push(item.r);
    token.box = union(token.box, item.box);
    end = Math.max(end, g && g.barFrom === undefined ? g.origin[0] + g.advance : item.box.x1);
    worded = letter;
  }
  for (const line of underlines) {
    // Altı çizili kelimeler ayrı ayrı çizilir, yoksa satır orada bölünemez.
    for (const token of tokens) {
      if (overlapX(token.box, line.box) < 0.5 * width(token.box)) continue;
      const box = { ...line.box, x0: Math.max(line.box.x0, token.box.x0), x1: Math.min(line.box.x1, token.box.x1) };
      token.rules.push({ box, color: line.color });
      token.box = union(token.box, box);
    }
  }
  for (let i = 1; i < tokens.length; i++) if (tied(tokens[i - 1]!, tokens[i]!)) tokens[i]!.glue = 'tie';
  return tokens;
}

/** Formülde `\,` boşluğu 0,167 em'dir ve kelime ayırmaz. */
const MATH_GAP = 0.185;

const mainGlyphs = (t: Token) => t.glyphs.filter((g) => Math.abs(g.origin[1] - t.base) < 0.05 * t.size || height(g.box) > 1.1 * t.size);
export const text = (t: { glyphs: Glyph[] }) => t.glyphs.map((g) => g.sym ?? '\ufffd').join('');

/** İki parça aynı formülün mü? İşleçle biten ya da işleçle başlayan parça komşusundan ayrılmaz. */
export function tied(a: Token, b: Token): boolean {
  const last = mainGlyphs(a).at(-1);
  const first = mainGlyphs(b)[0];
  if (!last?.sym || !first?.sym) return Boolean(isFormula(a) && isFormula(b));
  // `∫` ve `∑` kendinden sonra geleni bekler.
  if (OPERATOR.has(last.sym) || OPERATOR.has(first.sym) || BIG.has(last.sym)) return true;
  if (/^[,;.:]$/.test(last.sym)) return false;
  return isFormula(a) && isFormula(b) && b.gap < 0.3 * b.size;
}

/** Formül parçası mı, kelime mi? */
export function isFormula(t: Token): boolean {
  if (t.rules.length > 0 && t.rules.some((r) => r.box.y0 < t.base)) return true;
  const letters = t.glyphs.filter(isLetter).length;
  const math = t.glyphs.filter(isMath).length;
  return math > 0 && math >= letters;
}

export const isRelation = (t: Token) => t.glyphs.some((g) => g.sym !== null && RELATION.has(g.sym));
export const endsWithOperator = (t: Token) => {
  const last = mainGlyphs(t).at(-1);
  return Boolean(last?.sym && (OPERATOR.has(last.sym) || BIG.has(last.sym)));
};

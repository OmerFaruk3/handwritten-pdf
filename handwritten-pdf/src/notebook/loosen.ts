import { hash, random } from '../hand/random.ts';
import { swayer, tiredness, uneven, type Freedom, type Sway } from '../hand/sway.ts';
import { IDENTITY, centerX, centerY, height, overlapX, overlapY, width, type Box, type Matrix } from '../scene/geometry.ts';
import type { Glyph, Scene } from '../scene/merge.ts';
import { moved } from '../scene/move.ts';
import type { Rule } from '../scene/read.ts';
import { blocksOf, type SolidBlock } from './blocks.ts';
import { regionsOf } from './regions.ts';
import { boxOf, isFormula, type Token } from './rows.ts';
import { bodySize } from './story.ts';
import { chanceOf, loneWords, scribbleOver, slipOf, spreadOut } from './strike.ts';

/** "PDF ile aynı" düzende satırları hizadan biraz ayrılmış sayfa. */
export interface Loose {
  scene: Scene;
  /** Sayfadaki bir yerin ne kadar kaydığı. Kutuda yazı yoksa `near` ile aynı satırdaki en yakın yazıya bakılır. */
  shiftAt(box: Box, near?: boolean): [number, number];
}

/** Yanındaki şekle ya da sütuna değmeden gidebileceği yer. */
interface Room {
  left: number;
  right: number;
}

/** Kelimeleri tek tek kayabilen satır. */
interface Line extends Room {
  tokens: Token[];
  marker: Token[];
  size: number;
  base: number;
  box: Box;
  /** Sütunun sağ kenarı. */
  edge: number;
  center: boolean;
  /** Kelimesi karalanabilir. */
  prose: boolean;
  column: string;
}

/** Tek parça kayan denklem. */
interface Solid extends Room {
  block: SolidBlock;
  column: string;
}

interface Plan {
  lines: Line[];
  solids: Solid[];
}

const plans = new WeakMap<Scene, Plan>();
const results = new WeakMap<Scene, { key: string; loose: Loose }>();

/**
 * Satırları hizadan ayırır. Basılı kalan şekle, tabloya ve yan yazıya dokunulmaz; iki sütunlu sayfada
 * satırlar sütun aralığının en çok üçte birine taşar. Denklemler tek parça kayar.
 */
export function loosen(scene: Scene, freedom: Freedom, page: number): Loose {
  const { free, tired, strikes, seed } = freedom;
  const key = [free, tired, strikes, seed, page].join();
  const known = results.get(scene);
  if (known?.key === key) return known.loose;
  let plan = plans.get(scene);
  if (!plan) plans.set(scene, (plan = planOf(scene)));

  const moves = new Map<Glyph, Matrix>();
  const shifts = new Map<Rule, [number, number]>();
  const own = new Set(scene.rules);
  /** Birkaç kelimenin altından geçen çizginin kelimelere düşen parçaları. */
  const pieces: { box: Box; by: [number, number] }[] = [];
  const slips = new Map<Glyph, Glyph[]>();
  const scribbles: Rule[] = [];
  const sways = new Map<string, (y: number) => Sway>();
  const swayAt = (column: string, y: number) => {
    let sway = sways.get(column);
    if (!sway) sways.set(column, (sway = swayer(freedom, `${page} ${column}`, scene.height)));
    return sway(y);
  };
  const put = (ink: { glyphs: Glyph[]; rules: Rule[] }, dx: number, dy: number, grow = 1, base = 0) => {
    for (const g of ink.glyphs) moves.set(g, [1, 0, 0, grow, dx, dy + base * (1 - grow)]);
    for (const r of ink.rules) {
      if (own.has(r)) shifts.set(r, [dx, dy]);
      else pieces.push({ box: r.box, by: [dx, dy] });
    }
  };

  const struckWords = strikes ? wordsToStrike(plan.lines, seed, page) : new Set<Token>();
  for (const line of plan.lines) {
    const { size, base, box, tokens } = line;
    const sway = swayAt(line.column, base);
    const r = random(hash(seed, 'aralık', page, Math.round(base), Math.round(box.x0)));
    const grow = tired ? 1 + 0.07 * tiredness(base, scene.height) : 1;
    const units = unitsOf(tokens);
    const gaps = units.map((unit, i) => (i === 0 ? 0 : unit.box.x0 - units[i - 1]!.box.x1));
    // El yazısında kelime boşluğu basılıdakinden dar görünür; fazla kısılırsa kelimeler yapışır.
    const least = gaps.map((gap) => Math.min(gap, Math.max(0.29 * size, 0.75 * gap)));
    const wanted = gaps.map((gap) => gap * uneven(r, free));
    const [inked, tightest] = [units.reduce((sum, u) => sum + width(u.box), 0), total(least)];
    let start = clamp(0.5 * sway.start * size, -line.left, line.center ? line.right : 1.1 * size);
    /** Kelime aralarının toplamı. Kenara dayanan satırın sonu sütunda kalır, kısa satırınki serbesttir. */
    let space = total(wanted);
    const full = isFull(line);
    if (line.center) space = total(gaps);
    else if (full && units.length > 1) {
      const end = clamp(-0.5 * sway.end * size, -1.1 * size, line.right);
      space = box.x1 + end - box.x0 - start - inked;
      if (space < tightest) {
        const most = box.x1 + line.right - box.x0 - inked - tightest;
        [start, space] = [Math.min(start, most), tightest];
      }
    } else if (full) start = Math.min(start, line.right);
    else space = Math.max(tightest, Math.min(space, line.edge - box.x0 - start - inked));
    // Artan yer, geniş duran aralıklara dağılır; hepsi dar ise eşit paylaşılır.
    let weights = wanted.map((gap, i) => Math.max(0, gap - least[i]!));
    if (total(weights) < 0.1 * size) weights = gaps.map((_, i) => (i === 0 ? 0 : 1));
    const stretch = units.length > 1 ? (space - tightest) / total(weights) : 0;
    const level = (x: number) => 0.17 * size * (sway.rise * ((x - box.x0) / Math.max(width(box), 14 * size) - 0.4) + 0.5 * sway.lift);
    for (const token of line.marker) put(token, start, level(token.box.x0), isFormula(token) ? 1 : grow, token.base);

    const spare = line.edge - (box.x0 + start + inked + space) - 0.4 * size;
    let x = box.x0 + start;
    units.forEach((unit, i) => {
      x += least[i]! + stretch * weights[i]!;
      const first = unit.tokens[0]!;
      const slip = struckWords.has(first) ? slipOf(first, seed, page) : null;
      if (slip && width(slip.box) + 0.35 * size < spare) {
        // Yanlış kelime doğrusunun yerine yazılır, doğrusu ve satırın kalanı sağa kayar.
        const m: Matrix = [1, 0, 0, grow, x - slip.box.x0, level(x) + first.base * (1 - grow)];
        const glyphs = slip.glyphs.map((g) => moved(g, m));
        slips.set(scene.glyphs.find((g) => first.glyphs.includes(g))!, glyphs);
        scribbles.push(scribbleOver(boxOf(glyphs), first.base + level(x), size, glyphs[0]!.color));
        x += width(slip.box) + 0.35 * size;
      }
      const dx = x - unit.box.x0;
      for (const token of unit.tokens) put(token, dx, level(x), isFormula(token) ? 1 : grow, token.base);
      x += width(unit.box);
    });
  }

  for (const { block, left, right, column } of plan.solids) {
    const sway = swayAt(column, block.box.y0);
    const dx = clamp(0.4 * sway.start * block.size, -left, right);
    const dy = 0.1 * sway.lift * block.size;
    for (const strip of block.strips) put(strip, dx, dy);
    for (const number of block.numbers) put(number, clamp(0.15 * sway.start * block.size, -0.3 * block.size, 0), dy);
  }

  const rules = scene.rules.map((rule): Rule => {
    const by = shifts.get(rule);
    const { box } = rule;
    if (by) return { ...rule, box: { x0: box.x0 + by[0], x1: box.x1 + by[0], y0: box.y0 + by[1], y1: box.y1 + by[1] } };
    const under = pieces.filter((p) => p.box.y0 === box.y0 && p.box.y1 === box.y1 && p.box.x0 > box.x0 - 0.01 && p.box.x1 < box.x1 + 0.01);
    if (under.length === 0) return rule;
    const head = under.reduce((a, b) => (b.box.x0 < a.box.x0 ? b : a)).by;
    const tail = under.reduce((a, b) => (b.box.x1 > a.box.x1 ? b : a)).by;
    const dy = (head[1] + tail[1]) / 2;
    return { ...rule, box: { x0: box.x0 + head[0], x1: box.x1 + tail[0], y0: box.y0 + dy, y1: box.y1 + dy } };
  });
  const shiftOf = (g: Glyph): [number, number] => {
    const m = moves.get(g);
    return m ? [m[4], m[5] - g.origin[1] * (1 - m[3])] : [0, 0];
  };
  const loose: Loose = {
    scene: {
      ...scene,
      glyphs: scene.glyphs.flatMap((g) => [...(slips.get(g) ?? []), moved(g, moves.get(g) ?? IDENTITY)]),
      rules: [...rules, ...scribbles],
    },
    shiftAt(box, near = false) {
      const inside = scene.glyphs.find((g) => centerX(g.box) >= box.x0 && centerX(g.box) <= box.x1 && centerY(g.box) >= box.y0 && centerY(g.box) <= box.y1);
      if (inside) return shiftOf(inside);
      let [best, away]: [Glyph | null, number] = [null, Infinity];
      if (near) {
        for (const g of scene.glyphs) {
          const distance = overlapY(g.box, box) > 0 ? Math.max(0, -overlapX(g.box, box)) : Infinity;
          if (distance < away) [best, away] = [g, distance];
        }
      }
      return best && away < 2 * best.size ? shiftOf(best) : [0, 0];
    },
  };
  results.set(scene, { key, loose });
  return loose;
}

/** Satır sütunun sonuna dayanıyor mu? */
const isFull = ({ edge, box, size }: Line) => edge - box.x1 < 2 * size;

/** Karalanacak kelimeler. Basılı düzende yalnızca sağında yer olan kısa satıra fazladan kelime sığar; her birinde en çok bir tane. */
function wordsToStrike(lines: Line[], seed: number, page: number): Set<Token> {
  const words = lines.flatMap((line) => {
    if (!line.prose || line.center || isFull(line)) return [];
    // Satırın oynayabileceği kadar pay bırakılır. İlk kelime, üst satırda bölünen kelimenin devamı olabilir.
    const fits = loneWords(line.tokens).filter((t) => t !== line.tokens[0] && width(slipOf(t, seed, page)!.box) + 2.6 * line.size < line.edge - line.box.x1);
    return fits.length > 0 ? [fits.reduce((a, b) => (chanceOf(b, seed, page) < chanceOf(a, seed, page) ? b : a))] : [];
  });
  return new Set(spreadOut(words, Math.max(5, words.length / 3), (t) => chanceOf(t, seed, page)));
}

const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), Math.max(low, high));
const total = (values: number[]) => values.reduce((sum, v) => sum + v, 0);

/** Aralarında boşluk olmayan kelime ve formül parçaları birlikte kayar. */
function unitsOf(tokens: Token[]): { tokens: Token[]; box: Box }[] {
  const groups: Token[][] = [];
  for (const token of tokens) {
    if (token.glue === 'space' || groups.length === 0) groups.push([token]);
    else groups.at(-1)!.push(token);
  }
  return groups.map((group) => ({ tokens: group, box: boxOf(group) }));
}

/** Sayfada nelerin, ne kadar kayabileceği. Ayarlara bağlı değildir, sayfa başına bir kez hesaplanır. */
function planOf(scene: Scene): Plan {
  const body = bodySize([scene]);
  const lines: Omit<Line, keyof Room>[] = [];
  const solids: Omit<Solid, keyof Room>[] = [];
  /** Yazının yaklaşmaması gereken yerler. */
  const fixed: Box[] = [];
  const turned = scene.glyphs.filter((g) => g.angle !== 0);
  if (turned.length > 0.5 * scene.glyphs.length) return { lines: [], solids: [] };
  const used = new Set<Rule>();
  for (const region of regionsOf(scene, scene.glyphs, scene.rules, body)) {
    const column = String(Math.round(region.left / 40));
    for (const block of blocksOf(region, 0, body)) {
      if (block.kind === 'solid') {
        for (const { box } of [...block.strips, ...block.numbers]) fixed.push(box);
        for (const ink of [...block.strips, ...block.numbers]) for (const r of ink.rules) used.add(r);
        if (block.role === 'formula' || block.role === 'lines') if (!block.strips.some((s) => s.glyphs.some((g) => g.angle !== 0))) solids.push({ block, column });
        continue;
      }
      block.rows.forEach((tokens, i) => {
        if (tokens.length === 0) return;
        const marker = i === 0 ? block.marker : [];
        const box = boxOf(tokens);
        for (const t of [...marker, ...tokens]) for (const r of t.rules) used.add(r);
        fixed.push(boxOf([...marker, ...tokens]));
        lines.push({ tokens, marker, size: tokens[0]!.size, base: tokens[0]!.base, box, edge: Math.max(region.right, box.x1), center: block.center, prose: block.role === 'body' || block.role === 'item', column });
      });
    }
  }
  for (const r of scene.rules) if (!used.has(r) && height(r.box) > width(r.box)) fixed.push(r.box);
  const graphics = scene.graphics.map((g) => g.box);
  /** Yanındakilere uzaklığın üçte biri; basılı şekle yapışık yazı hiç kaymaz. */
  const roomFor = (box: Box, whole: Box, size: number): Room | null => {
    const away = { left: whole.x0 - 12, right: scene.width - 12 - whole.x1 };
    const beside = (other: Box) => {
      if (centerX(other) < centerX(whole)) away.left = Math.min(away.left, whole.x0 - other.x1);
      else away.right = Math.min(away.right, other.x0 - whole.x1);
    };
    for (const other of fixed) {
      if (overlapY(other, whole) < 0.25 * Math.min(height(other), height(whole)) || (other.x0 >= whole.x0 - 0.01 && other.x1 <= whole.x1 + 0.01)) continue;
      beside(other);
    }
    for (const other of graphics) {
      if (overlapY(other, box) <= 0) continue;
      if (overlapX(other, whole) <= 0) beside(other);
      else if (other.x0 < whole.x0 - 1 && other.x1 > whole.x1 + 1) {
        away.left = Math.min(away.left, whole.x0 - other.x0);
        away.right = Math.min(away.right, other.x1 - whole.x1);
      } else return null;
    }
    return { left: clamp(0.3 * away.left, 0, 0.8 * size), right: clamp(0.3 * away.right, 0, 0.8 * size) };
  };
  return {
    lines: lines.flatMap((line) => {
      const room = roomFor(line.box, boxOf([...line.marker, ...line.tokens]), line.size);
      return room ? [{ ...line, ...room }] : [];
    }),
    solids: solids.flatMap((solid) => {
      const { strips, size } = solid.block;
      const box = boxOf(strips);
      const room = strips.length > 0 ? roomFor(box, box, size) : null;
      return room ? [{ ...solid, ...room }] : [];
    }),
  };
}

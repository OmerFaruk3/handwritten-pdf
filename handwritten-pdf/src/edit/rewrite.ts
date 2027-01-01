import { separatorOf } from '../notebook/blocks.ts';
import { moved } from '../notebook/layout.ts';
import { regionsOf } from '../notebook/regions.ts';
import { boxOf, isFormula, rowsOf, text, tokensOf, type Row, type Token } from '../notebook/rows.ts';
import { bodySize } from '../notebook/story.ts';
import { centerX, centerY, height, overlapX, overlapY, width, type Box } from '../scene/geometry.ts';
import type { Glyph, Scene } from '../scene/merge.ts';
import type { Rule } from '../scene/read.ts';

/** Yeni yazılan kelime ya da formül. Başlangıcı taban çizgisinin soludur, birimi punto. */
export interface NewInk {
  glyphs: Glyph[];
  rules: Rule[];
  box: Box;
}

/** Kullanıcının sayfada değiştirdiği ya da sildiği yer. */
export interface Edit {
  /** PDF'te yerine geçtiği kelimelerin kutusu; kelimeler bununla bulunur. */
  box: Box;
  kind: 'word' | 'formula';
  value: string;
  /** Yerine yazılacak olan; silindiyse null. */
  ink: NewInk | null;
  /** Ne zaman yapıldığı; geri almanın sırası. */
  time: number;
}

/** Satırın, aralarında geniş boşluk olmayan kelimeleri: biri uzarsa yalnızca bunlar kayar. */
export interface Segment {
  tokens: Token[];
  /** Kelimeleri kayarken birlikte uzayıp kısalacak alt çizgiler. */
  underlines: Rule[];
  /** Yazının sağa doğru en çok varabileceği yer. */
  right: number;
}

/** Sayfada dokunulabilen yer: bir kelime, bir formül parçası ya da düzeltilmiş bir yer. */
export interface Word {
  segment: Segment;
  /** Kapladığı ilk ve son kelimenin sırası. */
  from: number;
  to: number;
  box: Box;
  text: string;
  /** Sayfada bu yeri yazan semboller; silinmiş yerde boş. */
  glyphs: Glyph[];
  edit: Edit | null;
}

/** Bundan geniş boşluk iki ayrı hücre, sütun ya da denklem numarasıdır; em. */
const APART = 0.95;
/** Satır bundan çok sıkışacaksa yazı da küçülür, yoksa harfler birbirine girer. */
const TIGHT = 0.75;

const found = new WeakMap<Scene, Segment[]>();

/** Sayfadaki satırlar. Yan yazılmış yazı düzeltilemez, listede yoktur. */
export function segmentsOf(scene: Scene): Segment[] {
  const known = found.get(scene);
  if (known) return known;
  const out: Segment[] = [];
  const level = (glyphs: Glyph[]) => glyphs.filter((g) => g.angle === 0);
  const add = (rows: Row[], right: number, walls: Box[]) => {
    for (const row of rows) {
      const tokens = tokensOf(row, 0);
      let from = 0;
      for (let i = 1; i <= tokens.length; i++) {
        if (i < tokens.length && tokens[i]!.gap <= APART * row.size) continue;
        const part = tokens.slice(from, i);
        from = i;
        if (!part.some((t) => t.glyphs.length > 0)) continue;
        const box = boxOf(part);
        const next = tokens[i] ? tokens[i]!.box.x0 - APART * row.size : Infinity;
        const wall = Math.min(...walls.filter((w) => overlapY(w, box) > 0 && w.x0 > box.x1).map((w) => w.x0 - 0.5 * row.size));
        const own = new Set(part.flatMap((t) => t.rules));
        const underlines = row.rules.filter((r) => !own.has(r) && r.box.y0 > row.base && overlapX(r.box, box) > 0.5 * width(r.box) && !tokens.some((t) => t.rules.includes(r)));
        out.push({ tokens: part, underlines, right: Math.max(box.x1, Math.min(right, next, wall)) });
      }
    }
  };
  const body = bodySize([scene]);
  for (const region of regionsOf(scene, scene.glyphs, scene.rules, body)) {
    const separator = separatorOf(region, body, 2.5 * body);
    add(rowsOf(level(region.glyphs), region.rules.filter((r) => r !== separator)), region.right, region.zones.map((z) => z.box));
    // Tablonun ve şeklin çizgileri yerinde kalır, yalnızca yazısı düzeltilir.
    for (const zone of region.zones) add(rowsOf(level(zone.glyphs), []), zone.box.x1, []);
  }
  found.set(scene, out);
  return out;
}

/** Satırın bir parçası: dokunulmamış tek kelime ya da düzeltilmiş bir aralık. */
interface Part {
  from: number;
  to: number;
  edit: Edit | null;
}

/** Düzeltmenin hangi satırın hangi kelimelerine ait olduğu. */
function locate(segments: Segment[], box: Box): { segment: Segment; from: number; to: number } | null {
  let best: { segment: Segment; from: number; to: number; count: number } | null = null;
  for (const segment of segments) {
    const inside = segment.tokens.flatMap((t, i) => (centerX(t.box) >= box.x0 && centerX(t.box) <= box.x1 && centerY(t.box) >= box.y0 && centerY(t.box) <= box.y1 ? [i] : []));
    if (inside.length > (best?.count ?? 0)) best = { segment, from: inside[0]!, to: inside.at(-1)!, count: inside.length };
  }
  return best;
}

const written = new WeakMap<Scene, Word[]>();

/** Sayfanın düzeltilmiş hâli. Değişen satırın kelimeleri yeni yerlerine kayar, öbür satırlara dokunulmaz. */
export function rewrite(scene: Scene, edits: readonly Edit[]): Scene {
  const segments = segmentsOf(scene);
  const plans = new Map<Segment, Part[]>();
  for (const edit of [...edits].sort((a, b) => a.time - b.time)) {
    const place = locate(segments, edit.box);
    if (!place) continue;
    const { segment, from, to } = place;
    // Aynı yere ikinci kez dokunulduysa sonuncusu geçerlidir.
    const others = (plans.get(segment) ?? []).filter((p) => p.to < from || p.from > to);
    plans.set(segment, [...others, { from, to, edit }]);
  }
  if (plans.size === 0) return scene;
  const glyphs = new Map<Glyph, Glyph[]>();
  const rules = new Map<Rule, Rule[]>();
  const more: Rule[] = [];
  const words: Word[] = [];
  let changed = 0;
  for (const segment of segments) {
    const plan = plans.get(segment);
    if (!plan) {
      words.push(...plainWords(segment));
      continue;
    }
    const line = arrange(segment, plan);
    words.push(...line.words);
    line.glyphs.forEach((list, old) => glyphs.set(old, list));
    line.rules.forEach((list, old) => rules.set(old, list));
    more.push(...line.more);
    changed += line.changed;
  }
  const swap = <T extends object>(items: T[], by: Map<T, T[]>) => items.flatMap((item) => by.get(item) ?? [item]);
  const out: Scene = { ...scene, glyphs: swap(scene.glyphs, glyphs), rules: [...swap(scene.rules, rules), ...more], total: scene.total + changed };
  written.set(out, words);
  return out;
}

/** Sayfada dokunulabilen yerler. */
export function wordsOf(scene: Scene): Word[] {
  let words = written.get(scene);
  if (!words) written.set(scene, (words = segmentsOf(scene).flatMap(plainWords)));
  return words;
}

const plainWords = (segment: Segment): Word[] =>
  segment.tokens.flatMap((t, i) => (t.glyphs.length > 0 ? [{ segment, from: i, to: i, box: t.box, text: text(t), glyphs: t.glyphs, edit: null }] : []));

/** Satırı baştan dizer: yeni yazı yerine girer, ardındakiler kayar, sığmıyorsa bütün satır biraz sıkışır. */
function arrange(segment: Segment, plan: Part[]) {
  const { tokens, underlines, right } = segment;
  const parts: Part[] = [];
  for (let i = 0; i < tokens.length; i = parts.at(-1)!.to + 1) parts.push(plan.find((p) => p.from === i) ?? { from: i, to: i, edit: null });
  const size = tokens[0]!.size;
  const start = tokens[0]!.box.x0;
  const boxes = parts.map((p) => boxOf(tokens.slice(p.from, p.to + 1)));
  // Önce sıkıştırmadan dizilir.
  let x = start;
  let hole = 0;
  let empty = true;
  const places = parts.map((p, i) => {
    const gap = i === 0 ? 0 : boxes[i]!.x0 - boxes[i - 1]!.x1;
    if (p.edit && !p.edit.ink) {
      // Silinen kelimenin iki yanındaki boşluktan biri kalır.
      hole = Math.max(hole, gap);
      return { x, width: 0 };
    }
    x += empty ? 0 : Math.max(gap, hole);
    [hole, empty] = [0, false];
    const place = { x, width: width(p.edit?.ink?.box ?? boxes[i]!) };
    x += place.width;
    return place;
  });
  const squeeze = Math.min(1, (right - start) / Math.max(x - start, 0.01));
  const small = Math.min(1, squeeze / TIGHT);

  const glyphs = new Map<Glyph, Glyph[]>();
  const rules = new Map<Rule, Rule[]>();
  const more: Rule[] = [];
  const words: Word[] = [];
  let changed = 0;
  /** Eski ve yeni yerler; alt çizgiler bunlara göre uzar. */
  const anchors: [number, number][] = [];
  parts.forEach((part, i) => {
    const { edit } = part;
    const old = tokens.slice(part.from, part.to + 1);
    const at = start + (places[i]!.x - start) * squeeze;
    anchors.push([boxes[i]!.x0, at], [boxes[i]!.x1, at + places[i]!.width * squeeze]);
    const before = old.flatMap((t) => t.glyphs);
    if (!edit) {
      const token = old[0]!;
      const still = Math.abs(at - token.box.x0) < 0.01 && squeeze === 1;
      if (still) {
        words.push(...plainWords({ ...segment, tokens: [token] }).map((w) => ({ ...w, segment, from: part.from, to: part.to })));
        return;
      }
      const m = [squeeze, 0, 0, small, at - token.box.x0 * squeeze, token.base * (1 - small)] as const;
      const now = before.map((g) => moved(g, m));
      before.forEach((g, k) => glyphs.set(g, [now[k]!]));
      for (const r of token.rules) rules.set(r, [movedRule(r, m)]);
      if (now.length > 0) words.push({ segment, from: part.from, to: part.to, box: boxOf(now), text: text(token), glyphs: now, edit: null });
      return;
    }
    for (const g of before) glyphs.set(g, []);
    for (const t of old) for (const r of t.rules) rules.set(r, []);
    changed -= before.length;
    const { base } = old[0]!;
    if (!edit.ink) {
      // Silinen yerin işareti: geri getirmek isteyen dokunabilsin.
      const middle = at + (i === 0 ? 0 : (boxes[i]!.x0 - boxes[i - 1]!.x1) / 2) * squeeze;
      words.push({ segment, from: part.from, to: part.to, box: { x0: middle - 0.12 * size, x1: middle + 0.12 * size, y0: base - 0.75 * size, y1: base + 0.2 * size }, text: '', glyphs: [], edit });
      return;
    }
    const first = before.reduce((a, b) => (b.raw[0]! < a.raw[0]! ? b : a)).raw[0]!;
    const m = [squeeze, 0, 0, small, at - edit.ink.box.x0 * squeeze, base] as const;
    const now = edit.ink.glyphs.map((g, k, all): Glyph => ({
      ...moved(g, m),
      // Yazılış sırasında eski kelimenin yerine girer.
      raw: [first + k / all.length],
      ...(edit.kind === 'formula' && { unit: 1e6 + first }),
    }));
    changed += now.length;
    glyphs.set(before.find((g) => g.raw[0] === first)!, now);
    const lines = edit.ink.rules.map((r) => movedRule(r, m));
    more.push(...lines);
    words.push({ segment, from: part.from, to: part.to, box: boxOf([...now, ...lines]), text: edit.value, glyphs: now, edit });
  });
  const shift = follow(anchors);
  for (const r of underlines) {
    const box = { ...r.box, x0: shift(r.box.x0), x1: shift(r.box.x1) };
    rules.set(r, width(box) > 1 ? [{ ...r, box }] : []);
  }
  return { glyphs, rules, more, words, changed };
}

const movedRule = (r: Rule, m: readonly [number, number, number, number, number, number]): Rule => ({
  ...r,
  box: { x0: m[0] * r.box.x0 + m[4], x1: m[0] * r.box.x1 + m[4], y0: m[3] * r.box.y0 + m[5], y1: m[3] * r.box.y1 + m[5] },
});

/** Eski konumu yenisine çevirir; iki nokta arasında orantılıdır, uçların dışında kayma aynı kalır. */
function follow(anchors: [number, number][]) {
  return (x: number): number => {
    const next = anchors.findIndex(([from]) => from >= x);
    if (next === 0) return x + anchors[0]![1] - anchors[0]![0];
    if (next < 0) return x + anchors.at(-1)![1] - anchors.at(-1)![0];
    const [[a, p], [b, q]] = [anchors[next - 1]!, anchors[next]!];
    return b - a < 0.01 ? q : p + ((x - a) / (b - a)) * (q - p);
  };
}

// ─── Düzeltme penceresi için ─────────────────────────────────────────────────

/** Seçilen kelimelerin PDF'teki kutusu, yazı boyu, rengi ve kalınlığı. */
export function printOf({ tokens }: Segment, from: number, to: number) {
  const chosen = tokens.slice(from, to + 1);
  const glyphs = chosen.flatMap((t) => t.glyphs);
  return {
    tokens: chosen,
    box: boxOf(chosen),
    size: chosen[0]!.size,
    color: glyphs[0]?.color ?? '#000000',
    bold: glyphs.filter((g) => g.bold).length > glyphs.length / 2,
    formula: chosen.some((t) => t.glyphs.length > 0 && isFormula(t)),
    /** Satırın yüksekliği, yazı boyuna göre: satır içine sıkıştırılmamış kesirleri ayırt eder. */
    tall: height(boxOf(chosen)) / chosen[0]!.size,
  };
}

/** Kelime bu düzeltmenin kapladığı yerde mi? */
export const covers = ({ box }: Edit, { box: b }: Token) => centerX(b) >= box.x0 && centerX(b) <= box.x1 && centerY(b) >= box.y0 && centerY(b) <= box.y1;

/** Satırdaki bir aralığa değen düzeltmeler ve onları da tümüyle içine alan aralık. */
export function editsIn({ tokens }: Segment, edits: readonly Edit[], from: number, to: number): { edits: Edit[]; from: number; to: number } {
  const own = edits.filter((e) => tokens.slice(from, to + 1).some((t) => covers(e, t)));
  const all = tokens.flatMap((t, i) => ((i >= from && i <= to) || own.some((e) => covers(e, t)) ? [i] : []));
  return { edits: own, from: all[0]!, to: all.at(-1)! };
}

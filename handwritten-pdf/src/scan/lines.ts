import { blobs, type Gray } from '../paper/image.ts';
import { centerY, height, overlapX, overlapY, union, width, type Box } from '../scene/geometry.ts';
import type { Clean } from './clean.ts';
import { common, within, type Region, type Spot } from './infer.ts';

/** Birbirine değen mürekkep noktaları; çoğunlukla bir harf. */
export interface Part extends Box {
  pixels: number[];
}

/** Tek satır yazı; içinde formüller olabilir. */
export interface Line {
  parts: Part[];
  /** Satırın içindeki formüller, soldan sağa. */
  formulas: Formula[];
  box: Box;
  /** Harflerin oturduğu çizgi. */
  baseline: number;
  /** `x` harfinin boyu. */
  xHeight: number;
  region: Region | null;
}

export interface Formula {
  parts: Part[];
  box: Box;
  display: boolean;
}

/** Sayfadaki uzun düz çizgi: tablo, dipnot ayracı. */
export interface Stroke {
  parts: Part[];
  box: Box;
}

export interface Parted {
  lines: Line[];
  /** Kendi satırında duran formüller. */
  formulas: Formula[];
  strokes: Stroke[];
  /** Olduğu gibi kalacak şekiller. */
  figures: Box[];
  /** Hiçbir satıra girmeyen mürekkep; resim olarak kalır. */
  rest: Part[];
}

/** Resim olarak kalan bölgeler. Yan yatmış yazı da okunmaz. */
const PICTURES = new Set(['chart', 'image', 'header_image', 'footer_image', 'seal', 'vertical_text']);
export const isPicture = ({ label, box }: Region) => PICTURES.has(label) || (label === 'aside_text' && height(box) > 2 * width(box));

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
const boxOf = (parts: Box[]): Box => {
  const { x0, y0, x1, y1 } = parts.reduce(union);
  return { x0, y0, x1, y1 };
};

/** Sayfadaki mürekkebi satırlara, formüllere, çizgilere ve şekillere paylaştırır. */
export function partPage(page: Clean, regions: Region[], spots: Spot[]): Parted {
  const figures = regions.filter(isPicture).map((r) => r.box);
  const all: Part[] = blobs(page.ink, page.width, page.height);
  const ink = all.filter((p) => !figures.some((f) => within(p, f) > 0.5));
  // Harf boyu: yazının çoğunu oluşturan parçaların yüksekliği.
  const letter = median(ink.filter((p) => height(p) > 6 && height(p) < page.height / 20 && p.pixels.length > 12).map(height)) || 12;
  const solid = ink.filter((p) => p.pixels.length > 3 || !lonely(p, ink, letter));

  const chosen = chooseFormulas(regions, spots, letter);
  const numbers = regions.filter((r) => r.label === 'formula_number' && r.score > 0.5).map((r) => r.box);
  const free = new Set(solid);
  const outside = solid.filter((p) => !chosen.some((s) => within(p, s.box) > 0.6));
  const grids = new Map(outside.map((p) => [p, gridLines(p, page.width, letter)] as const).filter(([, lines]) => lines.length > 0));
  for (const p of grids.keys()) free.delete(p);
  const strokes = [...findStrokes(outside.filter((p) => !grids.has(p)), letter), ...[...grids.values()].flat()];
  for (const stroke of strokes) for (const p of stroke.parts) free.delete(p);
  const formulas = chosen.flatMap((spot) => collect(spot, free, numbers, letter));
  // Her parça, içinde durduğu en küçük bölgenin.
  const places = regions.filter((r) => !isPicture(r) && !r.label.endsWith('_formula')).sort((a, b) => size(a.box) - size(b.box));
  const groups = new Map<Region | null, Part[]>();
  for (const p of free) {
    const place = places.find((r) => within(p, r.box) > 0.5) ?? places.find((r) => within(p, grow(r.box, letter)) > 0.5) ?? null;
    const group = groups.get(place);
    if (group) group.push(p);
    else groups.set(place, [p]);
  }
  const lines: Line[] = [];
  const rest: Part[] = [];
  for (const [region, parts] of groups) {
    const found = linesOf(parts, letter, region ? Infinity : 3 * letter);
    lines.push(...found.lines.map((l) => ({ ...l, region })));
    rest.push(...found.rest);
  }
  const alone: Formula[] = [];
  for (const formula of formulas) {
    const line = formula.display ? null : lineFor(formula, lines);
    if (line) line.formulas.push(formula);
    else alone.push(formula);
  }
  for (const line of lines) {
    line.formulas.sort((a, b) => a.box.x0 - b.box.x0);
    line.box = [...line.formulas.map((f) => f.box), line.box].reduce(union);
  }
  attachMarks(lines, rest);
  for (const formula of alone) closeUp(formula, lines, rest, letter);
  return { lines, formulas: alone, strokes, figures, rest };
}

const size = (b: Box) => width(b) * height(b);
const grow = (b: Box, by: number): Box => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by });

/** Çevresinde harf olmayan küçük nokta tozdur. */
const lonely = (p: Part, ink: Part[], letter: number) =>
  !ink.some((q) => q !== p && q.pixels.length > 12 && overlapX(p, q) > -0.5 * letter && overlapY(p, q) > -0.5 * letter);

// ─── Çizgiler ────────────────────────────────────────────────────────────────

/** Birbirine değen tablo ve çerçeve çizgileri tek parça görünür; düz çizgilerine ayrılır. Çizgiden ibaret değilse boş döner. */
function gridLines(part: Part, stride: number, letter: number): Stroke[] {
  const [w, h] = [width(part), height(part)];
  if (Math.max(w, h) < 5 * letter || Math.min(w, h) < letter || part.pixels.length > 0.3 * w * h) return [];
  const ink = new Uint8Array(w * h);
  for (const p of part.pixels) ink[(Math.floor(p / stride) - part.y0) * w + (p % stride) - part.x0] = 1;
  /** Verilen yönde en az bir harf boyu kesintisiz uzanan noktalar. */
  const long = (count: number, length: number, at: (i: number, j: number) => number) => {
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < count; i++) {
      for (let j = 0, from = 0; j <= length; j++) {
        if (j < length && ink[at(i, j)]) continue;
        if (j - from >= letter) for (let k = from; k < j; k++) mask[at(i, k)] = 1;
        from = j + 1;
      }
    }
    return mask;
  };
  const across = long(h, w, (y, x) => y * w + x);
  const down = long(w, h, (x, y) => y * w + x);
  let covered = 0;
  for (let i = 0; i < ink.length; i++) if (across[i] || down[i]) covered++;
  if (covered < 0.85 * part.pixels.length) return [];
  return [across, down].flatMap((mask) =>
    blobs(mask, w, h)
      .filter((b) => Math.max(width(b), height(b)) > letter && Math.min(width(b), height(b)) < 0.45 * letter)
      .map((b): Stroke => {
        const pixels = b.pixels.map((p) => (Math.floor(p / w) + part.y0) * stride + (p % w) + part.x0);
        const box = { x0: b.x0 + part.x0, y0: b.y0 + part.y0, x1: b.x1 + part.x0, y1: b.y1 + part.y0 };
        return { parts: [{ ...box, pixels }], box };
      }),
  );
}

/** Uzun düz çizgiler. Kötü fotokopide çizgi kısa parçalara bölünür; aynı hizadaki parçalar birleşir. */
function findStrokes(parts: Part[], letter: number): Stroke[] {
  const found: Stroke[] = [];
  const flat = parts.filter((p) => height(p) < 0.45 * letter).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const taken = new Set<Part>();
  for (const seed of flat) {
    if (taken.has(seed)) continue;
    const row = flat.filter((p) => !taken.has(p) && Math.abs(centerY(p) - centerY(seed)) < 0.2 * letter);
    for (const run of apart(row, 'x', letter)) {
      const box = boxOf(run);
      const covered = run.reduce((sum, p) => sum + width(p), 0);
      if (!run.includes(seed) || width(box) < (run.length > 1 ? 10 : 5) * letter || covered < 0.6 * width(box)) continue;
      found.push({ parts: run, box });
      for (const p of run) taken.add(p);
    }
  }
  for (const p of parts) if (height(p) > 5 * letter && width(p) < 0.45 * letter) found.push({ parts: [p], box: p });
  return found;
}

// ─── Formüller ───────────────────────────────────────────────────────────────

/**
 * İki modelin bulduğu formül yerlerini birleştirir. Kutular genellikle aynıdır; birinin kaçırdığını
 * öbürü tamamlar. Birkaç formülü aradaki kelimelerle birlikte içine alan kutu yerine parçaları alınır.
 */
function chooseFormulas(regions: Region[], spots: Spot[], letter: number): Spot[] {
  const others: Spot[] = regions.filter((r) => r.label.endsWith('_formula')).map((r) => ({ box: r.box, score: r.score, display: r.label === 'display_formula' }));
  const greedy = (spot: Spot) => {
    if (spot.display || !others.some((o) => within(o.box, spot.box) > 0.85)) return false;
    const inner = [...spots, ...others].filter((o) => o !== spot && !o.display && within(o.box, spot.box) > 0.85 && width(o.box) < 0.8 * width(spot.box));
    if (inner.length === 0) return false;
    let [edge, gap] = [spot.box.x0, 0];
    for (const o of inner.sort((a, b) => a.box.x0 - b.box.x0)) [edge, gap] = [Math.max(edge, o.box.x1), Math.max(gap, o.box.x0 - edge)];
    return Math.max(gap, spot.box.x1 - edge) > 3.5 * letter;
  };
  const numbers = regions.filter((r) => r.label === 'formula_number' && r.score > 0.5);
  // İçinde formüller olan tablo bütünüyle formül sanılabiliyor; matris ise `display_formula` bölgesidir.
  const tables = regions.filter((r) => r.label === 'table' && r.score > 0.5 && !others.some((o) => o.score > r.score && within(r.box, o.box) > 0.7));
  const chosen = spots.filter((s) => !greedy(s) && !numbers.some((n) => within(s.box, n.box) > 0.6) && !tables.some((t) => within(t.box, s.box) > 0.7));
  for (const o of others) {
    const taken = chosen.reduce((sum, c) => sum + common(c.box, o.box), 0) / size(o.box);
    if (o.score > (o.display ? 0.4 : 0.5) && taken < 0.25) chosen.push(o);
  }
  // İç içe kalanlardan büyüğü yeter.
  return chosen.filter((s) => !chosen.some((o) => o !== s && within(s.box, o.box) > 0.8 && size(o.box) > size(s.box)));
}

/** Kutunun içine düşen parçaları formüle verir; alt alta denklemler ayrılır, denklem numarası dışarıda kalır. */
function collect(spot: Spot, free: Set<Part>, numbers: Box[], letter: number): Formula[] {
  const parts: Part[] = [];
  for (const p of free) {
    const share = within(p, spot.box);
    // Kesir ve kök çizgisi kutudan biraz taşabilir.
    if (share <= 0.4 || (share <= 0.55 && (width(p) < 3 * letter || height(p) > 0.4 * letter))) continue;
    if (!spot.display || !numbers.some((n) => within(p, n) > 0.5)) parts.push(p);
  }
  const rows = spot.display ? apart(parts, 'y', 0.85 * letter).map((row) => withoutNumber(row, letter)) : [parts];
  const out = rows.filter((row) => row.length > 0).map((row) => ({ parts: row, box: boxOf(row), display: spot.display }));
  for (const { parts: used } of out) for (const p of used) free.delete(p);
  return out;
}

/** Parçaları, aralarında en az `gap` boşluk kalan yerlerden böler. */
function apart(parts: Part[], axis: 'x' | 'y', gap: number): Part[][] {
  const [from, to] = axis === 'x' ? (['x0', 'x1'] as const) : (['y0', 'y1'] as const);
  const groups: Part[][] = [];
  let end = -Infinity;
  for (const p of [...parts].sort((a, b) => a[from] - b[from])) {
    if (p[from] - end > gap) groups.push([]);
    groups.at(-1)!.push(p);
    end = Math.max(end, p[to]);
  }
  return groups;
}

/** Modelin formüle kattığı numara: sağda, geniş boşluktan sonra duran kısa parça. */
function withoutNumber(row: Part[], letter: number): Part[] {
  const groups = apart(row, 'x', 4 * letter);
  const last = groups.at(-1);
  if (groups.length < 2 || !last) return row;
  const box = boxOf(last);
  const isNumber = last.length >= 3 && last.length <= 7 && width(box) < 5 * letter && height(box) < 2.6 * letter && width(box) > 1.2 * letter;
  return isNumber ? groups.slice(0, -1).flat() : row;
}

/** Ayrı denklemin sonundaki nokta ve virgülü denkleme verir. */
function closeUp(formula: Formula, lines: Line[], rest: Part[], letter: number) {
  const near = (p: Box) => p.x0 > formula.box.x1 - letter && p.x0 < formula.box.x1 + 1.5 * letter && overlapY(p, formula.box) > 0 && height(p) < letter;
  const take = (parts: Part[]) => {
    formula.parts.push(...parts);
    formula.box = [formula.box, ...parts].reduce(union);
  };
  for (let i = rest.length - 1; i >= 0; i--) if (near(rest[i]!)) take(rest.splice(i, 1));
  for (let i = lines.length - 1; i >= 0; i--) {
    const { parts, box, formulas } = lines[i]!;
    if (parts.length <= 2 && formulas.length === 0 && near(box)) take(lines.splice(i, 1)[0]!.parts);
  }
}

/** Satır içi formülün satırı: yatayda satıra değen, dikeyde en yakın olan. */
function lineFor(formula: Formula, lines: Line[]): Line | null {
  let best: Line | null = null;
  let nearest = Infinity;
  for (const line of lines) {
    const gap = Math.max(0, -overlapX(line.box, formula.box));
    if (gap > 3 * line.xHeight) continue;
    // Kesir ve toplam işareti satırın ortasına göre hemen hemen simetriktir.
    const middle = line.baseline - line.xHeight / 2;
    const off = Math.abs(centerY(formula.box) - middle);
    const covers = formula.box.y0 < middle + 0.3 * line.xHeight && formula.box.y1 > middle - 0.3 * line.xHeight;
    if (!covers || off > Math.max(1.5 * line.xHeight, 0.4 * height(formula.box))) continue;
    if (off + gap * 0.5 < nearest) [nearest, best] = [off + gap * 0.5, line];
  }
  return best;
}

// ─── Satırlar ────────────────────────────────────────────────────────────────

/** Bir bölgedeki harfleri satırlara dizer. Küçük işaretler (nokta, virgül, şapka) sonra eklenir. `reach`: aynı satırın parçaları arasındaki en geniş boşluk. */
function linesOf(parts: Part[], letter: number, reach: number): { lines: Omit<Line, 'region'>[]; rest: Part[] } {
  const big = parts.filter((p) => height(p) >= 0.45 * letter && height(p) < 4 * letter && p.pixels.length > 8);
  const scale = Math.max(letter, median(big.map(height)));
  const letters = big.filter((p) => height(p) < 2.6 * scale).sort((a, b) => a.x0 - b.x0);
  const root = new Map<Part, Part>(letters.map((p) => [p, p]));
  const find = (p: Part): Part => {
    while (root.get(p) !== p) p = root.get(p)!;
    return p;
  };
  letters.forEach((p, i) => {
    // Sağdaki ilk birkaç komşudan, dikeyde yarıdan çok örtüşenle aynı satırdadır.
    let linked = 0;
    for (let j = i + 1; j < letters.length && linked < 2; j++) {
      const q = letters[j]!;
      if (q.x0 - p.x1 > 3 * scale) break;
      const shared = overlapY(p, q) / Math.min(height(p), height(q));
      if (shared < 0.55 || Math.abs(centerY(p) - centerY(q)) > 0.5 * scale) continue;
      root.set(find(q), find(p));
      linked++;
    }
  });
  const rows = new Map<Part, Part[]>();
  for (const p of letters) {
    const row = rows.get(find(p));
    if (row) row.push(p);
    else rows.set(find(p), [p]);
  }
  // Formülün ya da geniş boşluğun böldüğü satırın parçaları aynı çizgiye oturur.
  const lines: Omit<Line, 'region'>[] = [];
  for (const row of [...rows.values()].map(measure).sort((a, b) => a.box.x0 - b.box.x0)) {
    const mate = lines.find((m) => Math.abs(m.baseline - row.baseline) < 0.3 * Math.max(m.xHeight, row.xHeight) && overlapX(m.box, row.box) < 0.5 * scale && row.box.x0 - m.box.x1 < reach);
    if (mate) Object.assign(mate, measure([...mate.parts, ...row.parts]));
    else lines.push(row);
  }
  // Alt alta gelen şapkalar ve virgüller de satır gibi dizilir; asıl satırın içinde kaldıkları için geri alınırlar.
  const real = lines.filter((l) => !lines.some((m) => m !== l && insideLine(l, m)));
  const used = new Set(real.flatMap((l) => l.parts));
  return { lines: real, rest: parts.filter((p) => !used.has(p)) };
}

const insideLine = (small: Omit<Line, 'region'>, line: Omit<Line, 'region'>) =>
  median(small.parts.map(height)) < 0.85 * line.xHeight &&
  small.parts.length < line.parts.length &&
  centerY(small.box) > line.baseline - 2.1 * line.xHeight &&
  centerY(small.box) < line.baseline + 0.75 * line.xHeight &&
  overlapX(small.box, line.box) > -2.5 * line.xHeight;

/** Taban çizgisi ve `x` boyu: harf altlarının ve üstlerinin en çok toplandığı yükseklikler. */
function measure(parts: Part[]): Omit<Line, 'region'> {
  const reach = Math.max(1, 0.08 * median(parts.map(height)));
  const close = (values: number[], v: number) => values.filter((w) => Math.abs(w - v) <= reach);
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const bottoms = parts.map((p) => p.y1);
  const baseline = mean(bottoms.map((v) => close(bottoms, v)).reduce((a, b) => (b.length > a.length ? b : a)));
  const sitting = parts.filter((p) => Math.abs(p.y1 - baseline) <= 2 * reach);
  const tops = (sitting.length ? sitting : parts).map((p) => p.y0);
  // Uzun harfler (b, d, k) daha yukarıda ikinci bir küme yapar; yeterince kısa harf varsa onlar esas alınır.
  const low = tops.filter((t) => close(tops, t).length >= 0.2 * tops.length);
  const top = mean(close(tops, Math.max(...(low.length ? low : tops))));
  return { parts, formulas: [], box: boxOf(parts), baseline, xHeight: Math.max(3, baseline - top) };
}

/** Noktalama ve harf üstü işaretleri en yakın satıra verir; satırı olmayanlar `rest` içinde kalır. */
function attachMarks(lines: Line[], rest: Part[]) {
  for (let i = rest.length - 1; i >= 0; i--) {
    const p = rest[i]!;
    let best: Line | null = null;
    let nearest = Infinity;
    for (const line of lines) {
      const x = line.xHeight;
      if (p.x0 > line.box.x1 + 2.5 * x || p.x1 < line.box.x0 - 2.5 * x || height(p) > 3.2 * x) continue;
      const y = centerY(p);
      if (y < line.baseline - 2.1 * x || y > line.baseline + 0.75 * x) continue;
      const off = Math.abs(y - (line.baseline - 0.6 * x)) + 2 * Math.max(0, -overlapX(p, line.box));
      if (off < nearest) [nearest, best] = [off, line];
    }
    if (!best) continue;
    best.parts.push(p);
    best.box = union(best.box, p);
    rest.splice(i, 1);
  }
}

// ─── Parça resimleri ─────────────────────────────────────────────────────────

/** Yalnızca verilen parçaları içeren görüntü; komşu satırın sarkan harfleri görünmez. */
export function cutOut(page: Gray, parts: Part[], box: Box): Gray {
  const [x0, y0] = [Math.floor(box.x0), Math.floor(box.y0)];
  const [w, h] = [Math.ceil(box.x1) - x0, Math.ceil(box.y1) - y0];
  const data = new Uint8Array(w * h).fill(255);
  for (const { pixels } of parts) {
    for (const p of pixels) {
      const x = p % page.width;
      const y = (p - x) / page.width;
      // Harfin yumuşak kenarı da gelir.
      for (let j = Math.max(y - 1, y0, 0); j <= Math.min(y + 1, y0 + h - 1, page.height - 1); j++) {
        for (let i = Math.max(x - 1, x0, 0); i <= Math.min(x + 1, x0 + w - 1, page.width - 1); i++) data[(j - y0) * w + i - x0] = page.data[j * page.width + i]!;
      }
    }
  }
  return { width: w, height: h, data };
}

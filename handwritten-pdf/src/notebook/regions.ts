import { centerX, centerY, height, overlapX, overlapY, union, width, type Box } from '../scene/geometry.ts';
import type { Glyph, Scene } from '../scene/merge.ts';
import type { Rule } from '../scene/read.ts';
import { boxOf, flat, isLetter, text, type Ink } from './rows.ts';

/** Sayfada olduğu gibi duran alan: şekil ya da tablo. Yazısı elle yazılır, yerleşimi bozulmaz. */
export interface Zone extends Ink {
  kind: 'figure' | 'table';
  /** İçinde basılı kalan şekil var mı? */
  printed: boolean;
}

/** Tek sütunluk bölge. Bölgeler okuma sırasıyla gelir. */
export interface Region {
  glyphs: Glyph[];
  rules: Rule[];
  zones: Zone[];
  /** Yazının sol ve sağ sınırı. */
  left: number;
  right: number;
}

/** Aynı taban çizgisinde, aralarında geniş boşluk olmayan semboller. */
interface Run {
  glyphs: Glyph[];
  box: Box;
  size: number;
  letters: number;
  /** Birkaç kelimelik düz yazı. */
  prose: boolean;
}

/** `Figure 3:`, `Şekil 2.` gibi başlayan açıklama. Cümle başındaki `Table 3 shows` açıklama değildir. */
const CAPTION = /^(figure|fig\.?|table|algorithm|listing|scheme|şekil|tablo|çizelge|algoritma|grafik|resim)[A-Z]?(\d+|[IVX]+)([.\-–]\d+)*[a-z]?([:.|–—(]|\p{Lu}|$)/iu;
export const isCaption = (r: { glyphs: Glyph[] }) => {
  const found = CAPTION.exec(text(r));
  // Büyük-küçük harf ayrımı yapılmadığı için ek harf ayrıca denetlenir.
  return found !== null && !/^\p{Ll}$/u.test(found.at(-1)!);
};

const grown = (b: Box, by: number): Box => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by });
const meets = (a: Box, b: Box) => overlapX(a, b) > 0 && overlapY(a, b) > 0;
const holds = (a: Box, b: Box) => centerX(b) > a.x0 && centerX(b) < a.x1 && centerY(b) > a.y0 && centerY(b) < a.y1;
const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(q * values.length))]!;

/** Sayfayı şekil, tablo ve sütunlara ayırır. `body`: belgenin ana yazı boyu. */
export function regionsOf(scene: Scene, glyphs: Glyph[], rules: Rule[], body: number): Region[] {
  let runs = runsOf(glyphs);
  const zones: Zone[] = [];
  const free = new Set(rules);
  const take = (kind: Zone['kind'], area: Box, printed: boolean) => {
    // Yanındaki yazıya yapışık okunan satır, alanın kenarından ikiye ayrılır.
    runs = runs.flatMap((r) => {
      if (centerY(r.box) < area.y0 || centerY(r.box) > area.y1 || overlapX(r.box, area) <= 0 || (r.box.x0 > area.x0 - body && r.box.x1 < area.x1 + body)) return [r];
      const within = r.glyphs.filter((g) => centerX(g.box) > area.x0 && centerX(g.box) < area.x1);
      return [within, r.glyphs.filter((g) => !within.includes(g))].filter((part) => part.length > 0).map(runOf);
    });
    const inside = runs.filter((r) => holds(area, r.box));
    const lines = [...free].filter((r) => holds(grown(area, 1), r.box));
    for (const r of lines) free.delete(r);
    runs = runs.filter((r) => !inside.includes(r));
    const zone = { kind, printed, glyphs: inside.flatMap((r) => r.glyphs), rules: lines, box: [area, ...inside.map((r) => r.box), ...lines.map((r) => r.box)].reduce(union) };
    zones.push(zone);
  };

  const graphics = scene.graphics.filter(({ box }) => width(box) * height(box) < 0.85 * scene.width * scene.height).map((g) => g.box);
  const frames = graphics.filter((g) => isFrame(g, runs));
  // Başlığın altındaki kalın çizgi gibi süsler taşınmaz.
  const band = (g: Box) => height(g) < 0.8 * body && width(g) > 0.4 * scene.width;
  const shapes = graphics.filter((g) => !frames.includes(g) && !band(g));
  const pictures = shapes.filter((s) => !scene.graphics.some((g) => g.panel && g.box === s));
  // İçinde eğri veya resim olan ızgara tablo değil, grafiğin çerçevesidir.
  const grids = tableAreas(rules, runs, body);
  const tables = grids.filter((t) => !pictures.some((s) => holds(t, s)));
  const loose = [...shapes.filter((s) => !tables.some((t) => holds(t, s) && width(s) < 1.05 * width(t))), ...grids.filter((t) => !tables.includes(t))];
  for (const area of figureAreas(loose, runs, body)) take('figure', area, true);
  for (const area of tables) {
    if (zones.some((z) => holds(z.box, area))) continue;
    take('table', area, graphics.some((g) => meets(g, area)));
  }

  const lines = [...free];
  const items: Item[] = [...runs.map((run) => ({ box: run.box, run })), ...zones.map((zone) => ({ box: zone.box, zone })), ...lines.map((rule) => ({ box: rule.box, rule }))];
  return split(items, body, 0).filter((r) => r.glyphs.length + r.zones.length + r.rules.length > 0);
}

export function runsOf(glyphs: Glyph[]): Run[] {
  const sorted = glyphs.filter((g) => g.angle === 0).sort((a, b) => a.origin[1] - b.origin[1]);
  const runs: Run[] = turnedRuns(glyphs.filter((g) => g.angle !== 0));
  let group: Glyph[] = [];
  const close = () => {
    group.sort((a, b) => a.box.x0 - b.box.x0);
    let current: Glyph[] = [];
    let end = -Infinity;
    const cut = () => {
      if (current.length > 0) runs.push(runOf(current));
      current = [];
    };
    for (const g of group) {
      if (g.box.x0 - end > 0.9 * g.size) cut();
      if (current.length === 0) end = g.box.x1;
      current.push(g);
      end = Math.max(end, g.box.x1);
    }
    cut();
    group = [];
  };
  for (const g of sorted) {
    if (group.length > 0 && g.origin[1] - group.at(-1)!.origin[1] > 0.07 * g.size) close();
    group.push(g);
  }
  if (group.length > 0) close();
  return runs;
}

/** Yan yazılmış sözcükler (grafiğin dikey ekseni gibi) tek parça sayılır. */
function turnedRuns(glyphs: Glyph[]): Run[] {
  const areas = gather(glyphs.map((g) => g.box), 6);
  return areas.map((box) => {
    const inside = glyphs.filter((g) => holds(box, g.box));
    return { glyphs: inside, box, size: Math.max(...inside.map((g) => g.size)), letters: 0, prose: false };
  });
}

function runOf(glyphs: Glyph[]): Run {
  const box = boxOf(glyphs);
  const size = Math.max(...glyphs.map((g) => g.size));
  const letters = glyphs.filter(isLetter).length;
  return { glyphs, box, size, letters, prose: letters >= 10 && width(box) > 8 * size };
}

/** Yazının arkasındaki kutu: teorem çerçevesi, kod zemini. Yazı ondan bağımsız akar. */
function isFrame(area: Box, runs: Run[]): boolean {
  const inside = runs.filter((r) => holds(area, r.box));
  const prose = inside.filter((r) => r.prose && width(r.box) > 0.35 * width(area));
  const ink = inside.reduce((sum, r) => sum + width(r.box) * r.size, 0);
  return prose.length >= 2 && ink > 0.25 * width(area) * height(area);
}

/** Birbirine yakın şekilleri ve onların üstündeki, yanındaki yazıları tek alanda toplar. */
function figureAreas(shapes: Box[], runs: Run[], body: number): Box[] {
  let areas = gather(shapes, 0.8 * body);
  const labels = new Set(runs.filter((r) => !isCaption(r)));
  for (let changed = true; changed; ) {
    changed = false;
    for (const [i, area] of areas.entries()) {
      for (const run of labels) {
        const inside = holds(area, run.box);
        // Düz yazı satırı ancak bütünüyle içerideyse şeklindir; yanındaki paragraf değildir.
        const title = run.letters < 30 && centerX(run.box) > area.x0 && centerX(run.box) < area.x1;
        // `Scaled   Dot-Product` gibi açık yazılmış başlığın kopuk kelimesi de şekle aittir.
        const beside = run.letters < 12 && centerY(run.box) > area.y0 && centerY(run.box) < area.y1 ? 1.2 : 0.7;
        if (!inside && ((run.prose && !title) || !meets({ ...grown(area, 0.7 * body), x0: area.x0 - beside * body, x1: area.x1 + beside * body }, run.box))) continue;
        if (inside && run.prose && (run.box.x0 < area.x0 - body || run.box.x1 > area.x1 + body)) continue;
        labels.delete(run);
        areas[i] = union(areas[i]!, run.box);
        changed = true;
      }
    }
    const merged = gather(areas, 0.5 * body);
    if (merged.length < areas.length) changed = true;
    areas = merged;
  }
  // Yan yana alt şekiller birlikte taşınır.
  for (let i = 0; i < areas.length; i++) {
    for (let k = i + 1; k < areas.length; k++) {
      const [a, b] = [areas[i]!, areas[k]!];
      if (overlapY(a, b) < 0.6 * Math.min(height(a), height(b)) || Math.min(height(a), height(b)) < 3 * body || -overlapX(a, b) > 14 * body) continue;
      const both = union(a, b);
      if (runs.some((r) => r.prose && r.letters >= 30 && labels.has(r) && holds(both, r.box))) continue;
      // Her birinin kendi açıklaması varsa ayrı şekillerdir.
      const captions = runs.filter((r) => isCaption(r) && r.box.y0 > both.y0 - 3 * body && r.box.y1 < both.y1 + 4 * body);
      if ([a, b].every((one) => captions.some((r) => overlapX(r.box, one) > 0.5 * width(r.box)))) continue;
      areas[i] = both;
      areas.splice(k, 1);
      k = i;
    }
  }
  // Birleşen alan başka bir şeklin üstüne binmişse o da aynı şekildir; yoksa iki kez basılır.
  return gather(areas, 0);
}

/** Aralarındaki boşluk `reach` kadar olan kutuları birleştirir. */
function gather(boxes: Box[], reach: number): Box[] {
  const out: Box[] = [];
  for (let box of boxes) {
    for (let i = 0; i < out.length; ) {
      if (meets(grown(box, reach), out[i]!)) {
        box = union(box, out[i]!);
        out.splice(i, 1);
        i = 0;
      } else i++;
    }
    out.push(box);
  }
  return out;
}

/** Uçları aynı hizada duran yatay çizgiler ya da kesişen çizgilerden oluşan ızgara, tablodur. */
function tableAreas(rules: Rule[], runs: Run[], body: number): Box[] {
  const areas: Box[] = [];
  const wide = rules.filter((r) => flat(r) && width(r.box) > 6 * body).sort((a, b) => a.box.y0 - b.box.y0);
  const used = new Set<Rule>();
  for (const first of wide) {
    if (used.has(first)) continue;
    const same = wide.filter((r) => !used.has(r) && Math.abs(r.box.x0 - first.box.x0) < 2.5 && Math.abs(r.box.x1 - first.box.x1) < 2.5 && r.box.y0 >= first.box.y0);
    // Çizgiler arasında tablo olmayan bir bölüm varsa orada ayrılır.
    let from = 0;
    for (let i = 1; i <= same.length; i++) {
      const [a, b] = [same[i - 1]!, same[i]];
      if (b && isGrid(union(a.box, b.box), runs)) continue;
      if (i - from >= 2 && runs.some((r) => holds(union(same[from]!.box, a.box), r.box))) {
        areas.push(union(same[from]!.box, a.box));
        for (const r of same.slice(from, i)) used.add(r);
      }
      from = i;
    }
  }
  for (const cluster of clusters(rules)) {
    const box = boxOf(cluster);
    const down = cluster.filter((r) => !flat(r)).length;
    if (down < 1 || down === cluster.length || cluster.length < 3 || height(box) < 2.2 * body || width(box) < 4 * body) continue;
    const inside = runs.filter((r) => centerY(r.box) > box.y0 && centerY(r.box) < box.y1 && overlapX(r.box, box) > -1.2 * body);
    if (inside.filter((r) => r.prose && width(r.box) > 0.8 * width(box)).length > 1) continue; // Çerçeveli metin.
    areas.push([box, ...inside.map((r) => r.box)].reduce(union));
  }
  // Yan yana iki tablonun çizgileri birbirine değebilir; ancak gerçekten üst üste binenler tek tablodur.
  return gather(areas, -1);
}

/** İki çizgi arasındaki yazı tablo satırları mı, yoksa sıradan paragraf mı? */
function isGrid(area: Box, runs: Run[]): boolean {
  const inside = runs.filter((r) => overlapX(r.box, area) > 0.1 * width(r.box) && centerY(r.box) > area.y0 && centerY(r.box) < area.y1);
  if (inside.length === 0) return height(area) < 8;
  if (inside.filter((r) => r.box.x0 < area.x0 - 3 || r.box.x1 > area.x1 + 3).length > 0.25 * inside.length) return false;
  if (/^algorit/i.test(text(inside[0]!))) return true;
  const rows = new Map<number, Run[]>();
  const size = Math.max(...inside.map((r) => r.size));
  for (const r of inside) {
    if (r.size < 0.8 * size) continue; // Üs ve alt simge ayrı satır değildir.
    const key = Math.round(r.glyphs[0]!.origin[1] / 2);
    rows.set(key, [...(rows.get(key) ?? []), r]);
  }
  /** Aralarında geniş boşluk olan parçalar tablo hücresidir. */
  const cells = (row: Run[]) => row.sort((a, b) => a.box.x0 - b.box.x0).some((r, i) => i > 0 && r.box.x0 - row[i - 1]!.box.x1 > size);
  const full = [...rows.values()].filter((row) => !cells(row) && row.reduce((sum, r) => sum + r.letters, 0) > 25 && row.reduce((sum, r) => sum + width(r.box), 0) > 0.8 * width(area)).length;
  return full < 0.4 * rows.size;
}

/** Birbirine değen çizgiler. */
function clusters(rules: Rule[]): Rule[][] {
  const left = new Set(rules);
  const out: Rule[][] = [];
  for (const start of rules) {
    if (!left.delete(start)) continue;
    const cluster = [start];
    for (let i = 0; i < cluster.length; i++) {
      for (const other of left) {
        if (!meets(grown(cluster[i]!.box, 1), other.box)) continue;
        left.delete(other);
        cluster.push(other);
      }
    }
    out.push(cluster);
  }
  return out;
}

// ─── Sütunlar ────────────────────────────────────────────────────────────────

interface Item {
  box: Box;
  run?: Run;
  zone?: Zone;
  rule?: Rule;
}

const prose = (i: Item) => i.run?.prose === true;

function split(items: Item[], body: number, depth: number): Region[] {
  const x = depth < 3 ? gutter(items, body) : null;
  if (x === null) return abreast(items, body);
  const crosses = (i: Item) => i.box.x0 < x - 0.4 * body && i.box.x1 > x + 0.4 * body;
  // Sütun arasını aşan başlık, şekil ve tablolar sayfayı yatay şeritlere böler.
  const wide = items.filter(crosses);
  // Sayfa boyu açıklamanın kısa son satırı, boşluğu aşmasa da açıklamaya aittir.
  for (let i = 0; i < wide.length; i++) {
    const above = wide[i]!;
    if (!above.run) continue;
    const next = items.find((o) => o.run && !wide.includes(o) && Math.abs(o.run.size - above.run!.size) < 0.05 * o.run.size && o.box.x1 < x && Math.abs(o.box.x0 - above.box.x0) < 2 * body && o.box.y0 > centerY(above.box) && o.box.y0 - above.box.y1 < 0.5 * o.run.size);
    if (next && !items.some((o) => o.box.x0 > x && overlapY(o.box, next.box) > 0)) wide.push(next);
  }
  const bars = wide.map((i) => ({ y0: i.box.y0, y1: i.box.y1 })).sort((a, b) => a.y0 - b.y0);
  const walls: { y0: number; y1: number }[] = [];
  for (const bar of bars) {
    const last = walls.at(-1);
    if (last && bar.y0 < last.y1 + 0.1 * body) last.y1 = Math.max(last.y1, bar.y1);
    else walls.push({ ...bar });
  }
  const all = region(items);
  const strips: { wide: boolean; items: Item[] }[] = [];
  const add = (wide: boolean, more: Item[]) => {
    if (more.length === 0) return;
    const last = strips.at(-1);
    if (last?.wide && wide) last.items.push(...more);
    else strips.push({ wide, items: more });
  };
  const left = new Set(items);
  const pull = (test: (y: number) => boolean) => {
    const found = [...left].filter((i) => test(centerY(i.box)));
    for (const i of found) left.delete(i);
    return found;
  };
  for (const wall of [...walls, null]) {
    // Başlığın altında yan yana duran yazar adları sütunlara değil, sayfaya göre ortalıdır.
    if (depth === 0 && strips.every((s) => s.wide)) {
      for (let row = topRow(left); isMiddle(row, x, all, body); row = topRow(left)) {
        const foot = Math.max(...row.map((i) => i.box.y1));
        add(true, pull((y) => y < foot));
      }
    }
    const between = pull((y) => wall === null || y < wall.y0);
    add(between.filter(prose).length < 3, between);
    if (wall) add(true, pull((y) => y <= wall.y1));
  }
  return strips.flatMap((strip) =>
    strip.wide
      ? abreast(strip.items, body).map((r) => (r.zones.length > 0 && r.right < x + 2 * body ? r : { ...r, left: Math.min(all.left, r.left), right: Math.max(all.right, r.right) }))
      : [strip.items.filter((i) => centerX(i.box) < x), strip.items.filter((i) => centerX(i.box) >= x)].filter((side) => side.length > 0).flatMap((side) => split(side, body, depth + 1)),
  );
}

/** En üstteki satır. */
function topRow(items: Iterable<Item>): Item[] {
  const sorted = [...items].sort((a, b) => a.box.y0 - b.box.y0);
  return sorted.filter((i) => overlapY(i.box, sorted[0]!.box) > 0.5 * Math.min(height(i.box), height(sorted[0]!.box)));
}

/** Satır, sütun boşluğunun iki yanına dağılmış ama sayfanın ortasına göre mi dizilmiş? */
function isMiddle(row: Item[], x: number, { left, right }: Region, body: number): boolean {
  if (row.length === 0 || !row.every((i) => i.run) || !row.some((i) => i.box.x1 < x) || !row.some((i) => i.box.x0 > x)) return false;
  const box = boxOf(row);
  return box.x0 > left + 1.5 * body && box.x1 < right - 1.5 * body && Math.abs(box.x0 - left - (right - box.x1)) < 2 * body;
}

/**
 * Yan yana duran ve her birinin kendi açıklaması olan iki tablo ya da şekil: önce soldaki, sonra
 * sağdaki okunur. Açıklamalar satır satır birbirine karışmaz.
 */
function abreast(items: Item[], body: number): Region[] {
  const zones = items.filter((i) => i.zone).sort((a, b) => a.box.x0 - b.box.x0);
  for (const [k, a] of zones.entries()) {
    for (const b of zones.slice(k + 1)) {
      if (overlapX(a.box, b.box) > 2 || overlapY(a.box, b.box) < 0.5 * Math.min(height(a.box), height(b.box))) continue;
      const x = (a.box.x1 + b.box.x0) / 2;
      const crosses = (i: Item) => i.box.x0 < x - 0.5 * body && i.box.x1 > x + 0.5 * body;
      const band = union(a.box, b.box);
      const rest = items.filter((i) => i !== a && i !== b);
      for (let changed = true; changed; ) {
        changed = false;
        for (const i of rest) {
          if (crosses(i) || (i.box.y0 >= band.y0 && i.box.y1 <= band.y1) || i.box.y0 > band.y1 + 1.2 * body || i.box.y1 < band.y0 - 1.2 * body) continue;
          // Aynı hizada boşluğu aşan bir satır varsa bu, tablonun açıklaması değil sayfanın yazısıdır.
          if (rest.some((o) => crosses(o) && overlapY(o.box, i.box) > 0)) continue;
          [band.y0, band.y1] = [Math.min(band.y0, i.box.y0), Math.max(band.y1, i.box.y1)];
          changed = true;
        }
      }
      const within = items.filter((i) => centerY(i.box) >= band.y0 && centerY(i.box) <= band.y1);
      if (within.some(crosses) || within.filter((i) => i.run && isCaption(i.run)).length < 2) continue;
      const [above, below] = [items.filter((i) => centerY(i.box) < band.y0), items.filter((i) => centerY(i.box) > band.y1)];
      const { left, right } = region(items);
      return [
        ...(above.length > 0 ? abreast(above, body).map((r) => ({ ...r, left: Math.min(r.left, left), right: Math.max(r.right, right) })) : []),
        ...[within.filter((i) => centerX(i.box) < x), within.filter((i) => centerX(i.box) >= x)].flatMap((side) => abreast(side, body)),
        ...(below.length > 0 ? abreast(below, body).map((r) => ({ ...r, left: Math.min(r.left, left), right: Math.max(r.right, right) })) : []),
      ];
    }
  }
  return [region(items)];
}

/** İki sütunun arasındaki boşluğun yeri; sayfa tek sütunsa null. */
function gutter(items: Item[], body: number): number | null {
  const lines = items.filter(prose);
  if (lines.length < 8) return null;
  const all = boxOf(lines);
  let best: { x: number; score: number } | null = null;
  for (let x = all.x0 + 0.2 * width(all); x < all.x0 + 0.8 * width(all); x += 2) {
    const [left, right] = [lines.filter((i) => i.box.x1 < x), lines.filter((i) => i.box.x0 > x)];
    const few = Math.min(left.length, right.length);
    if (few < 4) continue;
    // Sütunun kenarları hizalıdır: soldakiler boşluğa kadar uzanır, sağdakiler oradan başlar.
    const start = quantile(right.map((i) => i.box.x0), 0.1);
    const end = quantile(left.map((i) => i.box.x1), 0.9);
    if (start - end > 6 * body || right.filter((i) => i.box.x0 < start + 2 * body).length < 0.6 * right.length) continue;
    const score = few - 0.5 * (lines.length - left.length - right.length);
    const middle = Math.abs(x - (start + end) / 2);
    if (!best || score - 0.001 * middle > best.score) best = { x, score: score - 0.001 * middle };
  }
  if (!best) return null;
  const { x } = best;
  const sides = lines.filter((i) => i.box.x1 < x || i.box.x0 > x);
  // Tabloda satırlar sağa sola gidip gelir, sütunlarda önce soldaki biter.
  const order = sides.map((i) => ({ at: i.run!.glyphs[0]!.raw[0]!, right: i.box.x0 > x })).sort((a, b) => a.at - b.at);
  const turns = order.filter((o, i) => i > 0 && o.right !== order[i - 1]!.right).length;
  const few = Math.min(order.filter((o) => o.right).length, order.filter((o) => !o.right).length);
  const broad = sides.filter((i) => width(i.box) > 0.33 * width(all)).length;
  return turns < 0.5 * few || (few >= 10 && broad > 0.6 * sides.length) ? x : null;
}

function region(items: Item[]): Region {
  const lines = items.filter(prose);
  const boxes = (lines.length > 0 ? lines : items.filter((i) => !i.rule)).map((i) => i.box);
  const [x0, x1] = boxes.length > 0 ? [boxes.map((b) => b.x0), boxes.map((b) => b.x1)] : [[0], [0]];
  return {
    glyphs: items.flatMap((i) => i.run?.glyphs ?? []),
    rules: items.flatMap((i) => i.rule ?? []),
    zones: items.flatMap((i) => i.zone ?? []),
    left: lines.length > 12 ? quantile(x0, 0.04) : Math.min(...x0),
    right: lines.length > 12 ? quantile(x1, 0.96) : Math.max(...x1),
  };
}

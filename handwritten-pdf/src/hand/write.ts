import { Draw, IDENTITY, apply, centerX, centerY, height, multiply, transformBox, width, type Box, type Matrix } from '../scene/geometry.ts';
import type { Glyph, Scene } from '../scene/merge.ts';
import type { Rule } from '../scene/read.ts';
import { fitInto, reader, type Alphabet } from './alphabet.ts';
import { densify, drawingBox, EVEN, inkPath, mapDrawing, vary, type Drawing, type Stroke } from './ink.ts';
import { hash, random, spread, type Random } from './random.ts';
import { tiredness, type Freedom } from './sway.ts';

export interface Style extends Freedom {
  /** 0: her harf aynı, 1: çok dağınık. */
  mess: number;
  /** 10 punto yazıda kalem kalınlığı, punto. */
  pen: number;
  /** Mürekkep rengi; null ise PDF'teki renkler. Renkli yazılar her durumda rengini korur. */
  ink: string | null;
  /** Kalem bazı yerlerde koyu, bazı yerlerde soluk yazar. */
  flow: boolean;
}

/** Mürekkebe çevrilmiş tek harf çeşidi, eğimiyle birlikte. Birim em; sayfada yalnızca taşınır ve daralır. */
export interface Stamp {
  sym: string;
  path: number[];
  /** Mürekkebin kutusu, kalem kalınlığı dahil. */
  box: Box;
}

export type Placed = { stamp: Stamp; matrix: Matrix; color: string } | { stamp: null; path: number[]; color: string };

type Kind = 'letter' | 'mark' | 'fit' | 'stretch' | 'root';

const MARKS = new Set('.,;:\'"’‘“”…‚„');
const STRETCH = new Set('()[]{}⟨⟩⌊⌋⌈⌉⟦⟧|∥⎰⎱/\\⏞⏟ˆ˜¯⃗−=–—→←↔⟶⟵⟷⇒⇐⇔⟹⟸⟺↑↓↕⇑⇓⇕↦⟼⌢⌣');

/** İki ucu alt alta duran ayraçlar. */
const PAIRED = new Set('()[]{}⟨⟩⟦⟧|∥');

function kindOf(sym: string): Kind {
  if (sym === '√') return 'root';
  if (MARKS.has(sym)) return 'mark';
  if (STRETCH.has(sym)) return 'stretch';
  return /^[\p{L}\p{N}&@#$%?!§£€]$/u.test(sym) ? 'letter' : 'fit';
}

/** Her harfin en çok bu kadar çeşidi üretilir; sayfada art arda aynı çeşit gelmez. */
const VARIANTS = 12;

interface Shelf {
  stamps: (Stamp | undefined)[];
  make: (variant: number) => Stamp;
}

/** Bir alfabe ve ayar için harf çeşitlerini üretip saklar. Alfabe veya ayar değişince yenisi kurulur. */
export interface Hand {
  style: Style;
  shelf(glyph: Glyph, target: Box, bar: number): Shelf | null;
}

export function createHand(alphabet: Alphabet, style: Style): Hand {
  const resolve = reader(alphabet);
  const shelves = new Map<string, Shelf>();
  return {
    style,
    shelf(glyph, target, bar) {
      const found = glyph.sym === null ? null : resolve(glyph.sym);
      if (!found) return null;
      const sym = glyph.sym!;
      // Kalem, yazı küçüldükçe incelir ama aynı oranda değil: alt simge de aynı kalemle yazılır.
      const step = Math.round(2 * Math.log2(glyph.size / 10));
      const pen = (style.pen * 2 ** (step / 4) * (glyph.bold ? 1.6 : 1)) / (10 * 2 ** (step / 2));
      const round = (v: number) => Math.round(v * 40) / 40;
      const goal: Box = { x0: round(target.x0), y0: round(target.y0), x1: round(target.x1), y1: round(target.y1) };
      const kind = kindOf(sym);
      const natural = kind === 'letter' || kind === 'mark';
      const key = [sym, step, glyph.bold, natural ? 0 : width(goal), natural ? `${goal.y0}/${goal.y1}` : height(goal), round(bar)].join('|');
      let shelf = shelves.get(key);
      if (!shelf) {
        const make = (variant: number): Stamp => {
          const r = random(hash(style.seed, key, variant));
          const sample = found.samples[variant % found.samples.length]!;
          const loose = kind === 'letter' || kind === 'fit' ? style.mess : style.mess * 0.6;
          const straight = shape(vary(PAIRED.has(sym) ? upright(sample, height(goal)) : sample, loose, r), kind, goal, pen, bar);
          // Eğim burada verilir. Sayfaya yerleştirirken verilseydi Firefox kopyalanan her harfi ayrı satır sanırdı.
          const drawing = tilt(straight, spread(r) * style.mess * (kind === 'stretch' || kind === 'root' ? 0.0125 : 0.036));
          const b = drawingBox(drawing);
          return {
            sym,
            path: inkPath(drawing, pen),
            box: { x0: b.x0 - pen / 2, y0: b.y0 - pen / 2, x1: b.x1 + pen / 2, y1: b.y1 + pen / 2 },
          };
        };
        // Bükme kapalıyken elde yalnızca kullanıcının kendi örnekleri vardır.
        const count = style.mess === 0 ? found.samples.length : Math.max(VARIANTS, found.samples.length);
        shelf = { stamps: Array.from({ length: count }), make };
        shelves.set(key, shelf);
      }
      return shelf;
    },
  };
}

/**
 * Çizimi basılı sembolün yerine hazırlar. `target`, basılı mürekkebin kutusudur (birim em, taban çizgisi 0).
 * Harfler çizildikleri boyda kalır, yalnızca aşırı sapma düzeltilir. İşaretler kutuya oturtulur.
 */
function shape(d: Drawing, kind: Kind, target: Box, pen: number, bar: number): Drawing {
  const b = drawingBox(d);
  if (kind === 'letter' || kind === 'mark') {
    const drawn = height(b) + pen;
    const [low, high, slack] = kind === 'letter' ? [0.82, 1.22, 0.14] : [0.6, 1.8, 0.06];
    const ratio = drawn / Math.max(height(target), 0.02);
    const k = ratio < low ? low / ratio : ratio > high ? high / ratio : 1;
    const off = centerY(target) - centerY(b) * k;
    const dy = Math.abs(off) > slack ? off - Math.sign(off) * slack : 0;
    return mapDrawing(d, (x, y) => [(x - b.x0) * k, y * k + dy]);
  }
  // Kalemin yarısı çizginin dışına taşar, kutuyu o kadar içeriden dolduruyoruz.
  const shrink = (a: number, z: number): [number, number] => (z - a > 2 * pen ? [a + pen / 2, z - pen / 2] : z - a > pen ? [(a + z) / 2 - (z - a - pen) / 2, (a + z) / 2 + (z - a - pen) / 2] : [(a + z) / 2, (a + z) / 2]);
  let [x0, x1] = shrink(target.x0, target.x1);
  let [y0, y1] = shrink(target.y0, target.y1);
  if (kind === 'root') return root(d, { x0, y0, x1, y1 }, bar);
  const [w, h] = [width(b), height(b)];
  if (w < 0.05 && h < 0.05) return mapDrawing(d, (x, y) => [x - centerX(b) + centerX(target), y - centerY(b) + centerY(target)]);
  if (kind === 'fit' && w > 0.05 && h > 0.05) {
    // En-boy oranı en çok bu kadar değişir; `∞` sıkışıp `8` olmaz.
    const limit = 1.35;
    const [sx, sy] = [(x1 - x0) / w, (y1 - y0) / h];
    if (sx > sy * limit) [x0, x1] = around(x0, x1, w * sy * limit);
    else if (sy > sx * limit) [y0, y1] = around(y0, y1, h * sx * limit);
  }
  // Yana yatık çizilen parantez basılı dar kutuya sıkışırsa düz çizgiye döner; iki yanındaki boşluktan biraz alır.
  if (kind === 'stretch' && h > 1.5 * w && y1 - y0 > 1.5 * (x1 - x0)) {
    const wanted = Math.min(w * Math.min(1, (y1 - y0) / h), x1 - x0 + 0.12);
    if (wanted > x1 - x0) [x0, x1] = around(x0, x1, wanted);
    // `fitInto` ince uzun çizimi düz çizgi sayıp genişletmez; kıvrımı olan parantez ise basılı ene açılır.
    const [sx, sy] = [(x1 - x0) / w, (y1 - y0) / h];
    if (w > 0.06 * h && sy <= 1.5 * sx) return mapDrawing(d, (x, y) => [(x0 + x1) / 2 + (x - centerX(b)) * Math.min(sx, 2.5 * sy), (y0 + y1) / 2 + (y - centerY(b)) * sy]);
  }
  return ends(d, b, { x0, y0, x1, y1 }) ?? fitInto(d, x0, y0, x1, y1);
}

/** Büyük parantez elde de dik çizilir. Uzadıkça çizimin eğimi azalır, yoksa kıvrımı kaybolup düz çizgiye döner. */
function upright(d: Drawing, tall: number): Drawing {
  const b = drawingBox(d);
  const extra = Math.min(1, tall / height(b) - 1);
  if (!(extra > 0) || height(b) < 0.2) return d;
  const points = d.flatMap((stroke) => densify(stroke, 0.04).flatMap((x, i, all) => (i % 3 === 0 ? [[x, all[i + 1]!] as const] : [])));
  const middle = (from: number, to: number) => {
    const xs = points.filter(([, y]) => y >= b.y0 + from * height(b) && y <= b.y0 + to * height(b)).map(([x]) => x);
    return xs.reduce((sum, x) => sum + x, 0) / xs.length;
  };
  const lean = (middle(0, 0.2) - middle(0.8, 1)) / (0.8 * height(b));
  return mapDrawing(d, (x, y) => [x + lean * extra * (y - centerY(b)), y]);
}

/** Çizimi kendi ortası etrafında döndürür. */
function tilt(d: Drawing, angle: number): Drawing {
  const b = drawingBox(d);
  const [x0, y0, cos, sin] = [centerX(b), centerY(b), Math.cos(angle), Math.sin(angle)];
  return mapDrawing(d, (x, y) => [x0 + cos * (x - x0) - sin * (y - y0), y0 + sin * (x - x0) + cos * (y - y0)]);
}

const around = (a: number, z: number, size: number): [number, number] => [(a + z - size) / 2, (a + z + size) / 2];

/**
 * Bir yönde çok uzayan sembolde (büyük parantez, uzun ok) uçları bozmadan ortayı uzatır.
 * Ok ucu ve parantezin kıvrımı böylece doğal boyda kalır.
 */
function ends(d: Drawing, b: Box, t: Box): Drawing | null {
  const [w, h, tw, th] = [width(b), height(b), width(t), height(t)];
  if (Math.min(w, h, tw, th) < 0.03) return null;
  const [sx, sy] = [tw / w, th / h];
  const long = sx > sy * 1.5 ? 'x' : sy > sx * 1.5 ? 'y' : null;
  if (!long) return null;
  const [length, goal, cross] = long === 'x' ? [w, tw, sy] : [h, th, sx];
  const tip = Math.min(0.3, 0.5 * (goal / (length * cross)));
  const middle = (goal - 2 * tip * length * cross) / ((1 - 2 * tip) * length);
  const map = (v: number) => {
    const u = v / length;
    if (u < tip) return v * cross;
    if (u > 1 - tip) return goal - (length - v) * cross;
    return tip * length * cross + (v - tip * length) * middle;
  };
  const dense = d.map((s) => densify(s, 0.04));
  return mapDrawing(dense, (x, y) =>
    long === 'x' ? [t.x0 + map(x - b.x0), t.y0 + (y - b.y0) * sy] : [t.x0 + (x - b.x0) * sx, t.y0 + map(y - b.y0)],
  );
}

/** Kök: işaret kendi yerine oturur, üst çizgi aynı kalem hareketiyle içeriğin sonuna kadar uzar. */
function root(d: Drawing, t: Box, bar: number): Drawing {
  // Çizimde üst çizgi varsa atılır: işaret, dipten sonra tepeye ilk varılan noktada biter.
  const all = d.reduce<Stroke>((sum, s) => sum.concat(s), []);
  const b = drawingBox([all]);
  let bottom = 0;
  for (let i = 0; i < all.length; i += 3) if (all[i + 1]! > all[bottom + 1]!) bottom = i;
  let end = bottom;
  while (end + 3 < all.length && all[end + 1]! > b.y0 + 0.08 * height(b)) end += 3;
  const tick = fitInto([all.slice(0, end + 3)], t.x0, t.y0, bar > 0 ? bar : t.x1, t.y1)[0]!;
  if (bar > 0 && t.x1 > bar) {
    const from = tick.slice(-3);
    tick.push(...densify([...from, t.x1, t.y0, EVEN], 0.25).slice(3));
  }
  return [tick];
}

// ─── Sayfaya yazma ───────────────────────────────────────────────────────────

/** Taşınmış sembolün asıl yeri: satırlar oynasa da harfler aynı biçimde kalır. */
export const home = (g: Glyph): Box => (g.from ?? g).box;

/**
 * Sahnedeki her sembol ve çizgi için tam olarak bir çizim döner. `seat`: sembolün rastgeleliğini belirleyen yer.
 */
export function writeScene(scene: Scene, hand: Hand, page: number, seat = (g: Glyph): Box => g.box): Placed[] {
  const { style } = hand;
  // Her kelimenin rastgeleliği kendi yerinden gelir: bir kelime düzeltilince sayfanın kalanı yerinden oynamaz.
  let r = random(0);
  /** Yorulan elin dağınıklığı; dinlenmiş elde 1. */
  let tired = 1;
  /** Kalemin o anda ne kadar soluk yazdığı. */
  let pale = 0;
  const flow = flowOf(style, page);
  /** `from`: rastgeleliğin geldiği yer, `at`: yazının sayfadaki yeri. `word`: kelimenin kendi koyuluğu da olur. */
  const reseed = (from: Box, at: Box, word: boolean, name = 'sayfa') => {
    const seed = hash(style.seed, name, page, Math.round(from.x0 * 4), Math.round(from.y1 * 4));
    r = random(seed);
    tired = style.tired ? 1 + tiredness(at.y1, scene.height) : 1;
    pale = flow(at.x0, at.y1, word ? ((seed >>> 9) & 255) / 255 : 0.5);
  };
  const drift = drifter(style, page);
  const tint = (color: string) => faded(style.ink && isDark(color) ? style.ink : color, pale);
  const lastUsed = new Map<Shelf, number>();
  const out: Placed[] = [];

  /** Aynı harfin bir önceki kullanımından farklı bir çeşidini seçer. */
  function pick(shelf: Shelf): Stamp {
    const n = shelf.stamps.length;
    let i = Math.floor(r() * n);
    if (i === lastUsed.get(shelf)) i = (i + 1) % n;
    lastUsed.set(shelf, i);
    return (shelf.stamps[i] ??= shelf.make(i));
  }

  function put(l: Local, stamp: Stamp, x: number, y: number, stretchX: number, freedom: number) {
    const size = l.glyph.size;
    const m = style.mess * freedom * tired;
    const [dx, dy] = [spread(r) * m * 0.03 * size, spread(r) * m * 0.035 * size];
    const matrix = multiply(l.toPage, [stretchX * size, 0, 0, size, x + dx, y + dy]);
    const [px, py] = drift(...apply(matrix, centerX(stamp.box), centerY(stamp.box)));
    const place: Matrix = [matrix[0], matrix[1], matrix[2], matrix[3], matrix[4] + px, matrix[5] + py];
    const color = tint(l.glyph.color);
    // Karalanan harf yazı değil şekildir: kopyalanan metne karışmaz.
    out.push(l.glyph.struck ? { stamp: null, path: transformPath(stamp.path, place), color } : { stamp, matrix: place, color });
  }

  function asPrinted(glyph: Glyph) {
    const [px, py] = drift(centerX(glyph.box), centerY(glyph.box));
    const path = glyph.outline.flatMap((o) => transformPath(o.path, multiply([1, 0, 0, 1, px, py], o.matrix)));
    out.push({ stamp: null, path, color: tint(glyph.color) });
  }

  function alone(l: Local) {
    const { glyph, box } = l;
    const target = emBox(l);
    const shelf = hand.shelf(glyph, target, glyph.barFrom === undefined ? 0 : (glyph.barFrom - box.x0) / glyph.size);
    if (!shelf) return asPrinted(glyph);
    const stamp = pick(shelf);
    const kind = kindOf(glyph.sym!);
    if (kind === 'letter' || kind === 'mark') {
      const w = width(stamp.box) * glyph.size;
      const room = width(box) + (glyph.math ? 0.1 : 0.02) * glyph.size;
      const squeeze = Math.min(1, Math.max(0.7, room / w));
      put(l, stamp, centerX(box) - centerX(stamp.box) * squeeze * glyph.size, l.y, squeeze, 0.6);
    } else {
      put(l, stamp, l.x, l.y, 1, kind === 'fit' ? 0.6 : 0.25);
    }
  }

  /** Kelime: basılı kelimenin başladığı yerde başlar, bittiği yerde biter; harf aralıkları elin kendisinindir. */
  function word(run: Local[]) {
    const items = run.map((l) => {
      const shelf = hand.shelf(l.glyph, emBox(l), 0);
      return shelf && { l, stamp: pick(shelf) };
    });
    if (items.some((item) => !item)) return run.forEach(alone);
    const size = run[0]!.glyph.size;
    const gaps = items.map((_, i) => (i === 0 ? 0 : size * (0.06 + spread(r) * style.mess * 0.03)));
    const natural = items.reduce((sum, item, i) => sum + width(item!.stamp.box) * item!.l.glyph.size + gaps[i]!, 0);
    // Elde kelime boşluğu basılıdakinden geniş görünmeli, yoksa kelimeler birbirine yapışır.
    const start = run[0]!.box.x0 + 0.05 * size;
    const span = run.at(-1)!.box.x1 - 0.05 * size - start;
    const k = Math.min(1.15, Math.max(0.62, span / natural));
    const lift = spread(r) * style.mess * tired * 0.05 * size;
    let x = start + (span - natural * k) / 2;
    items.forEach((item, i) => {
      const { l, stamp } = item!;
      x += gaps[i]! * k;
      const own = l.glyph.size;
      put(l, stamp, x - stamp.box.x0 * k * own, l.y + lift, k, 0.8);
      x += width(stamp.box) * own * k;
    });
  }

  const locals = scene.glyphs.map(localize);
  for (let i = 0; i < locals.length; ) {
    let end = i + 1;
    while (end < locals.length && sameWord(locals[end - 1]!, locals[end]!)) end++;
    const { glyph } = locals[i]!;
    reseed(seat(glyph), glyph.box, end - i > 1, glyph.struck ? 'karalanan' : 'sayfa');
    if (end - i > 1) word(locals.slice(i, end));
    else alone(locals[i]!);
    i = end;
  }
  for (const rule of scene.rules) {
    reseed(rule.box, rule.box, false);
    out.push({ stamp: null, path: rule.scribble ? scribble(rule, style, drift, r) : handLine(rule, style, drift, r), color: tint(rule.color) });
  }
  return out;
}

/** Sembol, yazı yönü yatay olacak biçimde döndürülmüş koordinatlarda. */
interface Local {
  glyph: Glyph;
  box: Box;
  x: number;
  y: number;
  toPage: Matrix;
}

function localize(glyph: Glyph): Local {
  if (glyph.angle === 0) return { glyph, box: glyph.box, x: glyph.origin[0], y: glyph.origin[1], toPage: IDENTITY };
  const [c, s] = [Math.cos(glyph.angle), Math.sin(glyph.angle)];
  const [x, y] = apply([c, -s, s, c, 0, 0], ...glyph.origin);
  return { glyph, box: transformBox([c, -s, s, c, 0, 0], glyph.box), x, y, toPage: [c, s, -s, c, 0, 0] };
}

const emBox = ({ glyph, box, x, y }: Local): Box => ({
  x0: (box.x0 - x) / glyph.size,
  y0: (box.y0 - y) / glyph.size,
  x1: (box.x1 - x) / glyph.size,
  y1: (box.y1 - y) / glyph.size,
});

/** Harfler arasında bundan geniş boşluk kelime boşluğudur, em. LaTeX'te en dar kelime boşluğu 0,19 em. */
export const WORD_GAP = 0.14;
const IN_WORD = /^[\p{L}\p{N}.,;:!?'"’‘“”()\-–&%/]$/u;

const UPPER = /^\p{Lu}$/u;

/** Aynı satırda, aynı boyda, aralarında kelime boşluğu olmayan iki harf. Formül değişkenleri tek tek yazılır. */
function sameWord(a: Local, b: Local): boolean {
  const [g, h] = [a.glyph, b.glyph];
  if (g.math || h.math || g.struck !== h.struck || g.sym === null || h.sym === null || !IN_WORD.test(g.sym) || !IN_WORD.test(h.sym)) return false;
  const size = g.size;
  // Başlıklardaki küçük büyük harfler (`Tʀᴀɴꜱꜰᴏʀᴍᴇʀ`) iki ayrı boyla basılır ama tek kelimedir.
  const caps = UPPER.test(g.sym) && UPPER.test(h.sym) && Math.abs(size - h.size) < 0.3 * size;
  if ((Math.abs(size - h.size) > 0.02 * size && !caps) || g.angle !== h.angle || Math.abs(a.y - b.y) > 0.05 * size) return false;
  // Formüldeki büyük parantez kelimenin parçası değildir.
  if (height(a.box) > 1.15 * size || height(b.box) > 1.15 * size) return false;
  const gap = b.x - (a.x + g.advance);
  return gap > -0.35 * size && gap < WORD_GAP * size;
}

/**
 * Elin kelimeleri basılıdan ne kadar geniş yazdığı. Defterde kelimeye bu kadar yer ayrılır,
 * yoksa geniş yazan elin harfleri sıkışır.
 */
export function paceOf(hand: Hand, words: Glyph[][]): number {
  let [natural, printed] = [0, 0];
  for (const word of words) {
    const stamps = word.map((g) => {
      const shelf = hand.shelf(g, emBox(localize(g)), 0);
      return shelf && (shelf.stamps[0] ??= shelf.make(0));
    });
    if (stamps.some((s) => !s)) continue;
    natural += stamps.reduce((sum, s) => sum + width(s!.box) + 0.06, 0.04);
    printed += (word.at(-1)!.box.x1 - word[0]!.box.x0) / word[0]!.size;
  }
  // Kaba yuvarlama: dağınıklık ayarı oynadıkça sayfalar yeniden dizilmesin.
  return printed > 0 ? Math.min(1.35, Math.max(0.85, Math.round((natural / printed) * 20) / 20)) : 1;
}

const isDark = (color: string) => {
  const n = parseInt(color.slice(1), 16);
  return Math.max(n >> 16, (n >> 8) & 255, n & 255) < 90;
};

/** Mürekkebin koyuluğu yazı boyunca yavaşça değişir. Sonuç 0 (koyu) ile 1 (soluk) arasında, birkaç basamaklıdır. */
function flowOf(style: Style, page: number) {
  if (!style.flow) return () => 0;
  const r = random(hash(style.seed, 'mürekkep', page));
  const [a, b] = [r() * 6.283, r() * 6.283];
  return (x: number, y: number, word: number) => {
    const wave = 0.5 + 0.3 * Math.sin(x / 71 + y / 9.1 + a) + 0.2 * Math.sin(x / 33 - y / 37 + b) + 0.24 * (word - 0.5);
    return Math.round(7 * Math.min(1, Math.max(0, wave))) / 7;
  };
}

/** Soluk yazan kalemin rengi. */
function faded(color: string, pale: number): string {
  if (pale === 0) return color;
  return `#${[1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)).map((v) => Math.round(v + (255 - v) * 0.34 * pale).toString(16).padStart(2, '0')).join('')}`;
}

/** Sayfa boyunca yavaşça değişen kayma: satırlar hafifçe dalgalanır, bir denklemin parçaları birlikte kayar. */
function drifter(style: Style, page: number) {
  const r = random(hash(style.seed, 'dalga', page));
  const [a, b, c, d] = [r() * 6.283, r() * 6.283, r() * 6.283, r() * 6.283];
  const size = style.mess * 1.5;
  return (x: number, y: number): [number, number] => [
    size * 0.5 * Math.sin(y / 23 + c) * Math.cos(x / 190 + d),
    size * (0.65 * Math.sin(x / 31 + y / 70 + a) * 0.6 + 0.65 * Math.sin(x / 88 - y / 55 + b)),
  ];
}

/** Kesir ve tablo çizgisi: cetvelle değil, elle çekilmiş. */
function handLine(rule: Rule, style: Style, drift: (x: number, y: number) => [number, number], r: Random): number[] {
  const { box } = rule;
  const flat = width(box) >= height(box);
  const thick = Math.min(width(box), height(box));
  const pen = thick > 1.3 * style.pen ? thick : style.pen * 0.95;
  const length = Math.max(width(box), height(box));
  const over = Math.min(0.8, length * 0.02) * style.mess;
  const [from, to] = [-over * r(), length + over * r()];
  const wobble = Math.min(0.55, length * 0.012) * style.mess;
  const [f, g, tilt] = [r() * 6.283, r() * 6.283, spread(r) * Math.min(0.6, length * 0.012) * style.mess];
  const line = densify([from, 0, EVEN, to, 0, EVEN], Math.min(7, Math.max(1, length / 6)));
  const drawing = mapDrawing([line], (u) => {
    const t = u / length;
    const v = wobble * (0.6 * Math.sin(3.1 * t + f) + 0.4 * Math.sin(7.3 * t + g)) + tilt * (t - 0.5);
    const [x, y] = flat ? [box.x0 + u, centerY(box) + v] : [centerX(box) + v, box.y0 + u];
    const [dx, dy] = drift(x, y);
    return [x + dx, y + dy];
  });
  return inkPath(drawing, pen);
}

/** Yanlış kelimenin üstündeki karalama: bir iki düz çizgi ya da sıkışık bir kıvrım. */
function scribble({ box }: Rule, style: Style, drift: (x: number, y: number) => [number, number], r: Random): number[] {
  const [w, h] = [width(box), height(box)];
  const pen = style.pen * Math.sqrt(h / 5.2);
  const strokes: Stroke[] = [];
  if (r() < 0.6) {
    for (let k = r() < 0.55 ? 1 : 2; k > 0; k--) {
      const y = box.y0 + h * (0.38 + 0.3 * r());
      const lean = spread(r) * 0.22 * h;
      strokes.push(densify([box.x0 - 0.1 * h * r(), y + lean, EVEN, box.x0 + w * (0.3 + 0.4 * r()), y + spread(r) * 0.12 * h, EVEN, box.x1 + 0.15 * h * r(), y - lean, EVEN], h / 4));
    }
  } else {
    const turns = Math.max(3, Math.round(w / (0.42 * h)));
    const stroke: Stroke = [];
    for (let t = 0; t <= turns; t += 1 / 14) {
      const angle = 6.283 * t;
      stroke.push(box.x0 + (w * t) / turns + 0.3 * h * Math.cos(angle), centerY(box) + h * (0.42 + 0.06 * Math.sin(2.3 * t)) * Math.sin(angle) * (t < 0.3 ? 0.7 : 1), EVEN);
    }
    strokes.push(stroke);
  }
  const drawing = mapDrawing(strokes, (x, y) => {
    const [dx, dy] = drift(x, y);
    return [x + dx, y + dy];
  });
  return inkPath(drawing, pen);
}

/** Yolu başka koordinatlara taşır. */
export function transformPath(path: ArrayLike<number>, m: Matrix): number[] {
  const out: number[] = [];
  for (let i = 0; i < path.length; ) {
    const op = path[i++]!;
    out.push(op);
    const points = op === Draw.Close ? 0 : op === Draw.Curve ? 3 : op === Draw.Quadratic ? 2 : 1;
    for (let k = 0; k < points; k++, i += 2) out.push(...apply(m, path[i]!, path[i + 1]!));
  }
  return out;
}

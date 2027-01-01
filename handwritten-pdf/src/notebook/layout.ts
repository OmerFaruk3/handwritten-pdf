import { height, multiply, width, type Box, type Matrix } from '../scene/geometry.ts';
import type { Glyph, Scene } from '../scene/merge.ts';
import type { Rule } from '../scene/read.ts';
import type { SolidBlock, TextBlock } from './blocks.ts';
import { PAPER, type Paper } from './paper.ts';
import { isFormula, isLetter, type Ink, type Token } from './rows.ts';
import type { StoryBlock } from './story.ts';

/** PDF'in basılı kalan şekli: hangi sayfanın neresinden alınıp nereye konacağı. */
export interface Clip {
  /** Kaynak sayfanın sırası, sıfırdan başlar. */
  page: number;
  from: Box;
  x: number;
  y: number;
  scale: number;
}

export interface NotebookPage {
  number: number;
  scene: Scene;
  clips: Clip[];
  /** Yazısı hangi kaynak sayfalardan geliyor; sıraları sıfırdan başlar. */
  sources: number[];
}

/** Bir defter sayfasındaki yazı ve çizgiler; sahneye çevrilmeyi bekler. */
interface Sheet {
  glyphs: Glyph[];
  rules: Rule[];
  clips: Clip[];
  sources: Set<number>;
}

/** Yerleştirilecek yer: kaçıncı sayfa, son yazının altı ve son taban çizgisi. */
interface Cursor {
  page: number;
  floor: number;
  base: number;
}

interface Placement {
  page: number;
  put: (sheet: Sheet) => void;
}

interface Placing {
  items: Placement[];
  end: Cursor;
}

/** Yazı boyunun satır aralığına oranı. */
const SIZE = 0.6;
/** Kelime boşluğu; harflerin kendi yan payları buna eklenir. */
const WORD_SPACE = 0.27;
/** Alt alta gelen yazılar arasında kalması gereken en az boşluk, em. */
const CLEAR = 0.12;

/**
 * Blokları defter sayfalarına dizer. Yazı satır çizgilerine oturur; satır içi formül bölünmez, ayrı
 * satırdaki denklem, tablo ve şekil tek parça taşınır. `pace`: elin kelime genişliğinin basılıya oranı.
 */
export function layoutNotebook(blocks: StoryBlock[], paper: Paper, body: number, pace: number): NotebookPage[] {
  const { pitch, left, right, top, bottom } = PAPER.measures(paper);
  const em = pitch * SIZE;
  const room = right - left;
  const sheets: Sheet[] = [];
  const sheet = (n: number) => {
    while (sheets.length <= n) sheets.push({ glyphs: [], rules: [], clips: [], sources: new Set() });
    return sheets[n]!;
  };
  const start = (page: number): Cursor => ({ page, floor: top - pitch, base: top - pitch });
  const isTop = (c: Cursor) => c.base <= top - pitch;

  /** Verilen yükseklikteki yazının oturacağı ilk satır çizgisi. */
  function seat(at: Cursor, ascent: number, descent: number, clear = CLEAR): Cursor {
    const least = Math.max(at.base + pitch, isTop(at) ? top : at.floor + ascent + clear * em);
    let base = top + Math.ceil((least - top) / pitch - 1e-6) * pitch;
    if (isTop(at)) while (base - ascent < top - 1.6 * pitch) base += pitch;
    if ((base > bottom + 1 || base + descent > bottom + 0.6 * pitch) && !isTop(at)) return seat(start(at.page + 1), ascent, descent, clear);
    return { page: at.page, base, floor: base + descent };
  }

  function placeText(block: TextBlock & { tokens: Token[] }, previous: StoryBlock | undefined, at: Cursor): Placing {
    const ratio = textRatio(block, body);
    const size = em * ratio;
    const items: Placement[] = [];
    const marker = atomsOf(block.marker, size, pace, room);
    const markerWidth = marker.reduce((sum, a, i) => sum + a.width + (i > 0 ? WORD_SPACE * size : 0), 0);
    const indent = marker.length > 0 ? Math.max(Math.min(block.indent, 7) * em, markerWidth + 0.45 * size) : Math.min(block.indent, 7) * em;
    const follows = previous?.kind === 'text' && (previous.role === 'body' || previous.role === 'item');
    const first = block.first > 0.5 || (block.role === 'body' && block.first === 0 && follows && !block.center) ? 1.5 * em : block.first < 0 ? Math.max(-indent, block.first * em) : 0;
    let cursor = at;
    if (block.role === 'heading' && !isTop(cursor) && previous?.kind !== undefined && !(previous.kind === 'text' && previous.role === 'heading')) cursor = { ...cursor, floor: cursor.floor + 0.55 * pitch, base: cursor.base + pitch };
    if (block.role === 'note' && !(previous?.kind === 'text' && previous.role === 'note')) {
      const y = cursor.floor + 0.35 * pitch;
      const { page } = cursor;
      const color = block.tokens[0]?.glyphs[0]?.color ?? '#000000';
      items.push({ page, put: (s) => s.rules.push({ box: { x0: left, y0: y, x1: left + 6 * em, y1: y + 0.5 }, color }) });
      cursor = { ...cursor, floor: y + 0.1 * em };
    }
    const lines = fill(atomsOf(block.tokens, size, pace, room - indent), room - indent, first, (atom) => (block.center && block.rows.length === 1 && atom.gap > 1.5 ? Math.min(atom.gap, 2.5) : WORD_SPACE) * size);
    lines.forEach((line, i) => {
      const parts = i === 0 ? [...marker, ...line.atoms] : line.atoms;
      const [ascent, descent] = [Math.max(0.7 * size, ...parts.map((a) => a.ascent)), Math.max(0.2 * size, ...parts.map((a) => a.descent))];
      // Denklemin alt simgeleri, altındaki cümleye değmesin.
      cursor = seat(cursor, ascent, descent, i === 0 && previous?.kind === 'solid' ? 0.35 : CLEAR);
      const { page, base } = cursor;
      const from = left + (block.center ? (room - line.width) / 2 : indent + (i === 0 ? first : 0));
      line.atoms.forEach((atom, k) => items.push({ page, put: (s) => atom.put(s, from + line.x[k]!, base) }));
      let x = left + indent - markerWidth - 0.45 * size;
      if (i === 0) for (const atom of marker) {
        const here = x;
        items.push({ page, put: (s) => atom.put(s, here, base) });
        x += atom.width + WORD_SPACE * size;
      }
    });
    return { items, end: cursor };
  }

  /** Şekil ve tablo: sayfaya sığacak kadar küçültülür, çizgilere uydurulmaz. */
  function placePicture(block: SolidBlock, at: Cursor, squeeze: number): Placing {
    const { box } = block;
    const scale = squeeze * Math.min(em / body, room / width(box), (0.8 * (bottom - top)) / height(box));
    let cursor = at;
    let y = isTop(at) ? top - 0.8 * pitch : at.floor + 0.6 * em;
    if (y + height(box) * scale > bottom + 0.4 * pitch && !isTop(at)) {
      cursor = start(at.page + 1);
      y = top - 0.8 * pitch;
    }
    const x = left + (room - width(box) * scale) / 2;
    const [dx, dy] = [x - box.x0 * scale, y - box.y0 * scale];
    const put = (s: Sheet) => {
      s.sources.add(block.page);
      if (block.clip) s.clips.push({ page: block.page, from: block.clip, x: dx + block.clip.x0 * scale, y: dy + block.clip.y0 * scale, scale });
      for (const strip of block.strips) move(strip, [scale, 0, 0, scale, dx, dy], s);
    };
    const floor = y + height(box) * scale;
    return { items: [{ page: cursor.page, put }], end: { page: cursor.page, floor: floor + 0.3 * em, base: Math.max(cursor.base, floor - 0.5 * pitch) } };
  }

  /** Denklem ve sütunlu satırlar: birlikte ölçeklenir, her satır kendi çizgisine oturur. */
  function placeRows(block: SolidBlock, at: Cursor): Placing {
    const size = Math.max(block.size, 0.85 * body);
    const widest = Math.max(0, ...block.numbers.map((n) => (width(n.box) * em) / size));
    const space = widest > 0 ? room - widest - 0.8 * em : room;
    const scale = Math.min(em / size, space / width(block.box));
    const wide = width(block.box) * scale;
    const x = left + (block.center ? Math.max(0, Math.min((room - wide) / 2, space - wide)) : 0);
    const dx = x - block.box.x0 * scale;
    const items: Placement[] = [];
    let cursor = at;
    const bases: { from: number; page: number; base: number }[] = [];
    for (const strip of block.strips) {
      const [ascent, descent] = [(strip.base - strip.box.y0) * scale, (strip.box.y1 - strip.base) * scale];
      cursor = seat(cursor, Math.max(ascent, 0.6 * scale * size), Math.max(descent, 0), 0.22);
      const { page, base } = cursor;
      bases.push({ from: strip.base, page, base });
      items.push({
        page,
        put: (s) => {
          s.sources.add(block.page);
          move(strip, [scale, 0, 0, scale, dx, base - strip.base * scale], s);
        },
      });
    }
    for (const number of block.numbers) {
      const near = bases.reduce((a, b) => (Math.abs(b.from - number.base) < Math.abs(a.from - number.base) ? b : a));
      const k = em / size;
      items.push({ page: near.page, put: (s) => move(number, [k, 0, 0, k, right - number.box.x1 * k, near.base - number.base * k], s) });
    }
    return { items, end: cursor };
  }

  const isPicture = (block: StoryBlock) => block.kind === 'solid' && (block.role === 'figure' || block.role === 'table');
  const place = (block: StoryBlock, previous: StoryBlock | undefined, at: Cursor, squeeze: number) => {
    if (block.kind === 'text') return placeText(block, previous, at);
    return isPicture(block) ? placePicture(block, at, squeeze) : placeRows(block, at);
  };

  let cursor = start(0);
  for (let i = 0; i < blocks.length; ) {
    let end = i;
    while (blocks[end]!.keep && end + 1 < blocks.length) end++;
    const group = blocks.slice(i, end + 1);
    const attempt = (from: Cursor, squeeze = 1) => {
      let at = from;
      const placed = group.map((block, k) => {
        const result = place(block, blocks[i + k - 1], at, squeeze);
        at = result.end;
        return result;
      });
      return { placed, end: at };
    };
    let result = attempt(cursor);
    const wrong = (r: typeof result) => splits(group, r.placed) || (group.some(isPicture) && r.placed[0]!.items[0]?.page !== cursor.page);
    if (!isTop(cursor) && wrong(result)) {
      // Şekil az farkla sığmıyorsa biraz küçültmek, yarım sayfa boş bırakmaktan iyidir.
      const smaller = group.some(isPicture) ? [0.88, 0.76, 0.66].map((k) => attempt(cursor, k)).find((r) => !wrong(r)) : undefined;
      const fresh = smaller ?? attempt(start(cursor.page + 1));
      // Boş sayfada da sığmıyorsa yer değiştirmek yalnızca boşluk bırakır.
      if (smaller || !splits(group, fresh.placed) || splitsBadly(group, result.placed)) result = fresh;
    }
    for (const { items } of result.placed) for (const { page, put } of items) put(sheet(page));
    cursor = result.end;
    i = end + 1;
  }
  sheet(0);
  return sheets.map((s, i) => ({
    number: i + 1,
    clips: s.clips,
    sources: [...s.sources],
    scene: { width: PAPER.width, height: PAPER.height, glyphs: s.glyphs, rules: s.rules, allRules: s.rules, graphics: [], total: s.glyphs.length, blank: 0 },
  }));
}

/** Birlikte durması gereken bloklar iki sayfaya mı bölünmüş? */
function splits(group: StoryBlock[], placed: Placing[]): boolean {
  const page = placed[0]!.items[0]?.page;
  return placed.some(({ items }, i) => {
    const block = group[i]!;
    // Paragrafın ilk satırı başlıkla aynı sayfada kalsa yeter.
    const free = i === group.length - 1 && block.kind === 'text' && block.role !== 'caption' && block.role !== 'heading';
    return (free ? items.slice(0, 1) : items).some((item) => item.page !== page);
  });
}

const splitsBadly = (group: StoryBlock[], placed: Placing[]) =>
  group.length > 1 && placed[0]!.items.at(-1)?.page !== placed[1]!.items[0]?.page;

/** Başlık biraz büyük, dipnot ve şekil açıklaması biraz küçük yazılır; elde boylar basılıdaki kadar değişmez. */
function textRatio(block: TextBlock, body: number): number {
  if (block.role === 'heading') return Math.min(1.45, Math.max(1.1, block.size / body));
  if (block.role === 'note') return 0.85;
  if (block.role === 'caption') return 0.9;
  return 1;
}

// ─── Satır doldurma ──────────────────────────────────────────────────────────

/** Bölünmeden taşınan en küçük parça: kelime ya da satır içi formül. */
interface Atom {
  /** PDF'te önündeki boşluk, em. */
  gap: number;
  width: number;
  ascent: number;
  descent: number;
  put: (sheet: Sheet, x: number, base: number) => void;
}

function atomsOf(tokens: Token[], size: number, pace: number, room: number): Atom[] {
  const atoms: Atom[] = [];
  let group: Token[] = [];
  const close = () => {
    if (group.length === 0) return;
    const whole = atomOf(group, size, pace);
    // Satırdan uzun formül, yalnızca işleçlerin yanında bölünür.
    const parts = whole.width > room && group.length > 1 ? group.map((t) => atomOf([t], size, pace)) : [whole];
    // Tek başına satıra sığmayan parça (uzun bağlantı adresi gibi) küçültülür; hiçbir şey sayfadan taşmaz.
    parts.forEach((part, i) => atoms.push(part.width > room ? atomOf(parts.length > 1 ? [group[i]!] : group, (size * room) / part.width, pace) : part));
    group = [];
  };
  for (const token of tokens) {
    if (token.glue === 'space') close();
    group.push(token);
  }
  close();
  return atoms;
}

function atomOf(tokens: Token[], size: number, pace: number): Atom {
  const parts: { token: Token; map: (g: Box) => { x: number; stretch: number }; scale: number; at: number }[] = [];
  // Harfin yer tuttuğu alan mürekkebinden geniştir. Bu pay eklenmezse komşu kelimeler tek kelime gibi yazılır.
  const [head, tail] = [tokens[0]!, tokens.at(-1)!];
  const lead = Math.max(0, head.box.x0 - Math.min(...head.glyphs.map((g) => g.origin[0]))) * (size / head.size);
  const trail = Math.max(0, Math.max(...tail.glyphs.map((g) => g.origin[0] + g.advance)) - tail.box.x1) * (size / tail.size);
  let x = Math.min(lead, 0.12 * size);
  let ascent = 0;
  let descent = 0;
  tokens.forEach((token, i) => {
    const scale = size / token.size;
    if (i > 0) x += token.glue === 'none' ? 0.05 * size : Math.min(token.gap * scale, 0.5 * size);
    const { map, width: wide } = stretched(token, pace);
    parts.push({ token, map, scale, at: x });
    x += wide * scale;
    ascent = Math.max(ascent, (token.base - token.box.y0) * scale);
    descent = Math.max(descent, (token.box.y1 - token.base) * scale);
  });
  const wide = x + Math.min(trail, 0.12 * size);
  return {
    // Ortalanmış satırda yan yana duran yazar adları birbirine yapışmasın diye geniş boşluk korunur.
    gap: head.gap / head.size,
    width: wide,
    ascent,
    descent,
    put: (sheet, from, base) => {
      for (const { token, map, scale, at } of parts) {
        const dy = base - token.base * scale;
        sheet.sources.add(token.page);
        for (const g of ordered(token.glyphs)) {
          const { x: gx, stretch } = map(g.box);
          const glyph = moved(g, [scale * stretch, 0, 0, scale, from + at + gx * scale - g.box.x0 * scale * stretch, dy]);
          // Açılan harfin payı kelime boşluğuna taşarsa iki kelime bitişik yazılır.
          glyph.advance = Math.min(glyph.advance, from + wide - glyph.origin[0]);
          sheet.glyphs.push(glyph);
        }
        for (const r of token.rules) {
          const [a, b] = [map({ ...r.box, x1: r.box.x0 }).x, map({ ...r.box, x0: r.box.x1 }).x];
          sheet.rules.push({ color: r.color, box: { x0: from + at + a * scale, x1: from + at + b * scale, y0: r.box.y0 * scale + dy, y1: r.box.y1 * scale + dy } });
        }
      }
    },
  };
}

/** Sembolleri PDF'teki yazılış sırasına dizer; `lim` gibi sözcüklerin harfleri art arda gelir. */
const ordered = (glyphs: Glyph[]) => [...glyphs].sort((a, b) => a.raw[0]! - b.raw[0]!);

/**
 * Düz yazının harfleri elin genişliğine göre açılır, formül olduğu gibi kalır. Konumlar parçanın
 * solundan, basılı ölçüde verilir.
 */
function stretched(token: Token, pace: number): { map: (b: Box) => { x: number; stretch: number }; width: number } {
  const left = token.box.x0;
  const plain = (g: Glyph) => (isLetter(g) || /^[\d.,;:'’\-]$/.test(g.sym ?? '')) && Math.abs(g.origin[1] - token.base) < 0.05 * token.size && Math.abs(g.size - token.size) < 0.25 * token.size;
  const letters = isFormula(token) ? [] : token.glyphs.filter(plain);
  if (letters.length < 2 || Math.abs(pace - 1) < 0.01) return { map: (b) => ({ x: b.x0 - left, stretch: 1 }), width: width(token.box) };
  /** Yalnızca harflerin kapladığı aralıklar uzar. */
  const spans: [number, number][] = [];
  for (const g of [...letters].sort((a, b) => a.box.x0 - b.box.x0)) {
    const last = spans.at(-1);
    const between = last && token.glyphs.some((o) => !letters.includes(o) && o.box.x0 >= last[1] - 0.5 && o.box.x1 <= g.box.x0 + 0.5);
    if (last && !between) last[1] = Math.max(last[1], g.box.x1);
    else spans.push([Math.max(g.box.x0, last?.[1] ?? -Infinity), g.box.x1]);
  }
  const at = (x: number) => spans.reduce((sum, [a, b]) => sum + (pace - 1) * Math.max(0, Math.min(x, b) - a), x - left);
  return {
    map: (b) => ({ x: at(b.x0), stretch: b.x1 > b.x0 ? (at(b.x1) - at(b.x0)) / (b.x1 - b.x0) : 1 }),
    width: at(token.box.x1),
  };
}

interface TextLine {
  atoms: Atom[];
  x: number[];
  width: number;
}

/** Satırları sırayla doldurur. `first`: ilk satırın girintisi. */
function fill(atoms: Atom[], room: number, first: number, gapOf: (atom: Atom) => number): TextLine[] {
  const lines: TextLine[] = [];
  let line: TextLine = { atoms: [], x: [], width: 0 };
  let space = room - first;
  for (const atom of atoms) {
    const gap = gapOf(atom);
    if (line.atoms.length > 0 && line.width + gap + atom.width > space) {
      lines.push(line);
      line = { atoms: [], x: [], width: 0 };
      space = room;
    }
    // Girintili satıra sığmayan uzun formül girintinin içine doğru kaydırılır.
    const x = line.atoms.length > 0 ? line.width + gap : Math.min(0, space - atom.width);
    line.atoms.push(atom);
    line.x.push(x);
    line.width = x + atom.width;
  }
  if (line.atoms.length > 0) lines.push(line);
  return lines;
}

// ─── Taşıma ──────────────────────────────────────────────────────────────────

function move(ink: Ink, m: Matrix, sheet: Sheet) {
  for (const g of ordered(ink.glyphs)) sheet.glyphs.push(moved(g, m));
  for (const r of ink.rules) sheet.rules.push({ color: r.color, box: { x0: m[0] * r.box.x0 + m[4], x1: m[0] * r.box.x1 + m[4], y0: m[3] * r.box.y0 + m[5], y1: m[3] * r.box.y1 + m[5] } });
}

/** Sembolü döndürmeden taşır ve ölçekler. */
export function moved(g: Glyph, m: Matrix): Glyph {
  const [kx, , , ky, dx, dy] = m;
  return {
    ...g,
    size: g.size * ky,
    box: { x0: kx * g.box.x0 + dx, x1: kx * g.box.x1 + dx, y0: ky * g.box.y0 + dy, y1: ky * g.box.y1 + dy },
    origin: [kx * g.origin[0] + dx, ky * g.origin[1] + dy],
    outline: g.outline.map((o) => ({ path: o.path, matrix: multiply(m, o.matrix) })),
    ...(g.tied && { tied: g.tied.map((o) => ({ path: o.path, matrix: multiply(m, o.matrix) })) }),
    advance: g.advance * kx,
    ...(g.barFrom === undefined ? {} : { barFrom: kx * g.barFrom + dx }),
    from: g,
  };
}

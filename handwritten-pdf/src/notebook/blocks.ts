import { centerY, width, type Box } from '../scene/geometry.ts';
import { isCaption, type Region, type Zone } from './regions.ts';
import { boxOf, flat, isFormula, isLetter, isRelation, rowsOf, text, tokensOf, type Ink, type Row, type Token } from './rows.ts';

/** Yeniden akan yazı. */
export interface TextBlock {
  kind: 'text';
  role: 'body' | 'heading' | 'item' | 'caption' | 'note';
  /** PDF'teki satırlar. */
  rows: Token[][];
  /** Madde işareti ya da numarası; asılı durur. */
  marker: Token[];
  center: boolean;
  /** Bütün satırların ve ayrıca ilk satırın girintisi, em. */
  indent: number;
  first: number;
  size: number;
  page: number;
  box: Box;
  /** Son satır kenara dayanıyor: paragraf sonraki sütunda sürüyor olabilir. Kalan boşluk, em. */
  room: number;
}

/** Tek satırlık parça; taban çizgisi defter çizgisine oturur. */
export interface Strip extends Ink {
  base: number;
}

/** Yerleşimi bozulmadan taşınan parça: ayrı satırdaki denklem, tablo, şekil. */
export interface SolidBlock {
  kind: 'solid';
  role: 'formula' | 'table' | 'figure' | 'lines';
  strips: Strip[];
  /** Denklem numaraları; sağ kenara yazılır. */
  numbers: Strip[];
  size: number;
  page: number;
  box: Box;
  /** Sayfada basılı kalan şekil varsa kırpılacak alan. */
  clip: Box | null;
  center: boolean;
}

export type Block = TextBlock | SolidBlock;

const NUMBER = /^\(?([A-Z]{0,2}[.\d\-–]*\d+[a-z]?(\.\d+)*|[ivx]+|∗+|\*+)[′'a-z]?\)$/;
const BULLET = /^[•◦▪■□◆◇∗∙·‣▶►⋄⋆–—\-*−]$/u;
const LABEL = /^(\(?(\d{1,3}|[a-zA-Z]|[ivxIVX]{1,5})[).]|\(\d+(\.\d+)*\)|\[[^\]]{1,14}\][.,]?)$/;
/** `4.3. Event selection`, `A. Notation` */
const NUMBERED = /^(\d{1,2}(\.\d{1,2})*\.?|[A-Z]\.|[IVX]+\.)\p{Lu}/u;
const NOTE = /^([\d∗*†‡§¶‖∥]{1,3})/u;
const MONO = /mono|courier|consol|typewriter|cmtt|lmtt|[a-z]tt\d|tt[0-9]{3,}/i;

interface Line {
  row: Row;
  tokens: Token[];
  number: Token | null;
  /** Numara dışındaki yazının kutusu. */
  box: Box;
  kind: 'text' | 'formula' | 'lines';
}

/**
 * Dipnot çizgisi. Yazıdan ayrı tutulur, yoksa altındaki ve üstündeki satırı kesir sanırız.
 * `reach`: altındaki yazının ne kadarına bakılacağı; sayfa numarası ayıklanmamışsa yalnızca ilk satırlara.
 */
export const separatorOf = ({ glyphs, rules, left, right }: Region, body: number, reach = Infinity) =>
  rules.find(
    (r) =>
      flat(r) &&
      Math.abs(r.box.x0 - left) < 3 &&
      width(r.box) > 3 * body &&
      width(r.box) < 0.6 * (right - left) &&
      glyphs.some((g) => g.box.y0 > r.box.y1) &&
      glyphs.filter((g) => g.angle === 0 && centerY(g.box) > r.box.y1 && centerY(g.box) < r.box.y1 + reach).every((g) => g.size < 0.95 * body),
  );

/** Tek sütunluk bölgeyi okuma sırasıyla bloklara ayırır. */
export function blocksOf(region: Region, page: number, body: number): Block[] {
  const { left, right } = region;
  const separator = separatorOf(region, body);
  const turned = region.glyphs.filter((g) => g.angle !== 0);
  const lines = rowsOf(region.glyphs.filter((g) => g.angle === 0), region.rules.filter((r) => r !== separator)).filter((r) => r.glyphs.length > 0 || r.end).map((row) => lineOf(row, page, region));
  classify(lines, left, right, body);
  const out: Block[] = [];
  const zones = [...region.zones].sort((a, b) => a.box.y0 - b.box.y0);
  let paragraph: Line[] = [];
  let solid: Line[] = [];
  const pitch = usualPitch(lines, body);
  const close = () => {
    if (paragraph.length > 0) out.push(...paragraphs(paragraph, left, right, pitch, body, page));
    if (solid.length > 0) out.push(solidOf(solid, solid.every((l) => isCentered(l, left, right)), page, body));
    paragraph = [];
    solid = [];
  };
  for (const line of lines) {
    while (zones[0] && centerY(zones[0].box) < centerY(line.box)) {
      close();
      out.push(zoneOf(zones.shift()!, page, body));
    }
    if (line.kind === 'text') {
      if (solid.length > 0) close();
      paragraph.push(line);
    } else {
      if (paragraph.length > 0 || (solid.length > 0 && solid[0]!.kind !== line.kind)) close();
      solid.push(line);
    }
  }
  close();
  for (const zone of zones) out.push(zoneOf(zone, page, body));
  if (turned.length > 0) {
    const strip = { glyphs: turned, rules: [], box: boxOf(turned), base: boxOf(turned).y1 };
    out.unshift({ kind: 'solid', role: 'lines', strips: [strip], numbers: [], size: body, page, box: strip.box, clip: null, center: true });
  }
  return footnotes(out, separator?.box.y0 ?? Infinity, body);
}

function lineOf(row: Row, page: number, { left, right }: Region): Line {
  const tokens = tokensOf(row, page);
  let number: Token | null = null;
  const last = tokens.at(-1)!;
  if (tokens.length === 1 && NUMBER.test(text(last)) && (last.box.x1 > right - row.size || last.box.x0 < left + row.size)) number = last;
  else if (tokens.length > 1 && last.box.x1 > right - 1.5 * row.size && NUMBER.test(text(last)) && (last.gap > 1.1 * row.size || (last.gap > 0.4 * row.size && mathShare(tokens) > 0.6))) number = last;
  else if (tokens.length > 1 && tokens[1]!.gap > 1.1 * row.size && tokens[0]!.box.x0 < left + row.size && /^\(/.test(text(tokens[0]!)) && NUMBER.test(text(tokens[0]!)) && tokens[1]!.box.x0 > left + 0.12 * (right - left)) number = tokens[0]!;
  const rest = tokens.filter((t) => t !== number);
  return { row, tokens: rest, number, box: rest.length > 0 ? boxOf(rest) : row.box, kind: 'text' };
}

function mathShare(tokens: Token[]): number {
  const total = tokens.reduce((sum, t) => sum + width(t.box), 0);
  // `−log` gibi parçalar harften çok işaret içermez ama komşusuna işleçle bağlıdır.
  const math = tokens.filter((t, i) => isFormula(t) || t.glue === 'tie' || tokens[i + 1]?.glue === 'tie');
  return math.reduce((sum, t) => sum + width(t.box), 0) / total;
}

/** İçindekiler listesindeki gibi, taban çizgisinde art arda dizilmiş noktalar. */
const leaders = (row: Row) => row.glyphs.filter((g) => (g.sym === '.' || g.sym === '·') && Math.abs(g.origin[1] - row.base) < 1).length > Math.max(8, 0.25 * row.glyphs.length);

/** Satırlar arası olağan uzaklık. */
function usualPitch(lines: Line[], body: number): number {
  const steps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const [a, b] = [lines[i - 1]!, lines[i]!];
    const step = b.row.base - a.row.base;
    if (a.kind === 'text' && b.kind === 'text' && step > 0.9 * body && step < 2.6 * body) steps.push(step);
  }
  return steps.sort((a, b) => a - b)[Math.floor(steps.length * 0.4)] ?? 1.3 * body;
}

/** İspatın bittiğini gösteren, tek başına satırda duran kutu. */
const isEnd = (line: Line) => line.row.end || line.tokens.length === 1 && /^[□■◻◼▫▪∎⬜]$/u.test(text(line.tokens[0]!));

const words = (line: Line) => line.tokens.filter((t) => t.glyphs.filter(isLetter).length >= 2 && !isFormula(t)).length;

function classify(lines: Line[], left: number, right: number, body: number) {
  const pitch = usualPitch(lines, body);
  lines.forEach((line, i) => {
    const { row, tokens, box } = line;
    if (tokens.length === 0) {
      line.kind = 'formula';
      return;
    }
    // İspat kutusu, üstündeki paragrafın sonuna yazılır.
    if (isEnd(line) && lines[i - 1]?.kind === 'text') return;
    if (row.end) {
      if (lines[i - 1]?.kind === 'formula') line.kind = 'formula';
      return;
    }
    const size = row.size;
    const mono = row.glyphs.filter((g) => MONO.test(g.font)).length > 0.7 * row.glyphs.length;
    const holes = tokens.filter((t, k) => k > 0 && t.gap > 1.7 * size).length;
    if (mono && row.glyphs.length > 2 && (box.x1 < right - 3 * size || lines[i - 1]?.kind === 'lines')) line.kind = 'lines';
    else if (leaders(row)) line.kind = 'lines';

    const math = mathShare(tokens);
    const related = tokens.some(isRelation) || row.rules.some((r) => flat(r) && r.box.y0 < row.base);
    const mathy = math > 0.5 || (related && math > 0.25 && words(line) < 6) || (line.number !== null && related);
    const [before, after] = [box.x0 - left, right - box.x1];
    const previous = lines[i - 1];
    const close = previous && row.base - previous.row.base < 1.25 * pitch;
    if (line.kind === 'text' && mathy) {
      const centered = before > 1.2 * size && Math.abs(before - after) < Math.max(3 * size, 0.08 * (right - left));
      // Maddenin veya paragrafın yalnızca formülden oluşan son satırı, denklem değildir.
      const flows = close && previous.kind === 'text' && Math.abs(box.x0 - previous.box.x0) < 0.5 * size && !line.number;
      const follows = previous?.kind === 'formula' && before > 1.2 * size && math > 0.5;
      const alone = before > 1.6 * size && after > 1.6 * size && math > 0.5;
      const full = words(line) === 0 && !close && math > 0.75 && row.glyphs.length > 3;
      if (line.number || (!flows && (centered || follows || alone || full))) line.kind = 'formula';
    }
    // Uzun bağlantı adresi satıra sığmayınca kelime araları açılır; bu bir tablo değildir.
    const stretched = tokens.some((t) => width(t.box) > 9 * size && /[/.]/.test(text(t)) && !isFormula(t)) && box.x1 > right - size;
    if (line.kind === 'text' && !stretched && holes >= 1 && !(holes === 1 && isMarker(tokens, line))) line.kind = 'lines';
  });
  // Tek bir geniş boşluk tablo yapmaz; en az iki satır ya da iki boşluk gerekir.
  lines.forEach((line, i) => {
    if (line.kind !== 'lines' || line.row.glyphs.filter((g) => MONO.test(g.font)).length > 0.7 * line.row.glyphs.length) return;
    const holes = line.tokens.filter((t, k) => k > 0 && t.gap > 1.7 * line.row.size).length;
    const near = [lines[i - 1], lines[i + 1]].some((l) => l?.kind === 'lines');
    if (holes < 2 && !near && !leaders(line.row)) line.kind = 'text';
  });
}

function isMarker(tokens: Token[], line: Line): boolean {
  const first = text(tokens[0]!);
  return tokens.length > 1 && tokens[1]!.gap > 0.3 * line.row.size && (BULLET.test(first) || LABEL.test(first)) && tokens[1]!.glue !== 'tie';
}

// ─── Paragraflar ─────────────────────────────────────────────────────────────

function paragraphs(lines: Line[], left: number, right: number, pitch: number, body: number, page: number): TextBlock[] {
  const groups: Line[][] = [];
  let group: Line[] = [];
  lines.forEach((line, i) => {
    const p = lines[i - 1];
    if (p && group.length > 0 && breaks(group, p, line, edge(lines, i - 1, right), left, right, pitch)) {
      groups.push(group);
      group = [];
    }
    group.push(line);
  });
  if (group.length > 0) groups.push(group);
  return groups.map((g) => {
    const [from, to] = [lines.indexOf(g[0]!), lines.indexOf(g.at(-1)!)];
    const [above, below] = [lines[from - 1], lines[to + 1]];
    const alone = (!above || lines[from]!.row.base - above.row.base > 1.4 * pitch) && Boolean(below) && below!.row.base - lines[to]!.row.base > 1.15 * pitch;
    return textOf(g, alone, edge(lines, to, right), left, right, body, page);
  });
}

/** Satırın dayanabileceği sağ kenar. Dar yazılmış özet ve alıntıda sütunun kenarından içeridedir. */
function edge(lines: Line[], i: number, right: number): number {
  const line = lines[i]!;
  let most = -Infinity;
  let count = 0;
  for (let k = Math.max(0, i - 4); k <= Math.min(lines.length - 1, i + 4); k++) {
    const other = lines[k]!;
    if (Math.abs(other.box.x0 - line.box.x0) > 2.5 * line.row.size || Math.abs(other.row.size - line.row.size) > 0.05 * line.row.size) continue;
    most = Math.max(most, other.box.x1);
    count++;
  }
  return count >= 3 ? Math.min(right, most) : right;
}

function breaks(group: Line[], p: Line, line: Line, end: number, left: number, right: number, pitch: number): boolean {
  const size = line.row.size;
  if (isEnd(line)) return false;
  if (Math.abs(p.row.size - size) > 0.07 * size) return true;
  if (isBold(p) !== isBold(line) && (isBold(p) ? p.box.x1 < end - 1.5 * size : true)) return true;
  const step = line.row.base - p.row.base;
  if (step > 1.35 * Math.max(pitch, 1.05 * size) && line.box.y0 - p.box.y1 > 0.6 * size) return true;
  // Satır başına denk gelen `(8)` ya da `[12]`, önceki satır doluysa madde değildir.
  const outdent = isMarker(group[0]!.tokens, group[0]!) && line.box.x0 < group[0]!.tokens[1]!.box.x0 - 0.4 * size;
  const flush = [left, p.box.x0].some((x) => Math.abs(line.box.x0 - x) < 0.3 * size);
  const inline = end - p.box.x1 < 1.1 * size && flush && !outdent && !BULLET.test(text(line.tokens[0]!));
  if (!inline && isMarker(line.tokens, line) && (line.box.x0 < left + 5 * size || isMarker(group[0]!.tokens, group[0]!)) && hangs(line, p, group)) return true;
  if (isCaption(line.row) && end - p.box.x1 > size) return true;
  if ([p, line].every((l) => isCentered(l, left, right)) || isUnder(p, line)) return false;
  const hanging = isMarker(group[0]!.tokens, group[0]!) ? group[0]!.tokens[1]!.box.x0 : null;
  const start = group.length > 1 ? group[1]!.box.x0 : (hanging ?? p.box.x0);
  if (line.box.x0 - start > 0.7 * size && group.length > 1) return true;
  if (line.box.x0 - start > 0.7 * size && hanging === null && group.length === 1 && !isReference(group[0]!)) return true;
  if (start - line.box.x0 > 0.7 * size && group.length > 1) return true;
  // İlk kelime önceki satıra sığardı ama yeni satıra geçilmiş: paragraf orada bitmiş.
  const unit = firstUnit(line.tokens);
  return end - p.box.x1 > unit + 1.1 * size;
}

/** `[12]` ve `3.` gibi numaralı satır gerçekten madde mi, yoksa cümlenin içinde satır başına mı denk gelmiş? */
function hangs(line: Line, p: Line, group: Line[]): boolean {
  const first = text(line.tokens[0]!);
  if (BULLET.test(first)) return first !== '−' && first !== '-' ? true : Math.abs(line.box.x0 - p.box.x0) > 0.3 * line.row.size;
  const inner = isMarker(group[0]!.tokens, group[0]!) ? group[0]!.tokens[1]!.box.x0 : null;
  if (inner !== null) return line.box.x0 < inner - 0.4 * line.row.size;
  return line.tokens[1]!.gap > 0.42 * line.row.size || Math.abs(line.box.x0 - p.box.x0) > 0.4 * line.row.size;
}

const isReference = (line: Line) => /^\[/.test(text(line.tokens[0]!));

function isBold(line: Line): boolean {
  const letters = line.row.glyphs.filter(isLetter);
  return letters.length > 0 && letters.filter((g) => g.bold).length > 0.9 * letters.length;
}

function isCentered(line: Line, left: number, right: number): boolean {
  const [before, after] = [line.box.x0 - left, right - line.box.x1];
  return before > 0.7 * line.row.size && Math.abs(before - after) < 1.5 * line.row.size;
}

/** Ortalanmış yazının, üstündeki geniş satıra göre ortada duran kısa satırı. */
const isUnder = (p: Line, line: Line) =>
  line.box.x0 - p.box.x0 > 2 * line.row.size && Math.abs(line.box.x0 - p.box.x0 - (p.box.x1 - line.box.x1)) < line.row.size;

/** Satır başındaki bölünmez parçanın genişliği. */
function firstUnit(tokens: Token[]): number {
  let end = 1;
  while (end < tokens.length && tokens[end]!.glue === 'tie') end++;
  return tokens[end - 1]!.box.x1 - tokens[0]!.box.x0;
}

/** `alone`: altında ve üstünde olağandan geniş boşluk var. */
function textOf(lines: Line[], alone: boolean, end: number, left: number, right: number, body: number, page: number): TextBlock {
  const [head, second] = lines as [Line, Line | undefined];
  const size = head.row.size;
  const box = boxOf(lines);
  const center =
    (lines.every((l) => isCentered(l, left, right)) && (lines.length > 1 || head.box.x1 < right - 1.5 * size)) ||
    (lines.length > 1 && !isMarker(head.tokens, head) && lines.every((l, i) => i === 0 || isUnder(lines[i - 1]!, l) || isUnder(l, lines[i - 1]!)));
  const letters = lines.reduce((sum, l) => sum + l.row.glyphs.length, 0);
  const short = lines.length <= 4 && letters < 220;
  const bold = lines.every(isBold);
  const caption = isCaption(head.row);
  const apart = alone && lines.length <= 2 && NUMBERED.test(text(head.row)) && !/[.,;:]$/.test(text(lines.at(-1)!.row));
  const heading = !caption && short && (size > 1.1 * body || (bold && letters > 2) || apart || (isSection(head) && lines.length <= 2 && head.box.x1 < right - 2 * size));
  const marked = !heading && !center && isMarker(head.tokens, head) && (!second || second.box.x0 > head.tokens[0]!.box.x0 + 0.4 * size || head.tokens[1]!.gap > 0.42 * size);
  const marker = marked ? [head.tokens[0]!] : [];
  if (marked) head.tokens = head.tokens.slice(1);
  // Özet gibi iki yandan daraltılmış yazı defterde girintisiz akar.
  const narrow = second !== undefined && right - end > 0.8 * size;
  const start = second ? Math.min(...lines.slice(1).map((l) => l.box.x0)) : marked ? head.tokens[0]!.box.x0 : head.box.x0;
  const first = second || marked ? 0 : head.box.x0 - left > 0.7 * size && head.box.x0 - left < 3.5 * size ? (head.box.x0 - left) / size : 0;
  return {
    kind: 'text',
    role: heading ? 'heading' : caption ? 'caption' : marked ? 'item' : 'body',
    rows: lines.map((l) => l.tokens),
    marker,
    center,
    indent: center || heading || (narrow && !marked) ? 0 : Math.max(0, tidy((start - left) / size - first)),
    first: center || heading || marked ? 0 : second ? tidy((head.box.x0 - start) / size) : first,
    size,
    page,
    box,
    room: (end - lines.at(-1)!.box.x1) / size,
  };
}

const tidy = (em: number) => (Math.abs(em) < 0.5 ? 0 : em);

/** `II. THE EXPERIMENT` gibi büyük harfli ya da numaralı kısa başlık. */
function isSection(line: Line): boolean {
  const letters = line.row.glyphs.filter(isLetter);
  return letters.length > 3 && letters.every((g) => g.sym!.toUpperCase() === g.sym) && line.tokens.length < 14 && !line.tokens.some(isRelation);
}

// ─── Tek parça taşınanlar ────────────────────────────────────────────────────

function solidOf(lines: Line[], centered: boolean, page: number, body: number): SolidBlock {
  const strips: Strip[] = [];
  const numbers: Strip[] = [];
  for (const { tokens, number, row } of lines) {
    if (tokens.length > 0) strips.push({ ...inkOf(tokens), base: row.base });
    if (number) numbers.push({ ...inkOf([number]), base: number.glyphs[0]!.origin[1] });
  }
  if (strips.length === 0) strips.push(...numbers.splice(0));
  const role = lines[0]!.kind === 'lines' ? 'lines' : 'formula';
  return { kind: 'solid', role, strips, numbers, size: lines[0]!.row.size || body, page, box: boxOf(strips), clip: null, center: role === 'formula' || centered };
}

function inkOf(items: Ink[]): Ink {
  return { glyphs: items.flatMap((t) => t.glyphs), rules: items.flatMap((t) => t.rules), box: boxOf(items) };
}

function zoneOf(zone: Zone, page: number, body: number): SolidBlock {
  const strip = { glyphs: zone.glyphs, rules: zone.rules, box: zone.box, base: zone.box.y1 };
  return { kind: 'solid', role: zone.kind, strips: [strip], numbers: [], size: body, page, box: zone.box, clip: zone.printed ? zone.box : null, center: true };
}

// ─── Dipnotlar ───────────────────────────────────────────────────────────────

/** Sütunun dibindeki küçük yazı: üstünde kısa bir çizgi vardır ya da `¹`, `∗` ile başlar. */
function footnotes(blocks: Block[], line: number, body: number): Block[] {
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i]!;
    const under = b.box.y0 > line - 1;
    if (b.kind !== 'text') {
      if (under) continue;
      break;
    }
    if (b.role === 'caption' || b.role === 'heading') break;
    const all = [...b.marker, ...b.rows.flat()];
    const signed = b.size < 0.93 * body && NOTE.test(text(all[0]!)) && (all[0]!.glyphs[0]?.size ?? Infinity) < 0.85 * b.size;
    if (!under && !signed) break;
    b.role = 'note';
    b.center = false;
    b.indent = 0;
    b.first = 0;
  }
  return blocks;
}

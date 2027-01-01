import type { Gray } from '../paper/image.ts';
import { centerX, centerY, height, union, width, type Box } from '../scene/geometry.ts';
import { straighten, tiltOf, whiten, type Clean } from './clean.ts';
import { turn, type Color } from './image.ts';
import type { ReadChar, Reader } from './infer.ts';
import { cutOut, isPicture, partPage, type Formula, type Line, type Part } from './lines.ts';
import { letterOf } from './tex.ts';

/** Okunan tek parça: bir kelime veya bir formül. Kullanıcı bunları tek tek düzeltebilir. */
export interface Piece {
  id: number;
  kind: 'word' | 'formula';
  /** Kelimenin harfleri ya da formülün LaTeX'i. Hiç okunamayan parçada boştur. */
  value: string;
  /** Kullanıcının kararı: doğruladı veya düzeltti, taranmış hâli kalsın dedi, sildi. */
  verdict: 'checked' | 'image' | 'gone' | null;
  /** Mürekkebin kutusu, görüntü noktası. */
  box: Box;
  /** Harflerin oturduğu çizgi. */
  baseline: number;
  /** Yazı boyu, görüntü noktası. */
  size: number;
  bold: boolean;
  display: boolean;
  color: string;
  /** Okuyan modelin güveni, 0-1. */
  score: number;
  /** Aynı satırdaki parçaların ortak numarası. */
  line: number;
  /** Parçanın taranmış hâli; düzeltirken gösterilir, yazılamazsa sayfada o kalır. */
  image: Gray;
}

/** Sayfada resim olarak kalan şekil. */
export interface Figure {
  box: Box;
  image: Color;
}

export interface ReadPage {
  width: number;
  height: number;
  pieces: Piece[];
  /** Tablo ve ayraç çizgileri. */
  strokes: Box[];
  figures: Figure[];
}

/** Taranmış sayfayı okur. `image`: A4 için 200 dpi dolayında renkli görüntü. */
export async function readPage(reader: Reader, image: Color, onProgress: (share: number) => void = () => {}, turned = false): Promise<ReadPage> {
  let tilt = tiltOf(image);
  if (tilt.sideways) {
    image = turn(image, 1);
    tilt = tiltOf(image);
  }
  const straight = straighten(image, tilt);
  const first = whiten(straight);
  const [regions, spots] = await Promise.all([reader.regions(first.gray), reader.formulas(first.gray)]);
  const pictures = regions.filter(isPicture).map((r) => r.box);
  const page = pictures.length > 0 ? whiten(straight, pictures) : first;
  const parted = partPage(page, regions, spots);
  if (!turned && (await isUpsideDown(reader, page, parted.lines))) return readPage(reader, turn(image, 2), onProgress, true);
  onProgress(0.25);

  const jobs = [...parted.lines.flatMap((l) => l.formulas), ...parted.formulas];
  const total = parted.lines.length * 0.3 + jobs.length;
  let done = 0;
  const step = (by: number) => onProgress(0.25 + (0.75 * (done += by)) / total);
  const [texts, formulas] = await Promise.all([
    Promise.all(parted.lines.map(async (line) => readWords(reader, page, line).finally(() => step(0.3)))),
    Promise.all(jobs.map(async (f) => reader.formula(cutOut(page.gray, f.parts, f.box)).finally(() => step(1)))),
  ]);

  if (isTurkish(texts)) texts.forEach((t, i) => t.words.forEach((w) => dots(w, parted.lines[i]!.xHeight)));
  const body = bodySize(texts.map((t) => t.size), parted.lines);
  const sizes = evenSizes(parted.lines, texts.map((t) => t.size));
  const pieces: Piece[] = [];
  const add = (piece: Omit<Piece, 'id' | 'image' | 'color' | 'verdict'>, parts: Part[]) =>
    pieces.push({ ...piece, id: pieces.length, verdict: null, color: colorOf(page, parts), image: cutOut(page.gray, parts, piece.box) });
  let next = 0;
  const bold = boldWords(texts, sizes, parted.lines, page.width);
  parted.lines.forEach((line, i) => {
    const size = sizes[i]!;
    const items: { x: number; put: () => void }[] = texts[i]!.words.map((w) => ({
      x: w.box.x0,
      put: () =>
        add(
          {
            kind: 'word', value: w.text, box: w.box, score: w.score, line: i, display: false, bold: bold.has(w),
            baseline: w.raised ? w.box.y1 : texts[i]!.baseline,
            size: w.raised ? size * 0.7 : size,
          },
          w.parts,
        ),
    }));
    for (const f of line.formulas) {
      const { latex, score } = formulas[next++]!;
      items.push({ x: f.box.x0, put: () => add({ kind: 'formula', value: latex, box: f.box, score, line: i, display: false, bold: false, baseline: texts[i]!.baseline, size }, f.parts) });
    }
    for (const item of items.sort((a, b) => a.x - b.x)) item.put();
  });
  parted.formulas.forEach((f: Formula, k) => {
    const { latex, score } = formulas[next++]!;
    add({ kind: 'formula', value: latex, box: f.box, score, line: parted.lines.length + k, display: f.display, bold: false, baseline: f.box.y1, size: body }, f.parts);
  });
  // Hiçbir satıra ve formüle girmeyen mürekkep de listededir: kullanıcı orada ne yazdığını söyleyebilir.
  const squares: Box[] = [];
  const isLine = (p: Part) => width(p) > 8 * height(p) && width(p) > 0.8 * body;
  const dashes = parted.rest.filter(isLine);
  const loose = clusters([...parted.rest.filter((p) => !isLine(p)), ...texts.flatMap((t) => t.lost)]);
  // Birkaç noktalık leke yazı değil, tozdur.
  loose.filter((parts) => parts.reduce((sum, p) => sum + p.pixels.length, 0) > 8).forEach((parts, k) => {
    const box = plain(parts.map((p): Box => p).reduce(union));
    if (isSquare(parts, box, body, page.width)) squares.push(...sidesOf(box, body));
    else add({ kind: 'word', value: '', box, score: 0, line: parted.lines.length + parted.formulas.length + k, display: false, bold: false, baseline: box.y1, size: body }, parts);
  });

  const slope = slantOf(parted.lines.map((l) => l.box));
  const upright = (box: Box): Box => {
    const by = Math.max(-box.x0, Math.min(page.width - box.x1, slope * (page.height / 2 - centerY(box))));
    return { ...box, x0: box.x0 + by, x1: box.x1 + by };
  };
  return {
    width: page.width,
    height: page.height,
    pieces: pieces.map((p) => ({ ...p, box: upright(p.box) })),
    strokes: [...parted.strokes.map((s) => s.box), ...dashes, ...squares].map((b) => upright(plain(b))),
    figures: parted.figures.map((box) => ({ box: upright(box), image: cropColor(page.color, box) })),
  };
}

/** Sayfa baş aşağı mı? En uzun birkaç satır düz ve ters okunur. */
async function isUpsideDown(reader: Reader, page: Clean, lines: Line[]): Promise<boolean> {
  const probes = [...lines].sort((a, b) => b.parts.length - a.parts.length).slice(0, 3);
  const trust = async (images: Gray[]) => {
    const scores = (await Promise.all(images.map((i) => reader.line(i)))).flat().map((c) => c.score);
    return scores.reduce((sum, s) => sum + s, 0) / Math.max(1, scores.length);
  };
  const images = probes.map((l) => cutOut(page.gray, l.parts, plain(l.parts.map((p): Box => p).reduce(union))));
  const flipped = images.map((i) => ({ ...i, data: i.data.slice().reverse() }));
  const upright = await trust(images);
  // Düz duran sayfa ilk okumada bellidir.
  if (probes.length === 0 || upright > 0.9) return false;
  return (await trust(flipped)) > upright + 0.1;
}

/** Yalnızca Türkçede bulunan harfler sayfada birkaç kez geçiyor mu? */
const isTurkish = (texts: Text[]) => texts.flatMap((t) => t.words).filter((w) => w.score > 0.8 && /[ışğİ]/.test(w.text)).length >= 3;

/** `i` ile `ı`, `I` ile `İ` arasında karar harfin üstündeki noktanındır; model bunları karıştırır. */
function dots(word: Word, x: number): void {
  const chars = [...word.text];
  if (chars.length !== word.at.length) return;
  chars.forEach((c, i) => {
    if (!'iıI'.includes(c)) return;
    const at = word.at[i]!;
    const far = (p: Part) => Math.max(p.x0 - at, at - p.x1, 0);
    const stem = word.parts.filter((p) => height(p) > 0.75 * x && far(p) < 0.35 * x).sort((a, b) => far(a) - far(b) || width(a) - width(b))[0];
    // Komşusuna yapışmış harfte nokta da komşununkiyle karışır.
    if (!stem || width(stem) > 0.75 * x || word.at.some((o) => o !== at && o > stem.x0 && o < stem.x1)) return;
    if (height(stem) > 1.25 * x !== (c === 'I')) return;
    const dotted = word.parts.some((p) => p !== stem && p.y1 <= stem.y0 + 1 && stem.y0 - p.y1 < 0.6 * x && height(p) < 0.5 * x && centerX(p) > stem.x0 - 0.1 * x && centerX(p) < stem.x1 + 0.1 * x);
    chars[i] = c === 'I' ? (dotted ? 'İ' : 'I') : dotted ? 'i' : 'ı';
  });
  word.text = chars.join('');
}

/** Yandan çekilmiş fotoğrafta satırlar düz olsa da kenar boşluğu aşağı doğru kayar: her satırda kaç nokta kaydığı. */
function slantOf(lines: Box[]): number {
  if (lines.length < 8) return 0;
  /** Kayma geri alınınca kaç satırın ucu aynı hizaya geliyor. */
  const aligned = (slope: number) => {
    const ends = (side: 'x0' | 'x1') => {
      const at = lines.map((b) => b[side] - slope * centerY(b));
      return at.reduce((sum, a) => sum + at.reduce((n, b) => n + Math.max(0, 1 - Math.abs(a - b) / 5), 0), 0);
    };
    return ends('x0') + ends('x1');
  };
  let [best, most] = [0, aligned(0) * 1.15];
  for (let k = -30; k <= 30; k++) {
    const count = aligned(k / 1000);
    if (count > most) [best, most] = [k / 1000, count];
  }
  return best;
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

// ─── Satırdaki kelimeler ─────────────────────────────────────────────────────

interface Word {
  text: string;
  parts: Part[];
  box: Box;
  score: number;
  /** Üst simge: dipnot numarası. */
  raised: boolean;
  /** Harflerin satırdaki yerleri. */
  at: number[];
}

interface Text {
  words: Word[];
  size: number;
  baseline: number;
  /** Hiçbir kelimeye düşmeyen mürekkep. */
  lost: Part[];
}

/** Satırı okur, formüllerin arasındaki yazıyı kelimelere böler ve her kelimenin mürekkebini bulur. */
async function readWords(reader: Reader, page: Clean, line: Line): Promise<Text> {
  const x = line.xHeight;
  const parts = [...line.parts].sort((a, b) => a.x0 - b.x0);
  const top = Math.min(line.baseline - 1.8 * x, ...parts.map((p) => p.y0)) - 0.25 * x;
  const bottom = Math.max(line.baseline + 0.6 * x, ...parts.map((p) => p.y1)) + 0.25 * x;
  // Formül ve geniş boşlukla ayrılan kısımlar, aralarında kısa bir boşlukla tek şeritte okunur.
  const runs: Part[][] = [];
  for (const p of parts) {
    const open = runs.at(-1);
    const edge = open ? Math.max(...open.map((q) => q.x1)) : 0;
    const split = open && (p.x0 - edge > 3.5 * x || line.formulas.some((f) => centerX(f.box) > edge - 1 && centerX(f.box) < centerX(p)));
    if (!open || split) runs.push([p]);
    else open.push(p);
  }
  const gap = Math.round(1.7 * x);
  const strips = runs.map((own) => {
    const box = own.map((p): Box => p).reduce(union);
    return { own, x0: Math.floor(box.x0), image: cutOut(page.gray, own, { ...box, y0: top, y1: bottom }), at: 0 };
  });
  let wide = Math.round(0.4 * x);
  for (const s of strips) {
    s.at = wide;
    wide += s.image.width + gap;
  }
  wide += Math.round(0.4 * x) - gap;
  const tall = strips[0]!.image.height;
  const strip: Gray = { width: wide, height: tall, data: new Uint8Array(wide * tall).fill(255) };
  for (const s of strips) for (let y = 0; y < tall; y++) strip.data.set(s.image.data.subarray(y * s.image.width, (y + 1) * s.image.width), y * wide + s.at);

  /** Satırdan ayrılan bir kısmı tek başına okur. */
  const readAgain = async (own: Part[]): Promise<ReadChar[]> => {
    const box = plain(own.map((p): Box => p).reduce(union));
    return (await reader.line(cutOut(page.gray, own, box))).map((c) => ({ ...c, x: c.x + box.x0 }));
  };
  const chars = await reader.line(strip);
  const words: Word[] = [];
  const lost: Part[] = [];
  const samples: Sample[] = [];
  strips.forEach((s, i) => {
    const from = i === 0 ? -Infinity : s.at - gap / 2;
    const to = i === strips.length - 1 ? Infinity : s.at + s.image.width + gap / 2;
    const own = chars.filter((c) => c.x >= from && c.x < to).map((c) => ({ ...c, x: c.x - s.at + s.x0 }));
    const found = wordsOf(own.filter((c) => c.char !== '_' || isUnderscore(c, s.own, line)), s.own, line);
    samples.push(...samplesOf(own, s.own));
    words.push(...found);
    if (found.length === 0) lost.push(...s.own);
  });
  // Model bir harfi veya kelimeye bitişik dipnot numarasını atlayabiliyor; sessizce kaybolmasın.
  for (const word of [...words]) {
    const skipped = (at: number[]) => word.parts.filter((p) => height(p) > 0.5 * x && !at.some((c) => c > p.x0 - 0.35 * x && c < p.x1 + 0.35 * x));
    const missed = skipped(word.at);
    const own = missed.filter((p) => p.y1 < line.baseline - 0.3 * x && (p.x1 < Math.min(...word.at) || p.x0 > Math.max(...word.at)));
    const inked = missed.filter((p) => !own.includes(p));
    if (inked.length > 0) {
      const spaced = await readAgain(word.parts);
      const again = spaced.filter((c) => c.char.trim() !== '');
      const at = again.map((c) => c.x);
      const score = Math.min(...again.map((c) => c.score));
      const fuller = again.length > word.at.length && score > 0.5;
      // İki okuma farklıysa ikincisi çok emin olmadıkça yer şüpheli kalır.
      const trust = score < 0.9 ? 0.5 : score;
      const split = fuller ? wordsOf(spaced, word.parts, line) : [];
      if (split.length > 1) {
        // Atlanan yer birkaç kelimeymiş.
        words.splice(words.indexOf(word), 1, ...split.map((w) => ({ ...w, score: Math.min(w.score, trust) })));
        continue;
      }
      if (fuller) Object.assign(word, { text: textOf(again, word.parts, line.baseline), at, score: trust });
      // Taramada harfler bölünür, küçük parça olağandır; bir harf kadar genişi atlanmış harftir.
      if (spansOf(fuller ? skipped(at) : inked).some((q) => q.x1 - q.x0 > 0.7 * x)) word.score = Math.min(word.score, 0.3);
    }
    if (own.length === 0 || own.length === word.parts.length) continue;
    const read = (await readAgain(own)).filter((c) => c.char.trim() !== '');
    // Harfin kopmuş ucu da buraya düşer; yalnızca dipnot işareti gibi okunan ayrılır.
    if (read.length === 0 || !read.every((c) => c.score > 0.5 && /[\d*†‡§¶]/.test(c.char))) continue;
    const rest = word.parts.filter((p) => !own.includes(p));
    words.splice(words.indexOf(word), 1, { ...word, parts: rest, box: plain(rest.map((p): Box => p).reduce(union)) }, make(read, own, line.baseline, true));
  }
  return { words, lost, ...fit(samples.length > 0 ? samples : words.flatMap(wholeSample), line) };
}

/** Model, satırın kesildiği yerlerde olmayan alt çizgiler görür. */
const isUnderscore = (c: ReadChar, parts: Part[], line: Line) => parts.some((p) => c.x > p.x0 && c.x < p.x1 && width(p) > 3 * height(p) && p.y1 > line.baseline);

/** Tek başına duran bir harften çıkan yazı boyu ve taban çizgisi. */
interface Sample {
  size: number;
  baseline: number;
}

function samplesOf(chars: ReadChar[], parts: Part[]): Sample[] {
  return chars.flatMap((c) => {
    const own = parts.filter((p) => c.x > p.x0 - 1 && c.x < p.x1 + 1);
    const { box } = letterOf(c.char);
    const tall = height(box);
    if (own.length === 0 || tall < 0.4) return [];
    const ink = own.map((p): Box => p).reduce(union);
    // Birbirine yapışmış harflerin yüksekliği tek harfe ait değildir.
    if (chars.some((d) => d !== c && d.char.trim() !== '' && d.x > ink.x0 && d.x < ink.x1)) return [];
    const size = height(ink) / tall;
    return [{ size, baseline: ink.y1 - box.y1 * size }];
  });
}

/** Harfleri birbirine değen kelimede ölçü, kelimenin bütün yüksekliğinden çıkar. */
function wholeSample({ text, box, raised }: Word): Sample[] {
  const shapes = [...text].map((c) => letterOf(c).box);
  const [top, bottom] = [Math.min(...shapes.map((b) => b.y0)), Math.max(...shapes.map((b) => b.y1))];
  if (raised || bottom - top < 0.4) return [];
  const size = height(box) / (bottom - top);
  return [{ size, baseline: box.y1 - bottom * size }];
}

/** Satırın yazı boyu ve taban çizgisi; harflerin basılı yüksekliği bilinen yüksekliklerine bölünerek bulunur. */
function fit(samples: Sample[], line: Line): { size: number; baseline: number } {
  if (samples.length === 0) return { size: line.xHeight / 0.44, baseline: line.baseline };
  // Kısa satırda (denklem numarası gibi) satır ayırıcının taban çizgisi parantezlere kanabilir.
  return { size: median(samples.map((s) => s.size)), baseline: samples.length < 8 ? median(samples.map((s) => s.baseline)) : line.baseline };
}

/** Soldan sağa, aralarında boşluk bulunan mürekkep aralıkları. */
function spansOf(parts: Part[]): { x0: number; x1: number }[] {
  const spans: { x0: number; x1: number }[] = [];
  for (const p of [...parts].sort((a, b) => a.x0 - b.x0)) {
    const open = spans.at(-1);
    if (open && p.x0 <= open.x1) open.x1 = Math.max(open.x1, p.x1);
    else spans.push({ x0: p.x0, x1: p.x1 });
  }
  return spans;
}

/** Okunan harfleri kelimelere ayırır; kelime sınırı, iki harf arasındaki en geniş boşluktur. */
function wordsOf(chars: ReadChar[], parts: Part[], line: Line): Word[] {
  const x = line.xHeight;
  const spans = spansOf(parts);
  const gapBetween = (a: number, b: number) => {
    let best = { size: 0, at: (a + b) / 2 };
    for (let i = 1; i < spans.length; i++) {
      const [left, right] = [spans[i - 1]!.x1, spans[i]!.x0];
      const middle = (left + right) / 2;
      if (middle > a && middle < b && right - left > best.size) best = { size: right - left, at: middle };
    }
    return best;
  };
  const groups: { chars: ReadChar[]; from: number }[] = [];
  let spaced = true;
  let from = -Infinity;
  let before: ReadChar | null = null;
  for (const c of chars) {
    if (c.char.trim() === '') {
      spaced = true;
      continue;
    }
    if (before) {
      const between = gapBetween(before.x, c.x);
      // Model boşluğu atlasa da iki yana yaslı satırın boşluğu bellidir.
      if (spaced || between.size > 0.68 * x) from = between.at;
      else {
        groups.at(-1)!.chars.push(c);
        before = c;
        continue;
      }
    }
    groups.push({ chars: [c], from });
    spaced = false;
    before = c;
  }
  /** Sıkışık satırda model boşlukları atlar. Çok uzun kelimede harf araları iki kümeye ayrılıyorsa geniş olanlar boşluktur. */
  const spread = groups.flatMap((group) => {
    if (group.chars.length < 15) return [group];
    const gaps = group.chars.slice(1).map((c, i) => gapBetween(group.chars[i]!.x, c.x));
    const sizes = gaps.map((g) => g.size).sort((a, b) => a - b);
    let [jump, limit] = [0.1 * x, Infinity];
    for (let i = 1; i < sizes.length; i++) if (sizes[i]! > 0.3 * x && sizes[i]! - sizes[i - 1]! > jump) [jump, limit] = [sizes[i]! - sizes[i - 1]!, sizes[i]!];
    const out = [{ chars: [group.chars[0]!], from: group.from }];
    gaps.forEach((gap, i) => {
      if (gap.size >= limit) out.push({ chars: [], from: gap.at });
      out.at(-1)!.chars.push(group.chars[i + 1]!);
    });
    return out;
  });
  const words: Word[] = [];
  spread.forEach((group, i) => {
    const to = spread[i + 1]?.from ?? Infinity;
    const own = parts.filter((p) => centerX(p) >= group.from && centerX(p) < to);
    if (own.length === 0) return;
    words.push(...withRaised(group.chars, own, line));
  });
  return words;
}

const make = (chars: ReadChar[], parts: Part[], baseline: number, raised = false): Word => {
  const box = plain(parts.map((p): Box => p).reduce(union));
  return { text: textOf(chars, parts, baseline), parts, box, score: Math.min(...chars.map((c) => c.score)), raised, at: chars.map((c) => c.x) };
};

/** Parçanın nokta listesini taşımayan, yalın kutusu. */
const plain = ({ x0, y0, x1, y1 }: Box): Box => ({ x0, y0, x1, y1 });

/** Modelin başka dillerden karıştırdığı harfler; yalnızca emin olmadığında düzeltilir. */
const FOREIGN: Record<string, string> = { ł: 'l', ġ: 'ğ', ĝ: 'ğ', Î: 'İ', ţ: 'ş', ŧ: 't' };

function textOf(chars: ReadChar[], parts: Part[], baseline: number): string {
  const text = chars.map((c) => (c.score < 0.95 && FOREIGN[c.char]) || c.char);
  // Silik baskıda nokta ile virgül karışır; virgül hem uzundur hem çizginin altına iner.
  const end = text.at(-1)!;
  if (end === '.' || end === ',') {
    const mark = parts.reduce((a, b) => (b.x1 > a.x1 ? b : a));
    const [w, h] = [width(mark), height(mark)];
    if (h > 1.45 * w && mark.y1 > baseline + 0.3 * h && h < 4 * w) text[text.length - 1] = ',';
    else if (text.length === 1 && h < 1.2 * w) text[0] = '.';
  }
  const whole = text.join('');
  // Denklem numarasının kapanan parantezi atlanabiliyor; mürekkebi oradadır.
  if (/^\([\d.]+\w?$/.test(whole)) {
    const [first, last] = [parts.reduce((a, b) => (b.x0 < a.x0 ? b : a)), parts.reduce((a, b) => (b.x1 > a.x1 ? b : a))];
    if (first !== last && height(last) > 0.9 * height(first)) return `${whole})`;
  }
  return whole;
}

/** Kelimenin başındaki veya sonundaki dipnot numarasını ayırır. */
function withRaised(chars: ReadChar[], parts: Part[], line: Line): Word[] {
  const x = line.xHeight;
  const high = (p: Part) => p.y1 < line.baseline - 0.45 * x && height(p) > 0.5 * x;
  const isMark = (c: ReadChar) => {
    const own = parts.filter((p) => c.x > p.x0 - 2 && c.x < p.x1 + 2);
    return /[\d*†‡]/.test(c.char) && own.length > 0 && own.every(high);
  };
  let [from, to] = [0, chars.length];
  while (to > 0 && isMark(chars[to - 1]!)) to--;
  while (from < to && isMark(chars[from]!)) from++;
  const edge = (i: number) => (i === 0 ? -Infinity : i === chars.length ? Infinity : (chars[i - 1]!.x + chars[i]!.x) / 2);
  const cut = (a: number, b: number, raised: boolean) => {
    const own = parts.filter((p) => centerX(p) >= edge(a) && centerX(p) < edge(b));
    return a < b && own.length > 0 ? [make(chars.slice(a, b), own, line.baseline, raised)] : [];
  };
  return [...cut(0, from, true), ...cut(from, to, false), ...cut(to, chars.length, true)];
}

/** Aynı bölgenin satırları aynı boydadır; ölçümdeki küçük oynamalar giderilir. */
function evenSizes(lines: Line[], sizes: number[]): number[] {
  return lines.map((line, i) => {
    const mates = lines.flatMap((other, k) => (other.region && other.region === line.region && Math.abs(sizes[k]! / sizes[i]! - 1) < 0.18 ? Array<number>(Math.max(1, other.parts.length)).fill(sizes[k]!) : []));
    return mates.length > 0 ? median(mates) : sizes[i]!;
  });
}

const bodySize = (sizes: number[], lines: Line[]) => median(sizes.flatMap((s, i) => Array<number>(lines[i]!.parts.length).fill(s))) || 28;

/** Kalın basılmış kelimeler: kalem kalınlığı sayfanın olağan kalınlığından belirgin biçimde fazladır. */
function boldWords(texts: Text[], sizes: number[], lines: Line[], stride: number): Set<Word> {
  const all = texts.flatMap(({ words }, i) => words.filter((w) => w.text.length > 1).map((w) => ({ w, line: i, size: sizes[i]!, thick: thickness(w.parts, stride) })));
  const usual = median(all.map(({ thick }) => thick));
  const size = median(all.map((w) => w.size));
  // Mürekkebin yayılması boydan bağımsızdır: iki kat büyük yazı iki kat kalın görünmez.
  const rated = all.map((w) => ({ ...w, rate: w.thick / (usual * (0.5 + (0.5 * w.size) / size)) }));
  const found = new Set(rated.filter(({ w, rate }) => rate > (w.text.length > 2 ? 1.17 : 1.3)).map(({ w }) => w));
  // Başlık baştan sona aynı kalınlıktadır.
  lines.forEach(({ region }, i) => {
    const own = rated.filter((w) => w.line === i);
    if ((region?.label === 'paragraph_title' || region?.label === 'doc_title') && median(own.map((w) => w.rate)) > 1.1) for (const w of texts[i]!.words) found.add(w);
  });
  return found;
}

/** Kalem kalınlığı: mürekkebin alanı, kenarının yarısına bölünür. */
function thickness(parts: Part[], stride: number): number {
  let [inside, edge] = [0, 0];
  for (const { pixels } of parts) {
    const own = new Set(pixels);
    for (const p of pixels) {
      inside++;
      if (!own.has(p - 1) || !own.has(p + 1) || !own.has(p - stride) || !own.has(p + stride)) edge++;
    }
  }
  return (2 * inside) / Math.max(1, edge);
}

// ─── Renk ve artıklar ────────────────────────────────────────────────────────

/** Mürekkebin rengi; grimsi olan her şey siyahtır. */
function colorOf(page: Clean, parts: Part[]): string {
  const sum = [0, 0, 0];
  let n = 0;
  for (const { pixels } of parts) {
    for (const p of pixels) {
      if (page.gray.data[p]! > 150) continue;
      for (let c = 0; c < 3; c++) sum[c]! += page.color.data[p * 4 + c]!;
      n++;
    }
  }
  const mean = sum.map((v) => v / Math.max(1, n));
  if (n < 20 || Math.max(...mean) - Math.min(...mean) < 60) return '#000000';
  return `#${mean.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** İspat sonundaki boş kutu mu? */
function isSquare(parts: Part[], box: Box, size: number, stride: number): boolean {
  const [w, h] = [width(box), height(box)];
  if (Math.abs(Math.log(w / h)) > 0.2 || h < 0.35 * size || h > 1.1 * size || parts.length > 1) return false;
  const { pixels } = parts[0]!;
  // Kenarların dördü de dolu, ortası boş olmalı.
  const edge = 0.25 * Math.min(w, h);
  let inside = 0;
  const sides = [new Set<number>(), new Set<number>(), new Set<number>(), new Set<number>()];
  for (const p of pixels) {
    const [x, y] = [(p % stride) - box.x0, Math.floor(p / stride) - box.y0];
    if (x > edge && x < w - edge && y > edge && y < h - edge) inside++;
    if (x <= edge) sides[0]!.add(y);
    if (x >= w - edge - 1) sides[1]!.add(y);
    if (y <= edge) sides[2]!.add(x);
    if (y >= h - edge - 1) sides[3]!.add(x);
  }
  return inside < 0.03 * w * h && sides[0]!.size > 0.9 * h && sides[1]!.size > 0.9 * h && sides[2]!.size > 0.9 * w && sides[3]!.size > 0.9 * w;
}

/** Kutunun dört kenarı; PDF'lerde de dört ayrı çizgidir. */
function sidesOf({ x0, y0, x1, y1 }: Box, size: number): Box[] {
  const pen = 0.04 * size;
  return [
    { x0, y0, x1, y1: y0 + pen },
    { x0, y0: y1 - pen, x1, y1 },
    { x0, y0, x1: x0 + pen, y1 },
    { x0: x1 - pen, y0, x1, y1 },
  ];
}

/** Yakın duran artık parçaları tek resimde toplar. */
function clusters(parts: Part[]): Part[][] {
  const out: { parts: Part[]; box: Box }[] = [];
  for (const p of parts) {
    const near = out.filter(({ box }) => p.x0 < box.x1 + 12 && p.x1 > box.x0 - 12 && p.y0 < box.y1 + 12 && p.y1 > box.y0 - 12);
    const merged = { parts: [p, ...near.flatMap((c) => c.parts)], box: near.reduce<Box>((b, c) => union(b, c.box), p) };
    for (const c of near) out.splice(out.indexOf(c), 1);
    out.push(merged);
  }
  return out.map((c) => c.parts);
}

function cropColor(image: Color, box: Box): Color {
  const [x0, y0] = [Math.max(0, Math.floor(box.x0)), Math.max(0, Math.floor(box.y0))];
  const [w, h] = [Math.min(image.width, Math.ceil(box.x1)) - x0, Math.min(image.height, Math.ceil(box.y1)) - y0];
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(image.data.subarray(((y + y0) * image.width + x0) * 4, ((y + y0) * image.width + x0 + w) * 4), y * w * 4);
  return { width: w, height: h, data };
}

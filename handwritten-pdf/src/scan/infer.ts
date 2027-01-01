import type { Gray } from '../paper/image.ts';
import type { Box } from '../scene/geometry.ts';
import { crop, resize } from './image.ts';
import type { ModelName } from './models.ts';
import vocab from './vocab.json' with { type: 'json' };

export interface Tensor {
  type: 'float32' | 'int64' | 'bool';
  data: Float32Array | BigInt64Array | Uint8Array;
  dims: readonly number[];
}

/** Modeli çalıştıran taraf: sitede ayrı bir iş parçacığı, betiklerde Node. */
export type Run = (model: ModelName, feeds: Record<string, Tensor>) => Promise<Record<string, Tensor>>;

/** Sayfa okumanın modellere sorduğu dört soru. Her biri ayrı bir iş parçacığında yanıtlanabilir. */
export interface Reader {
  regions(page: Gray): Promise<Region[]>;
  formulas(page: Gray): Promise<Spot[]>;
  /** Bu ikisinde görüntü karşı tarafa devredilir; sorduktan sonra yeniden kullanılamaz. */
  line(image: Gray): Promise<ReadChar[]>;
  formula(image: Gray): Promise<ReadFormula>;
}

export const readerOf = (run: Run): Reader => ({
  regions: (page) => findRegions(run, page),
  formulas: (page) => findFormulas(run, page),
  line: (image) => readLine(run, image),
  formula: (image) => readFormula(run, image),
});

const floats = (data: Float32Array, ...dims: number[]): Tensor => ({ type: 'float32', data, dims });

/** Gri görüntüyü, modelin beklediği üç eş kanala çevirir. */
function planes(gray: ArrayLike<number>, scale: number, shift: number): Float32Array {
  const n = gray.length;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) out[i] = out[n + i] = out[2 * n + i] = gray[i]! * scale + shift;
  return out;
}

// ─── Bölgeler ────────────────────────────────────────────────────────────────

const LABELS = [
  'abstract', 'algorithm', 'aside_text', 'chart', 'content', 'display_formula', 'doc_title', 'figure_title', 'footer',
  'footer_image', 'footnote', 'formula_number', 'header', 'header_image', 'image', 'inline_formula', 'number',
  'paragraph_title', 'reference', 'reference_content', 'seal', 'table', 'text', 'vertical_text', 'vision_footnote',
] as const;
export type Label = (typeof LABELS)[number];

export interface Region {
  label: Label;
  score: number;
  box: Box;
}

const SIDE = 800;

export async function findRegions(run: Run, page: Gray): Promise<Region[]> {
  const image = planes(resize(page, SIDE, SIDE), 1 / 255, 0);
  const out = await run('regions', {
    im_shape: floats(Float32Array.of(SIDE, SIDE), 1, 2),
    image: floats(image, 1, 3, SIDE, SIDE),
    scale_factor: floats(Float32Array.of(SIDE / page.height, SIDE / page.width), 1, 2),
  });
  const rows = out['fetch_name_0']!;
  const size = rows.dims[1]!;
  const data = rows.data as Float32Array;
  const found: Region[] = [];
  for (let r = 0; r < rows.dims[0]!; r++) {
    const [label, score, ...corners] = data.subarray(r * size, (r + 1) * size);
    if (score! < 0.35 || !LABELS[label!]) continue;
    const xs = corners.filter((_, i) => i % 2 === 0);
    const ys = corners.filter((_, i) => i % 2 === 1);
    found.push({ label: LABELS[label!]!, score: score!, box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } });
  }
  return found;
}

// ─── Formüllerin yeri ────────────────────────────────────────────────────────

export interface Spot {
  box: Box;
  score: number;
  /** Kendi satırında duran formül. */
  display: boolean;
}

const LONG = 1024;

export async function findFormulas(run: Run, page: Gray): Promise<Spot[]> {
  const k = LONG / Math.max(page.width, page.height);
  const [w, h] = [Math.round(page.width * k), Math.round(page.height * k)];
  const [width, height] = [Math.ceil(w / 32) * 32, Math.ceil(h / 32) * 32];
  const small = resize(page, w, h);
  const board = new Float32Array(width * height).fill(114);
  for (let y = 0; y < h; y++) board.set(small.subarray(y * w, (y + 1) * w), y * width);
  const out = await run('formulas', { images: floats(planes(board, 1 / 255, 0), 1, 3, height, width) });
  const { data, dims } = out['output0']!;
  const n = dims[2]!;
  const at = (row: number, i: number) => (data as Float32Array)[row * n + i]!;
  const spots: Spot[] = [];
  for (let i = 0; i < n; i++) {
    const [inline, display] = [at(4, i), at(5, i)];
    const score = Math.max(inline, display);
    if (score < 0.25) continue;
    const [cx, cy, sx, sy] = [at(0, i) / k, at(1, i) / k, at(2, i) / k / 2, at(3, i) / k / 2];
    spots.push({ score, display: display > inline, box: { x0: cx - sx, y0: cy - sy, x1: cx + sx, y1: cy + sy } });
  }
  // Aynı formülü gösteren kutulardan en güvenilir olanı kalır.
  spots.sort((a, b) => b.score - a.score);
  const kept: Spot[] = [];
  for (const spot of spots) if (kept.every((other) => overlap(other.box, spot.box) < 0.45)) kept.push(spot);
  return kept;
}

const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
/** İki kutunun ortak alanı. */
export const common = (a: Box, b: Box) => area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
const overlap = (a: Box, b: Box) => common(a, b) / (area(a) + area(b) - common(a, b));
/** `inner` kutusunun ne kadarı `outer` içinde. */
export const within = (inner: Box, outer: Box) => common(inner, outer) / Math.max(1e-9, area(inner));

// ─── Düz yazı satırı ─────────────────────────────────────────────────────────

export interface ReadChar {
  char: string;
  /** Harfin ortası, görüntünün soldan kaçıncı noktası. */
  x: number;
  score: number;
}

const LETTERS = ['', ...vocab.letters, ' '];
const LINE = 48;

export async function readLine(run: Run, line: Gray): Promise<ReadChar[]> {
  const half = line.height >> 1;
  // Model, kenarına dayanmış kısa yazının içini atlar: (1.1) yerine () okur.
  const first = await readFramed(run, line, line.width < 3.2 * line.height ? half : 0, 0);
  const sure = (chars: ReadChar[]) => Math.min(...chars.map((c) => c.score));
  if (first.length > 0 && sure(first) > 0.6) return first;
  // Emin olunmayan satır biraz küçültülüp yeniden okunur.
  const second = await readFramed(run, line, half, line.height >> 3);
  return second.length > 0 && (first.length === 0 || sure(second) > sure(first)) ? second : first;
}

/** Satırı, çevresine verilen kadar boşluk ekleyerek okur. */
async function readFramed(run: Run, image: Gray, side: number, above: number): Promise<ReadChar[]> {
  const line = side + above > 0 ? crop(image, -side, -above, image.width + side, image.height + above) : image;
  const width = Math.max(48, Math.round((line.width * LINE) / line.height));
  const out = await run('letters', { x: floats(planes(resize(line, width, LINE), 1 / 127.5, -1), 1, 3, LINE, width) });
  const { data, dims } = Object.values(out)[0]!;
  const [, steps, classes] = dims as [number, number, number];
  const found: (ReadChar & { weight: number })[] = [];
  let last = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    for (let c = 1; c < classes; c++) if (data[t * classes + c]! > data[t * classes + best]!) best = c;
    const score = Number(data[t * classes + best]!);
    const x = ((t + 0.5) / steps) * line.width;
    if (best !== 0) {
      const open = found.at(-1);
      if (best === last && open) {
        open.x = (open.x * open.weight + x * score) / (open.weight + score);
        open.weight += score;
        open.score = Math.max(open.score, score);
      } else found.push({ char: LETTERS[best] ?? ' ', x, score, weight: score });
    }
    last = best;
  }
  return found.map(({ char, x, score }) => ({ char, x: x - side, score }));
}

// ─── Formül ──────────────────────────────────────────────────────────────────

export interface ReadFormula {
  latex: string;
  /** En kararsız parçanın güveni, 0-1. */
  score: number;
  /** Bitiş işareti gelmeden uzunluk sınırına dayandı. */
  cut: boolean;
}

const TOKENS = vocab.latex.split(' ');
const [START, END] = [TOKENS.indexOf('<s>'), TOKENS.indexOf('</s>')];
const VIEW = 384;
const MAX_TOKENS = 700;

export async function readFormula(run: Run, image: Gray): Promise<ReadFormula> {
  const tight = trim(image);
  const k = Math.min(VIEW / tight.width, VIEW / tight.height);
  const [w, h] = [Math.max(1, Math.round(tight.width * k)), Math.max(1, Math.round(tight.height * k))];
  const small = resize(tight, w, h, k < 1).map((v) => Math.min(255, Math.max(0, v)));
  const board = new Float32Array(VIEW * VIEW);
  const [left, top] = [(VIEW - w) >> 1, (VIEW - h) >> 1];
  for (let y = 0; y < h; y++) board.set(small.subarray(y * w, (y + 1) * w), (y + top) * VIEW + left);
  const seen = await run('encoder', { pixel_values: floats(planes(board, 1 / 255 / 0.1738, -0.7931 / 0.1738), 1, 3, VIEW, VIEW) });
  const hidden = Object.values(seen)[0]!;

  let memory: Record<string, Tensor> = {};
  for (let layer = 0; layer < 2; layer++) {
    for (const side of ['decoder', 'encoder']) for (const part of ['key', 'value']) memory[`past_key_values.${layer}.${side}.${part}`] = floats(new Float32Array(0), 1, 16, 0, 24);
  }
  const words: string[] = [];
  let score = 1;
  let token = START;
  for (let n = 0; n < MAX_TOKENS; n++) {
    const first = n === 0;
    const out = await run('decoder', {
      input_ids: { type: 'int64', data: BigInt64Array.of(BigInt(token)), dims: [1, 1] },
      encoder_hidden_states: hidden,
      use_cache_branch: { type: 'bool', data: Uint8Array.of(first ? 0 : 1), dims: [1] },
      ...memory,
    });
    const { data, dims } = out['logits']!;
    const size = dims.at(-1)!;
    const logits = (data as Float32Array).subarray(data.length - size);
    let best = 0;
    for (let i = 1; i < size; i++) if (logits[i]! > logits[best]!) best = i;
    let sum = 0;
    for (const v of logits) sum += Math.exp(v - logits[best]!);
    score = Math.min(score, 1 / sum);
    memory = Object.fromEntries(
      Object.entries(memory).map(([name, old]) => [name, name.includes('.encoder.') && !first ? old : out[name.replace('past_key_values', 'present')]!]),
    );
    if (best === END) return { latex: tidy(words), score, cut: false };
    words.push(TOKENS[best]!);
    token = best;
  }
  return { latex: tidy(words), score, cut: true };
}

const ACCENT = /^\\(hat|bar|vec|tilde|dot|ddot|acute|grave|breve|check|mathring|widehat|widetilde|overline)$/;

/** Bulanık görüntüde noktası seçilemeyen `i` ve `j`, üstünde işaret yoksa noktalıdır. */
const tidy = (words: string[]) =>
  words
    .map((word, i) => {
      if (word !== '\\imath' && word !== '\\jmath') return word;
      const before = words.slice(0, i).reverse().find((w) => w !== '{' && !w.startsWith('\\math'));
      return before && ACCENT.test(before) ? word : word[1]!;
    })
    .join(' ');

/** Çevresindeki boşluğu atar. */
function trim(image: Gray): Gray {
  let [x0, y0, x1, y1] = [image.width, image.height, 0, 0];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[y * image.width + x]! >= 200) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
    }
  }
  return x1 > x0 ? crop(image, x0, y0, x1, y1) : image;
}

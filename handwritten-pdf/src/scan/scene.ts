import { reader } from '../hand/alphabet.ts';
import { centerX, centerY, height, transformBox, multiply, width, type Box, type Matrix } from '../scene/geometry.ts';
import type { Glyph, Scene } from '../scene/merge.ts';
import type { Graphic } from '../scene/read.ts';
import { normalize } from '../symbols/normalize.ts';
import type { Piece, ReadPage } from './read.ts';
import { letterOf, typeset, type Typeset } from './tex.ts';

/** Okunan parçanın sayfaya yazılacak hâli. */
export interface Written {
  glyphs: Glyph[];
  rules: Box[];
  /** Okumanın yanlış olabileceğini gösteren bir işaret var. */
  doubt: boolean;
}

/** Hazır sette karşılığı olan semboller; olmayan, dış hattı da yoksa yazılamaz. */
const known = reader({});
export const writable = (g: Glyph) => g.sym !== null && (known(g.sym) !== null || g.outline.length > 0);

/** Parçayı basılı mürekkebin yerine dizer. Yazılamıyorsa null: sayfada taranmış hâli kalır. */
export function write(piece: Piece): Written | null {
  if (piece.verdict === 'image' || piece.value.trim() === '') return null;
  const made = piece.kind === 'word' ? writeWord(piece) : writeFormula(piece);
  return made && made.glyphs.length + made.rules.length > 0 && made.glyphs.every(writable) ? made : null;
}

/** Modelin güveni bunun altındaysa parça şüphelidir. */
const SURE = { word: 0.6, formula: 0.7 };

/** Boşluk mürekkepsizdir, yalnızca yer tutar. */
const SPACE = { box: { x0: 0, y0: 0, x1: 0, y1: 0 }, advance: 0.33, outline: [] };
const measured = (c: string) => (c.trim() === '' ? SPACE : letterOf(c));

/** Yazının ilk harfinin solundaki pay ve mürekkebinin genişliği, em. */
function inkWidth(chars: string[]): { first: number; natural: number } {
  const letters = chars.map(measured);
  const first = letters[0]!.box.x0;
  const last = letters.at(-1)!;
  return { first, natural: letters.reduce((sum, l) => sum + l.advance, 0) - first - (last.advance - last.box.x1) };
}

/** Yazıyı verilen yerden başlayarak harf harf dizer. `stretch`: harflerin enine ne kadar açılacağı. */
export function spell(chars: string[], [x, y]: [number, number], stretch: number, { size, bold, color }: Pick<Glyph, 'size' | 'bold' | 'color'>): Glyph[] {
  const unit = size * stretch;
  let pen = x;
  return chars.flatMap((c): Glyph[] => {
    const { box, advance, outline } = measured(c);
    const at = pen;
    pen += advance * unit;
    if (c.trim() === '') return [];
    const matrix: Matrix = [unit, 0, 0, size, at, y];
    const shape = outline.length ? [{ path: outline, matrix: multiply(matrix, [0.001, 0, 0, -0.001, 0, 0]) }] : [];
    return [
      {
        sym: normalize(c).sym, bold, math: false, origin: [at, y], box: transformBox(matrix, box), size,
        advance: advance * unit, angle: 0, color, font: '', code: c.codePointAt(0)!, outline: shape, raw: [],
      },
    ];
  });
}

function writeWord(piece: Piece): Written | null {
  const chars = [...piece.value.trim()];
  const { first, natural } = inkWidth(chars);
  // Kelime basılı mürekkebin bir ucundan öbürüne uzanır; harflerin payı basılı harf genişliği kadardır.
  const stretch = width(piece.box) / (natural * piece.size);
  const glyphs = spell(chars, [piece.box.x0 - first * piece.size * stretch, piece.baseline], stretch, piece);
  // Harf sayısı mürekkebin boyuna hiç uymuyorsa bir şey eksik veya fazla okunmuştur.
  const odd = chars.length > 2 ? stretch < 0.72 || stretch > 1.45 : width(piece.box) - natural * piece.size > 0.35 * piece.size;
  return { glyphs, rules: [], doubt: piece.score < SURE.word || odd };
}

function writeFormula(piece: Piece): Written | null {
  const [w, h] = [width(piece.box), height(piece.box)];
  /** Dizilen formülün boyutları taranmış olana ne kadar uyuyor? 0: aynı. */
  const misfit = (t: Typeset) => {
    const [sx, sy] = [w / (width(t.box) * piece.size), h / (height(t.box) * piece.size)];
    return Math.abs(Math.log(sx / sy)) + 0.5 * Math.abs(Math.log(sx));
  };
  // Satır içinde büyük yazılmış kesir de olur; basılıya en çok benzeyen dizgi seçilir.
  const options = [piece.display, !piece.display].map((d) => typeset(piece.value, d)).filter((t) => t !== null);
  if (options.length === 0) return null;
  const t = options.reduce((a, b) => (misfit(b) < misfit(a) - 0.05 ? b : a));
  const thin = height(t.box) < 0.25;
  let [sx, sy] = [w / width(t.box), h / height(t.box)];
  const ratio = sx / sy;
  const count = t.glyphs.length;
  const size = sx / piece.size;
  // Tek harfte italiklik ve font farkı oranı çok değiştirir; uzun formülde oran belirleyicidir.
  const off = Math.abs(Math.log(ratio)) > (count < 3 ? 0.6 : count < 6 ? 0.35 : 0.22) && !thin;
  const odd = size < 0.62 || size > 1.5;
  if (thin) sx = sy = Math.min(sx, 1.3 * piece.size);
  else if (ratio > 1.35) sx = sy * 1.35;
  else if (ratio < 1 / 1.35) sy = sx * 1.35;
  const left = centerX(piece.box) - centerX(t.box) * sx;
  let drop = centerY(piece.box) - centerY(t.box) * sy;
  // Satır içindeki formül, ölçümü az sapıyorsa satırın boyuna ve taban çizgisine oturur.
  if (!piece.display && !thin && Math.abs(Math.log(sy / piece.size)) < 0.2) {
    const seat = piece.baseline + piece.size * centerY(t.box) - centerY(piece.box);
    if (Math.abs(seat) < 0.25 * piece.size) [sy, drop] = [piece.size, piece.baseline];
  }
  const matrix: Matrix = [sx, 0, 0, sy, left, drop];
  const scale = Math.sqrt(sx * sy);
  const glyphs = t.glyphs.map((g): Glyph => {
    const moved: Glyph = {
      ...g,
      box: transformBox(matrix, g.box),
      origin: [matrix[0] * g.origin[0] + matrix[4], matrix[3] * g.origin[1] + matrix[5]],
      size: g.size * scale,
      advance: g.advance * sx,
      color: piece.color,
      outline: g.outline.map((o) => ({ path: o.path, matrix: multiply(matrix, o.matrix) })),
    };
    if (g.barFrom !== undefined) moved.barFrom = matrix[0] * g.barFrom + matrix[4];
    return moved;
  });
  return { glyphs, rules: t.rules.map((r) => transformBox(matrix, r)), doubt: piece.score < SURE.formula || off || odd };
}

/** Okunan sayfayı, el yazısına çevrilecek sahneye dönüştürür. `scale`: bir görüntü noktası kaç punto. */
export function sceneOf(page: ReadPage, written: Map<number, Written | null>, scale: number): Scene {
  const at: Matrix = [scale, 0, 0, scale, 0, 0];
  const glyphs: Glyph[] = [];
  const rules: Box[] = page.strokes.map((b) => transformBox(at, b));
  const graphics: Graphic[] = page.figures.map((p) => ({ box: transformBox(at, p.box), panel: false }));
  for (const piece of page.pieces) {
    if (piece.verdict === 'gone') continue;
    const made = written.get(piece.id);
    if (!made) {
      graphics.push({ box: transformBox(at, piece.box), panel: false });
      continue;
    }
    for (const g of made.glyphs) {
      const moved: Glyph = {
        ...g,
        box: transformBox(at, g.box),
        origin: [g.origin[0] * scale, g.origin[1] * scale],
        size: g.size * scale,
        advance: g.advance * scale,
        outline: g.outline.map((o) => ({ path: o.path, matrix: multiply(at, o.matrix) })),
        raw: [glyphs.length],
        ...(piece.kind === 'formula' && { unit: piece.id }),
      };
      if (g.barFrom !== undefined) moved.barFrom = g.barFrom * scale;
      glyphs.push(moved);
    }
    rules.push(...made.rules.map((r) => transformBox(at, r)));
  }
  const lines = rules.map((box) => ({ box, color: '#000000' }));
  return { width: page.width * scale, height: page.height * scale, glyphs, rules: lines, allRules: lines, graphics, total: glyphs.length, blank: 0 };
}

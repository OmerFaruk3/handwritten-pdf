import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFPageProxy } from '../pdf/open.ts';
import { findEncoding, type FontEncodings } from '../pdf/encodings.ts';
import { identifier, type FontFacts, type Identify } from '../symbols/identify.ts';
import { apply, Draw, height, IDENTITY, multiply, pathBox, transformBox, union, width, type Box, type Matrix } from './geometry.ts';

/** Sayfadaki tek bir karakterin çizimi. */
export interface Mark {
  /** Sembol kimliği; tanınamadıysa null. */
  sym: string | null;
  bold: boolean;
  /** Formül italiğiyle yazılmış harf. */
  math: boolean;
  /** Mürekkebin sayfadaki gerçek kutusu. */
  box: Box;
  /** Yazı boyu, punto. */
  size: number;
  color: string;
  font: string;
  code: number;
  /** Karakterin dış hattı ve onu sayfaya taşıyan dönüşüm. */
  outline: { path: ArrayLike<number>; matrix: Matrix }[];
  /** Sayfadaki kaçıncı karakter olduğu. Birleşen parçalar birden çok numara taşır. */
  raw: number[];
}

/** Kesir çizgisi, kök üst çizgisi, tablo çizgisi. */
export interface Rule {
  box: Box;
  color: string;
}

export interface RawScene {
  width: number;
  height: number;
  marks: Mark[];
  rules: Rule[];
  /** PDF'teki toplam karakter sayısı, boşluklar dahil. */
  total: number;
  /** Mürekkebi olmayan karakterler: boşluklar ve görünmez yazı. */
  blank: number;
}

interface PdfFont {
  name?: string;
  loadedName?: string;
  composite?: boolean;
  isType3Font?: boolean;
  vertical?: boolean;
  fontMatrix?: Matrix;
  widths?: Record<number, number>;
  charProcOperatorList?: Map<string, OperatorList>;
}

interface PdfGlyph {
  originalCharCode: number;
  fontChar: string;
  unicode: string;
  width: number;
  isSpace: boolean;
  vmetric?: [number, number, number];
  operatorListId?: string;
}

interface OperatorList {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<any>;
}

interface TextFont {
  id: string;
  pdf: PdfFont;
  matrix: Matrix;
  identify: Identify;
  /** Type3 fontta 1 birim yazı boyunun punto karşılığı; ötekilerde 1. */
  sizeFactor: number;
}

interface GraphicsState {
  ctm: Matrix;
  fill: string;
  stroke: string;
  lineWidth: number;
  font: TextFont | null;
  size: number;
  charSpacing: number;
  wordSpacing: number;
  hScale: number;
  leading: number;
  rise: number;
  mode: number;
  textMatrix: Matrix;
  x: number;
  y: number;
  lineX: number;
  lineY: number;
}

const FONT_MATRIX: Matrix = [0.001, 0, 0, 0.001, 0, 0];
const INVISIBLE = 3;
/** Bundan kalın dikdörtgen çizgi değil, renkli kutudur. */
const MAX_RULE = 3;

/** Sayfadaki karakterleri ve düz çizgileri, yerleri ve renkleriyle okur. */
export async function readScene(page: PDFPageProxy, encodings: FontEncodings = new Map()): Promise<RawScene> {
  const list = (await page.getOperatorList()) as OperatorList;
  const viewport = page.getViewport({ scale: 1 });
  const scene: RawScene = { width: viewport.width, height: viewport.height, marks: [], rules: [], total: 0, blank: 0 };
  const fonts = new Map<string, TextFont>();
  const boxes = new Map<string, { path: ArrayLike<number>; box: Box | null }>();

  function font(id: string): TextFont | null {
    const cached = fonts.get(id);
    if (cached) return cached;
    if (!page.commonObjs.has(id)) return null;
    const pdf = page.commonObjs.get(id) as PdfFont;
    const name = pdf.name ?? '';
    const widths = new Map(Object.entries(pdf.widths ?? {}).map(([code, w]) => [Number(code), w]));
    const facts: FontFacts = { name, composite: Boolean(pdf.composite), widths, differences: findEncoding(encodings, name, widths) };
    const matrix = pdf.fontMatrix ?? FONT_MATRIX;
    const identify = identifier(facts);
    const made: TextFont = { id, pdf, matrix, identify, sizeFactor: pdf.isType3Font ? identify.em * Math.abs(matrix[0]) : 1 };
    fonts.set(id, made);
    return made;
  }

  function outline(f: TextFont, glyph: PdfGlyph) {
    const key = `${f.id}_path_${glyph.fontChar}`;
    let entry = boxes.get(key);
    if (!entry) {
      const path: ArrayLike<number> = page.commonObjs.has(key) ? page.commonObjs.get(key).path : [];
      entry = { path, box: pathBox(path) };
      boxes.set(key, entry);
    }
    return entry;
  }

  function showText(s: GraphicsState, glyphs: (PdfGlyph | number | null)[]) {
    const f = s.font;
    if (!f) {
      const lost = glyphs.filter((g) => g !== null && typeof g === 'object').length;
      scene.total += lost;
      throw new Error(`Fontu okunamayan ${lost} karakter var`);
    }
    // pdf.js eksi yazı boyunu, artı boy ve ters yön olarak ele alır.
    const size = Math.abs(s.size);
    const direction = s.size < 0 ? -1 : 1;
    const scaleX = s.hScale * direction;
    const vertical = Boolean(f.pdf.vertical);
    const unit = size * f.matrix[0];
    const start = multiply(multiply(s.ctm, s.textMatrix), [1, 0, 0, 1, s.x, s.y + s.rise]);
    let pen = 0;

    for (const glyph of glyphs) {
      if (glyph === null) continue;
      if (typeof glyph === 'number') {
        pen += ((vertical ? 1 : -1) * glyph * size) / 1000;
        continue;
      }
      const raw = scene.total++;
      const spacing = (glyph.isSpace ? s.wordSpacing : 0) + s.charSpacing;
      let origin: [number, number] = [pen, 0];
      let advance = glyph.width * unit + spacing * direction;
      if (vertical && glyph.vmetric) {
        origin = [-glyph.vmetric[1] * unit, pen + glyph.vmetric[2] * unit];
        advance = -glyph.vmetric[0] * unit + spacing * direction;
      }
      pen += advance;

      const flip = direction; // eksi boy, harfi dikeyde de ters çevirir
      const matrix = multiply(start, [size * scaleX, 0, 0, size * flip, origin[0] * scaleX, origin[1]]);
      let box: Box | null = null;
      let shape: Mark['outline'] = [];
      if (f.pdf.isType3Font) {
        const proc = f.pdf.charProcOperatorList?.get(glyph.operatorListId ?? '');
        if (proc) ({ box, shape } = trace(proc, multiply(matrix, f.matrix)));
      } else {
        const entry = outline(f, glyph);
        shape = [{ path: entry.path, matrix }];
        box = entry.box && transformBox(matrix, entry.box);
      }
      const known = f.identify(glyph.originalCharCode, glyph.unicode);
      const inkless = known?.sym.trim() === '' || !box || (width(box) < 1e-3 && height(box) < 1e-3);
      if (inkless || s.mode === INVISIBLE) {
        scene.blank++;
        continue;
      }
      scene.marks.push({
        sym: known?.sym ?? null,
        bold: known?.bold ?? false,
        math: known?.math ?? false,
        box: box!,
        size: Math.hypot(matrix[2], matrix[3]) * f.sizeFactor,
        color: s.fill,
        font: f.pdf.name ?? '',
        code: glyph.originalCharCode,
        outline: shape,
        raw: [raw],
      });
    }
    if (vertical) s.y -= pen;
    else s.x += pen * scaleX;
  }

  /** Type3 karakteri küçük bir çizim programıdır; kapladığı alanı programı izleyerek buluruz. */
  function trace(proc: OperatorList, ctm: Matrix): { box: Box | null; shape: Mark['outline'] } {
    let box: Box | null = null;
    const shape: Mark['outline'] = [];
    const add = (b: Box) => (box = box ? union(box, b) : b);
    run(proc, { ...initial(), ctm }, {
      path: (s, op, path) => {
        const local = pathBox(path);
        if (!local || !isPainted(op)) return;
        if (FILLS.has(op)) shape.push({ path, matrix: s.ctm });
        const grow = isStroked(op) ? s.lineWidth / 2 : 0;
        add(transformBox(s.ctm, { x0: local.x0 - grow, y0: local.y0 - grow, x1: local.x1 + grow, y1: local.y1 + grow }));
      },
      image: (s) => add(transformBox(s.ctm, UNIT)),
    });
    return { box, shape };
  }

  run(list, { ...initial(), ctm: viewport.transform as unknown as Matrix }, {
    font,
    text: showText,
    path: (s, op, path) => {
      if (isPainted(op)) scene.rules.push(...rulesOf(path, s, op));
    },
    image: (s, solid) => {
      if (!solid) return;
      const box = transformBox(s.ctm, UNIT);
      if (Math.min(width(box), height(box)) <= MAX_RULE) scene.rules.push({ box, color: s.fill });
    },
  });
  return scene;
}

const UNIT: Box = { x0: 0, y0: 0, x1: 1, y1: 1 };

const initial = (): GraphicsState => ({
  ctm: IDENTITY,
  fill: '#000000',
  stroke: '#000000',
  lineWidth: 1,
  font: null,
  size: 0,
  charSpacing: 0,
  wordSpacing: 0,
  hScale: 1,
  leading: 0,
  rise: 0,
  mode: 0,
  textMatrix: IDENTITY,
  x: 0,
  y: 0,
  lineX: 0,
  lineY: 0,
});

interface Handlers {
  font?: (id: string) => TextFont | null;
  text?: (s: GraphicsState, glyphs: (PdfGlyph | number | null)[]) => void;
  path: (s: GraphicsState, op: number, path: ArrayLike<number>) => void;
  /** `solid`: tek renkli 1x1 maske. Eski dvips dosyaları çizgileri böyle yazar. */
  image: (s: GraphicsState, solid: boolean) => void;
}

/** pdf.js komut listesini, ekrana çizmeden, yalnızca konumları izleyerek yürütür. */
function run(list: OperatorList, s: GraphicsState, on: Handlers) {
  const stack: GraphicsState[] = [];
  const base = s.ctm;
  const push = () => stack.push({ ...s });
  const pop = () => {
    const saved = stack.pop();
    if (saved) Object.assign(s, saved);
  };
  const move = (x: number, y: number) => {
    s.x = s.lineX += x;
    s.y = s.lineY += y;
  };

  for (let i = 0; i < list.fnArray.length; i++) {
    const a = list.argsArray[i];
    switch (list.fnArray[i]) {
      case OPS.save:
        push();
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
      case OPS.endGroup:
      case OPS.endAnnotation:
        pop();
        break;
      case OPS.transform:
        s.ctm = multiply(s.ctm, a);
        break;
      case OPS.paintFormXObjectBegin:
        push();
        if (a[0]) s.ctm = multiply(s.ctm, a[0]);
        break;
      case OPS.beginGroup:
        // Dönüşümü, grubun içindeki paintFormXObjectBegin uygular.
        push();
        break;
      case OPS.beginAnnotation:
        // Notlar sayfa içeriğinin bıraktığı dönüşümden etkilenmez.
        push();
        s.ctm = multiply(multiply(base, a[2] ?? IDENTITY), a[3] ?? IDENTITY);
        break;
      case OPS.setGState:
        for (const [key, value] of a[0]) {
          if (key === 'LW') s.lineWidth = value;
          else if (key === 'Font') {
            s.font = on.font?.(value[0]) ?? null;
            s.size = value[1];
          }
        }
        break;
      case OPS.setLineWidth:
        s.lineWidth = a[0];
        break;
      case OPS.setFillRGBColor:
        s.fill = a[0];
        break;
      case OPS.setStrokeRGBColor:
        s.stroke = a[0];
        break;
      case OPS.beginText:
        s.textMatrix = IDENTITY;
        s.x = s.lineX = s.y = s.lineY = 0;
        break;
      case OPS.setCharSpacing:
        s.charSpacing = a[0];
        break;
      case OPS.setWordSpacing:
        s.wordSpacing = a[0];
        break;
      case OPS.setHScale:
        s.hScale = a[0] / 100;
        break;
      case OPS.setLeading:
        s.leading = -a[0];
        break;
      case OPS.setTextRise:
        s.rise = a[0];
        break;
      case OPS.setTextRenderingMode:
        s.mode = a[0];
        break;
      case OPS.setFont:
        s.font = on.font?.(a[0]) ?? null;
        s.size = a[1];
        break;
      case OPS.moveText:
        move(a[0], a[1]);
        break;
      case OPS.setLeadingMoveText:
        s.leading = a[1];
        move(a[0], a[1]);
        break;
      case OPS.setTextMatrix:
        s.textMatrix = a[0];
        s.x = s.lineX = s.y = s.lineY = 0;
        break;
      case OPS.nextLine:
        move(0, s.leading);
        break;
      case OPS.showText:
        on.text?.(s, a[0]);
        break;
      case OPS.constructPath:
        if (a[1]?.[0]) on.path(s, a[0], a[1][0]);
        break;
      case OPS.paintSolidColorImageMask:
        on.image(s, true);
        break;
      case OPS.paintImageMaskXObject:
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
        on.image(s, false);
        break;
    }
  }
}

const STROKES = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
const FILLS = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke, OPS.rawFillPath]);
const isStroked = (op: number) => STROKES.has(op);
const isPainted = (op: number) => STROKES.has(op) || FILLS.has(op);

/** Yoldaki yatay ve dikey düz çizgiler. Eğri veya eğik parça içeren yol şekildir, çizgi sayılmaz. */
function rulesOf(path: ArrayLike<number>, s: GraphicsState, op: number): Rule[] {
  const shapes: [number, number][][] = [];
  for (let i = 0; i < path.length; ) {
    const cmd = path[i++];
    if (cmd === Draw.Close) continue;
    if (cmd !== Draw.Move && cmd !== Draw.Line) return [];
    const point = apply(s.ctm, path[i]!, path[i + 1]!);
    i += 2;
    if (cmd === Draw.Move || shapes.length === 0) shapes.push([point]);
    else shapes.at(-1)!.push(point);
  }
  const rules: Rule[] = [];
  const straight = (a: number, b: number) => Math.abs(a - b) < 0.05;
  for (const points of shapes) {
    if (points.length < 2) continue;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const box: Box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    if (!FILLS.has(op)) {
      const half = (s.lineWidth * Math.sqrt(Math.abs(s.ctm[0] * s.ctm[3] - s.ctm[1] * s.ctm[2]))) / 2;
      if (straight(box.y0, box.y1)) rules.push({ box: { ...box, y0: box.y0 - half, y1: box.y1 + half }, color: s.stroke });
      else if (straight(box.x0, box.x1)) rules.push({ box: { ...box, x0: box.x0 - half, x1: box.x1 + half }, color: s.stroke });
      continue;
    }
    const isRectangle =
      (points.length === 4 || points.length === 5) &&
      points.every(([x, y]) => (straight(x, box.x0) || straight(x, box.x1)) && (straight(y, box.y0) || straight(y, box.y1)));
    if (isRectangle && Math.min(width(box), height(box)) <= MAX_RULE) rules.push({ box, color: s.fill });
  }
  return rules.filter((r) => Math.max(width(r.box), height(r.box)) > 0);
}

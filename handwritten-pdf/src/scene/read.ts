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
  /** Harfin taban çizgisindeki başlangıcı. */
  origin: [x: number, y: number];
  /** Sonraki harfin başlayacağı yere uzaklık, punto. Kelime boşluğu bununla ölçülür: italik `f` harfi komşusunun üstüne taşar. */
  advance: number;
  /** Yazı yönü, radyan. Yan yatmış yazıda sıfırdan farklıdır. */
  angle: number;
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
  /** PDF'te yoktur: karalanan kelimenin üstüne çekilen çizgi. */
  scribble?: true;
}

/** Basılı kalan şekil: resim, eğri, renkli kutu, grafik ekseni. `panel`: içine yazı konabilen düz dikdörtgen. */
export interface Graphic {
  box: Box;
  panel: boolean;
}

export interface RawScene {
  width: number;
  height: number;
  marks: Mark[];
  rules: Rule[];
  graphics: Graphic[];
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
  dashed: boolean;
  /** Çizimin sınırlandığı kutu. */
  clip: Box | null;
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
  const list = (await page.getOperatorList({ annotationMode: 0 })) as OperatorList; // Notlar ve form alanları olduğu gibi kalır.
  const viewport = page.getViewport({ scale: 1 });
  const scene: RawScene = { width: viewport.width, height: viewport.height, marks: [], rules: [], graphics: [], total: 0, blank: 0 };
  const fonts = new Map<string, TextFont>();
  const boxes = new Map<string, { path: ArrayLike<number>; box: Box | null }>();
  /** Eğri, eğik çizgi ve resimlerin kutuları: grafik ve şekillerin parçaları. */
  const shapes: Box[] = [];
  const keep = (box: Box, panel = false) => {
    if (box.x1 > box.x0 && box.y1 > box.y0) scene.graphics.push({ box, panel });
  };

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
        origin: [matrix[4], matrix[5]],
        advance: Math.abs(advance * scaleX) * Math.hypot(start[0], start[1]),
        angle: Math.abs(matrix[1]) < 1e-3 * Math.abs(matrix[0]) && matrix[0] > 0 ? 0 : Math.atan2(matrix[1], matrix[0]),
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
      if (!isPainted(op)) return;
      const rules = s.dashed && isStroked(op) ? [] : rulesOf(path, s, op).filter((r) => inside(r.box, s.clip));
      scene.rules.push(...rules);
      const local = pathBox(path);
      if (!local) return;
      const box = intersect(s.clip, transformBox(s.ctm, local));
      const shape = isShape(path, s.ctm);
      if (shape) shapes.push(box);
      // Beyaz dolgu görünmez; sayfa zemini ve yazı altlığı olarak kullanılır.
      const visible = isStroked(op) || s.fill !== '#ffffff';
      if (visible && rules.length < parts(path)) keep(grow(box, isStroked(op) ? 0.5 : 0), !shape);
    },
    shading: (s) => s.clip && keep(s.clip),
    image: (s, solid) => {
      const box = transformBox(s.ctm, UNIT);
      if (!solid) {
        shapes.push(intersect(s.clip, box));
        keep(shapes.at(-1)!);
        return;
      }
      if (Math.min(width(box), height(box)) <= MAX_RULE) scene.rules.push({ box, color: s.fill });
      else keep(intersect(s.clip, box), true);
    },
  });
  const rules = withoutFigures(scene.rules, shapes);
  const drawn = new Set(rules);
  for (const rule of scene.rules) if (!drawn.has(rule)) keep(rule.box);
  scene.rules = rules;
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
  dashed: false,
  clip: null,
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
  /** Kırpma alanını dolduran renk geçişi. */
  shading?: (s: GraphicsState) => void;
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
  let clipping = false;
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
          else if (key === 'D') s.dashed = value[0]?.length > 0;
          else if (key === 'Font') {
            s.font = on.font?.(value[0]) ?? null;
            s.size = value[1];
          }
        }
        break;
      case OPS.setLineWidth:
        s.lineWidth = a[0];
        break;
      case OPS.setDash:
        s.dashed = a[0]?.length > 0;
        break;
      case OPS.clip:
      case OPS.eoClip:
        clipping = true;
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
        if (a[1]?.[0]) {
          on.path(s, a[0], a[1][0]);
          const area = clipping && pathBox(a[1][0]);
          if (area) s.clip = intersect(s.clip, transformBox(s.ctm, area));
        }
        clipping = false;
        break;
      case OPS.shadingFill:
        on.shading?.(s);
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

const grow = (b: Box, by: number): Box => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by });
/** Yoldaki ayrı parça sayısı. */
function parts(path: ArrayLike<number>): number {
  let count = 0;
  for (let i = 0; i < path.length; ) {
    const op = path[i++];
    if (op === Draw.Move) count++;
    i += op === Draw.Close ? 0 : op === Draw.Curve ? 6 : op === Draw.Quadratic ? 4 : 2;
  }
  return count;
}

const intersect = (a: Box | null, b: Box): Box =>
  a ? { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) } : b;
/** Kırpılan çizgi (grafikte eksen dışına taşan doğru gibi) elle yeniden çizilmez, olduğu gibi kalır. */
const inside = (b: Box, clip: Box | null) => !clip || (b.x0 > clip.x0 - 1 && b.x1 < clip.x1 + 1 && b.y0 > clip.y0 - 1 && b.y1 < clip.y1 + 1);

const STROKES = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
const FILLS = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke, OPS.rawFillPath]);
const isStroked = (op: number) => STROKES.has(op);
const isPainted = (op: number) => STROKES.has(op) || FILLS.has(op);

/**
 * Grafik eksenleri gibi, bir şeklin parçası olan çizgileri ayıklar. Eğriler ve ok uçları basılı kaldığı
 * için eksen elle çizilirse onlardan kopar. Şekle değen çizgi ve ona değen öbür çizgiler şeklindir;
 * bütünüyle şeklin içinde duran çizgi değildir, çünkü çerçeve içindeki kesir de öyle durur.
 */
function withoutFigures(rules: Rule[], shapes: Box[]): Rule[] {
  const touches = (a: Box, b: Box) => a.x0 < b.x1 + 0.5 && a.x1 > b.x0 - 0.5 && a.y0 < b.y1 + 0.5 && a.y1 > b.y0 - 0.5;
  const within = (a: Box, b: Box) => a.x0 > b.x0 + 0.5 && a.x1 < b.x1 - 0.5 && a.y0 > b.y0 + 0.5 && a.y1 < b.y1 - 0.5;
  const left = new Set(rules);
  const queue = rules.filter((r) => shapes.some((s) => touches(r.box, s) && !within(r.box, s)));
  for (const rule of queue) left.delete(rule);
  for (let figure = queue.pop(); figure; figure = queue.pop()) {
    for (const rule of left) {
      if (!touches(rule.box, figure.box)) continue;
      left.delete(rule);
      queue.push(rule);
    }
  }
  return rules.filter((r) => left.has(r));
}

/** Yolda eğri veya eğik parça var mı? */
function isShape(path: ArrayLike<number>, ctm: Matrix): boolean {
  let [px, py] = [0, 0];
  for (let i = 0; i < path.length; ) {
    const cmd = path[i++];
    if (cmd === Draw.Close) continue;
    if (cmd !== Draw.Move && cmd !== Draw.Line) return true;
    const [x, y] = apply(ctm, path[i]!, path[i + 1]!);
    i += 2;
    if (cmd === Draw.Line && Math.abs(x - px) > 0.05 && Math.abs(y - py) > 0.05) return true;
    [px, py] = [x, y];
  }
  return false;
}

/** Yoldaki yatay ve dikey düz çizgiler. Eğri veya eğik parça içeren yol şekildir, çizgi sayılmaz. */
function rulesOf(path: ArrayLike<number>, s: GraphicsState, op: number): Rule[] {
  return straightLines(path, s.ctm, FILLS.has(op), s.lineWidth).map((box) => ({ box, color: FILLS.has(op) ? s.fill : s.stroke }));
}

export function straightLines(path: ArrayLike<number>, ctm: Matrix, filled: boolean, lineWidth: number): Box[] {
  const shapes: [number, number][][] = [];
  for (let i = 0; i < path.length; ) {
    const cmd = path[i++];
    if (cmd === Draw.Close) continue;
    if (cmd !== Draw.Move && cmd !== Draw.Line) return [];
    const point = apply(ctm, path[i]!, path[i + 1]!);
    i += 2;
    if (cmd === Draw.Move || shapes.length === 0) shapes.push([point]);
    else shapes.at(-1)!.push(point);
  }
  const rules: Box[] = [];
  const straight = (a: number, b: number) => Math.abs(a - b) < 0.05;
  for (const points of shapes) {
    if (points.length < 2) continue;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const box: Box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    if (!filled) {
      const half = (lineWidth * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]))) / 2;
      if (straight(box.y0, box.y1)) rules.push({ ...box, y0: box.y0 - half, y1: box.y1 + half });
      else if (straight(box.x0, box.x1)) rules.push({ ...box, x0: box.x0 - half, x1: box.x1 + half });
      continue;
    }
    const isRectangle =
      (points.length === 4 || points.length === 5) &&
      points.every(([x, y]) => (straight(x, box.x0) || straight(x, box.x1)) && (straight(y, box.y0) || straight(y, box.y1)));
    if (isRectangle && Math.min(width(box), height(box)) <= MAX_RULE) rules.push(box);
  }
  return rules.filter((r) => Math.max(width(r), height(r)) > 0);
}

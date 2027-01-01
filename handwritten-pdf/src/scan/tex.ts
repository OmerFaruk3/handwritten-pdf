import { MathJaxTexFont } from '@mathjax/mathjax-tex-font/js/svg.js';
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import { TeX } from '@mathjax/src/js/input/tex.js';
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js';
import '@mathjax/src/js/input/tex/base/BaseConfiguration.js';
import '@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import '@mathjax/src/js/input/tex/configmacros/ConfigMacrosConfiguration.js';
import '@mathjax/src/js/input/tex/textmacros/TextMacrosConfiguration.js';
import { mathjax } from '@mathjax/src/js/mathjax.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import { Draw, IDENTITY, multiply, pathBox, transformBox, union, type Box, type Matrix } from '../scene/geometry.ts';
import { columnSymbol, type Glyph } from '../scene/merge.ts';
import { normalize } from '../symbols/normalize.ts';
import { NOT } from '../symbols/pieces.ts';

/** LaTeX'ten dizilmiş formül. Birim em, başlangıç taban çizgisinin solu, y aşağı doğru artar. */
export interface Typeset {
  glyphs: Glyph[];
  /** Kesir ve üst çizgiler. */
  rules: Box[];
  /** Mürekkebin kutusu. */
  box: Box;
}

/** Modelin kullandığı ama MathJax'in tanımadığı komutlar. */
const MACROS: Record<string, string | [string, number]> = {
  Beta: '\\mathrm{B}', Chi: '\\mathrm{X}', Nu: '\\mathrm{N}', Zeta: '\\mathrm{Z}',
  O: 'Ø', o: 'ø', AE: 'Æ', ae: 'æ', aa: 'å', ss: 'ß', th: 'þ', i: '\\imath', j: '\\jmath',
  P: '¶', copyright: '©', pounds: '£', textregistered: '®', dag: '\\dagger', ddag: '\\ddagger',
  degree: '{}^{\\circ}', textdegree: '{}^{\\circ}', infin: '\\infty', empty: '\\emptyset', mathellipsis: '\\ldots',
  larr: '\\leftarrow', rarr: '\\rightarrow', harr: '\\leftrightarrow', darr: '\\downarrow',
  Larr: '\\Leftarrow', Rarr: '\\Rightarrow', Harr: '\\Leftrightarrow', Darr: '\\Downarrow',
  coloneq: '\\mathrel{:=}', coloneqq: '\\mathrel{:=}', mod: '\\mathbin{\\mathrm{mod}}', rq: "'",
  textbackslash: '\\backslash', textbar: '|', textemdash: '\\text{—}', textgreater: '>', textless: '<', textquoteright: "'", textunderscore: '\\_',
  H: ['\\acute{#1}', 1], emph: ['\\mathit{#1}', 1], textmd: ['\\text{#1}', 1], textcircled: ['\\bigcirc\\kern-0.8em{#1}\\kern0.3em', 1],
  underbar: ['\\underline{#1}', 1], widecheck: ['\\check{#1}', 1], xlongequal: ['\\mathrel{\\overset{#1}{=}}', 1],
  overrightharpoon: ['\\overset{\\rightharpoonup}{#1}', 1], bm: ['\\boldsymbol{#1}', 1],
};

interface Node {
  kind: string;
  attributes?: Record<string, string>;
  children?: Node[];
  value?: string;
}

const typesetter = lazy(() => {
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  // Satır sonu bölmesi açıkken satır içi formül her `+`, `=` işaretinde ayrı bir çizime ayrılır.
  const output = new SVG({ fontCache: 'none', fontData: MathJaxTexFont, linebreaks: { inline: false } });
  const input = new TeX({
    packages: ['base', 'ams', 'boldsymbol', 'configmacros', 'textmacros'],
    macros: MACROS,
    formatError: (_: unknown, error: Error) => {
      throw error;
    },
  });
  const page = mathjax.document('', { InputJax: input, OutputJax: output });
  return { convert: (latex: string, display: boolean) => page.convert(latex, { display }) as unknown as Node, output };
});

function lazy<T>(make: () => T): () => T {
  let made: { value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

/** LaTeX'i dizer. Yazımı bozuksa veya mürekkebi yoksa null. */
export function typeset(latex: string, display: boolean): Typeset | null {
  let root: Node;
  try {
    root = typesetter().convert(latex, display);
  } catch {
    return null;
  }
  const out: Collected = { glyphs: [], rules: [] };
  const svg = find(root, 'svg');
  if (!svg) return null;
  for (const child of svg.children ?? []) walk(child, [0.001, 0, 0, 0.001, 0, 0], '', out);
  const glyphs = joinNot(out.glyphs);
  const boxes = [...glyphs.map((g) => g.box), ...out.rules];
  return boxes.length > 0 ? { glyphs, rules: out.rules, box: boxes.reduce(union) } : null;
}

/** Modelin her parçayı ayırarak yazdığı LaTeX'i insanın yazacağı hâle getirir: `x _ { 0 }` → `x_{0}`. */
export function neat(latex: string): string {
  const words = latex.split(/\s+/).filter((w) => w !== '');
  let out = '';
  let depth = 0;
  /** `\\text{…}` gibi, içindeki boşluğu yazıya ait olan grupların derinliği. */
  const texts: number[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (word === '{' && /\\(text\w*|mathrm|operatorname)\*?$/.test(out)) texts.push(depth);
    if (word === '{') depth++;
    if (word === '}' && texts.at(-1) === --depth) texts.pop();
    if (word === '~' && texts.length === 0) {
      let run = 1;
      while (words[i + 1] === '~') [run, i] = [run + 1, i + 1];
      // Boşluk kalkınca alt simge öncekine yapışıp ikinci alt simge olmasın.
      if (/^[_^]$/.test(words[i + 1] ?? '')) out += '{}';
      else if (run >= 3) out += '\\quad';
      continue;
    }
    const part = word === '\\rarr' ? '\\to' : word === '\\larr' ? '\\gets' : word;
    out += (/\\[a-zA-Z]+$/.test(out) && /^[a-zA-Z]/.test(part) ? ' ' : /^(=|<|>|\+|\\(to|leq?|geq?|neq?|in|approx|equiv|sim|subset|gets))$/.test(part) ? ' ' : '') + part;
    if (/^(=|<|>|\+)$/.test(part) || (part === '\\\\')) out += ' ';
  }
  return out.replace(/([_^{(]) (?=\+)/g, '$1').replace(/ +/g, ' ').trim();
}

interface Font {
  getChar(variant: string, code: number): [number, number, number, { p?: string }?] | undefined;
}
const fontOf = () => (typesetter().output as unknown as { font: Font }).font;

const SCRIPT: Record<string, string> = { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ' };

/** MathJax `\mathcal` harflerini düz harf koduyla yazar; hangisi olduklarını çizim yolları söyler. */
const calligraphic = lazy(() => {
  const found = new Map<string, { char: string; bold: boolean }>();
  for (const bold of [false, true]) {
    for (let i = 0; i < 26; i++) {
      const letter = String.fromCharCode(65 + i);
      const path = fontOf().getChar(bold ? '-tex-bold-calligraphic' : '-tex-calligraphic', 65 + i)?.[3]?.p;
      if (path) found.set(`M${path}Z`, { char: SCRIPT[letter] ?? String.fromCodePoint(0x1d49c + i), bold });
    }
  }
  return found;
});

interface Collected {
  glyphs: Glyph[];
  rules: Box[];
}

const find = (node: Node, kind: string): Node | null =>
  node.kind === kind ? node : ((node.children ?? []).reduce<Node | null>((found, c) => found ?? find(c, kind), null));

function walk(node: Node, parent: Matrix, owner: string, out: Collected) {
  const { kind, attributes: a = {}, children = [] } = node;
  const m = multiply(parent, readTransform(a['transform']));
  const role = a['data-mml-node'] ?? owner;
  if (kind === 'path' && a['data-c']) {
    const path = readPath(a['d'] ?? '');
    const box = pathBox(path);
    const script = calligraphic().get(a['d'] ?? '');
    if (box) out.glyphs.push({ ...glyph(script?.char ?? String.fromCodePoint(parseInt(a['data-c'], 16)), m, box, path), ...(script?.bold && { bold: true }) });
  } else if (kind === 'text') {
    // Fontta olmayan karakter: yeri bellidir, dış hattı yoktur.
    const text = children.map((c) => c.value ?? '').join('');
    const scale = Number.parseFloat(a['font-size'] ?? '1000') / 1000;
    const shape: Box = { x0: 40 * scale, y0: 0, x1: 600 * scale, y1: 690 * scale };
    if (text.trim()) out.glyphs.push(glyph(text, multiply(m, [1, 0, 0, -1, 0, 0]), shape, []));
  } else if (kind === 'rect') {
    out.rules.push(...readRect(a, m));
  } else if (kind === 'g' && a['data-mml-node'] === 'mo' && children.some((c) => c.kind === 'svg')) {
    assemble(children, m, out);
  } else if (role === 'msqrt' || role === 'mroot') {
    const inner: Collected = { glyphs: [], rules: [] };
    for (const child of children) if (child.kind !== 'rect') walk(child, m, '', inner);
    const bar = children.filter((c) => c.kind === 'rect').flatMap((c) => readRect(c.attributes!, multiply(m, readTransform(c.attributes!['transform']))))[0];
    // Kökün kendisi, üst çizginin başladığı yerde biten işarettir; içinde başka kök de olabilir.
    const sign = bar && inner.glyphs.filter((g) => g.sym === '√').sort((p, q) => Math.abs(p.box.x1 - bar.x0) - Math.abs(q.box.x1 - bar.x0))[0];
    if (bar && sign) Object.assign(sign, { barFrom: bar.x0, box: union(sign.box, bar) });
    else if (bar) inner.rules.push(bar);
    out.glyphs.push(...inner.glyphs);
    out.rules.push(...inner.rules);
  } else {
    const before = out.glyphs.length;
    for (const child of children) walk(child, m, role, out);
    // `\mathrm{lim}` gibi tek parça yazılan harflerde her harfin yeri, bir öncekinin genişliğini verir.
    if (kind === 'g' && (role === 'mi' || role === 'mtext' || role === 'mo')) {
      for (let i = before + 1; i < out.glyphs.length; i++) out.glyphs[i - 1]!.advance = out.glyphs[i]!.origin[0] - out.glyphs[i - 1]!.origin[0];
    }
  }
}

function glyph(char: string, m: Matrix, shape: Box, path: number[]): Glyph {
  const { sym, bold, math } = char.length > 2 ? { sym: char, bold: false, math: false } : normalize(char);
  const box = transformBox(m, shape);
  const size = 1000 * Math.hypot(m[2], m[3]);
  return {
    sym, bold, math, box, size,
    origin: [m[4], m[5]],
    advance: box.x1 - m[4] + 0.04 * size,
    angle: 0,
    color: '#000000',
    font: 'LaTeX',
    code: char.codePointAt(0)!,
    outline: path.length ? [{ path, matrix: m }] : [],
    raw: [],
  };
}

// ─── Parçalardan kurulan uzun semboller ──────────────────────────────────────

function assembled(codes: number[]): string | null {
  const [a, b] = codes;
  if (codes.includes(0x23b7)) return '√';
  if (a === 0xe150) return '⏞';
  if (a === 0xe152) return '⏟';
  if (a === 0x2194) return b === 0x2192 ? '↔' : '←';
  if (a === 0x2192) return '→';
  if (a === 0x2191) return b === 0x2193 ? '↕' : '↑';
  if (a === 0x2193) return '↓';
  if (a === 0x21d1) return b === 0x21d3 ? '⇕' : '⇑';
  if (a === 0x21d3) return '⇓';
  if (a === 0x2225 || a === 0x2016) return '∥';
  if (a === 0x2223) return '|';
  return columnSymbol(codes.map((c) => String.fromCodePoint(c)));
}

/** Uzun parantez, kök ve ok: parçaların hepsi tek semboldür. */
function assemble(children: Node[], m: Matrix, out: Collected) {
  const codes: number[] = [];
  const outline: Glyph['outline'] = [];
  const boxes: Box[] = [];
  const visit = (node: Node, at: Matrix, clip: Box | null = null) => {
    const a = node.attributes ?? {};
    if (node.kind === 'svg') {
      // Uzayan orta parça bu pencereyle kırpılır.
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => Number(a[k] ?? 0)) as [number, number, number, number];
      const [vx, vy] = (a['viewBox'] ?? '0 0').split(' ').map(Number) as [number, number];
      const view = transformBox(at, { x0: x, y0: y, x1: x + w, y1: y + h });
      for (const c of node.children ?? []) visit(c, multiply(at, [1, 0, 0, 1, x - vx, y - vy]), view);
      return;
    }
    const own = multiply(at, readTransform(a['transform']));
    if (node.kind === 'path') {
      codes.push(parseInt(a['data-c'] ?? '0', 16));
      const path = readPath(a['d'] ?? '');
      const full = pathBox(path);
      if (full) {
        const box = transformBox(own, full);
        const seen = clip ? { x0: Math.max(box.x0, clip.x0), y0: Math.max(box.y0, clip.y0), x1: Math.min(box.x1, clip.x1), y1: Math.min(box.y1, clip.y1) } : box;
        boxes.push(seen);
        // Kırpılan parça düz bir çubuktur; görünen kısmı dikdörtgen olarak yazılır.
        if (clip) outline.push({ path: [Draw.Move, seen.x0, seen.y0, Draw.Line, seen.x1, seen.y0, Draw.Line, seen.x1, seen.y1, Draw.Line, seen.x0, seen.y1, Draw.Close], matrix: IDENTITY });
        else outline.push({ path, matrix: own });
      }
    }
    for (const c of node.children ?? []) visit(c, own, clip);
  };
  for (const c of children) visit(c, m);
  if (boxes.length === 0) return;
  const box = boxes.reduce(union);
  // `\overline` ve `\underline` kısa çizgiden uzatılır; PDF'teki gibi düz çizgi sayılır.
  if (codes.every((c) => c === 0x2013 || c === 0xaf || c === 0x2212)) {
    const middle = (box.y0 + box.y1) / 2;
    const half = 0.02 * 1000 * Math.hypot(m[2], m[3]);
    out.rules.push({ ...box, y0: middle - half, y1: middle + half });
    return;
  }
  const made = glyph(' ', m, { x0: 0, y0: 0, x1: 1, y1: 1 }, []);
  out.glyphs.push({ ...made, sym: assembled(codes), code: codes[0] ?? 0, box, outline, advance: box.x1 - made.origin[0] });
}

/** Ayrı çizilen olumsuzluk çizgisini altındaki sembole katar. */
function joinNot(glyphs: Glyph[]): Glyph[] {
  const out: Glyph[] = [];
  for (const g of glyphs) {
    const before = out.at(-1);
    if (g.sym === NOT && before?.sym) {
      out[out.length - 1] = { ...before, sym: (before.sym + NOT).normalize('NFC'), box: union(before.box, g.box), outline: [...before.outline, ...g.outline] };
    } else if (before?.sym === NOT && g.sym) {
      out[out.length - 1] = { ...g, sym: (g.sym + NOT).normalize('NFC'), box: union(before.box, g.box), outline: [...before.outline, ...g.outline] };
    } else out.push(g);
  }
  return out;
}

// ─── SVG okuma ───────────────────────────────────────────────────────────────

function readTransform(text: string | undefined): Matrix {
  let m: Matrix = IDENTITY;
  for (const [, name, args] of (text ?? '').matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [a = 0, b] = args!.split(/[\s,]+/).filter(Boolean).map(Number);
    if (name === 'translate') m = multiply(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (name === 'scale') m = multiply(m, [a, 0, 0, b ?? a, 0, 0]);
  }
  return m;
}

/** Dolu dikdörtgen tek çizgidir; `\boxed` çerçevesi dört çizgi. */
function readRect(a: Record<string, string>, m: Matrix): Box[] {
  const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => Number(a[k] ?? 0)) as [number, number, number, number];
  const sides: Box[] =
    a['fill'] === 'none' || Math.min(w, h) > 200
      ? [
          { x0: x, y0: y, x1: x + w, y1: y + 40 },
          { x0: x, y0: y + h - 40, x1: x + w, y1: y + h },
          { x0: x, y0: y, x1: x + 40, y1: y + h },
          { x0: x + w - 40, y0: y, x1: x + w, y1: y + h },
        ]
      : [{ x0: x, y0: y, x1: x + w, y1: y + h }];
  return sides.map((b) => transformBox(m, b));
}

const paths = new Map<string, number[]>();

/** SVG yolunu pdf.js'in yol biçimine çevirir. MathJax yalnızca büyük harfli (mutlak) komutlar üretir. */
function readPath(d: string): number[] {
  const known = paths.get(d);
  if (known) return known;
  const out: number[] = [];
  let [x, y, cx, cy] = [0, 0, 0, 0];
  let last = '';
  for (const [, cmd, args] of d.matchAll(/([A-Z])([^A-Z]*)/g)) {
    const n = (args!.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
    if (cmd === 'Z') out.push(Draw.Close);
    const count = { M: 2, L: 2, H: 1, V: 1, Q: 4, T: 2, C: 6 }[cmd!] ?? 0;
    for (let i = 0; count > 0 && i + count <= n.length; i += count) {
      if (cmd === 'M' || cmd === 'L') {
        [x, y] = [n[i]!, n[i + 1]!];
        out.push(cmd === 'M' && i === 0 ? Draw.Move : Draw.Line, x, y);
      } else if (cmd === 'H' || cmd === 'V') {
        if (cmd === 'H') x = n[i]!;
        else y = n[i]!;
        out.push(Draw.Line, x, y);
      } else if (cmd === 'C') {
        [x, y] = [n[i + 4]!, n[i + 5]!];
        out.push(Draw.Curve, ...n.slice(i, i + 6));
      } else {
        // `T`: kontrol noktası bir öncekinin aynadaki yansımasıdır.
        if (cmd === 'Q') [cx, cy] = [n[i]!, n[i + 1]!];
        else [cx, cy] = last === 'Q' || last === 'T' ? [2 * x - cx, 2 * y - cy] : [x, y];
        [x, y] = cmd === 'Q' ? [n[i + 2]!, n[i + 3]!] : [n[i]!, n[i + 1]!];
        out.push(Draw.Quadratic, cx, cy, x, y);
      }
      last = cmd!;
    }
  }
  paths.set(d, out);
  return out;
}

// ─── Düz yazı harfleri ───────────────────────────────────────────────────────

/** Bir harfin em'e göre kutusu ve genişliği. */
export interface Letter {
  box: Box;
  advance: number;
  outline: number[];
}

const letters = new Map<string, Letter>();
const BELOW = /[\u0323-\u0331]/;

/** Basılı harfin ölçüleri; satırdaki kelimelerin içini dizmek ve yazı boyunu bulmak için. */
export function letterOf(char: string): Letter {
  const known = letters.get(char);
  if (known) return known;
  const made = measureLetter(char);
  letters.set(char, made);
  return made;
}

function measureLetter(char: string): Letter {
  const data = char.length <= 2 ? fontOf().getChar('normal', char.codePointAt(0)!) : undefined;
  if (data?.[3]?.p) {
    const path = readPath(`M${data[3].p}Z`);
    const box = pathBox(path);
    if (box) return { box: transformBox([0.001, 0, 0, -0.001, 0, 0], box), advance: data[2], outline: path };
  }
  const [base, ...marks] = [...char.normalize('NFD')];
  if (marks.length > 0 && base) {
    const from = letterOf(base === 'i' ? 'ı' : base);
    const box = { ...from.box };
    for (const mark of marks) {
      if (BELOW.test(mark)) box.y1 += 0.2;
      else box.y0 -= 0.24;
    }
    return { box, advance: from.advance, outline: [] };
  }
  return { box: { x0: 0.04, y0: -0.68, x1: 0.52, y1: 0 }, advance: 0.56, outline: [] };
}

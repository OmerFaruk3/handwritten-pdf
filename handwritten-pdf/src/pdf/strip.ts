import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream, type PDFObject, type PDFPage } from '@cantoo/pdf-lib';
import { Draw, IDENTITY, multiply, transformBox, type Box, type Matrix } from '../scene/geometry.ts';
import { straightLines } from '../scene/read.ts';

const name = (key: string) => PDFName.of(key);

/** Sayfanın görünen dönüşümü ve elle yeniden çizilecek düz çizgileri. */
export interface PageLines {
  transform: Matrix;
  lines: Box[];
}

export interface Stripped {
  /** Yazısı ve düz çizgileri silinmiş PDF. Resimler, grafikler ve bağlantılar yerinde durur. */
  data: Uint8Array;
  /** Her sayfada silinen çizgilerin `lines` içindeki sıraları. Silinemeyen çizgi yeniden çizilmemeli. */
  removed: Set<number>[];
}

/** PDF'teki yazıyı içerikten siler; üstünü örtmez, eski metin dosyada kalmaz. */
export async function stripText(data: Uint8Array, pages: PageLines[]): Promise<Stripped> {
  const doc = await PDFDocument.load(data, { updateMetadata: false, password: '' });
  const removed = doc.getPages().map((page, i) => stripPage(doc, page, pages[i]!));
  // Yapı ağacı eski metnin kopyasını taşıyabilir.
  for (const key of ['StructTreeRoot', 'MarkInfo']) doc.catalog.delete(name(key));
  dropUnused(doc);
  return { data: await doc.save({ addDefaultPage: false, updateFieldAppearances: false }), removed };
}

function stripPage(doc: PDFDocument, page: PDFPage, { transform, lines }: PageLines): Set<number> {
  const removed = new Set<number>();
  const resources = page.node.Resources() ?? doc.context.obj({});
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((_, i) => contents.lookup(i)) : [contents];
  const bytes = join(streams.map(decode));
  const erase = (box: Box) => {
    const i = lines.findIndex((l) => near(l, box));
    if (i >= 0) removed.add(i);
    return i >= 0;
  };
  const body = stripContent(doc, bytes, resources, transform, erase, 0);
  page.node.set(name('Resources'), body.resources);
  // Baştaki q ve sondaki Q, sayfanın bıraktığı ayarların el yazısını etkilemesini önler.
  const stream = doc.context.flateStream(join([ascii('q\n'), body.bytes, ascii('\n' + 'Q '.repeat(1 + body.open) + '\n')]));
  page.node.set(name('Contents'), doc.context.register(stream));
  page.node.delete(name('StructParents'));
  hideLinkBorders(doc, page);
  return removed;
}

/** Atıfların çevresindeki renkli kutular el yazısının üstüne biner. Kutu gizlenir, bağlantı çalışmayı sürdürür. */
function hideLinkBorders(doc: PDFDocument, page: PDFPage) {
  const notes = page.node.Annots();
  for (let i = 0; notes && i < notes.size(); i++) {
    const note = notes.lookup(i);
    if (!(note instanceof PDFDict) || note.lookup(name('Subtype')) !== name('Link')) continue;
    note.delete(name('BS'));
    note.set(name('Border'), doc.context.obj([0, 0, 0]));
  }
}

const near = (a: Box, b: Box) =>
  Math.abs(a.x0 - b.x0) < 0.06 && Math.abs(a.x1 - b.x1) < 0.06 && Math.abs(a.y0 - b.y0) < 0.06 && Math.abs(a.y1 - b.y1) < 0.06;

const TEXT = new Set(['BT', 'ET', 'Tj', 'TJ', "'", '"', 'Td', 'TD', 'Tm', 'T*', 'Tf', 'Tc', 'Tw', 'Tz', 'TL', 'Tr', 'Ts']);
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);

interface Body {
  bytes: Uint8Array;
  resources: PDFDict;
  /** Kapatılmamış `q` sayısı. */
  open: number;
}

/** İçerik komutlarını tek tek okur; yazı komutlarını ve elle çizilecek çizgileri atlar, gerisini olduğu gibi kopyalar. */
function stripContent(doc: PDFDocument, bytes: Uint8Array, source: PDFDict, base: Matrix, erase: (box: Box) => boolean, depth: number): Body {
  const resources = source.clone(doc.context);
  resources.delete(name('Font'));
  const forms = source.lookup(name('XObject'));
  const xobjects = forms instanceof PDFDict ? forms.clone(doc.context) : null;
  if (xobjects) resources.set(name('XObject'), xobjects);
  const done = new Set<string>();

  /** Kopyalanacak aralıklar. */
  const kept: [number, number][] = [];
  let skipped = true;
  let ctm = base;
  let lineWidth = 1;
  const stack: [Matrix, number][] = [];
  let path: number[] = [];
  let shapes = 0;
  let pathStart = -1;
  let plain = true;
  let clip = false;
  /** Yazıyla birlikte metin kopyası taşıyan işaretler (`/Span <</ActualText …>> BDC`) atılır, katman işaretleri kalır. */
  const marked: boolean[] = [];

  const copy = (from: number, to: number) => {
    if (skipped) kept.push([from, to]);
    else kept.at(-1)![1] = to;
    skipped = false;
  };
  const skip = () => (skipped = true);

  for (const { op, start, end, numbers, names, image } of operations(bytes)) {
    if (TEXT.has(op) || op === 'MP' || op === 'DP') {
      skip();
      continue;
    }
    if (op === 'BMC' || op === 'BDC' || op === 'EMC') {
      const layer = op === 'EMC' ? marked.pop() : names[0] === 'OC';
      if (op !== 'EMC') marked.push(Boolean(layer));
      if (layer) copy(start, end);
      else skip();
      continue;
    }

    if (op === 'q') stack.push([ctm, lineWidth]);
    else if (op === 'Q') [ctm, lineWidth] = stack.pop() ?? [ctm, lineWidth];
    else if (op === 'cm') ctm = multiply(ctm, numbers.slice(-6) as unknown as Matrix);
    else if (op === 'w') lineWidth = numbers.at(-1) ?? 1;

    if ('mlcvyh'.includes(op) || op === 're' || op === 'W' || op === 'W*') {
      if (pathStart < 0) pathStart = start;
      const n = numbers;
      if (op === 'm' || op === 're') shapes++;
      if (op === 'm') path.push(Draw.Move, n[0]!, n[1]!);
      else if (op === 'l') path.push(Draw.Line, n[0]!, n[1]!);
      else if (op === 'h') path.push(Draw.Close);
      else if (op === 're') {
        const [x, y, w, h] = n as [number, number, number, number];
        path.push(Draw.Move, x, y, Draw.Line, x + w, y, Draw.Line, x + w, y + h, Draw.Line, x, y + h, Draw.Close);
      } else if (op === 'W' || op === 'W*') clip = true;
      else plain = false;
      continue;
    }
    if (PAINT.has(op) || op === 'n') {
      let gone = false;
      if (op !== 'n' && plain && !clip) {
        const boxes = straightLines(path, ctm, op !== 'S' && op !== 's', lineWidth);
        // Aynı komutta çizgiden başka şekil varsa hiçbiri silinmez.
        gone = boxes.length > 0 && boxes.length === shapes && boxes.map(erase).every(Boolean);
      }
      if (gone) skip();
      else copy(pathStart < 0 ? start : pathStart, end);
      [path, shapes, pathStart, plain, clip] = [[], 0, -1, true, false];
      continue;
    }
    // Eski dvips dosyaları çizgileri tek noktalık resim olarak basar.
    if (op === 'BI' && image && erase(transformBox(ctm, UNIT))) {
      skip();
      continue;
    }
    if (op === 'Do' && xobjects) {
      const key = names[0]!;
      const target = xobjects.lookup(name(key));
      if (target instanceof PDFStream) {
        const kind = target.dict.lookup(name('Subtype'));
        if (kind === name('Image') && target.dict.lookup(name('ImageMask')) && isTiny(target) && erase(transformBox(ctm, UNIT))) {
          skip();
          continue;
        }
        if (kind === name('Form') && !done.has(key) && depth < 8) {
          done.add(key);
          const form = stripForm(doc, target, source, ctm, erase, depth);
          if (form) xobjects.set(name(key), form);
        }
      }
    }
    copy(start, end);
  }
  return { bytes: join(kept.map(([from, to]) => bytes.subarray(from, to))), resources, open: stack.length };
}

/** Form, sayfaya yerleştirilmiş küçük bir sayfadır. İçinde yazı yoksa (işaretçi, simge) dokunulmaz. */
function stripForm(doc: PDFDocument, form: PDFStream, inherited: PDFDict, ctm: Matrix, erase: (box: Box) => boolean, depth: number): PDFRef | null {
  const own = form.dict.lookup(name('Resources'));
  const resources = own instanceof PDFDict ? own : inherited;
  if (!hasText(resources, 0)) return null;
  const m = form.dict.lookup(name('Matrix'));
  const matrix = m instanceof PDFArray && m.size() === 6 ? (m.asArray().map((_, i) => m.lookup(i, PDFNumber).asNumber()) as unknown as Matrix) : IDENTITY;
  const body = stripContent(doc, decode(form), resources, multiply(ctm, matrix), erase, depth + 1);
  const dict: Record<string, PDFObject> = {};
  for (const [key, value] of form.dict.entries()) {
    if (!['Length', 'Filter', 'DecodeParms', 'Resources', 'StructParents', 'StructParent'].includes(key.decodeText())) dict[key.decodeText()] = value;
  }
  const stream = doc.context.flateStream(join([body.bytes, ascii('\n' + 'Q '.repeat(body.open))]), dict);
  stream.dict.set(name('Resources'), body.resources);
  return doc.context.register(stream);
}

function hasText(resources: PDFDict, depth: number): boolean {
  const fonts = resources.lookup(name('Font'));
  if (fonts instanceof PDFDict && fonts.keys().length > 0) return true;
  const forms = resources.lookup(name('XObject'));
  if (!(forms instanceof PDFDict) || depth > 6) return false;
  return forms.keys().some((key) => {
    const target = forms.lookup(key);
    if (!(target instanceof PDFStream) || target.dict.lookup(name('Subtype')) !== name('Form')) return false;
    const inner = target.dict.lookup(name('Resources'));
    return inner instanceof PDFDict && hasText(inner, depth + 1);
  });
}

const UNIT: Box = { x0: 0, y0: 0, x1: 1, y1: 1 };
const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

const isTiny = (image: PDFStream) => ['Width', 'Height'].every((key) => (image.dict.lookup(name(key)) as PDFNumber | undefined)?.asNumber?.() === 1);

function decode(stream: PDFObject | undefined): Uint8Array {
  if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
  return stream instanceof PDFStream ? stream.getContents() : new Uint8Array();
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length + 1, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
    out[at++] = 10; // Parçalar arasında komutlar birbirine yapışmasın.
  }
  return out;
}

/** Hiçbir yerden ulaşılamayan nesneleri (eski içerik, eski fontlar) dosyadan atar. */
export function dropUnused(doc: PDFDocument) {
  const { context } = doc;
  const seen = new Set<PDFObject>();
  const alive = new Set<string>();
  const queue: PDFObject[] = Object.values(context.trailerInfo).filter((v) => v !== undefined) as PDFObject[];
  while (queue.length > 0) {
    const object = queue.pop()!;
    if (object instanceof PDFRef) {
      if (alive.has(object.tag)) continue;
      alive.add(object.tag);
      const target = context.lookup(object);
      if (target) queue.push(target);
    } else if (!seen.has(object)) {
      seen.add(object);
      if (object instanceof PDFArray) queue.push(...object.asArray());
      else if (object instanceof PDFDict) queue.push(...object.values());
      else if (object instanceof PDFStream) queue.push(object.dict);
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!alive.has(ref.tag)) context.delete(ref);
}

// ─── İçerik okuma ────────────────────────────────────────────────────────────

interface Operation {
  op: string;
  start: number;
  end: number;
  numbers: number[];
  names: string[];
  /** Satır içi resim tek noktalık maske mi? */
  image: boolean;
}

const WHITE = new Set([0, 9, 10, 12, 13, 32]);
const DELIMITER = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));

/** PDF içerik akışını komutlara böler. Yazı, dizi ve sözlüklerin içine bakmaz; yalnızca sınırlarını bulur. */
export function* operations(b: Uint8Array): Generator<Operation> {
  let i = 0;
  let start = -1;
  let numbers: number[] = [];
  let names: string[] = [];
  let nesting = 0;
  const regular = (at: number) => at < b.length && !WHITE.has(b[at]!) && !DELIMITER.has(b[at]!);
  const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

  while (i < b.length) {
    const c = b[i]!;
    if (WHITE.has(c)) {
      i++;
      continue;
    }
    if (c === 0x25) {
      while (i < b.length && b[i] !== 10 && b[i] !== 13) i++;
      continue;
    }
    if (start < 0) start = i;
    if (c === 0x28) {
      for (let depth = 0; i < b.length; i++) {
        if (b[i] === 0x5c) i++;
        else if (b[i] === 0x28) depth++;
        else if (b[i] === 0x29 && --depth === 0) break;
      }
      i++;
    } else if (c === 0x3c && b[i + 1] !== 0x3c) {
      while (i < b.length && b[i] !== 0x3e) i++;
      i++;
    } else if (c === 0x3c || c === 0x5b) {
      nesting++;
      i += c === 0x3c ? 2 : 1;
    } else if (c === 0x3e || c === 0x5d) {
      nesting--;
      i += c === 0x3e ? 2 : 1;
    } else if (c === 0x2f) {
      const from = ++i;
      while (regular(i)) i++;
      if (nesting === 0) names.push(text(from, i));
    } else if (DELIMITER.has(c)) {
      i++;
    } else {
      const from = i;
      while (regular(i)) i++;
      const token = text(from, i);
      const number = Number(token);
      if (nesting > 0) continue;
      if (!Number.isNaN(number)) {
        numbers.push(number);
        continue;
      }
      if (/^[-+.\d]/.test(token)) {
        // `0.0.1` veya `--5` gibi bozuk sayılar: okunabilen kısmı alınır.
        numbers.push(parseFloat(token.replace(/^[-+]+/, '-')) || 0);
        continue;
      }
      if (token === 'true' || token === 'false' || token === 'null') continue;
      let image = false;
      if (token === 'BI') {
        const data = imageEnd(b, i);
        const header = text(i, Math.min(data.from, i + 400));
        image = /\/(IM|ImageMask)\s+true/.test(header) && /\/(W|Width)\s+1\b/.test(header) && /\/(H|Height)\s+1\b/.test(header);
        i = data.to;
      }
      yield { op: token, start, end: i, numbers, names, image };
      start = -1;
      numbers = [];
      names = [];
      nesting = 0;
    }
  }
}

/** Satır içi resmin bittiği yer: ID ile başlayan verinin ardından gelen, komut sınırındaki `EI`. */
function imageEnd(b: Uint8Array, from: number): { from: number; to: number } {
  let i = from;
  while (i < b.length && !(WHITE.has(b[i - 1]!) && b[i] === 0x49 && b[i + 1] === 0x44 && WHITE.has(b[i + 2]!))) i++;
  const data = i + 3;
  for (let k = data; k + 1 < b.length; k++) {
    if (b[k] !== 0x45 || b[k + 1] !== 0x49 || !(k + 2 >= b.length || WHITE.has(b[k + 2]!))) continue;
    if (k > data && !WHITE.has(b[k - 1]!)) continue;
    // Resim verisi içinde rastlantıyla geçen EI'den sonra ikili veri sürer.
    if (b.subarray(k + 2, k + 14).every((v) => v < 128 && (v >= 32 || WHITE.has(v)))) return { from: data, to: k + 2 };
  }
  return { from: data, to: b.length };
}

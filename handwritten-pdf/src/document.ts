import type { Alphabet } from './hand/alphabet.ts';
import { DEFAULT_STYLE } from './hand/store.ts';
import { createHand, paceOf, writeScene, type Hand, type Placed } from './hand/write.ts';
import { layoutNotebook, type NotebookPage } from './notebook/layout.ts';
import type { Paper } from './notebook/paper.ts';
import { isLetter } from './notebook/rows.ts';
import type { Story, StoryBlock } from './notebook/story.ts';
import { readEncodings } from './pdf/encodings.ts';
import { openPdf, type PDFDocumentProxy, type PDFPageProxy } from './pdf/open.ts';
import { stripText } from './pdf/strip.ts';
import { makeBackground, replacePages } from './scan/background.ts';
import { isScanned, POINT } from './scan/pages.ts';
import type { Piece, ReadPage } from './scan/read.ts';
import type { Written } from './scan/scene.ts';
import type { Matrix } from './scene/geometry.ts';
import { mergeScene, type Scene } from './scene/merge.ts';
import { readScene } from './scene/read.ts';

export interface DocPage {
  number: number;
  scene: Scene;
  transform: Matrix;
  original: PDFPageProxy;
  /** Aynı sayfanın yazısı silinmiş hâli; el yazısı bunun üstüne gelir. */
  background: PDFPageProxy;
  /** Sayfa taranmışsa okunan parçaları; henüz okunmadıysa `read` null. Taranmamış sayfada null. */
  scan: Scan | null;
}

export interface Scan {
  read: ReadPage | null;
  written: Map<number, Written | null>;
  /** Yalnızca bu sayfanın bulunduğu, taranmış yazısı silinmiş PDF. */
  background: Uint8Array | null;
}

export interface Doc {
  name: string;
  pages: DocPage[];
  /** Yazısı silinmiş PDF dosyası. */
  background: Uint8Array;
  /** Belgeyle birlikte kapatılacak pdf.js belgeleri. */
  opened: Set<PDFDocumentProxy>;
  close: () => void;
}

/** PDF'i okur, sembollerini çıkarır ve yazısı silinmiş bir kopyasını hazırlar. İptal edilirse null döner. */
export async function openDocument(
  file: File,
  assets: string,
  onProgress: (done: number, total: number) => void,
  cancelled: () => boolean,
): Promise<Doc | null> {
  const data = new Uint8Array(await file.arrayBuffer());
  const encodings = await readEncodings(data);
  // pdf.js verilen belleği devraldığı için kopyası gönderilir.
  const original = await openPdf(data.slice(), assets);
  const read: Omit<DocPage, 'background' | 'scan'>[] = [];
  for (let n = 1; n <= original.numPages && !cancelled(); n++) {
    const page = await original.getPage(n);
    const scene = mergeScene(await readScene(page, encodings));
    read.push({ number: n, scene, transform: page.getViewport({ scale: 1 }).transform as unknown as Matrix, original: page });
    if (!cancelled()) onProgress(n, original.numPages);
  }
  if (cancelled()) {
    void original.loadingTask.destroy();
    return null;
  }
  const { data: background, removed } = await stripText(
    data,
    read.map(({ scene, transform }) => ({ transform, lines: scene.allRules.map((r) => r.box) })),
  );
  const blank = await openPdf(background.slice(), assets);
  const pages: DocPage[] = [];
  for (const [i, page] of read.entries()) {
    const { scene } = page;
    // PDF'ten silinemeyen çizgi yerinde duruyor; bir de elle çizilirse çift görünür.
    const gone = scene.allRules.filter((_, k) => removed[i]!.has(k));
    const rules = scene.rules.filter((r) => gone.includes(r));
    const graphics = [...scene.graphics, ...scene.allRules.filter((r) => !gone.includes(r)).map(({ box }) => ({ box, panel: false }))];
    const scan = isScanned(scene) ? { read: null, written: new Map(), background: null } : null;
    pages.push({ ...page, scene: { ...scene, rules, graphics }, background: await blank.getPage(page.number), scan });
  }
  const opened = new Set([original, blank]);
  return { name: file.name, pages, background, opened, close: () => opened.forEach((d) => void d.loadingTask.destroy()) };
}

/** Henüz okunmamış taranmış sayfalar. */
export const unreadPages = (doc: Doc) => doc.pages.filter((p) => p.scan && !p.scan.read);

/** Okunan (veya düzeltilen) taranmış sayfanın belgedeki yeni hâli. */
export async function scannedPage(doc: Doc, number: number, read: ReadPage, assets: string): Promise<DocPage> {
  // Formül dizgisi büyüktür, yalnızca taranmış sayfada iner.
  const { sceneOf, write } = await import('./scan/scene.ts');
  const old = doc.pages.find((p) => p.number === number)!;
  const before = new Map(old.scan?.read?.pieces.map((p) => [p, old.scan!.written.get(p.id)!]));
  const written = new Map(read.pieces.map((p) => [p.id, before.has(p) ? before.get(p)! : write(p)]));
  const scene = sceneOf(read, written, POINT);
  // Hiçbir şey bulunamayan sayfa boş kâğıda çevrilmez, olduğu gibi kalır: belki de resmi açılamamıştır.
  if (read.pieces.length + read.strokes.length + read.figures.length === 0) return { ...old, scene: { ...scene, width: old.scene.width, height: old.scene.height }, scan: { read, written, background: null } };
  const same =
    old.scan?.read && old.scan.read.pieces.every((p, i) => p.id === read.pieces[i]?.id && isImage(p, old.scan!.written) === isImage(read.pieces[i], written));
  let { background } = old;
  let data = old.scan?.background ?? null;
  if (!same || !data) {
    data = await makeBackground(read, written, POINT);
    const opened = await openPdf(data.slice(), assets);
    doc.opened.add(opened);
    background = await opened.getPage(1);
  }
  return { ...old, scene, transform: [1, 0, 0, -1, 0, scene.height], background, scan: { read, written, background: data } };
}

export const withPage = (doc: Doc, page: DocPage): Doc => ({ ...doc, pages: doc.pages.map((p) => (p.number === page.number ? page : p)) });

const isImage = (piece: Piece, written: Map<number, Written | null>) => piece.verdict !== 'gone' && !written.get(piece.id);

/** İndirilecek PDF'in zemini: yazısı silinmiş belge, taranmış sayfaların yerinde okunmuş hâlleriyle. */
export const backgroundOf = (doc: Doc): Promise<Uint8Array> =>
  replacePages(doc.background, new Map(doc.pages.flatMap((p, i) => (p.scan?.background ? [[i, p.scan.background] as const] : []))));

export const writePage = (page: DocPage, hand: Hand): Placed[] => writeScene(page.scene, hand, page.number);

/** Defter düzeninin girdisi: belgenin bölümleri ve bu elin kelimeye ayırdığı yer. */
export interface Notes {
  story: Story;
  pace: number;
}

/** Ayarlardan bağımsızdır: dağınıklık veya "yeniden yaz" sayfaları baştan dizmez. */
export function paceFor(story: Story, alphabet: Alphabet): number {
  const words = story.blocks.flatMap((b) => (b.kind === 'text' && b.role === 'body' ? b.tokens : [])).filter((t) => t.glyphs.length > 2 && t.glyphs.every(isLetter));
  // Belgenin her yerinden birkaç yüz kelime yeter.
  const step = Math.max(1, Math.floor(words.length / 250));
  return paceOf(createHand(alphabet, DEFAULT_STYLE), words.filter((_, i) => i % step === 0).map((t) => t.glyphs));
}

/** Seçilen bölümleri, verilen sırayla defter sayfalarına dizer. */
export const notebookOf = ({ story, pace }: Notes, blocks: StoryBlock[], paper: Paper): NotebookPage[] => layoutNotebook(blocks, paper, story.body, pace);

export const writeSheet = (page: NotebookPage, hand: Hand): Placed[] => writeScene(page.scene, hand, page.number);

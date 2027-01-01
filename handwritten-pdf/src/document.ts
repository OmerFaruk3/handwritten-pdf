import type { Alphabet } from './hand/alphabet.ts';
import { DEFAULT_STYLE } from './hand/store.ts';
import { createHand, paceOf, writeScene, type Hand, type Placed } from './hand/write.ts';
import { layoutNotebook, type NotebookPage } from './notebook/layout.ts';
import type { Paper } from './notebook/paper.ts';
import { isLetter } from './notebook/rows.ts';
import type { Story, StoryBlock } from './notebook/story.ts';
import { readEncodings } from './pdf/encodings.ts';
import { openPdf, type PDFPageProxy } from './pdf/open.ts';
import { stripText } from './pdf/strip.ts';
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
}

export interface Doc {
  name: string;
  pages: DocPage[];
  /** Yazısı silinmiş PDF dosyası. */
  background: Uint8Array;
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
  const read: Omit<DocPage, 'background'>[] = [];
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
    pages.push({ ...page, scene: { ...scene, rules, graphics }, background: await blank.getPage(page.number) });
  }
  return {
    name: file.name,
    pages,
    background,
    close: () => {
      void original.loadingTask.destroy();
      void blank.loadingTask.destroy();
    },
  };
}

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

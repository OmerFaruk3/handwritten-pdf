import { readFileSync } from 'node:fs';
import { readEncodings } from '../src/pdf/encodings.ts';
import { openPdf } from '../src/pdf/open.ts';
import { mergeScene } from '../src/scene/merge.ts';
import { readScene } from '../src/scene/read.ts';

export async function openFixture(path: string) {
  const data = new Uint8Array(readFileSync(path));
  const encodings = await readEncodings(data);
  // pdf.js verdiğimiz belleği devralır, o yüzden kopyasını alıyor.
  const doc = await openPdf(data.slice(), 'node_modules/pdfjs-dist/');
  return { doc, encodings };
}

export async function scenes(path: string, limit = Infinity) {
  const { doc, encodings } = await openFixture(path);
  const pages = [];
  for (let n = 1; n <= Math.min(doc.numPages, limit); n++) {
    const raw = await readScene(await doc.getPage(n), encodings);
    pages.push({ raw, scene: mergeScene(raw) });
  }
  return pages;
}

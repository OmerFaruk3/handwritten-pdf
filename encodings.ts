import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from '@cantoo/pdf-lib';

interface Encoding {
  /** Kod -> karakter adı. pdf.js bu bilgiyi vermez. */
  names: Map<number, string>;
  widths: Map<number, number>;
}

/** Font adı -> o adla gömülmüş fontların kodlamaları. */
export type FontEncodings = Map<string, Encoding[]>;

const name = (key: string) => PDFName.of(key);

/** Fontların `/Differences` listelerini okur; dosya okunamazsa boş döner, çeviri onsuz da sürer. */
export async function readEncodings(data: Uint8Array): Promise<FontEncodings> {
  const result: FontEncodings = new Map();
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(data, { updateMetadata: false, password: '' });
  } catch {
    return result;
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    const base = object.lookup(name('BaseFont'));
    const encoding = object.lookup(name('Encoding'));
    if (!(base instanceof PDFName) || !(encoding instanceof PDFDict)) continue;
    const differences = encoding.lookup(name('Differences'));
    if (!(differences instanceof PDFArray)) continue;

    const names = new Map<number, string>();
    let code = 0;
    for (let i = 0; i < differences.size(); i++) {
      const item = differences.lookup(i);
      if (item instanceof PDFNumber) code = item.asNumber();
      else if (item instanceof PDFName) names.set(code++, item.decodeText());
    }
    const widths = new Map<number, number>();
    const first = object.lookup(name('FirstChar'));
    const list = object.lookup(name('Widths'));
    if (first instanceof PDFNumber && list instanceof PDFArray) {
      for (let i = 0; i < list.size(); i++) {
        const width = list.lookup(i);
        if (width instanceof PDFNumber) widths.set(first.asNumber() + i, width.asNumber());
      }
    }
    const key = base.decodeText();
    result.set(key, [...(result.get(key) ?? []), { names, widths }]);
  }
  return result;
}

/**
 * Aynı font bir PDF'te iki ayrı kodlamayla bulunabilir (LaTeX'te T1 yazı ve OT1 formül gibi).
 * Doğrusu, genişlikleri pdf.js'in okuduğu genişliklere uyandır.
 */
export function findEncoding(
  encodings: FontEncodings,
  font: string,
  widths: ReadonlyMap<number, number>,
): ReadonlyMap<number, string> | undefined {
  const candidates = encodings.get(font) ?? [];
  if (candidates.length < 2) return candidates[0]?.names;
  const mismatch = (e: Encoding) =>
    [...e.widths].reduce((sum, [code, w]) => sum + (w > 0 && Math.abs((widths.get(code) ?? 0) - w) > 0.5 ? 1 : 0), 0) +
    [...widths.keys()].reduce((sum, code) => sum + (e.widths.has(code) ? 0 : 1), 0);
  return candidates.reduce((a, b) => (mismatch(b) < mismatch(a) ? b : a)).names;
}

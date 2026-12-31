import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFPageProxy } from './open';

/** PDF'teki tek bir karakter, henüz hangi sembol olduğuna karar verilmeden. */
export interface RawGlyph {
  /** Alt küme öneki atılmış font adı: `UPPAOB+CMEX10` -> `CMEX10`. */
  font: string;
  /** Font içindeki karakter kodu. */
  code: number;
  /** pdf.js'in tahmini. LaTeX sembol fontlarında güvenilmez: integral `Z` diye gelir. */
  unicode: string;
}

interface PdfFont {
  name?: string;
}

interface PdfGlyph {
  originalCharCode: number;
  unicode: string;
}

/** Sayfadaki bütün karakterleri çizim sırasıyla verir. */
export async function readGlyphs(page: PDFPageProxy): Promise<RawGlyph[]> {
  const list = await page.getOperatorList();
  const glyphs: RawGlyph[] = [];
  // Font, PDF'in q/Q komutlarıyla saklanıp geri yüklenen durumun parçasıdır.
  const saved: string[] = [];
  let font = '';

  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i];
    if (fn === OPS.save) saved.push(font);
    else if (fn === OPS.restore) font = saved.pop() ?? font;
    else if (fn === OPS.setFont) font = fontName(page, args[0]);
    else if (fn === OPS.showText) {
      for (const item of args[0] as (PdfGlyph | number | null)[]) {
        // Sayılar harf aralığı düzeltmesidir, karakter değildir.
        if (item === null || typeof item !== 'object') continue;
        glyphs.push({ font, code: item.originalCharCode, unicode: item.unicode });
      }
    }
  });
  return glyphs;
}

function fontName(page: PDFPageProxy, id: string): string {
  if (!page.commonObjs.has(id)) return '';
  const { name = '' } = page.commonObjs.get(id) as PdfFont;
  return name.replace(/^[A-Z]{6}\+/, '');
}

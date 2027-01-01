import { SHEET, wanted } from '../ui/letters.ts';

/** Şablonun ölçüleri. Birim milimetre, başlangıç sol üst, y aşağı doğru artar. */
export const PAGE = { width: 210, height: 297 };
/** Köşe işaretlerinin merkezleri: sol üst, sağ üst, sağ alt, sol alt. */
export const CORNERS: [x: number, y: number][] = [
  [15, 15],
  [195, 15],
  [195, 282],
  [15, 282],
];
/** Köşe işareti: siyah kare çerçeve, içinde siyah kare. */
export const MARKER = { outer: 10, inner: 6.8, core: 3 };
export const CODE = { x: 156, y: 10, size: 30 };
/** Yazı boyunun kâğıttaki karşılığı. */
export const EM = 10;
export const CELL = { width: 12.6, height: 13.6, baseline: 8.9 };
export const LABEL = 5.5;
const GRID = { x: 10.5, y: 46.5, columns: 15, rows: 12 };

export interface Cell {
  sym: string;
  /** Aynı sembolün kaçıncı kutusu, sıfırdan başlar. */
  sample: number;
  x: number;
  y: number;
}

export interface Sheet {
  page: number;
  total: number;
  symbols: string[];
}

/** Sembolleri kutulara dizer. Yazdırma ve okuma aynı işlevi kullanır. */
export function cellsOf(symbols: string[]): Cell[] {
  const cells: Cell[] = [];
  let at = 0;
  for (const sym of symbols) {
    const count = wanted(sym);
    // Bir sembolün kutuları yan yana kalır.
    if ((at % GRID.columns) + count > GRID.columns) at += GRID.columns - (at % GRID.columns);
    for (let sample = 0; sample < count; sample++, at++) {
      const [column, row] = [at % GRID.columns, Math.floor(at / GRID.columns)];
      cells.push({ sym, sample, x: GRID.x + column * CELL.width, y: GRID.y + row * (CELL.height + LABEL) });
    }
  }
  return cells;
}

/** Sayfaya sığan en alt sınır. */
const BOTTOM = GRID.y + GRID.rows * (CELL.height + LABEL) - LABEL + 0.01;
/** Bundan uzun içerik QR kodunu, küçültülmüş fotoğrafta (WhatsApp) okunmayacak kadar sıklaştırır. */
const MAX_BYTES = 125;

const bytes = (text: string) => new TextEncoder().encode(text).length;

function paginate(symbols: string[], limit: number): Sheet[] {
  const pages: string[][] = [[]];
  // Kodda tek karakterlik semboller taşınır.
  for (const sym of symbols.filter((s) => [...s].length === 1)) {
    const next = [...pages.at(-1)!, sym];
    if (cellsOf(next).at(-1)!.y + CELL.height > BOTTOM || bytes(next.join('')) > limit) pages.push([sym]);
    else pages[pages.length - 1] = next;
  }
  return pages.filter((p) => p.length > 0).map((p, i, all) => ({ page: i + 1, total: all.length, symbols: p }));
}

export const sheetsOf = (symbols: string[]) => paginate(symbols, MAX_BYTES);

/** Temel şablon. Kodu yalnızca adını taşır, bu sayede çok seyrektir. `SHEET` değişirse yeni bir ad verilip eskisi de saklanmalıdır. */
export const STANDARD = paginate(SHEET, Infinity);

/** Sayfa kendi içeriğini taşır: bilgisayarda yazdırılan şablon, telefonda da okunabilsin. Düzen değişirse `EY1` de değişmelidir. */
export const encodeSheet = (sheet: Sheet) =>
  `EY1 ${sheet.page}/${sheet.total}${STANDARD.includes(sheet) ? ' T1' : `:${sheet.symbols.join('')}`}`;

export function decodeSheet(text: string): Sheet | null {
  const found = /^EY1 (\d+)\/(\d+)(?: T1|:(.+))$/su.exec(text);
  if (!found) return null;
  const [page, total] = [Number(found[1]), Number(found[2])];
  return found[3] === undefined ? (STANDARD[page - 1] ?? null) : { page, total, symbols: [...found[3]] };
}

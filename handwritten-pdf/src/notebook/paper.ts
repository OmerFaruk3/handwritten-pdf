import type { Box } from '../scene/geometry.ts';

export interface Paper {
  kind: 'lined' | 'squared' | 'plain';
  /** Satır aralığı, milimetre. Yazı boyu da buna göre değişir. */
  pitch: number;
}

export const DEFAULT_PAPER: Paper = { kind: 'lined', pitch: 8 };
/** Seçilebilen satır aralıkları, milimetre. */
export const SIZES = { least: 6, most: 11, step: 0.5 };
const MM = 72 / 25.4;

/** A4 defter yaprağı; ölçüler punto. */
export const PAPER = {
  width: 210 * MM,
  height: 297 * MM,
  /** Yazının oturacağı alan. `top` ilk, `bottom` son satırın taban çizgisidir. */
  measures({ kind, pitch: mm }: Paper) {
    const pitch = mm * MM;
    // Kareli kâğıtta yazı karenin çizgisinden başlar; iki kare bir satırdır.
    const left = kind === 'squared' ? Math.ceil((22 * MM) / (pitch / 2)) * (pitch / 2) : 26 * MM;
    const top = kind === 'squared' ? Math.ceil((20 * MM) / pitch) * pitch : 24 * MM;
    const bottom = top + Math.floor((297 * MM - 13 * MM - top) / pitch) * pitch;
    return { pitch, left, right: 198 * MM, top, bottom };
  },
};

export interface PaperLine {
  box: Box;
  color: string;
}

/** Kâğıdın basılı çizgileri. */
export function paperLines(paper: Paper): PaperLine[] {
  if (paper.kind === 'plain') return [];
  const { pitch, top } = PAPER.measures(paper);
  const { width, height } = PAPER;
  const lines: PaperLine[] = [];
  const thin = 0.45;
  if (paper.kind === 'squared') {
    for (let y = pitch / 2; y < height; y += pitch / 2) lines.push({ box: { x0: 0, y0: y - thin / 2, x1: width, y1: y + thin / 2 }, color: '#c9d9ea' });
    for (let x = pitch / 2; x < width; x += pitch / 2) lines.push({ box: { x0: x - thin / 2, y0: 0, x1: x + thin / 2, y1: height }, color: '#c9d9ea' });
    return lines;
  }
  for (let y = top; y < height - 6 * MM; y += pitch) lines.push({ box: { x0: 0, y0: y - thin / 2, x1: width, y1: y + thin / 2 }, color: '#b5cbe3' });
  lines.push({ box: { x0: 22 * MM - 0.35, y0: 0, x1: 22 * MM + 0.35, y1: height }, color: '#eaa3a3' });
  return lines;
}

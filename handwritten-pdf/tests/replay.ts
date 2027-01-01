import type { Gray } from '../src/paper/image.ts';
import type { Reader } from '../src/scan/infer.ts';
import { resize } from '../src/scan/image.ts';

/** Modele sorulan bir görüntünün kısa tarifi ve modelin yanıtı. */
export interface Answer {
  kind: keyof Reader;
  width: number;
  height: number;
  /** Görüntünün 24×4 noktaya küçültülmüş hâli. */
  look: number[];
  answer: unknown;
}

const look = (image: Gray) => Array.from(resize(image, 24, 4), (v) => Math.round(v));
const KINDS = ['regions', 'formulas', 'line', 'formula'] as const;

const wrap = (ask: (kind: keyof Reader, image: Gray) => Promise<unknown>) => Object.fromEntries(KINDS.map((kind) => [kind, (image: Gray) => ask(kind, image)])) as unknown as Reader;

/** Gerçek modele sorar ve yanıtları biriktirir. */
export function record(real: Reader): { reader: Reader; answers: Answer[] } {
  const answers: Answer[] = [];
  const reader = wrap(async (kind, image) => {
    const answer = JSON.parse(JSON.stringify(await real[kind](image), (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));
    answers.push({ kind, width: image.width, height: image.height, look: look(image), answer });
    return answer;
  });
  return { reader, answers };
}

/** Kaydedilmiş yanıtlardan, sorulan görüntüye en çok benzeyeninkini verir. `missed`: benzeri bulunamayan sorular. */
export function replay(answers: Answer[]): { reader: Reader; missed: string[] } {
  const missed: string[] = [];
  const reader = wrap(async (kind, image) => {
    const own = look(image);
    const far = (a: Answer) => a.look.reduce((sum, v, i) => sum + Math.abs(v - own[i]!), 0) / own.length + 60 * Math.abs(Math.log(a.width / image.width)) + 60 * Math.abs(Math.log(a.height / image.height));
    const best = answers.filter((a) => a.kind === kind).sort((a, b) => far(a) - far(b))[0];
    // Sitedeki gibi: satır ve formül görüntüsü işçiye devredilir, soran taraf artık kullanamaz.
    if (kind === 'line' || kind === 'formula') structuredClone(image.data.buffer, { transfer: [image.data.buffer as ArrayBuffer] });
    if (!best || far(best) > 12) missed.push(`${kind} ${image.width}×${image.height}`);
    return structuredClone(best?.answer);
  });
  return { reader, missed };
}

import { memo, useMemo } from 'react';
import { reader, type Alphabet } from '../hand/alphabet';
import { drawingBox, mapDrawing, vary, type Drawing } from '../hand/ink';
import { hash, random } from '../hand/random';
import { drawingPath } from './ink-view';

/** Bir satırın taban çizgisine göre üstü ve altı, yüzde bir em. */
const TOP = -92;
const TALL = 130;
const GAP = 0.075;
/** Hazır sette adı değişik olan işaretler. */
const SAME: Record<string, string> = { "'": '’' };

const Word = ({ d, width, className }: { d: string; width: number; className?: string | undefined }) => (
  <svg className={className} viewBox={`0 ${TOP} ${Math.round(width)} ${TALL}`} style={{ width: `${(width / 100).toFixed(3)}em` }} aria-hidden="true">
    <path d={d} />
  </svg>
);

/** Arayüzdeki bir yazıyı kullanıcının kendi harfleriyle, çizmediklerini hazır yazıyla yazar. Boyu `font-size` belirler. */
export const Handwriting = memo(function Handwriting({ text, alphabet, pen = 0.075 }: { text: string; alphabet: Alphabet; pen?: number }) {
  const words = useMemo(() => {
    const resolve = reader(alphabet);
    return text.split(' ').map((word, n) => {
      const r = random(hash(word, n));
      let x = GAP;
      const strokes: Drawing = [...word].flatMap((ch, i) => {
        const samples = resolve(SAME[ch] ?? ch)?.samples;
        if (!samples) return [];
        const drawing = vary(samples[i % samples.length]!, 0.35, r);
        const box = drawingBox(drawing);
        const from = x - box.x0;
        x += box.x1 - box.x0 + GAP * 1.35;
        return mapDrawing(drawing, (px, py) => [px + from, py]);
      });
      return { d: drawingPath(strokes, pen), width: x * 100 };
    });
  }, [text, alphabet, pen]);
  return (
    <span className="written">
      <span className="unseen">{text}</span>
      {words.map((word, i) => (
        <Word key={i} {...word} />
      ))}
    </span>
  );
});

const ALPHABET = [...'abcçdefgğhıijklmnoöprsştuüvyzABDEGKMNRST0123456789∫∑√∂∞→∈αβθλπσ'];

/** Kullanıcının alfabesi çizgili kâğıtta: kendi harfleri koyu, hazır olanlar soluk. */
export const Specimen = memo(function Specimen({ alphabet, label }: { alphabet: Alphabet; label: string }) {
  const letters = useMemo(() => {
    const resolve = reader(alphabet);
    return ALPHABET.flatMap((sym) => {
      const found = resolve(sym);
      if (!found) return [];
      const box = drawingBox(found.samples[0]!);
      // İntegral gibi uzun işaretler satıra sığacak kadar küçültülür.
      const k = Math.min(1, 1 / (box.y1 - box.y0));
      const drawing = mapDrawing(found.samples[0]!, (x, y) => [(x - box.x0) * k + GAP, k < 1 ? (y - box.y1) * k + 0.18 : y]);
      return [{ sym, own: found.own, d: drawingPath(drawing, 0.07), width: ((box.x1 - box.x0) * k + 2 * GAP) * 100 }];
    });
  }, [alphabet]);
  return (
    <div className="specimen" role="img" aria-label={label}>
      {letters.map(({ sym, own, d, width }) => (
        <Word key={sym} d={d} width={width} className={own ? 'own' : undefined} />
      ))}
    </div>
  );
});

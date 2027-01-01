import { useEffect, useMemo, useRef, useState } from 'react';
import type { Doc } from '../document';
import type { Hand } from '../hand/write';
import { writeScene } from '../hand/write';
import type { Texts } from '../i18n';
import { POINT } from '../scan/pages';
import type { Piece, ReadPage } from '../scan/read';
import type { Matrix } from '../scene/geometry';
import { sceneOf, write, type Written } from '../scan/scene';
import { neat } from '../scan/tex';
import { paintInk } from './ink-view';

/** Taranmış sayfadaki bir parçanın yeri. */
export interface Spot {
  page: number;
  id: number;
}

interface Props {
  doc: Doc;
  spot: Spot;
  hand: Hand;
  /** Kalan şüpheli yerler; sırayla bakılıyorsa dolu, tek bir yere dokunulduysa null. */
  queue: Spot[] | null;
  /** Bu turda bakılan yer sayısı. */
  seen: number;
  t: Texts;
  onChange: (page: number, piece: Piece) => void;
  onSkip: () => void;
  onClose: () => void;
}

/** LaTeX bilmeyen de sık geçenleri ekleyebilsin: düğmenin yazısı, eklenen metin, imlecin geri gideceği yer. */
const INSERTS: [string, string, number][] = [
  ['x²', '^{}', 1],
  ['x₁', '_{}', 1],
  ['a⁄b', '\\frac{}{}', 3],
  ['√', '\\sqrt{}', 1],
  ['∑', '\\sum_{}^{}', 4],
  ['∫', '\\int_{}^{}', 4],
  ['≤', '\\leq ', 0],
  ['≥', '\\geq ', 0],
  ['≠', '\\neq ', 0],
  ['→', '\\to ', 0],
  ['∞', '\\infty ', 0],
  ['∈', '\\in ', 0],
  ['∂', '\\partial ', 0],
  ['α', '\\alpha ', 0],
  ['β', '\\beta ', 0],
  ['θ', '\\theta ', 0],
  ['λ', '\\lambda ', 0],
  ['π', '\\pi ', 0],
];

/** Bir parçanın okunuşunu düzeltme: taranmış hâli, yazılacak hâli ve metni. */
export function FixDialog({ doc, spot, hand, queue, seen, t, onChange, onSkip, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const read = doc.pages.find((p) => p.number === spot.page)!.scan!.read!;
  const piece = read.pieces.find((p) => p.id === spot.id)!;
  const [kind, setKind] = useState(piece.kind);
  // Gösterilen yazım sadeleştirilmiştir; değişmediyse modelin yazdığı kalır ki dizgi aynı olsun.
  const shown = piece.kind === 'formula' ? neat(piece.value) : piece.value;
  const [value, setValue] = useState(shown);
  const touched = kind !== piece.kind || value !== shown;
  const draft = useMemo((): Piece => ({ ...piece, ...(touched && { kind, value }), verdict: 'checked' }), [piece, touched, kind, value]);
  const written = useMemo(() => write(draft), [draft]);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function insert(text: string, back: number) {
    const input = field.current!;
    const [from, to] = [input.selectionStart, input.selectionEnd];
    setValue(value.slice(0, from) + text + value.slice(to));
    const at = from + text.length - back;
    // İmleç, React yeni metni yazdıktan sonra yerleşir.
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(at, at);
    });
  }

  return (
    <dialog
      ref={dialog}
      className="draw fix"
      aria-label={t.scan.fix}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="draw-head">
        <h2>{queue ? t.scan.step(seen + 1, seen + queue.length) : t.scan.fix}</h2>
        <button className="plain" onClick={onClose}>
          {t.paper.close}
        </button>
      </div>
      <p>{t.scan.before(spot.page)}</p>
      <Scanned read={read} piece={piece} />
      <p>{t.scan.after}</p>
      <Preview read={read} draft={draft} written={written} hand={hand} />
      {value.trim() !== '' && !written && <p className="warn">{kind === 'formula' ? t.scan.badFormula : t.scan.badWord}</p>}
      <fieldset>
        <legend>{t.scan.kind}</legend>
        {(['word', 'formula'] as const).map((k) => (
          <label key={k} className="choice">
            <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
            {t.scan.kinds[k]}
          </label>
        ))}
      </fieldset>
      <label className="text">
        {kind === 'formula' ? t.scan.latex : t.scan.text}
        <textarea
          ref={field}
          rows={kind === 'formula' ? 4 : 1}
          value={value}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setValue(kind === 'word' ? e.target.value.replaceAll('\n', ' ') : e.target.value)}
        />
      </label>
      {kind === 'formula' && (
        <div className="inserts">
          {INSERTS.map(([label, text, back]) => (
            <button key={label} aria-label={t.scan.insert(label)} onClick={() => insert(text, back)}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <button className="button" disabled={!written} onClick={() => onChange(spot.page, draft)}>
          {touched ? (queue ? t.scan.saveNext : t.scan.save) : queue ? t.scan.rightNext : t.scan.right}
        </button>
        {queue && (
          <button className="button second" onClick={onSkip}>
            {t.draw.skip}
          </button>
        )}
      </div>
      <div className="row">
        <button className="plain flush" onClick={() => onChange(spot.page, { ...piece, verdict: 'image' })}>
          {t.scan.keep}
        </button>
        <button className="plain" onClick={() => onChange(spot.page, { ...piece, verdict: 'gone' })}>
          {t.scan.remove}
        </button>
      </div>
    </dialog>
  );
}

/** Parçanın çevresi: aynı satırdan komşular da görünür ki okurken bağlam olsun. */
function windowOf(read: ReadPage, { box, size }: Piece) {
  const [x0, y0] = [Math.max(0, Math.floor(box.x0 - 5 * size)), Math.max(0, Math.floor(box.y0 - 0.6 * size))];
  const [x1, y1] = [Math.min(read.width, Math.ceil(box.x1 + 5 * size)), Math.min(read.height, Math.ceil(box.y1 + 0.6 * size))];
  return { x0, y0, width: x1 - x0, height: y1 - y0 };
}

/** İki görüntü aynı ölçüde durur; küçük yazı büyütülür, uzun formül ekranı doldurmaz. */
const sizeOf = (read: ReadPage, piece: Piece) => {
  const { width, height } = windowOf(read, piece);
  return { width: `min(${Math.round(width * 1.25)}px, ${((26 * width) / height).toFixed(1)}dvh)` };
};

function Scanned({ read, piece }: { read: ReadPage; piece: Piece }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const view = windowOf(read, piece);
    const element = canvas.current!;
    [element.width, element.height] = [view.width, view.height];
    const image = new ImageData(view.width, view.height);
    image.data.fill(255);
    for (const other of read.pieces) {
      const [left, top] = [Math.floor(other.box.x0) - view.x0, Math.floor(other.box.y0) - view.y0];
      const { width, height, data } = other.image;
      if (left >= view.width || top >= view.height || left + width <= 0 || top + height <= 0) continue;
      for (let y = Math.max(0, -top); y < Math.min(height, view.height - top); y++) {
        for (let x = Math.max(0, -left); x < Math.min(width, view.width - left); x++) {
          // Komşular soluk durur.
          const ink = (255 - data[y * width + x]!) * (other === piece ? 1 : 0.3);
          const at = ((y + top) * view.width + x + left) * 4;
          for (let c = 0; c < 3; c++) image.data[at + c] = Math.min(image.data[at + c]!, 255 - ink);
        }
      }
    }
    element.getContext('2d')!.putImageData(image, 0, 0);
  }, [read, piece]);
  return <canvas ref={canvas} className="strip" style={sizeOf(read, piece)} />;
}

function Preview({ read, draft, written, hand }: { read: ReadPage; draft: Piece; written: Written | null; hand: Hand }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const view = windowOf(read, draft);
    const element = canvas.current!;
    // Tarama noktasının iki katı: ince kalem ekranda kırılmaz.
    [element.width, element.height] = [view.width * 2, view.height * 2];
    if (!written) return;
    const scene = sceneOf({ ...read, pieces: [draft], figures: [], strokes: [] }, new Map([[draft.id, written]]), POINT);
    const [dx, dy] = [-view.x0 * POINT, -view.y0 * POINT];
    const moved = writeScene(scene, hand, 1).map((p) => {
      if (!p.stamp) return { ...p, path: shift(p.path, dx, dy) };
      const [a, b, c, d, e, f] = p.matrix;
      return { ...p, matrix: [a, b, c, d, e + dx, f + dy] as Matrix };
    });
    paintInk(element, moved, 2 / POINT);
  }, [read, draft, written, hand]);
  return <canvas ref={canvas} className="strip" style={sizeOf(read, draft)} />;
}

/** Yolu kaydırır; sayılar komuttan sonra x, y çiftleri hâlinde gelir. */
function shift(path: number[], dx: number, dy: number): number[] {
  const out = [...path];
  for (let i = 0; i < out.length; ) {
    const count = [2, 2, 6, 4, 0][out[i++]!]!;
    for (let k = 0; k < count; k += 2) {
      out[i + k]! += dx;
      out[i + k + 1]! += dy;
    }
    i += count;
  }
  return out;
}

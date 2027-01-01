import { useEffect, useMemo, useRef, useState } from 'react';
import type { Doc, DocPage } from '../document';
import { compose, readingOf } from '../edit/compose';
import { editsIn, printOf, rewrite, wordsOf, type Edit, type Segment } from '../edit/rewrite';
import { writeScene, type Hand } from '../hand/write';
import type { Texts } from '../i18n';
import { boxOf, text, type Token } from '../notebook/rows';
import { height, overlapX, overlapY, width, type Box } from '../scene/geometry';
import { printPath } from '../scene/svg';
import { paintInk, shiftInk } from './ink-view';
import { ReadingField } from './ReadingField';

/** Sayfada dokunulan yer: satır ve o satırdaki kelimeler. */
export interface EditSpot {
  page: number;
  segment: Segment;
  from: number;
  to: number;
}

interface Props {
  doc: Doc;
  spot: EditSpot;
  hand: Hand;
  t: Texts;
  /** Sayfanın yeni düzeltmeleri. */
  onChange: (page: number, edits: Edit[]) => void;
  onClose: () => void;
}

/** PDF'teki bir kelimeyi, yan yana birkaç kelimeyi ya da formülü değiştirme ve silme. */
export function EditDialog({ doc, spot, hand, t, onChange, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { segment } = spot;
  const page = doc.all.find((p) => p.number === spot.page)!;
  const [chosen, setChosen] = useState({ from: spot.from, to: spot.to });
  // Daha önce birlikte düzeltilmiş kelimeler yine birlikte seçilir.
  const { edits: old, from, to } = useMemo(() => editsIn(segment, page.edits, chosen.from, chosen.to), [segment, page.edits, chosen]);
  const reading = useMemo(() => readingOf(segment, page.edits, from, to), [segment, page.edits, from, to]);
  /** Kullanıcının yazdığı; henüz dokunmadıysa null. */
  const [typed, setTyped] = useState<{ kind: Edit['kind']; value: string } | null>(null);
  const { kind, value } = typed ?? reading;
  const rest = useMemo(() => page.edits.filter((e) => !old.includes(e)), [page.edits, old]);
  const touched = kind !== reading.kind || value.trim() !== reading.value;
  const edit = useMemo((): Edit | null => {
    if (!touched) return null;
    const print = printOf(segment, from, to);
    const ink = compose(kind, value, print);
    return ink && { box: print.box, kind, value: value.trim(), ink, time: Date.now() };
  }, [touched, segment, from, to, kind, value]);
  const shown = useMemo(() => (edit ? [...rest, edit] : page.edits), [rest, edit, page.edits]);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    // Telefonda klavye kendiliğinden açılıp satırı örtmesin.
    if (matchMedia('(pointer: fine)').matches) element.querySelector('textarea')!.select();
    return () => element.close();
  }, []);

  function save() {
    if (!edit) return;
    const print = readingOf(segment, [], from, to);
    // PDF'tekinin aynısı yazıldıysa düzeltme kalkar.
    onChange(spot.page, print.kind === edit.kind && print.value === edit.value ? rest : [...rest, edit]);
  }

  return (
    <dialog
      ref={dialog}
      className="draw fix"
      aria-label={t.edit.title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="draw-head">
        <h2>{t.edit.title}</h2>
        <button className="plain" onClick={onClose}>
          {t.paper.close}
        </button>
      </div>
      <p id="satir">{t.edit.line(spot.page)}</p>
      <Line tokens={segment.tokens} from={from} to={to} onPick={(i) => setChosen(i >= from && i <= to ? { from: i, to: i } : { from: Math.min(from, i), to: Math.max(to, i) })} />
      <p>{t.scan.after}</p>
      <Written page={page} segment={segment} edits={shown} from={from} to={to} hand={hand} />
      {touched && value.trim() !== '' && !edit && <p className="warn">{kind === 'formula' ? t.scan.badFormula : t.scan.badWord}</p>}
      {!typed && reading.kind === 'formula' && reading.value === '' && <p>{t.edit.noLatex}</p>}
      <ReadingField kind={kind} value={value} onKind={(k) => setTyped({ kind: k, value })} onValue={(v) => setTyped({ kind, value: v })} onEnter={save} t={t} />
      <div className="row">
        <button className="button" disabled={!edit} onClick={save}>
          {t.scan.save}
        </button>
      </div>
      <div className="row">
        {!(old.length === 1 && !old[0]!.ink) && (
          <button className="plain flush" onClick={() => onChange(spot.page, [...rest, { box: printOf(segment, from, to).box, kind: 'word', value: '', ink: null, time: Date.now() }])}>
            {t.scan.remove}
          </button>
        )}
        {old.length > 0 && (
          <button className="plain flush" onClick={() => onChange(spot.page, rest)}>
            {t.edit.back}
          </button>
        )}
      </div>
    </dialog>
  );
}

/** PDF'teki satır; kelimelerine dokunup seçimi genişletmek için. */
function Line({ tokens, from, to, onPick }: { tokens: Token[]; from: number; to: number; onPick: (index: number) => void }) {
  const row = boxOf(tokens);
  const { size } = tokens[0]!;
  const em = 1.3;
  return (
    <div className="line" role="group" aria-labelledby="satir">
      {tokens.map((token, i) => {
        const pad = 0.12 * size;
        const view = { x: token.box.x0 - pad, y: row.y0 - pad, w: width(token.box) + 2 * pad, h: height(row) + 2 * pad };
        return (
          <button key={i} aria-pressed={i >= from && i <= to} aria-label={text(token)} onClick={() => onPick(i)}>
            <svg viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} style={{ width: `${(view.w / size) * em}rem` }} aria-hidden="true">
              <path d={printPath(token.glyphs, token.rules)} />
            </svg>
          </button>
        );
      })}
    </div>
  );
}

/** Satırın düzeltilen yerinin el yazısıyla, sayfada duracağı gibi görünüşü. */
function Written({ page, segment, edits, from, to, hand }: { page: DocPage; segment: Segment; edits: readonly Edit[]; from: number; to: number; hand: Hand }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { scene, view } = useMemo(() => {
    const scene = rewrite(page.printed, edits);
    const line = wordsOf(scene).filter((w) => w.segment === segment);
    const all = line.map((w) => w.box).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
    const spot = boxOf(line.filter((w) => w.to >= from && w.from <= to));
    const { size } = segment.tokens[0]!;
    // Komşu kelimeler de görünür; uzun satırda yalnızca yakındakiler, yoksa yazı ufacık kalır.
    const view = { x0: Math.max(all.x0 - 0.5 * size, spot.x0 - 9 * size), x1: Math.min(all.x1 + 0.5 * size, spot.x1 + 9 * size), y0: all.y0 - 0.5 * size, y1: all.y1 + 0.5 * size };
    const own = new Set(line.flatMap((w) => w.glyphs));
    const near = (b: Box) => overlapX(b, view) > 0 && overlapY(b, view) > 0;
    return { scene: { ...scene, glyphs: scene.glyphs.filter((g) => own.has(g)), rules: scene.rules.filter((r) => near(r.box)) }, view };
  }, [page.printed, segment, edits, from, to]);
  /** Yazı ekranda PDF'tekinin iki katı durur, tuval de onun iki katı sıklıktadır. */
  const scale = 22 / segment.tokens[0]!.size;
  useEffect(() => {
    const element = canvas.current!;
    [element.width, element.height] = [Math.ceil(width(view) * scale * 2), Math.ceil(height(view) * scale * 2)];
    paintInk(element, shiftInk(writeScene(scene, hand, page.number), -view.x0, -view.y0), scale * 2);
  }, [scene, view, scale, hand, page.number]);
  return <canvas ref={canvas} className="strip" style={{ width: `min(${Math.round(width(view) * scale)}px, ${((24 * width(view)) / height(view)).toFixed(1)}dvh)` }} />;
}

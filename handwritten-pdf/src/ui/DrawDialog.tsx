import { useEffect, useMemo, useRef, useState } from 'react';
import { KNOWN, reader, type Alphabet } from '../hand/alphabet';
import type { Drawing } from '../hand/ink';
import type { Texts } from '../i18n';
import { GROUPS, groupOf, type Entry } from '../scene/inventory';
import { svgPath } from '../scene/svg';
import { drawingPath, thumbView } from './ink-view';
import { BASIC, isLined, neededFor, nextLetter, wanted } from './letters';
import { Pad } from './Pad';

interface Props {
  alphabet: Alphabet;
  /** Açık PDF'teki semboller; PDF yoksa boş. */
  entries: Entry[];
  pen: number;
  t: Texts;
  onChange: (sym: string, samples: readonly Drawing[]) => boolean;
  onClose: () => void;
}

/** Harf çizme. Geniş ekranda sayfanın yanındaki panelde durur: kaydedilen harf sayfada hemen görünür. Dar ekranda penceredir. */
export function DrawDialog(props: Props & { beside: boolean }) {
  const { beside, onClose, t } = props;
  const frame = useRef<HTMLDialogElement & HTMLDivElement>(null);
  useEffect(() => {
    const element = frame.current!;
    if (beside) return element.focus({ preventScroll: true });
    element.showModal();
    return () => element.close();
  }, [beside]);
  const common = { ref: frame, 'aria-label': t.draw.title };
  return beside ? (
    <div {...common} className="draw beside" role="region" tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <Drawer {...props} />
    </div>
  ) : (
    <dialog
      {...common}
      className="draw"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <Drawer {...props} />
    </dialog>
  );
}

function Drawer({ alphabet, entries, pen, t, onChange, onClose }: Props) {
  const needed = useMemo(() => (entries.length > 0 ? neededFor(entries) : BASIC), [entries]);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [chosen, setChosen] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<Drawing>([]);
  const [failed, setFailed] = useState(false);
  const [everything, setEverything] = useState(false);
  const resolve = useMemo(() => reader(alphabet), [alphabet]);
  const ready = useMemo(() => reader({}), []);

  const sym = chosen ?? nextLetter(needed, alphabet, skipped);
  const samples = sym === null ? [] : (alphabet[sym] ?? []);
  const done = needed.filter((s) => (alphabet[s]?.length ?? 0) > 0).length;

  function onKeyDown(e: globalThis.KeyboardEvent) {
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) save();
    if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey)) setDrawing(drawing.slice(0, -1));
  }
  const latest = useRef(onKeyDown);
  latest.current = onKeyDown;
  const top = useRef<HTMLDivElement>(null);
  // Odak çoğunlukla pencerenin kendisindedir; tuşlar oradan dinlenir.
  useEffect(() => {
    const element = top.current!.parentElement!;
    const listen = (e: globalThis.KeyboardEvent) => latest.current(e);
    element.addEventListener('keydown', listen);
    return () => element.removeEventListener('keydown', listen);
  }, []);

  function pick(next: string | null) {
    setChosen(next);
    setDrawing([]);
    // Sembol listenin aşağısından seçildiyse çizim kutusu yeniden görünür.
    if (next !== null) top.current!.scrollIntoView({ block: 'start' });
  }

  function save() {
    if (sym === null || drawing.length === 0) return;
    setFailed(!onChange(sym, [...samples, drawing]));
    pick(null);
  }

  function skip() {
    if (sym !== null) setSkipped(new Set([...skipped, sym]));
    pick(null);
  }

  return (
    <>
      <div className="draw-head" ref={top}>
        <h2>{t.draw.title}</h2>
        <button className="plain" onClick={onClose}>
          {t.draw.close}
        </button>
      </div>
      <progress value={done} max={needed.length} aria-label={t.draw.progress(done, needed.length)} />
      <p>{entries.length > 0 ? t.draw.progress(done, needed.length) : t.draw.progressBasic(done, needed.length)}</p>
      {failed && <p className="warn">{t.draw.notSaved}</p>}

      {sym === null ? (
        <p className="finished">{skipped.size > 0 ? t.draw.finishedSkipped(skipped.size) : t.draw.finished}</p>
      ) : (
        <div className="desk">
          <div className="target">
            <Reference sym={sym} entries={entries} ready={ready(sym)?.samples[0]} />
            <p>
              {t.draw.sample(samples.length + 1, Math.max(wanted(sym), samples.length + 1))}
              <br />
              {isLined(sym) ? t.draw.onLine : t.draw.anySize}
            </p>
          </div>
          <Pad drawing={drawing} pen={pen} lined={isLined(sym)} label={t.draw.pad(sym)} onStroke={(s) => setDrawing((d) => [...d, s])} />
          <div className="tools">
            <button onClick={() => setDrawing(drawing.slice(0, -1))} disabled={drawing.length === 0}>
              {t.draw.undo}
            </button>
            <button onClick={() => setDrawing([])} disabled={drawing.length === 0}>
              {t.draw.clear}
            </button>
            <button onClick={skip}>{t.draw.skip}</button>
            <button className="button" onClick={save} disabled={drawing.length === 0}>
              {t.draw.save}
            </button>
          </div>
          {samples.length > 0 && (
            <ul className="samples" aria-label={t.draw.samples}>
              {samples.map((sample, i) => (
                <li key={i}>
                  <Thumb drawing={sample} pen={pen} />
                  <button
                    aria-label={t.draw.remove(i + 1)}
                    onClick={() => {
                      setFailed(!onChange(sym, samples.filter((_, k) => k !== i)));
                      setChosen(sym);
                    }}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <h3>{t.draw.choose}</h3>
      <p>{t.draw.legend}</p>
      {GROUPS.map((group) => {
        const list = (everything ? [...new Set([...needed, ...KNOWN])] : needed).filter((s) => groupOf(s) === group);
        return (
          list.length > 0 && (
            <div key={group}>
              <h4>{t.groups[group]}</h4>
              <ul className="symbols">
                {list.map((s) => {
                  const shown = resolve(s);
                  return (
                    <li key={s}>
                      <button aria-label={s} aria-current={s === sym} className={shown?.own ? 'own' : undefined} onClick={() => pick(s)}>
                        {shown ? <Thumb drawing={shown.samples[0]!} pen={pen} /> : <span>{s}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )
        );
      })}
      {!everything && (
        <button className="plain" onClick={() => setEverything(true)}>
          {t.draw.everything}
        </button>
      )}
    </>
  );
}

export const Thumb = ({ drawing, pen }: { drawing: Drawing; pen: number }) => (
  <svg viewBox={thumbView(drawing)} aria-hidden="true">
    <path d={drawingPath(drawing, pen)} />
  </svg>
);

/** Çizilecek sembol: varsa PDF'teki basılı şekli, yoksa hazır çizimi. */
function Reference({ sym, entries, ready }: { sym: string; entries: Entry[]; ready: Drawing | undefined }) {
  const printed = entries.find((e) => e.sym === sym && e.sample.outline.length > 0)?.sample;
  if (printed) {
    const { box, size } = printed;
    const right = printed.barFrom ?? box.x1;
    const side = Math.max(right - box.x0, box.y1 - box.y0, size * 0.72) * 1.1;
    return (
      <svg className="reference" viewBox={`${(box.x0 + right - side) / 2} ${(box.y0 + box.y1 - side) / 2} ${side} ${side}`} aria-hidden="true">
        <path d={svgPath(printed.outline)} />
      </svg>
    );
  }
  if (/^[\w.,;:'"!?()[\]{}+\-/<>]$/.test(sym) || !ready) return <span className="reference">{sym}</span>;
  return (
    <svg className="reference" viewBox={thumbView(ready)} aria-hidden="true">
      <path d={drawingPath(ready, 0.055)} />
    </svg>
  );
}

import '../pdf/worker';
import { lazy, Suspense, useDeferredValue, useMemo, useState } from 'react';
import { backgroundOf, notebookOf, paceFor, withPage, writePage, writeSheet, type Doc } from '../document';
import type { Alphabet } from '../hand/alphabet';
import type { Layout } from '../hand/store';
import { createHand, type Hand, type Style } from '../hand/write';
import type { Texts } from '../i18n';
import { SIZES } from '../notebook/paper';
import { storyOf } from '../notebook/story';
import { writeNotebook, writePdf } from '../pdf/export';
import { height } from '../scene/geometry';
import type { Entry } from '../scene/inventory';
import { svgPath } from '../scene/svg';
import { ASSETS, download } from './browser';
import type { Spot } from './FixDialog';
import { Notebook, Pages, type View } from './Pages';
import { partId, Parts, partsOf } from './Parts';
import { doubtfulSpots, ScanCard } from './ScanCard';
import { loadFixDialog, useScan } from './useScan';

export { openDocument } from '../document';

const FixDialog = lazy(loadFixDialog);
const PAPERS = ['lined', 'squared', 'plain'] as const;
const INKS = ['#1b2f7a', '#17181c', '#1f56c4', null] as const;
const spotKey = ({ page, id }: Spot) => `${page}/${id}`;

export interface WorkProps {
  doc: Doc;
  file: File;
  onDoc: (change: (doc: Doc) => Doc) => void;
  entries: Entry[];
  alphabet: Alphabet;
  style: Style;
  onStyle: (style: Style) => void;
  layout: Layout;
  onLayout: (layout: Layout) => void;
  t: Texts;
}

/** Açık PDF: taranmışsa okunması, el yazısına çevrilmiş hâli, ayarlar ve indirme. Kendi kodu PDF açılırken iner. */
export function Work({ doc, file, onDoc, entries, alphabet, style, onStyle, layout, onLayout, t }: WorkProps) {
  const scan = useScan(doc, file, ASSETS, (page) => onDoc((old) => withPage(old, page)));
  /** Düzeltilen yer; sırayla bakılıyorsa bu turda bakılmış olanlar `seen` içindedir. */
  const [fixing, setFixing] = useState<{ spot: Spot; seen: ReadonlySet<string> | null } | null>(null);
  // Kaydırıcı sürüklenirken sayfa ona yetişmeye çalışmaz, boş anda yeniden yazılır.
  const shown = useDeferredValue(style);
  const hand = useMemo(() => createHand(alphabet, shown), [alphabet, shown]);
  const queue = fixing?.seen ? [fixing.spot, ...doubtfulSpots(doc).filter((s) => spotKey(s) !== spotKey(fixing.spot) && !fixing.seen!.has(spotKey(s)))] : null;
  /** Sıradaki şüpheli yere geçer; kalmadıysa pencere kapanır. */
  function goOn() {
    const next = queue?.[1];
    setFixing(fixing?.seen && next ? { spot: next, seen: new Set([...fixing.seen, spotKey(fixing.spot)]) } : null);
  }

  return (
    <>
      <ScanCard doc={doc} state={scan.state} onStart={() => void scan.start()} onStop={scan.stop} onReview={(spot) => setFixing({ spot, seen: new Set() })} t={t} />
      {entries.length === 0 && !doc.pages.some((p) => p.scan) && <p className="warn">{t.noText}</p>}
      {entries.length > 0 && (
        <Result
          doc={doc}
          entries={entries}
          alphabet={alphabet}
          hand={hand}
          style={style}
          onStyle={onStyle}
          layout={layout}
          onLayout={onLayout}
          onFix={(spot) => setFixing({ spot, seen: null })}
          t={t}
        />
      )}
      {fixing && (
        <Suspense>
          <FixDialog
            key={spotKey(fixing.spot)}
            doc={doc}
            spot={fixing.spot}
            hand={hand}
            queue={queue}
            seen={fixing.seen?.size ?? 0}
            t={t}
            onChange={(page, piece) => {
              void scan.change(page, piece);
              goOn();
            }}
            onSkip={goOn}
            onClose={() => setFixing(null)}
          />
        </Suspense>
      )}
    </>
  );
}

interface ResultProps extends Omit<WorkProps, 'file' | 'onDoc'> {
  hand: Hand;
  onFix: (spot: Spot) => void;
}

/** Defter düzeni: bölümlerin sırası, çıkarılanlar ve bunlardan dizilen sayfalar. */
function useNotebook(doc: Doc, alphabet: Alphabet, { notebook, paper }: Layout) {
  const story = useMemo(() => (notebook ? storyOf(doc.pages.map((p) => p.scene)) : null), [doc, notebook]);
  const pace = useMemo(() => (story ? paceFor(story, alphabet) : 1), [story, alphabet]);
  const initial = useMemo(() => partsOf(story?.blocks ?? []), [story]);
  /** Kullanıcının değiştirdiği sıra ve çıkardıkları; dokunmadıysa null. */
  const [order, setOrder] = useState<readonly string[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const parts = useMemo(() => {
    if (!order) return initial;
    const known = new Map(initial.map((part) => [partId(part), part]));
    return order.flatMap((id) => (known.has(id) ? [known.get(id)!] : []));
  }, [initial, order]);
  // Sayfa numarası ve yinelenen başlıklar baştan çıkarılmıştır ama listede görünür.
  const skipped = useMemo(() => chosen ?? new Set(initial.filter((part) => part[0]!.extra).map(partId)), [initial, chosen]);
  const sheets = useMemo(
    () => (story ? notebookOf({ story, pace }, parts.filter((part) => !skipped.has(partId(part))).flat(), paper) : []),
    [story, pace, parts, skipped, paper],
  );
  return {
    sheets,
    list: {
      parts,
      skipped,
      changed: order !== null || chosen !== null,
      onMove(index: number, by: -1 | 1) {
        const ids = parts.map(partId);
        const [id] = ids.splice(index, 1);
        ids.splice(index + by, 0, id!);
        setOrder(ids);
      },
      onSkip(id: string, skip: boolean) {
        const next = new Set(skipped);
        if (skip) next.add(id);
        else next.delete(id);
        setChosen(next);
      },
      onReset() {
        setOrder(null);
        setChosen(null);
      },
    },
  };
}

/** Çevrilmiş PDF: ayarlar, indirme ve sayfalar. */
function Result({ doc, entries, alphabet, hand, style, onStyle, layout, onLayout, onFix, t }: ResultProps) {
  const [view, setView] = useState<View>('hand');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const arranged = useDeferredValue(layout);
  const { sheets, list } = useNotebook(doc, alphabet, arranged);
  const { paper } = layout;

  async function save() {
    setBusy(true);
    setFailed(false);
    // Düğmenin "hazırlanıyor" hâli çizilsin diye tarayıcıya sıra verilir.
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const background = await backgroundOf(doc);
      const data = arranged.notebook
        ? await writeNotebook(
            background,
            doc.pages.map((page) => page.transform),
            sheets.map((sheet) => ({ placed: writeSheet(sheet, hand), clips: sheet.clips })),
            arranged.paper,
          )
        : await writePdf(
            background,
            doc.pages.map((page) => ({ transform: page.transform, placed: writePage(page, hand) })),
          );
      download(data as Uint8Array<ArrayBuffer>, 'application/pdf', `${doc.name.replace(/\.pdf$/i, '')}${arranged.notebook ? t.notebook.suffix : t.result.suffix}.pdf`);
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
    setBusy(false);
  }

  return (
    <>
      <section className="card">
        <h2 className="file">{doc.name}</h2>
        <p>{t.result.summary(doc.pages.length, entries.length)}</p>
        <div className="settings">
          <fieldset>
            <legend>{t.notebook.layout}</legend>
            {([false, true] as const).map((notebook) => (
              <label key={String(notebook)} className="choice">
                <input type="radio" name="layout" checked={layout.notebook === notebook} onChange={() => onLayout({ ...layout, notebook })} />
                {t.notebook.layouts[notebook ? 'notebook' : 'same']}
              </label>
            ))}
          </fieldset>
          {layout.notebook && (
            <>
              <fieldset>
                <legend>{t.notebook.paper}</legend>
                {PAPERS.map((kind) => (
                  <label key={kind} className="choice">
                    <input type="radio" name="paper" checked={paper.kind === kind} onChange={() => onLayout({ ...layout, paper: { ...paper, kind } })} />
                    {t.notebook.papers[kind]}
                  </label>
                ))}
              </fieldset>
              <label>
                {t.notebook.size}
                <input
                  type="range"
                  min={SIZES.least}
                  max={SIZES.most}
                  step={SIZES.step}
                  value={paper.pitch}
                  onChange={(e) => onLayout({ ...layout, paper: { ...paper, pitch: Number(e.target.value) } })}
                />
              </label>
            </>
          )}
          <label>
            {t.result.mess}
            <input type="range" min={0} max={1} step={0.05} value={style.mess} onChange={(e) => onStyle({ ...style, mess: Number(e.target.value) })} />
          </label>
          <label>
            {t.result.pen}
            <input type="range" min={0.4} max={1.2} step={0.05} value={style.pen} onChange={(e) => onStyle({ ...style, pen: Number(e.target.value) })} />
          </label>
          <fieldset>
            <legend>{t.result.ink}</legend>
            {INKS.map((ink, i) => (
              <label key={ink} className="choice">
                <input type="radio" name="ink" checked={style.ink === ink} onChange={() => onStyle({ ...style, ink })} />
                <span style={{ background: ink ?? 'conic-gradient(#c81e1e, #1f8a3b, #1f56c4, #c81e1e)' }} />
                {t.result.inks[i]}
              </label>
            ))}
          </fieldset>
        </div>
        <div className="row">
          <button className="button" onClick={() => void save()} disabled={busy}>
            {busy ? t.result.saving : t.result.save}
          </button>
          <button className="button second" onClick={() => onStyle({ ...style, seed: (style.seed % 1_000_000) + 1 })}>
            {t.result.again}
          </button>
        </div>
        {failed && <p className="warn">{t.result.saveFailed}</p>}
        {arranged.notebook && layout.notebook && (
          <>
            <p className="count">{t.notebook.pages(sheets.length)}</p>
            <button className="plain flush fold" aria-expanded={editing} onClick={() => setEditing(!editing)}>
              {t.notebook.parts}
            </button>
            {editing && <Parts {...list} t={t} />}
          </>
        )}
        <Unknown entries={entries} t={t} />
      </section>
      <div className="tabs" role="group" aria-label={t.result.view}>
        {(['hand', 'original'] as const).map((v) => (
          <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>
            {t.result.views[v]}
          </button>
        ))}
      </div>
      {arranged.notebook && view === 'hand' ? (
        <Notebook doc={doc} sheets={sheets} paper={arranged.paper} hand={hand} t={t} />
      ) : (
        <Pages doc={doc} hand={hand} view={view} onFix={onFix} t={t} />
      )}
    </>
  );
}

/** Tanınmayan şekiller asla sessizce geçilmez: kaç tane oldukları ve nasıl göründükleri burada yazar. */
function Unknown({ entries, t }: { entries: Entry[]; t: Texts }) {
  const unknown = entries.filter((e) => e.sym === null);
  if (unknown.length === 0) return null;
  return (
    <>
      <p className="warn">{t.someUnknown(unknown.length)}</p>
      <ul className="symbols">
        {unknown.map(({ sample, count }) => {
          const { box, outline, size } = sample;
          const side = Math.max(box.x1 - box.x0, height(box), size);
          return (
            <li key={`${sample.font}:${sample.code}`}>
              <svg viewBox={`${(box.x0 + box.x1 - side) / 2} ${(box.y0 + box.y1 - side) / 2} ${side} ${side}`} aria-hidden="true">
                <path d={svgPath(outline)} />
              </svg>
              <small>{t.times(count)}</small>
            </li>
          );
        })}
      </ul>
    </>
  );
}

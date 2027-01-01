import '../pdf/worker';
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { backgroundOf, notebookOf, paceFor, withPage, writePage, writeSheet, type Doc } from '../document';
import type { Alphabet } from '../hand/alphabet';
import type { Layout } from '../hand/store';
import { createHand, type Style } from '../hand/write';
import type { Texts } from '../i18n';
import { SIZES } from '../notebook/paper';
import { storyOf } from '../notebook/story';
import { writeNotebook, writePdf } from '../pdf/export';
import { height } from '../scene/geometry';
import type { Entry } from '../scene/inventory';
import { svgPath } from '../scene/svg';
import { ASSETS, download } from './browser';
import type { Spot } from './FixDialog';
import { Group, type Tab } from './Group';
import { Handwriting } from './Handwriting';
import { Icon, type IconName } from './Icon';
import { Notebook, Pages, Preview, type View } from './Pages';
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
  /** Başka PDF açma ve dil düğmeleri. */
  actions: ReactNode;
  /** Kullanıcının alfabesiyle ilgili ayarlar. */
  letters: ReactNode;
  /** Ayarların yerine geçen çizim paneli; kapalıysa null. */
  drawing: ReactNode;
  onHome: () => void;
  t: Texts;
}

/**
 * Açık PDF'in çalışma masası: geniş ekranda solda ayarlar, sağda sayfalar yan yana durur. Telefonda sayfa üstte kalır,
 * ayarlar alttaki sekmelerden açılır. Her değişiklik sayfada hemen görünür. Kendi kodu PDF açılırken iner.
 */
export function Work({ doc, file, onDoc, entries, alphabet, style, onStyle, layout, onLayout, actions, letters, drawing, onHome, t }: WorkProps) {
  const scan = useScan(doc, file, ASSETS, (page) => onDoc((old) => withPage(old, page)));
  /** Düzeltilen yer; sırayla bakılıyorsa bu turda bakılmış olanlar `seen` içindedir. */
  const [fixing, setFixing] = useState<{ spot: Spot; seen: ReadonlySet<string> | null } | null>(null);
  const [view, setView] = useState<View>('hand');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const scanned = doc.pages.some((p) => p.scan);
  /** Telefonda açık olan sekme. Taranmış PDF önce okunmalı, o yüzden onun sekmesiyle başlar. */
  const [tab, setTab] = useState<Tab | null>(scanned ? 'scan' : null);
  // Yeni açılan bölüm, öncekinin kaydırıldığı yerden değil başından görünür.
  const side = useRef<HTMLElement>(null);
  const drawingOpen = drawing !== null;
  useEffect(() => void (side.current!.scrollTop = 0), [tab, drawingOpen]);
  // Kaydırıcı sürüklenirken sayfa ona yetişmeye çalışmaz, boş anda yeniden yazılır.
  const shown = useDeferredValue(style);
  const hand = useMemo(() => createHand(alphabet, shown), [alphabet, shown]);
  const arranged = useDeferredValue(layout);
  const { sheets, list } = useNotebook(doc, alphabet, arranged);
  // Hiç okunmamış taramada deftere yazılacak bir şey yoktur; sayfaların kendisi görünür.
  const empty = entries.length === 0;
  const notebook = arranged.notebook && !empty;
  const spots = doubtfulSpots(doc);
  const queue = fixing?.seen ? [fixing.spot, ...spots.filter((s) => spotKey(s) !== spotKey(fixing.spot) && !fixing.seen!.has(spotKey(s)))] : null;
  /** Sıradaki şüpheli yere geçer; kalmadıysa pencere kapanır. */
  function goOn() {
    const next = queue?.[1];
    setFixing(fixing?.seen && next ? { spot: next, seen: new Set([...fixing.seen, spotKey(fixing.spot)]) } : null);
  }

  async function save() {
    setBusy(true);
    setFailed(false);
    // Düğmenin "hazırlanıyor" hâli çizilsin diye tarayıcıya sıra verilir.
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const background = await backgroundOf(doc);
      const data = notebook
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
      download(data as Uint8Array<ArrayBuffer>, 'application/pdf', `${doc.name.replace(/\.pdf$/i, '')}${notebook ? t.notebook.suffix : t.result.suffix}.pdf`);
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
    setBusy(false);
  }

  const tabs: [Tab, IconName, string][] = [
    ...(scanned ? [['scan', 'scan', t.scan.tab] as [Tab, IconName, string]] : []),
    ['letters', 'letters', t.letters.tab],
    ['layout', 'layout', t.notebook.tab],
    ['pen', 'pen', t.result.title],
  ];

  return (
    <div className="work" data-tab={tab ?? undefined}>
      <header className="bar">
        <button className="home" aria-label={t.home} onClick={onHome}>
          <Icon name="back" />
          <Handwriting text={t.brand} alphabet={alphabet} />
        </button>
        <div className="doc">
          <h1 className="file">{doc.name}</h1>
          <p>{t.result.summary(doc.pages.length, entries.length)}</p>
        </div>
        {actions}
        <button className="button save-pdf" aria-label={busy ? t.result.saving : t.result.save} onClick={() => void save()} disabled={busy || empty}>
          <Icon name="save" />
          <span>{busy ? t.result.saving : t.result.save}</span>
        </button>
      </header>

      <aside ref={side} id="settings" className="side" aria-label={t.result.settings}>
        {drawing ?? (
          <>
            <ScanCard doc={doc} state={scan.state} onStart={() => void scan.start()} onStop={scan.stop} onReview={(spot) => setFixing({ spot, seen: new Set() })} t={t} />
            <Group tab="letters" title={t.letters.title}>
              {letters}
            </Group>
            <LayoutSettings layout={layout} onLayout={onLayout} t={t}>
              {notebook && layout.notebook && (
                <>
                  <p className="count">{t.notebook.pages(sheets.length)}</p>
                  <PartsFold list={list} t={t} />
                </>
              )}
            </LayoutSettings>
            <PenSettings style={style} onStyle={onStyle} t={t} />
          </>
        )}
      </aside>

      <Preview view={view} onView={setView} count={notebook && view === 'hand' ? sheets.length : doc.pages.length} t={t}>
        <div className="notes" role="status">
          {failed && <p className="warn">{t.result.saveFailed}</p>}
          {empty && !scanned && <p className="warn">{t.noText}</p>}
          <Unknown entries={entries} t={t} />
        </div>
        {notebook && view === 'hand' ? (
          <Notebook doc={doc} sheets={sheets} paper={arranged.paper} hand={hand} t={t} />
        ) : (
          <Pages doc={doc} hand={hand} view={view} onFix={(spot) => setFixing({ spot, seen: null })} t={t} />
        )}
      </Preview>

      <nav className="dock" aria-label={t.result.settings}>
        {tabs.map(([id, icon, label]) => (
          <button key={id} data-tab={id} aria-controls="settings" aria-expanded={tab === id} onClick={() => setTab(tab === id ? null : id)}>
            <Icon name={icon} />
            {label}
            {id === 'scan' && spots.length > 0 && <b>{spots.length}</b>}
          </button>
        ))}
      </nav>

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
    </div>
  );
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

function PartsFold({ list, t }: { list: ReturnType<typeof useNotebook>['list']; t: Texts }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <button className="plain flush fold" aria-expanded={editing} onClick={() => setEditing(!editing)}>
        {t.notebook.parts}
      </button>
      {editing && <Parts {...list} t={t} />}
    </>
  );
}

interface SliderProps {
  label: string;
  ends: readonly string[];
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}

const Slider = ({ label, ends, onChange, ...range }: SliderProps) => (
  <label className="slider">
    <span>{label}</span>
    <input type="range" {...range} onChange={(e) => onChange(Number(e.target.value))} />
    <small aria-hidden="true">
      <span>{ends[0]}</span>
      <span>{ends[1]}</span>
    </small>
  </label>
);

/** Sayfa düzeninin küçük resmi: ya PDF'in kendisi ya çizgili defter. */
const LayoutArt = ({ notebook }: { notebook: boolean }) => (
  <svg viewBox="0 0 44 56" aria-hidden="true">
    {notebook ? (
      <>
        <path className="rule" d="M0 12H44M0 20H44M0 28H44M0 36H44M0 44H44" />
        <path className="margin" d="M9 0V56" />
        <path className="ink" d="M13 11q3-5 5 0t5 0 5 0 5 0M13 19q2-4 4 0t4 0 4 0M13 35q3-5 5 0t5 0 5 0 5 0 4 0M13 43q2-4 4 0t4 0" />
      </>
    ) : (
      <path className="ink" d="M12 9q2-4 4 0t4 0 4 0 4 0M7 18q2-3 4 0t4 0 4 0 4 0 4 0 4 0 4 0M7 24q2-3 4 0t4 0 4 0M16 33q2-4 4 0t4 0 4 0M7 42q2-3 4 0t4 0 4 0 4 0 4 0 4 0 4 0M7 48q2-3 4 0t4 0 4 0 4 0" />
    )}
  </svg>
);

/** Aynı sayfa düzeni ya da defter; defterse kâğıdı ve yazı boyu. */
function LayoutSettings({ layout, onLayout, children, t }: Pick<WorkProps, 'layout' | 'onLayout' | 't'> & { children: ReactNode }) {
  const { paper } = layout;
  return (
    <Group tab="layout" title={t.notebook.layout}>
      <fieldset className="tiles two" aria-label={t.notebook.layout}>
        {([false, true] as const).map((notebook) => (
          <label key={String(notebook)}>
            <input type="radio" name="layout" checked={layout.notebook === notebook} onChange={() => onLayout({ ...layout, notebook })} />
            <LayoutArt notebook={notebook} />
            {t.notebook.layouts[notebook ? 'notebook' : 'same']}
          </label>
        ))}
      </fieldset>
      {layout.notebook && (
        <>
          <fieldset className="tiles">
            <legend>{t.notebook.paper}</legend>
            {PAPERS.map((kind) => (
              <label key={kind}>
                <input type="radio" name="paper" checked={paper.kind === kind} onChange={() => onLayout({ ...layout, paper: { ...paper, kind } })} />
                <i className="sheet" data-kind={kind} />
                {t.notebook.papers[kind]}
              </label>
            ))}
          </fieldset>
          <Slider
            label={t.notebook.size}
            ends={t.notebook.sizeEnds}
            min={SIZES.least}
            max={SIZES.most}
            step={SIZES.step}
            value={paper.pitch}
            onChange={(pitch) => onLayout({ ...layout, paper: { ...paper, pitch } })}
          />
        </>
      )}
      {children}
    </Group>
  );
}

/** Kalem ve mürekkep; "yeniden yaz" aynı ayarla başka bir dağılım verir. */
function PenSettings({ style, onStyle, t }: Pick<WorkProps, 'style' | 'onStyle' | 't'>) {
  return (
    <Group tab="pen" title={t.result.title}>
      <Slider label={t.result.mess} ends={t.result.messEnds} min={0} max={1} step={0.05} value={style.mess} onChange={(mess) => onStyle({ ...style, mess })} />
      <Slider label={t.result.pen} ends={t.result.penEnds} min={0.4} max={1.2} step={0.05} value={style.pen} onChange={(pen) => onStyle({ ...style, pen })} />
      <fieldset className="inks">
        <legend>
          {t.result.ink}: <span>{t.result.inks[INKS.indexOf(style.ink as (typeof INKS)[number])]}</span>
        </legend>
        {INKS.map((ink, i) => (
          <label key={ink} title={t.result.inks[i]}>
            <input type="radio" name="ink" aria-label={t.result.inks[i]} checked={style.ink === ink} onChange={() => onStyle({ ...style, ink })} />
            <i style={{ background: ink ?? 'conic-gradient(#c81e1e, #e0a100, #1f8a3b, #1f56c4, #c81e1e)' }} />
          </label>
        ))}
      </fieldset>
      <button className="button second again" onClick={() => onStyle({ ...style, seed: (style.seed % 1_000_000) + 1 })}>
        <Icon name="again" />
        {t.result.again}
      </button>
    </Group>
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

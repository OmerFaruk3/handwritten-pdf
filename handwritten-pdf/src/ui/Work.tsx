import '../pdf/worker';
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { backgroundOf, notebookOf, paceFor, withPage, withPages, writePage, writeSheet, type Doc } from '../document';
import { formatPages, parsePages } from '../edit/pages';
import type { Alphabet } from '../hand/alphabet';
import type { Layout } from '../hand/store';
import type { Freedom } from '../hand/sway';
import { createHand, type Style } from '../hand/write';
import type { Texts } from '../i18n';
import { SIZES } from '../notebook/paper';
import { storyOf } from '../notebook/story';
import { writeImages, writeNotebook, writePdf, type PageImage } from '../pdf/export';
import { height } from '../scene/geometry';
import type { Entry } from '../scene/inventory';
import { svgPath } from '../scene/svg';
import { ASSETS, download } from './browser';
import type { EditSpot } from './EditDialog';
import type { Spot } from './FixDialog';
import { Group, type Tab } from './Group';
import { Handwriting } from './Handwriting';
import { Icon, type IconName } from './Icon';
import { Notebook, Pages, Preview, type View } from './Pages';
import { partId, Parts, partsOf, type Part } from './Parts';
import { drawPicture, pagePictures, sheetPictures } from './raster';
import { doubtfulSpots, ScanCard } from './ScanCard';
import { useTexture } from './texture';
import { useEdits } from './useEdits';
import { loadEditDialog, loadFixDialog, useScan } from './useScan';
import { zip } from './zip';

export { openDocument } from '../document';

const FixDialog = lazy(loadFixDialog);
const EditDialog = lazy(loadEditDialog);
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
  const edits = useEdits(doc, file, onDoc);
  /** PDF'te dokunulan kelime. */
  const [editing, setEditing] = useState<EditSpot | null>(null);
  const edit = useCallback((spot: EditSpot) => setEditing(spot), []);
  const [view, setView] = useState<View>('hand');
  /** Hazırlanan dosya; sayfalar resme çevriliyorsa kaçının bittiği. */
  const [busy, setBusy] = useState<{ kind: 'pdf' | 'images'; done: number; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const scanned = doc.pages.some((p) => p.scan);
  /** Telefonda açık olan sekme. Taranmış PDF önce okunmalı, o yüzden onun sekmesiyle başlar. */
  const [picked, setTab] = useState<Tab | null>(scanned ? 'scan' : null);
  // Seçilen sayfalar arasında taranmış olan kalmadıysa onun sekmesi de yoktur.
  const tab = picked === 'scan' && !scanned ? null : picked;
  // Yeni açılan bölüm, öncekinin kaydırıldığı yerden değil başından görünür.
  const side = useRef<HTMLElement>(null);
  const drawingOpen = drawing !== null;
  useEffect(() => void (side.current!.scrollTop = 0), [tab, drawingOpen]);
  // Kaydırıcı sürüklenirken sayfa ona yetişmeye çalışmaz, boş anda yeniden yazılır.
  const shown = useDeferredValue(style);
  const hand = useMemo(() => createHand(alphabet, shown), [alphabet, shown]);
  const arranged = useDeferredValue(layout);
  const { free, tired, strikes, seed } = shown;
  // Kalemin kalınlığı ya da rengi değişince defter yeniden dizilmez.
  const freedom = useMemo(() => ({ free, tired, strikes, seed }), [free, tired, strikes, seed]);
  const { sheets, list } = useNotebook(doc, alphabet, arranged, freedom);
  // Hiç okunmamış taramada deftere yazılacak bir şey yoktur; sayfaların kendisi görünür.
  const empty = entries.length === 0;
  const notebook = arranged.notebook && !empty;
  const texture = useTexture(arranged.aged);
  // Pencere açıldığında bekletmesin diye dizgi önceden iner.
  useEffect(() => {
    const timer = setTimeout(() => void loadEditDialog().catch(() => {}), 1500);
    return () => clearTimeout(timer);
  }, []);
  const spots = doubtfulSpots(doc);
  const queue = fixing?.seen ? [fixing.spot, ...spots.filter((s) => spotKey(s) !== spotKey(fixing.spot) && !fixing.seen!.has(spotKey(s)))] : null;
  /** Sıradaki şüpheli yere geçer; kalmadıysa pencere kapanır. */
  function goOn() {
    const next = queue?.[1];
    setFixing(fixing?.seen && next ? { spot: next, seen: new Set([...fixing.seen, spotKey(fixing.spot)]) } : null);
  }

  async function save(kind: 'pdf' | 'images') {
    const name = `${doc.name.replace(/\.pdf$/i, '')}${notebook ? t.notebook.suffix : t.result.suffix}`;
    setBusy({ kind, done: 0, total: 0 });
    setFailed(false);
    // Düğmenin "hazırlanıyor" hâli çizilsin diye tarayıcıya sıra verilir.
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      if (kind === 'images' || arranged.aged) {
        const pictures = notebook ? sheetPictures(doc, sheets, arranged.paper, hand) : pagePictures(doc, hand);
        const pages: PageImage[] = [];
        for (const picture of pictures) {
          setBusy({ kind, done: pages.length, total: pictures.length });
          pages.push(await drawPicture(picture(), arranged.aged));
        }
        if (kind === 'pdf') download((await writeImages(pages)) as Uint8Array<ArrayBuffer>, 'application/pdf', `${name}.pdf`);
        else if (pages.length === 1) download(pages[0]!.jpeg, 'image/jpeg', `${name}.jpg`);
        else {
          const number = (i: number) => String(notebook ? i + 1 : doc.pages[i]!.number).padStart(String(notebook ? pages.length : doc.all.length).length, '0');
          download(zip(pages.map((page, i) => ({ name: `${name}-${number(i)}.jpg`, data: page.jpeg }))), 'application/zip', `${name}.zip`);
        }
      } else {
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
        download(data as Uint8Array<ArrayBuffer>, 'application/pdf', `${name}.pdf`);
      }
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
    setBusy(null);
  }
  const progress = busy && busy.total > 1 ? t.output.making(busy.done, busy.total) : t.result.saving;
  const saving = busy?.kind === 'pdf' ? progress : t.result.save;

  const tabs: [Tab, IconName, string][] = [
    ...(scanned ? [['scan', 'scan', t.scan.tab] as [Tab, IconName, string]] : []),
    ['letters', 'letters', t.letters.tab],
    ['layout', 'layout', t.notebook.tab],
    ['pen', 'pen', t.result.title],
    ['output', 'output', t.output.title],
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
          <p>{t.result.summary(doc.pages.length, doc.all.length, entries.length)}</p>
        </div>
        {actions}
        <button className="button save-pdf" aria-label={saving} onClick={() => void save('pdf')} disabled={busy !== null || empty}>
          <Icon name="save" />
          <span>{saving}</span>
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
              {doc.all.length > 1 && <PageChoice doc={doc} onChoose={(numbers) => onDoc((old) => withPages(old, numbers))} t={t} />}
              {notebook && layout.notebook && (
                <>
                  <p className="count">{t.notebook.pages(sheets.length)}</p>
                  <PartsFold list={list} numbers={doc.pages.map((p) => p.number)} t={t} />
                </>
              )}
            </LayoutSettings>
            <PenSettings style={style} onStyle={onStyle} t={t} />
            <Group tab="output" title={t.output.title}>
              <label className="choice">
                <input type="checkbox" checked={layout.aged} onChange={(e) => onLayout({ ...layout, aged: e.target.checked })} />
                {t.output.aged}
              </label>
              <p>{t.output.agedHint}</p>
              <button className="button second wide" onClick={() => void save('images')} disabled={busy !== null || empty}>
                <Icon name="output" />
                {busy?.kind === 'images' ? progress : t.output.images}
              </button>
              {(notebook ? sheets.length : doc.pages.length) > 1 && <p>{t.output.imagesHint}</p>}
            </Group>
          </>
        )}
      </aside>

      <Preview view={view} onView={setView} count={notebook && view === 'hand' ? sheets.length : doc.pages.length} t={t}>
        <div className="notes" role="status">
          {failed && <p className="warn">{t.result.saveFailed}</p>}
          {empty && !scanned && <p className="warn">{t.noText}</p>}
          <Unknown entries={entries} t={t} />
        </div>
        {view === 'hand' && doc.pages.some((p) => !p.scan && p.printed.glyphs.length > 0) && (
          <p className="tip">
            {edits.count > 0 ? t.edit.count(edits.count) : t.edit.hint}
            {edits.count > 0 && (
              <button className="plain" onClick={edits.undo}>
                {t.edit.undo}
              </button>
            )}
          </p>
        )}
        {notebook && view === 'hand' ? (
          <Notebook doc={doc} sheets={sheets} paper={arranged.paper} hand={hand} texture={texture} onEdit={edit} t={t} />
        ) : (
          <Pages doc={doc} hand={hand} view={view} texture={texture} onFix={(spot) => setFixing({ spot, seen: null })} onEdit={edit} t={t} />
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

      {editing && (
        <Suspense>
          <EditDialog
            doc={doc}
            spot={editing}
            hand={hand}
            t={t}
            onChange={(page, changed) => {
              void edits.change(page, changed);
              setEditing(null);
            }}
            onClose={() => setEditing(null)}
          />
        </Suspense>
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
    </div>
  );
}

/** Defter düzeni: bölümlerin sırası, çıkarılanlar ve bunlardan dizilen sayfalar. */
function useNotebook(doc: Doc, alphabet: Alphabet, { notebook, paper }: Layout, freedom: Freedom) {
  const story = useMemo(() => (notebook ? storyOf(doc.pages.map((p) => p.scene), doc.pages.map((p) => p.number)) : null), [doc, notebook]);
  const pace = useMemo(() => (story ? paceFor(story, alphabet) : 1), [story, alphabet]);
  const initial = useMemo(() => partsOf(story?.blocks ?? []), [story]);
  /** Kullanıcının değiştirdiği sıra; dokunmadıysa null. */
  const [order, setOrder] = useState<readonly string[] | null>(null);
  /** Kullanıcının çıkardığı (true) ya da geri aldığı (false) bölümler. */
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const parts = useMemo(() => (order ? inOrder(initial, order) : initial), [initial, order]);
  // Sayfa numarası ve yinelenen başlıklar baştan çıkarılmıştır ama listede görünür.
  const skipped = useMemo(() => new Set(initial.filter((part) => chosen.get(partId(part)) ?? part[0]!.extra).map(partId)), [initial, chosen]);
  const sheets = useMemo(
    () => (story ? notebookOf({ story, pace }, parts.filter((part) => !skipped.has(partId(part))).flat(), paper, freedom) : []),
    [story, pace, parts, skipped, paper, freedom],
  );
  return {
    sheets,
    list: {
      parts,
      skipped,
      changed: order !== null || chosen.size > 0,
      onMove(index: number, by: -1 | 1) {
        const ids = parts.map(partId);
        const [id] = ids.splice(index, 1);
        ids.splice(index + by, 0, id!);
        setOrder(ids);
      },
      onSkip(id: string, skip: boolean) {
        setChosen(new Map(chosen).set(id, skip));
      },
      onReset() {
        setOrder(null);
        setChosen(new Map());
      },
    },
  };
}

/** Bölümleri kullanıcının sırasına dizer. Sırada adı geçmeyen (sonradan seçilen sayfanınki gibi) kendinden öncekinin ardına girer, kaybolmaz. */
function inOrder(parts: Part[], order: readonly string[]): Part[] {
  const known = new Map(parts.map((part) => [partId(part), part]));
  const out = order.flatMap((id) => (known.has(id) ? [known.get(id)!] : []));
  const placed = new Set(out);
  parts.forEach((part, i) => {
    if (placed.has(part)) return;
    out.splice(i === 0 ? 0 : out.indexOf(parts[i - 1]!) + 1, 0, part);
    placed.add(part);
  });
  return out;
}

function PartsFold({ list, ...rest }: { list: ReturnType<typeof useNotebook>['list']; numbers: number[]; t: Texts }) {
  const { t } = rest;
  const [editing, setEditing] = useState(false);
  return (
    <>
      <button className="plain flush fold" aria-expanded={editing} onClick={() => setEditing(!editing)}>
        {t.notebook.parts}
      </button>
      {editing && <Parts {...list} {...rest} />}
    </>
  );
}

/** Hangi sayfaların çevrileceği; `1-3, 7` gibi yazılır. */
function PageChoice({ doc, onChoose, t }: { doc: Doc; onChoose: (numbers: number[]) => void; t: Texts }) {
  const total = doc.all.length;
  const all = doc.all.map((p) => p.number);
  const shown = doc.pages.length === total ? '' : formatPages(doc.pages.map((p) => p.number));
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  function apply() {
    const numbers = text.trim() === '' ? all : parsePages(text, total);
    setBad(!numbers);
    if (!numbers) return;
    setText(numbers.length === total ? '' : formatPages(numbers));
    if (formatPages(numbers) !== formatPages(doc.pages.map((p) => p.number))) onChoose(numbers);
  }
  return (
    <form
      className="which"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <label>
        {t.notebook.which}
        <input type="text" value={text} placeholder={t.notebook.whichAll(total)} enterKeyHint="done" autoComplete="off" aria-invalid={bad} aria-describedby="hangi" onChange={(e) => setText(e.target.value)} onBlur={apply} />
      </label>
      <small id="hangi" className={bad ? 'warn' : undefined}>
        {bad ? t.notebook.whichBad(total) : t.notebook.whichHint(total)}
      </small>
    </form>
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
      <Slider label={t.result.free} ends={t.result.freeEnds} min={0} max={1} step={0.05} value={style.free} onChange={(free) => onStyle({ ...style, free })} />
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
      <div className="habits">
        {(['tired', 'flow', 'strikes'] as const).map((habit) => (
          <label className="choice" key={habit}>
            <input type="checkbox" checked={style[habit]} onChange={(e) => onStyle({ ...style, [habit]: e.target.checked })} />
            <span>
              {t.result.habits[habit][0]}
              <small>{t.result.habits[habit][1]}</small>
            </span>
          </label>
        ))}
      </div>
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

import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import type { Doc } from './document';
import { reader, type Alphabet } from './hand/alphabet';
import type { Drawing } from './hand/ink';
import { fromFile, loadAlphabet, loadLang, loadLayout, loadStyle, saveLang, saveLayout, saveLetter, saveStyle, toFile, type Layout } from './hand/store';
import type { Style } from './hand/write';
import { texts, type Lang, type Texts } from './i18n';
import { inventory, type Entry } from './scene/inventory';
import { ASSETS, download, mayForget, useMedia } from './ui/browser';
import { DrawDialog } from './ui/DrawDialog';
import { Icon } from './ui/Icon';
import { coverage } from './ui/letters';
import { Start } from './ui/Start';
import type { WorkProps } from './ui/Work';

// Bu iki bölüm ilk ekranda gerekmez; sayfa göründükten sonra arkada iner.
const loadWork = () => import('./ui/Work');
const loadPaper = () => import('./ui/PaperDialog');

/** Çizim kutusunun da yan panele sığdığı ekran. Ayarlar daha dar ekranda da yan yana durur (`style.css`). */
const SIDE_BY_SIDE = '(min-width: 56rem) and (min-height: 32rem)';

type State =
  | { kind: 'empty' }
  | { kind: 'loading'; name: string; done: number; total: number }
  /** `part`: PDF değil, sitenin kendi kodu veya örnek dosyası inmedi. */
  | { kind: 'failed'; name: string; problem: 'file' | 'part' }
  | { kind: 'ready'; id: number; doc: Doc; file: File; Work: ComponentType<WorkProps> };

export function App() {
  const [lang, setLang] = useState<Lang>(loadLang);
  const [state, setState] = useState<State>({ kind: 'empty' });
  const [alphabet, setAlphabet] = useState<Alphabet>(loadAlphabet);
  const [style, setStyle] = useState<Style>(loadStyle);
  const [layout, setLayout] = useState<Layout>(loadLayout);
  const [drawing, setDrawing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const wide = useMedia(SIDE_BY_SIDE);
  const latest = useRef(0);
  const t = texts[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.title;
  }, [lang, t]);
  useEffect(() => {
    const timer = setTimeout(() => void Promise.all([loadWork(), loadPaper()]).catch(() => {}), 300);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => saveStyle(style), [style]);
  useEffect(() => saveLayout(layout), [layout]);

  const doc = state.kind === 'ready' ? state.doc : null;
  const entries = useMemo(() => (doc ? [...inventory(doc.pages.map((p) => p.scene)).values()].flat() : []), [doc]);

  async function load(file: File | undefined) {
    if (!file) return;
    const turn = ++latest.current;
    const cancelled = () => turn !== latest.current;
    doc?.close();
    setDrawing(false);
    setState({ kind: 'loading', name: file.name, done: 0, total: 0 });
    let problem: 'file' | 'part' = 'part';
    try {
      const { openDocument, Work } = await loadWork();
      problem = 'file';
      const opened = await openDocument(file, ASSETS, (done, total) => setState({ kind: 'loading', name: file.name, done, total }), cancelled);
      if (!opened) return;
      // Bu arada başka bir dosya seçildiyse eski sonucu gösterme.
      if (cancelled()) opened.close();
      else setState({ kind: 'ready', id: turn, doc: opened, file, Work });
    } catch (error) {
      console.error(error);
      // pdf.js işçisi PDF açılırken iner; inmezse suç dosyada değildir.
      if (/worker/i.test(String(error))) problem = 'part';
      if (!cancelled()) setState({ kind: 'failed', name: file.name, problem });
    }
  }

  function goHome() {
    latest.current++;
    doc?.close();
    setDrawing(false);
    setState({ kind: 'empty' });
  }

  async function loadExample() {
    setState({ kind: 'loading', name: t.exampleName, done: 0, total: 0 });
    try {
      const response = await fetch(new URL('ornek.pdf', document.baseURI));
      if (!response.ok) throw new Error(`Örnek inmedi: ${response.status}`);
      await load(new File([await response.blob()], t.exampleName, { type: 'application/pdf' }));
    } catch (error) {
      console.error(error);
      setState({ kind: 'failed', name: t.exampleName, problem: 'part' });
    }
  }

  function change(sym: string, samples: readonly Drawing[]): boolean {
    setAlphabet((old) => {
      const { [sym]: _, ...rest } = old;
      return samples.length > 0 ? { ...rest, [sym]: samples } : rest;
    });
    return saveLetter(sym, samples);
  }

  const choose = (label: string, className: string) => (
    <label className={className}>
      <Icon name="open" />
      <span>{label}</span>
      <input
        type="file"
        accept="application/pdf,.pdf"
        aria-label={label}
        onChange={(e) => {
          void load(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </label>
  );
  const other = lang === 'tr' ? 'en' : 'tr';
  const language = (
    <button
      className="lang plain"
      lang={other}
      aria-label={t.other}
      onClick={() => {
        setLang(other);
        saveLang(other);
      }}
    >
      <span>{t.other}</span>
      <abbr aria-hidden="true">{other.toUpperCase()}</abbr>
    </button>
  );
  const letters = <Letters alphabet={alphabet} entries={entries} pen={style.pen / 10} t={t} onDraw={() => setDrawing(true)} onChange={change} />;
  const beside = wide && state.kind === 'ready';
  const draw = drawing && (
    <DrawDialog beside={beside} alphabet={alphabet} entries={entries} pen={style.pen / 10} t={t} onChange={change} onClose={() => setDrawing(false)} />
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(e.dataTransfer.types.includes('Files'));
      }}
      onDragLeave={(e) => e.relatedTarget === null && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void load(e.dataTransfer.files[0]);
      }}
    >
      {state.kind === 'loading' && (
        <div className="loading" role="status">
          <strong>{state.name}</strong>
          <progress value={state.total > 0 ? state.done / state.total : 0} max={1} aria-hidden="true" />
          <p>{state.total > 0 ? t.progress(state.done, state.total) : t.loading}</p>
        </div>
      )}
      {(state.kind === 'empty' || state.kind === 'failed') && (
        <Start
          alphabet={alphabet}
          lang={language}
          letters={letters}
          picker={
            <div className="picker">
              {choose(t.choose, 'button')}
              <button className="button second" onClick={() => void loadExample()}>
                {t.example}
              </button>
            </div>
          }
          problem={
            state.kind === 'failed' && (
              <div className="problem" role="alert">
                <strong>{state.name}</strong>
                <p>{state.problem === 'part' ? t.partFailed : t.failed}</p>
              </div>
            )
          }
          t={t}
        />
      )}
      {state.kind === 'ready' && (
        <state.Work
          key={state.id}
          doc={state.doc}
          file={state.file}
          onDoc={(change) => setState((old) => (old.kind === 'ready' && old.id === state.id ? { ...old, doc: change(old.doc) } : old))}
          entries={entries}
          alphabet={alphabet}
          style={style}
          onStyle={setStyle}
          layout={layout}
          onLayout={setLayout}
          actions={
            <>
              {language}
              <div className="picker">{choose(t.change, 'button second')}</div>
            </>
          }
          letters={letters}
          drawing={beside && draw ? draw : null}
          onHome={goHome}
          t={t}
        />
      )}
      {!beside && draw}
      {dragging && <div className="drop">{t.drop}</div>}
    </div>
  );
}

interface LettersProps {
  alphabet: Alphabet;
  entries: Entry[];
  pen: number;
  t: Texts;
  onDraw: () => void;
  onChange: (sym: string, samples: readonly Drawing[]) => boolean;
}

/** Kullanıcının alfabesi: ne kadarı hazır, çizme, kâğıttan alma, yedekleme. */
function Letters({ alphabet, entries, pen, t, onDraw, onChange }: LettersProps) {
  const [message, setMessage] = useState('');
  const [Paper, setPaper] = useState<Awaited<ReturnType<typeof loadPaper>>['PaperDialog'] | null>(null);
  const share = useMemo(() => coverage(entries, reader(alphabet)), [alphabet, entries]);
  const count = Object.keys(alphabet).length;
  // Aşağı yuvarlanır: tek sembol bile eksikse yüzde 100 denmez.
  const percent = Math.floor(share * 100);

  function add(letters: [string, readonly Drawing[]][]) {
    const saved = letters.map(([sym, samples]) => onChange(sym, samples)).every(Boolean);
    setMessage(saved ? t.letters.restored(letters.length) : t.draw.notSaved);
  }

  async function restore(file: File | undefined) {
    if (!file) return;
    try {
      add(Object.entries(fromFile(await file.text())));
    } catch (error) {
      console.warn(error);
      setMessage(t.letters.badFile);
    }
  }

  async function openPaper() {
    try {
      const { PaperDialog } = await loadPaper();
      setPaper(() => PaperDialog);
      setMessage('');
    } catch (error) {
      console.error(error);
      setMessage(t.partFailed);
    }
  }

  return (
    <>
      {entries.length > 0 && share > 0 ? (
        <>
          <progress value={share} max={1} aria-label={t.letters.share(percent)} />
          <p>
            {t.letters.share(percent)} {percent < 100 && t.letters.rest}
          </p>
        </>
      ) : (
        <p>{count > 0 ? t.letters.count(count) : t.letters.none}</p>
      )}
      <div className="row">
        <button className="button" onClick={onDraw}>
          <Icon name="letters" />
          {count > 0 ? t.letters.more : t.letters.start}
        </button>
        <button className="button second" onClick={() => void openPaper()}>
          {t.paper.open}
        </button>
      </div>
      <div className="row small">
        {count > 0 && (
          <button className="plain flush" onClick={() => download(toFile(alphabet), 'application/json', t.letters.fileName)}>
            {t.letters.backup}
          </button>
        )}
        <label className="plain flush">
          {t.letters.restore}
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              void restore(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {count > 0 && mayForget() && <p>{t.letters.mayForget}</p>}
      <p role="status">{message}</p>
      {Paper && (
        <Paper
          alphabet={alphabet}
          entries={entries}
          assets={ASSETS}
          pen={pen}
          t={t}
          onDownload={download}
          onSave={(letters) => {
            add([...letters]);
            setPaper(null);
          }}
          onClose={() => setPaper(null)}
        />
      )}
    </>
  );
}

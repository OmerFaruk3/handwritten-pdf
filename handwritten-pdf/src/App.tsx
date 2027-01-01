import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import type { Doc } from './document';
import { reader, type Alphabet } from './hand/alphabet';
import type { Drawing } from './hand/ink';
import {
  addWriting, fromFile, loadAlphabet, loadLang, loadLayout, loadStyle, loadWritings, removeWriting, saveLang, saveLayout, saveLetter, saveStyle, saveWritings, toFile,
  type Layout, type Writings,
} from './hand/store';
import type { Style } from './hand/write';
import { texts, type Lang, type Texts } from './i18n';
import { inventory, type Entry } from './scene/inventory';
import { ASSETS, download, mayForget, useMedia } from './ui/browser';
import { DrawDialog } from './ui/DrawDialog';
import { Icon } from './ui/Icon';
import { coverage } from './ui/letters';
import { Start } from './ui/Start';
import type { WorkProps } from './ui/Work';
import { nameOf, WritingForm, WritingTabs } from './ui/Writings';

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
  const [writings, setWritings] = useState<Writings>(loadWritings);
  /** Kullanılan yazının harfleri ve ayarı; yazı değişince ikisi birlikte değişir. */
  const [{ alphabet, style }, setHand] = useState(() => ({ alphabet: loadAlphabet(writings.current), style: loadStyle(writings.current) }));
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
    setHand((old) => {
      const { [sym]: _, ...rest } = old.alphabet;
      return { ...old, alphabet: samples.length > 0 ? { ...rest, [sym]: samples } : rest };
    });
    return saveLetter(writings.current, sym, samples);
  }

  function restyle(next: Style) {
    setHand((old) => ({ ...old, style: next }));
    saveStyle(writings.current, next);
  }

  /** Yazı listesini değiştirir. Yeni eklenen yazı, şimdikinin kalem ayarıyla başlar. */
  function changeWritings(next: Writings) {
    if (!writings.list.some((w) => w.id === next.current)) saveStyle(next.current, style);
    if (next.current !== writings.current) setHand({ alphabet: loadAlphabet(next.current), style: loadStyle(next.current) });
    setWritings(next);
    return saveWritings(next);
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
  const letters = <Letters writings={writings} onWritings={changeWritings} alphabet={alphabet} entries={entries} pen={style.pen / 10} t={t} onDraw={() => setDrawing(true)} onChange={change} />;
  const beside = wide && state.kind === 'ready';
  const draw = drawing && (
    <DrawDialog key={writings.current} beside={beside} alphabet={alphabet} entries={entries} pen={style.pen / 10} t={t} onChange={change} onClose={() => setDrawing(false)} />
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
          onStyle={restyle}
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
  writings: Writings;
  onWritings: (writings: Writings) => boolean;
  alphabet: Alphabet;
  entries: Entry[];
  pen: number;
  t: Texts;
  onDraw: () => void;
  onChange: (sym: string, samples: readonly Drawing[]) => boolean;
}

/** Kullanıcının alfabesi: ne kadarı hazır, çizme, kâğıttan alma, yedekleme. */
function Letters({ writings, onWritings, alphabet, entries, pen, t, onDraw, onChange }: LettersProps) {
  const [message, setMessage] = useState('');
  const [Paper, setPaper] = useState<Awaited<ReturnType<typeof loadPaper>>['PaperDialog'] | null>(null);
  const share = useMemo(() => coverage(entries, reader(alphabet)), [alphabet, entries]);
  const count = Object.keys(alphabet).length;
  const [asking, setAsking] = useState<'add' | 'rename' | 'remove' | null>(null);
  const many = writings.list.length > 1;
  const writing = writings.list.find((w) => w.id === writings.current)!;
  const name = nameOf(writings, writing, t);

  function keep(next: Writings) {
    setAsking(null);
    setMessage(onWritings(next) ? '' : t.draw.notSaved);
  }

  function answer(given: string) {
    if (asking === 'add') keep(addWriting(writings, given));
    else if (asking === 'remove') keep(removeWriting(writings, writing.id));
    else keep({ ...writings, list: writings.list.map((w) => (w === writing ? { ...w, name: given } : w)) });
  }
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
      {many && <WritingTabs writings={writings} onPick={(id) => keep({ ...writings, current: id })} onAdd={() => setAsking('add')} t={t} />}
      {asking && <WritingForm key={asking} kind={asking} name={name} count={count} t={t} onDone={answer} onCancel={() => setAsking(null)} />}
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
          <button className="plain flush" onClick={() => download(toFile(alphabet), 'application/json', `${t.letters.fileName}${many ? `-${name.replace(/[\\/:*?"<>|\s]+/g, '-')}` : ''}.json`)}>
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
        {many ? (
          <>
            <button className="plain flush" onClick={() => setAsking('rename')}>
              {t.letters.rename}
            </button>
            <button className="plain flush" onClick={() => setAsking('remove')}>
              {t.letters.remove}
            </button>
          </>
        ) : (
          count > 0 && (
            <button className="plain flush" onClick={() => setAsking('add')}>
              {t.letters.second}
            </button>
          )
        )}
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

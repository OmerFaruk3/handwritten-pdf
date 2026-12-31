import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { openDocument, writePage, type Doc } from './document';
import { reader, type Alphabet } from './hand/alphabet';
import type { Drawing } from './hand/ink';
import { fromFile, loadAlphabet, loadStyle, saveLetter, saveStyle, toFile } from './hand/store';
import { createHand, type Style } from './hand/write';
import { texts, type Lang, type Texts } from './i18n';
import { writePdf } from './pdf/export';
import { height } from './scene/geometry';
import { inventory, type Entry } from './scene/inventory';
import { svgPath } from './scene/svg';
import { DrawDialog } from './ui/DrawDialog';
import { coverage } from './ui/letters';
import { Pages, type View } from './ui/Pages';
import { PaperDialog } from './ui/PaperDialog';

const ASSETS = new URL('pdfjs/', document.baseURI).href;
const INKS = ['#1b2f7a', '#17181c', '#1f56c4', null] as const;

type State =
  | { kind: 'empty' }
  | { kind: 'loading'; name: string; done: number; total: number }
  | { kind: 'failed'; name: string }
  | { kind: 'ready'; doc: Doc };

function download(data: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => (navigator.language.startsWith('tr') ? 'tr' : 'en'));
  const [state, setState] = useState<State>({ kind: 'empty' });
  const [alphabet, setAlphabet] = useState<Alphabet>(loadAlphabet);
  const [style, setStyle] = useState<Style>(loadStyle);
  const [drawing, setDrawing] = useState(false);
  const latest = useRef(0);
  const t = texts[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.title;
  }, [lang, t]);
  useEffect(() => saveStyle(style), [style]);

  const doc = state.kind === 'ready' ? state.doc : null;
  const entries = useMemo(() => (doc ? [...inventory(doc.pages.map((p) => p.scene)).values()].flat() : []), [doc]);

  async function load(file: File | undefined) {
    if (!file) return;
    const turn = ++latest.current;
    const cancelled = () => turn !== latest.current;
    doc?.close();
    setState({ kind: 'loading', name: file.name, done: 0, total: 0 });
    try {
      const opened = await openDocument(file, ASSETS, (done, total) => setState({ kind: 'loading', name: file.name, done, total }), cancelled);
      if (!opened) return;
      // Bu arada başka bir dosya seçildiyse eski sonucu gösterme.
      if (cancelled()) opened.close();
      else setState({ kind: 'ready', doc: opened });
    } catch (error) {
      console.error(error);
      if (!cancelled()) setState({ kind: 'failed', name: file.name });
    }
  }

  async function loadExample() {
    const response = await fetch(new URL('ornek.pdf', document.baseURI));
    await load(new File([await response.blob()], t.exampleName, { type: 'application/pdf' }));
  }

  function change(sym: string, samples: readonly Drawing[]): boolean {
    setAlphabet((old) => {
      const { [sym]: _, ...rest } = old;
      return samples.length > 0 ? { ...rest, [sym]: samples } : rest;
    });
    return saveLetter(sym, samples);
  }

  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void load(e.dataTransfer.files[0]);
      }}
    >
      <button className="lang plain" lang={lang === 'tr' ? 'en' : 'tr'} onClick={() => setLang(lang === 'tr' ? 'en' : 'tr')}>
        {t.other}
      </button>
      <header>
        <h1>{t.title}</h1>
        <p>{t.intro}</p>
      </header>

      <div className="picker">
        <label className={doc ? 'button second' : 'button'}>
          {state.kind === 'empty' ? t.choose : t.change}
          <input
            type="file"
            accept="application/pdf,.pdf"
            onChange={(e) => {
              void load(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {state.kind === 'empty' && (
          <button className="button second" onClick={() => loadExample().catch(console.error)}>
            {t.example}
          </button>
        )}
      </div>

      <div role="status">
        {state.kind === 'loading' && (
          <>
            <strong>{state.name}</strong>
            <p>{state.total > 0 ? t.progress(state.done, state.total) : t.loading}</p>
          </>
        )}
        {state.kind === 'failed' && (
          <>
            <strong>{state.name}</strong>
            <p className="warn">{t.failed}</p>
          </>
        )}
      </div>

      <Letters alphabet={alphabet} entries={entries} pen={style.pen / 10} t={t} onDraw={() => setDrawing(true)} onChange={change} />
      {doc && entries.length === 0 && <p className="warn">{t.scanned}</p>}
      {doc && entries.length > 0 && <Result key={doc.name} doc={doc} entries={entries} alphabet={alphabet} style={style} onStyle={setStyle} t={t} />}
      {drawing && (
        <DrawDialog alphabet={alphabet} entries={entries} pen={style.pen / 10} t={t} onChange={change} onClose={() => setDrawing(false)} />
      )}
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
  const [paper, setPaper] = useState(false);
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

  return (
    <section className="card">
      <h2>{t.letters.title}</h2>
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
        <button className={entries.length > 0 ? 'button second' : 'button'} onClick={onDraw}>
          {count > 0 ? t.letters.more : t.letters.start}
        </button>
        <button className="button second" onClick={() => setPaper(true)}>
          {t.paper.open}
        </button>
        {count > 0 && (
          <button className="plain" onClick={() => download(toFile(alphabet), 'application/json', t.letters.fileName)}>
            {t.letters.backup}
          </button>
        )}
        <label className="plain">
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
      <p role="status">{message}</p>
      {paper && (
        <PaperDialog
          alphabet={alphabet}
          entries={entries}
          assets={ASSETS}
          pen={pen}
          t={t}
          onDownload={download}
          onSave={(letters) => {
            add([...letters]);
            setPaper(false);
          }}
          onClose={() => setPaper(false)}
        />
      )}
    </section>
  );
}

interface ResultProps {
  doc: Doc;
  entries: Entry[];
  alphabet: Alphabet;
  style: Style;
  onStyle: (style: Style) => void;
  t: Texts;
}

/** Çevrilmiş PDF: ayarlar, indirme ve sayfalar. */
function Result({ doc, entries, alphabet, style, onStyle, t }: ResultProps) {
  const [view, setView] = useState<View>('hand');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Kaydırıcı sürüklenirken sayfa ona yetişmeye çalışmaz, boş anda yeniden yazılır.
  const shown = useDeferredValue(style);
  const hand = useMemo(() => createHand(alphabet, shown), [alphabet, shown]);

  async function save() {
    setBusy(true);
    setFailed(false);
    // Düğmenin "hazırlanıyor" hâli çizilsin diye tarayıcıya sıra verilir.
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const pages = doc.pages.map((page) => ({ transform: page.transform, placed: writePage(page, hand) }));
      const data = await writePdf(doc.background, pages);
      download(data as Uint8Array<ArrayBuffer>, 'application/pdf', `${doc.name.replace(/\.pdf$/i, '')}${t.result.suffix}.pdf`);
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
              <label key={ink} className="ink">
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
        <Unknown entries={entries} t={t} />
      </section>
      <div className="tabs" role="group" aria-label={t.result.view}>
        {(['hand', 'original'] as const).map((v) => (
          <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>
            {t.result.views[v]}
          </button>
        ))}
      </div>
      <Pages doc={doc} hand={hand} view={view} t={t} />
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

import { useEffect, useRef, useState } from 'react';
import { texts, type Lang } from './i18n';
import { readGlyphs } from './pdf/glyphs';
import { openPdf, renderPage, type PDFDocumentProxy, type PDFPageProxy } from './pdf/open';

const ASSETS = new URL('pdfjs/', document.baseURI).href;

type State =
  | { kind: 'empty' }
  | { kind: 'loading'; name: string }
  | { kind: 'failed'; name: string }
  | { kind: 'ready'; name: string; doc: PDFDocumentProxy; pages: PDFPageProxy[]; glyphs: number };

export function App() {
  const [lang, setLang] = useState<Lang>(() => (navigator.language.startsWith('tr') ? 'tr' : 'en'));
  const [state, setState] = useState<State>({ kind: 'empty' });
  const latest = useRef(0);
  const t = texts[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.title;
  }, [lang, t]);

  async function load(file: File | undefined) {
    if (!file) return;
    const turn = ++latest.current;
    if (state.kind === 'ready') void state.doc.loadingTask.destroy();
    setState({ kind: 'loading', name: file.name });
    try {
      const doc = await openPdf(new Uint8Array(await file.arrayBuffer()), ASSETS);
      const pages: PDFPageProxy[] = [];
      let glyphs = 0;
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        glyphs += (await readGlyphs(page)).length;
        pages.push(page);
      }
      // Bu arada başka bir dosya seçildiyse eski sonucu gösterme.
      if (turn === latest.current) setState({ kind: 'ready', name: file.name, doc, pages, glyphs });
      else void doc.loadingTask.destroy();
    } catch (error) {
      console.error(error);
      if (turn === latest.current) setState({ kind: 'failed', name: file.name });
    }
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
      <button className="lang" lang={lang === 'tr' ? 'en' : 'tr'} onClick={() => setLang(lang === 'tr' ? 'en' : 'tr')}>
        {t.other}
      </button>
      <header>
        <h1>{t.title}</h1>
        <p>{t.intro}</p>
      </header>

      <div className="picker">
        <label className="button">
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
        {state.kind === 'empty' && <span>{t.drop}</span>}
      </div>

      <div role="status">
        {state.kind !== 'empty' && <strong>{state.name}</strong>}
        {state.kind === 'loading' && <p>{t.loading}</p>}
        {state.kind === 'failed' && <p>{t.failed}</p>}
        {state.kind === 'ready' && <p>{state.glyphs > 0 ? t.summary(state.pages.length, state.glyphs) : t.scanned}</p>}
      </div>

      {state.kind === 'ready' && (
        <main>
          {state.pages.map((page) => (
            <PageView key={`${state.name}-${page.pageNumber}`} page={page} label={t.page(page.pageNumber)} />
          ))}
        </main>
      )}
    </div>
  );
}

/** Sayfayı ancak ekrana yaklaşınca çizer; uzun PDF'lerde telefon belleği dolmaz. */
function PageView({ page, label }: { page: PDFPageProxy; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height } = page.getViewport({ scale: 1 });

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        renderPage(page, canvas, canvas.clientWidth).catch(console.error);
      },
      { rootMargin: '600px' },
    );
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [page]);

  return <canvas ref={ref} role="img" aria-label={label} style={{ aspectRatio: `${width} / ${height}` }} />;
}

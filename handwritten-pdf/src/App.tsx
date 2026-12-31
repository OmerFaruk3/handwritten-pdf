import { useEffect, useMemo, useRef, useState } from 'react';
import { texts, type Lang, type Texts } from './i18n';
import { readEncodings } from './pdf/encodings';
import { openPdf, renderPage, type PDFDocumentProxy, type PDFPageProxy } from './pdf/open';
import { height, width } from './scene/geometry';
import { inventory, type Entry } from './scene/inventory';
import { mergeScene, type Scene } from './scene/merge';
import { readScene } from './scene/read';
import { svgPath } from './scene/svg';

const ASSETS = new URL('pdfjs/', document.baseURI).href;

interface Page {
  pdf: PDFPageProxy;
  scene: Scene;
}

type State =
  | { kind: 'empty' }
  | { kind: 'loading'; name: string; done: number; total: number }
  | { kind: 'failed'; name: string }
  | { kind: 'ready'; name: string; doc: PDFDocumentProxy; pages: Page[] };

export function App() {
  const [lang, setLang] = useState<Lang>(() => (navigator.language.startsWith('tr') ? 'tr' : 'en'));
  const [state, setState] = useState<State>({ kind: 'empty' });
  const [overlay, setOverlay] = useState(false);
  const latest = useRef(0);
  const t = texts[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.title;
  }, [lang, t]);

  async function load(file: File | undefined) {
    if (!file) return;
    const turn = ++latest.current;
    const current = () => turn === latest.current;
    if (state.kind === 'ready') void state.doc.loadingTask.destroy();
    setState({ kind: 'loading', name: file.name, done: 0, total: 0 });
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const encodings = await readEncodings(data);
      const doc = await openPdf(data, ASSETS);
      const pages: Page[] = [];
      for (let n = 1; n <= doc.numPages && current(); n++) {
        const pdf = await doc.getPage(n);
        pages.push({ pdf, scene: mergeScene(await readScene(pdf, encodings)) });
        if (current()) setState({ kind: 'loading', name: file.name, done: n, total: doc.numPages });
      }
      // Bu arada başka bir dosya seçildiyse eski sonucu gösterme.
      if (current()) setState({ kind: 'ready', name: file.name, doc, pages });
      else void doc.loadingTask.destroy();
    } catch (error) {
      console.error(error);
      if (current()) setState({ kind: 'failed', name: file.name });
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
        {state.kind === 'loading' && <p>{state.total > 0 ? t.progress(state.done, state.total) : t.loading}</p>}
        {state.kind === 'failed' && <p>{t.failed}</p>}
      </div>

      {state.kind === 'ready' && (
        <>
          <Symbols pages={state.pages} t={t} />
          <label className="toggle">
            <input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} />
            {t.overlay}
          </label>
          {overlay && <p>{t.legend}</p>}
          <main>
            {state.pages.map((page) => (
              <PageView
                key={`${state.name}-${page.pdf.pageNumber}`}
                page={page}
                overlay={overlay}
                label={t.page(page.pdf.pageNumber)}
              />
            ))}
          </main>
        </>
      )}
    </div>
  );
}

function Symbols({ pages, t }: { pages: Page[]; t: Texts }) {
  const groups = useMemo(() => inventory(pages.map((p) => p.scene)), [pages]);
  const total = [...groups.values()].reduce((sum, list) => sum + list.length, 0);
  const unknown = groups.get('unknown')!.length;
  if (total === 0) return <p>{t.scanned}</p>;
  return (
    <section>
      <p>{t.summary(pages.length, total)}</p>
      <p className={unknown > 0 ? 'warn' : undefined}>{unknown > 0 ? t.someUnknown(unknown) : t.allKnown}</p>
      <details open={unknown > 0}>
        <summary>{t.symbols}</summary>
        {[...groups].map(
          ([group, entries]) =>
            entries.length > 0 && (
              <div key={group}>
                <h2>{t.groups[group]}</h2>
                <ul className="symbols">
                  {entries.map((entry) => (
                    <SymbolTile key={entry.sym ?? `${entry.sample.font}:${entry.sample.code}`} entry={entry} t={t} />
                  ))}
                </ul>
              </div>
            ),
        )}
      </details>
    </section>
  );
}

function SymbolTile({ entry, t }: { entry: Entry; t: Texts }) {
  const { box, outline, size, barFrom } = entry.sample;
  const right = barFrom ?? box.x1;
  // Küçük işaretler (nokta, virgül) kutuyu dolduracak kadar büyümesin diye en az yazı boyu kadar yer ayrılır.
  const side = Math.max(right - box.x0, height(box), size);
  const view = `${(box.x0 + right) / 2 - side / 2} ${(box.y0 + box.y1) / 2 - side / 2} ${side} ${side}`;
  return (
    <li>
      {outline.length > 0 ? (
        <svg viewBox={view} role="img" aria-label={entry.sym ?? '?'}>
          <path d={svgPath(outline)} />
        </svg>
      ) : (
        <span>{entry.sym}</span>
      )}
      <small>{t.times(entry.count)}</small>
    </li>
  );
}

/** Sayfayı ancak ekrana yaklaşınca çizer; uzun PDF'lerde telefon belleği dolmaz. */
function PageView({ page, overlay, label }: { page: Page; overlay: boolean; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const { scene, pdf } = page;

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), { rootMargin: '600px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (near && canvas.current) renderPage(pdf, canvas.current, canvas.current.clientWidth).catch(console.error);
  }, [near, pdf]);

  return (
    <div ref={ref} className="page" style={{ aspectRatio: `${scene.width} / ${scene.height}` }}>
      <canvas ref={canvas} role="img" aria-label={label} />
      {near && overlay && (
        <svg viewBox={`0 0 ${scene.width} ${scene.height}`} aria-hidden="true">
          {scene.glyphs.map((g, i) => (
            <rect
              key={i}
              className={g.sym === null ? 'unknown' : g.raw.length > 1 || g.barFrom !== undefined ? 'merged' : undefined}
              x={g.box.x0}
              y={g.box.y0}
              width={width(g.box)}
              height={height(g.box)}
            >
              <title>{g.sym ?? '?'}</title>
            </rect>
          ))}
        </svg>
      )}
    </div>
  );
}

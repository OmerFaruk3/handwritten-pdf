import { useEffect, useMemo, useRef, useState } from 'react';
import { writePage, type Doc, type DocPage } from '../document';
import type { Hand } from '../hand/write';
import type { Texts } from '../i18n';
import { renderPage } from '../pdf/open';
import { height, width } from '../scene/geometry';
import { paintInk } from './ink-view';

export type View = 'hand' | 'original';

export function Pages({ doc, hand, view, t }: { doc: Doc; hand: Hand; view: View; t: Texts }) {
  return (
    <main>
      {doc.pages.map((page) => (
        <PageView key={page.number} page={page} hand={hand} view={view} label={t.page(page.number)} />
      ))}
    </main>
  );
}

/** Yalnızca ekrana yakın sayfalar çizilir; uzun PDF'lerde telefon belleği dolmaz. */
function PageView({ page, hand, view, label }: { page: DocPage; hand: Hand; view: View; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const { scene } = page;

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry?.isIntersecting ?? false), { rootMargin: '900px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className="page" style={{ aspectRatio: `${scene.width} / ${scene.height}` }} role="img" aria-label={label}>
      {near && <Printed key={view} page={view === 'hand' ? page.background : page.original} />}
      {near && view === 'hand' && <Ink page={page} hand={hand} />}
      {near && view === 'original' && scene.glyphs.some((g) => g.sym === null) && (
        <svg viewBox={`0 0 ${scene.width} ${scene.height}`} aria-hidden="true">
          {scene.glyphs.map(
            (g, i) => g.sym === null && <rect key={i} x={g.box.x0} y={g.box.y0} width={width(g.box)} height={height(g.box)} />,
          )}
        </svg>
      )}
    </div>
  );
}

function Printed({ page }: { page: DocPage['original'] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) return renderPage(page, canvas.current, canvas.current.clientWidth);
  }, [page]);
  return <canvas ref={canvas} />;
}

function Ink({ page, hand }: { page: DocPage; hand: Hand }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const placed = useMemo(() => writePage(page, hand), [page, hand]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const scale = (element.clientWidth / page.scene.width) * (window.devicePixelRatio || 1);
    const [w, h] = [Math.round(page.scene.width * scale), Math.round(page.scene.height * scale)];
    if (element.width !== w || element.height !== h) [element.width, element.height] = [w, h];
    paintInk(element, placed, scale);
  }, [placed, page]);
  return <canvas ref={canvas} data-ink={placed.length} />;
}

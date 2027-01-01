import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { writePage, writeSheet, type Doc, type DocPage, type Scan } from '../document';
import type { Hand, Placed } from '../hand/write';
import type { Texts } from '../i18n';
import type { NotebookPage } from '../notebook/layout';
import { PAPER, paperLines, type Paper } from '../notebook/paper';
import { renderPage, renderPart } from '../pdf/open';
import { isDoubtful } from '../scan/scene';
import { height, width } from '../scene/geometry';
import type { Spot } from './FixDialog';
import { paintInk } from './ink-view';

export type View = 'hand' | 'original';

/** PDF'in sayfaları: el yazısıyla ya da asıl hâliyle. */
export function Pages({ doc, hand, view, onFix, t }: { doc: Doc; hand: Hand; view: View; onFix: (spot: Spot) => void; t: Texts }) {
  return (
    <main>
      {doc.pages.map((page) => (
        <Sheet
          key={page.number}
          width={page.scene.width}
          height={page.scene.height}
          label={t.page(page.number)}
          over={view === 'hand' && page.scan && <Pieces page={page} scan={page.scan} onFix={onFix} t={t} />}
        >
          <Printed key={view} page={view === 'hand' ? page.background : page.original} />
          {view === 'hand' ? <PageInk page={page} hand={hand} /> : <Unread page={page} />}
        </Sheet>
      ))}
    </main>
  );
}

/** Defter sayfaları. */
export function Notebook({ doc, sheets, paper, hand, t }: { doc: Doc; sheets: NotebookPage[]; paper: Paper; hand: Hand; t: Texts }) {
  return (
    <main>
      {sheets.map((sheet) => (
        <Sheet key={sheet.number} width={PAPER.width} height={PAPER.height} label={t.notebook.sheet(sheet.number)}>
          <Leaf paper={paper} />
          <Clips doc={doc} sheet={sheet} />
          <SheetInk sheet={sheet} hand={hand} />
        </Sheet>
      ))}
    </main>
  );
}

/** Yalnızca ekrana yakın sayfalar çizilir; uzun PDF'lerde telefon belleği dolmaz. */
function Sheet({ width, height, label, over, children }: { width: number; height: number; label: string; over?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry?.isIntersecting ?? false), { rootMargin: '900px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className="page" style={{ aspectRatio: `${width} / ${height}` }}>
      <div role="img" aria-label={label}>
        {near && children}
      </div>
      {near && over}
    </div>
  );
}

/** Taranmış sayfanın parçaları: şüpheliler işaretlidir, hepsine dokunup düzeltilebilir. */
function Pieces({ page, scan: { read, written }, onFix, t }: { page: DocPage; scan: Scan; onFix: (spot: Spot) => void; t: Texts }) {
  if (!read) return <p className="waiting">{t.scan.waiting}</p>;
  const [w, h] = [read.width / 100, read.height / 100];
  return (
    <div className="pieces">
      {read.pieces.map((piece) => {
        if (piece.verdict === 'gone') return null;
        const doubtful = isDoubtful(piece, written.get(piece.id) ?? null);
        const { x0, y0, x1, y1 } = piece.box;
        return (
          <button
            key={piece.id}
            className={doubtful ? 'doubtful' : undefined}
            // Yüzlerce kelimenin her biri klavyede durak olmasın; şüpheliler olsun.
            tabIndex={doubtful ? 0 : -1}
            aria-label={t.scan.piece(piece.value, doubtful)}
            style={{ left: `${(x0 - 4) / w}%`, top: `${(y0 - 4) / h}%`, width: `${(x1 - x0 + 8) / w}%`, height: `${(y1 - y0 + 8) / h}%` }}
            onClick={() => onFix({ page: page.number, id: piece.id })}
          />
        );
      })}
    </div>
  );
}

/** Tanınmayan sembollerin yerini asıl sayfada gösterir. */
function Unread({ page: { scene } }: { page: DocPage }) {
  if (!scene.glyphs.some((g) => g.sym === null)) return null;
  return (
    <svg viewBox={`0 0 ${scene.width} ${scene.height}`} aria-hidden="true">
      {scene.glyphs.map(
        (g, i) => g.sym === null && <rect key={i} x={g.box.x0} y={g.box.y0} width={width(g.box)} height={height(g.box)} />,
      )}
    </svg>
  );
}

function Printed({ page }: { page: DocPage['original'] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) return renderPage(page, canvas.current, canvas.current.clientWidth);
  }, [page]);
  return <canvas ref={canvas} />;
}

/** Kâğıdın çizgileri. */
function Leaf({ paper }: { paper: Paper }) {
  return (
    <svg viewBox={`0 0 ${PAPER.width} ${PAPER.height}`} aria-hidden="true">
      {paperLines(paper).map(({ box, color }, i) => (
        <path key={i} d={`M${box.x0} ${box.y0}H${box.x1}V${box.y1}H${box.x0}Z`} fill={color} style={{ fill: color }} />
      ))}
    </svg>
  );
}

/** Sayfaya sığdırılan tuvalin bir puntoda kaç noktası var? Boyu da buna göre ayarlanır. */
function resize(element: HTMLCanvasElement, w: number, h: number): number {
  const scale = (element.clientWidth / w) * (window.devicePixelRatio || 1);
  const [x, y] = [Math.round(w * scale), Math.round(h * scale)];
  if (element.width !== x || element.height !== y) [element.width, element.height] = [x, y];
  return scale;
}

/** PDF'ten alınan şekiller; yazıları silinmiş sayfadan kırpılır. */
function Clips({ doc, sheet }: { doc: Doc; sheet: NotebookPage }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { clips } = sheet;
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const scale = resize(element, PAPER.width, PAPER.height);
    const context = element.getContext('2d')!;
    context.clearRect(0, 0, element.width, element.height);
    let live = true;
    const parts = clips.map((clip) => ({ clip, ...renderPart(doc.pages[clip.page]!.background, clip.from, clip.scale * scale) }));
    for (const { clip, canvas: part, done } of parts) {
      done.then(
        () => live && context.drawImage(part, clip.x * scale, clip.y * scale),
        (error: Error) => error.name !== 'RenderingCancelledException' && console.error(error),
      );
    }
    return () => {
      live = false;
      for (const part of parts) part.cancel();
    };
  }, [doc, clips]);
  return clips.length > 0 ? <canvas ref={canvas} data-clips={clips.length} /> : null;
}

function PageInk({ page, hand }: { page: DocPage; hand: Hand }) {
  const placed = useMemo(() => writePage(page, hand), [page, hand]);
  return <Ink placed={placed} width={page.scene.width} height={page.scene.height} />;
}

function SheetInk({ sheet, hand }: { sheet: NotebookPage; hand: Hand }) {
  const placed = useMemo(() => writeSheet(sheet, hand), [sheet, hand]);
  return <Ink placed={placed} width={PAPER.width} height={PAPER.height} />;
}

function Ink({ placed, width, height }: { placed: Placed[]; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) paintInk(canvas.current, placed, resize(canvas.current, width, height));
  }, [placed, width, height]);
  return <canvas ref={canvas} data-ink={placed.length} />;
}

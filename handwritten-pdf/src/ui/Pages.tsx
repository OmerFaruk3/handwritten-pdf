import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { looseOf, writePage, writeSheet, type Doc, type DocPage, type Scan } from '../document';
import { wordsOf, type Word } from '../edit/rewrite';
import type { Hand, Placed } from '../hand/write';
import type { Texts } from '../i18n';
import type { NotebookPage } from '../notebook/layout';
import type { Loose } from '../notebook/loosen';
import { PAPER, paperLines, type Paper } from '../notebook/paper';
import { renderPage, renderPart } from '../pdf/open';
import { isDoubtful } from '../scan/pages';
import { height, union, width, type Box } from '../scene/geometry';
import type { Glyph, Scene } from '../scene/merge';
import type { EditSpot } from './EditDialog';
import type { Spot } from './FixDialog';
import { Icon } from './Icon';
import { paintInk } from './ink-view';
import { GROW, poseOf } from './texture';

export type View = 'hand' | 'original';

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2];

interface PreviewProps {
  view: View;
  onView: (view: View) => void;
  /** Gösterilen sayfa sayısı. */
  count: number;
  children: ReactNode;
  t: Texts;
}

/** Sayfaların kendi içinde kayan alanı: görünüm seçimi, kaçıncı sayfada olunduğu ve yakınlaştırma. */
export function Preview({ view, onView, count, children, t }: PreviewProps) {
  const pane = useRef<HTMLElement>(null);
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState(1);

  function locate() {
    const { scrollTop, clientHeight } = pane.current!;
    const pages = [...pane.current!.querySelectorAll<HTMLElement>('.page')];
    setAt(Math.max(0, pages.findLastIndex((page) => page.offsetTop <= scrollTop + clientHeight / 2)) + 1);
  }
  // Yakınlaştırınca ve sayfa sayısı değişince bakılan yer kaybolmasın.
  const before = useRef(zoom);
  useLayoutEffect(() => {
    pane.current!.scrollTop *= zoom / before.current;
    before.current = zoom;
    locate();
  }, [zoom, count]);

  const step = (by: -1 | 1) => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + by] ?? zoom);
  return (
    <section className="view">
      <div className="viewbar">
        <span className="at">{count > 0 && t.result.at(Math.min(at, count), count)}</span>
        <div className="tabs" role="group" aria-label={t.result.view}>
          {(['hand', 'original'] as const).map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => onView(v)}>
              {t.result.views[v]}
            </button>
          ))}
        </div>
        <div className="zoom">
          <button aria-label={t.result.smaller} disabled={zoom === ZOOMS[0]} onClick={() => step(-1)}>
            <Icon name="less" />
          </button>
          <button title={t.result.fit} onClick={() => setZoom(1)}>
            {t.result.zoom(Math.round(zoom * 100))}
          </button>
          <button aria-label={t.result.larger} disabled={zoom === ZOOMS.at(-1)} onClick={() => step(1)}>
            <Icon name="more" />
          </button>
        </div>
      </div>
      <main ref={pane} className="preview" tabIndex={0} aria-label={t.result.preview} onScroll={locate}>
        <div className="pages" style={{ '--zoom': zoom }}>
          {children}
        </div>
      </main>
    </section>
  );
}

interface ShownProps {
  doc: Doc;
  hand: Hand;
  /** Taranmış kâğıt görünümü açıksa dokunun adresi. */
  texture: string | null;
  onEdit: (spot: EditSpot) => void;
  t: Texts;
}

/** PDF'in sayfaları: el yazısıyla ya da asıl hâliyle. */
export function Pages({ doc, hand, view, texture, onFix, onEdit, t }: ShownProps & { view: View; onFix: (spot: Spot) => void }) {
  const written = view === 'hand';
  return (
    <>
      {doc.pages.map((page) => (
        <Sheet
          key={page.number}
          width={page.scene.width}
          height={page.scene.height}
          label={t.page(page.number)}
          aged={written && texture ? { texture, number: page.number } : null}
          over={written && (page.scan ? <Pieces page={page} scan={page.scan} loose={looseOf(page, hand)} onFix={onFix} t={t} /> : <PageWords number={page.number} scene={page.scene} loose={looseOf(page, hand)} onEdit={onEdit} t={t} />)}
        >
          <Printed key={view} page={written ? page.background : page.original} />
          {written ? <PageInk page={page} hand={hand} /> : <Unread page={page} />}
        </Sheet>
      ))}
    </>
  );
}

/** Defter sayfaları. */
export function Notebook({ doc, sheets, paper, hand, texture, onEdit, t }: ShownProps & { sheets: NotebookPage[]; paper: Paper }) {
  return (
    <>
      {sheets.map((sheet) => (
        <Sheet
          key={sheet.number}
          width={PAPER.width}
          height={PAPER.height}
          label={t.notebook.sheet(sheet.number)}
          aged={texture ? { texture, number: sheet.number } : null}
          over={<SheetWords doc={doc} sheet={sheet} onEdit={onEdit} t={t} />}
        >
          <Leaf paper={paper} />
          <Clips doc={doc} sheet={sheet} />
          <SheetInk sheet={sheet} hand={hand} />
        </Sheet>
      ))}
    </>
  );
}

/** Sayfanın ekrandaki eni. Yakınlaştırınca veya telefon yan çevrilince tuvaller yeniden çizilir. */
const ShownWidth = createContext(0);

/** Yalnızca ekrana yakın sayfalar çizilir; uzun PDF'lerde telefon belleği dolmaz. */
function Sheet({ width, height, label, aged, over, children }: { width: number; height: number; label: string; aged: { texture: string; number: number } | null; over: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry?.isIntersecting ?? false), { root: element.closest('.preview'), rootMargin: '900px' });
    observer.observe(element);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = new ResizeObserver(() => {
      clearTimeout(timer);
      // Pencere sürüklenirken her adımda değil, durunca çizilir.
      timer = setTimeout(() => setShown(element.clientWidth), timer === undefined ? 0 : 150);
    });
    measure.observe(element);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      measure.disconnect();
    };
  }, []);

  const pose = aged && poseOf(aged.number);
  return (
    <div ref={ref} className="page" style={{ aspectRatio: `${width} / ${height}` }}>
      <div className="leaf" style={pose ? { transform: `rotate(${pose.tilt}rad) scale(${GROW})` } : undefined}>
        <div role="img" aria-label={label}>
          {near && shown > 0 && <ShownWidth value={shown}>{children}</ShownWidth>}
        </div>
        {near && over}
      </div>
      {near && pose && <i className="grain" style={{ backgroundImage: `url(${aged.texture})`, transform: pose.mirrored ? 'scaleX(-1)' : undefined }} />}
    </div>
  );
}

/** Taranmış sayfanın parçaları: şüpheliler işaretlidir, hepsine dokunup düzeltilebilir. */
function Pieces({ page, scan: { read, written }, loose, onFix, t }: { page: DocPage; scan: Scan; loose: Loose; onFix: (spot: Spot) => void; t: Texts }) {
  if (!read) return <p className="waiting">{t.scan.waiting}</p>;
  const [w, h] = [read.width / 100, read.height / 100];
  const scale = page.scene.width / read.width;
  return (
    <div className="pieces">
      {read.pieces.map((piece) => {
        if (piece.verdict === 'gone') return null;
        const doubtful = isDoubtful(piece, written.get(piece.id) ?? null);
        const { x0, y0, x1, y1 } = piece.box;
        const [dx, dy] = loose.shiftAt({ x0: x0 * scale, y0: y0 * scale, x1: x1 * scale, y1: y1 * scale }).map((v) => v / scale) as [number, number];
        return (
          <button
            key={piece.id}
            className={doubtful ? 'doubtful' : undefined}
            // Yüzlerce kelimenin her biri klavyede durak olmasın; şüpheliler olsun.
            tabIndex={doubtful ? 0 : -1}
            aria-label={t.scan.piece(piece.value, doubtful)}
            style={{ left: `${(x0 + dx - 4) / w}%`, top: `${(y0 + dy - 4) / h}%`, width: `${(x1 - x0 + 8) / w}%`, height: `${(y1 - y0 + 8) / h}%` }}
            onClick={() => onFix({ page: page.number, id: piece.id })}
          />
        );
      })}
    </div>
  );
}

interface Place {
  word: Word;
  box: Box;
  /** PDF'teki sayfanın numarası. */
  page: number;
}

/** Dokunulup düzeltilebilen kelimeler ve formüller; düzeltilmiş ve silinmiş olanlar işaretlidir. */
const Words = memo(function Words({ places, width: w, height: h, onEdit, t }: { places: Place[]; width: number; height: number; onEdit: (spot: EditSpot) => void; t: Texts }) {
  return (
    <div className="pieces">
      {places.map(({ word, box, page }, i) => {
        const removed = word.edit !== null && word.glyphs.length === 0;
        const pad = removed ? 0 : 0.1 * word.segment.tokens[0]!.size;
        return (
          <button
            key={i}
            className={removed ? 'removed' : word.edit ? 'edited' : undefined}
            // Yüzlerce kelimenin her biri klavyede durak olmasın; düzeltilenler olsun.
            tabIndex={word.edit ? 0 : -1}
            aria-label={removed ? t.edit.removed : t.edit.spot(word.text)}
            style={{ left: `${((box.x0 - pad) / w) * 100}%`, top: `${((box.y0 - pad) / h) * 100}%`, width: `${((width(box) + 2 * pad) / w) * 100}%`, height: `${((height(box) + 2 * pad) / h) * 100}%` }}
            onClick={() => onEdit({ page, segment: word.segment, from: word.from, to: word.to })}
          />
        );
      })}
    </div>
  );
});

function PageWords({ number, scene, loose, onEdit, t }: { number: number; scene: Scene; loose: Loose; onEdit: (spot: EditSpot) => void; t: Texts }) {
  const places = useMemo(
    () =>
      wordsOf(scene).map((word) => {
        const [dx, dy] = loose.shiftAt(word.box, true);
        const { x0, y0, x1, y1 } = word.box;
        return { word, box: { x0: x0 + dx, y0: y0 + dy, x1: x1 + dx, y1: y1 + dy }, page: number };
      }),
    [scene, loose, number],
  );
  return <Words places={places} width={scene.width} height={scene.height} onEdit={onEdit} t={t} />;
}

const wordAt = new WeakMap<Scene, Map<Glyph, Word>>();

/** Sayfadaki her sembolün hangi kelimede olduğu. */
function indexOf(scene: Scene): Map<Glyph, Word> {
  let index = wordAt.get(scene);
  if (!index) wordAt.set(scene, (index = new Map(wordsOf(scene).flatMap((word) => word.glyphs.map((g) => [g, word] as const)))));
  return index;
}

/** Defterdeki kelimeler, PDF'teki asıllarına bağlı: defterde dokunulan yer de düzeltilebilir. */
function SheetWords({ doc, sheet, onEdit, t }: { doc: Doc; sheet: NotebookPage; onEdit: (spot: EditSpot) => void; t: Texts }) {
  const places = useMemo(() => {
    // Taranmış sayfanın parçaları kendi penceresinde düzeltilir.
    const sources = sheet.sources.map((i) => doc.pages[i]!).filter((p) => !p.scan).map((p) => ({ page: p.number, index: indexOf(p.scene) }));
    const found = new Map<Word, Place>();
    for (const glyph of sheet.scene.glyphs) {
      for (const { page, index } of sources) {
        const word = index.get(glyph.from!);
        if (!word) continue;
        const place = found.get(word);
        found.set(word, { word, page, box: place ? union(place.box, glyph.box) : glyph.box });
        break;
      }
    }
    return [...found.values()];
  }, [doc, sheet]);
  return <Words places={places} width={PAPER.width} height={PAPER.height} onEdit={onEdit} t={t} />;
}

/** Tanınmayan sembollerin yerini asıl sayfada gösterir. */
function Unread({ page: { printed: scene } }: { page: DocPage }) {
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
  const shown = useContext(ShownWidth);
  useEffect(() => {
    if (canvas.current) return renderPage(page, canvas.current, shown);
  }, [page, shown]);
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
  const shown = useContext(ShownWidth);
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
  }, [doc, clips, shown]);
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
  const shown = useContext(ShownWidth);
  useEffect(() => {
    if (canvas.current) paintInk(canvas.current, placed, resize(canvas.current, width, height));
  }, [placed, width, height, shown]);
  return <canvas ref={canvas} data-ink={placed.length} />;
}

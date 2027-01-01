import type { Doc } from '../document';
import type { Texts } from '../i18n';
import { isDoubtful } from '../scan/pages';
import type { Spot } from './FixDialog';
import { Group } from './Group';
import type { ScanState } from './useScan';

interface Props {
  doc: Doc;
  state: ScanState;
  onStart: () => void;
  onStop: () => void;
  /** Şüpheli yerleri sırayla açar. */
  onReview: (spot: Spot) => void;
  t: Texts;
}

/** Bütün belgede, okuma sırasıyla kullanıcının bakması gereken yerler. */
export const doubtfulSpots = (doc: Doc): Spot[] =>
  doc.pages.flatMap(({ number, scan }) =>
    (scan?.read?.pieces ?? []).filter((piece) => isDoubtful(piece, scan!.written.get(piece.id) ?? null)).map((piece) => ({ page: number, id: piece.id })),
  );

/** Taranmış sayfaların durumu: okumayı başlatma, ilerleme, şüpheli yerler. */
export function ScanCard({ doc, state, onStart, onStop, onReview, t }: Props) {
  const scanned = doc.pages.filter((p) => p.scan);
  if (scanned.length === 0) return null;
  const waiting = scanned.filter((p) => !p.scan!.read).length;
  const spots = doubtfulSpots(doc);
  const blank = scanned.filter((p) => p.scan!.read?.pieces.length === 0).length;
  const MB = (bytes: number) => Math.round(bytes / 1e6);
  return (
    <Group tab="scan" title={t.scan.title}>
      {state.kind === 'loading' && (
        <>
          <progress value={state.bytes} max={state.total} aria-label={t.scan.loading(MB(state.bytes), MB(state.total))} />
          <p>{t.scan.loading(MB(state.bytes), MB(state.total))}</p>
        </>
      )}
      {state.kind === 'reading' && (
        <>
          <progress value={state.share} max={1} aria-label={t.scan.reading(state.done, state.total)} />
          <p>
            {t.scan.reading(state.done, state.total)} {state.left !== null && t.scan.left(Math.max(1, Math.round(state.left / 60_000)))}
          </p>
        </>
      )}
      {state.kind === 'failed' && <p className="warn">{t.scan.failed[state.problem]}</p>}
      {waiting > 0 && (state.kind === 'idle' || state.kind === 'failed') && (
        <>
          <p>{t.scan.found(waiting, doc.pages.length)}</p>
          {state.kind === 'idle' && !!state.missing && <p>{t.scan.download(MB(state.missing))}</p>}
          <div className="row">
            <button className="button" onClick={onStart}>
              {state.kind === 'failed' ? t.scan.retry : t.scan.start(waiting)}
            </button>
          </div>
        </>
      )}
      {(state.kind === 'loading' || state.kind === 'reading') && (
        <div className="row">
          <button className="button second" onClick={onStop}>
            {t.scan.stop}
          </button>
        </div>
      )}
      {blank > 0 && <p>{t.scan.blank(blank, doc.pages.length)}</p>}
      {waiting + blank < scanned.length && (
        <>
          <p>{spots.length > 0 ? t.scan.doubtful(spots.length) : t.scan.clean}</p>
          <p>{t.scan.hint}</p>
          {spots.length > 0 && (
            <div className="row">
              <button className={waiting > 0 ? 'button second' : 'button'} onClick={() => onReview(spots[0]!)}>
                {t.scan.review}
              </button>
            </div>
          )}
        </>
      )}
    </Group>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { scannedPage, unreadPages, type Doc, type DocPage } from '../document';
import { pageImage } from '../scan/pages';
import type { Piece, ReadPage } from '../scan/read';
import { createScanner, type Scanner } from '../scan/scanner';
import { fetchModels, fingerprint, forgetOld, loadPage, missingBytes, savePage } from '../scan/store';

export type ScanState =
  /** `missing`: inmesi gereken bayt; henüz bilinmiyorsa null. */
  | { kind: 'idle'; missing: number | null }
  | { kind: 'loading'; bytes: number; total: number }
  | { kind: 'reading'; done: number; total: number; share: number; left: number | null }
  | { kind: 'failed'; problem: 'download' | 'read' };

/** Düzeltme pencereleri ve formül dizgisi. Okunan sayfa gösterilmeden önce iner ki dokununca hemen açılsın. */
export const loadFixDialog = () => import('./FixDialog').then(({ FixDialog }) => ({ default: FixDialog }));

export const loadEditDialog = () => import('./EditDialog').then(({ EditDialog }) => ({ default: EditDialog }));

const makeCanvas = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });

/** Taranmış sayfaların okunması: modellerin inmesi, sayfaların sırayla okunması, sonucun saklanması. */
export function useScan(doc: Doc, file: File, assets: string, onPage: (page: DocPage) => void) {
  const [state, setState] = useState<ScanState>({ kind: 'idle', missing: null });
  const latest = useRef(doc);
  latest.current = doc;
  const place = useRef(onPage);
  place.current = onPage;
  const print = useRef<Promise<string | null>>(Promise.resolve(null));
  const work = useRef<{ stop: () => void } | null>(null);

  const stop = useCallback(() => {
    work.current?.stop();
    work.current = null;
    setState({ kind: 'idle', missing: null });
    void missingBytes().then((missing) => setState((old) => (old.kind === 'idle' ? { kind: 'idle', missing } : old)));
  }, []);

  /** Okunan sayfayı belgeye koyar; bu arada başka dosya açıldıysa bir şey yapmaz. */
  const put = useCallback(
    async (number: number, read: ReadPage, opened: Doc['opened']) => {
      await loadFixDialog();
      const current = latest.current;
      if (current.opened !== opened) return;
      place.current(await scannedPage(current, number, read, assets));
    },
    [assets],
  );

  const { opened } = doc;
  // Aynı dosya daha önce okunduysa sayfaları ve düzeltmeleri hazırdır.
  useEffect(() => {
    const waiting = unreadPages(latest.current);
    if (waiting.length === 0) return;
    print.current = file.arrayBuffer().then((data) => fingerprint(new Uint8Array(data)));
    let live = true;
    void (async () => {
      const key = await print.current;
      for (const { number } of waiting) {
        const read = key && live ? await loadPage(key, number) : null;
        if (read && live) await put(number, read, opened);
      }
      const missing = await missingBytes();
      if (live) setState((old) => (old.kind === 'idle' ? { kind: 'idle', missing } : old));
      void forgetOld();
    })();
    return () => {
      live = false;
      work.current?.stop();
      work.current = null;
      setState({ kind: 'idle', missing: null });
    };
  }, [opened, file, put]);

  const start = useCallback(async () => {
    const current = latest.current;
    if (work.current) return;
    const abort = new AbortController();
    let scanner: Scanner | null = null;
    const own = {
      stop() {
        abort.abort();
        scanner?.close();
      },
    };
    work.current = own;
    const live = () => work.current === own;
    let problem: 'download' | 'read' = 'download';
    try {
      setState({ kind: 'loading', bytes: 0, total: (await missingBytes()) || 1 });
      const files = await fetchModels((bytes, total) => live() && setState({ kind: 'loading', bytes, total }), abort.signal);
      if (!live()) return;
      await loadFixDialog();
      scanner = await createScanner(files);
      if (!live()) return scanner.close();
      problem = 'read';
      const queue = unreadPages(current);
      const shares = queue.map(() => 0);
      const began = performance.now();
      const tell = () => {
        if (!live()) return;
        const sum = shares.reduce((a, b) => a + b, 0);
        // Süre tahmini ancak bir sayfanın çoğu okununca anlamlıdır.
        const left = sum > 0.5 ? ((performance.now() - began) / sum) * (queue.length - sum) : null;
        setState({ kind: 'reading', done: shares.filter((s) => s === 1).length, total: queue.length, share: sum / queue.length, left });
      };
      tell();
      const key = await print.current;
      let next = 0;
      const lane = async () => {
        while (live() && next < queue.length) {
          const i = next++;
          const { original, number } = queue[i]!;
          const image = await pageImage(original, makeCanvas);
          if (!live()) return;
          const read = await scanner!.read(image, (share) => {
            // Sayfa belgeye yerleşmeden bitmiş sayılmaz.
            shares[i] = Math.min(share, 0.99);
            tell();
          });
          if (key) await savePage(key, number, read);
          await put(number, read, current.opened);
          shares[i] = 1;
          tell();
        }
      };
      await Promise.all(Array.from({ length: scanner.width }, lane));
      if (live()) stop();
    } catch (error) {
      if (!live()) return;
      console.error(error);
      own.stop();
      work.current = null;
      setState({ kind: 'failed', problem });
    }
  }, [put, stop]);

  /** Kullanıcının bir parçada yaptığı değişiklik. */
  const change = useCallback(
    async (number: number, piece: Piece) => {
      const current = latest.current;
      const read = current.pages.find((p) => p.number === number)?.scan?.read;
      if (!read) return;
      const fixed = { ...read, pieces: read.pieces.map((p) => (p.id === piece.id ? piece : p)) };
      await put(number, fixed, current.opened);
      const key = await print.current;
      if (key) await savePage(key, number, fixed);
    },
    [put],
  );

  return { state, start, stop, change };
}

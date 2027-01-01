import { useCallback, useEffect, useMemo, useRef } from 'react';
import { withEdits, type Doc } from '../document';
import type { Edit } from '../edit/rewrite';
import { fingerprint, loadEdits, saveEdits } from '../scan/store';

/** Kullanıcının sayfalarda yaptığı düzeltmeler: saklanır, aynı PDF yeniden açılınca geri gelir. */
export function useEdits(doc: Doc, file: File, onDoc: (change: (doc: Doc) => Doc) => void) {
  const latest = useRef(doc);
  latest.current = doc;
  const place = useRef(onDoc);
  place.current = onDoc;
  const print = useRef<Promise<string | null>>(Promise.resolve(null));

  const { opened } = doc;
  useEffect(() => {
    print.current = file.arrayBuffer().then((data) => fingerprint(new Uint8Array(data)));
    let live = true;
    void (async () => {
      const key = await print.current;
      const saved = key && (await loadEdits(key));
      if (!saved || !live) return;
      // Depo okunurken kullanıcı bir yeri düzelttiyse o sayfaya dokunulmaz.
      place.current((old) => [...saved].reduce((sum, [number, edits]) => (sum.all.find((p) => p.number === number)?.edits.length ? sum : withEdits(sum, number, edits)), old));
    })();
    return () => {
      live = false;
    };
  }, [opened, file]);

  const change = useCallback(async (number: number, edits: readonly Edit[]) => {
    place.current((old) => withEdits(old, number, edits));
    const pages = new Map(latest.current.all.filter((p) => p.edits.length > 0).map((p) => [p.number, p.edits]));
    if (edits.length > 0) pages.set(number, edits);
    else pages.delete(number);
    const key = await print.current;
    if (key) await saveEdits(key, pages);
  }, []);

  const count = useMemo(() => doc.pages.reduce((sum, p) => sum + p.edits.length, 0), [doc.pages]);

  /** En son düzeltilen yer PDF'teki hâline döner. */
  const undo = useCallback(() => {
    const all = latest.current.pages.flatMap((page) => page.edits.map((edit) => ({ page, edit })));
    const last = all.reduce((a, b) => (b.edit.time > a.edit.time ? b : a));
    void change(last.page.number, last.page.edits.filter((e) => e !== last.edit));
  }, [change]);

  return { change, count, undo };
}

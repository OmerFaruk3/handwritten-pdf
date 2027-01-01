import '../pdf/worker';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Alphabet } from '../hand/alphabet';
import type { Drawing } from '../hand/ink';
import type { Texts } from '../i18n';
import { sheetsOf, STANDARD } from '../paper/layout';
import { loadPhotos } from '../paper/load';
import { readSheet, type Sample } from '../paper/read';
import { makeTemplate } from '../paper/template';
import type { Entry } from '../scene/inventory';
import { Thumb } from './DrawDialog';
import { neededFor, SHEET, wanted } from './letters';

interface Props {
  alphabet: Alphabet;
  /** Açık PDF'teki semboller; PDF yoksa boş. */
  entries: Entry[];
  assets: string;
  pen: number;
  t: Texts;
  onDownload: (data: Uint8Array<ArrayBuffer>, type: string, name: string) => void;
  onSave: (letters: Map<string, readonly Drawing[]>) => void;
  onClose: () => void;
}

interface Page {
  id: number;
  page: number;
  total: number;
  empty: number;
  samples: Sample[];
  /** Kullanıcının beğenmediği örnekler. */
  left: ReadonlySet<Sample>;
}

type Problem = keyof Texts['paper']['problems'];

let lastId = 0;
/** Uzun hesaptan önce ekranın yenilenmesine sıra verir. */
const breathe = () => new Promise((resolve) => setTimeout(resolve, 30));

/** Harfleri kâğıttan alma: şablonu indir, doldurup fotoğrafla, gözden geçir. */
export function PaperDialog({ alphabet, entries, assets, pen, t, onDownload, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const open = useRef(true);
  const missing = useMemo(() => neededFor(entries).filter((s) => (alphabet[s]?.length ?? 0) < wanted(s)), [alphabet, entries]);
  const forPdf = useMemo(() => sheetsOf(missing), [missing]);
  const [wantsPdf, setWantsPdf] = useState(forPdf.length > 0);
  const [making, setMaking] = useState<'no' | 'yes' | 'failed'>('no');
  const [reading, setReading] = useState<string | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [problems, setProblems] = useState<{ name: string; problem: Problem }[]>([]);
  const [replace, setReplace] = useState(false);

  useEffect(() => {
    const element = dialog.current!;
    open.current = true;
    element.showModal();
    return () => {
      open.current = false;
      element.close();
    };
  }, []);

  const letters = new Map<string, Drawing[]>();
  for (const { samples, left } of pages) {
    for (const sample of samples) {
      if (!left.has(sample)) letters.set(sample.sym, [...(letters.get(sample.sym) ?? []), sample.drawing]);
    }
  }
  const count = [...letters.values()].reduce((sum, list) => sum + list.length, 0);

  async function download() {
    setMaking('yes');
    await breathe();
    try {
      const printed = new Map(entries.flatMap((e) => (e.sym === null ? [] : [[e.sym, e.sample] as const])));
      const data = await makeTemplate(wantsPdf ? forPdf : STANDARD, printed, t.paper.sheetTexts);
      onDownload(data as Uint8Array<ArrayBuffer>, 'application/pdf', t.paper.fileName);
      setMaking('no');
    } catch (error) {
      console.error(error);
      setMaking('failed');
    }
  }

  async function add(files: File[]) {
    setProblems([]);
    for (const file of files) {
      setReading(file.name);
      const fail = (problem: Problem) => setProblems((old) => [...old, { name: file.name, problem }]);
      try {
        for await (const image of loadPhotos(file, assets)) {
          await breathe();
          if (!open.current) return;
          const result = readSheet(image);
          if (!result.ok) fail(result.problem);
          else if (result.samples.length === 0) fail('empty');
          else {
            const { sheet, samples, empty } = result;
            setPages((old) => [...old, { id: ++lastId, page: sheet.page, total: sheet.total, samples, empty, left: new Set() }]);
          }
        }
      } catch (error) {
        console.error(error);
        fail('file');
      }
    }
    setReading(null);
  }

  function toggle(id: number, sample: Sample) {
    setPages((old) =>
      old.map((page) => {
        if (page.id !== id) return page;
        const left = new Set(page.left);
        if (!left.delete(sample)) left.add(sample);
        return { ...page, left };
      }),
    );
  }

  return (
    <dialog
      ref={dialog}
      className="draw"
      aria-label={t.paper.title}
      onCancel={(e) => {
        // Dosya seçme penceresinden vazgeçmek de bu olayı doğurur.
        if (e.target !== dialog.current) return;
        e.preventDefault();
        // Okunan harfler yanlışlıkla Esc'e basınca kaybolmasın.
        if (pages.length === 0) onClose();
      }}
    >
      <div className="draw-head">
        <h2>{t.paper.title}</h2>
        <button className="plain" onClick={onClose}>
          {pages.length > 0 ? t.paper.cancel : t.paper.close}
        </button>
      </div>

      <h3>{t.paper.print}</h3>
      {forPdf.length > 0 ? (
        <div className="choices">
          {[true, false].map((v) => (
            <label key={String(v)}>
              <input type="radio" name="set" checked={wantsPdf === v} onChange={() => setWantsPdf(v)} />
              {v ? t.paper.forPdf(missing.length, forPdf.length) : t.paper.basic(SHEET.length, STANDARD.length)}
            </label>
          ))}
        </div>
      ) : (
        <p>{t.paper.basic(SHEET.length, STANDARD.length)}</p>
      )}
      <div className="row">
        <button className={pages.length > 0 ? 'button second' : 'button'} onClick={() => void download()} disabled={making === 'yes'}>
          {making === 'yes' ? t.paper.downloading : t.paper.download}
        </button>
      </div>
      {making === 'failed' && <p className="warn">{t.paper.failed}</p>}

      <h3>{t.paper.fill}</h3>
      <p>{t.paper.hint}</p>
      <p>{t.paper.device}</p>
      <div className="row">
        <label className="button second">
          {pages.length > 0 ? t.paper.more : t.paper.upload}
          <input
            type="file"
            accept="image/*,application/pdf,.pdf"
            multiple
            disabled={reading !== null}
            onChange={(e) => {
              void add([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      <div role="status">
        {reading !== null && <p>{t.paper.reading(reading)}</p>}
        {problems.map(({ name, problem }, i) => (
          <p key={i} className="warn">
            {name}: {t.paper.problems[problem]}
          </p>
        ))}
      </div>

      {pages.length > 0 && (
        <>
          <h3>{t.paper.check}</h3>
          <p>{t.paper.checkHint}</p>
          {pages.some((p) => p.samples.some((s) => s.cut)) && <p>{t.paper.cutHint}</p>}
          {pages.map(({ id, page, total, empty, samples, left }) => (
            <section key={id} aria-label={t.paper.sheet(page, total, samples.length, empty)}>
              <div className="draw-head">
                <h4>{t.paper.sheet(page, total, samples.length, empty)}</h4>
                <button className="plain" onClick={() => setPages(pages.filter((p) => p.id !== id))}>
                  {t.paper.drop}
                </button>
              </div>
              <ul className="symbols found">
                {samples.map((sample, i) => (
                  <li key={i}>
                    <button
                      className={sample.cut ? 'own cut' : 'own'}
                      aria-pressed={!left.has(sample)}
                      aria-label={t.paper.sample(sample.sym, samples.slice(0, i + 1).filter((s) => s.sym === sample.sym).length, sample.cut)}
                      onClick={() => toggle(id, sample)}
                    >
                      <Thumb drawing={sample.drawing} pen={pen} />
                    </button>
                    <small>{sample.sym}</small>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div className="save">
            {[...letters.keys()].some((sym) => alphabet[sym]) && (
              <label>
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
                {t.paper.replace}
              </label>
            )}
            <button
              className="button"
              disabled={count === 0 || reading !== null}
              onClick={() => onSave(new Map([...letters].map(([sym, list]) => [sym, [...(replace ? [] : (alphabet[sym] ?? [])), ...list]])))}
            >
              {t.paper.save(count)}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}

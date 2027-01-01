import { memo } from 'react';
import type { Texts } from '../i18n';
import { text } from '../notebook/rows';
import type { StoryBlock } from '../notebook/story';
import { printPath } from '../scene/svg';

/** Birlikte taşınan bloklar: şekil ile açıklaması. */
export type Part = StoryBlock[];

/** Blokları listede tek satır olacak parçalara ayırır. */
export function partsOf(blocks: StoryBlock[]): Part[] {
  const parts: Part[] = [];
  let open = false;
  for (const block of blocks) {
    if (open) parts.at(-1)!.push(block);
    else parts.push([block]);
    open = block.keep && !(block.kind === 'text' && block.role === 'heading');
  }
  return parts;
}

export const partId = (part: Part) => part[0]!.id;

interface PartsProps {
  parts: Part[];
  skipped: ReadonlySet<string>;
  changed: boolean;
  /** Seçilen sayfaların PDF'teki numaraları. */
  numbers: number[];
  t: Texts;
  onMove: (index: number, by: -1 | 1) => void;
  onSkip: (id: string, skip: boolean) => void;
  onReset: () => void;
}

/** Okuma sırası yanlış bulunmuşsa kullanıcı burada düzeltir; istemediği bölümü çıkarır. */
export function Parts({ parts, skipped, changed, numbers, t, onMove, onSkip, onReset }: PartsProps) {
  return (
    <div className="parts">
      <p>{t.notebook.hint}</p>
      {changed && (
        <button className="plain flush" onClick={onReset}>
          {t.notebook.reset}
        </button>
      )}
      <ol>
        {parts.map((part, i) => {
          const id = partId(part);
          return (
            <li key={id} className={skipped.has(id) ? 'skipped' : undefined}>
              <label>
                <input type="checkbox" checked={!skipped.has(id)} onChange={(e) => onSkip(id, !e.target.checked)} />
                <Glance part={part} number={numbers[part[0]!.page]!} t={t} />
              </label>
              <button aria-label={t.notebook.up} disabled={i === 0} onClick={() => onMove(i, -1)}>
                ↑
              </button>
              <button aria-label={t.notebook.down} disabled={i === parts.length - 1} onClick={() => onMove(i, 1)}>
                ↓
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Bölümün ne olduğu ve nasıl başladığı. Denklem, PDF'teki görünüşüyle gösterilir. */
const Glance = memo(function Glance({ part, number, t }: { part: Part; number: number; t: Texts }) {
  const main = part.find((b) => b.kind === 'solid') ?? part[0]!;
  const words = part.find((b) => b.kind === 'text');
  const start = words ? [...words.marker, ...words.tokens].slice(0, 24).map((w) => (w.glue === 'none' ? '' : ' ') + text(w)).join('') : main.kind === 'solid' && main.role !== 'formula' ? text(main.strips[0]!) : '';
  return (
    <span>
      <small>
        {main.extra ? t.notebook.kinds.extra : t.notebook.kinds[main.role]} · {t.notebook.source(number)}
      </small>
      {main.kind === 'solid' && main.role === 'formula' ? (
        <svg viewBox={`${main.box.x0} ${main.box.y0} ${main.box.x1 - main.box.x0} ${main.box.y1 - main.box.y0}`} style={{ height: `${Math.min(6, (main.box.y1 - main.box.y0) / 11)}rem` }} aria-hidden="true">
          {main.strips.map((strip, i) => (
            <path key={i} d={printPath(strip.glyphs, strip.rules)} />
          ))}
        </svg>
      ) : (
        <span className="start">{start}</span>
      )}
    </span>
  );
});

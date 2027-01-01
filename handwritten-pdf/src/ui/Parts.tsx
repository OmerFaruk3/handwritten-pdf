import { memo } from 'react';
import type { Texts } from '../i18n';
import { text } from '../notebook/rows';
import type { StoryBlock } from '../notebook/story';
import type { Box } from '../scene/geometry';
import type { Glyph } from '../scene/merge';
import { svgPath } from '../scene/svg';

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
  t: Texts;
  onMove: (index: number, by: -1 | 1) => void;
  onSkip: (id: string, skip: boolean) => void;
  onReset: () => void;
}

/** Okuma sırası yanlış bulunmuşsa kullanıcı burada düzeltir; istemediği bölümü çıkarır. */
export function Parts({ parts, skipped, changed, t, onMove, onSkip, onReset }: PartsProps) {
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
                <Glance part={part} t={t} />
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

/** Kökün üst çizgisi, sembolün dış hattında yoktur. */
const rootBar = ({ barFrom, box, size }: Glyph): Box[] => (barFrom === undefined ? [] : [{ x0: barFrom - 0.02 * size, y0: box.y0, x1: box.x1, y1: box.y0 + 0.04 * size }]);

/** Bölümün ne olduğu ve nasıl başladığı. Denklem, PDF'teki görünüşüyle gösterilir. */
const Glance = memo(function Glance({ part, t }: { part: Part; t: Texts }) {
  const main = part.find((b) => b.kind === 'solid') ?? part[0]!;
  const words = part.find((b) => b.kind === 'text');
  const start = words ? [...words.marker, ...words.tokens].slice(0, 24).map((w) => (w.glue === 'none' ? '' : ' ') + text(w)).join('') : main.kind === 'solid' && main.role !== 'formula' ? text(main.strips[0]!) : '';
  return (
    <span>
      <small>
        {main.extra ? t.notebook.kinds.extra : t.notebook.kinds[main.role]} · {t.notebook.source(main.page + 1)}
      </small>
      {main.kind === 'solid' && main.role === 'formula' ? (
        <svg viewBox={`${main.box.x0} ${main.box.y0} ${main.box.x1 - main.box.x0} ${main.box.y1 - main.box.y0}`} style={{ height: `${Math.min(6, (main.box.y1 - main.box.y0) / 11)}rem` }} aria-hidden="true">
          {main.strips.map((strip, i) => (
            <path key={i} d={svgPath(strip.glyphs.flatMap((g) => g.outline)) + [...strip.rules.map((r) => r.box), ...strip.glyphs.flatMap(rootBar)].map(({ x0, y0, x1, y1 }) => `M${x0} ${y0}H${x1}V${y1}H${x0}Z`).join('')} />
          ))}
        </svg>
      ) : (
        <span className="start">{start}</span>
      )}
    </span>
  );
});

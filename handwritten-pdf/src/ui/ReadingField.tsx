import { useRef } from 'react';
import type { Texts } from '../i18n';

interface Props {
  kind: 'word' | 'formula';
  value: string;
  onKind: (kind: 'word' | 'formula') => void;
  onValue: (value: string) => void;
  /** Düz yazıda Enter tuşu. */
  onEnter?: () => void;
  t: Texts;
}

/** LaTeX bilmeyen de sık geçenleri ekleyebilsin: düğmenin yazısı, eklenen metin, imlecin geri gideceği yer. */
const INSERTS: [string, string, number][] = [
  ['x²', '^{}', 1],
  ['x₁', '_{}', 1],
  ['a⁄b', '\\frac{}{}', 3],
  ['√', '\\sqrt{}', 1],
  ['∑', '\\sum_{}^{}', 4],
  ['∫', '\\int_{}^{}', 4],
  ['≤', '\\leq ', 0],
  ['≥', '\\geq ', 0],
  ['≠', '\\neq ', 0],
  ['→', '\\to ', 0],
  ['∞', '\\infty ', 0],
  ['∈', '\\in ', 0],
  ['∂', '\\partial ', 0],
  ['α', '\\alpha ', 0],
  ['β', '\\beta ', 0],
  ['θ', '\\theta ', 0],
  ['λ', '\\lambda ', 0],
  ['π', '\\pi ', 0],
];

/** Yazılacak olan: düz yazı ya da LaTeX formülü. */
export function ReadingField({ kind, value, onKind, onValue, onEnter, t }: Props) {
  const field = useRef<HTMLTextAreaElement>(null);

  function insert(text: string, back: number) {
    const input = field.current!;
    const [from, to] = [input.selectionStart, input.selectionEnd];
    onValue(value.slice(0, from) + text + value.slice(to));
    const at = from + text.length - back;
    // İmleç, React yeni metni yazdıktan sonra yerleşir.
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(at, at);
    });
  }

  return (
    <>
      <fieldset>
        <legend>{t.scan.kind}</legend>
        {(['word', 'formula'] as const).map((k) => (
          <label key={k} className="choice">
            <input type="radio" name="kind" checked={kind === k} onChange={() => onKind(k)} />
            {t.scan.kinds[k]}
          </label>
        ))}
      </fieldset>
      <label className="text">
        {kind === 'formula' ? t.scan.latex : t.scan.text}
        <textarea
          ref={field}
          rows={kind === 'formula' ? 4 : 1}
          value={value}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || kind === 'formula' || !onEnter) return;
            e.preventDefault();
            onEnter();
          }}
          onChange={(e) => onValue(kind === 'word' ? e.target.value.replaceAll('\n', ' ') : e.target.value)}
        />
      </label>
      {kind === 'formula' && (
        <div className="inserts">
          {INSERTS.map(([label, text, back]) => (
            <button key={label} aria-label={t.scan.insert(label)} onClick={() => insert(text, back)}>
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

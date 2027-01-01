import { useState } from 'react';
import type { Writing, Writings } from '../hand/store';
import type { Texts } from '../i18n';
import { Icon } from './Icon';

export const nameOf = ({ list }: Writings, writing: Writing, t: Texts) => writing.name || t.letters.unnamed(list.indexOf(writing) + 1);

interface TabsProps {
  writings: Writings;
  onPick: (id: string) => void;
  onAdd: () => void;
  t: Texts;
}

/** Birden çok yazı varsa hangisinin kullanılacağı. */
export const WritingTabs = ({ writings, onPick, onAdd, t }: TabsProps) => (
  <div className="writings">
    <fieldset aria-label={t.letters.writing}>
      {writings.list.map((writing) => (
        <label key={writing.id}>
          <input type="radio" name="writing" checked={writing.id === writings.current} onChange={() => onPick(writing.id)} />
          <span>{nameOf(writings, writing, t)}</span>
        </label>
      ))}
    </fieldset>
    <button aria-label={t.letters.add} title={t.letters.add} onClick={onAdd}>
      <Icon name="more" />
    </button>
  </div>
);

interface FormProps {
  kind: 'add' | 'rename' | 'remove';
  /** Değiştirilen yazının şimdiki adı. */
  name: string;
  /** İçindeki sembol sayısı. */
  count: number;
  t: Texts;
  onDone: (name: string) => void;
  onCancel: () => void;
}

/** Yeni yazı ekleme, adını değiştirme ya da silmeden önce sorma. */
export function WritingForm({ kind, name, count, t, onDone, onCancel }: FormProps) {
  const [value, setValue] = useState(kind === 'rename' ? name : '');
  const ready = kind === 'remove' || value.trim() !== '';
  return (
    <form
      className="ask"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onDone(value.trim());
      }}
    >
      {kind === 'remove' ? (
        <p>{t.letters.sure(name, count)}</p>
      ) : (
        <label>
          {t.letters.name}
          <input type="text" autoFocus maxLength={24} value={value} placeholder={t.letters.nameHint} onChange={(e) => setValue(e.target.value)} />
        </label>
      )}
      {kind === 'add' && <p>{t.letters.addHint}</p>}
      <div className="row">
        <button className={kind === 'remove' ? 'button danger' : 'button'} disabled={!ready}>
          {{ add: t.letters.create, rename: t.letters.save, remove: t.letters.yes }[kind]}
        </button>
        <button type="button" className="button second" onClick={onCancel}>
          {t.letters.cancel}
        </button>
      </div>
    </form>
  );
}

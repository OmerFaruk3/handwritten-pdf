import { useState, type ReactNode } from 'react';
import type { Alphabet } from '../hand/alphabet';
import type { Texts } from '../i18n';
import { Handwriting, Specimen } from './Handwriting';

interface Props {
  alphabet: Alphabet;
  /** Dosya seçme ve örnek düğmeleri. */
  picker: ReactNode;
  /** Açılamayan dosyanın açıklaması. */
  problem: ReactNode;
  lang: ReactNode;
  /** Harf çizme, kâğıttan alma ve yedekleme. */
  letters: ReactNode;
  t: Texts;
}

/** PDF açılmadan önceki ekran: ne yaptığı, çalışan bir örnek ve kullanıcının alfabesi. */
export function Start({ alphabet, picker, problem, lang, letters, t }: Props) {
  return (
    <div className="start">
      <header className="hero">
        <div className="wrap">
          {lang}
          <div className="words">
            <h1>
              <Handwriting text={t.title} alphabet={alphabet} />
            </h1>
            <p>{t.intro}</p>
            {picker}
            {problem}
            <p className="quiet">{t.private}</p>
          </div>
          <Compare label={t.compare} />
        </div>
      </header>
      <section className="alphabet wrap">
        <div>
          <h2>{t.letters.title}</h2>
          {letters}
        </div>
        <Specimen alphabet={alphabet} label={t.letters.specimen} />
      </section>
      <footer className="wrap">
        <a href="https://github.com/OmerFaruk3/handwritten-pdf">{t.source}</a>
        <a href="./licenses.txt">{t.licenses}</a>
      </footer>
    </div>
  );
}

/** Aynı sayfanın basılı ve el yazısı hâli; aradaki çizgi kaydırılır. */
function Compare({ label }: { label: string }) {
  const [at, setAt] = useState(38);
  return (
    <div className="compare" style={{ '--at': `${at}%` }}>
      <img src="./ornek-basili.webp" alt="" width={1400} height={1215} />
      <img src="./ornek-el-yazisi.webp" alt="" width={1400} height={1215} />
      <input type="range" min={0} max={100} step={0.5} value={at} aria-label={label} onChange={(e) => setAt(Number(e.target.value))} />
      <i aria-hidden="true" />
    </div>
  );
}

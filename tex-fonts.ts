/**
 * src/symbols/tex-fonts.json dosyasını TeX Live fontlarından üretir.
 * Kullanım: node scripts/tex-fonts.ts   (TeX Live gerekir; dosya depoda hazır durur)
 */
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { symbolFromGlyphName } from '../src/symbols/glyph-names.ts';
import { normalize } from '../src/symbols/normalize.ts';
import { fontFamily, familyStyle } from '../src/symbols/families.ts';

const kpse = (file: string) => execFileSync('kpsewhich', [file]).toString().trim();
const TYPE1 = kpse('cmr10.pfb').replace(/amsfonts\/cm\/cmr10\.pfb$/, '');

// Adobe listesi: glif adı -> Unicode
const adobe = new Map<string, string>();
for (const [, name, hex] of readFileSync(kpse('glyphtounicode.tex'), 'latin1').matchAll(
  /\\pdfglyphtounicode\{([^}]+)\}\{([0-9A-Fa-f ]+)\}/g,
)) {
  adobe.set(name!, String.fromCodePoint(...hex!.trim().split(/\s+/).map((h) => parseInt(h, 16))));
}

const isUsable = (s: string) => !/[\p{Cc}\p{Co}\p{Cn}\p{Cs}\uFFFD]/u.test(s);

function toSymbol(name: string, family: string): string | null {
  const known = symbolFromGlyphName(name);
  if (known) return known;
  const bb = /^bb([A-Za-z])$/.exec(name)?.[1];
  if (bb) return normalize(String.fromCodePoint(0x1d538 + (bb < 'a' ? bb.charCodeAt(0) - 65 : bb.charCodeAt(0) - 71))).sym;
  // Fraktur fontundaki `dalt`, `fnos` gibi adlar harfin başka biçimidir.
  const alternative = familyStyle(family) === 'fraktur' ? /^([A-Za-z])(?:alt|nos)$/.exec(name)?.[1] : undefined;
  const unicode = alternative ?? adobe.get(name);
  if (!unicode || !isUsable(unicode)) return null;
  return [...unicode].map((c) => normalize(c).sym).join('');
}

const DIRS = [
  'amsfonts/cm',
  'amsfonts/cmextra',
  'amsfonts/symbols',
  'amsfonts/euler',
  'amsfonts/latxfont',
  'rsfs',
  'txfonts',
  'pxfonts',
  'mathpazo',
  'stmaryrd',
  'esint-type1',
  'wasy-type1',
  // Adobe Symbol'ün açık karşılığı
  '../urw/symbol',
];
// Çizim parçaları içerir, sembol içermez.
const SKIP = /^(LINE|LCIRCLE|CMDUNH|CMFF|CMFI|CMINCH)/;

// Fontun kendi adlandırması yanıltıcı olan kodlar. Doğru karşılıklar amssymb ve LaTeX
// komutlarından bilinir; tests/symbols.test.ts bunları ikinci bir motorla sınar.
const FIXES: Record<string, Record<number, string>> = {
  MSAM: { 6: '◊', 7: '⧫', 36: '≗', 70: '★', 110: '⋘', 111: '⋙' },
  MSBM: { 118: '⪸', 119: '⪷', 122: 'ϝ', 123: 'ϰ' },
  CMSY: { 125: '♢', 126: '♡' },
};
/** Aynı kod düzenini kullanan fontlar. */
const ALIKE: Record<string, string[]> = {
  MSAM: ['TXSYA', 'TXBSYA', 'PXSYA', 'PXBSYA'],
  MSBM: ['TXSYB', 'TXBSYB', 'PXSYB', 'PXBSYB'],
  CMSY: ['CMBSY', 'TXSY', 'TXBSY', 'PXSY', 'PXBSY'],
};

const baseFamily = (family: string) => Object.keys(ALIKE).find((k) => ALIKE[k]!.includes(family)) ?? family;

const tables: Record<string, string>[] = [];
const families: Record<string, number> = {};
const names: Record<string, string> = {};
const unknown: string[] = [];

for (const dir of DIRS) {
  for (const file of globSync(`${TYPE1}${dir}/*.pfb`).sort()) {
    const text = readFileSync(file, 'latin1');
    const family = fontFamily(/\/FontName\s*\/(\S+)/.exec(text)?.[1] ?? '');
    if (!family || SKIP.test(family) || family in families) continue;
    const table: Record<string, string> = {};
    for (const [, code, name] of text.matchAll(/dup\s*(\d+)\s*\/(\S+)\s+put/g)) {
      if (name === '.notdef') continue;
      const sym = toSymbol(name!, family);
      if (!sym) {
        unknown.push(`${family}:${name}`);
        continue;
      }
      table[code!] = sym;
      // Ad tek başına da işe yarar: font yeniden kodlanmışsa kod değil ad güvenilirdir.
      if (!familyStyle(family) && !(+code! in (FIXES[baseFamily(family)] ?? {})) && !/^a\d+$/.test(name!)) names[name!] ??= sym;
    }
    if (Object.keys(table).length === 0) continue;
    const key = JSON.stringify(table);
    const same = tables.findIndex((t) => JSON.stringify(t) === key);
    families[family] = same >= 0 ? same : tables.push(table) - 1;
  }
}

for (const [family, fixes] of Object.entries(FIXES)) {
  for (const same of [family, ...(ALIKE[family] ?? [])]) {
    const table = tables[families[same]!];
    if (!table) throw new Error(`${same} fontu bulunamadı`);
    Object.assign(table, fixes);
  }
}
// txfonts bu ikisini amssymb'nin tersine dizer.
for (const family of ALIKE.MSBM!) Object.assign(tables[families[family]!]!, { 118: '⪷', 119: '⪸' });
for (const name of ['SYMBOL', 'SYMBOLMT', 'STANDARDSYMBOLSPS']) families[name] = families.STANDARDSYML!;

// T1 kodlaması: Türkçe harfleri içeren LaTeX yazı fontları (ecrm...). Çoğu PDF'e adsız resim olarak gömülür.
const cork = readFileSync(kpse('ec.enc'), 'latin1').replace(/%.*/g, '').match(/\[([^\]]*)\]/)![1]!;
const t1: Record<string, string> = {};
[...cork.matchAll(/\/(\S+)/g)].forEach(([, name], code) => {
  const sym = name === '.notdef' ? null : toSymbol(name!, 'ECRM');
  if (sym) t1[code] = sym;
});
const t1Index = tables.push(t1) - 1;
const T1_SIZES: Record<string, number[]> = {
  ecrm: [700, 800, 900, 1000, 1095, 1200, 1440, 1728],
  ecbx: [800, 900, 1000, 1095, 1200, 1440, 1728],
  ecti: [800, 900, 1000, 1095, 1200],
  ecsl: [1000, 1095, 1200],
  eccc: [1000, 1095, 1200],
  ectt: [800, 900, 1000, 1095, 1200],
  ecss: [800, 1000, 1095, 1200],
};
for (const name of Object.keys(T1_SIZES)) families[name.toUpperCase()] = t1Index;

// Karakter genişlikleri: adı olmayan fontları tanımak için parmak izi.
const widths: Record<string, Record<string, number>> = {};
const SIZES: Record<string, number[]> = {
  cmr: [5, 6, 7, 8, 9, 10, 12, 17],
  cmbx: [5, 6, 7, 8, 9, 10, 12],
  cmti: [7, 8, 9, 10, 12],
  cmsl: [8, 9, 10, 12],
  cmtt: [8, 9, 10, 12],
  cmcsc: [10],
  cmss: [8, 9, 10, 12, 17],
  cmssbx: [10],
  cmmi: [5, 6, 7, 8, 9, 10, 12],
  cmmib: [5, 7, 10],
  cmsy: [5, 6, 7, 8, 9, 10],
  cmbsy: [5, 7, 10],
  cmex: [10],
  msam: [5, 7, 10],
  msbm: [5, 7, 10],
};
const metric = (font: string) => execFileSync('kpsewhich', ['-mktex=tfm', `${font}.tfm`], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const t1Fonts = Object.entries(T1_SIZES).flatMap(([name, sizes]) => sizes.map((s) => name + String(s).padStart(4, '0')));
for (const font of [...Object.entries(SIZES).flatMap(([name, sizes]) => sizes.map((s) => name + s)), ...t1Fonts]) {
  const pl = execFileSync('tftopl', ['-charcode-format=octal', metric(font)]).toString();
  const row: Record<string, number> = {};
  for (const [, code, width] of pl.matchAll(/\(CHARACTER O (\d+)\s+\(CHARWD R ([\d.]+)\)/g)) {
    row[parseInt(code!, 8)] = Math.round(Number(width) * 1000);
  }
  widths[font.toUpperCase()] = row;
}

const out = new URL('../src/symbols/tex-fonts.json', import.meta.url);
writeFileSync(out, JSON.stringify({ families, tables, names, widths }) + '\n');
console.log(`${Object.keys(families).length} aile, ${tables.length} tablo, ${Object.keys(names).length} ad`);
console.log(`Karşılığı olmayan ${new Set(unknown).size} karakter, "tanınmayan" sayılır:`);
console.log([...new Set(unknown)].join(' ').slice(0, 3000));

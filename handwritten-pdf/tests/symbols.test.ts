import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { identifier } from '../src/symbols/identify.ts';
import { scenes } from './helpers.ts';

/** [LaTeX komutu, beklenen semboller]. Elle gözden geçirildi, ayrı bir LaTeX motoruyla doğrulandı. */
const expected: [command: string, symbols: string][] = JSON.parse(
  readFileSync('tests/fixtures/semboller/beklenen.json', 'utf8'),
);

/** Fontun gerçekten başka çizdiği ya da hiç içermediği komutlar. */
const DIFFERENT: Record<string, Record<string, string>> = {
  cm: {},
  tx: { '\\_': '_', '\\iint': '∬', '\\iiint': '∭' },
  times: { '\\epsilon': 'ε', '\\varrho': 'ρ', '\\Upsilon': 'ϒ', '\\amalg': '', '\\coprod': '', '\\jmath': '', '\\_': '_' },
  otf: {
    '\\ldots': '…',
    '\\cdots': '⋯',
    '\\vdots': '⋮',
    '\\ddots': '⋱',
    '\\_': '_',
    "f''": 'f ″',
    '\\overrightarrow{AB}': 'A B ⃗',
    '\\iint': '∬',
    '\\iiint': '∭',
    // Latin Modern'de olmadığı için LaTeX hata metni basıyor.
    '\\smallsetminus': '1 3 5 −',
  },
};

test.each(['cm', 'times', 'tx', 'otf'])('504 LaTeX komutu %s fontunda doğru tanınır', { timeout: 60_000 }, async (font) => {
  const pages = await scenes(`tests/fixtures/semboller/${font}.pdf`);
  expect(pages).toHaveLength(expected.length);
  const wrong: string[] = [];
  let checked = 0;
  expected.forEach(([command, symbols], i) => {
    const { raw, scene } = pages[i]!;
    const found = scene.glyphs.map((g) => g.sym ?? `?${g.code}`).sort().join(' ');
    // Bu fontta bulunmayan AMS sembollerinin sayfası ya boş ya da görünmez bir karakter içeriyor.
    if (font === 'otf' && raw.total === raw.blank) return;
    checked++;
    if (found !== (DIFFERENT[font]![command] ?? symbols)) wrong.push(`${command}: ${symbols} yerine ${found}`);
  });
  expect(wrong).toEqual([]);
  // Sayı sabit: bir sembol kaybolursa "fontta yok" sayılıp gözden kaçmasın.
  expect(checked).toBe(font === 'otf' ? 449 : 504);
});

test("Word'ün özel kodlu madde işaretleri ve Symbol harfleri tanınır", () => {
  const read = (name: string, code: number) =>
    identifier({ name, composite: true, widths: new Map() })(1, String.fromCodePoint(0xf000 + code))?.sym;
  expect(read('ABCDEF+SymbolMT', 0xb7)).toBe('•');
  expect(['a', 'j', 'f', 'W'].map((c) => read('Symbol', c.charCodeAt(0)))).toEqual(['α', 'φ', 'ϕ', 'Ω']);
  expect([0xa3, 0xb3, 0xce, 0xd6, 0xe5, 0xf2].map((c) => read('Symbol', c))).toEqual(['≤', '≥', '∈', '√', '∑', '∫']);
  expect([0xa7, 0xd8, 0xfc].map((c) => read('ABCDEF+Wingdings-Regular', c))).toEqual(['▪', '‣', '✓']);
  expect(read('Wingdings3', 0xa7)).toBeUndefined();
});

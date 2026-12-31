import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readGlyphs } from '../src/pdf/glyphs';
import { openPdf } from '../src/pdf/open';

async function firstPage(name: string) {
  const data = new Uint8Array(readFileSync(`tests/fixtures/${name}`));
  const doc = await openPdf(data, 'node_modules/pdfjs-dist/');
  return readGlyphs(await doc.getPage(1));
}

// math-nouni.pdf aynı sayfadır, ama eski PDF'ler gibi Unicode bilgisi taşımaz.
test.each(['math-cm.pdf', 'math-nouni.pdf'])('%s: hiçbir karakter kaybolmaz, hepsinin fontu bilinir', async (name) => {
  const glyphs = await firstPage(name);
  expect(glyphs).toHaveLength(371);
  expect(glyphs.filter((g) => g.font === '')).toEqual([]);
});

test('integral, Unicode bilgisi yanlış olsa da font ve kodla ayırt edilir', async () => {
  const integrals = (await firstPage('math-cm.pdf')).filter((g) => g.font === 'CMEX10' && g.code === 90);
  // Sayfada dört integral var: (1), (3) ve (4)'teki çift integral.
  expect(integrals).toHaveLength(4);
  expect(integrals[0]?.unicode).toBe('Z');
});

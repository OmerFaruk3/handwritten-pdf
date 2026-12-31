import { expect, test } from 'vitest';
import type { Scene } from '../src/scene/merge.ts';
import { height, width } from '../src/scene/geometry.ts';
import { isInternal, NOT } from '../src/symbols/pieces.ts';
import { scenes } from './helpers.ts';

const page = async (name: string) => (await scenes(`tests/fixtures/${name}.pdf`))[0]!;
const all = (scene: Scene, sym: string) => scene.glyphs.filter((g) => g.sym === sym);

// math-nouni.pdf aynı sayfadır, ama eski PDF'ler gibi Unicode bilgisi taşımaz.
test.each(['math-cm', 'math-nouni', 'math-otf'])('%s: hiçbir karakter kaybolmaz, hepsi tanınır', async (name) => {
  const { raw, scene } = await page(name);
  const kept = new Set(scene.glyphs.flatMap((g) => g.raw));
  expect(kept.size + scene.blank).toBe(raw.total);
  expect(scene.glyphs.filter((g) => g.sym === null)).toEqual([]);
  expect(scene.glyphs.filter((g) => isInternal(g.sym!) || g.sym === NOT)).toEqual([]);
});

test('Unicode bilgisi olmayan PDF aynı sonucu verir', async () => {
  const [a, b] = await Promise.all([page('math-cm'), page('math-nouni')]);
  expect(b.scene.glyphs.map((g) => g.sym)).toEqual(a.scene.glyphs.map((g) => g.sym));
});

// Örnek sitede bozulan yerler (docs/karsilastirma.png)
test.each(['math-cm', 'math-otf'])('%s: uzun ayraçlar tek parça', async (name) => {
  const { scene } = await page(name);
  const tall = (sym: string) => all(scene, sym).filter((g) => height(g.box) > 25).length;
  // Denklem (2) ve matris ile denklem (3)'teki parantezler
  expect([tall('('), tall(')')]).toEqual([3, 3]);
  expect([tall('['), tall(']')]).toEqual([1, 1]);
  expect(tall('{')).toBe(1);
});

test('kök işareti üst çizgisine bağlanır', async () => {
  const { scene } = await page('math-cm');
  const roots = all(scene, '√');
  expect(roots).toHaveLength(4);
  for (const root of roots) {
    expect(root.barFrom).toBeGreaterThan(root.box.x0);
    expect(root.box.x1).toBeGreaterThan(root.barFrom!);
  }
});

test('matrisin alt simgeleri küçük ve aşağıda kalır', async () => {
  const { scene } = await page('math-cm');
  const a = all(scene, 'a').filter((g) => g.math && g.size > 10);
  const ones = all(scene, '1').filter((g) => g.size < 9);
  const first = a.find((g) => ones.some((o) => o.box.x0 >= g.box.x1 && o.box.x0 - g.box.x1 < 2 && o.box.y1 > g.box.y1))!;
  expect(first).toBeDefined();
  const next = ones.find((o) => o.box.x0 >= first.box.x1 && o.box.x0 - first.box.x1 < 2)!;
  expect(next.box.y0).toBeGreaterThan(first.box.y0);
  expect(width(next.box)).toBeLessThan(width(first.box));
});

test('benzer semboller ayrı kalır', async () => {
  const { scene } = await page('math-cm');
  for (const sym of ['ℝ', 'ϵ', 'ε', 'ϕ', 'φ', 'θ', 'ϑ', '𝒜', '𝔄']) expect(all(scene, sym).length, sym).toBeGreaterThan(0);
});

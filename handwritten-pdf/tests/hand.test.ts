import { expect, test } from 'vitest';
import { KNOWN, reader, roots } from '../src/hand/alphabet.ts';
import { drawingBox, inkPath, mapDrawing, type Drawing } from '../src/hand/ink.ts';
import { DEFAULT_STYLE, fromFile, toFile } from '../src/hand/store.ts';
import { NEAT } from '../src/hand/sway.ts';
import { createHand, writeScene, type Placed, type Style } from '../src/hand/write.ts';
import { centerX, centerY, transformBox } from '../src/scene/geometry.ts';
import { groupOf, inventory } from '../src/scene/inventory.ts';
import { BASIC, coverage, neededFor, nextLetter } from '../src/ui/letters.ts';
import { scenes } from './helpers.ts';

const style: Style = { ...DEFAULT_STYLE, ...NEAT, flow: false };
const line = (...points: number[]): Drawing => [points];
const [{ scene }] = (await scenes('tests/fixtures/math-cm.pdf')) as [Awaited<ReturnType<typeof scenes>>[0]];

test('kullanıcının çizimi hazır yazıdan önce gelir', () => {
  const mine = line(0, 0, 0.5, 0.2, -0.4, 0.5);
  expect(reader({})('a')?.own).toBe(false);
  expect(reader({ a: [mine] })('a')).toEqual({ samples: [mine], own: true });
});

test('çizilen harften türeyen semboller de kullanıcının elinden çıkar', () => {
  const resolve = reader({
    '<': [line(0.5, -0.5, 0.5, 0, -0.25, 0.5, 0.5, 0, 0.5)],
    g: [line(0, 0, 0.5, 0.3, 0.2, 0.5)],
    '(': [line(0.2, -0.7, 0.5, 0, -0.3, 0.5, 0.2, 0.1, 0.5)],
    i: [[[0, -0.4, 0.5, 0, 0, 0.5], [0, -0.6, 0.5]]],
    R: [line(0, 0, 0.5, 0.4, -0.7, 0.5)],
  });
  for (const sym of ['≤', '>', '≪', 'ğ', ')', 'ı', 'ℝ', 'í']) expect(resolve(sym)?.own, sym).toBe(true);
  for (const sym of ['x', '+', 'ş', ']']) expect(resolve(sym)?.own, sym).toBe(false);
  expect(resolve('ı')!.samples[0]).toHaveLength(1);
  // `)`, `(` işaretinin yarım tur dönmüş hâlidir: karnı sağda.
  const [stroke] = resolve(')')!.samples[0]!;
  const box = drawingBox([stroke!]);
  expect(stroke![3]).toBeCloseTo(box.x1);
});

test('yana yatık yazanın türetilen işaretleri de aynı yöne yatar', () => {
  const ready = reader({});
  /** Üst yarının orta noktası alt yarınınkinden ne kadar sağda. */
  const lean = (d: Drawing) => {
    const box = drawingBox(d);
    const middle = (upper: boolean) => {
      const xs = d.flatMap((stroke) => stroke.flatMap((x, i) => (i % 3 === 0 && stroke[i + 1]! < centerY(box) === upper ? [x] : [])));
      return (Math.min(...xs) + Math.max(...xs)) / 2;
    };
    return middle(true) - middle(false);
  };
  for (const [from, to] of ['()', '[]', '{}', 'E∃', '⊏⊐'].map((pair) => [...pair] as [string, string])) {
    const slanted = mapDrawing(ready(from)!.samples[0]!, (x, y) => [x - 0.3 * y, y]);
    const letters = reader({ [from]: [slanted] });
    expect(lean(letters(from)!.samples[0]!), from).toBeGreaterThan(0.05);
    expect(lean(letters(to)!.samples[0]!), to).toBeGreaterThan(0.03);
  }
});

test('yana yatık yazanın parantezi dar kutuda da uzun kutuda da kıvrımını korur', () => {
  const slanted = mapDrawing(reader({})('(')!.samples[0]!, (x, y) => [x - 0.35 * y, y]);
  const hand = createHand({ '(': [slanted] }, { ...style, mess: 0 });
  const glyph = scene.glyphs.find((g) => g.sym === '(')!;
  for (const sym of ['(', ')']) {
    for (const [wide, tall] of [[0.27, 1], [0.5, 2.4], [0.67, 4]] as const) {
      const { box } = hand.shelf({ ...glyph, sym }, { x0: 0, y0: -tall, x1: wide, y1: 0 }, 0)!.make(0);
      expect(box.x1 - box.x0, `${sym} ${tall}`).toBeGreaterThan(0.7 * wide);
      expect(box.x1 - box.x0, `${sym} ${tall}`).toBeLessThan(wide + 0.15);
    }
  }
});

test('kullanıcıya yalnızca çizmesi yeten parçalar sorulur', () => {
  expect(roots('≤')).toEqual(['<', '−']);
  expect(roots('ğ')).toEqual(['g', '˘']);
  expect(roots(')')).toEqual(['(']);
  expect(roots('∉')).toEqual(['∈']);
  expect(roots('∑')).toEqual(['∑']);
});

test('bilinen her sembolün hazır bir çizimi var', () => {
  const resolve = reader({});
  const missing = [...KNOWN, ...BASIC].filter((sym) => !resolve(sym)?.samples[0]?.length);
  expect(missing).toEqual([]);
});

test('sayfadaki her sembol ve çizgi bir kez yazılır', () => {
  const placed = writeScene(scene, createHand({}, style), 1);
  expect(placed).toHaveLength(scene.glyphs.length + scene.rules.length);
  const syms = (list: (string | null)[]) => list.sort().join(' ');
  expect(syms(placed.flatMap((p) => (p.stamp ? [p.stamp.sym] : [])))).toBe(syms(scene.glyphs.map((g) => g.sym)));
});

test('el yazısı basılı sembolün yerinden uzaklaşmaz', () => {
  const placed = writeScene(scene, createHand({}, { ...style, mess: 1 }), 1);
  const far = scene.glyphs.flatMap((g) => {
    const own = placed.filter((p): p is Placed & { stamp: object } => p.stamp?.sym === g.sym);
    const away = own.map((p) => {
      const box = transformBox(p.matrix, p.stamp.box);
      return Math.hypot(centerX(box) - centerX(g.box), centerY(box) - centerY(g.box)) / g.size;
    });
    return Math.min(...away) > 0.6 ? [`${g.sym} ${Math.min(...away).toFixed(2)}`] : [];
  });
  expect(far).toEqual([]);
});

test('aynı ayar aynı sayfayı, "yeniden yaz" farklı sayfayı verir', () => {
  const write = (seed: number) => JSON.stringify(writeScene(scene, createHand({}, { ...style, seed }), 1));
  expect(write(1)).toBe(write(1));
  expect(write(1)).not.toBe(write(2));
});

test('aynı harf art arda aynı biçimde yazılmaz', () => {
  const placed = writeScene(scene, createHand({}, style), 1);
  const e = placed.filter((p) => p.stamp?.sym === 'e').map((p) => p.stamp);
  expect(e.length).toBeGreaterThan(5);
  expect(new Set(e).size).toBeGreaterThan(3);
});

test('tanınmayan sembol basılı hâliyle kalır', () => {
  const [first, ...rest] = scene.glyphs;
  const placed = writeScene({ ...scene, glyphs: [{ ...first!, sym: null }, ...rest], rules: [] }, createHand({}, style), 1);
  expect(placed).toHaveLength(scene.glyphs.length);
  expect(placed.filter((p) => !p.stamp)).toHaveLength(1);
});

test('alfabe dosyaya yazılıp geri okunur, yabancı dosya reddedilir', () => {
  const alphabet = { a: [line(0.012, -0.4, 0.5, 0.2, 0, 0.7)], '≤': [line(0, 0, 0.5)] };
  expect(fromFile(toFile(alphabet))).toEqual(alphabet);
  expect(() => fromFile('{"a": 1}')).toThrow();
  expect(() => fromFile('merhaba')).toThrow();
  expect(fromFile('{"format":"el-yazisi-alfabe","letters":{"a":[[[1,2]]],"b":"x","c":[]}}')).toEqual({});
});

test('çizim sırası: önce hepsinden birer tane, sonra harflerin fazladan örnekleri', () => {
  const entries = [...inventory([scene]).values()].flat();
  const list = neededFor(entries);
  expect(new Set(list).size).toBe(list.length);
  expect(list).not.toContain(')');

  const small = ['a', '+', 'b'];
  const d = line(0, 0, 0.5);
  expect(nextLetter(small, {}, new Set())).toBe('a');
  expect(nextLetter(small, { a: [d] }, new Set(['+']))).toBe('b');
  expect(nextLetter(small, { a: [d], '+': [d], b: [d] }, new Set())).toBe('a');
  expect(nextLetter(small, { a: [d, d, d], '+': [d], b: [d, d, d] }, new Set())).toBeNull();

  const all = Object.fromEntries(list.map((sym) => [sym, [d]]));
  expect(coverage(entries, reader({}))).toBe(0);
  expect(coverage(entries, reader(all))).toBe(1);
});

test('az noktalı hızlı çizgi de tam kalınlıkta çıkar', () => {
  const path = inkPath(line(0, 0, 0.5, 0.6, 0, 0.5), 0.06);
  // Şeklin alanı: eğrilerin uç noktalarından geçen çokgen.
  const points: [number, number][] = [];
  for (let i = 3; i < path.length - 1; i += 5) points.push([path[i + 3]!, path[i + 4]!]);
  const area = Math.abs(points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % points.length]![1] - points[(i + 1) % points.length]![0] * y, 0) / 2);
  expect(area).toBeGreaterThan(0.6 * 0.045);
});

test('çizim listesinde harfler, rakamlar ve Yunan harfleri ayrı başlıktadır', () => {
  expect([...'eğIA'].map(groupOf)).toEqual(['letters', 'letters', 'letters', 'letters']);
  expect([...'0179'].map(groupOf)).toEqual(['digits', 'digits', 'digits', 'digits']);
  expect([groupOf('π'), groupOf('∑'), groupOf('!'), groupOf(null)]).toEqual(['greek', 'math', 'marks', 'unknown']);
});

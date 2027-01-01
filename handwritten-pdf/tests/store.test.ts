import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { addWriting, loadAlphabet, loadLayout, loadStyle, loadWritings, removeWriting, saveLayout, saveLetter, saveStyle, saveWritings, DEFAULT_STYLE } from '../src/hand/store.ts';
import { writeImages } from '../src/pdf/export.ts';
import { zip } from '../src/ui/zip.ts';

const letter = [[[0, 0, 0.5, 0.3, -0.4, 0.5, 0.5, 0, 0.5]]];
let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', {
    get length() {
      return kept.size;
    },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

test('tek yazısı olanın harfleri eski yerinde durur', () => {
  const { list, current } = loadWritings();
  expect(list).toEqual([{ id: 'ilk', name: '' }]);
  saveLetter(current, 'a', letter);
  saveStyle(current, { ...DEFAULT_STYLE, pen: 1 });
  expect([...kept.keys()]).toEqual(['el-yazisi/harf/a', 'el-yazisi/ayar']);
  expect(Object.keys(loadAlphabet())).toEqual(['a']);
});

test('yazılar birbirine karışmaz, silinen yalnızca kendini götürür', () => {
  saveLetter('ilk', 'a', letter);
  const two = addWriting(loadWritings(), 'Hızlı');
  saveWritings(two);
  expect(loadWritings()).toEqual(two);
  expect(Object.keys(loadAlphabet(two.current))).toEqual([]);
  saveLetter(two.current, 'b', letter);
  saveStyle(two.current, { ...DEFAULT_STYLE, mess: 0.9 });
  expect(Object.keys(loadAlphabet('ilk'))).toEqual(['a']);
  expect([loadStyle('ilk').mess, loadStyle(two.current).mess]).toEqual([0.5, 0.9]);
  const three = addWriting(two, 'Özenli');
  expect(new Set(three.list.map((w) => w.id)).size).toBe(3);

  expect(removeWriting(two, two.current)).toEqual({ list: [{ id: 'ilk', name: '' }], current: 'ilk' });
  expect(Object.keys(loadAlphabet('ilk'))).toEqual(['a']);
  expect([...kept.keys()].filter((k) => k.includes('/y2/'))).toEqual([]);
  // İlk yazı silinince öbürü kalır.
  saveLetter('y2', 'b', letter);
  expect(removeWriting(two, 'ilk').current).toBe('y2');
  expect([Object.keys(loadAlphabet('ilk')), Object.keys(loadAlphabet('y2'))]).toEqual([[], ['b']]);
});

test('bozuk kayıt siteyi durdurmaz', () => {
  for (const bad of ['{', 'null', '[]', '{"list":[null,{"id":"../x"}],"current":5}']) {
    kept.set('el-yazisi/yazilar', bad);
    expect(loadWritings(), bad).toEqual({ list: [{ id: 'ilk', name: '' }], current: 'ilk' });
  }
});

test('kâğıt görünümü hatırlanır, eski kayıtta kapalıdır', () => {
  kept.set('el-yazisi/defter', '{"notebook":true,"paper":{"kind":"lined","pitch":8}}');
  const layout = loadLayout();
  expect([layout.notebook, layout.aged]).toEqual([true, false]);
  saveLayout({ ...layout, aged: true });
  expect(loadLayout().aged).toBe(true);
});

test('zip: adlar, boylar ve sağlama toplamı', async () => {
  const files = [
    { name: 'ödev-1.jpg', data: new TextEncoder().encode('123456789') },
    { name: 'ödev-2.jpg', data: new Uint8Array(1000) },
  ];
  const view = new DataView(await zip(files).arrayBuffer());
  const end = view.byteLength - 22;
  expect([view.getUint32(0, true), view.getUint32(end, true), view.getUint16(end + 10, true)]).toEqual([0x04034b50, 0x06054b50, 2]);
  // "123456789" için bilinen CRC-32.
  expect(view.getUint32(14, true)).toBe(0xcbf43926);
  const index = view.getUint32(end + 16, true);
  expect(view.getUint32(index, true)).toBe(0x02014b50);
  const second = index + 46 + view.getUint16(index + 28, true);
  const at = view.getUint32(second + 42, true);
  expect(new TextDecoder().decode(new Uint8Array(view.buffer, at + 30, view.getUint16(at + 26, true)))).toBe('ödev-2.jpg');
});

test('resimlerden PDF: her resim bir sayfa', async () => {
  const jpeg = new Uint8Array(createCanvas(20, 30).toBuffer('image/jpeg'));
  const pdf = await PDFDocument.load(await writeImages([{ jpeg, width: 200, height: 300 }, { jpeg, width: 400, height: 300 }]));
  expect(pdf.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([[200, 300], [400, 300]]);
});

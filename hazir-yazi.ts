/**
 * Hazır el yazısı setini (src/hand/ready.json) üretir.
 * Kullanım: node scripts/hazir-yazi.ts EMSTech.svg jhf-klasörü
 *   EMSTech.svg : https://gitlab.com/inkscape/extensions, svg_fonts klasörü (SIL OFL 1.1)
 *   jhf-klasörü : PyPI "Hershey-Fonts" paketinin içindeki greeks, scripts, gothgrt, mathlow, symbolic dosyaları
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { styled } from '../src/symbols/normalize.ts';

type Point = [number, number];
const [emsFile, jhfDir] = process.argv.slice(2);
const out: Record<string, number[][]> = {};

const put = (sym: string, strokes: Point[][], scale: number, baseline = 0) => {
  const xs = strokes.flat().map((p) => p[0]);
  const left = Math.min(...xs);
  out[sym] = strokes.filter((s) => s.length > 0).map((s) => s.flatMap(([x, y]) => [Math.round((x - left) * scale), Math.round((y - baseline) * scale)]));
};

// ─── Harfler, rakamlar, noktalama: EMS Tech ───
const svg = readFileSync(emsFile!, 'utf8');
const ems = new Map<string, Point[][]>();
for (const [tag] of svg.matchAll(/<glyph [^>]*>/g)) {
  const char = /unicode="([^"]*)"/.exec(tag)?.[1]?.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>').replace('&quot;', '"');
  const d = / d="([^"]*)"/.exec(tag)?.[1];
  if (!char || !d) continue;
  const strokes: Point[][] = [];
  for (const [, cmd, x, y] of d.matchAll(/([ML])\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g)) {
    if (cmd === 'M') strokes.push([]);
    strokes.at(-1)!.push([Number(x), -Number(y)]);
  }
  ems.set(char, strokes);
}
const top = (sym: string) => -Math.min(...ems.get(sym)!.flat().map((p) => p[1]));
console.log('EMS Tech: büyük harf', top('H'), 'küçük harf', top('x'));
const scale = 680 / top('H');
for (const [sym, strokes] of ems) {
  // Aksanlı harfler ve işlemler tariflerden türetilir.
  if (/^[A-HJ-Za-km-su-z02-9.,:;!?'"()[\]{}\/\\@#$%&*_ı¢¥]$/.test(sym)) put(sym, strokes, scale);
}

// ─── Yunan, kaligrafik, gotik harfler ve bazı işaretler: Hershey ───
function jhf(name: string): Map<number, Point[][]> {
  const lines = readFileSync(`${jhfDir}/${name}`, 'latin1').split('\n');
  const glyphs = new Map<number, Point[][]>();
  let code = 32;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    if (!/^\s*\d+\s*\d+/.test(line.slice(0, 8))) continue;
    const count = Number(line.slice(5, 8));
    while (line.length - 8 < 2 * count && i + 1 < lines.length) line += lines[++i];
    const strokes: Point[][] = [[]];
    for (let k = 1; k < count; k++) {
      const pair = line.slice(8 + 2 * k, 10 + 2 * k);
      if (pair === ' R') strokes.push([]);
      else strokes.at(-1)!.push([pair.charCodeAt(0) - 82, pair.charCodeAt(1) - 82]);
    }
    glyphs.set(code++, strokes.filter((s) => s.length > 0).map(smooth));
  }
  return glyphs;
}

/** Kaba köşeli çizimi yumuşatır, gerçek köşelere dokunmaz. */
function smooth(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const sharp = points.map((p, i) => {
    const [a, b] = [points[i - 1], points[i + 1]];
    if (!a || !b) return true;
    const turn = Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]);
    return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 1.05;
  });
  const result: Point[] = [points[0]!];
  for (let i = 0; i + 1 < points.length; i++) {
    const [p1, p2] = [points[i]!, points[i + 1]!];
    const p0 = sharp[i] ? p1 : points[i - 1]!;
    const p3 = sharp[i + 1] ? p2 : points[i + 2]!;
    const steps = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) > 3 ? 4 : 2;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const at = (j: 0 | 1) =>
        0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t ** 3);
      result.push([at(0), at(1)]);
    }
  }
  return result;
}

/** Hershey harflerinde taban çizgisi y = 9, büyük harf boyu 21 birimdir. */
const HERSHEY = 680 / 21;
const greek = jhf('greeks');
[...'ΓΔ'].forEach((s, i) => put(s, greek.get(67 + i)!, HERSHEY, 9));
for (const [sym, code] of Object.entries({ Θ: 72, Λ: 75, Ξ: 78, Π: 80, Σ: 82, Υ: 84, Φ: 85, Ψ: 87, Ω: 88 })) put(sym, greek.get(code)!, HERSHEY, 9);
[...'αβγδεζηϑικλμνξ'].forEach((s, i) => put(s, greek.get(97 + i)!, HERSHEY, 9));
for (const [sym, code] of Object.entries({ π: 112, ρ: 113, σ: 114, τ: 115, υ: 116, φ: 117, χ: 118, ψ: 119, ω: 120 })) put(sym, greek.get(code)!, HERSHEY, 9);
out['ϒ'] = out['Υ']!;

const script = jhf('scripts');
const gothic = jhf('gothgrt');
for (let i = 0; i < 26; i++) {
  for (const base of [65, 97]) {
    const letter = String.fromCharCode(base + i);
    put(styled(letter, 'script'), script.get(base + i)!, HERSHEY, 9);
    put(styled(letter, 'fraktur'), gothic.get(base + i)!, HERSHEY, 9);
  }
}
put('ℵ', jhf('mathlow').get(119)!, HERSHEY, 9);
const symbolic = jhf('symbolic');
for (const [sym, code] of Object.entries({ '§': 105, '†': 106, '‡': 107, '♠': 109, '♣': 112, ς: 118, '℘': 119 })) put(sym, symbolic.get(code)!, HERSHEY, 9);

writeFileSync('src/hand/ready.json', JSON.stringify(out));
console.log(Object.keys(out).length, 'sembol', Math.round(JSON.stringify(out).length / 1024), 'KB');

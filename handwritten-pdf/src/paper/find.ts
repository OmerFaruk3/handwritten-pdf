import { decodeQR } from 'qr/decode.js';
import { blobs, darkSpots, homography, project, shrink, unwarp, type Gray, type Homography } from './image.ts';
import { CODE, CORNERS, decodeSheet, type Sheet } from './layout.ts';

export type Found =
  | { sheet: Sheet; toImage: Homography }
  /** `corners`: dört köşe işareti görünmüyor. `code`: işaretler var ama sayfa kodu okunmuyor. */
  | { sheet: null; problem: 'corners' | 'code' };

interface Marker {
  x: number;
  y: number;
  size: number;
}

/** Fotoğrafta şablonu bulur: köşe işaretleri sayfanın duruşunu, QR kodu hangi sayfa olduğunu ve yönünü verir. */
export function findSheet(image: Gray): Found {
  const quads = quadsOf(findMarkers(image));
  for (const quad of quads) {
    // Fotoğraf yan veya ters çekilmiş olabilir: kod yalnızca doğru yönde yerinde çıkar.
    for (let turn = 0; turn < 4; turn++) {
      const toImage = homography(CORNERS, [0, 1, 2, 3].map((i) => quad[(i + turn) % 4]!));
      const sheet = toImage && readCode(image, toImage);
      if (sheet) return { sheet, toImage };
    }
  }
  return { sheet: null, problem: quads.length > 0 ? 'code' : 'corners' };
}

function readCode(image: Gray, toImage: Homography): Sheet | null {
  const margin = 2.5;
  const size = CODE.size + 2 * margin;
  // Kütüphane kendi eşiğini kendi seçer; birkaç çözünürlük denemek bulanık kodda şansı artırır.
  for (const scale of [10, 7, 14]) {
    const side = Math.round(size * scale);
    const patch = unwarp(image, toImage, [1 / scale, 0, 0, 1 / scale, CODE.x - margin, CODE.y - margin], side, side);
    const rgba = new Uint8ClampedArray(side * side * 4);
    patch.data.forEach((v, i) => rgba.fill(v, i * 4, i * 4 + 3));
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
    try {
      const sheet = decodeSheet(decodeQR({ width: side, height: side, data: rgba }, { effort: 3, timeLimit: 150 }));
      if (sheet) return sheet;
    } catch {
      // Kod bu yönde veya bu ölçekte okunamadı.
    }
  }
  return null;
}

/** Köşe işareti, ortasında küçük bir kare duran siyah çerçevedir. QR kodunun köşelerinde orta kare daha büyüktür. */
function findMarkers(full: Gray): Marker[] {
  const factor = Math.max(1, Math.round(Math.max(full.width, full.height) / 1700));
  const image = shrink(full, factor);
  const { width, height } = image;
  const long = Math.max(width, height);
  const found = blobs(darkSpots(image, long / 12, 0.72), width, height);
  const limit = long / 6;
  const small = found.filter((b) => b.x1 - b.x0 < limit && b.y1 - b.y0 < limit && b.pixels.length >= 6);
  const markers: Marker[] = [];
  for (const ring of small) {
    const [w, h] = [ring.x1 - ring.x0, ring.y1 - ring.y0];
    const size = Math.hypot(w, h);
    if (Math.min(w, h) < 14 || Math.max(w, h) > 2.6 * Math.min(w, h)) continue;
    const fill = ring.pixels.length / (w * h);
    if (fill < 0.2 || fill > 0.8) continue;
    const core = small.find((c) => {
      if (c === ring || Math.hypot(c.cx - ring.cx, c.cy - ring.cy) > 0.08 * size) return false;
      const ratio = Math.sqrt(c.pixels.length / ring.pixels.length);
      return ratio > 0.24 && ratio < 0.56 && c.pixels.length > 0.45 * (c.x1 - c.x0) * (c.y1 - c.y0);
    });
    if (core) markers.push({ x: core.cx * factor, y: core.cy * factor, size: Math.sqrt(ring.pixels.length) * factor });
  }
  return markers.sort((a, b) => b.size - a.size).slice(0, 12);
}

/** İşaretlerden kurulabilen dörtgenler, en büyüğü önce. Köşeler saat yönünde sıralıdır. */
function quadsOf(markers: Marker[]): [number, number][][] {
  const quads: { points: [number, number][]; area: number }[] = [];
  const n = markers.length;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      for (let c = b + 1; c < n; c++) {
        for (let d = c + 1; d < n; d++) {
          const four = [markers[a]!, markers[b]!, markers[c]!, markers[d]!];
          // Eğik çekimde uzaktaki işaret küçülür, ama bu kadar değil.
          if (four[0]!.size > 2.5 * four[3]!.size) continue;
          const [cx, cy] = [four.reduce((s, m) => s + m.x, 0) / 4, four.reduce((s, m) => s + m.y, 0) / 4];
          four.sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));
          const turns = four.map((p, i) => {
            const [q, r] = [four[(i + 1) % 4]!, four[(i + 2) % 4]!];
            return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
          });
          if (turns.some((t) => t <= 0)) continue;
          const area = turns.reduce((s, t) => s + t, 0);
          const side = four.map((p, i) => Math.hypot(p.x - four[(i + 1) % 4]!.x, p.y - four[(i + 1) % 4]!.y));
          if (Math.min(...side) < 6 * four[3]!.size) continue;
          quads.push({ points: four.map((m) => [m.x, m.y]), area });
        }
      }
    }
  }
  return quads.sort((p, q) => q.area - p.area).slice(0, 6).map((q) => q.points);
}

/** Kâğıttaki noktanın fotoğraftaki yeri. */
export const toPhoto = (found: { toImage: Homography }, x: number, y: number) => project(found.toImage, x, y);

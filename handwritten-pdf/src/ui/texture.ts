import { useEffect, useState } from 'react';
import { hash, random, spread } from '../hand/random';

/** Taranmış sayfanın sayfadan sayfaya değişen yanı: kâğıt makineye tam düz konmaz, gölge bir o yana bir bu yana düşer. */
export const poseOf = (page: number) => ({ tilt: spread(random(hash('eğiklik', page))) * 0.006, mirrored: page % 2 === 0 });
/** Eğilen sayfanın köşeleri açılmasın diye bu kadar büyütülür. */
export const GROW = 1.014;

const [W, H] = [1000, 1414];
let made: HTMLCanvasElement | null = null;

/**
 * Kâğıdın dokusu ve üstündeki hafif gölge: sayfanın üstüne konan, neredeyse saydam bir katman.
 * Beyaz yer kâğıt rengini alır, mürekkep koyu kalır. Karıştırma kipi kullanılmaz: Safari'de yazıyı kapatıyor.
 */
export function paperTexture(): HTMLCanvasElement {
  if (made) return made;
  const r = random(hash('kâğıt'));
  /** Yumuşak lekeler: seyrek rastgele noktaların arası yumuşatılır. */
  const cloud = (cell: number) => {
    const columns = Math.ceil(W / cell) + 2;
    const points = Float32Array.from({ length: columns * (Math.ceil(H / cell) + 2) }, () => spread(r));
    const ease = (t: number) => t * t * (3 - 2 * t);
    return (x: number, y: number) => {
      const [i, j] = [Math.floor(x / cell), Math.floor(y / cell)];
      const [u, v] = [ease(x / cell - i), ease(y / cell - j)];
      const k = j * columns + i;
      return (points[k]! * (1 - u) + points[k + 1]! * u) * (1 - v) + (points[k + columns]! * (1 - u) + points[k + columns + 1]! * u) * v;
    };
  };
  const [large, middle, small] = [cloud(260), cloud(45), cloud(5)];
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(W, H);
  const { data } = image;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Sayfanın cilt tarafında koyulaşan gölge, öbür köşede hafif ışık kaybı.
      const shade = 1 - 0.17 * Math.exp(-x / 34) - 0.035 * Math.exp(-x / 190) - 0.05 * ((x / W) * (y / H)) ** 3;
      const grain = 2.6 * large(x, y) + 1.7 * middle(x, y) + 2.2 * small(x, y) + 1.5 * spread(r);
      const at = (y * W + x) * 4;
      data[at] = 251 * shade + grain;
      data[at + 1] = 249 * shade + grain;
      data[at + 2] = 242 * shade + grain;
      data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  // Kâğıdın lifleri.
  context.lineWidth = 0.8;
  for (let i = 0; i < 1500; i++) {
    const [x, y, angle, length] = [r() * W, r() * H, r() * 6.283, 5 + r() * 16];
    context.strokeStyle = r() < 0.6 ? 'rgb(120 105 80 / 5%)' : 'rgb(255 255 255 / 16%)';
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo(x + Math.cos(angle) * length * 0.5 + spread(r) * 4, y + Math.sin(angle) * length * 0.5 + spread(r) * 4, x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    context.stroke();
  }
  // Beyazın üstünde tam bu rengi verecek en saydam boya: en koyu kanalı kalmayan renk.
  const opaque = context.getImageData(0, 0, W, H);
  const d = opaque.data;
  for (let i = 0; i < d.length; i += 4) {
    const cover = 255 - Math.min(d[i]!, d[i + 1]!, d[i + 2]!);
    for (let k = i; k < i + 3; k++) d[k] = cover === 0 ? 0 : 255 - ((255 - d[k]!) * 255) / cover;
    d[i + 3] = cover;
  }
  context.putImageData(opaque, 0, 0);
  return (made = canvas);
}

let address: Promise<string> | null = null;

/** Önizlemede sayfaların üstüne gelen doku resminin adresi; kapalıyken veya hazır değilken null. */
export function useTexture(on: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    address ??= new Promise((resolve, reject) => paperTexture().toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error('Doku üretilemedi')))));
    address.then((made) => live && setUrl(made), console.error);
    return () => {
      live = false;
    };
  }, [on]);
  return on ? url : null;
}

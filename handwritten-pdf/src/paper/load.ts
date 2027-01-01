import { openPdf } from '../pdf/open.ts';
import { toGray, type Gray } from './image.ts';

/** Uzun kenar için yeterli çözünürlük; daha büyüğü telefonu yavaşlatır, sonucu iyileştirmez. */
const LONG_SIDE = 3200;

/** Fotoğrafı veya taranmış PDF'in sayfalarını sırayla gri görüntüye çevirir. */
export async function* loadPhotos(file: File, assets: string): AsyncGenerator<Gray> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const doc = await openPdf(new Uint8Array(await file.arrayBuffer()), assets);
    try {
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(size.width, size.height) });
        const [canvas] = makeCanvas(viewport.width, viewport.height);
        await page.render({ canvas, viewport }).promise;
        yield read(canvas);
      }
    } finally {
      void doc.loadingTask.destroy();
    }
    return;
  }
  // Tarayıcı, fotoğrafın içinde yazan dönüklüğü kendisi düzeltir.
  const image = await createImageBitmap(file);
  const scale = Math.min(1, LONG_SIDE / Math.max(image.width, image.height));
  const [canvas, context] = makeCanvas(image.width * scale, image.height * scale);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  yield read(canvas);
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width), height: Math.round(height) });
  return [canvas, canvas.getContext('2d', { willReadFrequently: true })!];
}

function read(canvas: HTMLCanvasElement): Gray {
  const { width, height } = canvas;
  const gray = toGray(canvas.getContext('2d')!.getImageData(0, 0, width, height).data, width, height);
  // Safari tuval belleğini ancak boyut sıfırlanınca bırakır.
  canvas.width = canvas.height = 0;
  return gray;
}

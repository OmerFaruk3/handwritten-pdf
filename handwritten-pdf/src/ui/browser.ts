import { useSyncExternalStore } from 'react';

/** pdf.js'in yan dosyaları. */
export const ASSETS = new URL('pdfjs/', document.baseURI).href;

export function download(data: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Safari (ve iPhone, iPad'deki bütün tarayıcılar) bir hafta uğranmayan sitenin kayıtlarını silebilir. */
export function mayForget(): boolean {
  const { userAgent, maxTouchPoints } = navigator;
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  // iPad kendini Mac olarak tanıtır; dokunmatik olmasından anlaşılır.
  return /Macintosh/.test(userAgent) && (maxTouchPoints > 1 || (/Version\/.*Safari/.test(userAgent) && !/Chrom/.test(userAgent)));
}

/** Ekran bu koşula uyuyor mu? Pencere değişince yeniden sorulur. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    () => matchMedia(query).matches,
  );
}

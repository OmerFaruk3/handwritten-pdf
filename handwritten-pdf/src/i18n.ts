import type { Group } from './scene/inventory.ts';

const tr = {
  title: "PDF'i kendi el yazına çevir",
  intro: 'Dosyan bu cihazdan çıkmaz, her şey tarayıcında çalışır.',
  choose: 'PDF seç',
  drop: 'veya dosyayı buraya bırak',
  loading: 'Sayfalar okunuyor…',
  progress: (done: number, total: number) => `Sayfalar okunuyor: ${done} / ${total}`,
  failed: 'Bu PDF açılamadı. Dosya bozuk veya parolalı olabilir.',
  change: 'Başka PDF seç',
  summary: (pages: number, symbols: number) =>
    `${pages} sayfa · ${symbols.toLocaleString('tr')} farklı sembol`,
  allKnown: 'Bütün semboller tanındı.',
  someUnknown: (n: number) => `${n} sembol tanınamadı. Bunlar PDF'teki şekliyle çizilecek.`,
  scanned: 'Bu PDF taranmış görünüyor: içinde seçilebilir yazı yok. Taranmış PDF desteği henüz hazır değil.',
  symbols: "Bu PDF'teki semboller",
  groups: {
    unknown: 'Tanınmayanlar',
    math: 'Matematik sembolleri',
    greek: 'Yunan harfleri',
    letters: 'Harfler ve rakamlar',
    marks: 'Noktalama ve işaretler',
  } satisfies Record<Group, string>,
  times: (n: number) => `${n.toLocaleString('tr')} kez`,
  overlay: 'Sembolleri sayfada işaretle',
  legend: 'Mavi: parçalardan birleştirilen sembol. Kırmızı: tanınmayan sembol.',
  page: (n: number) => `Sayfa ${n}`,
  other: 'English',
};

const en: typeof tr = {
  title: 'Turn a PDF into your own handwriting',
  intro: 'Your file never leaves this device. Everything runs in your browser.',
  choose: 'Choose a PDF',
  drop: 'or drop the file here',
  loading: 'Reading the pages…',
  progress: (done, total) => `Reading the pages: ${done} / ${total}`,
  failed: 'This PDF could not be opened. It may be damaged or password protected.',
  change: 'Choose another PDF',
  summary: (pages, symbols) =>
    `${pages} ${pages === 1 ? 'page' : 'pages'} · ${symbols.toLocaleString('en')} different symbols`,
  allKnown: 'Every symbol was recognized.',
  someUnknown: (n) =>
    `${n} ${n === 1 ? 'symbol was' : 'symbols were'} not recognized. They will be drawn as they appear in the PDF.`,
  scanned: 'This PDF looks scanned: it has no selectable text. Scanned PDFs are not supported yet.',
  symbols: 'Symbols in this PDF',
  groups: {
    unknown: 'Not recognized',
    math: 'Math symbols',
    greek: 'Greek letters',
    letters: 'Letters and digits',
    marks: 'Punctuation and marks',
  },
  times: (n) => `${n.toLocaleString('en')}×`,
  overlay: 'Mark the symbols on the page',
  legend: 'Blue: a symbol joined from pieces. Red: a symbol that was not recognized.',
  page: (n) => `Page ${n}`,
  other: 'Türkçe',
};

export const texts = { tr, en };
export type Lang = keyof typeof texts;
export type Texts = typeof tr;

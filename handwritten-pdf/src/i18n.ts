const tr = {
  title: "PDF'i kendi el yazına çevir",
  intro: 'Dosyan bu cihazdan çıkmaz, her şey tarayıcında çalışır.',
  choose: 'PDF seç',
  drop: 'veya dosyayı buraya bırak',
  loading: 'Sayfalar okunuyor…',
  failed: 'Bu PDF açılamadı. Dosya bozuk veya parolalı olabilir.',
  change: 'Başka PDF seç',
  summary: (pages: number, glyphs: number) => `${pages} sayfa · ${glyphs.toLocaleString('tr')} karakter`,
  scanned: 'Bu PDF taranmış görünüyor: içinde seçilebilir yazı yok.',
  page: (n: number) => `Sayfa ${n}`,
  other: 'English',
};

const en: typeof tr = {
  title: 'Turn a PDF into your own handwriting',
  intro: 'Your file never leaves this device. Everything runs in your browser.',
  choose: 'Choose a PDF',
  drop: 'or drop the file here',
  loading: 'Reading the pages…',
  failed: 'This PDF could not be opened. It may be damaged or password protected.',
  change: 'Choose another PDF',
  summary: (pages, glyphs) =>
    `${pages} ${pages === 1 ? 'page' : 'pages'} · ${glyphs.toLocaleString('en')} characters`,
  scanned: 'This PDF looks scanned: it has no selectable text.',
  page: (n) => `Page ${n}`,
  other: 'Türkçe',
};

export const texts = { tr, en };
export type Lang = keyof typeof texts;

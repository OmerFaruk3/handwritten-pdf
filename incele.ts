/** Bir PDF'in sembol dökümü. Kullanım: `node scripts/incele.ts dosya.pdf [sayfa sayısı]` */
import { isInternal } from '../src/symbols/pieces.ts';
import { scenes } from '../tests/helpers.ts';

const [file, limit] = process.argv.slice(2);
const pages = await scenes(file!, Number(limit) || Infinity);
let total = 0;
let blank = 0;
const lost: string[] = [];
const unknown = new Map<string, number>();
const symbols = new Map<string, number>();
const leftovers = new Map<string, number>();
pages.forEach(({ raw, scene }, i) => {
  total += raw.total;
  blank += raw.blank;
  const seen = new Set(scene.glyphs.flatMap((g) => g.raw));
  if (seen.size + raw.blank !== raw.total) lost.push(`s.${i + 1}: ${raw.total - raw.blank - seen.size}`);
  for (const g of scene.glyphs) {
    if (g.sym === null) unknown.set(`${g.font}:${g.code}`, (unknown.get(`${g.font}:${g.code}`) ?? 0) + 1);
    else if (isInternal(g.sym) || g.sym === '\u0338' || /[⎛-⎷⏐]/.test(g.sym))
      leftovers.set(`U+${g.sym.codePointAt(0)!.toString(16)} s.${i + 1}`, (leftovers.get(`U+${g.sym.codePointAt(0)!.toString(16)} s.${i + 1}`) ?? 0) + 1);
    else symbols.set(g.sym, (symbols.get(g.sym) ?? 0) + 1);
  }
});
const show = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}${n > 1 ? `×${n}` : ''}`).join(' ');
console.log(`## ${file!.split('/').pop()} | ${pages.length} sayfa, ${total} karakter, ${blank} boşluk`);
console.log('kayıp:', lost.join(', ') || 'yok', '| tanınmayan:', show(unknown) || 'yok', '| birleşmemiş parça:', show(leftovers) || 'yok');
console.log(show(symbols));

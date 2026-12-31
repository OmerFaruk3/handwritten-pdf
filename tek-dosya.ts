// Derlenmiş siteyi, çift tıklayınca açılan tek bir HTML dosyasına çevirir. Site yayına çıkana kadar denemek için.
// Kullanım: npm run build && node scripts/tek-dosya.ts çıktı.html
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const output = process.argv[2];
if (!output) throw new Error('Kullanım: node scripts/tek-dosya.ts çıktı.html');
const assets = readdirSync('dist/assets');
const read = (end: string) => readFileSync(`dist/assets/${assets.find((f) => f.endsWith(end))!}`, 'utf8');
const base64 = (path: string) => readFileSync(path).toString('base64');

// Diskten açılan sayfa yanındaki dosyaları okuyamaz. pdf.js'in istediği dosyalar işçinin içine gömülür.
const BASE = 'https://gomulu.invalid/';
const files: Record<string, string> = {};
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  for (const file of readdirSync(`dist/pdfjs/${dir}`)) files[`${BASE}pdfjs/${dir}/${file}`] = base64(`dist/pdfjs/${dir}/${file}`);
}
const worker = `const gomulu = ${JSON.stringify(files)};
const asilFetch = globalThis.fetch;
globalThis.fetch = (url, secenek) => {
  const veri = gomulu[String(url?.url ?? url)];
  if (veri === undefined) return asilFetch(url, secenek);
  const tur = String(url).endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
  return Promise.resolve(new Response(Uint8Array.from(atob(veri), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': tur } }));
};
${read('.mjs')}`;

let script = read('.js');
function swap(pattern: RegExp, to: string) {
  if ([...script.matchAll(new RegExp(pattern, 'g'))].length !== 1) throw new Error(`Derlenmiş kodda beklenen yer bulunamadı: ${pattern}`);
  script = script.replace(pattern, () => to);
}
swap(/new URL\(`pdf\.worker\.min-[^`]+`,import\.meta\.url\)\.href/, 'globalThis.isciAdresi');
swap(/new URL\(`pdfjs\/`,document\.baseURI\)\.href/, JSON.stringify(`${BASE}pdfjs/`));
swap(/new URL\(`ornek\.pdf`,document\.baseURI\)/, JSON.stringify(`data:application/pdf;base64,${base64('dist/ornek.pdf')}`));

const safe = (code: string) => code.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
const html = readFileSync('dist/index.html', 'utf8')
  .replace(/<script type="module"[^>]*><\/script>/, '')
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${read('.css')}</style>`)
  .replace('</body>', () => `<script type="text/plain" id="isci">${Buffer.from(worker).toString('base64')}</script>
<script>
const kod = Uint8Array.from(atob(document.getElementById('isci').textContent), (c) => c.charCodeAt(0));
globalThis.isciAdresi = URL.createObjectURL(new Blob([kod], { type: 'text/javascript' }));
</script>
<script type="module">${safe(script)}</script>
</body>`);
writeFileSync(output, html);
console.log(`${output}: ${(html.length / 1e6).toFixed(1)} MB`);

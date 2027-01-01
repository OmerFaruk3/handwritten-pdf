// Siteyi, çift tıklayınca açılan tek bir HTML dosyası olarak derler. Yayına çıkmadan denemek için.
// Kullanım: node scripts/tek-dosya.ts çıktı.html
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const output = process.argv[2];
if (!output) throw new Error('Kullanım: node scripts/tek-dosya.ts çıktı.html');
const DIST = 'node_modules/.tek-dosya';
await build({ mode: 'tek-dosya', logLevel: 'warn', build: { outDir: DIST } });
const assets = readdirSync(`${DIST}/assets`);
const find = (pattern: RegExp) => {
  const found = assets.filter((f) => pattern.test(f));
  if (found.length !== 1) throw new Error(`assets içinde ${pattern} için ${found.length} dosya var`);
  return `${DIST}/assets/${found[0]}`;
};
const read = (pattern: RegExp) => readFileSync(find(pattern), 'utf8');
const base64 = (path: string) => readFileSync(path).toString('base64');

// Diskten açılan sayfa yanındaki dosyaları okuyamaz. pdf.js'in istediği dosyalar işçinin içine gömülür.
const BASE = 'https://gomulu.invalid/';
const files: Record<string, string> = {};
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  for (const file of readdirSync(`${DIST}/pdfjs/${dir}`)) files[`${BASE}pdfjs/${dir}/${file}`] = base64(`${DIST}/pdfjs/${dir}/${file}`);
}
const worker = `const gomulu = ${JSON.stringify(files)};
const asilFetch = globalThis.fetch;
globalThis.fetch = (url, secenek) => {
  const veri = gomulu[String(url?.url ?? url)];
  if (veri === undefined) return asilFetch(url, secenek);
  const tur = String(url).endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
  return Promise.resolve(new Response(Uint8Array.from(atob(veri), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': tur } }));
};
${read(/^pdf\.worker.*\.mjs$/)}`;

let script = read(/^index-.*\.js$/);
function swap(pattern: RegExp, to: string) {
  if ([...script.matchAll(new RegExp(pattern, 'g'))].length !== 1) throw new Error(`Derlenmiş kodda beklenen yer bulunamadı: ${pattern}`);
  script = script.replace(pattern, () => to);
}
swap(/new URL\(`pdf\.worker\.min-[^`]+`,import\.meta\.url\)\.href/, 'globalThis.isciAdresi');
swap(/new URL\(`pdfjs\/`,document\.baseURI\)\.href/, JSON.stringify(`${BASE}pdfjs/`));
// Taranmış sayfaları okuyan işçi ile model çalıştırıcı sıkıştırılmış durur, okuma başlarken açılır:
// `createScanner` işçiyi kurmadan önce çalıştırıcıyı ister.
// Chrome, diskten açılan sayfada modül türündeki işçiyi çalıştırmaz; kod tek parça olduğu için klasik işçi olarak da çalışır.
swap(/new Worker\(new URL\(`worker-[^`]+`,import\.meta\.url\)\.href,\{type:`module`,name:\w+\?\.name\}\)/, 'new Worker(globalThis.taramaAdresi)');
swap(/new URL\(`ort-wasm[^`]+`,import\.meta\.url\)\.href/, JSON.stringify(`${BASE}ort.wasm`));
const packed = (data: string | Buffer) => gzipSync(data, { level: 9 }).toString('base64');
// İşçi kendi adresine göre dosya aramaya kalkarsa `blob:` adresinden yeni adres türetemez.
const scan = packed('"use strict";' + read(/^worker-.*\.js$/).replaceAll('import.meta.url', JSON.stringify(`${BASE}tarama.js`)));
const ort = packed(readFileSync(find(/^ort-wasm.*\.wasm$/)));
swap(/new URL\(`ornek\.pdf`,document\.baseURI\)/, JSON.stringify(`data:application/pdf;base64,${base64(`${DIST}/ornek.pdf`)}`));
for (const file of ['ornek-basili.webp', 'ornek-el-yazisi.webp']) swap(new RegExp(`\\./${file.replace('.', '\\.')}`), `data:image/webp;base64,${base64(`${DIST}/${file}`)}`);
swap(/\.\/licenses\.txt/, 'https://github.com/OmerFaruk3/handwritten-pdf');

const safe = (code: string) => code.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
const html = readFileSync(`${DIST}/index.html`, 'utf8')
  .replace(/<script type="module"[^>]*><\/script>/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>/, '')
  .replace('./simge.svg', () => `data:image/svg+xml;base64,${base64(`${DIST}/simge.svg`)}`)
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${read(/\.css$/)}</style>`)
  .replace('</body>', () => `<script type="text/plain" id="isci">${Buffer.from(worker).toString('base64')}</script>
<script type="text/plain" id="tarama">${scan}</script>
<script type="text/plain" id="calistirici">${ort}</script>
<script>
const ac = (id, tur) => {
  const paket = Uint8Array.from(atob(document.getElementById(id).textContent), (c) => c.charCodeAt(0));
  return new Response(new Blob([paket]).stream().pipeThrough(new DecompressionStream('gzip')), { headers: { 'Content-Type': tur } });
};
const asilFetch = globalThis.fetch;
globalThis.fetch = async (url, secenek) => {
  if (String(url?.url ?? url) !== ${JSON.stringify(`${BASE}ort.wasm`)}) return asilFetch(url, secenek);
  globalThis.taramaAdresi ??= URL.createObjectURL(await ac('tarama', 'text/javascript').blob());
  return ac('calistirici', 'application/wasm');
};
const kod = Uint8Array.from(atob(document.getElementById('isci').textContent), (c) => c.charCodeAt(0));
globalThis.isciAdresi = URL.createObjectURL(new Blob([kod], { type: 'text/javascript' }));
</script>
<script type="module">${safe(script)}</script>
</body>`);
writeFileSync(output, html);
console.log(`${output}: ${(html.length / 1e6).toFixed(1)} MB`);
rmSync(DIST, { recursive: true });

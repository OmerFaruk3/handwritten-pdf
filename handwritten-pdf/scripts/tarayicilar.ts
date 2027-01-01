// Siteyi gerçek Firefox'ta ve Safari'nin motoru olan WebKit'te kullanır; `npm run goruntu` yalnızca Chromium'u dener.
// Kullanım: npm run build && node scripts/tarayicilar.ts firefox|webkit [genişlik] [--tarama]
// Firefox için geckodriver ve firefox (conda-forge), WebKit için webkit2gtk-driver (apt) gerekir; yolları PATH'ten bulunur.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { preview } from 'vite';
import { MODELS } from '../src/scan/models.ts';

const which = process.argv[2] as 'firefox' | 'webkit';
const width = Number(process.argv[3]) || 1200;
const scan = process.argv.includes('--tarama');
const OUT = '.goruntu';
const MINI = '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser';
mkdirSync(OUT, { recursive: true });

const port = 4500 + Math.floor(Math.random() * 400);
const [command, args, capabilities] =
  which === 'firefox'
    ? (['geckodriver', ['--port', `${port}`], { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless', `--width=${width}`, '--height=1000'], prefs: { 'intl.accept_languages': 'tr-TR, tr' } } }] as const)
    : (['WebKitWebDriver', [`--port=${port}`], { browserName: 'MiniBrowser', 'webkitgtk:browserOptions': { binary: MINI, args: ['--automation'] } }] as const);
const driver = spawn(command, [...args], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, LANG: 'tr_TR.UTF-8', LANGUAGE: 'tr' } });
process.on('exit', () => driver.kill());
await new Promise((ready) => setTimeout(ready, 1500));

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const answer = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const { value } = (await answer.json()) as { value: any };
  if (value?.error) throw new Error(`${path}: ${value.error} ${String(value.message).slice(0, 400)}`);
  return value;
}
const site = await preview({ preview: { port: 0 } });
const models = createServer((q, r) => {
  const file = `.modeller${q.url}`;
  r.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Length': statSync(file).size });
  createReadStream(file).pipe(r);
}).listen(0);

let failures = 0;
const check = (ok: unknown, what: string) => {
  if (!ok) failures++;
  console.log(`${ok ? 'tamam' : 'HATA '}  ${which} ${width}: ${what}`);
};
const { sessionId, capabilities: got } = await call('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
const at = `/session/${sessionId}`;
const run = (script: string, ...list: unknown[]) => call('POST', `${at}/execute/sync`, { script, args: list });
const until = async (script: string, what: string, seconds = 30) => {
  const end = Date.now() + seconds * 1000;
  while (!(await run(`return !!(${script})`))) {
    if (Date.now() > end) throw new Error(`${what} beklenirken süre doldu. Hatalar: ${await run('return (window.hatalar ?? []).join(" | ")')}`);
    await new Promise((next) => setTimeout(next, 200));
  }
};
const find = async (css: string): Promise<string> => Object.values(await call('POST', `${at}/element`, { using: 'css selector', value: css }))[0] as string;
const press = (text: string) => run('const b = [...document.querySelectorAll("button, label")].find((e) => e.textContent.trim().startsWith(arguments[0])); b.scrollIntoView({ block: "center" }); b.click();', text);
/** Telefon eninde ayarın alttaki sekmesini açar. */
const show = (tab: string) => run('const b = document.querySelector(`.dock [data-tab=${arguments[0]}]`); if (b.offsetParent && b.ariaExpanded === "false") b.click();', tab);
const shot = async (name: string) => {
  await new Promise((painted) => setTimeout(painted, 300));
  writeFileSync(`${OUT}/${which}-${width}-${name}.png`, Buffer.from(await call('GET', `${at}/screenshot`), 'base64'));
};
/** İnen dosya diske yazılmadan yakalanır. */
const listen = `window.hatalar = []; addEventListener('error', (e) => hatalar.push(e.message)); addEventListener('unhandledrejection', (e) => hatalar.push(String(e.reason)));
const eski = console.error; console.error = (...a) => { hatalar.push(a.map(String).join(' ')); eski(...a); };
const asil = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.download) return asil.call(this); window.inen = null; fetch(this.href).then((r) => r.arrayBuffer()).then((b) => { const d = new Uint8Array(b); let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768)); window.inen = { ad: this.download, veri: btoa(s) }; }); };`;

try {
  console.log(got.browserName, got.browserVersion);
  await call('POST', `${at}/window/rect`, { width, height: 1000 }).catch(() => {});
  await call('POST', `${at}/url`, { url: site.resolvedUrls!.local[0] });
  await run(listen);
  await run('const esler = new Map(arguments[0]); const asil = fetch; window.fetch = (u, o) => asil(esler.get(String(u)) ?? u, o);', Object.entries(MODELS).map(([name, { url }]) => [url, `http://localhost:${(models.address() as { port: number }).port}/${name}.onnx`]));
  await until('document.querySelector(".picker")', 'site');
  await shot('1-bos');
  if (scan) {
    if (!existsSync('.modeller')) throw new Error('.modeller klasörü yok');
    const from = Date.now();
    await call('POST', `${at}/element/${await find('.picker input[type=file]')}/value`, { text: resolve('tests/fixtures/taranmis.pdf') });
    await until('document.querySelector(".scan .button")', 'tarama kartı');
    await run('document.querySelector(".scan .button").click()');
    await until('document.querySelectorAll(".pieces button").length > 20 && !document.querySelector(".scan progress")', 'okuma', 240);
    check(true, `tarama ${Math.round((Date.now() - from) / 1000)} saniyede okundu, ${await run('return document.querySelectorAll(".pieces .doubtful").length')} şüpheli yer`);
    await shot('2-tarama');
    await run('document.querySelector(".scan .button").click()');
    await until('document.querySelector("dialog.fix")', 'düzeltme penceresi');
    await shot('3-duzeltme');
  } else {
    await run('document.querySelector(".picker .second").click()');
    await until('document.querySelector("canvas[data-ink]")', 'örnek sayfa');
    await new Promise((next) => setTimeout(next, 1500));
    await shot('2-sayfa');
    await show('pen');
    const painted = () => run('return document.querySelector(".preview canvas[data-ink]").toDataURL()');
    const before = await painted();
    await run('document.querySelectorAll("input[name=ink]")[1].click()');
    await new Promise((next) => setTimeout(next, 1000));
    check((await painted()) !== before, 'mürekkep rengi sayfada değişti');
    await shot('3-yazi');
    const button = (await run('return document.documentElement.lang')) === 'tr' ? ["PDF'i indir", 'Defter', 'Kâğıda yaz', 'Harflerimi çiz'] : ['Download PDF', 'Notebook', 'Write on paper', 'Draw my letters'];
    for (const layout of ['same', 'notebook']) {
      if (layout === 'notebook') {
        await show('layout');
        await press(button[1]!);
        await new Promise((next) => setTimeout(next, 1500));
        await shot('4-defter');
      }
      await press(button[0]!);
      await until('window.inen', 'inen PDF');
      const { ad, veri } = await run('const i = window.inen; window.inen = null; return i;');
      const data = Buffer.from(veri, 'base64');
      writeFileSync(`${OUT}/${which}-${layout}.pdf`, data);
      check(data.subarray(0, 5).toString() === '%PDF-' && data.length > 100_000, `${ad} indi, ${Math.round(data.length / 1000)} KB`);
    }
    // Defterdeki bir kelime değiştirilir, sonra taranmış kâğıt görünümüyle resim ve PDF indirilir.
    await until('document.querySelector(".pieces button")', 'dokunulabilen kelimeler');
    await run('document.querySelectorAll(".pieces button")[12].click()');
    await until('document.querySelector("dialog .line")', 'sayfada düzeltme penceresi');
    await run('document.querySelector("dialog input[name=kind]").click()');
    await run('const t = document.querySelector("dialog textarea"); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(t, "değişti"); t.dispatchEvent(new Event("input", { bubbles: true }));');
    await shot('7-duzelt');
    await run('document.querySelector("dialog .row .button").click()');
    await until('document.querySelector(".pieces .edited")', 'düzeltilen kelime');
    check((await run('return document.querySelectorAll(".pieces .edited").length')) === 1, 'kelime düzeltildi');
    await show('output');
    await run('document.querySelector(".output input").click()');
    await until('document.querySelector(".grain")', 'kâğıt dokusu');
    await shot('8-kagit-gorunumu');
    for (const [what, css, start] of [['resim', '.output .button', [0xff, 0xd8]], ['taranmis', '.save-pdf', [0x25, 0x50]]] as const) {
      await run('window.inen = null; document.querySelector(arguments[0]).click()', css);
      await until('window.inen', what, 60);
      const { ad, veri } = await run('const i = window.inen; window.inen = null; return i;');
      const data = Buffer.from(veri, 'base64');
      writeFileSync(`${OUT}/${which}-${what}${ad.slice(ad.lastIndexOf('.'))}`, data);
      // Birden çok sayfa zip olarak iner: PK.
      check((start.every((b, i) => data[i] === b) || data.subarray(0, 2).toString() === 'PK') && data.length > 100_000, `${ad} indi, ${Math.round(data.length / 1000)} KB`);
    }
    await show('letters');
    await press(button[3]!);
    await until('document.querySelector(".draw .pad")', 'çizim ekranı');
    await shot('5-cizim');
    await run('document.querySelector(".draw .plain").click()');
    await until('!document.querySelector(".draw")', 'çizimin kapanması');
    await press(button[2]!);
    await until('document.querySelector("dialog.draw h3")', 'kâğıt penceresi');
    await shot('6-kagit');
    await run('document.querySelector("dialog.draw .button").click()');
    await until('window.inen', 'inen şablon');
    check((await run('return window.inen.veri.length')) > 50_000, 'şablon indi');
  }
  const wide = await run('const d = document.documentElement; return d.scrollWidth <= innerWidth ? "" : `${d.scrollWidth} > ${innerWidth} ` + [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map((e) => `${e.tagName}.${e.getAttribute("class")}:${Math.round(e.getBoundingClientRect().right)}`).join(" ")');
  check(wide === '', `yatay taşma yok ${wide}`);
  const errors = await run('return hatalar');
  check(errors.length === 0, `hata yok ${errors.join(' | ').slice(0, 600)}`);
} catch (error) {
  check(false, String(error));
  await shot('hata').catch(() => {});
}
await call('DELETE', at).catch(() => {});
process.exit(failures ? 1 : 0);

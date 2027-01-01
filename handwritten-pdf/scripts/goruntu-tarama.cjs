// Derlenmiş sitede taranmış PDF'i baştan sona dener: okutur, şüpheli yerleri düzeltir, PDF'i indirir,
// sayfayı yenileyip okunanların hatırlandığına bakar. Görüntüler ve inen PDF .goruntu/ klasörüne konur.
// Kullanım: npm run goruntu:tarama -- [pdf yolu]
// Modeller .modeller/ klasöründen verilir; yoksa `node scripts/cevir.ts tests/fixtures/taranmis.pdf çıktı.pdf` onları indirir.
// ADRES=file:///.../deneme.html verilirse derlenmiş site yerine tek dosyalık sürüm denenir.
const { chromium } = require('playwright');
const { createReadStream, mkdirSync, statSync } = require('node:fs');
const { createServer } = require('node:http');

const pdf = process.argv[2] || 'tests/fixtures/taranmis.pdf';
const OUT = '.goruntu';

/** Hugging Face yerine bilgisayardaki modelleri verir. */
async function serveModels() {
  const { MODELS } = await import('../src/scan/models.ts');
  const server = createServer((request, response) => {
    const path = `.modeller${request.url}`;
    response.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Length': statSync(path).size });
    createReadStream(path).pipe(response);
  }).listen(0);
  const local = Object.entries(MODELS).map(([name, { url }]) => [url, `http://localhost:${server.address().port}/${name}.onnx`]);
  return { server, local };
}

const check = (ok, text) => {
  console.log(`${ok ? 'tamam ' : 'HATA  '} ${text}`);
  if (!ok) process.exitCode = 1;
};

async function use(browser, url, local, [name, viewport, locale, touch]) {
  const context = await browser.newContext({ viewport, locale, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  page.on('pageerror', (e) => check(false, `${name}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && check(false, `${name}: ${m.text()}`));
  await page.addInitScript((pairs) => {
    const real = window.fetch;
    const swap = new Map(pairs);
    window.fetch = (input, options) => real(swap.get(String(input)) ?? input, options);
  }, local);
  let n = 0;
  const shot = (what, fullPage = false) => page.screenshot({ path: `${OUT}/${name}-tarama-${++n}-${what}.png`, fullPage });
  const open = () => page.setInputFiles('.picker input[type=file]', pdf);
  const spots = () => page.locator('.pieces .doubtful').count();

  await page.goto(url);
  await open();
  await page.waitForSelector('.scan .button');
  await shot('bulundu');
  await page.locator('.scan .button').first().click();
  await page.waitForSelector('.scan progress');
  await shot('iniyor');
  // Okuma başlayınca durdurulur ve yeniden başlatılır; araçlar ikinci kez inmez.
  await page.waitForFunction(() => /okunuyor|Reading/.test(document.querySelector('.scan').innerText), null, { timeout: 120_000 });
  await page.waitForTimeout(1500);
  await page.locator('.scan .button').click();
  await page.waitForFunction(() => !document.querySelector('.scan progress'));
  check(!/MB/.test(await page.locator('.scan').innerText()), `${name}: durduruldu, araçlar cihazda kaldı`);
  await page.locator('.scan .button').first().click();
  await page.waitForSelector('.scan progress');
  const from = Date.now();
  await page.waitForFunction(() => !document.querySelector('.scan progress'), null, { timeout: 300_000 });
  const seconds = Math.round((Date.now() - from) / 1000);
  check((await page.locator('.pieces button').count()) > 20, `${name}: ${seconds} saniyede okundu, ${await spots()} şüpheli yer`);
  await page.waitForTimeout(1000);
  await shot('okundu', true);
  const fits = () => [...document.querySelectorAll('.bar *, .viewbar *, .dock *, .side *')].every((e) => e.closest('.unseen') || e.getBoundingClientRect().right <= innerWidth + 0.5);
  check(await page.evaluate(fits), `${name}: yatay taşma yok`);

  // Bir formülü bozup düzeltir.
  const dialog = page.locator('.fix');
  const formula = page.locator('.pieces button[aria-label^="\\\\"], .pieces button[aria-label*="\\\\"]').first();
  await formula.click();
  const text = dialog.locator('textarea');
  const old = await text.inputValue();
  await text.fill('\\frac{1');
  check(await dialog.locator('.button').first().isDisabled(), `${name}: bozuk formül kaydedilemiyor`);
  await shot('bozuk');
  await text.fill(`${old} + \\beta`);
  await page.waitForTimeout(200);
  await shot('duzeltildi');
  await dialog.locator('.button').first().click();
  await dialog.waitFor({ state: 'detached' });
  // Sayfa arkada yeniden kurulur; yarım saniyeyi aşarsa kullanıcı düzeltmesi kaybolmuş sanır.
  const placed = await page.locator('.pieces button[aria-label*="\\\\beta"]').waitFor({ timeout: 500 }).then(() => true, () => false);
  check(placed, `${name}: düzeltme sayfaya geçti`);

  // Şüpheli yerlere sırayla bakar, hepsini onaylar.
  if ((await spots()) > 0) {
    await page.locator('.scan .button').click();
    await page.waitForTimeout(300);
    await shot('sirayla');
    for (let i = 0; i < 100 && (await dialog.count()) > 0; i++) {
      await dialog.locator('.button').first().click();
      await page.waitForTimeout(100);
    }
  }
  check((await spots()) === 0, `${name}: şüpheli yer kalmadı`);

  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /PDF'i indir|Download/ }).click()]);
  await file.saveAs(`${OUT}/${name}-tarama.pdf`);

  await page.reload();
  await open();
  // Taranmamış ikinci sayfanın kelimeleri daha önce belirir; düzeltilen formül beklenir.
  const fixed = page.locator('.pieces button[aria-label*="\\\\beta"]');
  await fixed.first().waitFor({ timeout: 20_000 }).catch(() => {});
  check((await fixed.count()) === 1 && (await spots()) === 0, `${name}: yeniden açılınca okunanlar ve düzeltme hatırlanıyor`);
  await context.close();
}

(async () => {
  const { preview } = await import('vite');
  const site = await preview({ preview: { port: 0 } });
  const url = process.env.ADRES || site.resolvedUrls.local[0];
  const { server, local } = await serveModels();
  const browser = await chromium.launch();
  mkdirSync(OUT, { recursive: true });
  try {
    // Art arda: ikisi birden işlemciyi paylaşırsa süreler anlamsızlaşır.
    await use(browser, url, local, ['bilgisayar', { width: 1200, height: 1000 }, 'tr-TR', false]);
    await use(browser, url, local, ['telefon', { width: 390, height: 844 }, 'en-US', true]);
  } finally {
    await browser.close();
    await site.close();
    server.close();
  }
  process.exit();
})();

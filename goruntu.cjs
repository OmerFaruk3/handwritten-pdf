// Derlenmiş siteyi gerçek tarayıcıda baştan sona kullanır: PDF açar, harf çizer, el yazılı PDF'i indirir.
// Ekran görüntüleri ve inen PDF .goruntu/ klasörüne konur.
// Kullanım: npm run goruntu -- [pdf yolu]
// Playwright projeye bağımlılık değildir; Claude'un bulut ortamında hazır kuruludur.
const { chromium } = require('playwright');
const { mkdirSync, statSync } = require('node:fs');

const pdf = process.argv[2] || 'public/ornek.pdf';
const OUT = '.goruntu';

/** Tuvalde yazı belirdiyse çizim bitmiştir. */
const painted = (selector) => {
  const c = document.querySelector(selector);
  if (!c || c.width <= 300) return false;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  return d.some((v, i) => i % 4 === 0 && v < 100 && d[i + 3] > 200);
};

/** Çizim alanına, 0–1 arası oranlarla verilen noktalardan geçen bir çizgi çeker. */
async function stroke(page, points) {
  const pad = await page.locator('.pad').boundingBox();
  const at = ([x, y]) => [pad.x + x * pad.width, pad.y + y * pad.height];
  await page.mouse.move(...at(points[0]));
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(...at(p), { steps: 6 });
  await page.mouse.up();
}

(async () => {
  const { preview } = await import('vite');
  const server = await preview({ preview: { port: 0 } });
  const url = server.resolvedUrls.local[0];
  const browser = await chromium.launch();
  const errors = [];
  mkdirSync(OUT, { recursive: true });
  try {
    await Promise.all(
      [
        ['bilgisayar', { width: 1200, height: 1000 }, 'tr-TR'],
        ['telefon', { width: 390, height: 844 }, 'en-US'],
      ].map(async ([name, viewport, locale]) => {
        const page = await browser.newPage({ viewport, locale });
        page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
        page.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
        page.on('requestfailed', (r) => errors.push(`${name}: ${r.url()}`));
        const shot = async (step, fullPage = false) => {
          await page.screenshot({ path: `${OUT}/${name}-${step}.png`, fullPage });
          if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) errors.push(`${name} ${step}: sayfa yana taşıyor`);
        };
        await page.goto(url);
        await shot('1-bos');
        await page.setInputFiles('.picker input[type=file]', pdf);
        await page.waitForSelector('canvas[data-ink]', { timeout: 60000 });
        await page.waitForFunction(painted, 'canvas[data-ink]', { timeout: 30000 });
        await page.waitForTimeout(500);
        await shot('2-el-yazisi', true);

        await page.locator('.card .button').first().click();
        await stroke(page, [[0.3, 0.45], [0.45, 0.35], [0.55, 0.5], [0.45, 0.7], [0.3, 0.6], [0.35, 0.4]]);
        await shot('3-cizim');
        await page.locator('.tools .button').click();
        await shot('4-siradaki');
        await page.locator('.draw-head button').click();
        const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('/harf/')).length);
        if (stored !== 1) errors.push(`${name}: çizim saklanmadı`);

        await page.locator('.tabs button').nth(1).click();
        await page.waitForFunction(painted, 'main canvas', { timeout: 30000 });
        await shot('5-asil');
        await page.locator('.tabs button').nth(0).click();

        const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.card:has(.settings) .button').first().click()]);
        await file.saveAs(`${OUT}/${name}.pdf`);
        console.log(name, '|', (await page.locator('.card > p').allInnerTexts()).join(' | '), '|', Math.round(statSync(`${OUT}/${name}.pdf`).size / 1024), 'KB');

        await page.reload();
        const kept = await page.locator('.card > p').first().innerText();
        if (!/\d/.test(kept)) errors.push(`${name}: yenilemeden sonra alfabe kayboldu`);
      }),
    );
  } finally {
    await browser.close();
    await server.close();
  }
  if (errors.length) {
    console.error('HATALAR\n' + errors.join('\n'));
    process.exitCode = 1;
  }
})();

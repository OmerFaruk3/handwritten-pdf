// Derlenmiş siteyi gerçek tarayıcıda açar, bir PDF yükler ve ekran görüntüsü alır.
// Kullanım: npm run goruntu -- [pdf yolu]
// Playwright projeye bağımlılık değildir; Claude'un bulut ortamında hazır kuruludur.
const { chromium } = require('playwright');
const { mkdirSync } = require('node:fs');

const pdf = process.argv[2] || 'tests/fixtures/math-cm.pdf';
const OUT = '.goruntu';

(async () => {
  const { preview } = await import('vite');
  const server = await preview({ preview: { port: 0 } });
  const url = server.resolvedUrls.local[0];
  const browser = await chromium.launch();
  const errors = [];
  mkdirSync(OUT, { recursive: true });
  try {
    for (const [name, viewport, locale] of [
      ['bilgisayar', { width: 1200, height: 1000 }, 'tr-TR'],
      ['telefon', { width: 390, height: 844 }, 'en-US'],
    ]) {
      const page = await browser.newPage({ viewport, locale });
      page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
      page.on('requestfailed', (r) => errors.push(`${name}: ${r.url()}`));
      await page.goto(url);
      await page.screenshot({ path: `${OUT}/${name}-bos.png` });
      await page.setInputFiles('input[type=file]', pdf);
      await page.waitForSelector('main canvas', { timeout: 30000 });
      // Çizimin bittiğini, tuvalde beyaz olmayan nokta belirince anlarız.
      await page.waitForFunction(() => {
        const c = document.querySelector('main canvas');
        const d = c.width > 300 && c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        return d && d.some((v, i) => i % 4 === 0 && v < 100 && d[i + 3] > 200);
      }, null, { timeout: 30000 });
      console.log(name, '|', (await page.locator('[role=status]').innerText()).replace(/\n+/g, ' | '), '|', (await page.locator('section > p').allInnerTexts()).join(' | '));
      await page.screenshot({ path: `${OUT}/${name}-pdf.png` });
      await page.locator('summary').click();
      await page.locator('.toggle input').check();
      await page.screenshot({ path: `${OUT}/${name}-semboller.png`, fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      if (overflow) errors.push(`${name}: sayfa yana taşıyor`);
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (errors.length) {
    console.error('HATALAR\n' + errors.join('\n'));
    process.exitCode = 1;
  }
})();

// Derlenmiş siteyi gerçek tarayıcıda baştan sona kullanır: PDF açar, harf çizer, kâğıt şablonunu indirip
// doldurulmuş hâlinin fotoğrafını yükler, el yazılı PDF'i indirir.
// Ekran görüntüleri ve inen PDF .goruntu/ klasörüne konur.
// Kullanım: npm run goruntu -- [pdf yolu]
// Playwright projeye bağımlılık değildir; Claude'un bulut ortamında hazır kuruludur.
const { chromium } = require('playwright');
const { mkdirSync, readFileSync, statSync } = require('node:fs');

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

/** İnen şablonu eğik bir yazıyla doldurup telefonla çekilmiş gibi fotoğraflar. */
async function fillAndShoot(path, sheets) {
  const { fill, photograph, PHONE } = await import('../tests/photo.ts');
  const { reader } = await import('../src/hand/alphabet.ts');
  const { mapDrawing } = await import('../src/hand/ink.ts');
  const ready = reader({});
  const write = (sym) => mapDrawing(ready(sym).samples[0], (x, y) => [0.25 + x * 0.75 - 0.35 * y, y * 0.9]);
  const files = [];
  for (const sheet of sheets) {
    const { jpeg } = await photograph(await fill(new Uint8Array(readFileSync(path)), sheet, write, PHONE.pen), PHONE);
    files.push({ name: `foto-${sheet.page}.jpg`, mimeType: 'image/jpeg', buffer: jpeg });
  }
  return files;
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

        await page.locator('.card .button').nth(1).click();
        await shot('5-kagit');
        await page.locator('.choices input').nth(1).check();
        const [template] = await Promise.all([page.waitForEvent('download'), page.locator('dialog .button').first().click()]);
        await template.saveAs(`${OUT}/${name}-sablon.pdf`);
        const { STANDARD } = await import('../src/paper/layout.ts');
        const photos = await fillAndShoot(`${OUT}/${name}-sablon.pdf`, STANDARD);
        const started = Date.now();
        await page.setInputFiles('dialog input[type=file]', photos);
        await page.waitForFunction((n) => document.querySelectorAll('dialog section').length === n, STANDARD.length, { timeout: 60000 });
        console.log(name, '| iki fotoğraf', Date.now() - started, 'ms |', (await page.locator('dialog section h4').allInnerTexts()).join(' | '));
        await page.locator('.found button').nth(1).click();
        await page.locator('dialog section').first().scrollIntoViewIfNeeded();
        await shot('6-okunanlar');
        await page.locator('.save input').check();
        await page.locator('.save .button').click();
        const all = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('/harf/')).length);
        if (all !== new Set(STANDARD.flatMap((s) => s.symbols)).size) errors.push(`${name}: kâğıttan yalnızca ${all} sembol geldi`);
        await page.waitForTimeout(500);
        await shot('7-kendi-yazisi', true);

        await page.locator('.tabs button').nth(1).click();
        await page.waitForFunction(painted, 'main canvas', { timeout: 30000 });
        await shot('8-asil');
        await page.locator('.tabs button').nth(0).click();

        const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.card:has(.settings) .button').first().click()]);
        await file.saveAs(`${OUT}/${name}.pdf`);
        console.log(name, '|', (await page.locator('.card > p').allInnerTexts()).join(' | '), '|', Math.round(statSync(`${OUT}/${name}.pdf`).size / 1024), 'KB');

        // Defter düzeni: sayfalar yeniden dizilir, bölüm çıkarılıp taşınabilir, ayrı PDF iner.
        await page.locator('input[name=layout]').nth(1).check();
        await page.waitForSelector('[data-clips]', { timeout: 30000 });
        await page.waitForTimeout(600);
        const corner = await page.locator('[data-clips]').first().evaluate((c) => {
          // Şeklin zemini saydam olmalı: tuvalin çoğu boş kalır.
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let [ink, black] = [0, 0];
          for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) (ink++, d[i] + d[i + 1] + d[i + 2] < 60 && black++);
          return { ink, black: black / Math.max(1, ink) };
        });
        if (corner.ink === 0 || corner.black > 0.5) errors.push(`${name}: defterdeki şekil düzgün çizilmedi ${JSON.stringify(corner)}`);
        await shot('9-defter', true);
        await page.locator('.fold').click();
        const sheet = () => page.locator('main .page').first().locator('canvas[data-ink]').getAttribute('data-ink');
        const before = Number(await sheet());
        await page.locator('.parts input').first().uncheck();
        await page.locator('.parts li').nth(2).locator('button').first().click();
        await page.waitForTimeout(600);
        if (!(Number(await sheet()) < before)) errors.push(`${name}: çıkarılan bölüm defterde duruyor`);
        await shot('10-bolumler');
        await page.locator('.parts .plain').click();
        await page.locator('input[name=paper]').nth(1).check();
        await page.waitForTimeout(600);
        if (Number(await sheet()) !== before) errors.push(`${name}: ilk hâline dönmedi`);
        const [notebook] = await Promise.all([page.waitForEvent('download'), page.locator('.card:has(.settings) .button').first().click()]);
        await notebook.saveAs(`${OUT}/${name}-defter.pdf`);
        console.log(name, '| defter', notebook.suggestedFilename(), Math.round(statSync(`${OUT}/${name}-defter.pdf`).size / 1024), 'KB');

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

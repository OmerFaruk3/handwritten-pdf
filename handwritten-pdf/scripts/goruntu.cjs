// Derlenmiş siteyi gerçek tarayıcıda baştan sona kullanır: PDF açar, harf çizer, kâğıt şablonunu indirip
// doldurulmuş hâlinin fotoğrafını yükler, el yazılı PDF'i indirir. Sonra kelime düzeltir, sayfa seçer,
// taranmış kâğıt görünümünde resim indirir ve ikinci bir yazı ekler.
// Ekran görüntüleri ve inen PDF .goruntu/ klasörüne (ya da KLASOR ile verilene) konur.
// Kullanım: npm run goruntu -- [pdf yolu]
// Playwright projeye bağımlılık değildir; Claude'un bulut ortamında hazır kuruludur.
const { chromium } = require('playwright');
const { mkdirSync, readFileSync, statSync } = require('node:fs');

const pdf = process.argv[2] || 'public/ornek.pdf';
const OUT = process.env.KLASOR || '.goruntu';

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

/** Masanın dışına taşan ya da kenarından kesilen parçalar. */
const sticksOut = () => {
  const out = document.documentElement.scrollWidth > innerWidth ? ['sayfa'] : [];
  for (const e of document.querySelectorAll('.bar *, .viewbar *, .dock *, .side *, dialog *')) {
    const { left, right, width } = e.getBoundingClientRect();
    if (width > 1 && !e.closest('svg, .unseen') && (left < -0.5 || right > innerWidth + 0.5)) out.push(e.className || e.tagName);
  }
  return out.join(', ');
};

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
          const out = await page.evaluate(sticksOut);
          if (out) errors.push(`${name} ${step}: yana taşıyor (${out})`);
        };
        const wide = name === 'bilgisayar';
        /** Ayarın bölümünü açar: bilgisayarda hep açıktır, telefonda alttaki sekmesine basılır. */
        const show = async (tab) => {
          const button = page.locator(`.dock [data-tab=${tab}]`);
          if (!wide && (await button.getAttribute('aria-expanded')) === 'false') await button.click();
        };
        /** Görünen sayfanın görüntüsü ve kaydırma yeri. */
        const seen = async () => {
          await page.waitForTimeout(500);
          return { shot: (await page.locator('.preview').screenshot()).toString('base64'), at: await page.evaluate(() => [scrollY, document.querySelector('.preview').scrollTop].join()) };
        };
        /** Ayar değişince sayfa, hiç kaydırmadan ve ayar da ekrandayken gözün önünde değişmeli. */
        const changesPage = async (what, control, change) => {
          const before = await seen();
          await change();
          const after = await seen();
          const both = await control.evaluate((e) => {
            const [a, b] = [e.getBoundingClientRect(), document.querySelector('.preview').getBoundingClientRect()];
            const apart = a.right <= b.left + 1 || a.top >= b.bottom - 1;
            return a.top >= 0 && a.bottom <= innerHeight && b.height > 200 && apart;
          });
          if (!both) errors.push(`${name}: ${what} ile sayfa aynı anda görünmüyor`);
          if (after.shot === before.shot) errors.push(`${name}: ${what} sayfayı değiştirmedi`);
          if (after.at !== before.at) errors.push(`${name}: ${what} sayfayı kaydırdı`);
        };
        await page.goto(url);
        await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
        await shot('1-bos', true);
        await page.locator('.compare input').fill('80');
        if ((await page.locator('.compare').getAttribute('style')) !== '--at: 80%;') errors.push(`${name}: örnek kaymıyor`);
        await page.setInputFiles('.picker input[type=file]', pdf);
        await page.waitForSelector('canvas[data-ink]', { timeout: 60000 });
        await page.waitForFunction(painted, 'canvas[data-ink]', { timeout: 30000 });
        await page.waitForTimeout(500);
        await shot('2-el-yazisi', true);

        // Yakınlaştırınca sayfa büyür ve yeniden, keskin çizilir.
        if (wide) {
          const pixels = () => page.locator('.preview canvas[data-ink]').first().evaluate((c) => c.width);
          const plain = await pixels();
          await page.locator('.zoom button').last().click();
          await page.waitForTimeout(600);
          if (!((await pixels()) > plain * 1.2)) errors.push(`${name}: yakınlaştırınca yazı yeniden çizilmedi`);
          await page.locator('.zoom button').nth(1).click();
        }

        const ink = page.locator('input[name=ink]').nth(1);
        const mess = page.locator('.pen input[type=range]').first();
        await show('pen');
        await mess.scrollIntoViewIfNeeded();
        await changesPage('dağınıklık', mess, () => mess.fill('1'));
        const free = page.locator('.pen input[type=range]').nth(1);
        await changesPage('serbest satırlar', free, () => free.fill('1'));
        for (const [i, habit] of ['yorulma', 'mürekkep farkı', 'karalama'].entries()) {
          const box = page.locator('.habits input').nth(i);
          await box.evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await changesPage(habit, box, () => box.click());
          await box.click();
        }
        await ink.scrollIntoViewIfNeeded();
        await changesPage('mürekkep', ink, () => ink.check());
        await shot('2-yazi-ayari');
        await mess.fill('0.5');
        await page.locator('input[name=ink]').first().check();

        await show('letters');
        await page.locator('.letters .button').first().click();
        await stroke(page, [[0.3, 0.45], [0.45, 0.35], [0.55, 0.5], [0.45, 0.7], [0.3, 0.6], [0.35, 0.4]]);
        await shot('3-cizim');
        const save = page.locator('.tools .button');
        if (wide) await changesPage('çizilen harf', save, () => save.click());
        else await save.click();
        await shot('4-siradaki');
        await page.locator('.symbols button').last().click();
        await page.waitForTimeout(200);
        const inView = await page.locator('.pad').evaluate((e) => e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().bottom <= innerHeight);
        if (!inView) errors.push(`${name}: sembol seçilince çizim kutusu ekranda değil`);
        await page.locator('.draw-head button').click();
        const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('/harf/')).length);
        if (stored !== 1) errors.push(`${name}: çizim saklanmadı`);

        await show('letters');
        await page.locator('.letters .button').nth(1).click();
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

        const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.save-pdf').click()]);
        await file.saveAs(`${OUT}/${name}.pdf`);
        console.log(name, '|', (await page.locator('.doc p, .letters p').allTextContents()).filter(Boolean).join(' | '), '|', Math.round(statSync(`${OUT}/${name}.pdf`).size / 1024), 'KB');

        // Defter düzeni: sayfalar yeniden dizilir, bölüm çıkarılıp taşınabilir, ayrı PDF iner.
        await show('layout');
        await page.locator('input[name=layout]').nth(1).check();
        await page.waitForSelector('[data-clips]', { timeout: 30000 });
        await page.waitForTimeout(600);
        const size = page.locator('.layout input[type=range]');
        await size.scrollIntoViewIfNeeded();
        const pitch = await size.inputValue();
        await changesPage('yazı boyu', size, () => size.fill('9'));
        await size.fill(pitch);
        await page.waitForTimeout(600);
        const corner = await page.locator('[data-clips]').first().evaluate((c) => {
          // Şeklin zemini saydam olmalı: tuvalin çoğu boş kalır. Küçük ekranda ince çizgi yarı saydam çizilir.
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let [ink, black] = [0, 0];
          for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 60) (ink++, d[i] + d[i + 1] + d[i + 2] < 60 && black++);
          return { ink, black: black / (d.length / 4) };
        });
        if (corner.ink === 0 || corner.black > 0.02) errors.push(`${name}: defterdeki şekil düzgün çizilmedi ${JSON.stringify(corner)}`);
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
        const [notebook] = await Promise.all([page.waitForEvent('download'), page.locator('.save-pdf').click()]);
        await notebook.saveAs(`${OUT}/${name}-defter.pdf`);
        console.log(name, '| defter', notebook.suggestedFilename(), Math.round(statSync(`${OUT}/${name}-defter.pdf`).size / 1024), 'KB');

        // Sayfada düzeltme: kelime değişir, silinir, geri alınır.
        await show('layout');
        await page.locator('input[name=layout]').nth(0).check();
        await page.waitForSelector('.pieces button');
        const marks = () => page.locator('.pieces .edited, .pieces .removed').count();
        /** Pencerede bir şey yapar ve sayfadaki düzeltme sayısını bekler. */
        const editing = async (at, act, count) => {
          await page.locator('.pieces button').nth(at).click();
          await page.waitForSelector('dialog .line');
          await act(page.locator('dialog'));
          await page.waitForSelector('dialog', { state: 'detached' });
          await page.waitForTimeout(300);
          if ((await marks()) !== count) errors.push(`${name}: ${await marks()} düzeltme görünüyor, ${count} olmalıydı`);
        };
        await editing(25, async (dialog) => {
          await dialog.locator('input[name=kind]').nth(0).check();
          await dialog.locator('textarea').fill('değişti');
          await shot('11-duzeltme');
          await dialog.locator('.button').click();
        }, 1);
        await editing(40, (dialog) => dialog.locator('.row').last().locator('button').first().click(), 2);
        await shot('12-duzeltilmis');
        await page.locator('.tip button').click();
        await page.waitForTimeout(300);
        if ((await marks()) !== 1) errors.push(`${name}: son düzeltme geri alınmadı`);

        // Sayfa seçme: PDF tek sayfaysa görünmez.
        const which = page.locator('.which input');
        await show('layout');
        const pages = await page.locator('main .page').count();
        if ((await which.count()) !== (pages > 1 ? 1 : 0)) errors.push(`${name}: sayfa seçme yeri ${pages} sayfada yanlış`);
        if (pages > 1) {
          await which.fill('0');
          await which.press('Enter');
          if ((await page.locator('.which .warn').count()) !== 1) errors.push(`${name}: olmayan sayfa için uyarı çıkmadı`);
          await which.fill('2');
          await which.press('Enter');
          await page.waitForTimeout(500);
          if ((await page.locator('main .page').count()) !== 1) errors.push(`${name}: yalnızca seçilen sayfa kalmadı`);
          await shot('13-secili-sayfa');
          await which.fill('');
          await which.press('Enter');
        }

        // Taranmış kâğıt görünümü ve resimler.
        await show('output');
        const aged = page.locator('.output input');
        await aged.scrollIntoViewIfNeeded();
        await changesPage('kâğıt görünümü', aged, () => aged.check());
        await shot('14-kagit-gorunumu');
        const [image] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('.output .button').click()]);
        await image.saveAs(`${OUT}/${name}-${pages > 1 ? 'resimler.zip' : 'resim.jpg'}`);
        const [aging] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('.save-pdf').click()]);
        await aging.saveAs(`${OUT}/${name}-taranmis.pdf`);
        console.log(name, '|', image.suggestedFilename(), '|', aging.suggestedFilename(), Math.round(statSync(`${OUT}/${name}-taranmis.pdf`).size / 1024), 'KB');
        await aged.uncheck();

        // İkinci yazı boş başlar, birinciye dönünce harfler yerindedir, silinince yalnızca o gider.
        await show('letters');
        const symbols = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('/harf/')).length);
        const first = await symbols();
        await page.locator('.letters .row button').last().click();
        await page.locator('.ask input').fill(wide ? 'Hızlı' : 'Quick');
        await shot('15-ikinci-yazi');
        await page.locator('.ask .button').first().click();
        await page.waitForTimeout(500);
        if ((await page.locator('.writings input').count()) !== 2) errors.push(`${name}: ikinci yazı eklenmedi`);
        await shot('16-iki-yazi');
        await page.locator('.writings input').first().check();
        await page.waitForTimeout(300);
        await page.locator('.writings input').last().check();
        await page.locator('.letters .row button').last().click();
        await shot('17-silme-sorusu');
        await page.locator('.ask .button').first().click();
        await page.waitForTimeout(300);
        if ((await page.locator('.writings').count()) !== 0 || (await symbols()) !== first) errors.push(`${name}: yazı silinince harfler değişti`);

        await page.reload();
        const kept = await page.locator('.alphabet p').first().innerText();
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

// Optional smoke test; requires Playwright and a Chromium installation.
const {chromium} = require('playwright');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, headless: true});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.clock.install();
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    const pixels = () => page.locator('#screen').evaluate(canvas => canvas.toDataURL());
    const icons = await page.locator('.legend canvas').evaluateAll(canvases => canvases.map(canvas => {
      const pixels = canvas.getContext('2d').getImageData(0, 0, 8, 8).data;
      return new Set(new Uint32Array(pixels.buffer)).size;
    }));
    assert.deepEqual(icons, [2, 2, 2, 2, 2, 2]);
    const menu = await pixels();
    await page.getByRole('button', {name:'Jeden hráč'}).click();
    await page.clock.runFor(1900);
    const start = await pixels();
    assert.notEqual(start, menu);
    await page.keyboard.down('o');
    await page.clock.runFor(200);
    await page.keyboard.up('o');
    assert.notEqual(await pixels(), start);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#status').textContent(), 'Pauza');
    const overlay = () => page.locator('.picture').evaluate(el => getComputedStyle(el, '::after').backgroundImage);
    assert.match(await overlay(), /linear-gradient/);
    await page.locator('#crt').uncheck();
    assert.equal(await overlay(), 'none');
    await page.locator('#crt').focus();
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#crt').isChecked(), true);
    await page.getByRole('button',{name:'Pokračovat'}).click();
    await page.getByRole('button',{name:'Do menu'}).click();
    await page.keyboard.press('2');
    assert.equal(await page.locator('#preset').isVisible(), true);
    await page.locator('#playDuo').click();
    await page.clock.runFor(200);
    assert.equal(await page.locator('#status').textContent(), 'Dva hráči');
    await page.getByRole('button',{name:'Do menu'}).click();
    await page.locator('header a').click();
    assert.equal(await page.locator('img').evaluate(img => img.naturalWidth), 1120);
    assert.deepEqual(errors, []);
    console.log('Canvas, keyboard, pause, two-player start and atlas passed.');
  } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});


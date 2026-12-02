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
    const pixels = () => page.locator('canvas').evaluate(canvas => canvas.toDataURL());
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


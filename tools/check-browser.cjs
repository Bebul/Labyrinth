// Optional smoke test; requires Playwright and a Chromium installation.
const {chromium} = require('playwright');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const fs = require('node:fs/promises');
const {createHash} = require('node:crypto');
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
    assert.equal(await page.locator('#screen').evaluate(el => el === document.activeElement), true);
    await page.getByRole('button',{name:'Do menu'}).click();
    const downloading = page.waitForEvent('download');
    await page.keyboard.press('s');
    const download = await downloading;
    assert.equal(download.suggestedFilename(), 'LABYRINT.tap');
    const tape = await fs.readFile(await download.path());
    assert.equal(createHash('sha256').update(tape).digest('hex'), require('../analysis/tape.json').hash);
    await page.keyboard.press('2');
    assert.equal(await page.locator('#preset').isVisible(), true);
    await page.locator('#playDuo').click();
    await page.clock.runFor(200);
    assert.equal(await page.locator('#status').textContent(), 'Dva hráči');
    await page.keyboard.press('Escape');
    await page.locator('#pause').click();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#status').textContent(), 'Dva hráči');
    await page.getByRole('button',{name:'Do menu'}).click();
    await page.keyboard.press('2');
    await page.locator('#preset').selectOption('1');
    await page.evaluate(() => {
      window.inputLog = [];
      const next = Labyrinth.Game.prototype.next;
      Labyrinth.Game.prototype.next = function(input, display) {
        window.inputLog.push({side: this.active, input, time: performance.now()});
        next.call(this, input, display);
      };
    });
    await page.locator('#playDuo').click();
    await page.keyboard.down('p');
    await page.clock.runFor(600);
    await page.keyboard.up('p');
    const ticks = await page.evaluate(() => window.inputLog);
    assert.ok(ticks.some(tick => tick.side === 0 && tick.input === 1));
    assert.ok(ticks.filter(tick => tick.side === 1).every(tick => tick.input === 0));
    const elapsed = ticks.at(-1).time - ticks[0].time;
    assert.ok(Math.abs(elapsed - (ticks.length - 1) * 47) < 20, 'duo game clock');
    await page.getByRole('button',{name:'Do menu'}).click();
    await page.locator('header a').click();
    assert.equal(await page.locator('img').evaluate(img => img.naturalWidth), 1120);
    assert.deepEqual(errors, []);
    await require('./check-audio.cjs')(browser, pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await require('./check-touch.cjs')(browser, pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    console.log('Canvas, keyboard, pause, two-player input and clock, tape, atlas, CRT and audio passed.');
  } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});


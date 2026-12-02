// Run actual UI handlers with a deterministic animation clock and read Canvas RGBA.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const scenes = require('../analysis/scenes.json');
const death = require('../analysis/death.json');
const {heart} = require('../analysis/campaign-checks.json');

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, headless: true});
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      let now = 0, frame;
      window.requestAnimationFrame = callback => { frame = callback; return 1; };
      Object.defineProperty(performance, 'now', {value: () => now});
      window.advance = () => { now += 8; frame(now); };
    });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.locator('#sound').uncheck();
    const images = await page.evaluate(async ({deathRoute, heartRoute}) => {
      const field = document.getElementById('screen');
      const context = field.getContext('2d');
      const images = {countdown: [], gameover: []};
      const readPixels = async () => {
        const bytes = context.getImageData(0,0,256,192).data;
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
        return Array.from(hash, byte => byte.toString(16).padStart(2,'0')).join('');
      };
      let moves = 0, lastPicture;
      const draw = Labyrinth.Display.prototype.large;
      Labyrinth.Display.prototype.large = function(char, ...rest) {
        if ('0123'.includes(char)) lastPicture = 'countdown';
        if (char === 'R') lastPicture = 'gameover';
        return draw.call(this, char, ...rest);
      };
      const move = Labyrinth.Game.prototype.next;
      Labyrinth.Game.prototype.next = function(...args) {
        moves++;
        return move.apply(this, args);
      };
      const key = (kind, code) => window.dispatchEvent(new KeyboardEvent(kind, {code, key: code.replace('Key','').toLowerCase(), bubbles:true}));
      async function until(predicate, capture = false) {
        for (let i=0; i<2500; i++) {
          if (predicate()) return;
          window.advance();
          if (lastPicture && capture) images[lastPicture].push(await readPixels());
          lastPicture = undefined;
        }
        throw new Error('Timed out at ' + document.getElementById('status').textContent);
      }
      async function play(route, capture) {
        document.getElementById('solo').click();
        await until(() => !document.getElementById('pause').hidden, capture);
        for (const char of route) {
          const code = 'Key' + char.toUpperCase();
          if (char !== '.') key('keydown', code);
          const target = moves + 1;
          await until(() => moves === target);
          if (char !== '.') key('keyup', code);
        }
      }
      await play(deathRoute, true);
      await until(() => images.gameover.length === 8, true);
      await until(() => document.getElementById('controls').textContent.startsWith('Stiskni klávesu'));
      key('keydown','KeyP');
      await play(heartRoute, false);
      key('keydown','KeyR');
      const record = document.getElementById('record');
      if (record.hidden) throw new Error('Expected to enter a high score');
      document.getElementById('name').value = 'LABYRINT';
      record.requestSubmit();
      if (document.getElementById('solo').hidden) throw new Error('Record did not return to menu');
      return images;
    }, {deathRoute:death.route, heartRoute:heart.route});
    assert.deepEqual(images, scenes);
    console.log('All four countdown and eight GAMEOVER Canvas frames match the Z80, and the 106-point record returned to menu.');
  } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});


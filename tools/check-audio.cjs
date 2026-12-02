// Observe real Web Audio nodes on the running page, including future pulses
// in the countdown. A suspended context freezes its own clock on mute.
const assert = require('node:assert/strict');

module.exports = async function checkAudio(browser, entry) {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      constructor() {
        super();
        window.audioProbe = this;
        this.nodes = [];
      }
      createOscillator() {
        const oscillator = super.createOscillator();
        const sample = {stop: 0};
        const stop = oscillator.stop.bind(oscillator);
        oscillator.stop = time => {
          sample.stop = time ?? this.currentTime;
          stop(time);
        };
        this.nodes.push(sample);
        return oscillator;
      }
    };
  });
  try {
    await page.goto(entry);
    await page.keyboard.press('x');
    await page.waitForFunction(() => window.audioProbe?.state === 'running');
    await page.keyboard.press('j');
    await page.locator('#sound').uncheck();
    await page.waitForFunction(() => audioProbe.state === 'suspended');
    assert.ok(await page.evaluate(() => audioProbe.nodes.every(node => node.stop <= audioProbe.currentTime)));
    await page.locator('#sound').check();
    await page.locator('#solo').click();
    await page.waitForFunction(() => audioProbe.nodes.filter(node => node.stop > audioProbe.currentTime).length >= 3);
    await page.evaluate(() => { window.countdownNodes = audioProbe.nodes.slice(); });
    await page.locator('#menu').click();
    assert.ok(await page.evaluate(() => countdownNodes.every(node => node.stop <= audioProbe.currentTime)));
  } finally { await page.close(); }
};

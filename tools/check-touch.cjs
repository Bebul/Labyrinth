const assert = require('node:assert/strict');

module.exports = async function checkTouch(browser, entry) {
  const page = await browser.newPage({isMobile: true, hasTouch: true, viewport: {width: 375, height: 720}});
  try {
    await page.clock.install();
    await page.goto(entry);
    await page.evaluate(() => {
      window.inputLog = [];
      const step = Labyrinth.Game.prototype.next;
      Labyrinth.Game.prototype.next = function(input, display) {
        inputLog.push(input);
        step.call(this, input, display);
      };
    });
    await page.keyboard.press('j');
    await page.locator('#solo').tap();
    await page.clock.runFor(1900);
    const fits = await page.evaluate(() => {
      const screen = document.querySelector('#screen').getBoundingClientRect();
      const pad = document.querySelector('.pad').getBoundingClientRect();
      return screen.top >= 0 && pad.bottom <= window.innerHeight && pad.top >= screen.bottom;
    });
    assert.ok(fits, 'game and directions both visible on a phone');
    await page.keyboard.down('o');
    await page.clock.runFor(160);
    await page.keyboard.up('o');
    assert.ok(await page.evaluate(() => inputLog.every(input => input === 0)), 'neutral solo joystick');
    const scrollBefore = await page.evaluate(() => scrollY);
    await page.getByRole('button', {name:'Vlevo'}).tap();
    await page.clock.runFor(200);
    assert.equal(await page.evaluate(() => inputLog.filter(input => input === 2).length), 1);
    assert.equal(await page.evaluate(() => scrollY), scrollBefore);
    await page.keyboard.down('ArrowLeft');
    await page.clock.runFor(140);
    await page.keyboard.up('ArrowLeft');
    assert.ok(await page.evaluate(() => inputLog.filter(input => input === 2).length) >= 2);
  } finally { await page.close(); }
};

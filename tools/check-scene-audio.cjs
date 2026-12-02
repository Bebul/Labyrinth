const assert = require('node:assert/strict');

module.exports = async function checkSceneAudio(browser, entry) {
  const page = await browser.newPage();
  try {
    await page.goto(entry);
    await page.evaluate(() => {
      const tone = Labyrinth.Beeper.prototype.tone;
      const schedule = Labyrinth.Beeper.prototype.schedulePulseTrain;
      let pulse;
      Labyrinth.Beeper.prototype.schedulePulseTrain = function(frequency, start, duration) {
        pulse = {start, duration};
        return schedule.call(this, frequency, start, duration);
      };
      const large = Labyrinth.Display.prototype.large;
      const step = Labyrinth.Game.prototype.next;
      window.sceneLog = [];
      Labyrinth.Beeper.prototype.tone = function(delay, count, repeats = 1) {
        const duration = tone.call(this, delay, count, repeats);
        const scene = document.querySelector('#status').textContent;
        if (scene === 'Vlastní klávesy' || scene === 'Konec hry') {
          sceneLog.push({type: 'sound', scene, count, repeats, start: pulse.start, duration: pulse.duration, end: this.endTime});
          window.sceneAudio = this;
        }
        return duration;
      };
      Labyrinth.Display.prototype.large = function(char, x, y, colour) {
        if (char === 'G') sceneLog.push({type:'draw', colour, time: sceneAudio.context.currentTime});
        large.call(this, char, x, y, colour);
      };
      // Enter the real end scene on the first input poll. Separate replay
      // tests cover hitting the five enemies that naturally reach this branch.
      Labyrinth.Game.prototype.next = function(input, display) {
        step.call(this, input, display);
        this.finished = true;
      };
    });
    await page.keyboard.press('r');
    for (const key of ['z','x','q','a','r']) await page.keyboard.press(key);
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Hlavní menu');
    const remap = await page.evaluate(() => sceneLog.slice());
    assert.equal(remap.length, 6);
    for (const [i,event] of remap.entries()) {
      assert.equal(event.count, 65);
      assert.equal(event.repeats, 1);
      assert.ok(Math.abs(event.duration - 66 * 2 * 6686 / 3500000) < 1e-9);
      if (i) assert.ok(event.start >= remap[i-1].end);
    }
    assert.ok(await page.evaluate(() => sceneAudio.context.currentTime >= sceneLog.at(-1).end));

    await page.evaluate(() => { sceneLog.length = 0; });
    await page.keyboard.press('1');
    await page.waitForFunction(() => sceneLog.filter(event => event.type === 'draw').length === 8);
    const finale = await page.evaluate(() => sceneLog.slice());
    assert.equal(finale.length, 16);
    for (let i=0; i<8; i++) {
      const sound = finale[2*i], drawing = finale[2*i+1];
      assert.equal(sound.type, 'sound');
      assert.equal(sound.count, 21);
      assert.equal(sound.repeats, 4);
      assert.equal(drawing.type, 'draw');
      assert.equal(drawing.colour, 64 + (7-i)*9);
      assert.ok(drawing.time >= sound.end, 'four complete beeps before colour ' + i);
    }
  } finally { await page.close(); }
};

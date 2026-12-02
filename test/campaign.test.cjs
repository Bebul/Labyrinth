const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const test = require('node:test');
const scenarios = require('../analysis/campaign-checks.json');
require('../src/original.js');
require('../src/game.js');
require('../src/display.js');

const direction = {p: 1, r: 1, o: 2, l: 2, q: 3, u: 3, a: 4, d: 4, '.': 0};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

for (const [name, scenario] of Object.entries(scenarios)) {
  test('Z80 campaign trace: ' + name, () => {
    const duo = name === 'duoThreshold' || name === 'elimination';
    let previousGame;
    if (name === 'restart') {
      previousGame = new Labyrinth.Game(true);
      previousGame.start();
    }
    const game = new Labyrinth.Game(duo, previousGame);
    const screen = new Labyrinth.Display(duo ? 'duo' : 'solo');
    game.start(screen);
    if (name === 'elimination') game.players.forEach(p => { p.lives = 1; });
    if (name === 'threshold') game.players[0].score = 6500;
    if (name === 'duoThreshold') game.savedScore = [3500, 3000];

    const trace = createHash('sha256');
    for (const [i, key] of [...scenario.route].entries()) {
      game.next(direction[key], screen);
      const p = game.players[game.active];
      const score = duo && game.finished ? Math.max(...game.savedScore) : p.score;
      const player = {position: p.pos, score, lives: p.lives, energy: p.energy,
        direction: p.direction, mapHash: digest(game.map), screenHash: digest(screen.bytes)};
      const state = {player, limit: game.limit, right: game.active === 1, over: game.finished};
      const checkpoint = scenario.checkpoints[i + 1];
      if (checkpoint) assert.deepEqual(state, checkpoint, 'Input ' + (i + 1));
      trace.update(JSON.stringify(state) + '\n');
    }
    assert.equal(trace.digest('hex'), scenario.trace);
  });
}


const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const test = require('node:test');
require('../src/original.js');
require('../src/game.js');
require('../src/display.js');

const hash = data => createHash('sha256').update(data).digest('hex');
const keys = {p: 1, r: 1, o: 2, l: 2, q: 3, u: 3, a: 4, d: 4, '.': 0};

for (const name of ['route', 'duo', 'death']) {
  test('Z80 memory, display and player state: ' + name, () => {
    const {route, states} = require('../analysis/' + name + '.json');
    const game = new Labyrinth.Game(name === 'duo');
    const view = new Labyrinth.Display(game.duo ? 'duo' : 'solo');
    game.start(view);
    function compare(i) {
      const p = game.players[game.active];
      const actual = {position: p.pos, score: p.score, lives: p.lives, energy: p.energy,
        direction: p.direction, mapHash: hash(game.map), screenHash: hash(view.bytes)};
      assert.deepEqual(actual, states[i], name + ' observation ' + i);
    }
    const hasStart = name !== 'death';
    if (hasStart) compare(0);
    for (let i=0; i<route.length; i++) {
      game.next(keys[route[i]], view);
      compare(i + Number(hasStart));
    }
    assert.equal(game.finished, name === 'death');
  });
}

test('left wall and upper-left corner use the preceding row of RAM', () => {
  for (const {pos,state} of require('../analysis/edges.json')) {
    const game = new Labyrinth.Game();
    const view = new Labyrinth.Display('solo');
    game.put(game.players[0].pos, 0);
    game.players[0].pos = pos;
    game.put(pos, 17);
    game.start(view);
    assert.equal(hash(view.bytes), state.screenHash);
    assert.equal(hash(game.map), state.mapHash);
  }
});

test('heart, powered contact, and replenishment in both modes', () => {
  const g = new Labyrinth.Game();
  const p = g.players[0];
  const next = p.pos + 1;
  g.put(next, 15);
  g.move(1);
  assert.deepEqual([p.pos,p.energy,p.score,g.get(next)], [next,70,0,16]);
  const actor = p.groups[0];
  actor.pos = next + 1;
  actor.under = 12;
  g.frame();
  assert.deepEqual([p.lives,p.score,p.energy,actor.pos], [5,1,69,0xbcb0]);

  p.score = 6500;
  g.frame();
  assert.deepEqual([p.lives,g.limit,g.get(0x9f33)], [7,13000,15]);
  const duo = new Labyrinth.Game(true);
  duo.savedScore = [3500,3000];
  duo.frame();
  assert.deepEqual([duo.limit, ...duo.players.map(person => person.lives)], [13000,1,1]);
});


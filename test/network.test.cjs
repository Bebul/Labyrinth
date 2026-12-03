const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/original.js');
require('../src/game.js');
require('../src/network-game.js');
require('../src/network-room.js');
const {NetworkGame, NetworkRoom} = Labyrinth;
const cell = (x,y) => 0x9cbe + 125*y + x;
const ids = [0,1];
const copies = () => ids.map(id => new NetworkGame(ids,id));

test('each colour gets ten distinct original spawns and five actors of each type', () => {
  for (const roster of [[0,1],[0,2,3],[0,1,2,3]]) {
    const g = new NetworkGame(roster,0);
    const actors = [...g.actors.values()];
    assert.equal(new Set(actors.map(a=>a.start)).size, roster.length*10);
    for (const p of g.players.values()) {
      assert.equal(p.lives,5);
      assert.equal(g.get(p.pos),0);
      assert.equal(actors.filter(a=>a.owner === p.id && a.mark===13).length,5);
      assert.equal(actors.filter(a=>a.owner === p.id && a.mark===14).length,5);
    }
  }
});

test('the opening chase gives the third and fourth players time to enter the maze', () => {
  for (const roster of [[0,1,2], [0,1,2,3]]) {
    for (const direction of [0,1,2]) {
      const peers = roster.map(id => new NetworkGame(roster, id));
      for (let step = 0; step < 160; step++) {
        const frames = peers.map((peer, id) => peer.tick(id < 2 ? 0 : direction));
        for (const [id, frame] of frames.entries()) {
          assert.equal(frame.state.lives, 5, 'opening hit on player ' + (id+1) + ' at step ' + (step+1));
          if (!step && id >= 2) assert.equal(frame.state.direction, direction);
          for (const peer of peers) if (peer.local !== id) peer.receive(id, frame);
          for (const reset of frame.resets) {
            if (peers[0].confirmReset(reset)) {
              for (const guest of peers.slice(1)) guest.confirmReset(reset);
            }
          }
        }
      }
    }
  }
});

test('250 ms transit allows immediate movement and both simultaneous pickups', () => {
  const games = copies(), queue = [];
  const dest = cell(50,58);
  for (const [id,g] of games.entries()) {
    g.players.get(id).pos = dest+1;
    const frame = g.tick(2);
    assert.equal(frame.state.pos,dest);
    assert.equal(frame.state.score,1);
    queue.push({at:250,id,frame});
  }
  for (const time of [94,188,250]) {
    for (const msg of queue.filter(m=>m.at===time)) games[1-msg.id].receive(msg.id,msg.frame);
    assert.equal(games[0].players.get(1).score,time<250 ? 0 : 1);
  }
  assert.deepEqual(games[0].ground,games[1].ground);
  assert.deepEqual(games[0].ranking(),[{id:0,score:1,place:1},{id:1,score:1,place:1}]);
});

test('remote heart pickup under an actor stays empty when it leaves; old epochs cannot clear a refill', () => {
  const [a,b] = copies();
  const pos = 0xb7b1;
  const dir = [1,-1,125,-125].find(step => a.walkable(pos-step));
  a.players.get(0).pos = pos-dir;
  const actor = b.actors.get(0);
  actor.pos = pos;
  const frame = a.tick(({1:1,'-1':2,125:4,'-125':3})[dir]);
  assert.equal(frame.state.energy,70);
  assert.equal(frame.pickup,pos);
  assert.ok(b.receive(0,frame));
  b.tick(0);
  assert.equal(b.get(pos),0);
  b.refill(1);
  b.refill(1);
  assert.equal(b.players.get(1).lives,7);
  const old = {...frame,state:{...frame.state,seq:frame.state.seq+1}};
  assert.ok(b.receive(0,old));
  assert.equal(b.get(pos),15);
  assert.equal(b.receive(0,frame),false);
});

test('both local hits count and simultaneous reset proposals get one canonical target', () => {
  const games = copies();
  const frames = games.map((g,id) => {
    const actor = g.actors.get(0);
    for (const key of g.actors.keys()) if (key !== 0) g.actors.delete(key);
    for (const p of g.players.values()) p.pos = cell(50,58);
    actor.pos = cell(49,58);
    const frame = g.tick(0);
    assert.equal(frame.state.lives,4);
    assert.equal(frame.resets.length,1);
    return frame;
  });
  const [host,guest] = games;
  frames[1].resets[0].pos = guest.actors.get(0).start;
  assert.ok(host.receive(1,frames[1]));
  assert.ok(guest.receive(0,frames[0]));
  assert.ok(host.confirmReset(frames[0].resets[0]));
  assert.ok(guest.confirmReset(frames[0].resets[0]));
  assert.equal(host.confirmReset(frames[1].resets[0]),false);
  assert.equal(host.actors.get(0).pos,guest.actors.get(0).pos);
  assert.deepEqual([...host.players.values()],[...guest.players.values()]);
});

test('host announces the threshold once, including a guest frame in flight; dead players stay out', () => {
  const roster = [0,1,2], games = roster.map(id => new NetworkGame(roster,id));
  const [host, guest, dead] = games;
  for (const g of games) g.retire(2);
  const packets = [];
  const room = Object.assign(Object.create(NetworkRoom.prototype),{game:host,local:0,
    broadcast:(msg,except)=>packets.push({msg,except})});
  host.players.get(0).score = 3500;
  room.hostFrame(0,host.snapshot());
  guest.players.get(1).score = 3000;
  room.hostFrame(1,guest.snapshot());
  room.hostFrame(1,guest.snapshot());
  assert.equal(packets.filter(p=>p.msg.type==='refill').length,1);
  for (const {msg,except} of packets) for (const g of [guest,dead]) {
    if (g.local === except) continue;
    if (msg.type === 'refill') g.refill(msg.epoch);
    if (msg.type === 'frame') g.receive(msg.id,msg.frame);
  }
  assert.deepEqual(games.map(g=>g.players.get(g.local).lives),[7,7,0]);
  assert.deepEqual(host.ground,guest.ground);
  assert.deepEqual(host.ground,dead.ground);
  assert.ok(host.receive(1,guest.snapshot()));
  assert.equal(host.players.get(1).lives,7);
});

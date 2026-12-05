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

test('each client gets the same twenty solo enemies in their original order', () => {
  const solo = new Labyrinth.Game();
  const expected = solo.players[0].groups.map(({start, mark}) => ({start, pos:start, mark}));
  assert.equal(expected.length,20);
  assert.equal(expected.filter(a => a.mark === 13).length,10);
  assert.equal(expected.filter(a => a.mark === 14).length,10);
  for (const roster of [[0,1],[0,2,3],[0,1,2,3]]) {
    for (const local of roster) {
      const game = new NetworkGame(roster,local);
      assert.deepEqual(game.actors,expected);
      for (const p of game.players.values()) {
        assert.equal(p.lives,20);
        assert.equal(game.get(p.pos),0);
        assert.deepEqual(game.enemyPositions(p.id),expected.map(a => a.start));
      }
    }
  }
});

test('the opening chase gives the third and fourth players time to enter the maze', () => {
  for (const roster of [[0,1,2], [0,1,2,3]]) {
    for (const direction of [0,1,2]) {
      const peers = roster.map(id => new NetworkGame(roster, id));
      const steps = roster.length === 4 && !direction ? 10000 : 160;
      for (let step = 0; step < steps; step++) {
        const frames = peers.map((peer, id) => peer.tick(id < 2 ? 0 : direction));
        for (const [id, frame] of frames.entries()) {
          assert.equal(frame.state.lives, 20, 'opening hit on player ' + (id+1) + ' at step ' + (step+1));
          if (!step && id >= 2) assert.equal(frame.state.direction, direction);
          for (const peer of peers) if (peer.local !== id) assert.ok(peer.receive(id, frame));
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
  const actor = b.actors[0];
  actor.pos = pos;
  const frame = a.tick(({1:1,'-1':2,125:4,'-125':3})[dir]);
  assert.equal(frame.state.energy,150);
  assert.equal(frame.pickup,pos);
  assert.ok(b.receive(0,frame));
  assert.equal(b.players.get(0).energy,150);
  b.tick(0);
  assert.equal(b.get(pos),0);
  b.refill(1);
  b.refill(1);
  assert.equal(b.players.get(1).lives,22);
  const old = {...frame,state:{...frame.state,seq:frame.state.seq+1}};
  assert.ok(b.receive(0,old));
  assert.equal(b.get(pos),15);
  assert.equal(b.receive(0,frame),false);

  a.players.get(0).direction = 0;
  for (let remaining = 149; remaining >= 0; remaining--) {
    assert.equal(a.tick(0).state.energy,remaining);
  }
});

test('players can cross enemy positions from another view without a hit or reset', () => {
  const [host,guest] = copies();
  const control = new NetworkGame(ids,0);
  const crossing = cell(56,58);
  host.actors[0].pos = control.actors[0].pos = crossing;
  const guestFrame = guest.tick(1);
  assert.equal(guestFrame.state.pos,crossing);
  assert.equal(guestFrame.state.lives,20);
  // A guest enemy also overlaps the host. Receiving it changes only the preview.
  guestFrame.enemies[0] = host.players.get(0).pos;
  const before = host.enemyPositions(0);
  assert.ok(host.receive(1,guestFrame));
  assert.deepEqual(host.enemyPositions(1),guestFrame.enemies);
  assert.deepEqual(host.enemyPositions(0),before);
  assert.equal(host.players.get(1).lives,20);
  assert.deepEqual(host.tick(0),control.tick(0));
  assert.equal(host.players.get(1).lives,20);
});

test('own contact resets the enemy locally and costs a life or awards a powered point', () => {
  for (const energy of [0,70]) {
    const [host,guest] = copies();
    host.actors[0].pos = host.players.get(0).pos;
    host.players.get(0).energy = energy;
    const frame = host.tick(0);
    assert.equal(host.hits,1);
    assert.equal(frame.state.lives,energy ? 20 : 19);
    assert.equal(frame.state.energy,energy ? 69 : 0);
    assert.equal(frame.state.score,energy ? 20 : 0);
    assert.equal(frame.enemies[0],0xbcb0);
    assert.ok(guest.receive(0,frame));
    assert.deepEqual(guest.enemyPositions(0),frame.enemies);
    assert.equal(guest.actors[0].pos,guest.actors[0].start);
  }
});

test('invalid, stale and previous-round enemy snapshots leave the preview alone', () => {
  const [host,guest] = copies();
  const room = Object.assign(Object.create(NetworkRoom.prototype),{game:guest,round:2,phase:'game',local:1});
  const old = host.tick(0);
  const current = host.tick(0);
  const before = guest.enemyPositions(0).slice();
  room.message(null,{type:'frame',id:0,round:1,frame:current});
  assert.deepEqual(guest.enemyPositions(0),before);
  assert.equal(guest.receive(0,{...current,enemies:[0xbcb0]}),false);
  assert.equal(guest.receive(0,{...current,enemies:[-1,...current.enemies.slice(1)]}),false);
  assert.deepEqual(guest.enemyPositions(0),before);
  room.message(null,{type:'frame',id:0,round:2,frame:current});
  assert.equal(guest.receive(0,old),false);
  assert.deepEqual(guest.enemyPositions(0),current.enemies);
});

test('a powered player hits an unpowered opponent once per contact', () => {
  const [game] = copies();
  const [first, second] = game.players.values();
  const otherTile = second.pos;
  second.pos = first.pos;
  assert.deepEqual(game.resolveDuels(),[]);
  first.energy = 70;
  game.applyDuels(game.resolveDuels());
  assert.equal(game.totalScore(first),100);
  assert.equal(game.remainingLives(second),19);
  assert.equal(second.energy,20);

  assert.deepEqual(game.resolveDuels(),[]);
  second.energy = 0;
  assert.deepEqual(game.resolveDuels(),[]);
  second.pos = otherTile;
  assert.deepEqual(game.resolveDuels(),[]);
  second.pos = first.pos;
  game.applyDuels(game.resolveDuels());
  assert.equal(game.totalScore(second),0);
  assert.equal(game.remainingLives(first),20);
  assert.equal(game.totalScore(first),200);
  assert.equal(game.remainingLives(second),18);
});

test('two powered players can occupy the spawn and score from their own enemies', () => {
  const games = copies();
  const spawn = cell(53,65);
  const frames = games.map(g => {
    const self = g.players.get(g.local);
    self.pos = spawn;
    self.energy = 70;
    g.actors[0].pos = spawn;
    return g.tick(0);
  });
  for (const [id,g] of games.entries()) {
    assert.ok(g.receive(1-id,frames[1-id]));
    assert.deepEqual(g.resolveDuels(),[]);
    for (const player of g.players.values()) {
      assert.equal(player.pos,spawn);
      assert.equal(g.remainingLives(player),20);
      assert.equal(g.totalScore(player),20);
    }
  }
});

test('a victim sharing a tile with two attackers only takes one hit before protection', () => {
  const game = new NetworkGame([0,1,2],0);
  const [first, second, victim] = game.players.values();
  first.energy = second.energy = 70;
  second.pos = victim.pos = first.pos;
  const duels = game.resolveDuels();
  assert.equal(duels.length,1);
  game.applyDuels(duels);
  assert.equal(game.remainingLives(victim),19);
  assert.equal(victim.energy,20);
  assert.equal(game.totalScore(first) + game.totalScore(second),100);
  assert.deepEqual(game.resolveDuels(),[]);
});

test('host duel protection survives in-flight frames and a fatal hit prevents revival', () => {
  const roster = [0,1,2];
  const [host,guest,observer] = roster.map(id => new NetworkGame(roster,id));
  const victim = guest.players.get(1);
  victim.pos = host.players.get(0).pos;
  victim.lives = 2;
  const messages = [];
  const room = Object.assign(Object.create(NetworkRoom.prototype),{game:host,local:0,round:2,
    broadcast:(message,except)=>messages.push({message,except}),checkFinish:()=>{}});
  const guestRoom = Object.assign(Object.create(NetworkRoom.prototype),{game:guest,local:1,round:2,phase:'game'});
  const observerRoom = Object.assign(Object.create(NetworkRoom.prototype),{game:observer,local:2,round:2,phase:'game'});
  host.players.get(0).energy = 70;
  const frame = guest.snapshot();
  const inFlight = guest.snapshot();
  room.hostFrame(1,frame);
  room.hostFrame(1,inFlight);
  room.hostFrame(1,frame);
  assert.equal(messages.filter(({message})=>message.type==='duels').length,1);
  for (const {message,except} of messages) {
    if (except !== 1) guestRoom.message(null,message);
    observerRoom.message(null,message);
  }
  assert.equal(guest.remainingLives(victim),1);
  for (const game of [host,guest,observer]) assert.equal(game.players.get(1).energy,20);
  assert.equal(host.remainingLives(host.players.get(1)),1);
  assert.equal(host.totalScore(host.players.get(0)),100);

  host.players.get(0).pos = cell(50,58);
  room.hostFrame(0,host.snapshot());
  host.players.get(0).pos = victim.pos;
  room.hostFrame(0,host.snapshot());
  assert.equal(host.totalScore(host.players.get(0)),100);
  for (let remaining = 19; remaining >= 0; remaining--) {
    const next = guest.tick(0);
    assert.equal(next.state.energy,remaining);
    room.hostFrame(1,next);
    assert.equal(host.players.get(1).energy,remaining);
  }
  const lethal = messages.at(-1).message;
  const beforeLethal = guest.snapshot();
  assert.equal(lethal.duels[0].fatal,true);
  guestRoom.message(null,{...lethal,round:1});
  assert.equal(guest.remainingLives(victim),1);
  guestRoom.message(null,lethal);
  assert.equal(guest.remainingLives(victim),0);
  assert.equal(victim.energy,0);
  assert.equal(guest.tick(0),undefined);
  assert.equal(host.receive(1,beforeLethal),false);
  assert.equal(host.receive(1,guest.snapshot()),true);
  assert.equal(host.remainingLives(host.players.get(1)),0);
  guest.refill(1);
  assert.equal(guest.remainingLives(victim),0);
});

test('last survivor must lead outright to end the game', () => {
  const [game] = copies();
  const [survivor,second] = game.players.values();
  const results = [];
  const room = Object.assign(Object.create(NetworkRoom.prototype),{game,phase:'game',
    names:['1','2'],broadcast:()=>{},roster:()=>{},events:{finish:ranking=>results.push(ranking)}});
  survivor.score = 50;
  second.score = 51;
  game.retire(second.id);
  room.checkFinish();
  assert.equal(room.phase,'game');
  survivor.score++;
  room.checkFinish();
  assert.equal(room.phase,'game');
  survivor.score++;
  room.checkFinish();
  assert.equal(room.phase,'lobby');
  assert.equal(game.remainingLives(survivor),20);
  assert.deepEqual(results[0].map(({id,score,place})=>[id,score,place]),[[0,52,1],[1,51,2]]);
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
  assert.deepEqual(games.map(g=>g.players.get(g.local).lives),[22,22,0]);
  assert.deepEqual(host.ground,guest.ground);
  assert.deepEqual(host.ground,dead.ground);
  assert.ok(host.receive(1,guest.snapshot()));
  assert.equal(host.players.get(1).lives,22);
});

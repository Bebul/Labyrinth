(() => {
  const base = 0x9858, origin = 0x9cbe, stride = 125, middle = 0xbcb0;
  const starts = [0xb943, 0xb947, origin + 56 * stride + 50, origin + 56 * stride + 56];
  const steps = [0, 1, -1, -stride, stride];
  const point = 12, heart = 15;
  const isWall = id => id >= 1 && id <= 11;
  const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

  class NetworkGame {
    constructor(ids, local) {
      this.local = local;
      this.epoch = 0;
      const original = new Labyrinth.Game(true);
      this.beforeMap = original.beforeMap;
      this.ground = original.map;
      this.initial = this.ground.slice();
      for (const pos of starts) this.initial[pos - base] = point;
      this.sequence = 0;
      this.players = new Map();
      this.actors = new Map();
      for (const id of ids) {
        this.players.set(id, {id, pos: starts[id], direction: 0, lives: 5, score: 0, energy: 0, seq: 0});
        const source = original.players[id % 2].groups;
        const offset = id < 2 ? 0 : 5;
        for (let i = 0; i < 10; i++) {
          const proto = source[offset + (i % 5) + (i < 5 ? 0 : 10)];
          const actor = {id: 10 * id + i, owner: id, pos: proto.start, start: proto.start,
            mark: proto.mark, version: 0, proposed: 0};
          this.actors.set(actor.id, actor);
        }
      }
      this.ground.set(this.initial);
      for (const player of this.players.values()) this.ground[player.pos - base] = 0;
    }
    get(pos) {
      return pos < base ? this.beforeMap[pos - base + 8] : this.ground[pos - base];
    }
    walkable(pos) {
      return integer(pos, base, base + this.ground.length - 1) && !isWall(this.get(pos));
    }
    collect(pos, epoch) {
      if (epoch === this.epoch && (this.get(pos) === point || this.get(pos) === heart)) {
        this.ground[pos - base] = 0;
      }
    }
    refill(epoch) {
      if (epoch !== this.epoch + 1) return;
      this.epoch = epoch;
      this.ground.set(this.initial);
      const self = this.players.get(this.local);
      if (self.lives) self.lives += 2;
    }
    move(player, input, frame) {
      for (const dir of [input, player.direction]) {
        if (!steps[dir]) continue;
        const next = player.pos + steps[dir];
        if (!this.walkable(next)) continue;
        player.direction = dir;
        player.pos = next;
        const item = this.get(next);
        if (item === point || item === heart) {
          if (item === point) player.score++;
          else player.energy = 70;
          frame.pickup = next;
          this.collect(next, this.epoch);
        }
        break;
      }
    }
    // A reset is predicted immediately. The host chooses one destination for
    // each (actor, version), even when two victims both report the same contact.
    reset(actor, publish, frame) {
      actor.pos = this.relocated ? actor.start : middle;
      this.relocated = true;
      if (publish) {
        actor.proposed = Math.max(actor.proposed, actor.version) + 1;
        frame.resets.push({id: actor.id, version: actor.proposed, pos: actor.pos});
      }
    }
    acceptsReset(reset) {
      const actor = this.actors.get(reset?.id);
      return !!actor && reset.version === actor.version + 1 &&
        (reset.pos === middle || reset.pos === actor.start);
    }
    confirmReset(reset) {
      if (!this.acceptsReset(reset)) return false;
      const actor = this.actors.get(reset.id);
      actor.version = reset.version;
      actor.pos = reset.pos;
      return true;
    }
    occupied(pos, moving) {
      for (const other of this.actors.values()) {
        if (other !== moving && other.pos === pos && this.players.get(other.owner).lives) return true;
      }
      return false;
    }
    tick(input) {
      const self = this.players.get(this.local);
      const frame = {epoch: this.epoch, resets: []};
      this.hits = 0;
      this.relocated = false;
      for (const actor of this.actors.values()) {
        const target = this.players.get(actor.owner);
        if (!target.lives) continue;
        const a = actor.pos - origin, p = target.pos - origin;
        const dx = Math.sign(p % stride - a % stride);
        const dy = stride * Math.sign(Math.floor(p / stride) - Math.floor(a / stride));
        for (const step of actor.mark === 14 ? [dy, dx] : [dx, dy]) {
          if (!step || !this.walkable(actor.pos + step)) continue;
          const destination = actor.pos + step;
          if (this.occupied(destination, actor)) this.reset(actor, actor.owner === this.local, frame);
          else actor.pos = destination;
          break;
        }
        if (self.lives && actor.pos === self.pos) {
          this.hits++;
          if (self.energy) self.score++;
          else self.lives--;
          this.reset(actor, true, frame);
        }
      }
      if (self.lives) {
        if (self.energy) self.energy--;
        this.move(self, input, frame);
      }
      return this.snapshot(frame);
    }
    snapshot(frame = {epoch: this.epoch, resets: []}) {
      const self = this.players.get(this.local);
      self.seq = ++this.sequence;
      return {...frame, state: {...self}};
    }
    receive(id, frame) {
      const previous = this.players.get(id), s = frame?.state;
      if (!previous || !s || s.id !== id || !integer(s.seq, previous.seq + 1, Number.MAX_SAFE_INTEGER) ||
          !this.walkable(s.pos) || !integer(s.direction, 0, 4) || !integer(s.energy, 0, 70) ||
          !integer(s.score, previous.score, Number.MAX_SAFE_INTEGER) ||
          !integer(s.lives, 0, Number.MAX_SAFE_INTEGER) || (!previous.lives && s.lives)) return false;
      if (frame.pickup === s.pos) this.collect(s.pos, frame.epoch);
      Object.assign(previous, {pos:s.pos, direction:s.direction, score:s.score, lives:s.lives, energy:s.energy, seq:s.seq});
      return true;
    }
    retire(id) {
      const player = this.players.get(id);
      if (player) player.lives = 0;
    }
    ranking() {
      return [...this.players.values()].sort((a,b) => b.score - a.score || a.id - b.id)
        .map((p, i, all) => ({id:p.id, score:p.score, place:1 + all.findIndex(other => other.score === p.score)}));
    }
  }
  Labyrinth.NetworkGame = NetworkGame;
})();

(() => {
  const base = 0x9858, origin = 0x9cbe, stride = 125, middle = 0xbcb0;
  const starts = [0xb943, 0xb947, origin + 56 * stride + 50, origin + 56 * stride + 56];
  const steps = [0, 1, -1, -stride, stride];
  const point = 12, heart = 15;
  const heartEnergy = 150, hitEnergy = 20;
  const isWall = id => id >= 1 && id <= 11;
  const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

  class NetworkGame {
    constructor(ids, local) {
      this.local = local;
      this.epoch = 0;
      const original = new Labyrinth.Game();
      this.beforeMap = original.beforeMap;
      this.ground = original.map;
      this.initial = this.ground.slice();
      for (const pos of starts) this.initial[pos - base] = point;
      this.sequence = 0;
      this.duelContacts = new Set();
      this.players = new Map();
      this.actors = original.players[0].groups.map(({start, mark}) => ({start, pos: start, mark}));
      this.enemyStarts = this.actors.map(actor => actor.start);
      this.remoteEnemies = new Map();
      for (const id of ids) {
        this.players.set(id, {id, pos: starts[id], direction: 0, lives: 20, score: 0, energy: 0, seq: 0,
          duelDamage: 0, duelPoints: 0});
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
    remainingLives(player) {
      return Math.max(0, player.lives - player.duelDamage);
    }
    totalScore(player) {
      return player.score + player.duelPoints;
    }
    refill(epoch) {
      if (epoch !== this.epoch + 1) return;
      this.epoch = epoch;
      this.ground.set(this.initial);
      const self = this.players.get(this.local);
      if (this.remainingLives(self)) self.lives += 2;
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
          else player.energy = heartEnergy;
          frame.pickup = next;
          this.collect(next, this.epoch);
        }
        break;
      }
    }
    reset(actor) {
      actor.pos = this.relocated ? actor.start : middle;
      this.relocated = true;
    }
    enemyPositions(id) {
      if (id === this.local) return this.actors.map(actor => actor.pos);
      return this.remoteEnemies.get(id) ?? this.enemyStarts;
    }
    tick(input) {
      const self = this.players.get(this.local);
      this.hits = 0;
      if (!this.remainingLives(self)) return;
      const frame = {epoch: this.epoch};
      this.relocated = false;
      const p = self.pos - origin;
      for (const actor of this.actors) {
        const a = actor.pos - origin;
        const dx = Math.sign(p % stride - a % stride);
        const dy = stride * Math.sign(Math.floor(p / stride) - Math.floor(a / stride));
        for (const step of actor.mark === 14 ? [dy, dx] : [dx, dy]) {
          if (!step || !this.walkable(actor.pos + step)) continue;
          const destination = actor.pos + step;
          if (this.actors.some(other => other !== actor && other.pos === destination)) this.reset(actor);
          else actor.pos = destination;
          break;
        }
        if (actor.pos === self.pos) {
          this.hits++;
          if (self.energy) self.score += 20;
          else self.lives--;
          this.reset(actor);
          if (!this.remainingLives(self)) break;
        }
      }
      if (this.remainingLives(self)) {
        if (self.energy) self.energy--;
        this.move(self, input, frame);
      }
      return this.snapshot(frame);
    }
    snapshot(frame = {epoch: this.epoch}) {
      const self = this.players.get(this.local);
      self.seq = ++this.sequence;
      // The damage count acknowledges the last host hit behind this energy value.
      const {duelPoints, ...state} = self;
      return {...frame, state, enemies: this.enemyPositions(this.local)};
    }
    receive(id, frame) {
      const previous = this.players.get(id), s = frame?.state;
      if (id === this.local || !previous || !s || s.id !== id || !integer(s.seq, previous.seq + 1, Number.MAX_SAFE_INTEGER) ||
          !this.walkable(s.pos) || !integer(s.direction, 0, 4) || !integer(s.energy, 0, heartEnergy) ||
          !integer(s.score, previous.score, Number.MAX_SAFE_INTEGER) ||
          !integer(s.duelDamage, 0, previous.duelDamage) ||
          !integer(s.lives, 0, Number.MAX_SAFE_INTEGER) || (!previous.lives && s.lives)) return false;
      const {enemies} = frame;
      if (!Array.isArray(enemies) || enemies.length !== this.actors.length) return false;
      for (const pos of enemies) if (!this.walkable(pos)) return false;
      this.remoteEnemies.set(id, enemies.slice());
      if (frame.pickup === s.pos) this.collect(s.pos, frame.epoch);
      Object.assign(previous, {pos:s.pos, direction:s.direction, score:s.score, lives:s.lives, seq:s.seq});
      if (s.duelDamage === previous.duelDamage) previous.energy = s.energy;
      return true;
    }
    resolveDuels() {
      const alive = [...this.players.values()].filter(player => this.remainingLives(player) > 0);
      const hitPlayers = new Set();
      const contacts = new Set();
      const duels = [];
      for (const attacker of alive) {
        for (const victim of alive) {
          if (victim === attacker || victim.pos !== attacker.pos) continue;
          const contact = attacker.id + ':' + victim.id;
          if (this.duelContacts.has(contact)) {
            contacts.add(contact);
            continue;
          }
          if (!attacker.energy || victim.energy || hitPlayers.has(victim.id)) continue;
          contacts.add(contact);
          hitPlayers.add(victim.id);
          duels.push({attacker:attacker.id, victim:victim.id, fatal:this.remainingLives(victim) === 1});
        }
      }
      this.duelContacts = contacts;
      return duels;
    }
    applyDuels(duels) {
      for (const {attacker, victim, fatal} of duels) {
        this.players.get(attacker).duelPoints += 100;
        const hit = this.players.get(victim);
        hit.duelDamage++;
        // Lock elimination even if a snapshot or refill predates the hit.
        if (fatal) this.retire(victim);
        else if (this.remainingLives(hit)) hit.energy = hitEnergy;
      }
    }
    retire(id) {
      const player = this.players.get(id);
      if (player) {
        player.lives = 0;
        player.energy = 0;
      }
    }
    ranking() {
      return [...this.players.values()].map(p => ({id:p.id, score:this.totalScore(p)}))
        .sort((a,b) => b.score - a.score || a.id - b.id)
        .map((p, i, all) => ({...p, place:1 + all.findIndex(other => other.score === p.score)}));
    }
  }
  Labyrinth.NetworkGame = NetworkGame;
})();

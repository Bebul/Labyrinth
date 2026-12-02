/* One update corresponds to KEY ($6617), up to the following input read. */
(() => {
  const decode = key => Uint8Array.from(atob(labyrinthData[key]), char => char.charCodeAt(0));
  const mapBase = 0x9858;
  const stride = 125;
  const delta = [0, 1, -1, -stride, stride];
  const home = [0xd18f, 0xc665, 0xc0e2, 0xb7b1, 0xb0d9, 0xac77, 0x9f33,
    0x9f95, 0xacaf, 0xb117, 0xb7eb, 0xc148, 0xc683, 0xd1cf];
  const wall = id => id >= 1 && id <= 11;
  function actorGroup(bytes, offset, mark) {
    return Array.from({length: 10}, (_, i) => {
      const p = offset + 5 * i;
      const start = bytes[p] | bytes[p + 1] << 8;
      return {start, pos: start, under: bytes[p + 4], mark};
    });
  }
  function player(pos, lives, groups) {
    return {pos, score: 0, lives, energy: 0, direction: 100, groups, alive: true};
  }

  class Game {
    constructor(duo = false, previousGame) {
      this.duo = duo;
      this.map = decode('map');
      this.beforeMap = decode('beforeMap');
      const a = decode('actors');
      this.players = [player(0xb943, duo ? 255 : 5,
        [...actorGroup(a, 50, 14), ...actorGroup(a, 150, 13)])];
      if (duo) {
        const b = decode('secondActors');
        this.players.push(player(0xb947, 255, [...actorGroup(b, 0, 14), ...actorGroup(b, 50, 13)]));
      }
      // A new solo game still checks the other player's coordinates in RAM.
      // MENU leaves this auxiliary record intact, then PLAY clears its score.
      const lastOpponent = previousGame?.duo
        ? previousGame.players[1 - previousGame.active]
        : previousGame?.shadow;
      this.shadow = player(lastOpponent?.pos ?? 0x9cbe + 43 * stride + 93,
        lastOpponent?.lives ?? 118, []);
      this.shadow.energy = lastOpponent?.energy ?? 0;
      this.shadow.alive = lastOpponent?.alive ?? true;
      this.beeps = 0;
      this.active = duo ? 1 : 0;
      // BODY1 is not reset at PLAY2 until the first context switch.
      const lastArchivedScore = previousGame?.duo && previousGame.finished
        ? 0 : previousGame?.savedScore[0] ?? 2089;
      this.savedScore = [lastArchivedScore, 0];
      this.limit = 6500;
      this.finished = false;
      this.replenish();
      for (const p of this.players) this.put(p.pos, 17);
    }
    get(pos) {
      return pos < mapBase ? this.beforeMap[pos - mapBase + 8] : this.map[pos - mapBase];
    }
    put(pos, value) { this.map[pos - mapBase] = value; }
    replenish() {
      for (let addr = 0x9c40; addr < 0xdac0; addr++) {
        const id = this.get(addr);
        if (!id || id === 13 || id === 14 || id === 16 || id === 17) this.put(addr, 12);
      }
      for (const addr of home) this.put(addr, 15);
    }
    move(input) {
      const p = this.players[this.active];
      const choices = [input, p.direction];
      for (const dir of choices) {
        if (!delta[dir]) continue;
        const next = p.pos + delta[dir];
        const id = this.get(next);
        if (wall(id)) continue;
        if (id === 12) p.score = (p.score + 1) & 65535;
        if (id === 15) p.energy = 70;
        this.put(next, p.energy ? 16 : 17);
        this.put(p.pos, 0);
        p.pos = next;
        p.direction = dir;
        break;
      }
    }
    relocate(actor) {
      this.put(actor.pos, 12);
      const target = this.relocated ? actor.start : 0xbcb0;
      this.relocated = true;
      return target;
    }
    updateActor(actor, p, other) {
      this.put(actor.pos, actor.mark);
      const ax = (actor.pos - 0x9cbe) % stride;
      const ay = Math.floor((actor.pos - 0x9cbe) / stride);
      const px = (p.pos - 0x9cbe) % stride;
      const py = Math.floor((p.pos - 0x9cbe) / stride);
      const dx = Math.sign(px - ax);
      const dy = stride * Math.sign(py - ay);
      for (const step of actor.mark === 14 ? [dy, dx] : [dx, dy]) {
        if (!step) continue;
        let next = actor.pos + step;
        let tile = this.get(next);
        if (wall(tile)) continue;
        if (tile === 13 || tile === 14) {
          next = this.relocate(actor);
          tile = 12;
        }
        this.put(actor.pos, [13, 14].includes(actor.under) ? 12 : actor.under);
        actor.pos = next;
        actor.under = tile;
        break;
      }
      const hit = actor.pos === p.pos ? p : actor.pos === other.pos && other.alive ? other : null;
      if (hit) {
        if (hit.energy) hit.score = (hit.score + 1) & 65535;
        else hit.lives = (hit.lives - 1) & 255;
        if (!hit.energy && !hit.lives) {
          hit.alive = false;
          this.finished = this.players.every(person => !person.alive);
          return false;
        }
        this.beeps++;
        actor.pos = this.relocate(actor);
        actor.under = 12;
        this.put(p.pos, p.energy ? 16 : 17);
      } else {
        this.put(actor.pos, actor.mark);
      }
      return true;
    }
    frame(view) {
      const p = this.players[this.active];
      const other = this.duo ? this.players[1 - this.active] : this.shadow;
      const score = this.duo ? (this.savedScore[0] + this.savedScore[1]) & 65535 : p.score;
      if (score >= this.limit) {
        p.lives = (p.lives + 2) & 255;
        other.lives = (other.lives + 2) & 255;
        this.limit = (this.limit + 6500) & 65535;
        this.replenish();
      }
      if (this.duo) this.savedScore[1 - this.active] = other.score;
      if (this.duo) view?.beforeDuo(this);
      if (!p.alive) return false;
      this.relocated = false;
      for (const actor of p.groups) {
        if (!this.updateActor(actor, p, other)) return false;
      }
      view?.field(this);
      this.put(p.pos, p.energy ? 16 : 17);
      const hadEnergy = p.energy > 0;
      if (hadEnergy) p.energy--;
      view?.hud(this, hadEnergy);
      return true;
    }
    next(input, view) {
      if (this.finished) return;
      if (this.ready) this.move(input);
      this.beeps = 0;
      // The Z80 skips the input read of an eliminated player and immediately
      // switches context again. It still prints their life counter and arrows.
      do {
        if (this.duo) this.active = 1 - this.active;
        this.ready = this.frame(view);
      } while (!this.ready && !this.finished);
    }
    start(view) {
      this.ready = this.frame(view);
    }
  }
  globalThis.Labyrinth = {Game, decode};
})();


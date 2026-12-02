/* One update corresponds to KEY ($6617), up to the following input read. */
(() => {
  const decode = key => Uint8Array.from(atob(labyrinthData[key]), char => char.charCodeAt(0));
  const mapBase = 0x9858;
  const stride = 125;
  const delta = [0, 1, -1, -stride, stride];
  const tile = {empty: 0, point: 12, mouth: 13, figure: 14, heart: 15, powered: 16, player: 17};
  const isEnemy = id => id === tile.mouth || id === tile.figure;
  const coordinateOrigin = 0x9cbe;
  const sharedEnemySpawn = 0xbcb0;
  const scoreInterval = 6500;
  const heartAddresses = [0xd18f, 0xc665, 0xc0e2, 0xb7b1, 0xb0d9, 0xac77, 0x9f33,
    0x9f95, 0xacaf, 0xb117, 0xb7eb, 0xc148, 0xc683, 0xd1cf];
  const isWall = id => id >= 1 && id <= 11;
  function actorGroup(bytes, offset, mark) {
    return Array.from({length: 10}, (_, i) => {
      const p = offset + 5 * i;
      const start = bytes[p] | bytes[p + 1] << 8;
      return {start, pos: start, under: bytes[p + 4], mark};
    });
  }
  function createPlayer(pos, lives, groups) {
    return {pos, score: 0, lives, energy: 0, direction: 100, groups, alive: true};
  }

  class Game {
    constructor(duo = false, previousGame) {
      this.duo = duo;
      this.map = decode('map');
      this.beforeMap = decode('beforeMap');
      const actorData = decode('actors');
      this.players = [createPlayer(0xb943, duo ? 255 : 5,
        [...actorGroup(actorData, 50, tile.figure), ...actorGroup(actorData, 150, tile.mouth)])];
      if (duo) {
        const secondActors = decode('secondActors');
        this.players.push(createPlayer(0xb947, 255, [...actorGroup(secondActors, 0, tile.figure), ...actorGroup(secondActors, 50, tile.mouth)]));
      }
      // A new solo game still checks the other player's coordinates in RAM.
      // MENU leaves this auxiliary record intact, then PLAY clears its score.
      const lastOpponent = previousGame?.duo
        ? previousGame.players[1 - previousGame.active]
        : previousGame?.shadow;
      this.shadow = createPlayer(lastOpponent?.pos ?? coordinateOrigin + 43 * stride + 93,
        lastOpponent?.lives ?? 118, []);
      this.shadow.energy = lastOpponent?.energy ?? 0;
      this.shadow.alive = lastOpponent?.alive ?? true;
      this.beeps = 0;
      this.active = duo ? 1 : 0;
      // BODY1 is not reset at PLAY2 until the first context switch.
      const lastArchivedScore = previousGame?.duo && previousGame.finished
        ? 0 : previousGame?.savedScore[0] ?? 2089;
      this.savedScore = [lastArchivedScore, 0];
      this.limit = scoreInterval;
      this.finished = false;
      this.replenish();
      for (const player of this.players) this.put(player.pos, tile.player);
    }
    get(pos) {
      return pos < mapBase ? this.beforeMap[pos - mapBase + 8] : this.map[pos - mapBase];
    }
    put(pos, value) { this.map[pos - mapBase] = value; }
    replenish() {
      for (let addr = 0x9c40; addr < 0xdac0; addr++) {
        const id = this.get(addr);
        if (id === tile.empty || isEnemy(id) || id === tile.powered || id === tile.player) {
          this.put(addr, tile.point);
        }
      }
      for (const addr of heartAddresses) this.put(addr, tile.heart);
    }
    move(input) {
      const player = this.players[this.active];
      const choices = [input, player.direction];
      for (const dir of choices) {
        if (!delta[dir]) continue;
        const next = player.pos + delta[dir];
        const id = this.get(next);
        if (isWall(id)) continue;
        if (id === tile.point) player.score = (player.score + 1) & 65535;
        if (id === tile.heart) player.energy = 70;
        this.put(next, player.energy ? tile.powered : tile.player);
        this.put(player.pos, tile.empty);
        player.pos = next;
        player.direction = dir;
        break;
      }
    }
    relocate(actor) {
      this.put(actor.pos, tile.point);
      const target = this.relocated ? actor.start : sharedEnemySpawn;
      this.relocated = true;
      return target;
    }
    updateActor(actor, player, other) {
      this.put(actor.pos, actor.mark);
      const ax = (actor.pos - coordinateOrigin) % stride;
      const ay = Math.floor((actor.pos - coordinateOrigin) / stride);
      const px = (player.pos - coordinateOrigin) % stride;
      const py = Math.floor((player.pos - coordinateOrigin) / stride);
      const dx = Math.sign(px - ax);
      const dy = stride * Math.sign(py - ay);
      for (const step of actor.mark === tile.figure ? [dy, dx] : [dx, dy]) {
        if (!step) continue;
        let next = actor.pos + step;
        let destinationTile = this.get(next);
        if (isWall(destinationTile)) continue;
        if (isEnemy(destinationTile)) {
          next = this.relocate(actor);
          destinationTile = tile.point;
        }
        this.put(actor.pos, isEnemy(actor.under) ? tile.point : actor.under);
        actor.pos = next;
        actor.under = destinationTile;
        break;
      }
      let hit = null;
      if (actor.pos === player.pos) hit = player;
      else if (other.alive && actor.pos === other.pos) hit = other;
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
        actor.under = tile.point;
        this.put(player.pos, player.energy ? tile.powered : tile.player);
      } else {
        this.put(actor.pos, actor.mark);
      }
      return true;
    }
    frame(view) {
      const player = this.players[this.active];
      const other = this.duo ? this.players[1 - this.active] : this.shadow;
      const score = this.duo ? (this.savedScore[0] + this.savedScore[1]) & 65535 : player.score;
      if (score >= this.limit) {
        player.lives = (player.lives + 2) & 255;
        other.lives = (other.lives + 2) & 255;
        this.limit = (this.limit + scoreInterval) & 65535;
        this.replenish();
      }
      if (this.duo) this.savedScore[1 - this.active] = other.score;
      if (this.duo) view?.beforeDuo(this);
      if (!player.alive) return false;
      this.relocated = false;
      for (const actor of player.groups) {
        if (!this.updateActor(actor, player, other)) return false;
      }
      view?.field(this);
      this.put(player.pos, player.energy ? tile.powered : tile.player);
      const hadEnergy = player.energy > 0;
      if (hadEnergy) player.energy--;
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


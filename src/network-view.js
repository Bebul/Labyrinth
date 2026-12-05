(() => {
  const otherColours = ['#61ed77', '#97b6ff', '#75f4ff'];
  const ownInk = '#000000';
  function playerColours(ids, local) {
    let other = 0;
    return new Map(Array.from(ids, id => [id, id === local ? '#e9eee5' : otherColours[other++]]));
  }
  const stride = 125;
  const viewStart = (pos, size) => pos - Math.floor(size / 2) * (stride + 1);
  const atlas = Labyrinth.decode('tiles');
  function terrainSheet() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(128,128);
    for (let id = 0; id < 256; id++) {
      const offset = 9 * id;
      const attr = atlas[offset+8];
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const on = (atlas[offset+row] & (128 >> col)) !== 0;
        const colour = on ? attr & 7 : (attr >> 3) & 7;
        const level = attr & 64 ? 255 : 205;
        const i = ((8 * (id >> 4) + row) * 128 + (id % 16) * 8 + col) * 4;
        image.data.set([colour & 2 ? level : 0, colour & 4 ? level : 0, colour & 1 ? level : 0, 255], i);
      }
    }
    ctx.putImageData(image,0,0);
    return canvas;
  }
  function playerSheet(ink) {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 8;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = ink;
    for (let tile = 0; tile < 2; tile++) {
      const offset = (16 + tile) * 9;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        if (atlas[offset + y] & (128 >> x)) ctx.fillRect(tile * 8 + x, y, 1, 1);
      }
    }
    return canvas;
  }
  let terrain, sprites;
  class NetworkView {
    constructor(container, game, names) {
      this.names = names;
      this.container = container;
      this.game = game;
      terrain ??= terrainSheet();
      sprites ??= new Map([ownInk, ...otherColours].map(ink => [ink, playerSheet(ink)]));
      const colours = playerColours(game.players.keys(), game.local);
      this.playerSprites = new Map(Array.from(colours, ([id, colour]) =>
        [id, sprites.get(id === game.local ? ownInk : colour)]));
      container.replaceChildren();
      const others = document.createElement('div');
      others.className = 'net-others';
      container.dataset.others = game.players.size - 1;
      this.cards = new Map();
      for (const id of game.players.keys()) {
        const mine = id === game.local, size = mine ? 19 : 13;
        const card = document.createElement('figure');
        card.style.setProperty('--player-colour', colours.get(id));
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size * 8;
        canvas.setAttribute('aria-label', 'Bludiště hráče ' + names[id]);
        const label = document.createElement('figcaption');
        card.append(canvas, label);
        (mine ? container : others).append(card);
        this.cards.set(id, {card, label, ctx:canvas.getContext('2d'), size});
      }
      container.append(others);
      this.paint();
    }
    paint() {
      const game = this.game;
      const playersByPosition = new Map();
      for (const p of game.players.values()) if (game.remainingLives(p)) playersByPosition.set(p.pos, p);
      const mainSize = this.cards.get(game.local).size;
      const mainTop = viewStart(game.players.get(game.local).pos, mainSize);
      for (const [id, {card,label,ctx,size}] of this.cards) {
        const p = game.players.get(id);
        const lives = game.remainingLives(p);
        const title = this.names[id] + (id === game.local ? ' · ty' : '') + ' · ' + game.totalScore(p) +
          ' b. · ' + (lives ? '♥ ' + lives : 'vyřazen') + (lives && p.energy ? ' · ⚡ ' + p.energy : '');
        if (label.textContent !== title) label.textContent = title;
        card.classList.toggle('out', !lives);
        const offset = p.pos - mainTop;
        card.classList.toggle('in-view', id !== game.local && lives > 0 &&
          offset >= 0 && offset < mainSize * stride && offset % stride < mainSize);
        const enemies = new Map();
        if (lives) game.enemyPositions(id).forEach((pos, index) => {
          enemies.set(pos, game.actors[index].mark);
        });
        const top = viewStart(p.pos, size);
        for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
          const pos = top + y * stride + x;
          const player = pos === p.pos && lives ? p : playersByPosition.get(pos);
          const enemy = player ? undefined : enemies.get(pos);
          const tile = enemy ?? game.get(pos);
          ctx.drawImage(terrain, tile % 16 * 8, (tile >> 4) * 8, 8, 8, x * 8, y * 8, 8, 8);
          if (player) {
            ctx.drawImage(this.playerSprites.get(player.id), player.energy ? 0 : 8, 0,
              8, 8, x * 8, y * 8, 8, 8);
          }
        }
      }
    }
  }
  Labyrinth.playerColours = playerColours;
  Labyrinth.NetworkView = NetworkView;
})();

(() => {
  // Spectrum yellow, cyan, magenta and green on blue paper.
  const inks = [6, 5, 3, 4];
  const colours = ['#ffff00','#00ffff','#ff00ff','#00ff00'];
  const atlas = Labyrinth.decode('tiles');
  function sheet(ink) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(128,128);
    for (let id = 0; id < 256; id++) {
      const offset = 9 * id;
      const attr = atlas[offset+8];
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const on = (atlas[offset+row] & (128 >> col)) !== 0;
        let colour = on ? attr & 7 : (attr >> 3) & 7;
        if (ink !== undefined && (id === 16 || id === 17)) {
          colour = on ? ink : 1;
        }
        const level = ink !== undefined || attr & 64 ? 255 : 205;
        const i = ((8 * (id >> 4) + row) * 128 + (id % 16) * 8 + col) * 4;
        image.data.set([colour & 2 ? level : 0, colour & 4 ? level : 0, colour & 1 ? level : 0, 255], i);
      }
    }
    ctx.putImageData(image,0,0);
    return canvas;
  }
  let sheets;
  class NetworkView {
    constructor(container, game, names) {
      this.names = names;
      this.container = container;
      this.game = game;
      sheets ??= [sheet(), ...inks.map(sheet)];
      container.replaceChildren();
      const others = document.createElement('div');
      others.className = 'net-others';
      container.dataset.others = game.players.size - 1;
      this.cards = new Map();
      for (const id of game.players.keys()) {
        const mine = id === game.local, size = mine ? 19 : 13;
        const card = document.createElement('figure');
        card.style.setProperty('--player-colour', colours[id]);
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
      for (const p of game.players.values()) if (p.lives) playersByPosition.set(p.pos, p);
      for (const [id, {card,label,ctx,size}] of this.cards) {
        const p = game.players.get(id);
        const title = this.names[id] + (id === game.local ? ' · ty' : '') + ' · ' + p.score +
          ' b. · ' + (p.lives ? '♥ ' + p.lives : 'vyřazen') + (p.energy ? ' · ⚡ ' + p.energy : '');
        if (label.textContent !== title) label.textContent = title;
        card.classList.toggle('out', !p.lives);
        const enemies = new Map();
        if (p.lives) game.enemyPositions(id).forEach((pos, index) => {
          enemies.set(pos, game.actors[index].mark);
        });
        const top = p.pos - Math.floor(size/2) * 126;
        for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
          const pos = top + y*125 + x;
          const player = pos === p.pos && p.lives ? p : playersByPosition.get(pos);
          const tile = player ? (player.energy ? 16 : 17) : enemies.get(pos) ?? game.get(pos);
          const palette = player ? player.id+1 : 0;
          ctx.drawImage(sheets[palette], tile%16*8, (tile>>4)*8, 8,8, x*8,y*8,8,8);
        }
      }
    }
  }
  Labyrinth.playerColours = colours;
  Labyrinth.NetworkView = NetworkView;
})();

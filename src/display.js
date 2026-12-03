(() => {
  const tiles = Labyrinth.decode('tiles');
  const font = Labyrinth.decode('font');
  const rowOffset = y => ((y & 192) << 5) + ((y & 7) << 8) + ((y & 56) << 2);

  class Display {
    constructor(screen) {
      this.bytes = Labyrinth.decode(screen);
    }
    glyph(x, y, source, start, attr) {
      for (let i = 0; i < 8; i++) this.bytes[rowOffset(y * 8 + i) + x] = source[start + i];
      this.bytes[6144 + y * 32 + x] = attr;
    }
    text(x, y, string, attr = 79) {
      for (const char of String(string)) {
        this.glyph(x++, y, font, (char.charCodeAt(0) - 32) * 8, attr);
      }
    }
    field(game) {
      const duo = game.duo;
      const n = duo ? 13 : 19;
      const middle = (n - 1) / 2;
      const x = duo ? game.active * 19 : 1;
      const y = duo ? 0 : 1;
      const top = game.players[game.active].pos - middle * 126;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const index = game.get(top + r * 125 + c) * 9;
          this.glyph(x + c, y + r, tiles, index, tiles[index + 8]);
        }
      }
    }
    beforeDuo(game) {
      const [left, right] = game.players;
      // JEJAKE draws before the context switch and reads the other archived score.
      const leftLeads = game.active ? left.score >= game.savedScore[1] : game.savedScore[0] > right.score;
      const leftAttr = leftLeads ? 109 : 9;
      const rightAttr = leftLeads ? 9 : 109;
      for (const addr of [0x586e,0x588f,0x58b0,0x58d1,0x58f0,0x590f,0x592e]) this.bytes[addr - 0x4000] = leftAttr;
      for (const addr of [0x5871,0x5890,0x58af,0x58ce,0x58ef,0x5910,0x5931]) this.bytes[addr - 0x4000] = rightAttr;
      this.text(8 + 19 * game.active, 14, game.players[game.active].lives + ' ');
    }
    hud(game, hadEnergy) {
      const p = game.players[game.active];
      const x = game.duo ? 8 + game.active * 19 : 25;
      this.text(x, game.duo ? 15 : 21, p.score);
      if (hadEnergy) this.text(game.duo ? x : 8, game.duo ? 16 : 21, p.energy + ' ');
      if (!game.duo) this.text(18, 21, p.lives);
    }
    large(char, x, y, attr) {
      const start = (char.charCodeAt(0) - 32) * 8;
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
          if (font[start + row] & (128 >> col)) this.bytes[6144 + (y + row) * 32 + x + col] = attr;
        }
      }
    }
    paint(ctx, flash = false) {
      const image = ctx.createImageData(256, 192);
      const rgba = image.data;
      for (let y = 0; y < 192; y++) {
        for (let col = 0; col < 32; col++) {
          const attr = this.bytes[6144 + (y >> 3) * 32 + col];
          const bits = this.bytes[rowOffset(y) + col] ^ (flash && (attr & 128) ? 255 : 0);
          const level = attr & 64 ? 255 : 205;
          for (let bit = 0; bit < 8; bit++) {
            const color = bits & (128 >> bit) ? attr & 7 : (attr >> 3) & 7;
            const i = (256 * y + col * 8 + bit) * 4;
            rgba[i] = color & 2 ? level : 0;
            rgba[i+1] = color & 4 ? level : 0;
            rgba[i+2] = color & 1 ? level : 0;
            rgba[i+3] = 255;
          }
        }
      }
      ctx.putImageData(image, 0, 0);
    }
  }
  Labyrinth.Display = Display;
})();


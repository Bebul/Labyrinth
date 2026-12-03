// The keyboard matrix and SAVE layout of LABYR98.Z80.
(() => {
  const rows = [
    ['ShiftLeft', 'KeyZ', 'KeyX', 'KeyC', 'KeyV'],
    ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG'],
    ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT'],
    ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'],
    ['Digit0', 'Digit9', 'Digit8', 'Digit7', 'Digit6'],
    ['KeyP', 'KeyO', 'KeyI', 'KeyU', 'KeyY'],
    ['Enter', 'KeyL', 'KeyK', 'KeyJ', 'KeyH'],
    ['Space', 'ShiftRight', 'KeyM', 'KeyN', 'KeyB']
  ];
  const specialGlyphs = {ShiftLeft: 0x90, Space: 0x91, ShiftRight: 0x92, Enter: 0x93};
  function spectrumKey(code) {
    for (const [row, keys] of rows.entries()) {
      const column = keys.indexOf(code);
      if (column >= 0) {
        return {scan: 39 - row - column * 8, glyph: specialGlyphs[code] ?? code.charCodeAt(code.length - 1)};
      }
    }
    return null;
  }

  const programStart = 0x5da4;
  const originalBlock = encoded => Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  function applyMenuSettings(program, records, keys, joystick) {
    records.forEach(([score, name], rank) => {
      const scoreAddress = 0x5dc7 + (4 - rank) * 2 - programStart;
      program[scoreAddress] = score & 255;
      program[scoreAddress + 1] = score >> 8;
      const nameAddress = 0x6004 + rank * 28 - programStart;
      const label = name.padEnd(12, ' ');
      for (let i = 0; i < 12; i++) program[nameAddress + i] = label.charCodeAt(i);
    });
    const scanAddresses = [0x6686, 0x6681, 0x668b, 0x6690, 0x667c];
    keys.forEach((code, index) => {
      const {scan, glyph} = spectrumKey(code);
      program[scanAddresses[index] - programStart] = scan;
      program[0x6019 + index * 28 - programStart] = glyph;
    });
    program.set(joystick ? [0xc3, 0x36, 0x72] : [0xcd, 0x8e, 0x02], 0x6677 - programStart);
  }

  function createTape(records, keys, joystick) {
    const blocks = labyrinthTapeBlocks.map(originalBlock);
    applyMenuSettings(blocks[4], records, keys, joystick);
    blocks.push(Labyrinth.decode('tiles'), Labyrinth.decode('map'));
    const length = blocks.reduce((total, block) => total + block.length + 4, 0);
    const tape = new Uint8Array(length);
    let offset = 0;
    blocks.forEach((block, index) => {
      const size = block.length + 2;
      tape[offset++] = size & 255;
      tape[offset++] = size >> 8;
      const flag = index === 0 || index === 2 ? 0 : 255;
      tape[offset++] = flag;
      tape.set(block, offset);
      offset += block.length;
      let checksum = flag;
      for (const byte of block) checksum ^= byte;
      tape[offset++] = checksum;
    });
    return tape;
  }

  // REDEF displays the four non-printing Spectrum keys using its own UDG bank.
  const program = originalBlock(labyrinthTapeBlocks[4]);
  const keyGlyphs = program.slice(0x6b46 - programStart, 0x6b46 + 32 - programStart);
  Object.assign(Labyrinth, {createTape, spectrumKey, keyGlyphs});
})();

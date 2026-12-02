const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const test = require('node:test');
require('../src/original.js');
require('../src/game.js');
require('../src/tape-data.js');
require('../src/tape.js');

const reference = require('../analysis/tape.json');
const hash = data => createHash('sha256').update(data).digest('hex');
const records = [[2089,'HONZAA'], [1500,'JAKUB SIMEK'], [500,'GARGAMEL'], [150,'SMOULA'], [100,'BOB A BOBEK']];
const keys = ['KeyO', 'KeyP', 'KeyQ', 'KeyA', 'KeyR'];

function readBlocks(tape) {
  const blocks = [];
  let offset = 0;
  while (offset < tape.length) {
    const length = tape[offset] + 256 * tape[offset + 1];
    const block = tape.slice(offset + 2, offset + 2 + length);
    assert.equal(block.length, length);
    assert.equal(block.reduce((xor, byte) => xor ^ byte, 0), 0);
    blocks.push(block);
    offset += 2 + length;
  }
  return blocks;
}

test('all seven TAP blocks match the bytes sent by Spectrum SA-BYTES', () => {
  const tape = Labyrinth.createTape(records, keys, false);
  const blocks = readBlocks(tape);
  assert.deepEqual(blocks.map(hash), reference.blocks.map(block => block.hash));
  assert.equal(hash(tape), reference.hash);
});

test('SAVE includes new records, redefined controls and joystick selection', () => {
  const ranking = [[7000,'VITEZ'], ...records.slice(0, 4)];
  const tape = Labyrinth.createTape(ranking, ['KeyZ','KeyX','ShiftLeft','ShiftRight','Space'], true);
  const program = readBlocks(tape)[4].slice(1, -1);
  const byte = address => program[address - 0x5da4];
  assert.equal(byte(0x5dcf) + 256 * byte(0x5dd0), 7000);
  assert.equal(Buffer.from(program.slice(0x6004-0x5da4, 0x6010-0x5da4)).toString(), 'VITEZ       ');
  assert.deepEqual([0x6686, 0x6681, 0x668b, 0x6690, 0x667c].map(byte), [31,23,39,24,32]);
  assert.deepEqual([0x6019, 0x6035, 0x6051, 0x606d, 0x6089].map(byte), [90,88,144,146,145]);
  assert.deepEqual([0x6677,0x6678,0x6679].map(byte), [0xc3,0x36,0x72]);
  assert.equal(hash(Labyrinth.createTape(records, keys, false)), reference.hash);
});

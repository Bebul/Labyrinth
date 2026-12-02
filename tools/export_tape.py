"""Capture all seven blocks written by the original S command (SkoolKit 10.0)."""
from base64 import b64encode
from hashlib import sha256
import json

from skoolkit import CSimulator
from skoolkit.simulator import Simulator
from skoolkit.simutils import A, D, E, IXh, IXl, L, from_snapshot
from skoolkit.snapshot import Snapshot
from reference import ROOT, SNAPSHOT


class Keyboard:
    saving = False

    def read_port(self, registers, port):
        if not self.saving and port == 0xFDFE:
            return 0xFD  # S
        return 0xFF


def main():
    sim = from_snapshot(CSimulator or Simulator, Snapshot.get(str(SNAPSHOT)))
    keys = Keyboard()
    sim.set_tracer(keys)
    sim.run(stop=0x737D, interrupts=True)
    keys.saving = True
    tape = bytearray()
    blocks = []
    sources = []
    for _ in range(7):
        sim.run(stop=0x04C6, interrupts=True)
        regs = sim.registers
        address = regs[IXh] * 256 + regs[IXl]
        length = regs[D] * 256 + regs[E]
        flag = regs[A]
        # SA-BYTES loads L before shifting out each byte at $0525.
        # $0507 is reached for the flag, all payload bytes and the XOR checksum.
        block = bytearray()
        for _ in range(length + 2):
            sim.run(stop=0x0507)
            block.append(regs[L])
        assert block[0] == flag
        assert block[1:-1] == bytes(sim.memory[address:address + length])
        tape.extend(len(block).to_bytes(2, 'little'))
        tape.extend(block)
        blocks.append(dict(address=address, flag=flag, length=length, hash=sha256(block).hexdigest()))
        if address not in (0x7FB9, 0x9858):
            sources.append(b64encode(block[1:-1]).decode())
    sim.run(stop=0x5F30, interrupts=True)
    js = '// Five SAVE blocks. The last two use the tile bank and map in original.js.\n'
    js += 'globalThis.labyrinthTapeBlocks = ' + json.dumps(sources, indent=2) + ';\n'
    (ROOT / 'src/tape-data.js').write_text(js, encoding='utf-8')
    expected = dict(hash=sha256(tape).hexdigest(), bytes=len(tape), blocks=blocks)
    (ROOT / 'analysis/tape.json').write_text(json.dumps(expected, indent=2) + '\n', encoding='utf-8')
    print(len(tape), 'bytes', expected['hash'])


if __name__ == '__main__':
    main()

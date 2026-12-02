"""Replay LABYR98 using the 48K ROM supplied by SkoolKit 10.0."""
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
import json

from skoolkit.simulator import Simulator
from skoolkit.simutils import from_snapshot, IFF, PC, T
from skoolkit.snapshot import Snapshot

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / 'analysis/LABYR98.Z80'


class Machine:
    def __init__(self):
        self.sim = from_snapshot(Simulator, Snapshot.get(str(SNAPSHOT)))
        self.mem = self.sim.memory
        self.reg = self.sim.registers
        self.key = None
        self.sim.set_tracer(self)

    def read_port(self, registers, port):
        if self.key and port & 255 == 254 and not (port >> 8 & self.key[0]):
            return 255 ^ self.key[1]
        return 0 if port & 255 == 31 else 255

    def until(self, stop, limit=4000000):
        stops = {stop} if isinstance(stop, int) else stop
        for _ in range(limit):
            pc = self.reg[PC]
            self.sim.opcodes[self.mem[pc]]()
            if self.reg[IFF] and self.reg[T] % 69888 < 32:
                self.sim.accept_interrupt(self.reg, self.mem, pc)
            if self.reg[PC] in stops:
                return self.reg[PC]
        raise RuntimeError(f'PC {self.reg[PC]:04X} while waiting for {stops}')

    def word(self, address):
        return self.mem[address] | self.mem[address + 1] << 8

    def screen(self):
        return b64encode(bytes(self.mem[0x4000:0x5B00])).decode()

    def state(self):
        return dict(position=self.word(0x6DB5), score=self.word(0x6DB9),
                    lives=self.mem[0x6DBD], energy=self.word(0x6DB3),
                    direction=self.mem[0x6DC2],
                    mapHash=sha256(bytes(self.mem[0x9858:0xDB3D])).hexdigest(),
                    screenHash=sha256(bytes(self.mem[0x4000:0x5B00])).hexdigest())


def left_edge(y):
    """Run the original solo renderer with the player in the left corridor."""
    machine = Machine()
    machine.key = (8, 1)
    machine.until(0x6564)
    machine.key = None
    machine.until(0x6617)
    pos = 0x9CBE + y * 125
    top = pos - 9 * 126
    assert machine.mem[pos] == 12
    machine.mem[0xB943] = 0
    machine.mem[pos] = 17
    for addr, value in ((0x6DB5,pos),(0x6DB7,pos),(0x6DBB,y*256),(0x6DBE,top),(0x6DC0,top)):
        machine.mem[addr:addr+2] = list(value.to_bytes(2, 'little'))
    machine.until(0x6677)
    return machine


def main():
    machine = Machine()
    m = machine.mem
    raw = lambda a, b: b64encode(bytes(m[a:b])).decode()
    data = dict(menu=machine.screen(), tiles=raw(0x7FB9, 0x88B9), beforeMap=raw(0x9850, 0x9858),
                map=raw(0x9858, 0xDB3D), actors=raw(0x6A5D, 0x6B29),
                font=raw(0x3D00, 0x4000), tune=raw(0x7289, 0x7379))
    machine.key = (8, 1)  # 1 on the Spectrum keyboard
    machine.until(0x6564)
    machine.key = None
    machine.until(0x6617)
    data['solo'] = machine.screen()
    keys = {'p': (32, 1), 'o': (32, 2), 'a': (2, 1), 'q': (4, 1), '.': None}
    route = 'pp..aao.qqop....'
    states = []
    machine.until(0x6677)
    states.append(machine.state())
    for key in route:
        machine.key = keys[key]
        machine.until(0x6677)
        states.append(machine.state())
    second = Machine()
    second.key = (8, 2)
    second.until(0x6B92)
    data['controls'] = second.screen()
    second.until(0x6C17)
    second.key = None
    second.until(0x6617)
    data['duo'] = second.screen()
    data['secondActors'] = b64encode(bytes(m[0x6E29:0x6E5B] + m[0x6E8D:0x6EBF])).decode()
    # Keys for preset 2, alternately on the right and left half-step.
    duo_keys = [{'l': (1, 2), 'r': (1, 4), 'u': (4, 1), 'd': (2, 1)},
                {'l': (64, 1), 'r': (32, 1), 'u': (64, 4), 'd': (64, 2)}]
    duo_route = 'rlrudduullrr..rd'
    second.until(0x6D96)
    duo_states = [second.state()]
    for key in duo_route:
        side = 1 if second.mem[0x6DE9] == 1 else 0
        second.key = duo_keys[side].get(key)
        second.until(0x6D96)
        duo_states.append(second.state())
    death = Machine()
    death.key = (8, 1)
    death.until(0x6564)
    death.key = None
    death.until(0x6677)
    death_route = 'oooqqqooooaappaaaoppaaaoaappppppp'
    death_states = []
    for key in death_route:
        death.key = keys[key]
        stop = death.until({0x6677, 0x7085})
        death_states.append(death.state())
    assert stop == 0x7085 and death_states[-1]['score'] == 29
    edges = []
    for y in (58, 0):
        edge = left_edge(y)
        edges.append(dict(pos=edge.word(0x6DB5), state=edge.state()))
    (ROOT / 'analysis/edges.json').write_text(json.dumps(edges, indent=2) + '\n', encoding='utf-8')
    data['frameColours'] = list(m[0x61D2:0x61DC])
    (ROOT / 'src/original.js').write_text('globalThis.labyrinthData = ' + json.dumps(data, indent=2) + ';\n', encoding='utf-8')
    path = ROOT / 'analysis/route.json'
    path.write_text(json.dumps(dict(route=route, states=states), indent=2) + '\n', encoding='utf-8')
    for name, inputs, observations in (('duo', duo_route, duo_states), ('death', death_route, death_states)):
        (path.parent / (name + '.json')).write_text(
            json.dumps(dict(route=inputs, states=observations), indent=2) + '\n', encoding='utf-8')
    print('Solo and duo start, route', route, 'final state', states[-1])


if __name__ == '__main__':
    main()


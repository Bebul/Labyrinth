"""Hash the pictures actually shown during the Z80 countdown and GAMEOVER."""
from hashlib import sha256
import json
from reference import Machine, ROOT


def pixel_hash(memory):
    rgba = bytearray()
    for y in range(192):
        row = 0x4000 + ((y & 192) << 5) + ((y & 7) << 8) + ((y & 56) << 2)
        for col in range(32):
            attr = memory[0x5800 + y // 8 * 32 + col]
            level = 255 if attr & 64 else 205
            for shift in range(7, -1, -1):
                c = attr & 7 if memory[row + col] & 1 << shift else attr >> 3 & 7
                rgba.extend((level if c & 2 else 0, level if c & 4 else 0, level if c & 1 else 0, 255))
    return sha256(rgba).hexdigest()


def main():
    route = json.loads((ROOT / 'analysis/death.json').read_text())['route']
    machine = Machine()
    machine.key = (8, 1)
    machine.until(0x6564)
    machine.key = None
    countdown = []
    for _ in range(4):
        machine.until(0x67B1)
        countdown.append(pixel_hash(machine.mem))
    machine.until(0x6677)
    keys = {'o': (32, 2), 'p': (32, 1), 'q': (4, 1), 'a': (2, 1)}
    for char in route:
        machine.key = keys[char]
        stop = machine.until({0x6677, 0x7085})
    assert stop == 0x7085
    gameover = []
    for _ in range(8):
        machine.until(0x70E3)
        gameover.append(pixel_hash(machine.mem))
    result = dict(countdown=countdown, gameover=gameover)
    (ROOT / 'analysis/scenes.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()


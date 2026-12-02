"""Small Z80 reference traces for a heart, late-game replenishment and elimination."""
from hashlib import sha256
import json
from reference import Machine, ROOT

SOLO_KEYS = {'.': None, 'o': (32, 2), 'p': (32, 1), 'q': (4, 1), 'a': (2, 1)}
DUO_KEYS = [
    {'l': (1, 2), 'r': (1, 4), 'u': (4, 1), 'd': (2, 1)},
    {'l': (64, 1), 'r': (32, 1), 'u': (64, 4), 'd': (64, 2)},
]
ELIMINATION_ROUTE = (
    'lllllllllllllllllllllllllllllllllllllllllllllllllllllll.uuld.drldlulld'
    'ur.u.rrlrrudlululrrlrlr.l..dddrdll.lrr..uudd..rulrdldluuuurrud.lrrldul'
    '.lu.lddlurlrll.rdudlr.rluuru.lr.r..ru.lrrdddl..r.lrudruurdldu.lur.d.rd'
    'durulrr.dll...uu.ddddlrrlududddullll.uulr.drdulruururlldldldlduld.'
)
HEART_ROUTE = ('oooqqqooooqqqqooqqoqqqooqqqqqooqqqqoooooooqoooooqqqq'
               'pppppppaaaaapppppppaapppaaoaaappapppqaaaaaaooaaaaqqqooaaoaaoopppaaaap')


def word(machine, address, value):
    machine.mem[address:address + 2] = list(value.to_bytes(2, 'little'))


def start(duo):
    machine = Machine()
    machine.key = (8, 2 if duo else 1)
    if duo:
        machine.until(0x6B92)
        machine.until(0x6C17)
    else:
        machine.until(0x6564)
    machine.key = None
    machine.until(0x6D96 if duo else 0x6677)
    return machine


def observe(machine, pc):
    # GOVER has already selected the final (archived) score on entry to ELFINE.
    return dict(player=machine.state(), limit=machine.word(0x6DB1),
                right=machine.mem[0x5DD2] == 2 and machine.mem[0x6DE9] == 1,
                over=pc == 0x7085)


def capture(machine, route, duo=False):
    key_pc = 0x6D96 if duo else 0x6677
    trace = sha256()
    checkpoints = {}
    played = ''
    for key in route:
        side = 1 if machine.mem[0x6DE9] == 1 else 0
        machine.key = DUO_KEYS[side].get(key) if duo else SOLO_KEYS[key]
        pc = machine.until({key_pc, 0x7085})
        state = observe(machine, pc)
        trace.update(json.dumps(state, separators=(',', ':')).encode() + b'\n')
        played += key
        if len(played) in (1, 25, 52, 70) or len(played) == len(route) or pc == 0x7085:
            checkpoints[len(played)] = state
        if pc == 0x7085:
            break
    return dict(route=played, checkpoints=checkpoints, trace=trace.hexdigest())


def main():
    heart = capture(start(False), HEART_ROUTE)
    assert heart['checkpoints'][52]['player']['energy'] == 69
    assert heart['checkpoints'][len(HEART_ROUTE)]['player']['energy'] == 0

    limit = start(False)
    word(limit, 0x6DB9, 6500)
    threshold = capture(limit, '...')

    duo_limit = start(True)
    word(duo_limit, 0x6DCB, 3500)
    word(duo_limit, 0x6DDD, 3000)
    duo_threshold = capture(duo_limit, '....', True)

    last_life = start(True)
    # Both effective life counters are one at this input boundary.
    last_life.mem[0x6DBD] = last_life.mem[0x6DF0] = 1
    elimination = capture(last_life, ELIMINATION_ROUTE, True)
    assert elimination['checkpoints'][len(ELIMINATION_ROUTE)]['over']
    restart = start(True)
    restart.key = (4, 8)  # R from the first two-player input read
    restart.until(0x5E0D)
    restart.key = None
    restart.until(0x5F30)
    restart.key = (8, 1)
    restart.until(0x6564)
    restart.key = None
    restart.until(0x6677)
    next_game = capture(restart, 'oo....oo....qq..oo..pp..pp..qqpp......oo....qq..aaqq..oo........'
                                 'oooo........pp..oooo..qq....ooqq....ppaapp..ppoooo....qqaaoo......qqppaa..oo')
    results = dict(restart=next_game, heart=heart, threshold=threshold, duoThreshold=duo_threshold, elimination=elimination)
    (ROOT / 'analysis/campaign-checks.json').write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()


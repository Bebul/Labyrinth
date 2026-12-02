"""Render the tile bank and the contiguous map directly from the snapshot."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from skoolkit.snapshot import Snapshot
from reference import left_edge

ROOT = Path(__file__).resolve().parents[1]
ram = bytes(Snapshot.get(str(ROOT / 'analysis/LABYR98.Z80')).ram())
world = ram[0x9858-0x4000:0xDB3D-0x4000]
bank = ram[0x7FB9-0x4000:0x88B9-0x4000]


def font(size, bold=False):
    for name in (('segoeuib.ttf', 'DejaVuSans-Bold.ttf') if bold else ('segoeui.ttf', 'DejaVuSans.ttf')):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


def colour(index, bright):
    level = 255 if bright else 205
    return tuple(level if index & bit else 0 for bit in (2, 4, 1))


def tile(number):
    data = bank[number * 9:number * 9 + 9]
    attr = data[8]
    colors = [colour(index, attr & 64) for index in (attr >> 3 & 7, attr & 7)]
    im = Image.new('RGB', (8, 8))
    im.putdata([colors[(row >> shift) & 1] for row in data[:8] for shift in range(7, -1, -1)])
    return im


tiles = [tile(n) for n in range(256)]
canvas = Image.new('RGB', (1120, 1300), '#141a21')
draw = ImageDraw.Draw(canvas)
draw.text((36, 20), 'Labyrint', font=font(43, True), fill='#ffffff')
draw.text((37, 82), 'Atlas 256 dlaždic   /   $7FB9–$88B8   /   8 × 8 pixelů + barevný atribut', font=font(21), fill='#b9ccda')
for i, graphic in enumerate(tiles):
    x, y = 40 + (i % 16) * 66, 138 + (i // 16) * 57
    canvas.paste(graphic.resize((32, 32), Image.Resampling.NEAREST), (x, y))
    draw.text((x, y + 32), f'${i:02X}', font=font(14), fill='#c4d2df')

draw.line((36, 1060, 1084, 1060), fill='#405264')
draw.text((36, 1072), 'Složené motivy na okraji bludiště', font=font(24, True), fill='white')
for col, (start, width, height) in enumerate([(20,4,5),(40,5,6),(70,4,5),(90,8,7),(146,4,6),(170,6,7),(212,6,7)]):
    # The map may cross a storage-row boundary in the middle of a motif.
    assert any(all(world[p+y*125:p+y*125+width] == bytes(range(start+y*width, start+(y+1)*width))
                   for y in range(height)) for p,v in enumerate(world) if v == start)
    x = 36 + col * 152
    for y in range(height):
        for dx in range(width):
            canvas.paste(tiles[start+y*width+dx].resize((16,16), Image.Resampling.NEAREST), (x+dx*16,1125+y*16))
    draw.text((x, 1253), f'${start:02X}–${start+width*height-1:02X}', font=font(17), fill='#c4d2df')
canvas.save(ROOT / 'analysis/atlas.png')
# The solo camera reaches eight columns beyond each outer wall. On the left it
# reads the preceding storage row; even the first eight pre-map bytes are visible.
field = Image.new('RGB', (125*8,137*8))
for y in range(137):
    for x in range(125):
        address = 0x9858 + y*125 + x - 8
        field.paste(tiles[ram[address-0x4000]], (x*8, y*8))
field.save(ROOT / 'analysis/mapa.png')

# A separate witness: place the player next to the left wall, then let the
# original game update its actors and draw the viewport with its own Z80 code.
machine = left_edge(58)
frame = Image.new('RGB', (152,152))
for y in range(152):
    py = y+8
    row = ((py & 192)<<5) + ((py & 7)<<8) + ((py & 56)<<2)
    for x in range(152):
        px = x+8
        bits = machine.mem[0x4000+row+px//8]
        attr = machine.mem[0x5800+(py//8)*32+px//8]
        ink = attr & 7 if bits & (128 >> (px%8)) else (attr>>3)&7
        frame.putpixel((x,y),colour(ink,attr&64))
left_strip = field.crop((0,58*8,64,(58+19)*8))
assert frame.crop((0,0,64,152)).tobytes() == left_strip.tobytes()
frame.resize((456,456), Image.Resampling.NEAREST).save(ROOT / 'analysis/levy-okraj.png')


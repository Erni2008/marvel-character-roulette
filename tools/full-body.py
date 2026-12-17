"""Lists hero arts that are probably not full-length: opaque pixels running off the bottom edge
(hard cut) or a wide band of semi-transparent pixels at the bottom of the figure (legs faded out).
Soft ground shadows also show up in the second check, so look at each candidate by eye before
adding it to src/domain/fullBody.ts.  Usage: python3 tools/full-body.py"""
import glob, os
from PIL import Image
os.chdir(os.path.join(os.path.dirname(__file__), '..', 'public', 'characters'))
for f in sorted(glob.glob('*.webp')):
    a = Image.open(f).convert('RGBA').getchannel('A')
    W, H = a.size
    row = a.crop((0, H - 3, W, H)).tobytes()
    cut = sum(1 for v in row if v > 128) / len(row)
    fade = 0.0
    bb = a.point(lambda v: 255 if v > 10 else 0).getbbox()
    if bb:
        for k in range(4, 40, 4):
            r = a.crop((0, bb[3] - k, W, bb[3] - k + 1)).tobytes()
            tot = sum(1 for v in r if v > 10)
            if tot > W * 0.25:
                fade = max(fade, sum(1 for v in r if 10 < v < 200) / tot)
    if cut > 0.1 or fade > 0.5:
        print(f'{f[:-5]:28s} hard cut {cut:.2f}  feathered {fade:.2f}')

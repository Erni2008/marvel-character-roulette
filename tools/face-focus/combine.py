"""Merge Vision results with a silhouette fallback and draw review sheets."""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

chars = Path(sys.argv[1])
here = Path(__file__).parent
vision = {r['file']: r for r in map(json.loads, open(here / 'vision.jsonl'))}
overrides = json.loads((here / 'overrides.json').read_text()) if (here / 'overrides.json').exists() else {}


def silhouette_head(im):
    """Head guess from the alpha mask: centre of the opaque mass in the top band of the figure."""
    a = im.getchannel('A').resize((im.width // 4, im.height // 4))
    w, h = a.size
    px = a.load()
    rows = [sum(1 for x in range(w) if px[x, y] > 128) for y in range(h)]
    top = next(y for y, n in enumerate(rows) if n > w * 0.02)
    bottom = max(y for y, n in enumerate(rows) if n > w * 0.02)
    fig = bottom - top
    band = range(top + int(fig * 0.02), top + int(fig * 0.13))
    xs = [x for y in band for x in range(w) if px[x, y] > 128]
    # the head is the narrowest solid run near the top: use the median column of the band
    xs.sort()
    cx = xs[len(xs) // 2] / w if xs else 0.5
    return {'method': 'silhouette', 'x': cx, 'y': (top + fig * 0.075) / h, 'size': 0.09 * im.height / im.width}


result = {}
for f in sorted(chars.glob('*.webp')):
    im = Image.open(f)
    v = vision.get(f.name, {'method': 'none'})
    entry = v if v['method'] in ('face', 'pose') else silhouette_head(im)
    if f.name in overrides:
        entry = {**entry, **overrides[f.name], 'method': 'manual'}
    result[f.name] = {'w': im.width, 'h': im.height, 'x': round(entry['x'], 4), 'y': round(entry['y'], 4),
                      'size': round(min(0.6, max(0.06, entry['size'])), 4), 'method': entry['method']}
(here / 'focus.json').write_text(json.dumps(result, indent=1))

# review sheets: each hero with its face box
names = list(result)
per = 20
for s in range(0, len(names), per):
    sheet = Image.new('RGB', (5 * 220, 4 * 300), (40, 40, 46))
    d = ImageDraw.Draw(sheet)
    for k, n in enumerate(names[s:s + per]):
        r = result[n]
        im = Image.open(chars / n).convert('RGBA')
        im.thumbnail((210, 260))
        bg = Image.new('RGBA', im.size, (90, 90, 100, 255))
        bg.alpha_composite(im)
        ox, oy = (k % 5) * 220 + 5, (k // 5) * 300 + 5
        sheet.paste(bg, (ox, oy))
        cx, cy, sz = ox + r['x'] * im.width, oy + r['y'] * im.height, r['size'] * im.width / 2
        color = {'face': (60, 230, 90), 'pose': (60, 160, 255), 'silhouette': (255, 170, 0), 'manual': (255, 60, 200)}[r['method']]
        d.ellipse([cx - sz, cy - sz, cx + sz, cy + sz], outline=color, width=3)
        d.text((ox, oy + 265), f"{n[:-5][:22]} {r['method'][0]}", fill=(255, 255, 255))
    sheet.save(here / f'sheet-{s // per}.png')
print('done', len(result))

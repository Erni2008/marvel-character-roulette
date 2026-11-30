"""Contact sheet of face crops exactly as the app frames them (face ~45% of the tile, centred)."""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

chars = Path(sys.argv[1])
focus = json.loads(Path(sys.argv[2]).read_text())
out = Path(sys.argv[3])
T = 150
names = sorted(focus)
cols = 10
sheet = Image.new('RGB', (cols * T, ((len(names) + cols - 1) // cols) * (T + 14)), (30, 30, 36))
d = ImageDraw.Draw(sheet)
for i, n in enumerate(names):
    w, h, x, y, size = focus[n]
    im = Image.open(chars / n).convert('RGBA')
    face_px = size * w
    half = face_px / 0.45 / 2  # tile shows the face at 45% of its width
    cx, cy = x * w, y * h
    crop = im.crop((int(cx - half), int(cy - half), int(cx + half), int(cy + half))).resize((T, T))
    bg = Image.new('RGBA', (T, T), (70, 70, 80, 255))
    bg.alpha_composite(crop)
    ox, oy = (i % cols) * T, (i // cols) * (T + 14)
    sheet.paste(bg, (ox, oy))
    d.text((ox + 3, oy + T + 1), f'{i}:{n[:-5][:20]}', fill=(230, 230, 230))
sheet.save(out)
print('ok', len(names))

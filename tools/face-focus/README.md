# Face focus for hero art

`src/domain/faceFocus.json` says where each hero's face is in its full-body cutout, so the custom
wheel, the entry list and the result card frame photos on the face (not on raised hands, horns,
weapons or the top of the image). Format: `file -> [imgW, imgH, faceX, faceY, faceWidth, flip?]`,
normalized to the image (y down; `faceWidth` = face width / image width; `flip` = 1 for upside-down art).

The JSON is the source of truth: it was generated with the tools below and then corrected by hand
after checking every hero on a crop sheet.

Adding heroes (macOS):

1. `swiftc -O detect.swift -o detect && ./detect ../../public/characters > vision.jsonl`
   (Apple Vision face detection, body-pose fallback; runs locally)
2. `python3 combine.py ../../public/characters` — adds a silhouette fallback and writes `focus.json`
   plus `sheet-*.png` review sheets (green = face, blue = pose, orange = silhouette, pink = manual).
   Put manual fixes in `overrides.json` as `{ "file.webp": { "x": .., "y": .., "size": .. } }`.
3. Copy the new heroes' rows into `src/domain/faceFocus.json` (keep existing rows).
4. `python3 crops.py ../../public/characters ../../src/domain/faceFocus.json crops.png` and look at
   every tile: each should show the face, centred. Fix any that don't.

Heroes without a row still work: they fall back to "head near the top of the image".

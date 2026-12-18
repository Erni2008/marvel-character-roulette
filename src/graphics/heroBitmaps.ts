/**
 * Decoded, downscaled hero portraits shared by the wheel disc and the hub readout.
 * Decoding happens once, off the spin path; drawing a bitmap is then just a GPU blit.
 */
const cache = new Map<string, Promise<ImageBitmap | HTMLImageElement | null>>();
const WIDTH = 220;

export function heroBitmap(src: string): Promise<ImageBitmap | HTMLImageElement | null> {
  let hit = cache.get(src);
  if (!hit) {
    // From the file's bytes the browser decodes and downsizes on a worker thread; from an <img> it
    // does it on the main thread and a wheel full of heroes stalls a frame for ~80 ms.
    hit = fetch(src)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then(async (blob) => {
        const full = await createImageBitmap(blob);
        const out = await createImageBitmap(full, {
          resizeWidth: WIDTH,
          resizeHeight: Math.round((full.height / full.width) * WIDTH),
          resizeQuality: 'high',
        });
        full.close();
        return out;
      })
      .catch(() => fromImage(src));
    cache.set(src, hit);
  }
  return hit;
}
/** fallback for browsers without blob decoding: the old <img> path */
function fromImage(src: string): Promise<ImageBitmap | HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = async () => {
      try {
        if (typeof createImageBitmap === 'function') {
          const h = Math.round((img.naturalHeight / img.naturalWidth) * WIDTH);
          resolve(
            await createImageBitmap(img, {
              resizeWidth: WIDTH,
              resizeHeight: h,
              resizeQuality: 'high',
            }),
          );
        } else {
          await img.decode().catch(() => {});
          resolve(img);
        }
      } catch {
        resolve(img);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Synchronous lookup for frames: only returns what is already decoded. */
const ready = new Map<string, ImageBitmap | HTMLImageElement>();
export function heroBitmapNow(src: string) {
  return ready.get(src) ?? null;
}
export function preloadHeroes(srcs: string[]) {
  return Promise.all(
    srcs.map((s) =>
      heroBitmap(s).then((b) => {
        if (b) ready.set(s, b);
        return b;
      }),
    ),
  );
}

export function bitmapSize(b: ImageBitmap | HTMLImageElement) {
  return 'naturalWidth' in b ? [b.naturalWidth, b.naturalHeight] : [b.width, b.height];
}

/** Draw like SVG preserveAspectRatio="xMidYMin slice" into the box. */
export function drawSliceTop(
  ctx: CanvasRenderingContext2D,
  b: ImageBitmap | HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const [iw, ih] = bitmapSize(b);
  const s = Math.max(w / iw, h / ih),
    sw = w / s,
    sh = h / s;
  ctx.drawImage(b, (iw - sw) / 2, 0, sw, sh, x, y, w, h);
}

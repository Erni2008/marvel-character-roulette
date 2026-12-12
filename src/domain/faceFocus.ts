import focus from './faceFocus.json';

/**
 * Where each hero's face is in its full-body art, so photos can be framed on the face
 * instead of the top of the image (raised hands, horns, weapons, upside-down poses…).
 * Measured once with Apple Vision face/pose detection plus a silhouette fallback,
 * then checked by eye and corrected by hand. Values are normalized to the image, y down.
 */
export interface FaceFocus {
  w: number; // image size in px
  h: number;
  x: number; // face centre
  y: number;
  size: number; // face width / image width
  flip: boolean; // the art is upside down (hanging pose): show it rotated 180°
}

const table = focus as unknown as Record<string, [number, number, number, number, number, number?]>;

/** Heroes added later without measurements: assume an upright figure, head near the top. */
const FALLBACK = { x: 0.5, y: 0.1, size: 0.2, aspect: 1.4 };

/** MCoC portraits (bundled or remote) are square, centred head-and-shoulders shots. */
const MCOC_PORTRAIT: FaceFocus = { w: 256, h: 256, x: 0.5, y: 0.4, size: 0.36, flip: false };
export function isMcocImage(imagePath: string): boolean {
  return imagePath.startsWith('mcoc/') || imagePath.includes('/mcoc/') || imagePath.includes('mcochub.insaneskull.com');
}

export function faceFocus(imagePath: string): FaceFocus | null {
  if (isMcocImage(imagePath)) return MCOC_PORTRAIT;
  const file = imagePath.split('/').pop() ?? '';
  const row = table[file];
  return row ? { w: row[0], h: row[1], x: row[2], y: row[3], size: row[4], flip: row[5] === 1 } : null;
}

export interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
  /** rotate the image 180° about its centre (upside-down art) */
  flip: boolean;
}

/**
 * Place an image so its face lands on `target` at `faceWidth`, while the image still fully covers
 * the box (no empty strips). The face moves off target only as much as covering requires.
 */
export function placeOnFace(
  imagePath: string,
  box: { x: number; y: number; width: number; height: number },
  target: { x: number; y: number },
  faceWidth: number,
): Placement {
  const f = faceFocus(imagePath);
  const flip = !!f?.flip;
  const aspect = f ? f.h / f.w : FALLBACK.aspect,
    // a flipped image is placed as if it were the rotated picture
    fx = f ? (flip ? 1 - f.x : f.x) : FALLBACK.x,
    fy = f ? (flip ? 1 - f.y : f.y) : FALLBACK.y,
    size = f ? f.size : FALLBACK.size;
  let width = faceWidth / size;
  // never smaller than the box (cover)
  width = Math.max(width, box.width, box.height / aspect);
  // A face near an image edge (e.g. a head at the very top) can't reach the target without leaving a gap.
  // Zoom in a little (at most 2.2x) so it can, rather than pushing the face against the rim.
  const reach = Math.max(
    fy > 0 ? (target.y - box.y) / (fy * aspect) : 0,
    fy < 1 ? (box.y + box.height - target.y) / ((1 - fy) * aspect) : 0,
    fx > 0 ? (target.x - box.x) / fx : 0,
    fx < 1 ? (box.x + box.width - target.x) / (1 - fx) : 0,
  );
  width = Math.max(width, Math.min(reach, width * 2.2));
  const height = width * aspect;
  let x = target.x - fx * width,
    y = target.y - fy * height;
  x = Math.min(box.x, Math.max(box.x + box.width - width, x));
  y = Math.min(box.y, Math.max(box.y + box.height - height, y));
  return { x, y, width, height, flip };
}

/** CSS for an <img> inside a box of the given aspect (width / height), framed on the face. */
export function faceCropStyle(imagePath: string, boxAspect = 1, faceShare = 0.5) {
  const W = 100,
    H = 100 / boxAspect; // box in % units of its width
  const p = placeOnFace(imagePath, { x: 0, y: 0, width: W, height: H }, { x: W / 2, y: H * 0.46 }, W * faceShare);
  return {
    position: 'absolute' as const,
    left: `${p.x}%`,
    top: `${(p.y / H) * 100}%`,
    width: `${p.width}%`,
    height: 'auto',
    maxWidth: 'none',
    objectFit: 'fill' as const,
    translate: 'none',
    transform: p.flip ? 'rotate(180deg)' : undefined,
  };
}

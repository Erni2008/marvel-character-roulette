/**
 * Pre-rendered face of the roulette wheel. Instead of flat vector shapes, each slice is painted once
 * into a bitmap with material detail — a machined-metal radial grain, film noise, lighting falloff,
 * a portrait medallion with drop shadow, lit steel bezel, glass highlight and neon glow, and an
 * embossed name. The bitmap is then simply rotated by the GPU while spinning.
 * Slices are painted one by one as their portraits decode, so nothing blocks a frame.
 */
import { faceFocus, isMcocImage } from '../domain/faceFocus';

export interface FaceGeom {
  n: number;
  rIn: number; // in 1000-unit wheel space
  rOut: number;
  medC: number; // medallion centre distance from the wheel centre
  medR: number;
}

const C = 500;

/* ---------------------------------------------------------------- medallion portraits */
const medalCache = new Map<string, Promise<ImageBitmap | null>>();
/** A square crop around the hero's face, decoded and resized off the main thread. */
export function medalBitmap(src: string, imagePath: string): Promise<ImageBitmap | null> {
  let hit = medalCache.get(src);
  if (!hit) {
    hit = (async () => {
      try {
        const blob = await fetch(src).then((r) => (r.ok ? r.blob() : Promise.reject()));
        const full = await createImageBitmap(blob);
        const W = full.width,
          H = full.height;
        let sx = 0,
          sy = 0,
          side = Math.min(W, H);
        if (!isMcocImage(imagePath)) {
          const f = faceFocus(imagePath);
          const fx = (f ? (f.flip ? 1 - f.x : f.x) : 0.5) * W,
            fy = (f ? (f.flip ? 1 - f.y : f.y) : 0.1) * H,
            fw = (f ? f.size : 0.2) * W;
          side = Math.min(W, H, fw * 2.15);
          sx = Math.max(0, Math.min(W - side, fx - side / 2));
          sy = Math.max(0, Math.min(H - side, fy - side * 0.46));
        }
        const out = await createImageBitmap(full, sx, sy, side, side, { resizeWidth: 360, resizeHeight: 360, resizeQuality: 'high' });
        full.close();
        return out;
      } catch {
        return null;
      }
    })();
    medalCache.set(src, hit);
  }
  return hit;
}
/** art that hangs upside down is shown rotated */
function flipped(imagePath: string) {
  return !isMcocImage(imagePath) && !!faceFocus(imagePath)?.flip;
}

/* ---------------------------------------------------------------- painting */
export interface Slice {
  name: string;
  imagePath: string;
  src: string;
}

/** paint slice `i` (wedge pointing up, then rotated into place) */
export function paintSlice(ctx: CanvasRenderingContext2D, S: number, g: FaceGeom, i: number, slice: Slice, medal: ImageBitmap | null, nameFlip: boolean) {
  const { n, rIn, rOut, medC, medR } = g,
    step = (Math.PI * 2) / n,
    half = step / 2;
  ctx.save();
  ctx.setTransform(S / 1000, 0, 0, S / 1000, 0, 0);
  ctx.translate(C, C);
  ctx.rotate((i + 0.5) * step);
  ctx.translate(-C, -C);
  // wedge
  ctx.beginPath();
  ctx.arc(C, C, rOut + 1, -Math.PI / 2 - half, -Math.PI / 2 + half);
  ctx.arc(C, C, rIn - 1, -Math.PI / 2 + half, -Math.PI / 2 - half, true);
  ctx.closePath();
  ctx.save();
  ctx.clip();
  // Marvel palette: signature red and deep black, alternating
  const PAL = [
    ['#1a0004', '#7d0a17', '#c8162a'],
    ['#030304', '#0e0e12', '#23232b'],
  ];
  const [deep, body, light] = PAL[i % 2];
  const base = ctx.createRadialGradient(C, C, rIn, C, C, rOut);
  base.addColorStop(0, deep);
  base.addColorStop(0.55, body);
  base.addColorStop(0.93, light);
  base.addColorStop(1, body);
  ctx.fillStyle = base;
  ctx.fillRect(C - rOut, C - rOut, rOut * 2, rOut);
  // candy gloss: a bright band on the left half of the slice, like a lacquered 3D panel
  const gloss = ctx.createLinearGradient(C - Math.sin(half) * rOut, 0, C + Math.sin(half) * rOut, 0);
  gloss.addColorStop(0, 'rgba(255,255,255,0.0)');
  gloss.addColorStop(0.18, 'rgba(255,255,255,0.1)');
  gloss.addColorStop(0.42, 'rgba(255,255,255,0.02)');
  gloss.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = gloss;
  ctx.fillRect(C - rOut, C - rOut, rOut * 2, rOut);
  // inner bevel: bright leading edge, dark trailing edge, shadow toward the hub
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(C + Math.cos(-Math.PI / 2 - half) * rIn, C + Math.sin(-Math.PI / 2 - half) * rIn);
  ctx.lineTo(C + Math.cos(-Math.PI / 2 - half) * rOut, C + Math.sin(-Math.PI / 2 - half) * rOut);
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.stroke();
  // comic halftone dots fading in toward the rim
  ctx.save();
  ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.28)';
  for (let r = rIn + 40; r < rOut - 6; r += 11) {
    const k = (r - rIn) / (rOut - rIn),
      dot = 0.6 + k * 2.4,
      arcLen = 2 * r * Math.sin(half),
      count = Math.floor(arcLen / 11);
    for (let j = 0; j <= count; j++) {
      const a = -Math.PI / 2 - half + ((j + ((r / 11) % 2) * 0.5) / Math.max(1, count)) * 2 * half;
      ctx.beginPath();
      ctx.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, dot, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  const hubShade = ctx.createRadialGradient(C, C, rIn, C, C, rIn + 120);
  hubShade.addColorStop(0, 'rgba(0,0,0,0.55)');
  hubShade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hubShade;
  ctx.fillRect(C - rOut, C - rOut, rOut * 2, rOut);
  ctx.restore();

  // medallion
  const mx = C,
    my = C - medC;
  // drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.beginPath();
  ctx.arc(mx, my, medR + 8, 0, Math.PI * 2);
  ctx.fillStyle = '#08070b';
  ctx.fill();
  ctx.restore();
  // steel bezel lit from the top-left
  const bez = ctx.createLinearGradient(mx - medR, my - medR, mx + medR, my + medR);
  bez.addColorStop(0, '#e9edf3');
  bez.addColorStop(0.3, '#8d95a3');
  bez.addColorStop(0.55, '#1d2026');
  bez.addColorStop(0.78, '#b9bfc9');
  bez.addColorStop(1, '#3a3f48');
  ctx.beginPath();
  ctx.arc(mx, my, medR + 7, 0, Math.PI * 2);
  ctx.fillStyle = bez;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(mx, my, medR + 1.5, 0, Math.PI * 2);
  ctx.fillStyle = '#0a090d';
  ctx.fill();
  // portrait
  ctx.save();
  ctx.beginPath();
  ctx.arc(mx, my, medR, 0, Math.PI * 2);
  ctx.clip();
  const well = ctx.createRadialGradient(mx, my - medR * 0.3, 0, mx, my, medR);
  well.addColorStop(0, '#3a2030');
  well.addColorStop(1, '#07060a');
  ctx.fillStyle = well;
  ctx.fillRect(mx - medR, my - medR, medR * 2, medR * 2);
  if (medal) {
    ctx.save();
    // keep heads upright for slices that land upside down
    ctx.translate(mx, my);
    if (flipped(slice.imagePath)) ctx.rotate(Math.PI);
    ctx.drawImage(medal, -medR, -medR, medR * 2, medR * 2);
    ctx.restore();
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.font = `italic 900 ${medR * 0.7}px Exo, 'Arial Black', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(slice.name.slice(0, 2).toUpperCase(), mx, my);
  }
  // inner vignette + glass highlight
  const vig = ctx.createRadialGradient(mx, my, medR * 0.55, mx, my, medR);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vig;
  ctx.fillRect(mx - medR, my - medR, medR * 2, medR * 2);
  const glass = ctx.createLinearGradient(mx, my - medR, mx, my);
  glass.addColorStop(0, 'rgba(255,255,255,0.28)');
  glass.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.beginPath();
  ctx.ellipse(mx - medR * 0.12, my - medR * 0.45, medR * 0.78, medR * 0.42, -0.25, 0, Math.PI * 2);
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.restore();
  // neon ring with a soft glow
  ctx.save();
  ctx.shadowColor = '#e62429';
  ctx.shadowBlur = 8;
  ctx.strokeStyle = '#e62429';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(mx, my, medR - 0.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // embossed name, radial, between the hub and the medallion
  const r1 = rIn + 18,
    room = Math.max(40, C - my - medR - 18 - r1),
    mid = r1 + room / 2;
  const label = slice.name.toUpperCase();
  // condensed, upright, heavy — the Marvel title-card look
  const font = (px: number) => `900 ${px}px Cond, 'Roboto Condensed', 'Arial Narrow', sans-serif`;
  let size = Math.min(26, 2 * mid * Math.sin(half) * 0.5);
  ctx.font = font(size);
  while (ctx.measureText(label).width + size * 0.7 > room && size > 10) {
    size -= 1;
    ctx.font = font(size);
  }
  ctx.save();
  ctx.translate(C, C - mid);
  ctx.rotate(nameFlip ? Math.PI / 2 : -Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(label).width,
    padX = size * 0.35,
    boxH = size * 1.22;
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#e62429';
  ctx.fillRect(-tw / 2 - padX, -boxH / 2, tw + padX * 2, boxH);
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(-tw / 2 - padX, boxH * 0.12, tw + padX * 2, boxH * 0.38);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, 0, size * 0.04);
  ctx.restore();
  ctx.restore();
}

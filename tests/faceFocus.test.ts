import { describe, expect, it } from 'vitest';
import focus from '../src/domain/faceFocus.json';
import { faceFocus, placeOnFace } from '../src/domain/faceFocus';

const files = Object.keys(focus);

/** The custom wheel's slice box (pointing up) for n entries, as in RouletteWheel. */
function slice(n: number) {
  const C = 500, R_OUT = 452, R_IN = 92, span = R_OUT - R_IN;
  const half = Math.min(Math.PI / 2, Math.PI / n);
  const width = 2 * R_OUT * Math.sin(half) + 4, top = C - R_OUT - 2, bottom = C - R_IN * Math.cos(half) + 2;
  const faceR = R_IN + span * (n <= 2 ? 0.58 : n <= 4 ? 0.66 : 0.72);
  return {
    box: { x: C - width / 2, y: top, width, height: bottom - top },
    target: { x: C, y: C - faceR },
    faceW: Math.min(2 * faceR * Math.sin(half) * 0.34, span * 0.17),
  };
}

describe('face focus data', () => {
  it('covers every hero image with sane values', () => {
    expect(files.length).toBeGreaterThanOrEqual(78);
    for (const f of files) {
      const v = faceFocus(`/characters/${f}`)!;
      expect(v.x).toBeGreaterThan(0);
      expect(v.x).toBeLessThan(1);
      expect(v.y).toBeGreaterThan(0);
      expect(v.y).toBeLessThan(1);
      expect(v.size).toBeGreaterThan(0.03);
      expect(v.size).toBeLessThan(0.7);
    }
  });
});

describe('placeOnFace', () => {
  it('always fully covers the slice, including the half-disc of a two-entry wheel', () => {
    for (const n of [2, 3, 4, 8, 16, 40])
      for (const f of files) {
        const { box, target, faceW } = slice(n);
        const p = placeOnFace(`/characters/${f}`, box, target, faceW);
        expect(p.x).toBeLessThanOrEqual(box.x + 1e-6);
        expect(p.y).toBeLessThanOrEqual(box.y + 1e-6);
        expect(p.x + p.width).toBeGreaterThanOrEqual(box.x + box.width - 1e-6);
        expect(p.y + p.height).toBeGreaterThanOrEqual(box.y + box.height - 1e-6);
      }
  });

  it('puts every face in the visible outer part of its slice (not under the hub fade, not past the rim)', () => {
    for (const n of [2, 4, 8, 16])
      for (const f of files) {
        const { box, target, faceW } = slice(n);
        const v = faceFocus(`/characters/${f}`)!,
          p = placeOnFace(`/characters/${f}`, box, target, faceW),
          fx = v.flip ? 1 - v.x : v.x,
          fy = v.flip ? 1 - v.y : v.y;
        const faceX = p.x + fx * p.width,
          faceY = p.y + fy * p.height,
          r = Math.hypot(faceX - 500, faceY - 500);
        expect(r, `${f} n=${n}`).toBeGreaterThan(92 + 360 * 0.45); // outside the dark fade near the hub
        expect(r, `${f} n=${n}`).toBeLessThan(452 - 20); // not cut by the rim
      }
  });

  it('centres the face exactly on target for most heroes', () => {
    const { box, target, faceW } = slice(8);
    const hits = files.filter((f) => {
      const v = faceFocus(`/characters/${f}`)!,
        p = placeOnFace(`/characters/${f}`, box, target, faceW),
        fx = v.flip ? 1 - v.x : v.x,
        fy = v.flip ? 1 - v.y : v.y;
      return Math.hypot(p.x + fx * p.width - target.x, p.y + fy * p.height - target.y) < 8;
    });
    expect(hits.length / files.length).toBeGreaterThan(0.85);
  });

  it('rotates upside-down art so the face is upright and still on target', () => {
    const { box, target, faceW } = slice(16);
    const f = '/characters/spider-man-india.webp',
      v = faceFocus(f)!,
      p = placeOnFace(f, box, target, faceW);
    expect(p.flip).toBe(true);
    expect(p.x + (1 - v.x) * p.width).toBeCloseTo(target.x, 3);
    expect(p.y + (1 - v.y) * p.height).toBeCloseTo(target.y, 3);
  });

  it('falls back gracefully for heroes added later without measurements', () => {
    const { box, target, faceW } = slice(8);
    const p = placeOnFace('/characters/brand-new-hero.webp', box, target, faceW);
    expect(p.width).toBeGreaterThanOrEqual(box.width);
    expect(p.flip).toBe(false);
  });
});

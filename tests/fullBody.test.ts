import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import manifest from '../public/characters/manifest.json';
import { isFullBody } from '../src/domain/fullBody';

describe('full-length art decides the reveal', () => {
  it('full-length heroes get the cinematic, cropped ones the card', () => {
    expect(isFullBody('/characters/iron-man.webp')).toBe(true);
    expect(isFullBody('/characters/punisher.webp')).toBe(false);
    expect(isFullBody('/characters/nimrod.webp')).toBe(false);
    expect(isFullBody('/characters/hero-170.webp')).toBe(false);
    expect(isFullBody('/characters/hero-245.webp')).toBe(false); // legs faded out in the art
    expect(isFullBody('/characters/hero-220.webp')).toBe(true); // Silk
  });
  it('portraits, custom and missing art go on the card', () => {
    expect(isFullBody('mcoc/abc.png')).toBe(false);
    expect(isFullBody('data:image/png;base64,xx')).toBe(false);
    expect(isFullBody('')).toBe(false);
  });
  it('most of the roster is full-length and every listed file exists', () => {
    const list = (Array.isArray(manifest) ? manifest : (manifest as { characters: { imagePath: string }[] }).characters) as { imagePath: string }[];
    const full = list.filter((c) => isFullBody(c.imagePath)).length;
    expect(full).toBeGreaterThan(list.length * 0.45);
    for (const c of list) if (c.imagePath) expect(existsSync('public' + c.imagePath)).toBe(true);
  });
});

/**
 * Seeded randomness for everything a round "decides" on screen (wheel order, crystal look, reveal
 * animation, background, shuffle style). The tablet and the OBS mirror derive the same choices from
 * the same round, so the stream shows exactly what the tablet shows without sending each choice.
 */
import type { GameSession } from './game';

function hash(str: string) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
/** mulberry32: small, fast, good enough for picking animations */
export function rng(seed: string): () => number {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** the seed of one round: same session, round, hero and method → same choices everywhere */
export function roundSeed(s: Pick<GameSession, 'sessionId' | 'round' | 'method'> & { character?: { id: string } | null }) {
  return `${s.sessionId}:${s.round}:${s.method}:${s.character?.id ?? '-'}`;
}
/** pick from `list` for round `round` of a session, never the same as the previous round's pick */
export function pickNoRepeat<T>(list: readonly T[], sessionId: string, round: number, tag: string): T {
  // walk the chain from round 1 so "the previous pick" is the one that was really shown
  let prev: T | undefined;
  for (let r = Math.max(1, round - 200); r <= round; r++) {
    const pool = list.length > 1 && prev !== undefined ? list.filter((x) => x !== prev) : list;
    prev = pool[Math.floor(rng(`${sessionId}:${r}:${tag}`)() * pool.length)];
  }
  return prev as T;
}

/**
 * "Chat guesses" on stream: while a round is open, the OBS mirror must not show who the hero is,
 * or the chat has nothing to guess. Instead of touching every screen, the few places that turn a
 * hero into pixels or text (asset(), characterName(), identity()) ask here first: a hidden hero is
 * drawn as the mystery art and named "???". The tablet never hides anything.
 */
import type { Character } from './game';

export const MYSTERY_ART = 'art/mystery-hero.webp';
export const MYSTERY_NAME = '???';
let ids = new Set<string>(),
  paths = new Set<string>();

/** the heroes to hide right now (an empty list shows everything again) */
export function hideHeroes(list: (Character | null | undefined)[]) {
  const next = list.filter((c): c is Character => !!c);
  ids = new Set(next.map((c) => c.id));
  paths = new Set(next.flatMap((c) => (c.imagePath ? [c.imagePath.replace(/^\//, '')] : [])));
}
export function isHidden(c: Pick<Character, 'id'> | null | undefined) {
  return !!c && ids.has(c.id);
}
/** asset path → the mystery art when it is a hidden hero's portrait */
export function maskPath(path: string) {
  return paths.size && paths.has(path.replace(/^\//, '')) ? MYSTERY_ART : path;
}

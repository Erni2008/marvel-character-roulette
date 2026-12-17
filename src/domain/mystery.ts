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

/* "It was…": a secret hero that left the round without being shown (not guessed, skipped) is shown
 * to the stream for a moment, so viewers always learn the answer. */
export type Announcement = { character: Character; outcome: string; at: number } | null;
let announced: Announcement = null;
const announceListeners = new Set<() => void>();
export function announce(character: Character, outcome: string) {
  announced = { character, outcome, at: Date.now() };
  // called while the mirror renders: let the overlay update right after
  setTimeout(() => announceListeners.forEach((f) => f()), 0);
}
export const getAnnouncement = () => announced;
export function subscribeAnnouncement(f: () => void) {
  announceListeners.add(f);
  return () => void announceListeners.delete(f);
}

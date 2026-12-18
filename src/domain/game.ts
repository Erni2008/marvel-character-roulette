import catalog from '../../public/characters/manifest.json';
import { isHidden, MYSTERY_NAME } from './mystery';
export type Language = 'en' | 'ru';
export type SelectionMethod = 'card' | 'roulette';
export type Screen = 'home' | 'modes' | 'draw' | 'guess' | 'settings' | 'stats' | 'summary' | 'gallery' | 'custom' | 'crystals';
export interface Character {
  id: string;
  name: string;
  nameRu?: string;
  imagePath: string;
  enabled: boolean;
}
export interface CharacterRepository {
  all(): readonly Character[];
}
export const placeholders: Character[] = Array.from({ length: 120 }, (_, i) => ({
  id: `champion-${String(i + 1).padStart(3, '0')}`,
  name: `CHAMPION ${String(i + 1).padStart(3, '0')}`,
  imagePath: '',
  enabled: true,
}));
export function parseCharacters(raw: unknown): Character[] {
  if (!Array.isArray(raw)) throw new Error('The character manifest must be an array.');
  const ids = new Set<string>();
  const result = raw.map((item: unknown) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid character entry.');
    const c = item as Record<string, unknown>;
    if (
      typeof c.id !== 'string' ||
      !c.id.trim() ||
      ids.has(c.id) ||
      typeof c.name !== 'string' ||
      !c.name.trim() ||
      typeof c.enabled !== 'boolean' ||
      typeof c.imagePath !== 'string' ||
      (c.nameRu !== undefined && (typeof c.nameRu !== 'string' || !c.nameRu.trim()))
    )
      throw new Error('Each character needs a unique id, name, imagePath and enabled flag.');
    if (
      c.imagePath &&
      (!c.imagePath.startsWith('/characters/') ||
        c.imagePath.includes('..') ||
        !/^\/characters\/[\w ./-]+\.(png|webp)$/i.test(c.imagePath))
    )
      throw new Error('Character artwork must be a local PNG or WebP under /characters/.');
    ids.add(c.id);
    return {
      id: c.id,
      name: c.name,
      ...(typeof c.nameRu === 'string' ? { nameRu: c.nameRu } : {}),
      imagePath: c.imagePath,
      enabled: c.enabled,
    };
  });
  if (!result.some((c) => c.enabled)) throw new Error('Enable at least one character.');
  return result;
}
/** the English name under a Russian one (nothing when it would repeat it, or the hero is hidden) */
export function characterSubName(character: Character | null | undefined, language: Language): string {
  return character && language === 'ru' && character.nameRu && !isHidden(character) ? character.name : '';
}
export const builtInCharacters: Character[] = parseCharacters(catalog);
export function characterName(character: Character, language: Language): string {
  if (isHidden(character)) return MYSTERY_NAME;
  return language === 'ru' ? character.nameRu || character.name : character.name;
}
export function chooseCharacter(
  characters: readonly Character[],
  previousId?: string,
  random = Math.random,
): Character {
  const enabled = characters.filter((c) => c.enabled);
  if (!enabled.length) throw new Error('No enabled characters.');
  const alternatives = enabled.filter((c) => c.id !== previousId),
    pool = alternatives.length ? alternatives : enabled;
  return pool[Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)))];
}
/**
 * Deck without repeats: every enabled hero comes up once before anyone repeats.
 * `used` = ids already drawn this session. When the deck runs dry it is reshuffled
 * (everyone comes back), avoiding only the hero that was just shown.
 */
export function drawFromDeck(
  characters: readonly Character[],
  used: readonly string[],
  random = Math.random,
  opts: { later?: readonly { id: string; due: number }[]; round?: number } = {},
): { character: Character; used: string[]; reshuffled: boolean; later: { id: string; due: number }[] } {
  const enabled = characters.filter((c) => c.enabled);
  if (!enabled.length) throw new Error('No enabled characters.');
  const later = (opts.later ?? []).filter((l) => enabled.some((c) => c.id === l.id));
  // a postponed hero whose turn has come goes first
  const dueNow = later.find((l) => opts.round !== undefined && l.due <= opts.round);
  if (dueNow) {
    const character = enabled.find((c) => c.id === dueNow.id)!;
    return { character, used: [...used.filter((x) => x !== character.id), character.id], reshuffled: false, later: later.filter((l) => l !== dueNow) };
  }
  // heroes waiting for later stay out of the draw until then (unless nobody else is left)
  const waiting = new Set(later.map((l) => l.id));
  const taken = new Set([...used, ...(enabled.length > waiting.size ? waiting : [])]);
  let pool = enabled.filter((c) => !taken.has(c.id)),
    reshuffled = false,
    next = [...used];
  if (!pool.length) {
    reshuffled = true;
    next = [];
    const last = used.at(-1);
    const fresh = enabled.filter((c) => c.id !== last && !waiting.has(c.id));
    pool = fresh.length ? fresh : enabled.length > 1 ? enabled.filter((c) => c.id !== last) : enabled;
  }
  const character = pool[Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)))];
  next.push(character.id);
  return { character, used: next, reshuffled, later: later.filter((l) => l.id !== character.id) };
}
/** Max heroes that can be on hold at once. */
export const HOLD_SLOTS = 5;
/** "Later": put the current hero on hold (with the time spent so far) and draw a new one for the same round. */
export function postponeRound(s: GameSession, duration: number, elapsed = s.elapsed): GameSession {
  if (s.phase !== 'guessing' || !s.character || (s.held?.length ?? 0) >= HOLD_SLOTS) return s;
  return {
    ...s,
    held: [...(s.held ?? []), { character: s.character, elapsed }],
    draw: (s.draw ?? 0) + 1,
    phase: 'selecting',
    character: null,
    outcome: null,
    elapsed: 0,
    remaining: duration,
    runningAt: null,
  };
}
export function deckRemaining(characters: readonly Character[], used: readonly string[]): number {
  const taken = new Set(used);
  return characters.filter((c) => c.enabled && !taken.has(c.id)).length;
}
export function wheelStopAngle(index: number, count: number, turns = 7): number {
  if (index < 0 || index >= count || count < 1) throw new Error('Invalid wheel entry.');
  return turns * 360 + 360 - ((index + 0.5) * 360) / count;
}
export function wheelIndexAtPointer(rotation: number, count: number): number {
  const a = ((-rotation % 360) + 360) % 360;
  return Math.min(count - 1, Math.floor(a / (360 / count)));
}
export function selectionProgress(t: number): number {
  const p = Math.min(1, Math.max(0, t));
  return p < 0.12 ? 0.17 * (p / 0.12) ** 2 : 0.17 + 0.83 * (1 - (1 - (p - 0.12) / 0.88) ** 3);
}
export type Outcome = 'correct' | 'skipped' | 'passed' | 'timeout';
export interface RoundRecord {
  round: number;
  character: Character;
  outcome: Outcome;
  remaining: number;
}
export interface GameSession {
  sessionId: string;
  round: number;
  rounds: number;
  duration: number;
  method: SelectionMethod;
  character: Character | null;
  phase: 'selecting' | 'revealed' | 'guessing' | 'settled' | 'finished';
  outcome: Outcome | null;
  elapsed: number;
  remaining: number;
  records: RoundRecord[];
  /** wall-clock ms when the hero timer was last seen running (null/undefined = paused). Lets the
   *  timer keep counting while the app is minimised, locked or even unloaded by the OS. */
  runningAt?: number | null;
  /** heroes put aside with "come back later": they return once `round` reaches `due` (legacy, unused) */
  later?: { id: string; due: number }[];
  /** heroes put on hold in this game ("Later"): resume any of them at any moment, time kept */
  held?: { character: Character; elapsed: number }[];
  /** ids drawn from the deck so far (no repeats until the deck is empty) */
  used?: string[];
  /** how many times this round's card was put aside ("Later") and a new one drawn: a redraw is a
   *  new draw for everything keyed to it (animations, the OBS mirror), though the round is the same */
  draw?: number;
}
export function createSession(
  method: SelectionMethod,
  rounds: number,
  duration: number,
  id = crypto.randomUUID(),
): GameSession {
  return {
    sessionId: id,
    round: 1,
    rounds,
    duration,
    method,
    character: null,
    phase: 'selecting',
    outcome: null,
    elapsed: 0,
    remaining: duration,
    records: [],
  };
}
export function roundKey(s: GameSession) {
  return `${s.sessionId}:${s.round}`;
}
export function settleRound(
  s: GameSession,
  key: string,
  outcome: Outcome,
  remaining: number,
): GameSession {
  if (roundKey(s) !== key || s.phase !== 'guessing' || s.outcome || !s.character) return s;
  const record = {
    round: s.round,
    character: s.character,
    outcome,
    remaining: Math.min(s.duration, Math.max(0, Math.floor(remaining))),
  };
  return {
    ...s,
    phase: 'settled',
    outcome,
    remaining: record.remaining,
    records: [...s.records, record],
  };
}
export function advanceRound(s: GameSession, duration: number): GameSession {
  if (s.phase !== 'settled') return s;
  if (s.rounds > 0 && s.round >= s.rounds) return { ...s, phase: 'finished' };
  return {
    ...s,
    round: s.round + 1,
    duration,
    phase: 'selecting',
    character: null,
    outcome: null,
    elapsed: 0,
    remaining: duration,
  };
}
export interface Statistics {
  rounds: number;
  correct: number;
  skipped: number;
  passed: number;
  timeouts: number;
  bestRemaining: number;
  streak: number;
  bestStreak: number;
}
export const emptyStatistics: Statistics = {
  rounds: 0,
  correct: 0,
  skipped: 0,
  passed: 0,
  timeouts: 0,
  bestRemaining: 0,
  streak: 0,
  bestStreak: 0,
};
export function recordStatistics(s: Statistics, r: RoundRecord): Statistics {
  const streak = r.outcome === 'correct' ? s.streak + 1 : 0;
  return {
    ...s,
    rounds: s.rounds + 1,
    correct: s.correct + Number(r.outcome === 'correct'),
    skipped: s.skipped + Number(r.outcome === 'skipped'),
    passed: s.passed + Number(r.outcome === 'passed'),
    timeouts: s.timeouts + Number(r.outcome === 'timeout'),
    bestRemaining:
      r.outcome === 'correct' ? Math.max(s.bestRemaining, r.remaining) : s.bestRemaining,
    streak,
    bestStreak: Math.max(s.bestStreak, streak),
  };
}
export interface CameraService {
  listDevices(): Promise<string[]>;
  startPreview(device: string, mirrored: boolean): Promise<void>;
  stopPreview(): Promise<void>;
  dispose(): void;
}
export interface AudioService {
  setVolumes(master: number, music: number, effects: number): void;
  playCue(cue: string): Promise<void>;
  dispose(): void;
}

/** Resume a hero on hold: it becomes the current hero with its time kept; the current one (if still
 *  being guessed) takes its place on hold. After a finished round it simply starts the next round. */
export function resumeHeld(s: GameSession, id: string, elapsed: number, duration: number, now = Date.now()): GameSession {
  const held = s.held ?? [];
  const i = held.findIndex((h) => h.character.id === id);
  if (i < 0) return s;
  const target = held[i];
  if (s.phase === 'guessing' && s.character) {
    const swapped = [...held];
    swapped[i] = { character: s.character, elapsed };
    return { ...s, held: swapped, character: target.character, elapsed: target.elapsed, runningAt: now, outcome: null, draw: (s.draw ?? 0) + 1 };
  }
  if (s.phase === 'settled') {
    const next = advanceRound(s, duration);
    if (next.phase === 'finished') return next;
    return { ...next, held: held.filter((_, k) => k !== i), character: target.character, phase: 'guessing', elapsed: target.elapsed, runningAt: now, draw: (next.draw ?? 0) + 1 };
  }
  return s;
}

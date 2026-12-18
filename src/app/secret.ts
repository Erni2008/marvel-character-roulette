/**
 * Secret cards: the host (tablet) can hide the next drawn card from the stream. The tablet shows the
 * hero as usual; OBS shows the mystery card until the host taps "Show to viewers" (or the round is
 * decided). Shared through the OBS UI channel:
 *   hide.next  — "hide new cards" is on: every drawn card goes secret until the host turns it off
 *   hide.ids   — heroes currently secret (current round and held ones)
 *   hide.open  — heroes the host has shown on purpose (also lifts the chat-guess mystery)
 */
import type { Character, GameSession } from '../domain/game';
import { getUi, isViewer, setUi } from './obs';

const KEY = 'roulette.hide.v1';
type State = { sessionId: string; next: boolean; ids: string[]; open: string[]; decided?: string };
function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && Array.isArray(s.ids) && Array.isArray(s.open)) return { sessionId: String(s.sessionId ?? ''), next: !!s.next, ids: s.ids, open: s.open, decided: s.decided };
  } catch {
    /* fresh */
  }
  return { sessionId: '', next: false, ids: [], open: [] };
}
let state = load();
function save(next: State) {
  state = { ...next, ids: next.ids.slice(-40), open: next.open.slice(-40) };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* optional */
  }
  // order matters for the mirror: the hidden list lands before "armed" is cleared
  setUi('hide.ids', state.ids);
  setUi('hide.open', state.open);
  setUi('hide.next', state.next);
}
/** tablet: hide every new card from the stream from now on (or stop) */
export function armNext(on: boolean) {
  save({ ...state, next: on });
}
/** tablet: show this hero on stream now */
export function showToViewers(id: string) {
  save({ ...state, ids: state.ids.filter((x) => x !== id), open: [...state.open.filter((x) => x !== id), id] });
  window.dispatchEvent(new CustomEvent('roulette:shown', { detail: id }));
}
/** tablet: take this hero off the stream again (mystery card), whatever the round's state */
export function hideNow(id: string) {
  save({ ...state, ids: [...state.ids.filter((x) => x !== id), id], open: state.open.filter((x) => x !== id) });
}
/** tablet: follow the game — while "hide new cards" is on, each drawn card goes secret */
export function syncSecret(session: GameSession | null) {
  if (isViewer || !session) return;
  if (session.sessionId !== state.sessionId) save({ sessionId: session.sessionId, next: state.next, ids: [], open: [] });
  const c = session.character;
  // (stays on for the following cards; a hero the host already showed on purpose stays shown)
  if (state.next && c && session.phase === 'selecting' && !state.ids.includes(c.id) && !state.open.includes(c.id))
    save({ ...state, ids: [...state.ids, c.id] });
  // the round is decided: a secret card opens for everyone, once. If the host hides it again
  // afterwards, it stays hidden.
  const key = `${session.sessionId}:${session.round}:${c?.id ?? ''}`;
  if (c && (session.phase === 'settled' || session.phase === 'finished') && state.decided !== key)
    save({ ...state, decided: key, ids: state.ids.filter((x) => x !== c.id) });
}

const OPEN: GameSession['phase'][] = ['selecting', 'revealed', 'guessing'];
/** both sides: is this hero kept from the stream right now? */
export function isSecret(c: Character | null | undefined, session: GameSession | null, chatOn: boolean): boolean {
  if (!c || !session || session.phase === 'finished') return false;
  const ids = getUi<string[]>('hide.ids', []),
    open = getUi<string[]>('hide.open', []),
    current = session.character?.id === c.id;
  // the host's own choice wins: shown on purpose → visible, hidden on purpose → hidden
  if (open.includes(c.id)) return false;
  if (ids.includes(c.id)) return true;
  // a decided round is revealed to everyone
  if (current && !OPEN.includes(session.phase)) return false;
  if (chatOn) return true;
  // the draw reached OBS before the hidden list did: armed means this card is secret
  return current && session.phase === 'selecting' && getUi<boolean>('hide.next', false);
}
/** OBS: the heroes to draw as mystery cards */
export function secretHeroes(session: GameSession | null, chatOn: boolean): Character[] {
  if (!session) return [];
  return [session.character, ...(session.held ?? []).map((h) => h.character)].filter((c): c is Character => isSecret(c, session, chatOn));
}
if (typeof window !== 'undefined' && !isViewer) {
  setUi('hide.ids', state.ids);
  setUi('hide.open', state.open);
  setUi('hide.next', state.next);
}

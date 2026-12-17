import { expect, test } from 'vitest';
import { drawFromDeck, deckRemaining, placeholders } from '../src/domain/game';
test('every hero once before any repeat, then deck refills', () => {
  const deck = placeholders.slice(0, 5);
  let used: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 5; i++) {
    const d = drawFromDeck(deck, used);
    expect(seen.has(d.character.id)).toBe(false);
    expect(d.reshuffled).toBe(false);
    seen.add(d.character.id);
    used = d.used;
  }
  expect(deckRemaining(deck, used)).toBe(0);
  const again = drawFromDeck(deck, used);
  expect(again.reshuffled).toBe(true);
  expect(again.character.id).not.toBe(used.at(-1));
  expect(again.used).toEqual([again.character.id]);
});
import { createSession, postponeRound } from '../src/domain/game';
test('"come back later" drops the hero from this round without spending it', () => {
  const deck = placeholders.slice(0, 10);
  let s = createSession('card', 0, 60, 'x');
  const first = drawFromDeck(deck, [], () => 0.5, { round: 1 });
  s = { ...s, character: first.character, used: first.used, phase: 'guessing' };
  const next = postponeRound(s, 60);
  expect(next.round).toBe(1);
  expect(next.character).toBeNull();
  expect(next.phase).toBe('selecting');
  expect(next.records).toEqual([]);
});
import { resumeHeld } from '../src/domain/game';
test('on hold: set a hero aside with its time, then come back and continue', () => {
  const deck = placeholders.slice(0, 10);
  let s = createSession('card', 0, 3600, 'x');
  s = { ...s, character: deck[0], used: [deck[0].id], phase: 'guessing' };
  const held = postponeRound(s, 3600, 42000);
  expect(held.held).toEqual([{ character: deck[0], elapsed: 42000 }]);
  // next hero is being described, then we go back to the first one
  const playing = { ...held, character: deck[1], used: [deck[0].id, deck[1].id], phase: 'guessing' as const };
  const back = resumeHeld(playing, deck[0].id, 7000, 3600, 1000);
  expect(back.character?.id).toBe(deck[0].id);
  expect(back.elapsed).toBe(42000);
  expect(back.runningAt).toBe(1000);
  expect(back.held).toEqual([{ character: deck[1], elapsed: 7000 }]);
  expect(back.round).toBe(1);
});

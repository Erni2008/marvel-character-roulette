import { describe, expect, it } from 'vitest';
import type { Character } from '../src/domain/game';
import {
  buildNameIndex,
  CUSTOM_WHEEL_KEY,
  entryToCharacter,
  loadCustomWheel,
  matchCharacter,
  normalizeName,
  parseBulk,
  saveCustomWheel,
} from '../src/domain/customWheel';

const heroes: Character[] = [
  { id: 'h1', name: 'Spider-Man', nameRu: 'Человек-паук', imagePath: 'characters/spider.webp', enabled: true },
  { id: 'h2', name: 'Iron Man', nameRu: 'Железный человек', imagePath: 'characters/iron.webp', enabled: false },
  { id: 'h3', name: 'Phoenix', nameRu: 'Феникс', imagePath: '', enabled: true },
  { id: 'h4', name: 'Hela', nameRu: 'Хела', imagePath: 'characters/hela.webp', enabled: true },
];

describe('custom wheel name matching', () => {
  const index = buildNameIndex(heroes);

  it('normalises case, ё, spaces and punctuation', () => {
    expect(normalizeName('  Человек-Паук! ')).toBe('человекпаук');
    expect(normalizeName('Ёжик')).toBe(normalizeName('ежик'));
  });

  it('matches Russian and English names in any spelling of case/hyphens', () => {
    expect(matchCharacter('человек паук', index)?.id).toBe('h1');
    expect(matchCharacter('SPIDER MAN', index)?.id).toBe('h1');
    expect(matchCharacter('хела', index)?.id).toBe('h4');
  });

  it('matches heroes even when they are disabled in the game deck', () => {
    expect(matchCharacter('железный человек', index)?.id).toBe('h2');
  });

  it('does not match unknown names, partial names or heroes without art', () => {
    expect(matchCharacter('Пицца', index)).toBeUndefined();
    expect(matchCharacter('паук', index)).toBeUndefined();
    expect(matchCharacter('Феникс', index)).toBeUndefined();
    expect(matchCharacter('   ', index)).toBeUndefined();
  });

  it('turns an entry into a wheel slot with art only when matched', () => {
    // an MCoC champion name now shows the MCoC portrait; removing the image makes it plain text
    expect(entryToCharacter({ id: 'a', text: 'Хела' }, index)).toMatchObject({ name: 'Хела', imagePath: 'mcoc/champions/hela.png' });
    expect(entryToCharacter({ id: 'a', text: 'Хела', champion: null }, index)).toMatchObject({ name: 'Хела', imagePath: '' });
    expect(entryToCharacter({ id: 'b', text: 'Суши' }, index)).toMatchObject({ name: 'Суши', imagePath: '' });
  });
});

describe('custom wheel input and storage', () => {
  it('splits pasted lists on lines, commas and semicolons and trims them', () => {
    expect(parseBulk('Пицца\n  Суши  ,Бургер;\n\n  ')).toEqual(['Пицца', 'Суши', 'Бургер']);
  });

  it('round-trips through storage and survives corrupt data', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    saveCustomWheel(storage, { title: 'Ужин', entries: [{ id: '1', text: 'Пицца' }], removeWinner: true });
    expect(loadCustomWheel(storage, 'ru')).toEqual({ title: 'Ужин', entries: [{ id: '1', text: 'Пицца' }], removeWinner: true });
    store.set(CUSTOM_WHEEL_KEY, '{broken');
    expect(loadCustomWheel(storage, 'ru').entries.length).toBeGreaterThan(1);
  });
});

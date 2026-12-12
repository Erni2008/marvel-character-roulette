import { describe, expect, it } from 'vitest';
import { champions, championIndex, editDistance } from '../src/domain/mcoc/champions';
import { entryChampion, entryToCharacter, loadCustomWheel } from '../src/domain/customWheel';

const idx = championIndex();
const auto = (text: string) => idx.resolve(text).champion?.id;

describe('MCoC champion database', () => {
  it('imports the full roster with ids, names and portraits', () => {
    expect(champions.length).toBeGreaterThan(300);
    const ids = new Set(champions.map((c) => c.id));
    expect(ids.size).toBe(champions.length);
    for (const c of champions) {
      expect(c.name).toBeTruthy();
      expect(c.portraitUrl).toMatch(/^https:\/\/mcochub\.insaneskull\.com\/images\/champions\//);
    }
    expect(champions.filter((c) => c.class).length).toBeGreaterThan(champions.length * 0.9);
  });
});

describe('champion recognition', () => {
  it.each([
    ['Доктор Дум', 'doctordoom'],
    ['Геркулес', 'hercules'],
    ['Человек-паук', 'spiderman'],
    ['ОМ', 'omega-red'],
    ['doom', 'doctordoom'],
    ['herc', 'hercules'],
    ['DOCTOR DOOM', 'doctordoom'],
    ['spider-man', 'spiderman'],
    ['Геркулис', 'hercules'], // typo
    ['Hercules', 'hercules'],
    ['Росомаха', 'wolverine'],
    ['Магнето', 'magneto'],
    ['Omega Red', 'omega-red'],
    ['Knul', 'knull'], // typo
    ['апокалипсис', 'apocalypse'],
  ])('%s → %s', (text, id) => {
    expect(auto(text)).toBe(id);
  });

  it('does not guess when several champions match', () => {
    const r = idx.resolve('Thor (');
    expect(idx.resolve('Venom').champion?.id).toBe('venom');
    const sp = idx.resolve('spider');
    expect(sp.champion).toBeUndefined();
    expect(sp.suggestions.length).toBeGreaterThan(3);
    expect(r.suggestions.some((m) => m.champion.id === 'thor')).toBe(true);
  });

  it('suggests by partial name in both languages', () => {
    expect(idx.search('ironm').map((m) => m.champion.id)).toContain('ironman');
    expect(idx.search('желез').map((m) => m.champion.id)).toContain('ironman');
  });

  it('leaves ordinary words alone', () => {
    for (const w of ['Pizza', 'Суши', 'Бургер', 'Шаурма', 'Паста', 'Салат', 'Pasta', 'Tacos', 'Burger']) {
      expect(entryChampion({ id: 'x', text: w }), w).toBeUndefined();
    }
  });

  it('edit distance', () => {
    expect(editDistance('herclues', 'hercules', 2)).toBe(1);
    expect(editDistance('abc', 'xyz', 1)).toBe(2);
  });
});

describe('wheel entries', () => {
  const index = new Map();
  it('uses the portrait for a champion, none for text or a removed image', () => {
    expect(entryToCharacter({ id: '1', text: 'Hercules', champion: 'hercules' }, index).imagePath).toMatch(/hercules/);
    expect(entryToCharacter({ id: '2', text: 'Hercules', champion: null }, index).imagePath).toBe('');
    expect(entryToCharacter({ id: '3', text: 'Pizza' }, index).imagePath).toBe('');
  });
  it('persists the champion choice and drops unknown ids', () => {
    const raw = JSON.stringify({
      title: '',
      removeWinner: false,
      entries: [
        { id: 'a', text: 'Hercules', champion: 'hercules' },
        { id: 'b', text: 'X', champion: null },
        { id: 'c', text: 'Y', champion: 'nobody-123' },
      ],
    });
    const s = loadCustomWheel({ getItem: () => raw }, 'en');
    expect(s.entries.map((e) => e.champion)).toEqual(['hercules', null, undefined]);
  });
});

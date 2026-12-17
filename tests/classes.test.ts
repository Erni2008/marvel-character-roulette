import { expect, test } from 'vitest';
import { builtInCharacters } from '../src/domain/game';
import { heroClass } from '../src/domain/heroClass';
test('hand-checked classes', () => {
  const want: Record<string, string> = {
    'Supreme Symbiote': 'mystic', Limbo: 'mystic', Punisher: 'tech', 'J. Jonah Jameson': 'tech', Imperiosa: 'cosmic', Karina: 'cosmic',
    Frankenstein: 'skill', Bong: 'skill', Bullseye: 'skill', Lumatrix: 'skill', 'Chill-It': 'skill', 'Black Brute': 'skill', Jabari: 'skill', Overseer: 'science', Sentinel: 'tech', Nimrod: 'tech',
  };
  for (const [name, cls] of Object.entries(want)) {
    const c = builtInCharacters.find((x) => x.name === name);
    expect(c, name).toBeTruthy();
    expect(heroClass(c), name).toBe(cls);
  }
  expect(builtInCharacters.filter((c) => !heroClass(c)).map((c) => c.name)).toEqual([]);
});

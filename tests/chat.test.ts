import { describe, expect, it } from 'vitest';
import { answerLabel, answersFor, isRightAnswer, jsonObjects, parseGuess, videoIdFrom } from '../src/app/chat';
import { builtInCharacters } from '../src/domain/game';

describe('chat guesses', () => {
  it('reads the guess command', () => {
    expect(parseGuess('!г Танос')).toBe('Танос');
    expect(parseGuess('  !G  thanos ')).toBe('thanos');
    expect(parseGuess('!guess Iron Man')).toBe('Iron Man');
    expect(parseGuess('!ответ дэдпул')).toBe('дэдпул');
    expect(parseGuess('Танос')).toBeNull();
    expect(parseGuess('!г')).toBeNull();
    expect(parseGuess('!глупость')).toBeNull();
  });
  it('accepts both languages, base names and small typos', () => {
    const a = answersFor({ name: 'Spider-Man (Stealth Suit)', nameRu: 'Человек-паук (Стелс-костюм)' });
    expect(isRightAnswer('человек паук', a)).toBe(true);
    expect(isRightAnswer('Человек-Паук', a)).toBe(true);
    expect(isRightAnswer('spiderman', a)).toBe(true);
    // what is in brackets is never part of the answer
    expect(isRightAnswer('spider man stealth suit', a)).toBe(false);
    expect(isRightAnswer('стелс-костюм', a)).toBe(false);
    expect(isRightAnswer('Человек-паук (Стелс-костюм)', a)).toBe(true);
    expect(answersFor({ name: 'Crossbones', nameRu: 'Кроссбоунс (Череп и кости)' })).toEqual(['crossbones', 'кроссбоунс']);
    expect(answerLabel({ name: 'Spider-Man (Stealth Suit)', nameRu: 'Человек-паук (Стелс-костюм)' })).toBe('Человек-паук / Spider-Man');
    expect(isRightAnswer('человек пак', a)).toBe(true);
    expect(isRightAnswer('веном', a)).toBe(false);
    const t = answersFor({ name: 'Thor', nameRu: 'Тор' });
    expect(isRightAnswer('тор', t)).toBe(true);
    expect(isRightAnswer('тир', t)).toBe(false);
    expect(isRightAnswer('ёжик', answersFor({ name: 'X', nameRu: 'Ежик' }))).toBe(true);
  });
  it('every hero can be named', () => {
    for (const c of builtInCharacters) {
      const a = answersFor(c);
      expect(a.length).toBeGreaterThan(0);
      expect(isRightAnswer(c.nameRu ?? c.name, a)).toBe(true);
      expect(a.some((x) => /[()]/.test(x))).toBe(false);
    }
  });
  it('finds the video in links', () => {
    expect(videoIdFrom('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1')).toBe('dQw4w9WgXcQ');
    expect(videoIdFrom('https://youtube.com/live/dQw4w9WgXcQ?feature=share')).toBe('dQw4w9WgXcQ');
    expect(videoIdFrom('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(videoIdFrom('@somechannel')).toBeNull();
    expect(videoIdFrom('https://www.youtube.com/@somechannel')).toBeNull();
  });
  it('parses a streamed JSON array in pieces', () => {
    const got: unknown[] = [];
    const feed = jsonObjects((o) => got.push(o));
    const text = '[{"a":1,"s":"x}{\\"y"},\n{"b":[{"c":2}]}\n]';
    for (const ch of text) feed(ch);
    expect(got).toEqual([{ a: 1, s: 'x}{"y' }, { b: [{ c: 2 }] }]);
  });
});

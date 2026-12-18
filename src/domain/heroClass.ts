import type { Character } from './game';
import { championIndex } from './mcoc/champions';
import type { ChampionClass } from './mcoc/champions';

export const CLASS_INFO: Record<ChampionClass, { en: string; ru: string; color: string; icon: string }> = {
  cosmic: { en: 'Cosmic', ru: 'Космос', color: '#3fd0ff', icon: '✦' },
  mystic: { en: 'Mystic', ru: 'Мистика', color: '#c86bff', icon: '☾' },
  science: { en: 'Science', ru: 'Наука', color: '#46e37a', icon: '⚗' },
  mutant: { en: 'Mutant', ru: 'Мутант', color: '#ffd23f', icon: '✕' },
  skill: { en: 'Skill', ru: 'Навык', color: '#ff4b4b', icon: '◎' },
  tech: { en: 'Tech', ru: 'Техно', color: '#4f8cff', icon: '⚙' },
};

// names the roulette spells differently from the MCoC roster
const OVERRIDES: Record<string, ChampionClass> = {
  voodoo: 'mystic',
  'champion of the universe': 'cosmic',
  'danielle moonstar': 'mutant',
  'kraven the hunter': 'skill',
  'the thing': 'science',
  'the spot': 'science',
  // corrections checked by hand in the hero gallery
  'supreme symbiote': 'mystic',
  limbo: 'mystic',
  punisher: 'tech',
  'j. jonah jameson': 'tech',
  imperiosa: 'cosmic',
  karina: 'cosmic',
  frankenstein: 'skill',
  bong: 'skill',
  bullseye: 'skill',
  lumatrix: 'skill',
  'chill-it': 'skill',
  'black brute': 'skill',
  jabari: 'skill',
  overseer: 'science',
  sentinel: 'tech',
  // added with their own art (checked by the streamer)
  wasp: 'science',
  electro: 'science',
  'squirrel girl': 'skill',
  'moon knight': 'skill',
  'negasonic teenage warhead': 'mutant',
};
const cache = new Map<string, ChampionClass | null>();
/** MCoC class of a roulette hero, matched by its English name (exact match only). */
export function heroClass(c: Character | null | undefined): ChampionClass | null {
  if (!c) return null;
  if (cache.has(c.id)) return cache.get(c.id)!;
  const manual = OVERRIDES[c.name.toLowerCase()];
  if (manual) {
    cache.set(c.id, manual);
    return manual;
  }
  const [top] = championIndex().search(c.name, 1);
  const cls = top && top.score >= 99 ? (top.champion.class ?? null) : null;
  cache.set(c.id, cls);
  return cls;
}

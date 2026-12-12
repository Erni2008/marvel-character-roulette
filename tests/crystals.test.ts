import { describe, expect, it } from 'vitest';
import { chanceWithin, chiSquareSurvival, filterPulls, parseLog, summarize, toCsv, wilson, PRESET_CRYSTALS } from '../src/domain/crystals';
import type { Pull } from '../src/domain/crystals';

const mk = (champion: string, i: number, crystal = 'titan-7', stars?: number): Pull => ({ id: `p${i}`, champion, crystal, ts: 1_700_000_000_000 + i * 60_000, ...(stars ? { stars } : {}) });

describe('crystal statistics', () => {
  const pulls = ['hercules', 'doctordoom', 'hercules', 'knull', 'hercules', 'doctordoom'].map((c, i) => mk(c, i, 'titan-7', i % 2 ? 7 : 6));

  it('counts, rates, duplicates and droughts', () => {
    const s = summarize(pulls);
    expect(s.total).toBe(6);
    expect(s.unique).toBe(3);
    expect(s.duplicates).toBe(3);
    expect(s.champions[0]).toMatchObject({ champion: 'hercules', count: 3, rate: 0.5 });
    expect(s.champions.find((c) => c.champion === 'knull')?.since).toBe(2);
    expect(s.longestDrought).toEqual({ champion: 'knull', pulls: 2 });
    expect(s.byStars).toEqual([
      { stars: 7, count: 3 },
      { stars: 6, count: 3 },
    ]);
    expect(s.byClass.reduce((a, b) => a + b.count, 0)).toBe(6);
  });

  it('luck and fairness against a known pool', () => {
    const s = summarize(pulls, 10);
    const herc = s.champions[0];
    expect(herc.expected).toBeCloseTo(0.6);
    expect(herc.luck!).toBeGreaterThan(2);
    expect(s.fairness!.df).toBe(9);
    expect(s.fairness!.p).toBeLessThan(0.05);
  });

  it('wilson interval contains the observed rate and stays in [0,1]', () => {
    const [lo, hi] = wilson(3, 6);
    expect(lo).toBeLessThan(0.5);
    expect(hi).toBeGreaterThan(0.5);
    expect(wilson(0, 5)[0]).toBe(0);
    expect(wilson(5, 5)[1]).toBeLessThanOrEqual(1);
  });

  it('math helpers', () => {
    expect(chanceWithin(1, 4)).toBeCloseTo(0.25);
    expect(chanceWithin(10, 100)).toBeCloseTo(0.0956, 3);
    expect(chiSquareSurvival(9, 9)).toBeGreaterThan(0.35);
    expect(chiSquareSurvival(30, 9)).toBeLessThan(0.01);
  });

  it('filters by crystal and period', () => {
    const mixed = [mk('hercules', 0, 'basic-7'), mk('knull', 1, 'titan-7')];
    expect(filterPulls(mixed, 'basic-7', 'all')).toHaveLength(1);
    expect(filterPulls(mixed, 'all', '7d', mixed[1].ts + 8 * 86400000)).toHaveLength(0);
  });

  it('parses stored logs defensively and exports CSV', () => {
    const log = parseLog({ pulls: [...pulls, { bad: true }, pulls[0]], pools: { 'titan-7': 50, x: -1 }, customCrystals: [{ id: 'c1', name: 'Mine', color: '#fff' }] });
    expect(parseLog({ pulls: [{ id: 'z', crystal: 'basic-6', champion: 'knull', ts: 1 }] }).pulls).toHaveLength(0);
    expect(log.pulls).toHaveLength(6);
    expect(log.pools).toEqual({ 'titan-7': 50 });
    expect(log.customCrystals[0]).toMatchObject({ id: 'c1', nameRu: 'Mine', custom: true });
    const csv = toCsv(log.pulls, PRESET_CRYSTALS);
    expect(csv.split('\n')[0]).toBe('time,crystal,champion_id,champion,class,stars');
    expect(csv).toContain('7★ Titan,hercules,Hercules');
  });
});

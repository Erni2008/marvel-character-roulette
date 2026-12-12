import { championById } from './mcoc/champions';
import type { ChampionClass } from './mcoc/champions';

/**
 * Crystal-opening tracker: every champion pulled from a crystal is logged, and the statistics
 * (counts, observed drop rates with confidence intervals, luck versus the expected rate,
 * droughts, class and star split) are computed from that log. Stored locally, works offline.
 */

export interface CrystalType {
  id: string;
  name: string;
  nameRu: string;
  /** accent colour */
  color: string;
  /** how many champions the crystal can give (for the expected rate 1/pool); optional */
  pool?: number;
  custom?: boolean;
}

export interface Pull {
  id: string;
  crystal: string;
  champion: string;
  /** star rating of the pulled champion, if noted */
  stars?: number;
  ts: number;
}

export interface CrystalLog {
  version: 1;
  pulls: Pull[];
  customCrystals: CrystalType[];
  /** pool size overrides for preset crystals */
  pools: Record<string, number>;
  lastCrystal: string;
}

export const CRYSTAL_KEY = 'character-roulette:crystals:v2';
export const MAX_PULLS = 20000;

/** Only 7★ crystals are tracked: every pull is a 7★ champion. */
export const PRESET_CRYSTALS: CrystalType[] = [
  { id: 'basic-7', name: '7★ Basic', nameRu: '7★ Базовый', color: '#a46bff' },
  { id: 'titan-7', name: '7★ Titan', nameRu: '7★ Титан', color: '#2fd6a0' },
];
export const CRYSTAL_IDS = new Set(PRESET_CRYSTALS.map((c) => c.id));

export function emptyLog(): CrystalLog {
  return { version: 1, pulls: [], customCrystals: [], pools: {}, lastCrystal: PRESET_CRYSTALS[0].id };
}

let seq = 0;
export function newPullId(): string {
  seq += 1;
  return `p${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

function validPull(p: unknown): p is Pull {
  if (!p || typeof p !== 'object') return false;
  const x = p as Record<string, unknown>;
  return (
    typeof x.id === 'string' &&
    typeof x.crystal === 'string' &&
    typeof x.champion === 'string' &&
    typeof x.ts === 'number' &&
    Number.isFinite(x.ts) &&
    (x.stars === undefined || (typeof x.stars === 'number' && x.stars >= 1 && x.stars <= 7))
  );
}

/** Accepts the stored / exported JSON; drops anything malformed instead of failing. */
export function parseLog(raw: unknown): CrystalLog {
  const base = emptyLog();
  if (!raw || typeof raw !== 'object') return base;
  const d = raw as Partial<CrystalLog>;
  const customCrystals = Array.isArray(d.customCrystals)
    ? d.customCrystals.filter((c): c is CrystalType => !!c && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.color === 'string').map((c) => ({ ...c, nameRu: c.nameRu || c.name, custom: true }))
    : [];
  const pools: Record<string, number> = {};
  if (d.pools && typeof d.pools === 'object')
    for (const [k, v] of Object.entries(d.pools)) if (typeof v === 'number' && v >= 1 && v <= 1000) pools[k] = Math.round(v);
  const seen = new Set<string>();
  const pulls = (Array.isArray(d.pulls) ? d.pulls : [])
    .filter(validPull)
    .filter((p) => CRYSTAL_IDS.has(p.crystal))
    .filter((p) => !seen.has(p.id) && (seen.add(p.id), true))
    .sort((a, b) => a.ts - b.ts)
    .slice(-MAX_PULLS);
  return {
    version: 1,
    pulls,
    customCrystals,
    pools,
    lastCrystal: typeof d.lastCrystal === 'string' && CRYSTAL_IDS.has(d.lastCrystal) ? d.lastCrystal : base.lastCrystal,
  };
}

export function loadLog(storage: Pick<Storage, 'getItem'> | undefined): CrystalLog {
  try {
    const raw = storage?.getItem(CRYSTAL_KEY);
    return raw ? parseLog(JSON.parse(raw)) : emptyLog();
  } catch {
    return emptyLog();
  }
}

export function saveLog(storage: Pick<Storage, 'setItem'> | undefined, log: CrystalLog): boolean {
  try {
    storage?.setItem(CRYSTAL_KEY, JSON.stringify(log));
    return true;
  } catch {
    return false;
  }
}

export function allCrystals(log: CrystalLog): CrystalType[] {
  return [...PRESET_CRYSTALS, ...log.customCrystals].map((c) => (log.pools[c.id] ? { ...c, pool: log.pools[c.id] } : c));
}

// ---------------------------------------------------------------- statistics

/** Wilson score interval for a proportion (95% by default). Honest even for tiny samples. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n <= 0) return [0, 0];
  const p = k / n,
    z2 = z * z,
    den = 1 + z2 / n,
    centre = (p + z2 / (2 * n)) / den,
    half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export interface ChampionStat {
  champion: string;
  count: number;
  /** observed share of pulls */
  rate: number;
  ci: [number, number];
  /** expected count from the crystal pool (1/pool per pull), if known */
  expected?: number;
  /** z-score of observed vs expected: > 0 = lucky (more often than chance) */
  luck?: number;
  first: number;
  last: number;
  /** pulls (in the filtered log) since this champion last dropped */
  since: number;
  maxStars?: number;
}

export interface Period {
  id: 'all' | '30d' | '7d' | 'today';
}

export function filterPulls(pulls: readonly Pull[], crystal: string | 'all', period: Period['id'], now = Date.now()): Pull[] {
  const day = 86400000;
  const from =
    period === 'today' ? new Date(new Date(now).toDateString()).getTime() : period === '7d' ? now - 7 * day : period === '30d' ? now - 30 * day : -Infinity;
  return pulls.filter((p) => (crystal === 'all' || p.crystal === crystal) && p.ts >= from);
}

export interface Summary {
  total: number;
  unique: number;
  /** pulls that repeated an already-pulled champion */
  duplicates: number;
  duplicateRate: number;
  champions: ChampionStat[];
  byClass: { cls: ChampionClass | 'unknown'; count: number }[];
  byStars: { stars: number; count: number }[];
  byCrystal: { crystal: string; count: number }[];
  /** pulls per calendar day, oldest first (last 30 days with data) */
  daily: { day: string; count: number }[];
  /** chi-square goodness-of-fit vs a uniform pool, when the pool size is known */
  fairness?: { chi2: number; df: number; p: number };
  longestDrought?: { champion: string; pulls: number };
}

const CLASSES: (ChampionClass | 'unknown')[] = ['cosmic', 'tech', 'mutant', 'skill', 'science', 'mystic', 'unknown'];

export function summarize(pulls: readonly Pull[], pool?: number): Summary {
  const n = pulls.length;
  const map = new Map<string, ChampionStat>();
  const cls = new Map<string, number>(),
    stars = new Map<number, number>(),
    crystals = new Map<string, number>(),
    days = new Map<string, number>();
  let duplicates = 0;
  pulls.forEach((p, i) => {
    let s = map.get(p.champion);
    if (s) duplicates++;
    else {
      s = { champion: p.champion, count: 0, rate: 0, ci: [0, 0], first: p.ts, last: p.ts, since: 0 };
      map.set(p.champion, s);
    }
    s.count++;
    s.last = p.ts;
    s.since = n - 1 - i;
    if (p.stars) s.maxStars = Math.max(s.maxStars ?? 0, p.stars);
    const c = championById.get(p.champion)?.class ?? 'unknown';
    cls.set(c, (cls.get(c) ?? 0) + 1);
    if (p.stars) stars.set(p.stars, (stars.get(p.stars) ?? 0) + 1);
    crystals.set(p.crystal, (crystals.get(p.crystal) ?? 0) + 1);
    const d = new Date(p.ts),
      key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    days.set(key, (days.get(key) ?? 0) + 1);
  });
  const p0 = pool && pool > 0 ? 1 / pool : undefined;
  const champions = [...map.values()]
    .map((s) => {
      const out: ChampionStat = { ...s, rate: s.count / n, ci: wilson(s.count, n) };
      if (p0) {
        out.expected = n * p0;
        const sd = Math.sqrt(n * p0 * (1 - p0));
        out.luck = sd > 0 ? (s.count - n * p0) / sd : 0;
      }
      return out;
    })
    .sort((a, b) => b.count - a.count || b.last - a.last);

  let fairness: Summary['fairness'];
  if (pool && pool > 1 && n > 0) {
    // unseen champions contribute (0 - E)^2 / E each
    const e = n / pool;
    let chi2 = (pool - map.size) * e;
    for (const s of map.values()) chi2 += ((s.count - e) * (s.count - e)) / e;
    const df = pool - 1;
    fairness = { chi2, df, p: chiSquareSurvival(chi2, df) };
  }
  const drought = champions.filter((c) => c.count > 0).sort((a, b) => b.since - a.since)[0];
  return {
    total: n,
    unique: map.size,
    duplicates,
    duplicateRate: n ? duplicates / n : 0,
    champions,
    byClass: CLASSES.map((c) => ({ cls: c, count: cls.get(c) ?? 0 })).filter((x) => x.count > 0),
    byStars: [...stars.entries()].map(([s, count]) => ({ stars: s, count })).sort((a, b) => b.stars - a.stars),
    byCrystal: [...crystals.entries()].map(([crystal, count]) => ({ crystal, count })).sort((a, b) => b.count - a.count),
    daily: [...days.entries()].map(([day, count]) => ({ day, count })).sort((a, b) => a.day.localeCompare(b.day)).slice(-30),
    fairness,
    longestDrought: drought && drought.since > 0 ? { champion: drought.champion, pulls: drought.since } : undefined,
  };
}

/** P(X ≥ x) for chi-square with k degrees of freedom (Wilson–Hilferty normal approximation). */
export function chiSquareSurvival(x: number, k: number): number {
  if (k <= 0) return 1;
  if (x <= 0) return 1;
  const z = (Math.cbrt(x / k) - (1 - 2 / (9 * k))) / Math.sqrt(2 / (9 * k));
  return 1 - normalCdf(z);
}

export function normalCdf(z: number): number {
  // Abramowitz–Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2),
    y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Chance to get a given champion at least once in the next `k` pulls from a pool of `pool`. */
export function chanceWithin(k: number, pool: number): number {
  return pool > 0 ? 1 - Math.pow(1 - 1 / pool, k) : 0;
}

// ---------------------------------------------------------------- export

export function toCsv(pulls: readonly Pull[], crystals: CrystalType[]): string {
  const name = new Map(crystals.map((c) => [c.id, c.name]));
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows = pulls.map((p) =>
    [new Date(p.ts).toISOString(), esc(name.get(p.crystal) ?? p.crystal), p.champion, esc(championById.get(p.champion)?.name ?? p.champion), championById.get(p.champion)?.class ?? '', p.stars ?? ''].join(','),
  );
  return ['time,crystal,champion_id,champion,class,stars', ...rows].join('\n') + '\n';
}

import { ArrowLeft, Download, Gem, History, Minus, Plus, Search, Trash2, Undo2, Upload, X } from 'lucide-react';
import { AnimatePresence, motion as m } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties } from 'react';
import { useGame } from '../app/Store';
import { MetallicButton } from '../components/Cinematic';
import { championLabel, ChampionThumb, searchChampions } from '../components/ChampionSuggest';
import { filterPulls, loadLog, newPullId, parseLog, PRESET_CRYSTALS, saveLog, summarize, toCsv } from '../domain/crystals';
import type { CrystalLog, Pull } from '../domain/crystals';
import { championById, champions } from '../domain/mcoc/champions';
import type { Champion } from '../domain/mcoc/champions';
import '../styles/crystals.css';

const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
const CLASS_COLOR: Record<string, string> = {
  cosmic: '#3fd6ff', tech: '#4d8dff', mutant: '#ffd23f', skill: '#ff4d4d', science: '#5dff7a', mystic: '#c46bff', unknown: '#8a93a6',
};
const CLASS_NAME: Record<string, [string, string]> = {
  cosmic: ['Cosmic', 'Космос'], tech: ['Tech', 'Техника'], mutant: ['Mutant', 'Мутант'], skill: ['Skill', 'Навык'],
  science: ['Science', 'Наука'], mystic: ['Mystic', 'Мистика'], unknown: ['Unknown', '—'],
};
type View = 'basic-7' | 'titan-7' | 'all';

function pct(x: number): string {
  const v = x * 100;
  return `${v >= 10 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')}%`;
}
function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Faceted 7★ crystal, coloured by --c. */
function CrystalArt({ className = '' }: { className?: string }) {
  const id = useMemo(() => `cg${Math.random().toString(36).slice(2, 8)}`, []);
  return (
    <svg className={`cr-crystal ${className}`} viewBox="0 0 100 120" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'color-mix(in srgb, var(--c) 35%, white)' }} />
          <stop offset="1" style={{ stopColor: 'var(--c)' }} />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--c)' }} />
          <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--c) 35%, black)' }} />
        </linearGradient>
      </defs>
      <polygon points="50,4 88,32 50,44" fill={`url(#${id}a)`} />
      <polygon points="50,4 12,32 50,44" style={{ fill: 'color-mix(in srgb, var(--c) 55%, white)' }} />
      <polygon points="12,32 50,44 50,116 12,84" fill={`url(#${id}b)`} />
      <polygon points="88,32 50,44 50,116 88,84" style={{ fill: 'color-mix(in srgb, var(--c) 55%, black)' }} />
      <polygon points="50,44 50,116 30,96 30,52" style={{ fill: 'rgba(255,255,255,0.12)' }} />
      <polyline points="12,32 50,44 88,32" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="1.2" />
      <line x1="50" y1="44" x2="50" y2="116" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
      <polygon points="50,4 88,32 88,84 50,116 12,84 12,32" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1.6" strokeLinejoin="round" />
      <path className="cr-crystal-shine" d="M22 40 L30 36 L30 78 L22 74 Z" fill="rgba(255,255,255,0.55)" />
    </svg>
  );
}

/** "Кристаллы": 7★ Basic / 7★ Titan opening tracker. Tap + / − on a champion; % is the share among dropped champions. */
export default function Crystals() {
  const { t, navigate, settings, motion } = useGame();
  const lang = settings.language;
  const [log, setLog] = useState<CrystalLog>(() => loadLog(storage));
  const [view, setView] = useState<View>(() => (log.lastCrystal === 'titan-7' ? 'titan-7' : 'basic-7'));
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [sort, setSort] = useState<'count' | 'recent' | 'name'>('count');
  const [bump, setBump] = useState<{ id: string; d: 1 | -1; key: number } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!saveLog(storage, log)) setNote(t('Storage is full — export your log.', 'Хранилище заполнено — сделайте экспорт.'));
  }, [log, t]);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(query), 120);
    return () => clearTimeout(id);
  }, [query]);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(null), 3500);
    return () => clearTimeout(id);
  }, [note]);

  const crystal = view === 'all' ? null : PRESET_CRYSTALS.find((c) => c.id === view)!;
  const accent = crystal?.color ?? '#ffd27a';
  const cname = (id: string) => {
    const c = PRESET_CRYSTALS.find((x) => x.id === id);
    return c ? (lang === 'ru' ? c.nameRu : c.name) : id;
  };

  const pulls = useMemo(() => filterPulls(log.pulls, view, 'all'), [log.pulls, view]);
  const stats = useMemo(() => summarize(pulls), [pulls]);
  const totals = useMemo(() => {
    const out: Record<string, number> = { all: log.pulls.length };
    for (const c of PRESET_CRYSTALS) out[c.id] = log.pulls.filter((p) => p.crystal === c.id).length;
    return out;
  }, [log.pulls]);
  /** per-crystal counts for the "all" view */
  const split = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    for (const p of log.pulls) {
      const r = map.get(p.champion) ?? {};
      r[p.crystal] = (r[p.crystal] ?? 0) + 1;
      map.set(p.champion, r);
    }
    return map;
  }, [log.pulls]);
  const statById = useMemo(() => new Map(stats.champions.map((s) => [s.champion, s])), [stats.champions]);

  // Tiles: the champions that dropped; while searching, every matching champion (to add new ones).
  const tiles = useMemo(() => {
    const q = debounced.trim();
    let list: Champion[];
    if (q.length >= 1) {
      const found = q.length >= 2 ? searchChampions(q).map((x) => x.champion) : [];
      const extra = champions.filter((c) => statById.has(c.id) && !found.includes(c) && (c.name + ' ' + (c.nameRu ?? '')).toLowerCase().includes(q.toLowerCase()));
      list = [...found, ...extra];
    } else {
      list = stats.champions.map((s) => championById.get(s.champion)).filter((c): c is Champion => !!c);
      if (sort === 'name') list.sort((a, b) => championLabel(a, lang).localeCompare(championLabel(b, lang)));
      if (sort === 'recent') list.sort((a, b) => (statById.get(b.id)?.last ?? 0) - (statById.get(a.id)?.last ?? 0));
    }
    return list;
  }, [debounced, stats.champions, statById, sort, lang]);

  const plus = (c: Champion) => {
    if (!crystal) return;
    const pull: Pull = { id: newPullId(), crystal: crystal.id, champion: c.id, stars: 7, ts: Date.now() };
    setLog((l) => ({ ...l, lastCrystal: crystal.id, pulls: [...l.pulls, pull] }));
    setBump({ id: c.id, d: 1, key: Date.now() });
  };
  const minus = (c: Champion) => {
    if (!crystal) return;
    setLog((l) => {
      for (let i = l.pulls.length - 1; i >= 0; i--)
        if (l.pulls[i].champion === c.id && l.pulls[i].crystal === crystal.id) return { ...l, pulls: [...l.pulls.slice(0, i), ...l.pulls.slice(i + 1)] };
      return l;
    });
    setBump({ id: c.id, d: -1, key: Date.now() });
  };
  const undo = () => setLog((l) => ({ ...l, pulls: l.pulls.slice(0, -1) }));
  const removePull = (id: string) => setLog((l) => ({ ...l, pulls: l.pulls.filter((p) => p.id !== id) }));
  const reset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 3000);
      return;
    }
    download(`crystals-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(log, null, 1), 'application/json');
    setLog((l) => ({ ...l, pulls: view === 'all' ? [] : l.pulls.filter((p) => p.crystal !== view) }));
    setConfirmReset(false);
  };
  const importJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const incoming = parseLog(JSON.parse(await f.text()));
      setLog((l) => parseLog({ ...l, pulls: [...l.pulls, ...incoming.pulls] }));
      setNote(t(`Imported ${incoming.pulls.length}`, `Импортировано: ${incoming.pulls.length}`));
    } catch {
      setNote(t('Not a crystal log file.', 'Это не файл журнала кристаллов.'));
    }
  };

  const top = stats.champions[0];
  const maxCount = top?.count ?? 1;
  const podium = stats.champions.slice(0, 3).flatMap((s) => {
    const c = championById.get(s.champion);
    return c ? [{ c, count: s.count, rate: s.rate }] : [];
  });
  const rankOf = new Map(stats.champions.map((s, i) => [s.champion, i + 1]));
  const history = useMemo(() => [...pulls].reverse().slice(0, 40), [pulls]);
  const clsTotal = stats.byClass.reduce((a, b) => a + b.count, 0) || 1;
  const searching = debounced.trim().length > 0;

  return (
    <section className="utility-screen crystals-screen" style={{ '--cry': accent } as CSSProperties}>
      <header className="utility-header page-head">
        <MetallicButton tone="silver" shape="tile" className="back-control" aria-label={t('Back', 'Назад')} onClick={() => navigate('home')}>
          <ArrowLeft />
        </MetallicButton>
        <div className="page-title">
          <span className="cw-live cr-kicker" aria-hidden="true">
            <Gem size={12} /> 7★
          </span>
          <h1 className="metallic-title">{t('CRYSTAL STATS', 'СТАТИСТИКА КРИСТАЛЛОВ')}</h1>
          <p>{t('7★ champions only · tap + when a champion drops', 'Только 7★ чемпионы · нажимайте + когда чемпион выпал')}</p>
        </div>
      </header>

      {/* crystal switch */}
      <div className="cr-tabs" role="tablist" aria-label={t('Crystal', 'Кристалл')}>
        {PRESET_CRYSTALS.map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={view === c.id}
            className={`cr-tab ${view === c.id ? 'is-on' : ''}`}
            style={{ '--c': c.color } as CSSProperties}
            onClick={() => setView(c.id as View)}
          >
            <span className="cr-gem" aria-hidden="true">
              <CrystalArt />
            </span>
            <span className="cr-tab-text">
              <b>{lang === 'ru' ? c.nameRu : c.name}</b>
              <small>{t('crystal', 'кристалл')}</small>
            </span>
            <em>{totals[c.id]}</em>
          </button>
        ))}
        <button role="tab" aria-selected={view === 'all'} className={`cr-tab cr-tab-all ${view === 'all' ? 'is-on' : ''}`} style={{ '--c': '#ffd27a' } as CSSProperties} onClick={() => setView('all')}>
          <span className="cr-tab-text">
            <b>{t('Both', 'Всего')}</b>
            <small>{t('summary', 'сводка')}</small>
          </span>
          <em>{totals.all}</em>
        </button>
      </div>

      {/* hero: crystal + key numbers */}
      <div className="cr-hero" style={{ '--c': accent } as CSSProperties}>
        <div className="cr-hero-art" aria-hidden="true">
          <span className="cr-hero-halo" />
          {view === 'all' ? (
            <span className="cr-hero-pair">
              {PRESET_CRYSTALS.map((k) => (
                <span key={k.id} style={{ '--c': k.color } as CSSProperties}>
                  <CrystalArt />
                </span>
              ))}
            </span>
          ) : (
            <CrystalArt className="is-big" />
          )}
          <span className="cr-hero-stars">★★★★★★★</span>
        </div>
        <div className="cr-hero-main">
          <small>{crystal ? cname(crystal.id) : t('Both crystals', 'Оба кристалла')}</small>
          <div className="cr-hero-total">
            <b>{stats.total}</b>
            <span>{t('opened', 'открыто')}</span>
          </div>
          <div className="cr-hero-chips">
            <span>
              <b>{stats.unique}</b> {t('different', 'разных')}
            </span>
            <span>
              <b>{stats.duplicates}</b> {t('repeats', 'повторов')}
            </span>
            <span>
              <b>{stats.unique ? pct(stats.unique / Math.max(1, stats.total)) : '—'}</b> {t('new rate', 'новых')}
            </span>
          </div>
        </div>
        {podium.length > 0 && (
          <ol className="cr-podium" aria-label={t('Top drops', 'Чаще всех')}>
            {podium.map(({ c, count, rate }, i) => (
              <li key={c.id} className={`r${i + 1}`} style={{ '--k': CLASS_COLOR[c.class ?? 'unknown'] } as CSSProperties}>
                <span className="cr-pod-medal">{i + 1}</span>
                <ChampionThumb champion={c} />
                <b title={championLabel(c, lang)}>{championLabel(c, lang)}</b>
                <small>
                  ×{count} · {pct(rate)}
                </small>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* toolbar */}
      <div className="cr-toolbar">
        <label className="cr-search">
          <Search size={17} />
          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && crystal) {
                // first champion for what is typed right now (not the debounced list), then close the results
                const q = query.trim();
                const first = q.length >= 2 ? searchChampions(q)[0]?.champion : tiles[0];
                if (first) {
                  plus(first);
                  setQuery('');
                  setDebounced('');
                }
              }
              if (e.key === 'Escape') setQuery('');
            }}
            placeholder={crystal ? t('Who dropped? Find a champion… (Enter = +1)', 'Кто выпал? Найдите чемпиона… (Enter = +1)') : t('Find a champion…', 'Найти чемпиона…')}
            aria-label={t('Find a champion', 'Найти чемпиона')}
            autoComplete="off"
          />
          {query && (
            <button onClick={() => setQuery('')} aria-label={t('Clear', 'Очистить')}>
              <X size={15} />
            </button>
          )}
        </label>
        {!searching && (
          <div className="cr-seg" role="radiogroup" aria-label={t('Sort', 'Сортировка')}>
            {(
              [
                ['count', t('Most', 'Чаще')],
                ['recent', t('Recent', 'Недавние')],
                ['name', t('Name', 'Имя')],
              ] as const
            ).map(([id, label]) => (
              <button key={id} role="radio" aria-checked={sort === id} className={sort === id ? 'is-on' : ''} onClick={() => setSort(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="cr-tools">
          <button onClick={undo} disabled={!log.pulls.length} title={t('Undo last', 'Отменить последнее')}>
            <Undo2 size={16} />
          </button>
          <button onClick={() => download(`crystals-7star-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(log.pulls, PRESET_CRYSTALS), 'text/csv')} disabled={!log.pulls.length} title="CSV">
            <Download size={16} />
          </button>
          <button onClick={() => file.current?.click()} title={t('Import JSON', 'Импорт JSON')}>
            <Upload size={16} />
          </button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={importJson} />
          <button className={`cr-danger ${confirmReset ? 'is-armed' : ''}`} onClick={reset} disabled={!pulls.length} title={t('Reset', 'Сбросить')}>
            <Trash2 size={16} />
            {confirmReset && <span>{t('Sure?', 'Точно?')}</span>}
          </button>
        </div>
      </div>
      {note && <p className="cr-note">{note}</p>}
      {searching && !crystal && <p className="cr-note">{t('Pick 7★ Basic or 7★ Titan to add drops.', 'Выберите 7★ Базовый или 7★ Титан, чтобы добавлять выпадения.')}</p>}

      {/* champion grid */}
      {tiles.length === 0 ? (
        <div className="cr-empty">
          <Gem size={44} />
          <p>
            {searching
              ? t('No champion found', 'Чемпион не найден')
              : t('Nothing yet. Type the champion you opened above and press Enter — or tap +.', 'Пока пусто. Введите выпавшего чемпиона в поиске и нажмите Enter — или +.')}
          </p>
        </div>
      ) : (
        <ul className="cr-grid">
          {tiles.map((c) => {
            const s = statById.get(c.id),
              count = s?.count ?? 0,
              share = stats.total ? count / stats.total : 0,
              cls = c.class ?? 'unknown',
              sp = split.get(c.id),
              hit = bump?.id === c.id;
            return (
              <li key={c.id} className={`cr-tile ${count ? '' : 'is-zero'}`} style={{ '--c': CLASS_COLOR[cls] } as CSSProperties}>
                <div className="cr-portrait">
                  {count > 0 && !searching && rankOf.get(c.id)! <= 3 && <span className={`cr-rank r${rankOf.get(c.id)}`}>{rankOf.get(c.id)}</span>}
                  <ChampionThumb champion={c} />
                  <AnimatePresence>
                    {hit && motion && (
                      <m.span
                        key={bump!.key}
                        className={`cr-pop ${bump!.d > 0 ? 'up' : 'down'}`}
                        initial={{ opacity: 1, y: 0, scale: 0.8 }}
                        animate={{ opacity: 0, y: -34, scale: 1.2 }}
                        transition={{ duration: 0.7 }}
                      >
                        {bump!.d > 0 ? '+1' : '−1'}
                      </m.span>
                    )}
                  </AnimatePresence>
                  <span className={`cr-count ${hit ? 'is-hit' : ''}`} key={hit ? bump!.key : 'c'}>
                    {count}
                  </span>
                </div>
                <div className="cr-name">
                  <b title={championLabel(c, lang)}>{championLabel(c, lang)}</b>
                  <small>{CLASS_NAME[cls][lang === 'ru' ? 1 : 0]}</small>
                </div>
                <div className="cr-share" title={t('Share among dropped champions', 'Доля среди выпавших чемпионов')}>
                  <i style={{ width: `${(count / maxCount) * 100}%` }} />
                  <em>{count ? pct(share) : '—'}</em>
                </div>
                {crystal ? (
                  <div className="cr-pm">
                    <button className="cr-minus" onClick={() => minus(c)} disabled={!count} aria-label={t(`Remove one ${c.name}`, `Убрать одного: ${championLabel(c, lang)}`)}>
                      <Minus size={18} />
                    </button>
                    <button className="cr-plus" onClick={() => plus(c)} aria-label={t(`Add ${c.name}`, `Добавить: ${championLabel(c, lang)}`)}>
                      <Plus size={18} />
                    </button>
                  </div>
                ) : (
                  <div className="cr-split">
                    {PRESET_CRYSTALS.map((k) => (
                      <span key={k.id} style={{ '--k': k.color } as CSSProperties}>
                        <i /> {sp?.[k.id] ?? 0}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {stats.total > 0 && !searching && (
        <div className="cr-bottom">
          <div className="cr-panel">
            <h3 className="cr-h">{t('By class', 'По классам')}</h3>
            <div className="cr-stack">
              {stats.byClass.map((c) => (
                <i key={c.cls} style={{ flexGrow: c.count, background: CLASS_COLOR[c.cls] }} />
              ))}
            </div>
            <ul className="cr-legend">
              {stats.byClass.map((c) => (
                <li key={c.cls}>
                  <i style={{ background: CLASS_COLOR[c.cls] }} />
                  {CLASS_NAME[c.cls][lang === 'ru' ? 1 : 0]} <b>{c.count}</b> <small>{pct(c.count / clsTotal)}</small>
                </li>
              ))}
            </ul>
          </div>
          <div className="cr-panel cr-history">
            <h3 className="cr-h">
              <History size={15} /> {t('Latest drops', 'Последние выпадения')}
            </h3>
            <ol>
              {history.map((p) => {
                const c = championById.get(p.champion);
                const col = PRESET_CRYSTALS.find((k) => k.id === p.crystal)?.color;
                return (
                  <li key={p.id} style={{ '--c': col } as CSSProperties}>
                    {c && <ChampionThumb champion={c} />}
                    <span>
                      <b>{c ? championLabel(c, lang) : p.champion}</b>
                      <small>{cname(p.crystal)}</small>
                    </span>
                    <time dateTime={new Date(p.ts).toISOString()}>
                      {new Date(p.ts).toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </time>
                    <button onClick={() => removePull(p.id)} aria-label={t('Delete', 'Удалить')}>
                      <X size={14} />
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      )}
    </section>
  );
}

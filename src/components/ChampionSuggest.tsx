import { useEffect, useRef, useState } from 'react';
import { championImage, championIndex } from '../domain/mcoc/champions';
import type { Champion, Match } from '../domain/mcoc/champions';
import { asset } from '../domain/identity';

/** Debounced champion search. Results are memoised per query so repeated typing costs nothing. */
const memo = new Map<string, Match[]>();
export function searchChampions(text: string): Match[] {
  const q = text.trim().toLowerCase();
  if (q.length < 2) return [];
  let hit = memo.get(q);
  if (!hit) {
    hit = championIndex().search(q, 8);
    if (memo.size > 400) memo.clear();
    memo.set(q, hit);
  }
  return hit;
}

export function useChampionSearch(text: string, delay = 140): Match[] {
  const [matches, setMatches] = useState<Match[]>([]);
  useEffect(() => {
    if (text.trim().length < 2) {
      setMatches([]);
      return;
    }
    const t = window.setTimeout(() => setMatches(searchChampions(text)), delay);
    return () => window.clearTimeout(t);
  }, [text, delay]);
  return matches;
}

export function championLabel(c: Champion, language: 'en' | 'ru', typed = ''): string {
  // answer in the script the user typed in; otherwise the app language
  const cyr = /[а-яё]/i.test(typed) || (!typed && language === 'ru');
  return cyr && c.nameRu ? c.nameRu : c.name;
}

const CLASS_RU: Record<string, string> = { cosmic: 'Космос', mystic: 'Мистика', science: 'Наука', mutant: 'Мутант', skill: 'Навык', tech: 'Техника' };

/** Portrait that falls back from the bundled file to the remote one, then to a monogram. */
export function ChampionThumb({ champion, className = '' }: { champion: Champion; className?: string }) {
  const [stage, setStage] = useState(0);
  useEffect(() => setStage(0), [champion.id]);
  const srcs = [championImage(champion), champion.portraitUrl].filter((s, i, a) => a.indexOf(s) === i);
  if (stage >= srcs.length) return <i className={`mcoc-thumb mcoc-thumb-missing ${className}`}>{champion.name.slice(0, 1)}</i>;
  return (
    <img
      className={`mcoc-thumb ${className}`}
      src={asset(srcs[stage])}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setStage((s) => s + 1)}
    />
  );
}

export function SuggestionList({
  matches,
  active,
  language,
  onPick,
  onHover,
  note,
  id,
}: {
  matches: Match[];
  active: number;
  language: 'en' | 'ru';
  onPick: (c: Champion) => void;
  onHover?: (i: number) => void;
  note?: string;
  id?: string;
}) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  if (!matches.length) return null;
  return (
    <div className="mcoc-suggest" role="presentation">
      {note && <p className="mcoc-suggest-note">{note}</p>}
      <ul ref={list} role="listbox" id={id}>
        {matches.map((m, i) => {
          const c = m.champion,
            ru = language === 'ru';
          return (
            <li
              key={c.id}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'is-active' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => onHover?.(i)}
              onClick={() => onPick(c)}
            >
              <ChampionThumb champion={c} />
              <span className="mcoc-suggest-name">
                <b>{ru && c.nameRu ? c.nameRu : c.name}</b>
                <small>
                  {ru && c.nameRu ? c.name : c.nameRu ?? ''}
                  {c.class && <em className={`mcoc-class mcoc-${c.class}`}>{ru ? CLASS_RU[c.class] : c.class}</em>}
                </small>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

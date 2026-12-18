import { AnimatePresence, motion as m } from 'motion/react';
import { MessageCircle, Trophy } from 'lucide-react';
import { useShared } from '../app/useShared';
import type { ChatRound, ChatRow } from '../app/chat';

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * The chat's side of a round, on the Guess screen (stream and tablet): how to play, who already
 * got it (names only — never the answer), and once the round is decided, who was first and the
 * game's chat leaderboard.
 */
export default function ChatHud({ roundKey, settled, t, motion }: { roundKey: string; settled: boolean; t: (en: string, ru: string) => string; motion: boolean }) {
  const [on] = useShared('chat.on', false),
    [r] = useShared<ChatRound | null>('chat.round', null),
    [board] = useShared<ChatRow[]>('chat.board', []);
  if (!on) return null;
  const round = r && r.key === roundKey ? r : null,
    guessers = round?.guessers ?? [],
    first = guessers[0],
    // the card is open (round decided, or the first right answer opened it): who was first can show
    decided = (settled && !!round?.closedAt) || !!round?.revealedByChat,
    beatStreamer = decided && round?.outcome === 'correct' && first && first.at < (round?.closedAt ?? 0);
  return (
    <m.aside
      className={`chat-hud ${decided ? 'is-decided' : ''}`}
      initial={motion ? { opacity: 0, x: -24 } : false}
      animate={{ opacity: 1, x: 0 }}
      aria-live="polite"
    >
      <header>
        <MessageCircle size={16} />
        <span>{t('CHAT GUESSES', 'ЧАТ УГАДЫВАЕТ')}</span>
        <b className="chat-count">
          {t('got it', 'угадали')}: {round?.count ?? 0}
        </b>
      </header>
      {!decided && (
        <p className="chat-how">
          {t('Type in chat', 'Пиши в чат')} <kbd>!г {t('hero name', 'имя героя')}</kbd>
        </p>
      )}
      {decided && first && (
        <m.div className="chat-first" initial={motion ? { scale: 0.7, opacity: 0 } : false} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.35 }}>
          <span>{t('FIRST', 'ПЕРВЫМ УГАДАЛ')}</span>
          <strong>{first.name}</strong>
          <small>
            {t('in', 'за')} {clock(first.at - (round?.openedAt ?? first.at))}
            {beatStreamer ? ` · ${t('faster than the streamer!', 'раньше стримера!')}` : ''}
          </small>
        </m.div>
      )}
      {decided && !first && <p className="chat-how">{t('Nobody in chat got this one', 'Чат не угадал этого героя')}</p>}
      <ul className="chat-names">
        <AnimatePresence initial={false}>
          {(decided ? guessers.slice(1, 7) : guessers.slice(-6).reverse()).map((g) => (
            <m.li key={g.id} layout={motion} initial={motion ? { opacity: 0, y: -10, scale: 0.9 } : false} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }}>
              <i>✓</i> {g.name}
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
      {decided && board.length > 0 && (
        <ol className="chat-board">
          <li className="cb-title">
            <Trophy size={13} /> {t('CHAT TOP', 'ТОП ЧАТА')}
          </li>
          {board.slice(0, 5).map((row, i) => (
            <li key={row.id}>
              <span className="cb-place">{i + 1}</span>
              <span className="cb-name">{row.name}</span>
              <b>{row.pts}</b>
            </li>
          ))}
        </ol>
      )}
    </m.aside>
  );
}

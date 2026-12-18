import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion as m } from 'motion/react';
import { MessageCircle, Trophy } from 'lucide-react';
import { useShared } from '../app/useShared';
import type { ChatRound, ChatRow } from '../app/chat';
import { answerLabel, getChatStatus, subscribeChat } from '../app/chat';
import type { Character } from '../domain/game';

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Tablet: the chat's progress in the header — who already got this hero (newest first), and once
 * the round is decided, who was first. The stream has the full panel; this is the host's copy.
 */
export default function ChatChip({ roundKey, settled, hero, t }: { roundKey: string; settled: boolean; hero?: Character | null; t: (en: string, ru: string) => string }) {
  const [on] = useShared('chat.on', false),
    [r] = useShared<ChatRound | null>('chat.round', null),
    [board] = useShared<ChatRow[]>('chat.board', []),
    [open, setOpen] = useState(false),
    status = useSyncExternalStore(subscribeChat, getChatStatus),
    box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  if (!on) return null;
  // the host must see at once when the chat stopped counting (no key, quota, stream not found)
  const problem =
    status.state === 'setup'
      ? t('Chat: add the API key and channel in Settings', 'Чат: укажи API-ключ и канал в Настройках')
      : status.state === 'error'
        ? `${t('Chat', 'Чат')}: ${status.detail ?? t('error', 'ошибка')}`
        : null;
  const round = r && r.key === roundKey ? r : null,
    guessers = round?.guessers ?? [],
    first = guessers[0],
    shown = [...guessers].reverse().slice(0, 2),
    more = guessers.length - shown.length;
  return (
    <div className="chat-strip-wrap" ref={box}>
    {problem && <div className="chat-alert" role="alert">⚠ {problem}</div>}
    <button type="button" className={`chat-strip ${guessers.length ? 'has' : ''}`} aria-live="polite" aria-expanded={open} title={t('Chat guesses', 'Чат угадывает')} onClick={() => setOpen(!open)}>
      <span className="cs-head">
        <MessageCircle size={14} /> {t('Chat', 'Чат')} <b>{guessers.length}</b>
      </span>
      {settled && first ? (
        <m.span key="first" className="cs-first" initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }}>
          <Trophy size={13} /> {first.name}
        </m.span>
      ) : guessers.length === 0 ? (
        <span className="cs-empty">{t('nobody yet', 'пока никто')}</span>
      ) : (
        <span className="cs-names">
          <AnimatePresence initial={false}>
            {shown.map((g) => (
              <m.span key={g.id} className="cs-name" initial={{ opacity: 0, y: -8, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }}>
                ✓ {g.name}
              </m.span>
            ))}
          </AnimatePresence>
          {more > 0 && <span className="cs-more">+{more}</span>}
        </span>
      )}
    </button>
      <AnimatePresence>
        {open && (
          <m.div className="chat-pop" initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}>
            {hero && (
              <p className="cp-answer">
                {t('Counts as right', 'Засчитывается')}: <b>!г {answerLabel(hero)}</b>
              </p>
            )}
            <h4>
              {t('Got this hero', 'Угадали этого героя')} · {guessers.length}
            </h4>
            {guessers.length ? (
              <ol className="cp-list">
                {guessers.map((g, i) => (
                  <li key={g.id}>
                    <span className="cp-place">{i + 1}</span>
                    <span className="cp-name">{g.name}</span>
                    <small>{clock(g.at - (round?.openedAt ?? g.at))}</small>
                    <b>+{i === 0 ? 3 : i === 1 ? 2 : 1}</b>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="cp-empty">{t('Nobody yet. Viewers type “!г name”.', 'Пока никто. Зрители пишут «!г имя».')}</p>
            )}
            {round && round.tries > round.count && (
              <p className="cp-empty">
                {t('Wrong tries', 'Неверных попыток')}: {round.tries - round.count}
              </p>
            )}
            {board.length > 0 && (
              <>
                <h4>
                  <Trophy size={13} /> {t('Chat top this stream', 'Топ чата за стрим')}
                </h4>
                <ol className="cp-list">
                  {board.slice(0, 10).map((row, i) => (
                    <li key={row.id}>
                      <span className="cp-place">{i + 1}</span>
                      <span className="cp-name">{row.name}</span>
                      <small>
                        {row.hits} {t('hits', 'угад.')}
                      </small>
                      <b>{row.pts}</b>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

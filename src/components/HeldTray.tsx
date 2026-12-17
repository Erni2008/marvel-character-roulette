import { AnimatePresence, motion as m } from 'motion/react';
import { Eye, EyeOff, Layers, X } from 'lucide-react';
import { useShared } from '../app/useShared';
import { createPortal } from 'react-dom';
import { HOLD_SLOTS } from '../domain/game';
import type { Character } from '../domain/game';
import { CharacterCard } from './Cinematic';

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Heroes on hold, kept out of sight: the game screen only shows a button with a count. It opens a
 * deck of face-down cards (number + time spent); pick one, it flips, and the game jumps back to it.
 */
export default function HeldTray({
  held,
  t,
  onResume,
  onOpen,
  motion,
}: {
  held: { character: Character; elapsed: number }[];
  t: (en: string, ru: string) => string;
  onResume: (id: string) => void;
  onOpen?: () => void;
  motion: boolean;
}) {
  // shared with the OBS mirror: the stream sees the deck open, the peek and the chosen card
  const [open, setOpen] = useShared('held.open', false),
    [peek, setPeek] = useShared('held.peek', false),
    [picked, setPicked] = useShared<string | null>('held.picked', null);
  const close = () => {
    setOpen(false);
    setPeek(false);
    setPicked(null);
  };
  const pick = (id: string) => {
    if (picked) return;
    setPicked(id);
    // let the chosen card flip and rise first, then jump to that hero
    setTimeout(
      () => {
        close();
        onResume(id);
      },
      motion ? 650 : 0,
    );
  };
  return (
    <>
      <button
        className={`held-open ${held.length ? 'has' : ''}`}
        disabled={!held.length}
        onClick={() => {
          onOpen?.();
          setOpen(true);
        }}
        aria-label={t(`Heroes on hold: ${held.length}`, `Отложенные герои: ${held.length}`)}
      >
        <span className="held-open-stack" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="held-open-label">{t('ON HOLD', 'ОТЛОЖЕННЫЕ')}</span>
        <b>
          {held.length}
          <small>/{HOLD_SLOTS}</small>
        </b>
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <m.div className="held-modal-shade" onClick={close} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <m.div
                className="held-modal"
                role="dialog"
                aria-label={t('Heroes on hold', 'Отложенные герои')}
                onClick={(e) => e.stopPropagation()}
                initial={motion ? { y: 40, scale: 0.96, opacity: 0 } : false}
                animate={{ y: 0, scale: 1, opacity: 1 }}
                exit={{ y: 30, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 240, damping: 26 }}
              >
                <header>
                  <Layers size={18} />
                  <h2>{t('CARDS ON HOLD', 'ОТЛОЖЕННЫЕ КАРТЫ')}</h2>
                  <button className={`held-peek ${peek ? 'on' : ''}`} onClick={() => setPeek((v) => !v)} aria-pressed={peek}>
                    {peek ? <EyeOff size={15} /> : <Eye size={15} />} {peek ? t('Hide heroes', 'Скрыть героев') : t('Show heroes', 'Показать героев')}
                  </button>
                  <button className="held-close" onClick={close} aria-label={t('Close', 'Закрыть')}>
                    <X size={18} />
                  </button>
                </header>
                <p>{t('Pick a card to go back to that hero — the time continues from where it stopped.', 'Выбери карту, чтобы вернуться к этому герою — время продолжится с того места, где остановилось.')}</p>
                <div className="held-deck">
                  {held.map((h, i) => {
                    const chosen = picked === h.character.id,
                      faceUp = peek || chosen;
                    return (
                      <m.button
                        key={h.character.id}
                        className={`held-card ${chosen ? 'chosen' : ''} ${picked && !chosen ? 'dim' : ''}`}
                        onClick={() => pick(h.character.id)}
                        initial={motion ? { y: 60, rotate: (i - (held.length - 1) / 2) * 6, opacity: 0 } : false}
                        animate={chosen ? { y: -24, scale: 1.08, rotate: 0, opacity: 1 } : { y: 0, scale: 1, rotate: 0, opacity: picked ? 0.35 : 1 }}
                        transition={{ type: 'spring', stiffness: 220, damping: 20, delay: picked ? 0 : 0.05 + i * 0.06 }}
                        whileHover={motion && !picked ? { y: -10 } : undefined}
                        aria-label={t(`Card ${i + 1}, ${clock(h.elapsed)} spent`, `Карта ${i + 1}, потрачено ${clock(h.elapsed)}`)}
                      >
                        <span className={`held-flip ${faceUp ? 'up' : ''}`}>
                          <span className="held-face back">
                            <CharacterCard />
                          </span>
                          <span className="held-face front">
                            <CharacterCard front lazy character={h.character} />
                          </span>
                        </span>
                        <span className="held-num">#{i + 1}</span>
                        <span className="held-time">{clock(h.elapsed)}</span>
                      </m.button>
                    );
                  })}
                </div>
              </m.div>
            </m.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

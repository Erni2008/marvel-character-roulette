import { useEffect, useState, useSyncExternalStore } from 'react';
import { motion as m, AnimatePresence } from 'motion/react';
import { Check, Eye, EyeOff } from 'lucide-react';
import { useShared } from '../app/useShared';
import { getLinkStatus, hostEnabled, isViewer, subscribeStatus } from '../app/obs';
import { armNext, isSecret, showToViewers } from '../app/secret';
import type { GameSession } from '../domain/game';
import { sfx } from '../fx/sound';

/**
 * Tablet only, OBS mode on: keep a card from the stream. "Hide the next card" arms the next draw;
 * while the hero is secret the host sees it as usual and gets a separate "Show to viewers" button.
 * `compact`: only the arm switch (mode select, draw screen).
 */
export default function SecretControls({ session, t, compact = false, arm = true, className = '' }: { session: GameSession | null; t: (en: string, ru: string) => string; compact?: boolean; arm?: boolean; className?: string }) {
  // re-render on any change of the shared secret state / link
  const [armed] = useShared('hide.next', false),
    [chatOn] = useShared('chat.on', false);
  useShared<string[]>('hide.ids', []);
  useShared<string[]>('hide.open', []);
  useSyncExternalStore(subscribeStatus, getLinkStatus);
  const [justShown, setJustShown] = useState<string | null>(null);
  useEffect(() => {
    if (!justShown) return;
    const id = setTimeout(() => setJustShown(null), 2600);
    return () => clearTimeout(id);
  }, [justShown]);
  if (isViewer || !hostEnabled()) return null;
  const hero = session?.character ?? null,
    secret = !compact && isSecret(hero, session, chatOn);
  // without the arm switch (draw screen) there is nothing to show unless this card is secret
  if (!arm && !secret && justShown !== hero?.id) return null;
  return (
    <div className={`secret-controls ${compact ? 'compact' : ''} ${className}`}>
      <AnimatePresence initial={false} mode="wait">
        {secret && hero && (
          <m.div key="live" className="secret-live" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}>
            <span className="secret-state">
              <EyeOff size={16} /> {t('HIDDEN FROM VIEWERS', 'ЗРИТЕЛИ НЕ ВИДЯТ ГЕРОЯ')}
            </span>
            <button
              type="button"
              className="secret-show"
              onClick={() => {
                sfx.click();
                showToViewers(hero.id);
                setJustShown(hero.id);
              }}
            >
              <Eye size={18} /> {t('SHOW TO VIEWERS', 'ПОКАЗАТЬ ЗРИТЕЛЯМ')}
            </button>
          </m.div>
        )}
        {!secret && hero && justShown === hero.id && (
          <m.div key="done" className="secret-done" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
            <Check size={16} /> {t('VIEWERS SEE THE HERO NOW', 'ЗРИТЕЛИ ВИДЯТ ГЕРОЯ')}
          </m.div>
        )}
      </AnimatePresence>
      {arm && <button type="button" className={`secret-arm ${armed ? 'on' : ''}`} aria-pressed={armed} onClick={() => armNext(!armed)}>
        <i aria-hidden="true">{armed ? <EyeOff size={15} /> : <Eye size={15} />}</i>
        <span>{armed ? t('Next card: hidden from viewers', 'Следующая карточка: скрыта от зрителей') : t('Hide the next card from viewers', 'Скрыть следующую карточку от зрителей')}</span>
        <b className="secret-switch" aria-hidden="true" />
      </button>}
    </div>
  );
}

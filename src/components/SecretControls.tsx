import { useEffect, useState, useSyncExternalStore } from 'react';
import { motion as m, AnimatePresence } from 'motion/react';
import { Check, Eye, EyeOff } from 'lucide-react';
import { useShared } from '../app/useShared';
import { getLinkStatus, hostEnabled, isViewer, subscribeStatus } from '../app/obs';
import { armNext, hideNow, isSecret, showToViewers } from '../app/secret';
import type { GameSession } from '../domain/game';
import { sfx } from '../fx/sound';

/**
 * Tablet only, OBS mode on: keep a card from the stream. "Hide the next card" arms the next draw;
 * while the hero is secret the host sees it as usual and gets a separate "Show to viewers" button.
 * `compact`: only the arm switch (mode select, draw screen).
 */
export default function SecretControls({
  session,
  t,
  compact = false,
  arm = true,
  className = '',
}: {
  session: GameSession | null;
  t: (en: string, ru: string) => string;
  compact?: boolean;
  arm?: boolean;
  className?: string;
}) {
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
  const show = () => {
    if (!hero) return;
    sfx.click();
    showToViewers(hero.id);
    setJustShown(hero.id);
  };
  // Round screen: one compact row — the "hide next" switch, and the "show to viewers" button while
  // this card is secret. It must fit with all the round buttons even on an iPad mini or a phone.
  if (arm && !compact)
    return (
      <div className={`secret-controls row ${className}`}>
        <button
          type="button"
          className={`secret-arm ${armed ? 'on' : ''}`}
          aria-pressed={armed}
          onClick={() => armNext(!armed)}
        >
          <i aria-hidden="true">{armed ? <EyeOff size={15} /> : <Eye size={15} />}</i>
          <span className="sa-long">
            {armed
              ? t('Next card: hidden', 'След. карта: скрыта')
              : t('Hide next card', 'Скрыть след. карту')}
          </span>
          <span className="sa-short">
            {armed ? t('Hidden', 'Скрыта') : t('Hide next', 'Скрыть')}
          </span>
          <b className="secret-switch" aria-hidden="true" />
        </button>
        <AnimatePresence initial={false} mode="wait">
          {secret && hero ? (
            <m.button
              key="show"
              type="button"
              className="secret-show"
              title={t('Viewers do not see this hero', 'Зрители не видят этого героя')}
              onClick={show}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.12 } }}
            >
              <EyeOff size={15} className="ss-lock" /> {t('SHOW TO VIEWERS', 'ПОКАЗАТЬ ЗРИТЕЛЯМ')}
            </m.button>
          ) : hero && justShown === hero.id ? (
            <m.span
              key="done"
              className="secret-done"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
            >
              <Check size={15} /> {t('VIEWERS SEE IT', 'ЗРИТЕЛИ ВИДЯТ')}
            </m.span>
          ) : hero ? (
            <m.button
              key="hide"
              type="button"
              className="secret-hide"
              title={t('Viewers see this hero now', 'Сейчас зрители видят этого героя')}
              onClick={() => {
                sfx.click();
                hideNow(hero.id);
              }}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.12 } }}
            >
              <EyeOff size={15} /> {t('HIDE FROM VIEWERS', 'СКРЫТЬ ОТ ЗРИТЕЛЕЙ')}
            </m.button>
          ) : null}
        </AnimatePresence>
      </div>
    );
  return (
    <div className={`secret-controls ${compact ? 'compact' : ''} ${className}`}>
      <AnimatePresence initial={false} mode="wait">
        {secret && hero && (
          <m.div
            key="live"
            className="secret-live"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
          >
            <span className="secret-state">
              <EyeOff size={16} /> {t('HIDDEN FROM VIEWERS', 'ЗРИТЕЛИ НЕ ВИДЯТ ГЕРОЯ')}
            </span>
            <button type="button" className="secret-show" onClick={show}>
              <Eye size={18} /> {t('SHOW TO VIEWERS', 'ПОКАЗАТЬ ЗРИТЕЛЯМ')}
            </button>
          </m.div>
        )}
        {!secret && hero && justShown === hero.id && (
          <m.div
            key="done"
            className="secret-done"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
          >
            <Check size={16} /> {t('VIEWERS SEE THE HERO NOW', 'ЗРИТЕЛИ ВИДЯТ ГЕРОЯ')}
          </m.div>
        )}
      </AnimatePresence>
      {arm && (
        <button
          type="button"
          className={`secret-arm ${armed ? 'on' : ''}`}
          aria-pressed={armed}
          onClick={() => armNext(!armed)}
        >
          <i aria-hidden="true">{armed ? <EyeOff size={15} /> : <Eye size={15} />}</i>
          <span>
            {armed
              ? t('Next card: hidden from viewers', 'Следующая карточка: скрыта от зрителей')
              : t('Hide the next card from viewers', 'Скрыть следующую карточку от зрителей')}
          </span>
          <b className="secret-switch" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

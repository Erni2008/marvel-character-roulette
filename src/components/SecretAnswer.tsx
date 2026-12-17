import { useEffect, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion as m } from 'motion/react';
import { getAnnouncement, subscribeAnnouncement } from '../domain/mystery';
import { characterName } from '../domain/game';
import type { Language } from '../domain/game';
import { Burst, CharacterCard } from './Cinematic';
import { sfx } from '../fx/sound';

const SHOW_MS = 3600;

/** OBS: "It was…" — a secret hero that left unseen is shown to the stream for a few seconds. */
export default function SecretAnswer({ t, language, motion }: { t: (en: string, ru: string) => string; language: Language; motion: boolean }) {
  const a = useSyncExternalStore(subscribeAnnouncement, getAnnouncement),
    [open, setOpen] = useState(false);
  useEffect(() => {
    if (!a || Date.now() - a.at > SHOW_MS) return;
    setOpen(true);
    sfx.flip();
    const id = setTimeout(() => setOpen(false), SHOW_MS);
    return () => clearTimeout(id);
  }, [a]);
  return (
    <AnimatePresence>
      {open && a && (
        <m.div key={a.at} className="secret-answer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.45 } }}>
          <m.div
            className="sa-card"
            initial={motion ? { rotateY: -100, scale: 0.7, y: 30 } : false}
            animate={{ rotateY: 0, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 120, damping: 15 }}
          >
            <CharacterCard front character={a.character} />
            {motion && <Burst color="#b99cff" count={34} />}
          </m.div>
          <m.div className="sa-text" initial={motion ? { opacity: 0, y: 16 } : false} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}>
            <span>{t('THE SECRET HERO WAS', 'СЕКРЕТНЫЙ ГЕРОЙ —')}</span>
            <strong>{characterName(a.character, language)}</strong>
            <small>{a.outcome === 'later' ? t('postponed', 'отложен') : t('not guessed', 'не угадан')}</small>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

import { ArrowLeft, ChevronLeft, ChevronRight, Play, Sparkles, X } from 'lucide-react';
import { AnimatePresence, motion as m } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useGame } from '../app/Store';
import { builtInCharacters, characterName } from '../domain/game';
import { CLASS_INFO, heroClass } from '../domain/heroClass';
import type { ChampionClass } from '../domain/mcoc/champions';
import { CharacterCard, MetallicButton } from '../components/Cinematic';
import { CRYSTAL_INTROS, CRYSTAL_SRCS, REVEAL_BGS, REVEALS, RevealFx, pickRevealBg, randomReveal } from '../components/RevealFx';
import type { CrystalIntroId, RevealBg, RevealId } from '../components/RevealFx';
import { isFullBody } from '../domain/fullBody';
import { asset } from '../domain/identity';
import { CRYSTAL_SOUNDS, getCrystalSound, setCrystalSound, sfx } from '../fx/sound';
import type { CrystalSoundId } from '../fx/sound';

const ru = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'герой' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'героя' : 'героев');
type Filter = ChampionClass | 'all' | 'none';
const CLASSES = Object.keys(CLASS_INFO) as ChampionClass[];

/** All hero cards, each with its class; tap a card to view it big and flip through with arrows. */
export default function Gallery() {
  const { t, navigate, motion, settings, characters } = useGame();
  const all = (characters.length ? characters : builtInCharacters).map((c) => builtInCharacters.find((b) => b.id === c.id) ?? c);
  const withArt = useMemo(() => all.filter((c) => c.imagePath), [all]);
  const [filter, setFilter] = useState<Filter>('all');
  const shown = useMemo(
    () => withArt.filter((c) => (filter === 'all' ? true : filter === 'none' ? !heroClass(c) : heroClass(c) === filter)),
    [withArt, filter],
  );
  const counts = useMemo(() => {
    const m = new Map<Filter, number>();
    for (const c of withArt) {
      const k = heroClass(c) ?? 'none';
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [withArt]);
  const [open, setOpen] = useState<number | null>(null),
    [dir, setDir] = useState(1);
  // animation preview: the reveal exactly as the game plays it for this hero
  const [fx, setFx] = useState<{ v: RevealId; intro?: CrystalIntroId; bg: RevealBg; n: number } | null>(null),
    [pickIntro, setPickIntro] = useState<CrystalIntroId | null>(null),
    [crystalSound, setCs] = useState<CrystalSoundId>(getCrystalSound),
    [pickBg, setPickBg] = useState<RevealBg>(pickRevealBg),
    [flipN, setFlipN] = useState(0);
  const play = (v: RevealId, intro?: CrystalIntroId, bg: RevealBg = pickBg) => setFx((f) => ({ v, intro, bg, n: (f?.n ?? 0) + 1 }));
  const flipCard = () => {
    setFlipN((n) => n + 1);
    sfx.whoosh();
    setTimeout(() => sfx.flip(), 380);
    setTimeout(() => sfx.reveal(), 620);
  };
  // compile the reveal shaders while the viewer is open, so the first preview starts without a hitch
  const viewing = open !== null;
  useEffect(() => {
    if (!viewing) return;
    void import('../components/revealGL').then((m) => m.warmupRevealGL(CRYSTAL_SRCS.map(asset)));
  }, [viewing]);
  const go = useCallback(
    (step: number) => {
      if (open === null || !shown.length) return;
      setDir(step);
      setFlipN(0);
      setOpen((i) => ((i ?? 0) + step + shown.length) % shown.length);
    },
    [open, shown.length],
  );
  // keyboard: ← → to flip, Esc to close (captured so the app's own Esc handler does not navigate away)
  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => {
      if (fx) {
        // while a preview plays, Esc only stops the preview
        if (e.key !== 'Escape') return;
        setFx(null);
      } else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') setOpen(null);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open, go, fx]);
  // swipe on touch screens
  const touch = useRef<number | null>(null);
  const current = open !== null ? shown[open] : null;
  const cls = current ? heroClass(current) : null,
    full = current ? isFullBody(current.imagePath) : false;

  return (
    <section className="utility-screen gallery-screen">
      <header className="utility-header page-head">
        <MetallicButton tone="silver" shape="tile" className="back-control" aria-label={t('Back', 'Назад')} onClick={() => navigate('home')}>
          <ArrowLeft />
        </MetallicButton>
        <div className="page-title">
          <h1 className="metallic-title">{t('HERO GALLERY', 'ГАЛЕРЕЯ ГЕРОЕВ')}</h1>
          <p>{t('Tap a card to see it up close and check its class', 'Нажмите на карту, чтобы рассмотреть её и проверить класс')}</p>
        </div>
        <span className="gallery-count">
          <b>{shown.length}</b>
          {t('heroes', ru(shown.length))}
        </span>
      </header>

      <div className="class-filter" role="radiogroup" aria-label={t('Filter by class', 'Фильтр по классу')}>
        {(['all', ...CLASSES, 'none'] as Filter[]).map((k) => {
          const info = k !== 'all' && k !== 'none' ? CLASS_INFO[k] : null;
          const n = k === 'all' ? withArt.length : (counts.get(k) ?? 0);
          if (k === 'none' && !n) return null;
          return (
            <button
              key={k}
              role="radio"
              aria-checked={filter === k}
              className={filter === k ? 'on' : ''}
              style={info ? ({ '--cls': info.color } as CSSProperties) : undefined}
              onClick={() => setFilter(k)}
            >
              {info && <i>{info.icon}</i>}
              {k === 'all' ? t('All', 'Все') : k === 'none' ? t('No class', 'Без класса') : t(info!.en, info!.ru)}
              <b>{n}</b>
            </button>
          );
        })}
      </div>

      <div className="gallery-grid">
        {shown.map((c, i) => {
          const k = heroClass(c);
          return (
            <m.button
              key={c.id}
              className="gallery-item"
              onClick={() => {
                setDir(1);
                setFlipN(0);
                setOpen(i);
              }}
              initial={motion ? { opacity: 0, y: 30 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.03 + Math.min(i, 12) * 0.03, type: 'spring', stiffness: 170, damping: 20 }}
              aria-label={characterName(c, settings.language)}
            >
              <CharacterCard front lazy character={c} />
              <span className={`gallery-class ${k ? '' : 'missing'}`} style={k ? ({ '--cls': CLASS_INFO[k].color } as CSSProperties) : undefined}>
                {k ? (
                  <>
                    <i>{CLASS_INFO[k].icon}</i> {t(CLASS_INFO[k].en, CLASS_INFO[k].ru)}
                  </>
                ) : (
                  t('no class', 'без класса')
                )}
              </span>
            </m.button>
          );
        })}
      </div>

      {createPortal(
        <AnimatePresence>
          {current && (
            <m.div
              className="gallery-viewer"
              onClick={() => setOpen(null)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
              onTouchEnd={(e) => {
                if (touch.current === null) return;
                const dx = e.changedTouches[0].clientX - touch.current;
                touch.current = null;
                if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
              }}
            >
              <button className="gv-close" onClick={() => setOpen(null)} aria-label={t('Close', 'Закрыть')}>
                <X size={22} />
              </button>
              <button
                className="gv-arrow left"
                onClick={(e) => {
                  e.stopPropagation();
                  go(-1);
                }}
                aria-label={t('Previous hero', 'Предыдущий герой')}
              >
                <ChevronLeft size={34} />
              </button>
              <div className="gv-stage" onClick={(e) => e.stopPropagation()}>
                <AnimatePresence mode="popLayout" initial={false} custom={dir}>
                  <m.div
                    key={current.id}
                    className="gv-card"
                    custom={dir}
                    initial={motion ? { x: dir * 140, opacity: 0, scale: 0.94 } : false}
                    animate={{ x: 0, opacity: 1, scale: 1 }}
                    exit={motion ? { x: dir * -140, opacity: 0, scale: 0.94 } : { opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 32 }}
                  >
                    <m.div
                      key={flipN}
                      className="gv-flip"
                      initial={flipN ? { rotateY: 180, scale: 0.92 } : false}
                      animate={flipN ? { rotateY: [180, 180, 0], scale: [0.92, 1.05, 1] } : { rotateY: 0, scale: 1 }}
                      transition={{ duration: 1.15, times: [0, 0.33, 1], ease: [0.2, 0.8, 0.2, 1] }}
                    >
                      <span className="gv-face front">
                        <CharacterCard front character={current} />
                      </span>
                      <span className="gv-face back">
                        <CharacterCard />
                      </span>
                    </m.div>
                    {flipN > 0 && <span key={`f${flipN}`} className="gv-flash" />}
                  </m.div>
                </AnimatePresence>
                <div className="gv-info">
                  <strong>{characterName(current, settings.language)}</strong>
                  {settings.language === 'ru' && current.nameRu && <small>{current.name}</small>}
                  <span className={`gv-class ${cls ? '' : 'missing'}`} style={cls ? ({ '--cls': CLASS_INFO[cls].color } as CSSProperties) : undefined}>
                    {cls ? (
                      <>
                        <i>{CLASS_INFO[cls].icon}</i> {t('CLASS', 'КЛАСС')}: <b>{t(CLASS_INFO[cls].en, CLASS_INFO[cls].ru).toUpperCase()}</b>
                      </>
                    ) : (
                      t('NO CLASS FOUND', 'КЛАСС НЕ НАЙДЕН')
                    )}
                  </span>
                  <div className="gv-anim">
                    <span className="gv-anim-head">
                      <Sparkles size={14} />
                      {t('IN GAME', 'В ИГРЕ')}: <b>{full ? t('CRYSTAL + 3D LOCATION', 'КРИСТАЛЛ + 3D-ЛОКАЦИЯ') : t('CARD REVEAL', 'РАСКРЫТИЕ НА КАРТЕ')}</b>
                    </span>
                    {full ? (
                      <>
                        <button className="gv-play" onClick={() => play(randomReveal(), undefined, pickRevealBg())}>
                          <Play size={16} fill="currentColor" /> {t('Play as in the game', 'Показать как в игре')}
                        </button>
                        <div className="gv-chips">
                          <small>{t('CRYSTAL', 'КРИСТАЛЛ')}</small>
                          <button className={pickIntro === null ? 'on' : ''} onClick={() => setPickIntro(null)}>
                            {t('Random', 'Случайно')}
                          </button>
                          {CRYSTAL_INTROS.map((c) => (
                            <button key={c.id} className={pickIntro === c.id ? 'on' : ''} onClick={() => setPickIntro(c.id)}>
                              {t(c.en, c.ru)}
                            </button>
                          ))}
                        </div>
                        <div className="gv-chips">
                          <small>{t('CRYSTAL SOUND', 'ЗВУК КРИСТАЛЛА')}</small>
                          {CRYSTAL_SOUNDS.map((c) => (
                            <button
                              key={c.id}
                              className={crystalSound === c.id ? 'on' : ''}
                              onClick={() => {
                                setCrystalSound(c.id);
                                setCs(c.id);
                                play(randomReveal(), pickIntro ?? undefined);
                              }}
                            >
                              {t(c.en, c.ru)}
                            </button>
                          ))}
                        </div>
                        <div className="gv-chips">
                          <small>{t('LOCATION', 'ЛОКАЦИЯ')}</small>
                          {REVEAL_BGS.map((b) => (
                            <button key={b.id} className={pickBg === b.id ? 'on' : ''} onClick={() => setPickBg(b.id)}>
                              {t(b.en, b.ru)}
                            </button>
                          ))}
                        </div>
                        <div className="gv-chips entrances">
                          <small>{t('HERO ENTRANCE — tap to play', 'ПОЯВЛЕНИЕ ГЕРОЯ — нажми, чтобы запустить')}</small>
                          {REVEALS.map((r, i) => (
                            <button key={r.id} className="play" onClick={() => play(r.id, pickIntro ?? undefined)}>
                              <i>{i + 1}</i> {t(r.en, r.ru)}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <>
                        <p>{t('The art is cut off (not full length), so in the game this hero is revealed on a card.', 'Арт обрезан (не в полный рост), поэтому в игре этот герой раскрывается на карте.')}</p>
                        <button className="gv-play" onClick={flipCard}>
                          <Play size={16} fill="currentColor" /> {t('Play the card reveal', 'Показать раскрытие карты')}
                        </button>
                      </>
                    )}
                  </div>
                  <em>
                    {open! + 1} / {shown.length}
                  </em>
                </div>
              </div>
              <button
                className="gv-arrow right"
                onClick={(e) => {
                  e.stopPropagation();
                  go(1);
                }}
                aria-label={t('Next hero', 'Следующий герой')}
              >
                <ChevronRight size={34} />
              </button>
            </m.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
      {fx && current && createPortal(<RevealFx key={fx.n} variant={fx.v} intro={fx.intro} bg={fx.bg} character={current} language={settings.language} onDone={() => setFx(null)} />, document.body)}
    </section>
  );
}

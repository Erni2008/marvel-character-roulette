import { useCallback, useEffect, useRef } from 'react';
import { ArrowRight, Check, ChevronsRight, EyeOff, Flag, Pause, Play, Settings2, X } from 'lucide-react';
import { motion as m } from 'motion/react';
import { useGame } from '../app/Store';
import { characterName, roundKey } from '../domain/game';
import { useCountdown } from '../hooks/useCountdown';
import type { CSSProperties } from 'react';
import { Burst, CharacterCard, MetallicButton } from '../components/Cinematic';
import { identity } from '../domain/identity';
import { sfx } from '../fx/sound';
import { hintsFor } from '../domain/hints';
export default function Guess() {
  const game = useGame(),
    { session: live, settings, t, settle, advance, saveElapsed, openSettings, motion } = game,
    snapshot = useRef(live!);
  if (live && roundKey(live) === roundKey(snapshot.current)) snapshot.current = live;
  const s = snapshot.current,
    key = roundKey(s),
    isSettled = s.phase === 'settled';
  const expire = useCallback(() => {
    settle('timeout', 0, key);
  }, [settle, key]);
  const save = useCallback((value: number) => saveElapsed(value, key), [saveElapsed, key]);
  const timer = useCountdown(s.duration, s.elapsed, expire, save);
  const remaining = () => Math.max(0, s.duration - Math.floor(timer.measure() / 1000));
  const correct = useCallback(() => {
    timer.pause();
    settle('correct', remaining(), key);
  }, [timer, settle, key]);
  const skip = useCallback(() => {
    timer.pause();
    if (settle('skipped', remaining(), key)) advance();
  }, [timer, settle, advance, key]);
  const next = useCallback(() => {
    timer.pause();
    advance('passed', remaining());
  }, [timer, advance]);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (game.modal) {
      autoStarted.current = true;
      return;
    }
    const id = setTimeout(() => {
      if (!autoStarted.current && !s.elapsed && !isSettled) {
        autoStarted.current = true;
        timer.toggle();
      }
    }, 80);
    return () => clearTimeout(id);
  }, [timer.toggle, s.elapsed, isSettled, game.modal]);
  useEffect(() => {
    if (isSettled) timer.pause();
  }, [isSettled, timer.pause]);
  useEffect(() => {
    const primary = () => (isSettled ? next() : timer.toggle());
    window.addEventListener('roulette:primary', primary);
    window.addEventListener('roulette:toggle', timer.toggle);
    window.addEventListener('roulette:finish', correct);
    window.addEventListener('roulette:skip', skip);
    return () => {
      window.removeEventListener('roulette:primary', primary);
      window.removeEventListener('roulette:toggle', timer.toggle);
      window.removeEventListener('roulette:finish', correct);
      window.removeEventListener('roulette:skip', skip);
    };
  }, [isSettled, next, timer.toggle, correct, skip]);
  const shown = isSettled ? s.remaining : timer.remaining;
  useEffect(() => {
    /* stopwatch: no countdown beeps */
  }, []);
  const spent = s.duration - shown,
    clock = `${Math.floor(spent / 60)}:${String(spent % 60).padStart(2, '0')}`;
  useEffect(() => {
    if (!isSettled) return;
    if (s.outcome === 'correct') sfx.correct();
    else if (s.outcome === 'timeout') sfx.fail();
  }, [isSettled, s.outcome]);
  const id = identity(s.character);
  const outcomeText =
    s.outcome === 'correct'
      ? t('CORRECT!', 'ВЕРНО!')
      : s.outcome === 'timeout'
        ? t('TIME’S UP', 'ВРЕМЯ ВЫШЛО')
        : t('ROUND COMPLETE', 'РАУНД ЗАВЕРШЁН');
  const name = s.character ? characterName(s.character, settings.language) : '';
  return (
    <section
      className={`guess-screen reference-screen ${isSettled ? `outcome-${s.outcome}` : ''} `}
      style={{ '--a': id.a, '--b': id.b, '--glow': id.glow } as CSSProperties}
      aria-labelledby="selected-name"
    >
      <div className="guess-aura" aria-hidden="true" />
      <header className="guess-header">
        <button
          type="button"
          className="round-badge"
          aria-label={t(`Round ${s.round}. Pause and open game menu`, `Раунд ${s.round}. Пауза и меню игры`)}
          onClick={() => {
            timer.pause();
            game.setModal('leave');
          }}
        >
          <span className="rb-label">{t('ROUND', 'РАУНД')}</span>
          <span className="rb-value">
            {s.round}
          </span>
        </button>
        <div className="score-hud" aria-label={t('Score', 'Счёт')}>
          <span className="sc-hit"><Check size={15} /> {s.records.filter((r) => r.outcome === 'correct').length}</span>
          <span className="sc-miss"><X size={15} /> {s.records.filter((r) => r.outcome !== 'correct').length}</span>
          <span className="sc-deck">{t('IN DECK', 'В КОЛОДЕ')} {game.characters.filter((c) => c.enabled).length}</span>
        </div>
        {!settings.stream && (
          <button className="guess-settings" aria-label={t('Game settings', 'Настройки игры')} onClick={openSettings}>
            <Settings2 size={18} />
          </button>
        )}
      </header>
      <div className="guess-character">
        <m.div
          className="guess-card-wrap"
          initial={motion ? { scale: 0.88, y: 30 } : false}
          animate={{ scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 110, damping: 16 }}
        >
          <CharacterCard front character={s.character} />
        </m.div>
        {isSettled && (
          <m.div
            className="answer-feedback metallic-title"
            initial={motion ? { opacity: 0, scale: 1.8, rotate: -14 } : false}
            animate={{ opacity: 1, scale: 1, rotate: -8 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18 }}
          >
            <span className="outcome-seal">{s.outcome === 'correct' ? <Check /> : <X />}</span>
            <span>{outcomeText}</span>
          </m.div>
        )}
        {isSettled && s.outcome === 'correct' && motion && <Burst color="#2fe38a" count={36} />}
      </div>
      <div className="guess-panel hud-panel">
        <i className="hud-corner tl" /><i className="hud-corner tr" /><i className="hud-corner bl" /><i className="hud-corner br" />
        <div className="answer-nameplate" aria-label={t('Answer for verification', 'Ответ для проверки')}>
          <span>{t('GUESS THE CHARACTER!', 'УГАДАЙ ПЕРСОНАЖА!')}</span>
          <m.strong id="selected-name" initial={motion ? { opacity: 0, x: 40 } : false} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.7, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}>
            {name}
          </m.strong>
          {settings.language === 'ru' && s.character?.nameRu && <small>{s.character.name}</small>}
        </div>
        {hintsFor(s.character?.id).length > 0 && (
          <div className="last-hints" key={s.character?.id}>
            {hintsFor(s.character?.id).map((h, i) => (
              <m.div
                key={h}
                className="lh-tab"
                initial={motion ? { opacity: 0, x: 140, skewX: -12 } : false}
                animate={{ opacity: 1, x: 0, skewX: 0 }}
                transition={{ delay: 0.6 + i * 0.22, type: 'spring', stiffness: 240, damping: 20 }}
              >
                <EyeOff size={16} />
                <span>
                  <b>{t("DON'T SAY", 'НЕ ГОВОРИ')}</b> {h}!
                </span>
              </m.div>
            ))}
          </div>
        )}
        <div className="guess-timer">
          <button className={`stopwatch ${timer.running ? 'is-running' : ''} ${isSettled ? 'is-settled' : ''}`} onClick={timer.toggle} disabled={isSettled} aria-label={timer.running ? t('Pause', 'Пауза') : t('Resume', 'Продолжить')}>
            <span className="sw-label">{isSettled ? t('GUESSED IN', 'УГАДАНО ЗА') : t('TIME ON THIS HERO', 'ВРЕМЯ НА ГЕРОЯ')}</span>
            <span className="sw-time" role="timer">{clock}</span>
            {!isSettled && <span className="sw-icon">{timer.running ? <Pause size={14} /> : <Play size={14} />}</span>}
          </button>
          <button className="finish-session" onClick={() => { timer.pause(); game.finish(isSettled ? s.remaining : remaining()); }}>
            <Flag size={14} /> {t('FINISH & RESULTS', 'ЗАВЕРШИТЬ И ИТОГИ')}
          </button>
        </div>
        <div className="guess-controls">
          <MetallicButton tone="silver" shape="tile" onClick={skip} disabled={isSettled} aria-label={t('Skip character', 'Пропустить персонажа')}>
            <ChevronsRight />
            <span>{t('SKIP', 'ПРОПУСК')}</span>
          </MetallicButton>
          <MetallicButton tone="green" shape="tile" className="correct-control" onClick={correct} disabled={isSettled} aria-label={t('Correct answer', 'Верный ответ')}>
            <Check />
            <span>{t('CORRECT', 'ВЕРНО')}</span>
          </MetallicButton>
          <MetallicButton tone={isSettled ? 'gold' : 'silver'} shape="tile" className={isSettled ? 'next-ready' : ''} onClick={next} aria-label={t('Next round', 'Следующий раунд')}>
            <ArrowRight />
            <span>{t('NEXT', 'ДАЛЕЕ')}</span>
          </MetallicButton>
        </div>
      </div>
    </section>
  );
}

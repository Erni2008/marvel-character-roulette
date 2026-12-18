import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CRYSTAL_INTROS, REVEALS, REVEAL_BGS, RevealFx, getRevealBg } from '../components/RevealFx';
import { pickNoRepeat, roundSeed } from '../domain/seed';
import { useShared } from '../app/useShared';
import { getUi, hostNow, isViewer, setUi } from '../app/obs';
import { isFullBody } from '../domain/fullBody';
import type { RevealBg, RevealId } from '../components/RevealFx';
import { motion as m } from 'motion/react';
import { characterName, wheelIndexAtPointer } from '../domain/game';
import { asset, identity } from '../domain/identity';
import { FastForward } from 'lucide-react';
import SecretControls from '../components/SecretControls';
import { useGame } from '../app/Store';
import { Burst, CharacterCard, RouletteWheel } from '../components/Cinematic';
import { useSelectionSequence } from '../hooks/useSelectionSequence';
import { sfx } from '../fx/sound';
import { drawSliceTop, heroBitmapNow } from '../graphics/heroBitmaps';
import type { CSSProperties } from 'react';
export default function Selection() {
  const { session, characters, prepare, reveal, enterGuess, motion, t, settings, switchMethod } = useGame(),
    snapshot = useRef(session!).current,
    entries = useRef(characters.filter((c) => c.enabled)).current;
  // the tablet stamps when its draw animation started; the OBS mirror starts that far in, so both
  // show the same moment even when OBS joins late or the network adds a delay
  // a redraw after "Later" keeps the round number: the draw counter tells the draws apart
  const drawNo = snapshot.draw ?? 0,
    drawTag = drawNo ? `:${drawNo}` : '';
  const startKey = `sel.start:${snapshot.sessionId}:${snapshot.round}:${snapshot.method}${drawTag}`,
    startOffset = useRef(isViewer ? Math.max(0, hostNow() - getUi<number>(startKey, hostNow())) : 0).current;
  useEffect(() => {
    if (!isViewer) setUi(startKey, Date.now());
  }, [startKey]);
  const seq = useSelectionSequence({
      method: snapshot.method,
      entries,
      prepare,
      reveal,
      continueToGuess: enterGuess,
      motion,
      restored: snapshot.phase === 'revealed',
      // not the hero: on the tablet it is drawn only after this mounts
      seed: `${snapshot.sessionId}:${snapshot.round}:${snapshot.method}${drawTag}`,
      startOffset,
    }),
    isWheel = snapshot.method === 'roulette';
  // Scripted, not random: heroes whose art shows the whole figure get the crystal + 3D location
  // cinematic; heroes cut off by their art (no legs, half a figure) are revealed on the card.
  const cinematic = isFullBody(seq.character?.imagePath);
  // Everything this round shows is derived from the round itself, so the OBS mirror shows the same.
  const sid = snapshot.sessionId,
    rnd = snapshot.round,
    choice = useMemo(() => {
      const pref = getRevealBg();
      return {
        reveal: pickNoRepeat(REVEALS.map((r) => r.id), sid, rnd, 'reveal' + drawTag) as RevealId,
        intro: pickNoRepeat(CRYSTAL_INTROS.map((c) => c.id), sid, rnd, 'intro' + drawTag),
        bg: (pref === 'random' ? pickNoRepeat(REVEAL_BGS.map((b) => b.id), sid, rnd, 'bg' + drawTag) : pref) as RevealBg,
        shuffle: (pickNoRepeat([0, 1, 2], sid, rnd, 'shuffle' + drawTag) + 0.5) / 3,
      };
    }, [sid, rnd, drawTag]);
  // "Skip animation" pressed on the tablet skips in OBS too
  const [skips, setSkips] = useShared(`sel.skip:${sid}:${rnd}:${snapshot.method}${drawTag}`, 0),
    skip = useCallback(() => {
      setSkips((n) => n + 1);
      seq.skip();
    }, [setSkips, seq.skip]);
  useEffect(() => {
    if (isViewer && skips > 0) seq.skip();
  }, [skips, seq.skip]);
  useEffect(() => {
    if (!isWheel) return;
    document.documentElement.classList.add('wheel-drawing');
    return () => document.documentElement.classList.remove('wheel-drawing');
  }, [isWheel]);
  const progressBar = useRef<HTMLDivElement>(null),
    pointer = useRef<HTMLDivElement>(null),
    liveImg = useRef<HTMLImageElement>(null),
    liveCanvas = useRef<HTMLCanvasElement>(null),
    liveName = useRef<HTMLSpanElement>(null),
    liveBox = useRef<HTMLDivElement>(null);
  // Hub readout: who is under the pointer right now. Direct DOM writes, no re-render per tick.
  const wheelList = useRef(seq.wheelEntries);
  wheelList.current = seq.wheelEntries;
  const showLive = (i: number, final = false) => {
    const c = wheelList.current[i];
    if (!c) return;
    const src = c.imagePath ? asset(c.imagePath) : '';
    // While spinning: blit a pre-decoded bitmap into a canvas (no image decode per tick).
    const cv = liveCanvas.current;
    if (cv) {
      const size = Math.round((cv.clientWidth || 240) * Math.min(2, window.devicePixelRatio || 1));
      if (cv.width !== size) cv.width = cv.height = size;
      const ctx = cv.getContext('2d'),
        bmp = src ? heroBitmapNow(src) : null;
      if (ctx) {
        ctx.clearRect(0, 0, size, size);
        if (bmp) drawSliceTop(ctx, bmp, size * 0.04, size * 0.06, size * 0.92, size * 2.4);
      }
      cv.style.opacity = final ? '0' : '1';
    }
    // At rest: the crisp full-resolution portrait.
    if (liveImg.current) {
      if (final && liveImg.current.getAttribute('src') !== src) liveImg.current.src = src;
      liveImg.current.style.opacity = final ? '1' : '0';
    }
    if (liveName.current) liveName.current.textContent = characterName(c, settings.language);
    liveBox.current?.style.setProperty('--live', identity(c).glow);
  };
  useEffect(
    () =>
      seq.progress.on('change', (value) =>
        progressBar.current?.setAttribute('aria-valuenow', String(Math.round(value * 100))),
      ),
    [seq.progress],
  );
  // slices show names in the player's language
  const wheelLabels = useMemo(() => seq.wheelEntries.map((c) => ({ ...c, name: characterName(c, settings.language) })), [seq.wheelEntries, settings.language]);
  // Ratchet: tick + pointer flick each time a segment boundary passes the pointer.
  useEffect(() => {
    if (!isWheel) return;
    let last = -1,
      lastSound = 0,
      lastV = 0,
      lastT = performance.now(),
      stopped = false,
      pointerEl: HTMLElement | null = null,
      flick: Animation | null = null;
    return seq.rotation.on('change', (v) => {
      const now = performance.now(),
        vel = Math.abs(v - lastV) / Math.max(1, now - lastT); // deg per ms
      lastV = v;
      lastT = now;
      const i = wheelIndexAtPointer(v, seq.wheelEntries.length);
      if (i === last) {
        if (!stopped && vel < 0.002 && now - lastSound > 300 && seq.progress.get() > 0.7) {
          stopped = true;
          sfx.thunk();
        }
        return;
      }
      last = i;
      showLive(i);
      // at top speed pegs blur together: thin them out like a real wheel's flapper
      if (now - lastSound > (vel > 1 ? 55 : 28)) {
        lastSound = now;
        sfx.tick(Math.min(1, vel / 1.2));
      }
      // flick the pointer without forcing a layout per peg
      pointerEl ??= pointer.current?.querySelector<HTMLElement>('.wheel-pointer') ?? null;
      // one flick at a time: at top speed pegs come faster than a flick lasts
      flick?.cancel();
      flick =
        pointerEl?.animate(
          [{ rotate: '0deg' }, { rotate: `${-6 - Math.min(12, vel * 10)}deg`, offset: 0.3 }, { rotate: '0deg' }],
          { duration: 140, easing: 'ease-out' },
        ) ?? null;
    });
  }, [isWheel, seq.rotation, seq.wheelEntries.length, seq.progress]);
  // Lock the readout to the winner once the wheel has settled (also covers skip).
  useEffect(() => {
    if (isWheel && seq.selectedIndex >= 0) showLive(seq.selectedIndex, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWheel, seq.selectedIndex, seq.wheelEntries]);
  const stopShuffle = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (seq.stage === 1) {
      if (isWheel) sfx.whoosh();
      else stopShuffle.current = sfx.riffle(choice.shuffle);
    }
    if (seq.stage >= 2 && stopShuffle.current) {
      stopShuffle.current();
      stopShuffle.current = null;
      if (!isWheel) sfx.slide();
    }
    if (seq.stage === 2 && isWheel) sfx.thunk();
    if (seq.stage === 3 && (!motion || !cinematic)) sfx.reveal();
  }, [seq.stage, isWheel, motion, cinematic]);
  useEffect(() => () => stopShuffle.current?.(), []);
  useEffect(() => {
    if (seq.frontVisible && !isWheel) sfx.flip();
  }, [seq.frontVisible, isWheel]);
  useEffect(() => {
    const primary = () => (seq.ready ? enterGuess() : skip());
    window.addEventListener('roulette:primary', primary);
    return () => window.removeEventListener('roulette:primary', primary);
  }, [seq.ready, skip, enterGuess]);
  const winner = identity(seq.character);
  const revealed = seq.stage >= 3 || seq.ready;
  // Big random reveal animation, once per round (not when the round was restored already revealed).
  const [fx, setFx] = useState<RevealId | null>(null),
    fxPlayed = useRef(snapshot.phase === 'revealed');
  useEffect(() => {
    if (revealed && seq.character && motion && !fxPlayed.current) {
      fxPlayed.current = true;
      if (cinematic) setFx(choice.reveal);
    }
  }, [revealed, seq.character, motion, cinematic, choice.reveal]);
  const endFx = useCallback(() => setFx(null), []);
  return (
    <section
      className={`drawing-screen reference-screen ${isWheel ? 'drawing-wheel' : 'drawing-card'} ${seq.ready ? 'selection-ready' : ''} stage-${seq.stage}`}
      style={{ '--win': revealed ? winner.glow : '#f3c56b', '--win-a': winner.a } as CSSProperties}
      aria-label={t(isWheel ? 'Roulette selection' : 'Drawing character', isWheel ? 'Выбор рулеткой' : 'Розыгрыш карты')}
    >
      <header className="selection-chapter">
        <span>
          {t('ROUND', 'РАУНД')} {snapshot.round}
        </span>
        <i />
        <span className="method-switch" role="group" aria-label={t('Draw type', 'Способ выбора')}>
          <button className={!isWheel ? 'on' : ''} aria-pressed={!isWheel} onClick={() => switchMethod('card')}>
            {t('CARD', 'КАРТА')}
          </button>
          <button className={isWheel ? 'on' : ''} aria-pressed={isWheel} onClick={() => switchMethod('roulette')}>
            {t('ROULETTE', 'РУЛЕТКА')}
          </button>
        </span>
      </header>
      <div className="draw-scene">
        <div className="stage-spot" aria-hidden="true" />
        <div className="stage-beam" aria-hidden="true" />
        <div className="stage-pedestal" aria-hidden="true"><i /><i /><i /></div>
        {!isWheel && (
          <div className="stage-orbits" aria-hidden="true">
            <i />
            <i />
          </div>
        )}
        {revealed && motion && !fx && <div className="reveal-flash" aria-hidden="true" />}
        <img className={`reveal-rays ${revealed ? 'on' : ''}`} src={asset('art/rays.webp')} alt="" aria-hidden="true" />
        {isWheel ? (
          <>
            <m.div className="selection-wheel-wrap" ref={pointer} style={{ opacity: seq.wheelOpacity }}>
              <RouletteWheel variant="custom" rotation={seq.rotation} entries={wheelLabels} restRotation={seq.wheelRest} selectedIndex={seq.selectedIndex} />
              <div className="wheel-live" ref={liveBox} aria-hidden="true">
                <div className="wheel-live-portrait">
                  <canvas ref={liveCanvas} />
                  <img ref={liveImg} alt="" draggable={false} />
                </div>
                <span ref={liveName} className="wheel-live-name" />
              </div>
            </m.div>
            <m.div
              className="wheel-reveal-card"
              initial={{ opacity: 0, scale: 0.4, rotateY: -180, y: 40 }}
              animate={revealed ? { opacity: 1, scale: 1, rotateY: 0, y: 0 } : { opacity: 0, scale: 0.4, rotateY: -180, y: 40 }}
              transition={motion ? { type: 'spring', stiffness: 120, damping: 15 } : { duration: 0 }}
            >
              <CharacterCard front character={seq.character} />
            </m.div>
          </>
        ) : (
          <div className="card-perspective shuffle-deck" data-testid="shuffle-deck">
            {seq.deck.map((card) => (
              <m.div
                className={`physical-card ${card.index === 0 ? 'selected-deck-card' : ''}`}
                key={card.index}
                data-card-index={card.index}
                style={{ x: card.x, y: card.y, rotateZ: card.rotate, rotateY: card.yaw, scale: card.scale, opacity: card.opacity, zIndex: card.layer }}
              >
                {card.index === 0 && <div className="card-edge" aria-hidden="true" />}
                {card.index === 0 ? (
                  <div className={`card-face ${seq.frontVisible ? 'face-front' : 'face-back'}`} data-facing={seq.frontVisible ? 'front' : 'back'}>
                    <CharacterCard front={seq.frontVisible} character={seq.frontVisible ? seq.character : null} />
                  </div>
                ) : (
                  <CharacterCard />
                )}
              </m.div>
            ))}
          </div>
        )}
        {revealed && motion && !fx && <Burst color={winner.glow} />}
      </div>
      <div className="drawing-status">
        <h1 className="metallic-title" aria-live="polite">
          {seq.ready || revealed
            ? seq.character
              ? characterName(seq.character, settings.language)
              : t('CHARACTER SELECTED', 'ПЕРСОНАЖ ВЫБРАН')
            : t(isWheel ? 'SPINNING…' : 'DRAWING CHARACTER…', isWheel ? 'КРУТИМ РУЛЕТКУ…' : 'ВЫБИРАЕМ ПЕРСОНАЖА…')}
        </h1>
        <div
          ref={progressBar}
          className="illuminated-progress"
          role="progressbar"
          aria-label={t('Selection progress', 'Ход выбора')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={seq.ready ? 100 : undefined}
        >
          <m.div className="progress-fill" style={{ scaleX: seq.progress }} />
          <div className="progress-segments" />
        </div>
        <button className="sequence-skip" onClick={seq.ready ? enterGuess : skip}>
          {seq.ready ? (
            t('CONTINUE', 'ПРОДОЛЖИТЬ')
          ) : (
            <>
              <FastForward size={14} />
              {t('SKIP ANIMATION', 'ПРОПУСТИТЬ')}
            </>
          )}
        </button>
      </div>
      {fx && seq.character && <RevealFx variant={fx} intro={choice.intro} bg={choice.bg} seed={roundSeed({ ...snapshot, character: seq.character })} character={seq.character} language={settings.language} onDone={endFx} />}
      <SecretControls session={session} t={t} arm={false} className="on-draw" />
      <span className="selection-result-id" data-testid="selection-result" data-wheel-index={seq.selectedIndex}>
        {seq.ready && seq.character ? characterName(seq.character, settings.language) : ''}
      </span>
    </section>
  );
}

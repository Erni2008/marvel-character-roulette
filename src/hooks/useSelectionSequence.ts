import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motionValue, useMotionValue } from 'motion/react';
import { cardShufflePose, DECK_SIZE } from '../domain/shuffle';
import { selectionProgress, wheelStopAngle } from '../domain/game';
import type { Character, SelectionMethod } from '../domain/game';
import { rng } from '../domain/seed';
/** Share of the roulette timeline spent spinning; the rest is the reveal. */
const WHEEL_END = 0.9;
/** How many heroes ride on the game wheel: few enough that every face reads at a glance. */
const WHEEL_SLOTS = 16;
/**
 * Professional wheel motion: a short motor spin-up, then a long friction-like
 * ease-out (quintic) so the last pegs crawl past the pointer. Velocity is
 * continuous where the two phases meet.
 */
export function wheelSpin(t: number) {
  const a = 0.07,
    k = (5 * a) / (2 + 3 * a); // 2k/a = 5(1-k)/(1-a)
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (t < a) return k * (t / a) ** 2;
  const u = (t - a) / (1 - a);
  return k + (1 - k) * (1 - (1 - u) ** 5);
}
interface Options {
  method: SelectionMethod;
  entries: Character[];
  prepare: () => Character;
  reveal: () => void;
  continueToGuess: () => void;
  motion: boolean;
  restored: boolean;
  /** round seed: the wheel order comes from it, so the OBS mirror builds the same wheel */
  seed?: string;
  /** ms already played elsewhere (the OBS mirror catches up with the tablet) */
  startOffset?: number;
}
/**
 * Game wheel motion: snappy spin-up, then a cubic ease-out that stops exactly at the end
 * (no long crawl where the wheel looks stopped but the round is still waiting).
 */
export function gameSpin(t: number) {
  const a = 0.06,
    k = (3 * a) / (2 + a); // velocity-continuous junction
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (t < a) return k * (t / a) ** 2;
  const u = (t - a) / (1 - a);
  return k + (1 - k) * (1 - (1 - u) ** 3);
}
export function useSelectionSequence({
  method,
  entries,
  prepare,
  reveal,
  continueToGuess,
  motion,
  restored,
  seed,
  startOffset = 0,
}: Options) {
  const progress = useMotionValue(restored ? 1 : 0),
    rotation = useMotionValue(0),
    wheelOpacity = useMotionValue(1);
  const deck = useMemo(
    () =>
      Array.from({ length: DECK_SIZE }, (_, index) => ({
        index,
        x: motionValue('0%'),
        y: motionValue('0%'),
        rotate: motionValue(0),
        yaw: motionValue(0),
        scale: motionValue(1),
        opacity: motionValue(0),
        layer: motionValue(DECK_SIZE - index),
      })),
    [],
  );
  const [character, setCharacter] = useState<Character | null>(null),
    [ready, setReady] = useState(restored),
    [frontVisible, setFrontVisible] = useState(restored),
    [stage, setStage] = useState(0),
    [selectedIndex, setSelectedIndex] = useState(-1),
    [wheelEntries, setWheelEntries] = useState(() => entries.slice(0, WHEEL_SLOTS)), // never mount the whole roster on the wheel
    [wheelRest, setWheelRest] = useState(0);
  const frame = useRef(0),
    hold = useRef<ReturnType<typeof setTimeout> | null>(null),
    done = useRef(false),
    finishRef = useRef<() => void>(() => {}),
    options = useRef({ prepare, reveal, continueToGuess });
  options.current = { prepare, reveal, continueToGuess };
  useEffect(() => {
    done.current = false;
    const winner = options.current.prepare();
    setCharacter(winner);
    // Every enabled character is on the wheel, in a fresh order each round.
    const random = seed ? rng(`${seed}:${winner.id}:wheel`) : Math.random;
    const shuffled = <T,>(a: T[]) => {
      const r = [...a];
      for (let i = r.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [r[i], r[j]] = [r[j], r[i]];
      }
      return r;
    };
    const others = shuffled(entries.filter((c) => c.id !== winner.id && c.enabled !== false));
    // The winner is already drawn fairly from the whole deck; the wheel shows it among a random handful.
    const list = shuffled([winner, ...(method === 'roulette' ? others.slice(0, WHEEL_SLOTS - 1) : others)]);
    setWheelEntries(list);
    const index = list.findIndex((c) => c.id === winner.id),
      target = wheelStopAngle(index, list.length, method === 'roulette' && motion ? 6 : 4);
    setWheelRest(target);
    let start = performance.now() - startOffset,
      elapsed = 0,
      currentStage = -1,
      currentFront = restored;
    const duration = motion ? (method === 'card' ? 3300 : 6200) : 800;
    function pose(p: number) {
      progress.set(p);
      if (method === 'roulette') {
        const wheelP = Math.min(1, p / WHEEL_END);
        rotation.set(target * (motion ? gameSpin(wheelP) : selectionProgress(wheelP)));
      } else {
        rotation.set(target * selectionProgress(Math.min(1, p / 0.82)));
      }
      if (method === 'card') {
        const facing = motion ? cardShufflePose(0, p).yaw >= 90 : p === 1;
        if (facing !== currentFront) {
          currentFront = facing;
          setFrontVisible(facing);
        }
        for (const card of deck) {
          const v = motion
            ? cardShufflePose(card.index, p)
            : {
                ...cardShufflePose(card.index, 1),
                opacity: card.index === 0 ? 1 : 0,
                yaw: p === 1 ? 180 : 0,
              };
          card.x.set(`${v.x}%`);
          card.y.set(`${v.y}%`);
          card.rotate.set(v.rotate);
          card.yaw.set(v.yaw);
          card.scale.set(v.scale);
          card.opacity.set(v.opacity);
          card.layer.set(v.layer);
        }
      }
      wheelOpacity.set(1);
      const step =
        method === 'card'
          ? p < 0.12
            ? 0
            : p < 0.77
              ? 1
              : p < 0.86
                ? 2
                : 3
          : p < 0.07
            ? 0
            : p < WHEEL_END - 0.04
              ? 1
              : p < WHEEL_END
                ? 2
                : 3;
      if (step !== currentStage) {
        currentStage = step;
        setStage(step);
        if (step === 3) setSelectedIndex(index);
      }
    }
    function finish() {
      if (done.current) return;
      done.current = true;
      cancelAnimationFrame(frame.current);
      pose(1);
      setSelectedIndex(index);
      setReady(true);
      options.current.reveal();
      hold.current = setTimeout(() => options.current.continueToGuess(), motion ? 2400 : 650);
    }
    finishRef.current = finish;
    function tick(now: number) {
      elapsed = Math.min(duration, now - start);
      const p = elapsed / duration;
      pose(p);
      if (p < 1) frame.current = requestAnimationFrame(tick);
      else finish();
    }
    function visibility() {
      if (document.hidden) {
        cancelAnimationFrame(frame.current);
      } else if (!done.current) {
        start = performance.now() - elapsed;
        frame.current = requestAnimationFrame(tick);
      }
    }
    const duration0 = motion ? (method === 'card' ? 3300 : 6200) : 800;
    if (restored || startOffset >= duration0) finish();
    else frame.current = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      cancelAnimationFrame(frame.current);
      if (hold.current) clearTimeout(hold.current);
      document.removeEventListener('visibilitychange', visibility);
    };
    // The selected record and trajectory are fixed once per mounted round, independent of render frames.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const skip = useCallback(() => finishRef.current(), []);
  return {
    character,
    ready,
    frontVisible,
    stage,
    selectedIndex,
    wheelEntries,
    wheelRest,
    skip,
    progress,
    rotation,
    wheelOpacity,
    deck,
  };
}

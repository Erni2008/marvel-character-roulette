import { useCallback, useEffect, useRef, useState } from 'react';
/**
 * Hero stopwatch — no time limit (the hero stays until the host decides).
 * Earlier builds had a limit. Counts wall-clock time (Date.now), so it keeps running while the
 * app is minimised, the iPad is locked or the tab is in the background — and, because the running
 * state is saved with the session, even after iOS unloads and reloads the page.
 * It only stops on an explicit pause (button, game menu, settings).
 */
export function useCountdown(
  total: number,
  initialElapsed: number,
  onExpire: () => void,
  onSave: (elapsed: number, running: boolean) => void,
  resumeRunning = false,
) {
  const elapsed = useRef(initialElapsed),
    anchor = useRef(Date.now()),
    runningRef = useRef(resumeRunning),
    startedRef = useRef(initialElapsed > 0 || runningRef.current);
  const [running, setRunning] = useState(runningRef.current),
    [started, setStarted] = useState(startedRef.current),
    [remaining, setRemaining] = useState(Math.max(0, total - Math.floor(initialElapsed / 1000))),
    [seconds, setSeconds] = useState(Math.floor(initialElapsed / 1000));
  const saveRef = useRef(onSave);
  void onExpire; // no time limit any more: nothing ever expires
  useEffect(() => {
    saveRef.current = onSave;
  });
  const measure = useCallback(
    () => elapsed.current + (runningRef.current ? Math.max(0, Date.now() - anchor.current) : 0),
    [],
  );
  const pause = useCallback(() => {
    if (runningRef.current) {
      elapsed.current = measure();
      runningRef.current = false;
      setRunning(false);
      saveRef.current(elapsed.current, false);
    }
  }, [measure]);
  const toggle = useCallback(() => {
    if (runningRef.current) {
      pause();
    } else {
      anchor.current = Date.now();
      runningRef.current = true;
      startedRef.current = true;
      setRunning(true);
      setStarted(true);
      saveRef.current(elapsed.current, true);
    }
  }, [pause]);
  const tick = useCallback(() => {
    const value = measure();
    setSeconds(Math.floor(value / 1000));
    setRemaining(Math.max(0, total - Math.floor(value / 1000)));
  }, [measure, total]);
  useEffect(() => {
    if (!running) return;
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [running, tick]);
  useEffect(() => {
    // Leaving the app: don't pause — just checkpoint, so an OS reload resumes with the right time.
    const checkpoint = () => {
      if (!runningRef.current) return;
      elapsed.current = measure();
      anchor.current = Date.now();
      saveRef.current(elapsed.current, true);
    };
    const visibility = () => (document.hidden ? checkpoint() : tick());
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', checkpoint);
    window.addEventListener('focus', tick);
    window.addEventListener('roulette:pause', pause);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', checkpoint);
      window.removeEventListener('focus', tick);
      window.removeEventListener('roulette:pause', pause);
    };
  }, [pause, measure, tick]);
  // Leaving the screen: persist the time. Never flip the running flag here — React may run this
  // cleanup and re-mount immediately (StrictMode), and the timer must keep counting.
  useEffect(
    () => () => {
      if (runningRef.current) saveRef.current(measure(), false);
    },
    [measure],
  );
  return {
    /** whole seconds spent on this hero */
    seconds,
    remaining,
    running,
    started,
    hasStarted: () => startedRef.current,
    toggle,
    pause,
    measure,
  };
}

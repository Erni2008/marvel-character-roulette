import { useCallback, useSyncExternalStore } from 'react';
import { getUi, isViewer, setUi, subscribeUi } from './obs';

/**
 * UI state that the OBS mirror must show too (a hint flipped open, a held-cards tray, an exit
 * animation). On the tablet it behaves like useState and is sent to OBS; in OBS it follows the
 * tablet and the setter does nothing. Use a key that changes per round so old values never leak.
 */
export function useShared<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const value = useSyncExternalStore(
    subscribeUi,
    () => getUi<T>(key, initial),
    () => initial,
  );
  const set = useCallback(
    (v: T | ((prev: T) => T)) => {
      if (isViewer) return;
      const next = typeof v === 'function' ? (v as (p: T) => T)(getUi<T>(key, initial)) : v;
      setUi(key, next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  return [value, set];
}

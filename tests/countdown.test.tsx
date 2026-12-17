import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCountdown } from '../src/hooks/useCountdown';
afterEach(() => vi.useRealTimers());
const fake = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
it('counts wall-clock time, pauses accurately, and has no time limit', () => {
  fake();
  const expire = vi.fn(),
    save = vi.fn();
  const { result, unmount } = renderHook(() => useCountdown(15, 0, expire, save));
  act(() => {
    result.current.toggle();
    expect(result.current.hasStarted()).toBe(true);
  });
  act(() => vi.advanceTimersByTime(4000));
  expect(result.current.seconds).toBe(4);
  act(() => result.current.pause());
  act(() => vi.advanceTimersByTime(10000));
  expect(result.current.seconds).toBe(4);
  expect(save).toHaveBeenLastCalledWith(4000, false);
  act(() => result.current.toggle());
  // well past the old 15 s "limit": still running, nothing expires
  act(() => vi.advanceTimersByTime(60000));
  expect(result.current.seconds).toBe(64);
  expect(result.current.running).toBe(true);
  expect(expire).not.toHaveBeenCalled();
  unmount();
});
it('pauses for navigation and saves elapsed time', () => {
  fake();
  const save = vi.fn();
  const { result, unmount } = renderHook(() => useCountdown(30, 5000, vi.fn(), save));
  act(() => result.current.toggle());
  act(() => vi.advanceTimersByTime(2500));
  act(() => window.dispatchEvent(new Event('roulette:pause')));
  expect(result.current.running).toBe(false);
  expect(save).toHaveBeenLastCalledWith(7500, false);
  unmount();
});
it('keeps running while the app is minimised and checkpoints the running state', () => {
  fake();
  const save = vi.fn();
  const { result, unmount } = renderHook(() => useCountdown(120, 0, vi.fn(), save));
  act(() => result.current.toggle());
  act(() => vi.advanceTimersByTime(3000));
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  act(() => {
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(result.current.running).toBe(true);
  expect(save).toHaveBeenLastCalledWith(3000, true);
  // 20 s in the background (intervals may not fire there; only the clock moves)
  vi.setSystemTime(Date.now() + 20000);
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(result.current.seconds).toBe(23);
  unmount();
});
it('resumes a timer that was running when the page was unloaded', () => {
  fake();
  const { result, unmount } = renderHook(() => useCountdown(60, 12000, vi.fn(), vi.fn(), true));
  expect(result.current.running).toBe(true);
  act(() => vi.advanceTimersByTime(3000));
  expect(result.current.seconds).toBe(15);
  unmount();
});

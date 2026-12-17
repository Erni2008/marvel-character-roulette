import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
export function usePWA() {
  const [error, setError] = useState<string | null>(null),
    [updating, setUpdating] = useState(false),
    [offline, setOffline] = useState(!navigator.onLine),
    [install, setInstall] = useState<InstallEvent | null>(null);
  const {
    offlineReady: [ready, setReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError: () =>
      setError('Offline installation could not finish. Check your connection and retry.'),
    onRegisteredSW: (_, r) => {
      if (r) registration.current = r;
    },
  });
  const [registration] = useState<{ current: ServiceWorkerRegistration | undefined }>({
    current: undefined,
  });
  useEffect(() => {
    const online = () => setOffline(!navigator.onLine),
      prompt = (e: Event) => {
        e.preventDefault();
        setInstall(e as InstallEvent);
      };
    window.addEventListener('online', online);
    window.addEventListener('offline', online);
    window.addEventListener('beforeinstallprompt', prompt);
    const onInstalled = () => setInstall(null);
    window.addEventListener('appinstalled', onInstalled);
    const onChunk = (event: Event) => {
      event.preventDefault();
      // a chunk of an older build is gone: reload into the new one right away unless a round is running
      const busy = ['draw', 'guess', 'summary', 'custom'].includes(document.documentElement.dataset.screen ?? '');
      if (!busy) location.reload();
      else setError('A new version is available. Reload to recover this screen; your session is saved.');
    };
    window.addEventListener('vite:preloadError', onChunk);
    const id = setInterval(
      () => {
        if (!document.hidden && navigator.onLine)
          void registration.current?.update().catch(() => {});
      },
      5 * 60 * 1000,
    );
    const check = () => {
      if (!document.hidden && navigator.onLine) void registration.current?.update().catch(() => {});
    };
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', online);
      window.removeEventListener('beforeinstallprompt', prompt);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('vite:preloadError', onChunk);
      clearInterval(id);
      document.removeEventListener('visibilitychange', check);
    };
  }, [registration]);
  // Auto-apply new versions when not mid-round (the stream should always run the latest build).
  // A new version waits until nothing is in progress (draw, guess, results, custom wheel), then applies
  // itself; the session, stats, settings and custom wheel all live in localStorage, so nothing resets.
  useEffect(() => {
    if (!needRefresh) return;
    const tryApply = () => {
      const busy = ['draw', 'guess', 'summary', 'custom'].includes(document.documentElement.dataset.screen ?? '');
      if (!busy) void updateServiceWorker(true);
    };
    tryApply();
    window.addEventListener('roulette:screen', tryApply);
    return () => {
      window.removeEventListener('roulette:screen', tryApply);
    };
  }, [needRefresh, updateServiceWorker]);
  async function update() {
    window.dispatchEvent(new Event('roulette:pause'));
    setUpdating(true);
    setError(null);
    try {
      await registration.current?.update();
      await updateServiceWorker(true);
    } catch {
      setError(
        'The update could not be downloaded. Your current offline version is still available.',
      );
    } finally {
      setUpdating(false);
    }
  }
  async function retry() {
    setError(null);
    try {
      if (registration.current) await registration.current.update();
      else location.reload();
    } catch {
      setError('Still offline. Keep playing and try again when connected.');
    }
  }
  async function promptInstall() {
    if (!install) return;
    await install.prompt();
    if ((await install.userChoice).outcome === 'accepted') setInstall(null);
  }
  return {
    ready,
    setReady,
    needRefresh,
    setNeedRefresh,
    error,
    setError,
    updating,
    offline,
    install,
    promptInstall,
    update,
    retry,
  };
}

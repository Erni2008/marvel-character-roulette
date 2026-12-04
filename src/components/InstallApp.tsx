import { Download, PlusSquare, Share, X } from 'lucide-react';
import { AnimatePresence, motion as m } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useGame } from '../app/Store';

/** Chrome/Edge/Android hand us this event so a single tap can open the native install dialog. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let captured: InstallPromptEvent | null = null;
if (typeof window !== 'undefined')
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    captured = e as InstallPromptEvent;
  });

const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/**
 * "Install the app" button for the home screen.
 * Android/Chrome: one tap opens the system install dialog.
 * iPad/iPhone: Safari doesn't let sites install themselves, so we show the 2-tap path (Share → Add to Home Screen).
 * Hidden once the game already runs as an installed app.
 */
export function InstallApp() {
  const { t } = useGame();
  const [installed, setInstalled] = useState(isStandalone);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const done = () => setInstalled(true);
    window.addEventListener('appinstalled', done);
    return () => window.removeEventListener('appinstalled', done);
  }, []);

  if (installed) return null;

  const install = async () => {
    if (captured) {
      await captured.prompt();
      const { outcome } = await captured.userChoice;
      captured = null;
      if (outcome === 'accepted') setInstalled(true);
      return;
    }
    setHelp(true);
  };

  const ios = isIOS();
  return (
    <>
      <button className="install-app" onClick={install}>
        <Download size={18} />
        <span>{t('INSTALL ON THIS DEVICE', 'УСТАНОВИТЬ НА УСТРОЙСТВО')}</span>
      </button>
      {createPortal(
        <AnimatePresence>
          {help && (
            <m.div
              className="install-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setHelp(false)}
            >
              <m.div
                className="install-sheet"
                role="dialog"
                aria-label={t('Install the app', 'Установка приложения')}
                initial={{ y: 40, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 20, opacity: 0 }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  className="install-x"
                  onClick={() => setHelp(false)}
                  aria-label={t('Close', 'Закрыть')}
                >
                  <X size={18} />
                </button>
                <img
                  className="install-icon"
                  src={`${import.meta.env.BASE_URL}icons/apple-touch-icon.png`}
                  alt=""
                />
                <h2>{t('Put the game on your Home Screen', 'Игра на экране «Домой»')}</h2>
                <p className="install-lead">
                  {t(
                    'It opens full screen like a normal app and works offline.',
                    'Откроется на весь экран, как обычное приложение, и работает без интернета.',
                  )}
                </p>
                {ios ? (
                  <ol className="install-steps">
                    <li>
                      <b>1</b>
                      <span>
                        {t('Tap', 'Нажмите')} <Share size={18} className="install-glyph" />{' '}
                        {t('Share in the Safari toolbar', '«Поделиться» вверху Safari')}
                      </span>
                    </li>
                    <li>
                      <b>2</b>
                      <span>
                        {t('Choose', 'Выберите')} <PlusSquare size={18} className="install-glyph" />{' '}
                        {t('“Add to Home Screen”', '«На экран „Домой“»')}
                      </span>
                    </li>
                    <li>
                      <b>3</b>
                      <span>{t('Tap “Add”. Done!', 'Нажмите «Добавить». Готово!')}</span>
                    </li>
                  </ol>
                ) : (
                  <ol className="install-steps">
                    <li>
                      <b>1</b>
                      <span>
                        {t(
                          'Open the browser menu (⋮ or the install icon in the address bar)',
                          'Откройте меню браузера (⋮ или значок установки в адресной строке)',
                        )}
                      </span>
                    </li>
                    <li>
                      <b>2</b>
                      <span>
                        {t(
                          'Choose “Install app” / “Add to Home screen”',
                          'Выберите «Установить приложение» / «Добавить на главный экран»',
                        )}
                      </span>
                    </li>
                  </ol>
                )}
                {ios && (
                  <p className="install-note">{t('Works in Safari.', 'Работает в Safari.')}</p>
                )}
              </m.div>
            </m.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

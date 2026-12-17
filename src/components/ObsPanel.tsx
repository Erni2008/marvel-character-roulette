import { useState, useSyncExternalStore } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { getLinkStatus, hostEnabled, newHostRoom, obsLink, startHost, stopHost, subscribeStatus } from '../app/obs';

/**
 * Settings → "OBS mode": the game streams itself into an OBS Browser Source, so the streamer never
 * has the game on his monitors (no window capture to peek at) and can't spoil the hero by accident.
 */
export default function ObsPanel({ t }: { t: (en: string, ru: string) => string }) {
  const status = useSyncExternalStore(subscribeStatus, getLinkStatus),
    [on, setOn] = useState(hostEnabled),
    [link, setLink] = useState(() => obsLink()),
    [copied, setCopied] = useState(false);
  const toggle = () => {
    if (on) stopHost();
    else void startHost();
    setOn(!on);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const el = document.getElementById('obs-url') as HTMLInputElement | null;
      el?.select();
      document.execCommand?.('copy');
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  const state = !on ? 'off' : status.viewers > 0 ? 'live' : status.state;
  const label =
    state === 'live'
      ? t('OBS connected — streaming', 'OBS подключён — идёт трансляция')
      : state === 'ready'
        ? t('Ready — waiting for OBS', 'Готово — ждём OBS')
        : state === 'connecting'
          ? t('Connecting…', 'Подключение…')
          : state === 'error'
            ? t('No connection, retrying…', 'Нет связи, пробуем снова…')
            : t('Off', 'Выключено');
  return (
    <div className="obs-link">
      <label className="settings-toggle">
        <span>{t('OBS mode (hidden from the streamer)', 'Режим OBS (стример не видит экран)')}</span>
        <input type="checkbox" checked={on} onChange={toggle} />
        <i />
      </label>
      <span className={`obs-state ${state}`}>
        <i /> {label}
      </span>
      {on && (
        <>
          <div className="obs-url">
            <input id="obs-url" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label={t('Link for OBS', 'Ссылка для OBS')} />
            <button className="small" onClick={copy}>
              <Copy size={14} /> {copied ? t('Copied', 'Скопировано') : t('Copy', 'Копировать')}
            </button>
          </div>
          <ol>
            <li>{t('OBS on the stream PC: Sources → + → Browser.', 'В OBS на компьютере стрима: Источники → + → «Браузер».')}</li>
            <li>{t('Paste this link as URL, width 1920, height 1080; tick “Control audio via OBS”.', 'Вставь эту ссылку в «URL», ширина 1920, высота 1080, отметь «Управлять аудио через OBS».')}</li>
            <li>{t('Right-click the OBS preview → Disable preview. The game now exists only on the stream.', 'Правой кнопкой по предпросмотру OBS → «Отключить предпросмотр». Игра теперь есть только в эфире.')}</li>
            <li>{t('Play on the tablet as usual: OBS repeats everything live, with sound.', 'Играй на планшете как обычно: OBS повторяет всё вживую, со звуком.')}</li>
          </ol>
          <div className="obs-actions">
            <button
              className="small"
              onClick={() => {
                const r = newHostRoom();
                setLink(obsLink(r));
              }}
            >
              <RefreshCw size={14} /> {t('New link (old one stops working)', 'Новая ссылка (старая перестанет работать)')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

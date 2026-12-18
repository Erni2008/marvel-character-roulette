import { useState, useSyncExternalStore } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import StreamCheck from './StreamCheck';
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
      ? status.via === 'relay'
        ? t('OBS connected through the internet relay — streaming', 'OBS подключён через интернет-ретранслятор — идёт трансляция')
        : t('OBS connected — streaming', 'OBS подключён — идёт трансляция')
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
      {on && <StreamCheck t={t} />}
      {on && status.viewers > 0 && status.diag && (
        <div className={`obs-perf ${status.diag.software || status.diag.fps < 45 || status.diag.modern === false ? 'bad' : 'good'}`}>
          <b>
            {t('OBS runs at', 'OBS работает на')} {status.diag.fps} FPS
          </b>
          {status.diag.via && (
            <small className="obs-linkinfo">
              {t('Link', 'Связь')}:{' '}
              {status.diag.via === 'both'
                ? t('direct + relay (backup)', 'напрямую + ретранслятор (запасной)')
                : status.diag.via === 'direct'
                  ? t('direct', 'напрямую')
                  : t('through the relay', 'через ретранслятор')}
              {status.diag.rtt != null ? ` · ${t('delay', 'задержка')} ${status.diag.rtt} ${t('ms', 'мс')}` : ''}
              {` · ${t('drops', 'обрывов')}: ${status.diag.drops ?? 0}`}
            </small>
          )}
          {status.diag.software ? (
            <>
              <p>
                {t(
                  'OBS draws without the graphics card, so the 3D reveals can’t reach 60 FPS (the game has switched to light graphics). Fix it once on the stream PC:',
                  'OBS рисует без видеокарты, поэтому 3D-раскрытия не дотягивают до 60 FPS (игра уже включила облегчённую графику). Исправь один раз на компьютере стрима:',
                )}
              </p>
              <ol>
                {status.diag.inObs ? (
                  <>
                    <li>{t('OBS → Settings → Advanced → Sources: tick “Enable Browser Source Hardware Acceleration”.', 'OBS → Настройки → Расширенные → Источники: отметь «Включить аппаратное ускорение источника браузера».')}</li>
                    <li>{t('Restart OBS.', 'Перезапусти OBS.')}</li>
                    <li>{t('Laptop with two GPUs: Windows Settings → Display → Graphics → OBS → High performance.', 'Ноутбук с двумя видеокартами: Параметры Windows → Дисплей → Графика → OBS → «Высокая производительность».')}</li>
                  </>
                ) : (
                  <>
                    <li>{t('Chrome → Settings → System → turn on “Use graphics acceleration when available”.', 'Chrome → Настройки → Система → включи «Использовать графическое ускорение (при наличии)».')}</li>
                    <li>{t('Restart Chrome.', 'Перезапусти Chrome.')}</li>
                  </>
                )}
              </ol>
            </>
          ) : status.diag.fps < 45 ? (
            <p>{t('The stream PC is busy: close heavy programs or lower OBS output to 1080p 60.', 'Компьютер стрима перегружен: закрой тяжёлые программы или поставь в OBS вывод 1080p 60.')}</p>
          ) : (
            <p>{status.diag.modern === false ? t('Graphics card in use.', 'Видеокарта работает.') : t('Graphics card in use — smooth.', 'Видеокарта работает — всё плавно.')}</p>
          )}
          {status.diag.modern === false && (
            <p className="obs-old">
              {status.diag.inObs
                ? t(
                    'This OBS is too old for the game (its built-in browser lacks features the game uses: colours, sizes and layout may look wrong). Update OBS to version 31 or newer: obsproject.com.',
                    'Этот OBS слишком старый для игры (во встроенном браузере нет нужных возможностей: цвета, размеры и раскладка могут отображаться неправильно). Обнови OBS до версии 31 или новее: obsproject.com.',
                  )
                : t('This browser is too old for the game: update Chrome / Edge.', 'Этот браузер слишком старый для игры: обнови Chrome / Edge.')}
            </p>
          )}
          <small>
            {status.diag.gpu}
            {status.diag.chrome ? ` · Chromium ${status.diag.chrome}` : ''}
            {status.diag.os ? ` · ${status.diag.os}` : ''}
          </small>
        </div>
      )}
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

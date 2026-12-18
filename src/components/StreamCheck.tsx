import { useEffect, useState, useSyncExternalStore } from 'react';
import { CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { getLinkStatus, subscribeStatus } from '../app/obs';

type Level = 'ok' | 'warn' | 'bad';
type Row = { level: Level; text: string };

/**
 * Settings → OBS: "Ready to stream?" — one look tells whether the stream will run smoothly, from
 * what OBS itself reports (frame rate, graphics card, browser, link quality), with the fix for
 * anything that isn't right. Plus the one-time checklist for OBS, Windows and the tablet.
 */
export default function StreamCheck({ t }: { t: (en: string, ru: string) => string }) {
  const status = useSyncExternalStore(subscribeStatus, getLinkStatus);
  // re-evaluate "fresh" even when nothing new arrives
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 2000);
    return () => clearInterval(id);
  }, []);
  if (status.state === 'off') return null;
  const d = status.diag && Date.now() - (status.diag.at ?? 0) < 20000 ? status.diag : null;
  const rows: Row[] = [];
  if (!status.viewers || !d) {
    rows.push({ level: 'bad', text: t('OBS is not connected yet: add the link in OBS (steps below) and wait 10 seconds.', 'OBS ещё не подключён: вставь ссылку в OBS (шаги ниже) и подожди 10 секунд.') });
  } else {
    // picture
    if (d.software) rows.push({ level: 'bad', text: t('OBS draws without the graphics card — see the fix above.', 'OBS рисует без видеокарты — как исправить, написано выше.') });
    else if (d.fps < 45) rows.push({ level: 'bad', text: t(`OBS runs at ${d.fps} FPS: the PC is overloaded — close heavy programs.`, `OBS работает на ${d.fps} FPS: компьютер перегружен — закрой тяжёлые программы.`) });
    else if (d.fps < 55) rows.push({ level: 'warn', text: t(`OBS runs at ${d.fps} FPS (60 is best): set the Browser source to a custom 60 FPS.`, `OBS работает на ${d.fps} FPS (лучше 60): в источнике «Браузер» включи свою частоту кадров 60.`) });
    else rows.push({ level: 'ok', text: t(`Picture: ${d.fps} FPS, graphics card in use.`, `Картинка: ${d.fps} FPS, видеокарта работает.`) });
    if (d.modern === false) rows.push({ level: 'bad', text: t('OBS is too old: update to 31 or newer (obsproject.com).', 'OBS слишком старый: обнови до версии 31 или новее (obsproject.com).') });
    // link
    const gap = d.gap ?? 0,
      sec = (gap / 1000).toFixed(1);
    if (gap > 6000) rows.push({ level: 'bad', text: t(`The link froze for ${sec} s in the last minute: keep the tablet on the charger with the game open, on the same Wi-Fi as the PC.`, `Связь замирала на ${sec} с за последнюю минуту: держи планшет на зарядке с открытой игрой, в той же сети Wi-Fi, что и ПК.`) });
    else if (gap > 3500) rows.push({ level: 'warn', text: t(`A short pause of ${sec} s in the last minute — watch it.`, `Была короткая пауза ${sec} с за последнюю минуту — понаблюдай.`) });
    if (d.via === 'both') rows.push({ level: 'ok', text: t('Link: direct + backup relay — the best there is.', 'Связь: напрямую + запасной ретранслятор — лучший вариант.') });
    else if (d.via === 'direct') rows.push({ level: 'ok', text: t('Link: direct (the backup relay is reconnecting).', 'Связь: напрямую (запасной ретранслятор переподключается).') });
    else if (d.via === 'relay')
      rows.push({
        level: gap > 3500 ? 'warn' : 'ok',
        text: t('Link: through the relay only (the direct path is blocked by the network — fine, a bit more delay). Better: Windows network type “Private”.', 'Связь: только через ретранслятор (прямой путь закрыт сетью — работает, задержка чуть больше). Лучше: тип сети Windows «Частная».'),
      });
    if (d.rtt != null && d.rtt > 400) rows.push({ level: 'warn', text: t(`Delay ${d.rtt} ms: the tablet's taps reach the stream a bit late.`, `Задержка ${d.rtt} мс: нажатия на планшете доходят до стрима с опозданием.`) });
  }
  const worst: Level = rows.some((r) => r.level === 'bad') ? 'bad' : rows.some((r) => r.level === 'warn') ? 'warn' : 'ok';
  const Icon = (l: Level) => (l === 'ok' ? <CheckCircle2 size={15} /> : l === 'warn' ? <AlertTriangle size={15} /> : <XCircle size={15} />);
  return (
    <div className={`stream-check ${worst}`}>
      <b className="sc-title">
        {Icon(worst)}{' '}
        {worst === 'ok' ? t('Ready to stream', 'Всё готово к стриму') : worst === 'warn' ? t('Works — one thing to look at', 'Работает — но есть что поправить') : t('Not ready yet', 'Пока не готово')}
      </b>
      <ul>
        {rows.map((r, i) => (
          <li key={i} className={r.level}>
            {Icon(r.level)} <span>{r.text}</span>
          </li>
        ))}
      </ul>
      <details>
        <summary>{t('Before the stream: checklist (once)', 'Перед стримом: чек-лист (один раз)')}</summary>
        <b>OBS</b>
        <ol>
          <li>{t('Version 31 or newer (Help → About).', 'Версия 31 или новее (Справка → О программе).')}</li>
          <li>{t('Settings → Video → FPS 60. Settings → Advanced → Sources: “Enable Browser Source Hardware Acceleration” on.', 'Настройки → Видео → FPS 60. Настройки → Расширенные → Источники: «аппаратное ускорение источника браузера» включено.')}</li>
          <li>{t('Browser source: 1920 × 1080, “Use custom frame rate” → 60.', 'Источник «Браузер»: 1920 × 1080, «Использовать пользовательскую частоту кадров» → 60.')}</li>
          <li>{t('Browser source: untick “Shutdown source when not visible” and “Refresh browser when scene becomes active”.', 'Источник «Браузер»: сними галочки «Отключать источник, когда он не виден» и «Обновлять браузер, когда сцена становится активной».')}</li>
        </ol>
        <b>Windows</b>
        <ol>
          <li>{t('Settings → Network → your connection → network profile “Private”.', 'Параметры → Сеть и Интернет → твоё подключение → тип сети «Частная».')}</li>
          <li>{t('Laptop: on the charger, power mode “Best performance”.', 'Ноутбук: на зарядке, режим питания «Максимальная производительность».')}</li>
        </ol>
        <b>{t('Tablet', 'Планшет')}</b>
        <ol>
          <li>{t('On the charger. Settings → Display → Auto-Lock → Never. Low Power Mode off.', 'На зарядке. Настройки → Экран и яркость → Автоблокировка → Никогда. Режим энергосбережения выключен.')}</li>
          <li>{t('Same Wi-Fi as the PC (not a guest network).', 'Та же сеть Wi-Fi, что у ПК (не гостевая).')}</li>
          <li>{t('Keep the game on screen during the stream: do not switch apps (the game pauses in the background).', 'Во время стрима игра всё время на экране: не переключайся в другие приложения (в фоне игра замирает).')}</li>
        </ol>
        <b>{t('Spare plan, no tablet', 'Запасной план без планшета')}</b>
        <p>
          {t(
            'Open the game in Chrome on the stream PC (a window OBS does not capture), turn on OBS mode there and put that link in OBS. Both run on one computer: the network cannot get in the way.',
            'Открой игру в Chrome на компьютере стрима (в окне, которое OBS не захватывает), включи там «Режим OBS» и вставь эту ссылку в OBS. Обе части на одном компьютере — сеть не может помешать.',
          )}
        </p>
      </details>
    </div>
  );
}

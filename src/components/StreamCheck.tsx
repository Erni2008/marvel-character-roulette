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
    if (!d.inObs)
      rows.push({
        level: 'warn',
        text: t('The link is open in a normal browser, not in OBS. For the stream put it in OBS (Browser source): a browser slows down tabs you are not looking at.', 'Ссылка открыта в обычном браузере, а не в OBS. Для стрима вставь её в OBS (источник «Браузер»): браузер притормаживает вкладки, на которые ты не смотришь.'),
      });
    if (d.modern === false) rows.push({ level: 'bad', text: t('OBS is too old: update to 31 or newer (obsproject.com).', 'OBS слишком старый: обнови до версии 31 или новее (obsproject.com).') });
    // link
    const gap = d.gap ?? 0,
      sec = (gap / 1000).toFixed(1);
    if (gap > 3500) {
      // who was it: this tablet froze, the OBS page froze, or the data got stuck on the way
      const mine = status.selfStall ?? 0,
        theirs = d.selfStall ?? 0,
        level: Level = gap > 6000 ? 'bad' : 'warn';
      if (mine >= gap * 0.6)
        rows.push({
          level,
          text: t(
            `The TABLET froze for ${(mine / 1000).toFixed(1)} s in the last minute (game in the background, screen off, or Low Power Mode). Keep the game on screen, Auto-Lock “Never”, Low Power Mode off, on the charger.`,
            `ПЛАНШЕТ замирал на ${(mine / 1000).toFixed(1)} с за последнюю минуту (игра уходила в фон, гас экран или режим энергосбережения). Держи игру на экране, автоблокировка «Никогда», энергосбережение выключено, планшет на зарядке.`,
          ),
        });
      else if (theirs >= gap * 0.6)
        rows.push({
          level,
          text: d.inObs
            ? t(`The OBS page froze for ${(theirs / 1000).toFixed(1)} s: in the Browser source untick “Shutdown source when not visible”, and close heavy programs.`, `Страница в OBS замирала на ${(theirs / 1000).toFixed(1)} с: в источнике «Браузер» сними «Отключать источник, когда он не виден» и закрой тяжёлые программы.`)
            : t(`The Chrome tab froze for ${(theirs / 1000).toFixed(1)} s: Chrome slows down tabs that are minimized or covered. Use the link in OBS (Browser source), not in Chrome.`, `Вкладка Chrome замирала на ${(theirs / 1000).toFixed(1)} с: Chrome притормаживает свёрнутые и закрытые окнами вкладки. Вставь ссылку в OBS (источник «Браузер»), а не в Chrome.`),
        });
      else
        rows.push({
          level,
          text: t(
            `Both sides ran fine, but the data was held up on the way for ${sec} s (Wi-Fi or the internet). Put the tablet closer to the router (5 GHz), the PC on a cable; if it repeats — the spare plan below.`,
            `Обе стороны работали, но данные задержались в пути на ${sec} с (Wi-Fi или интернет). Поставь планшет ближе к роутеру (5 ГГц), ПК — по кабелю; если повторяется — запасной план ниже.`,
          ),
        });
    }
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

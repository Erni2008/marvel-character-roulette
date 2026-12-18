import { useState, useSyncExternalStore } from 'react';
import { Eye, EyeOff, RotateCcw, Send } from 'lucide-react';
import {
  chatConfig,
  getChatStatus,
  onChatMessage,
  resetBoard,
  setChatConfig,
  subscribeChat,
} from '../app/chat';

/** Settings → "Chat guesses (YouTube)": the stream's chat guesses the hero too. */
export default function ChatPanel({ t }: { t: (en: string, ru: string) => string }) {
  const status = useSyncExternalStore(subscribeChat, getChatStatus),
    [cfg, setCfg] = useState(chatConfig),
    [showKey, setShowKey] = useState(false),
    [testName, setTestName] = useState('Зритель'),
    [testText, setTestText] = useState('!г '),
    [sent, setSent] = useState(false);
  const save = (patch: Partial<typeof cfg>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    setChatConfig(patch);
  };
  const label =
    status.state === 'live'
      ? `${t('Reading chat', 'Читаю чат')}${status.detail ? `: ${status.detail}` : ''}`
      : status.state === 'idle'
        ? t('Ready — chat is read while a round is on', 'Готово — чат читается во время раунда')
        : status.state === 'connecting'
          ? t('Looking for the live stream…', 'Ищу эфир…')
          : status.state === 'setup'
            ? t('Enter the channel and the API key', 'Укажи канал и API-ключ')
            : status.state === 'error'
              ? (status.detail ?? t('Error', 'Ошибка'))
              : t('Off', 'Выключено');
  const css =
    status.state === 'live'
      ? 'live'
      : status.state === 'idle'
        ? 'ready'
        : status.state === 'off'
          ? 'off'
          : status.state === 'error'
            ? 'error'
            : 'connecting';
  return (
    <div className="obs-link chat-setup">
      <label className="settings-toggle">
        <span>{t('Chat guesses (YouTube)', 'Угадывает чат (YouTube)')}</span>
        <input type="checkbox" checked={cfg.on} onChange={() => save({ on: !cfg.on })} />
        <i />
      </label>
      <span className={`obs-state ${css}`}>
        <i /> {label}
      </span>
      {cfg.on && (
        <>
          <p className="hint">
            {t(
              'On stream the hero is a “?” card while viewers guess. Viewers type “!г name” in chat; the stream shows who got it, never the answer. Points: 1st — 3, 2nd — 2, others — 1.',
              'Пока зрители угадывают, на стриме карточка «?». Зрители пишут в чат «!г имя»; на стриме видно, кто угадал, но не ответ. Очки: 1-й — 3, 2-й — 2, остальные — 1.',
            )}
          </p>
          <div
            className="field"
            role="radiogroup"
            aria-label={t('When the stream sees the hero', 'Когда зрители видят героя')}
          >
            {t('When the stream sees the hero', 'Когда зрители видят героя')}
            <div className="chat-mode">
              {(
                [
                  [
                    'end',
                    t('After the round', 'После раунда'),
                    t(
                      'Stays “?” while viewers guess; opens when the host decides the round or taps “Show”.',
                      'Пока зрители угадывают — «?». Открывается, когда ведущий завершил раунд или нажал «Показать».',
                    ),
                  ],
                  [
                    'first',
                    t('At the first right answer', 'При первом правильном ответе'),
                    t(
                      'The card opens on stream the moment the first viewer gets it right.',
                      'Карточка открывается на стриме сразу, как только первый зритель ответил правильно.',
                    ),
                  ],
                ] as const
              ).map(([v, title, hint]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={cfg.reveal === v}
                  className={`chat-mode-opt ${cfg.reveal === v ? 'on' : ''}`}
                  onClick={() => save({ reveal: v })}
                >
                  <b>{title}</b>
                  <small>{hint}</small>
                </button>
              ))}
            </div>
            <small className="hint">
              {t(
                'Only the name counts, without what is in brackets: “Spider-Man (Stealth Suit)” → “!г spider-man”. The first is whoever SENT the message first.',
                'Засчитывается только имя, без того, что в скобках: «Человек-паук (Стелс-костюм)» → «!г человек-паук». Первым считается тот, кто РАНЬШЕ отправил сообщение.',
              )}
            </small>
          </div>
          <label className="field">
            {t('YouTube channel or live link', 'Канал YouTube или ссылка на эфир')}
            <input
              type="text"
              value={cfg.source}
              placeholder="@channel  /  youtube.com/live/…"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => save({ source: e.target.value })}
            />
          </label>
          <label className="field">
            {t('YouTube API key', 'API-ключ YouTube')}
            <span className="row">
              <input
                type={showKey ? 'text' : 'password'}
                value={cfg.key}
                placeholder="AIza…"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => save({ key: e.target.value.trim() })}
              />
              <button
                type="button"
                className="small"
                onClick={() => setShowKey(!showKey)}
                aria-label={t('Show key', 'Показать ключ')}
              >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </span>
          </label>
          <details>
            <summary>
              {t(
                'How to get a free API key (5 minutes)',
                'Как получить бесплатный API-ключ (5 минут)',
              )}
            </summary>
            <ol>
              <li>
                {t(
                  'Open console.cloud.google.com, sign in, create a project.',
                  'Открой console.cloud.google.com, войди, создай проект.',
                )}
              </li>
              <li>
                {t(
                  'APIs & Services → Library → “YouTube Data API v3” → Enable.',
                  '«API и сервисы» → «Библиотека» → «YouTube Data API v3» → «Включить».',
                )}
              </li>
              <li>
                {t(
                  'Credentials → Create credentials → API key. Copy it here.',
                  '«Учётные данные» → «Создать» → «Ключ API». Скопируй его сюда.',
                )}
              </li>
              <li>
                {t(
                  'Recommended: restrict the key to websites',
                  'Желательно: ограничь ключ сайтами',
                )}{' '}
                <code>{location.origin}/*</code>
                {t(' and to YouTube Data API v3.', ' и API «YouTube Data API v3».')}
              </li>
            </ol>
          </details>
          <p className="hint">
            {t('API used today', 'Израсходовано за сегодня')}: ~{status.units} / 10 000.{' '}
            {t(
              'Chat is read only while a round is on (~30 per minute).',
              'Чат читается только во время раунда (~30 в минуту).',
            )}
          </p>
          <label className="field">
            {t(
              'Test without YouTube: write as a viewer (during a round)',
              'Проверка без YouTube: написать как зритель (во время раунда)',
            )}
            <span className="row">
              <input
                type="text"
                value={testName}
                onChange={(e) => setTestName(e.target.value)}
                style={{ maxWidth: 130 }}
                aria-label={t('Name', 'Имя')}
              />
              <input
                type="text"
                value={testText}
                onChange={(e) => setTestText(e.target.value)}
                aria-label={t('Message', 'Сообщение')}
              />
              <button
                type="button"
                className="small"
                onClick={() => {
                  onChatMessage({ id: `test-${testName}`, name: testName || 'Зритель' }, testText);
                  setSent(true);
                  setTimeout(() => setSent(false), 1200);
                }}
              >
                <Send size={14} /> {sent ? t('Sent', 'Отправлено') : t('Send', 'Отправить')}
              </button>
            </span>
          </label>
          <div className="obs-actions">
            <button type="button" className="small" onClick={resetBoard}>
              <RotateCcw size={14} /> {t('Reset the chat leaderboard', 'Сбросить таблицу чата')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

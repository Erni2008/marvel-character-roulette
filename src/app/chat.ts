/**
 * "Chat guesses": the stream's YouTube chat plays along. Viewers type `!г <hero>`; the tablet reads
 * the live chat (YouTube Data API, the streamer's own API key), checks each answer silently and
 * keeps the score. Only who guessed (never what) goes on stream, so the chat can't spoil the hero
 * for the streamer through the stream itself.
 *
 * Runs on the tablet only (it knows the hero and owns the round). Chat is read only while a round
 * is open, which keeps the free daily API quota (10 000 units) enough for a long stream.
 */
import type { Character, GameSession, Screen } from '../domain/game';
import { isViewer, setUi } from './obs';
import { showToViewers } from './secret';

/* ------------------------------------------------------------------ config */
export interface ChatConfig {
  on: boolean;
  /** channel (@handle, link) or the live stream's link */
  source: string;
  key: string;
  /** when the stream sees the hero: 'end' — when the round is decided (or the host shows it),
   *  'first' — the moment the first viewer gets it right */
  reveal: 'end' | 'first';
}
const CFG_KEY = 'roulette.chat.v1',
  BOARD_KEY = 'roulette.chat.board.v2',
  ROUND_KEY = 'roulette.chat.round.v1',
  QUOTA_KEY = 'roulette.chat.quota.v1';
export function chatConfig(): ChatConfig {
  try {
    const c = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
    return { on: !!c.on, source: String(c.source ?? ''), key: String(c.key ?? ''), reveal: c.reveal === 'first' ? 'first' : 'end' };
  } catch {
    return { on: false, source: '', key: '', reveal: 'end' };
  }
}
export function setChatConfig(patch: Partial<ChatConfig>) {
  const next = { ...chatConfig(), ...patch };
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(next));
  } catch {
    /* optional */
  }
  if ('source' in patch || 'key' in patch) resetLink();
  setUi('chat.on', next.on);
  setUi('chat.reveal', next.reveal);
  pump();
}

/* ------------------------------------------------------------------ status */
export type ChatStatus = {
  state: 'off' | 'setup' | 'idle' | 'connecting' | 'live' | 'error';
  /** stream title once connected; error text otherwise */
  detail?: string;
  /** API units spent today (estimate) */
  units: number;
};
let status: ChatStatus = { state: 'off', units: unitsToday() };
const listeners = new Set<() => void>();
function setStatus(s: Partial<ChatStatus>) {
  status = { ...status, ...s, units: unitsToday() };
  listeners.forEach((f) => f());
}
export const getChatStatus = () => status;
export function subscribeChat(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
function today() {
  // the quota resets at midnight Pacific time
  return new Date(Date.now() - 8 * 3600e3).toISOString().slice(0, 10);
}
function unitsToday(): number {
  try {
    const q = JSON.parse(localStorage.getItem(QUOTA_KEY) || '{}');
    return q.day === today() ? Number(q.units) || 0 : 0;
  } catch {
    return 0;
  }
}
function spend(units: number) {
  try {
    localStorage.setItem(QUOTA_KEY, JSON.stringify({ day: today(), units: unitsToday() + units }));
  } catch {
    /* optional */
  }
}

/* ------------------------------------------------------------------ answers */
/** lower case, ё→е, letters and digits only */
export function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]/g, '');
}
/** a name without anything in brackets: "Человек-паук (Стелс-костюм)" → "Человек-паук" */
export function withoutBrackets(s: string) {
  const base = s.replace(/\s*[([（{][^)\]）}]*[)\]）}]\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return base || s.trim();
}
/** what counts as the answer: the hero's name in Russian and in English, WITHOUT what is in
 *  brackets (the costume / variant is never part of the answer) */
export function answersFor(c: Pick<Character, 'name' | 'nameRu'>): string[] {
  const out = new Set<string>();
  for (const n of [c.name, c.nameRu]) {
    if (!n) continue;
    const base = withoutBrackets(n);
    for (const v of [base, base.replace(/^the\s+/i, '')]) {
      const k = normalize(v);
      if (k.length >= 2) out.add(k);
    }
  }
  return [...out];
}
/** the answer as the host should read it: "Человек-паук / Spider-Man" */
export function answerLabel(c: Pick<Character, 'name' | 'nameRu'>) {
  const ru = c.nameRu ? withoutBrackets(c.nameRu) : '',
    en = withoutBrackets(c.name);
  return ru && ru !== en ? `${ru} / ${en}` : en;
}
function distance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
/** a typo or two is fine on long names, none on short ones */
export function isRightAnswer(guess: string, answers: string[]) {
  // a viewer who adds the costume in brackets still gets it: brackets are ignored on both sides
  const g = normalize(withoutBrackets(guess));
  if (g.length < 2) return false;
  return answers.some((a) => {
    if (a === g) return true;
    const tol = a.length >= 10 ? 2 : a.length >= 5 ? 1 : 0;
    return tol > 0 && distance(g, a, tol) <= tol;
  });
}
/** `!г Танос`, `!g thanos`, `!guess …`, `!ответ …` → "Танос"; anything else → null */
export function parseGuess(text: string): string | null {
  const m = /^\s*[!！]\s*(г|g|guess|у|угадать|ответ|o)(?:\s+|$)(.*)$/i.exec(text);
  return m && m[2].trim() ? m[2].trim().slice(0, 80) : null;
}

/* ------------------------------------------------------------------ round + score */
export interface ChatGuesser {
  id: string;
  name: string;
  /** when the viewer SENT it (YouTube's timestamp): the order of the race, not arrival order */
  at: number;
}
export interface ChatRound {
  key: string;
  heroId?: string;
  /** the first right answer made the card open on stream (reveal mode 'first') */
  revealedByChat?: boolean;
  /** when the card opened on stream before the round was decided: later answers can be copied
   *  from the stream, so only the ones sent before (plus a few seconds) count */
  revealedAt?: number;
  openedAt: number;
  closedAt?: number;
  outcome?: string | null;
  /** everyone who got it right, in order */
  guessers: ChatGuesser[];
  count: number;
  tries: number;
}
export interface ChatRow {
  id: string;
  name: string;
  pts: number;
  hits: number;
  firsts: number;
}
const POINTS = [3, 2];
/** the stream's "day": a stream that runs past midnight is still the same stream (cut at 6:00) */
const streamDay = () => new Date(Date.now() - 6 * 3600e3).toLocaleDateString('sv');
type Round = ChatRound & { answers: string[]; seen: Set<string>; awards?: Record<string, number> };
let round: Round | null = loadRound(),
  board: { day: string; rows: Record<string, ChatRow> } = loadBoard();
/** the chat's top runs for the whole stream (all games of the evening), not one game */
function loadBoard() {
  try {
    const b = JSON.parse(localStorage.getItem(BOARD_KEY) || 'null');
    if (b && b.day === streamDay() && b.rows) return b;
  } catch {
    /* fresh */
  }
  return { day: streamDay(), rows: {} };
}
/** the open round survives a reload of the app (who already got it, no double points) */
function loadRound(): Round | null {
  try {
    const r = JSON.parse(localStorage.getItem(ROUND_KEY) || 'null');
    if (r && typeof r.key === 'string' && Array.isArray(r.seen)) return { ...r, seen: new Set(r.seen) };
  } catch {
    /* none */
  }
  return null;
}
function saveRound() {
  try {
    localStorage.setItem(ROUND_KEY, JSON.stringify(round ? { ...round, seen: [...round.seen] } : null));
  } catch {
    /* optional */
  }
}
export function topRows(n = 10): ChatRow[] {
  return Object.values(board.rows)
    .sort((a, b) => b.pts - a.pts || b.firsts - a.firsts || a.name.localeCompare(b.name))
    .slice(0, n);
}
function publishBoard() {
  try {
    localStorage.setItem(BOARD_KEY, JSON.stringify(board));
  } catch {
    /* optional */
  }
  setUi('chat.board', topRows(10));
}
function publishRound() {
  saveRound();
  if (!round) return;
  const { answers: _a, seen: _s, awards: _w, ...pub } = round;
  void _a;
  void _s;
  void _w;
  // all of them (the stream lists the newest, the tablet's list shows everyone)
  setUi('chat.round', { ...pub, guessers: pub.guessers.slice(0, 300) } satisfies ChatRound);
}
export function resetBoard() {
  board = { day: streamDay(), rows: {} };
  publishBoard();
}
/** one chat message (from YouTube or the test box) */
export function onChatMessage(author: { id: string; name: string }, text: string, sentAt = Date.now()) {
  const guess = parseGuess(text);
  if (!guess || !round) return;
  // sent before the round opened, or after it was decided (reveal already on its way): ignore
  // (3 s of slack: the tablet's and YouTube's clocks may disagree a little; the stream itself runs
  // 5+ s behind, so nobody in chat has seen the reveal within that window)
  if (sentAt < round.openedAt - 3000 || (round.closedAt && sentAt > round.closedAt + 3000)) return;
  if (round.revealedAt && sentAt > round.revealedAt + 3000) return;
  if (round.seen.has(author.id)) return;
  round.tries++;
  if (!isRightAnswer(guess, round.answers)) {
    publishRound();
    return;
  }
  round.seen.add(author.id);
  // keep the race in the order the messages were SENT: a message that reaches us later but was
  // written earlier still ranks before (points follow the place, so they are re-dealt)
  const entry = { id: author.id, name: author.name.slice(0, 32), at: sentAt };
  let i = round.guessers.length;
  while (i > 0 && round.guessers[i - 1].at > sentAt) i--;
  round.guessers.splice(i, 0, entry);
  round.count++;
  if (board.day !== streamDay()) board = { day: streamDay(), rows: {} };
  // the first real viewer to score clears the names typed in the settings' test box
  if (!author.id.startsWith('test-')) for (const id of Object.keys(board.rows)) if (id.startsWith('test-')) delete board.rows[id];
  const row = (board.rows[author.id] ??= { id: author.id, name: author.name, pts: 0, hits: 0, firsts: 0 });
  row.name = author.name.slice(0, 32);
  row.hits++;
  // re-deal this round's points by place (only the entries from `i` on can have moved)
  round.awards ??= {};
  round.guessers.forEach((g, place) => {
    const pts = POINTS[place] ?? 1,
      had = round!.awards![g.id] ?? 0,
      r = board.rows[g.id];
    if (!r || pts === had) return;
    r.pts += pts - had;
    if (had === POINTS[0]) r.firsts--;
    if (pts === POINTS[0]) r.firsts++;
    round!.awards![g.id] = pts;
  });
  // reveal mode "first": the first right answer opens the card on stream at once
  if (chatConfig().reveal === 'first' && round.heroId && !round.closedAt && !round.revealedByChat) {
    round.revealedByChat = true;
    round.revealedAt = sentAt;
    showToViewers(round.heroId);
  }
  publishRound();
  publishBoard();
}
const OPEN: GameSession['phase'][] = ['selecting', 'revealed', 'guessing'];
/** tablet: follow the game. Opens a round when a hero is drawn, closes it when it is decided. */
export function syncChat(session: GameSession | null, screen: Screen) {
  if (isViewer) return;
  const key = session ? `${session.sessionId}:${session.round}` : '';
  const open = !!session?.character && OPEN.includes(session.phase) && (screen === 'draw' || screen === 'guess');
  if (open && session?.character) {
    // a new round, or a held hero resumed in this round (different hero, same round number)
    if (!round || round.key !== key || !sameHero(round.answers, session.character)) {
      // a new round: give a parked connection (no stream yet, bad key) one more try
      parked = false;
      notLiveTries = 0;
      round = { key, heroId: session.character.id, openedAt: Date.now(), guessers: [], count: 0, tries: 0, answers: answersFor(session.character), seen: new Set(), awards: {} };
      publishRound();
    }
  } else if (round && !round.closedAt && session && round.key === key && (session.phase === 'settled' || session.phase === 'finished')) {
    round.closedAt = Date.now();
    round.outcome = session.outcome;
    publishRound();
    // answers typed just before the round was decided are still on their way: read 8 s more
    setTimeout(pump, 8100);
  }
  roundOpen = open;
  pump();
}
function sameHero(answers: string[], c: Character) {
  return answers.join('|') === answersFor(c).join('|');
}

/* ------------------------------------------------------------------ YouTube */
const API = 'https://youtube.googleapis.com/youtube/v3';
let roundOpen = false,
  /** stopped retrying: the answer won't change by asking again (key, quota, no stream). Tries
   *  again on the next round or when the settings change — never burns the quota in a loop. */
  parked = false,
  notLiveTries = 0,
  running = false,
  abort: AbortController | null = null,
  link: { chatId: string; title: string } | null = null,
  pageToken = '',
  backoff = 0;
function fatalStop() {
  parked = true;
}
const reading = () => roundOpen || (!!round?.closedAt && Date.now() - round.closedAt < 8000);
function resetLink() {
  link = null;
  pageToken = '';
  parked = false;
  notLiveTries = 0;
  abort?.abort();
}
class ApiError extends Error {
  constructor(
    public reason: string,
    public code: number,
  ) {
    super(reason);
  }
}
async function api<T>(path: string, units: number, signal?: AbortSignal): Promise<T> {
  const { key } = chatConfig();
  spend(units);
  const res = await fetch(`${API}/${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`, { signal, referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!res.ok) throw await apiError(res);
  return res.json() as Promise<T>;
}
async function apiError(res: Response) {
  let reason = `http${res.status}`;
  try {
    const j = await res.json();
    reason = j?.error?.errors?.[0]?.reason || j?.error?.status || reason;
  } catch {
    /* keep http code */
  }
  return new ApiError(reason, res.status);
}
/** a stream link → its video id; a channel → null (found through the channel) */
export function videoIdFrom(source: string): string | null {
  const s = source.trim();
  const m = /(?:[?&]v=|youtu\.be\/|\/live\/|\/shorts\/|\/embed\/|\/video\/)([\w-]{11})/.exec(s);
  if (m) return m[1];
  return /^[\w-]{11}$/.test(s) && !/^UC/.test(s) ? s : null;
}
async function resolve(signal: AbortSignal) {
  const { source } = chatConfig();
  let video = videoIdFrom(source);
  if (!video) {
    let channel = /(UC[\w-]{22})/.exec(source)?.[1];
    if (!channel) {
      const handle = /@([\w.-]{3,})/.exec(source)?.[1] ?? source.trim().replace(/^.*youtube\.com\//, '').replace(/[/?].*$/, '');
      if (!handle) throw new ApiError('noSource', 0);
      const r = await api<{ items?: { id: string }[] }>(`channels?part=id&forHandle=${encodeURIComponent('@' + handle)}`, 1, signal);
      channel = r.items?.[0]?.id;
      if (!channel) throw new ApiError('channelNotFound', 404);
    }
    const r = await api<{ items?: { id: { videoId: string } }[] }>(`search?part=id&channelId=${channel}&eventType=live&type=video&maxResults=1`, 100, signal);
    video = r.items?.[0]?.id?.videoId ?? null;
    if (!video) throw new ApiError('notLive', 404);
  }
  const v = await api<{ items?: { snippet?: { title?: string }; liveStreamingDetails?: { activeLiveChatId?: string } }[] }>(
    `videos?part=snippet,liveStreamingDetails&id=${video}`,
    1,
    signal,
  );
  const item = v.items?.[0],
    chatId = item?.liveStreamingDetails?.activeLiveChatId;
  if (!chatId) throw new ApiError(item ? 'notLive' : 'videoNotFound', 404);
  link = { chatId, title: item?.snippet?.title ?? '' };
  pageToken = '';
}
interface YtMessage {
  snippet?: { publishedAt?: string; displayMessage?: string; textMessageDetails?: { messageText?: string } };
  authorDetails?: { channelId?: string; displayName?: string };
}
interface YtPage {
  items?: YtMessage[];
  nextPageToken?: string;
  pollingIntervalMillis?: number;
  offlineAt?: string;
}
function take(page: YtPage) {
  if (page.nextPageToken) pageToken = page.nextPageToken;
  // oldest first, so the first to write is the first to score
  const items = [...(page.items ?? [])].sort((a, b) => (Date.parse(a.snippet?.publishedAt ?? '') || 0) - (Date.parse(b.snippet?.publishedAt ?? '') || 0));
  for (const m of items) {
    const text = m.snippet?.displayMessage ?? m.snippet?.textMessageDetails?.messageText,
      id = m.authorDetails?.channelId,
      name = m.authorDetails?.displayName;
    if (!text || !id || !name) continue;
    const at = Date.parse(m.snippet?.publishedAt ?? '') || Date.now();
    onChatMessage({ id, name }, text, at);
  }
}
/** liveChatMessages.streamList: the server pushes messages for ~10 s per call (5 units) */
let streamOk = true,
  streamFails = 0;
async function readStream(signal: AbortSignal) {
  const url = `liveChat/messages/stream?liveChatId=${encodeURIComponent(link!.chatId)}&part=snippet,authorDetails&maxResults=500${pageToken ? `&pageToken=${pageToken}` : ''}`;
  const { key } = chatConfig();
  spend(5);
  const res = await fetch(`${API}/${url}&key=${encodeURIComponent(key)}`, { signal, referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!res.ok) throw await apiError(res);
  if (!res.body) {
    take(JSON.parse(await res.text()));
    return;
  }
  const reader = res.body.getReader(),
    dec = new TextDecoder();
  const parse = jsonObjects((o) => take(o as YtPage));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parse(dec.decode(value, { stream: true }));
  }
}
/** liveChatMessages.list: plain polling (5 units), the fallback */
async function readPoll(signal: AbortSignal) {
  const page = await api<YtPage>(
    `liveChat/messages?liveChatId=${encodeURIComponent(link!.chatId)}&part=snippet,authorDetails&maxResults=500${pageToken ? `&pageToken=${pageToken}` : ''}`,
    5,
    signal,
  );
  take(page);
  await wait(Math.max(page.pollingIntervalMillis ?? 0, 8000), signal);
}
/** incremental parser for a streamed JSON array (or concatenated objects): calls `on` per object */
export function jsonObjects(on: (o: unknown) => void) {
  let buf = '',
    depth = 0,
    start = -1,
    inStr = false,
    esc = false,
    i = 0;
  return (chunk: string) => {
    buf += chunk;
    for (; i < buf.length; i++) {
      const ch = buf[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (depth === 0) {
        if (ch === '{') {
          depth = 1;
          start = i;
        }
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') {
        depth--;
        if (depth === 0) {
          try {
            on(JSON.parse(buf.slice(start, i + 1)));
          } catch {
            /* skip a broken object */
          }
          buf = buf.slice(i + 1);
          i = -1;
          start = -1;
        }
      }
    }
  };
}
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((ok) => {
    const t = setTimeout(ok, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), ok()), { once: true });
  });
const ERRORS: Record<string, string> = {
  quotaExceeded: 'Лимит YouTube API на сегодня исчерпан (обновится ночью)',
  dailyLimitExceeded: 'Лимит YouTube API на сегодня исчерпан (обновится ночью)',
  keyInvalid: 'Неверный API-ключ',
  badRequest: 'Неверный API-ключ или ссылка',
  accessNotConfigured: 'В проекте Google не включён «YouTube Data API v3»',
  forbidden: 'Ключ не пускает: проверь ограничения ключа',
  ipRefererBlocked: 'Ключ ограничен другим сайтом: добавь этот сайт в ограничения ключа',
  liveChatEnded: 'Чат эфира закончился',
  liveChatDisabled: 'В эфире выключен чат',
  liveChatNotFound: 'Чат эфира не найден',
  notLive: 'Сейчас на канале нет эфира',
  channelNotFound: 'Канал не найден',
  videoNotFound: 'Эфир по ссылке не найден',
  noSource: 'Укажи канал или ссылку на эфир',
};
/** start or stop reading to match what the game needs right now */
function pump() {
  if (isViewer) return;
  const cfg = chatConfig();
  if (!cfg.on) return setStatus({ state: 'off', detail: undefined }), abort?.abort();
  if (!cfg.key || !cfg.source) return setStatus({ state: 'setup', detail: undefined });
  if (!reading()) {
    abort?.abort();
    if (status.state !== 'error') setStatus({ state: 'idle', detail: link?.title });
    return;
  }
  if (parked || running) return;
  void loop();
}
async function loop() {
  running = true;
  const ctrl = new AbortController();
  abort = ctrl;
  try {
    while (reading() && chatConfig().on && !ctrl.signal.aborted) {
      try {
        if (!link) {
          setStatus({ state: 'connecting', detail: undefined });
          await resolve(ctrl.signal);
          notLiveTries = 0;
        }
        setStatus({ state: 'live', detail: link!.title });
        if (streamOk) {
          const began = Date.now();
          try {
            await readStream(ctrl.signal);
            streamFails = 0;
            // the server holds a stream ~10 s; one that ends at once must not turn into a hot loop
            await wait(3000 - (Date.now() - began), ctrl.signal);
          } catch (e) {
            if (ctrl.signal.aborted || (e as Error)?.name === 'AbortError') throw e;
            // The streaming endpoint is newer: if this key, browser or network won't serve it (an API
            // refusal, or a fetch that fails outright, e.g. blocked cross-site), poll instead.
            // Quota and "stream ended" are real answers and go to the normal error handling.
            const real = e instanceof ApiError && /quota|limit|liveChat|notLive/i.test(e.reason);
            if (real) throw e;
            if (++streamFails >= 2 || e instanceof ApiError) streamOk = false;
            else await wait(1500, ctrl.signal);
          }
        } else await readPoll(ctrl.signal);
        backoff = 0;
      } catch (e) {
        if (ctrl.signal.aborted || (e as Error)?.name === 'AbortError') break;
        const reason = e instanceof ApiError ? e.reason : 'network';
        const fatal = /quota|limit|keyInvalid|accessNotConfigured|ipRefererBlocked|forbidden|noSource|channelNotFound|videoNotFound/.test(reason) || (e instanceof ApiError && e.code === 400 && reason === 'badRequest');
        if (/liveChat|notLive/.test(reason)) link = null; // stream ended or restarted: find it again
        setStatus({ state: 'error', detail: ERRORS[reason] ?? (reason === 'network' ? 'Нет интернета, пробуем снова…' : `Ошибка YouTube: ${reason}`) });
        // no stream yet: looking for it costs 100 units a time — 3 tries a minute apart, then wait
        // for the next round; a bad key / exhausted quota: don't ask again until something changes
        if (reason === 'notLive' && ++notLiveTries >= 3) fatalStop();
        if (fatal || parked) {
          parked = true;
          break;
        }
        backoff = reason === 'notLive' ? 60000 : Math.min(60000, backoff ? backoff * 2 : 3000);
        await wait(backoff, ctrl.signal);
      }
    }
  } finally {
    running = false;
    if (abort === ctrl) abort = null;
    // whatever stopped this loop, check again what the game needs now (a round may have opened
    // while it was winding down)
    pump();
  }
}

/* ------------------------------------------------------------------ boot (tablet) */
if (typeof window !== 'undefined' && !isViewer) {
  // the host showed the hero on stream mid-round ("Show to viewers"): from now on the answer is
  // visible to everyone, so later chat answers no longer count
  window.addEventListener('roulette:shown', (e) => {
    const id = (e as CustomEvent<string>).detail;
    if (round && round.heroId === id && !round.closedAt && !round.revealedAt) {
      round.revealedAt = Date.now();
      publishRound();
    }
  });
  setUi('chat.on', chatConfig().on);
  setUi('chat.reveal', chatConfig().reveal);
  setUi('chat.board', topRows(10));
  publishRound();
  pump();
  if (import.meta.env.DEV)
    (window as unknown as { __chat: unknown }).__chat = {
      say: (name: string, text: string) => onChatMessage({ id: `t-${name}`, name }, text),
      status: () => status,
      round: () => round,
    };
}

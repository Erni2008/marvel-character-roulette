/**
 * OBS mode: the tablet runs the game ("host"); OBS loads the game with `?obs=<room>` as a Browser
 * Source ("viewer"). The viewer is a read-only mirror: the host streams its state (screen, session,
 * settings) and the few UI states that live inside screens (useShared) over a direct WebRTC data
 * channel; animations and sounds play locally in OBS. PeerJS's free broker only introduces the two.
 * Nothing of the game shows on the streamer's monitors: the mirror lives inside OBS.
 */
import type { DataConnection, Peer } from 'peerjs';
import type { GameSession, Screen, Statistics } from '../domain/game';
import type { Settings } from '../domain/settings';
import type { Modal } from './Store';

export interface Snapshot {
  screen: Screen;
  session: GameSession | null;
  settings: Settings;
  modal: Modal;
  statistics: Statistics;
  revealBg: string;
  crystalSound: string;
}
type Msg =
  | { t: 'state'; s: Snapshot; now: number }
  | { t: 'ui'; k: string; v: unknown; now: number }
  | { t: 'hello'; ui: [string, unknown][]; s: Snapshot | null; now: number }
  | { t: 'ping'; c: number }
  | { t: 'diag'; d: ViewerDiag }
  | { t: 'pong'; c: number; h: number; now?: number };

const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('obs') : null;
/** the room this page mirrors (OBS browser source), or null on the tablet */
export const viewerRoom = param && /^[a-z0-9]{6,32}$/i.test(param) ? param.toLowerCase() : null;
export const isViewer = !!viewerRoom;
const peerId = (room: string) => `mcr-obs-v1-${room}`;

/* ------------------------------------------------------------------ shared UI state */
const ui = new Map<string, unknown>();
const uiListeners = new Set<() => void>();
const notifyUi = () => uiListeners.forEach((f) => f());
export function subscribeUi(f: () => void) {
  uiListeners.add(f);
  return () => void uiListeners.delete(f);
}
export function getUi<T>(k: string, fallback: T): T {
  return ui.has(k) ? (ui.get(k) as T) : fallback;
}
/** host: set and send a UI value; viewer: ignored (the host owns everything) */
export function setUi(k: string, v: unknown) {
  if (isViewer) return;
  // re-insert so the newest keys sit at the end; keep the table small by dropping keys of finished
  // rounds (the oldest), never the long-lived ones (chat.*)
  ui.delete(k);
  ui.set(k, v);
  notifyUi();
  if (ui.size > 60)
    for (const key of [...ui.keys()].filter((x) => !x.startsWith('chat.')).slice(0, ui.size - 60)) ui.delete(key);
  send({ t: 'ui', k, v, now: Date.now() });
}

/* ------------------------------------------------------------------ status (both sides) */
/** what OBS reports about itself: lets the tablet warn when the stream can't run smoothly */
export type ViewerDiag = {
  fps: number;
  gpu: string;
  software: boolean;
  lite: boolean;
  inObs: boolean;
  /** browser engine major version (OBS 30 and older ship Chromium 103) */
  chrome?: number;
  /** the CSS this game relies on is all there (old OBS browsers lack some of it) */
  modern?: boolean;
  os?: string;
  at?: number;
};
export type LinkStatus = { state: 'off' | 'connecting' | 'ready' | 'error'; viewers: number; detail?: string; diag?: ViewerDiag };
let status: LinkStatus = { state: 'off', viewers: 0 };
const statusListeners = new Set<() => void>();
function setStatus(s: Partial<LinkStatus>) {
  status = { ...status, ...s };
  statusListeners.forEach((f) => f());
}
export const getLinkStatus = () => status;
export function subscribeStatus(f: () => void) {
  statusListeners.add(f);
  return () => void statusListeners.delete(f);
}

/* ------------------------------------------------------------------ host (tablet) */
const ROOM_KEY = 'roulette.obs.room',
  ON_KEY = 'roulette.obs.on';
export function hostRoom(): string {
  try {
    let r = localStorage.getItem(ROOM_KEY);
    if (!r || !/^[a-z0-9]{6,32}$/.test(r)) {
      const a = new Uint8Array(12);
      crypto.getRandomValues(a);
      r = [...a].map((x) => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
      localStorage.setItem(ROOM_KEY, r);
    }
    return r;
  } catch {
    return 'roulette00';
  }
}
/** a fresh room: old OBS links stop working */
export function newHostRoom() {
  try {
    localStorage.removeItem(ROOM_KEY);
  } catch {
    /* optional */
  }
  const on = hostEnabled();
  stopHost();
  const r = hostRoom();
  if (on) startHost();
  return r;
}
export function obsLink(room = hostRoom()) {
  return `${location.origin}${location.pathname}?obs=${room}`;
}
export function hostEnabled() {
  try {
    return localStorage.getItem(ON_KEY) === '1';
  } catch {
    return false;
  }
}
let peer: Peer | null = null,
  conns: DataConnection[] = [],
  heartbeat: ReturnType<typeof setInterval> | null = null,
  lastState: Snapshot | null = null,
  retry: ReturnType<typeof setTimeout> | null = null;
const heard = new Map<DataConnection, number>();
function send(m: Msg) {
  for (const c of conns) if (c.open) c.send(m);
}
export function publishState(s: Snapshot) {
  if (isViewer) return;
  lastState = s;
  send({ t: 'state', s, now: Date.now() });
}
export async function startHost() {
  if (isViewer) return;
  try {
    localStorage.setItem(ON_KEY, '1');
  } catch {
    /* optional */
  }
  if (peer) return;
  setStatus({ state: 'connecting', viewers: 0, detail: undefined });
  const { Peer } = await import('peerjs');
  if (peer || !hostEnabled()) return;
  const p = new Peer(peerId(hostRoom()), { debug: 0 });
  peer = p;
  keepAwake(true);
  if (!heartbeat)
    heartbeat = setInterval(() => {
      const now = Date.now();
      for (const c of [...conns])
        if (now - (heard.get(c) ?? now) > 15000) {
          c.close();
          conns = conns.filter((x) => x !== c);
          heard.delete(c);
          setStatus({ viewers: conns.length });
        }
    }, 5000);
  p.on('open', () => setStatus({ state: 'ready' }));
  p.on('connection', (c) => {
    c.on('open', () => {
      conns.push(c);
      setStatus({ viewers: conns.length });
      c.send({ t: 'hello', ui: [...ui.entries()], s: lastState, now: Date.now() } satisfies Msg);
    });
    // clock sync: the mirror measures the round trip and sets its clock to the tablet's; the pings
    // double as a heartbeat (a mirror that went quiet is dropped)
    heard.set(c, Date.now());
    c.on('data', (raw) => {
      const m = raw as Msg;
      heard.set(c, Date.now());
      if (m?.t === 'ping') c.send({ t: 'pong', c: m.c, h: Date.now() } satisfies Msg);
      else if (m?.t === 'diag') setStatus({ diag: { ...m.d, at: Date.now() } });
    });
    const drop = () => {
      conns = conns.filter((x) => x !== c);
      heard.delete(c);
      setStatus({ viewers: conns.length });
    };
    c.on('close', drop);
    c.on('error', drop);
  });
  p.on('disconnected', () => {
    // lost the broker (network blip): existing OBS links keep working, new ones need it back
    if (peer === p && !p.destroyed) setTimeout(() => peer === p && !p.destroyed && p.reconnect(), 2000);
  });
  p.on('error', (e: Error & { type?: string }) => {
    if (peer !== p) return;
    // our id is still held by a previous page of this tablet (reload): try again shortly
    const again = e.type === 'unavailable-id' || e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' || e.type === 'socket-closed';
    setStatus({ state: 'error', detail: e.type });
    if (again) {
      p.destroy();
      peer = null;
      conns = [];
      retry = setTimeout(() => void startHost(), 4000);
    }
  });
}
export function stopHost() {
  try {
    localStorage.setItem(ON_KEY, '0');
  } catch {
    /* optional */
  }
  if (retry) clearTimeout(retry);
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = null;
  keepAwake(false);
  peer?.destroy();
  peer = null;
  conns = [];
  heard.clear();
  setStatus({ state: 'off', viewers: 0, detail: undefined });
}
/* The tablet must not dim or sleep while it feeds the stream (Screen Wake Lock: iOS 16.4+, Chrome).
 * The lock is dropped by the system whenever the page is hidden, so it is taken again on return. */
let wake: { release: () => Promise<void> } | null = null,
  wantAwake = false;
function keepAwake(on: boolean) {
  wantAwake = on;
  if (!on) {
    void wake?.release().catch(() => {});
    wake = null;
    return;
  }
  const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
  if (!wake && nav.wakeLock && document.visibilityState === 'visible')
    nav.wakeLock
      .request('screen')
      .then((l) => {
        wake = l;
        (l as unknown as EventTarget).addEventListener?.('release', () => (wake = null));
      })
      .catch(() => {});
}
if (typeof document !== 'undefined' && !isViewer)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !hostEnabled()) return;
    if (wantAwake) keepAwake(true);
    // back from the background (iOS suspends the page): get the link up again right away
    if (!peer || peer.destroyed) void startHost();
    else if (peer.disconnected) peer.reconnect();
  });

/* ------------------------------------------------------------------ viewer (OBS) */
/** true inside an OBS Browser Source (OBS injects window.obsstudio); false in a normal browser */
export const inObs = typeof window !== 'undefined' && 'obsstudio' in window;
let viewerLow = false;
/** the mirror measured too few frames: it switches to the light graphics for good */
export const viewerLowQuality = () => viewerLow;
export function setViewerLowQuality() {
  if (viewerLow) return;
  viewerLow = true;
  document.documentElement.dataset.quality = 'low';
  document.documentElement.dataset.lite = '1';
  // Without a graphics card every moving pixel is redrawn by the CPU. The endless decorative loops
  // (breathing heroes, glow pulses, drifting beams, spinning emblems) are what costs: freeze them
  // where they are. The game's own motion (draw, wheel, reveal, card flips) keeps playing.
  const freeze = () => {
    for (const a of document.getAnimations())
      if (a.playState === 'running' && a.effect?.getTiming().iterations === Infinity) a.pause();
  };
  freeze();
  setInterval(freeze, 400);
}
/** which GPU draws this page; "software" when the browser renders without the graphics card */
export function gpuInfo(): { name: string; software: boolean } {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = String((ext && gl?.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl?.getParameter(gl.RENDERER) || 'unknown');
    return { name, software: /swiftshader|llvmpipe|basic render|software|microsoft basic/i.test(name) };
  } catch {
    return { name: 'no WebGL', software: true };
  }
}
let viewerConn: DataConnection | null = null,
  lastDiag: ViewerDiag | null = null;
/** OBS: tell the tablet how this page runs (frame rate, graphics card) */
export function reportDiag(d: ViewerDiag) {
  lastDiag = d;
  if (viewerConn?.open) viewerConn.send({ t: 'diag', d } satisfies Msg);
}
let clockOffset = 0,
  bestRtt = Infinity,
  rttAt = 0;
/** the tablet's wall clock, as seen from here (the two clocks may disagree by seconds); synced by
 *  ping/pong, keeping the sample with the shortest round trip (the most precise one) */
export const hostNow = () => Date.now() + clockOffset;
export async function startViewer(onState: (s: Snapshot) => void) {
  if (!viewerRoom) return;
  setStatus({ state: 'connecting' });
  const { Peer } = await import('peerjs');
  let p: Peer | null = null;
  const connect = () => {
    if (!p || p.destroyed || p.disconnected) return;
    // plain JSON over the data channel: far cheaper to pack/unpack than PeerJS's default binary
    // encoding for the game state, which is sent on every change
    const c = p.connect(peerId(viewerRoom), { reliable: true, serialization: 'json' });
    let alive = false;
    const timer = setTimeout(() => {
      if (!alive) {
        c.close();
        connect();
      }
    }, 6000);
    let pinger: ReturnType<typeof setInterval> | null = null,
      lastRx = Date.now();
    c.on('open', () => {
      alive = true;
      clearTimeout(timer);
      viewerConn = c;
      if (lastDiag) c.send({ t: 'diag', d: lastDiag } satisfies Msg);
      setStatus({ state: 'ready', viewers: 1 });
      bestRtt = Infinity;
      const ping = () => c.open && c.send({ t: 'ping', c: Date.now() } satisfies Msg);
      // a quick burst for a precise start, then a keep-alive that also detects a dead link: a
      // connection can die without any 'close' (tablet asleep, Wi-Fi switch) and OBS would freeze
      [0, 150, 300, 450, 600].forEach((d) => setTimeout(ping, d));
      lastRx = Date.now();
      pinger = setInterval(() => {
        if (Date.now() - lastRx > 6500) {
          c.close();
          lost();
          return;
        }
        ping();
      }, 2000);
    });
    c.on('data', (raw) => {
      // test hook: simulate a link that died without a 'close'
      if (import.meta.env.DEV && (window as unknown as { __obsDeaf?: boolean }).__obsDeaf) return;
      const m = raw as Msg;
      lastRx = Date.now();
      if (m?.t === 'pong') {
        const now = Date.now(),
          rtt = now - m.c;
        // a better sample, or the old best is stale (clocks drift, networks change)
        if (rtt <= bestRtt || now - rttAt > 60000) {
          bestRtt = rtt;
          rttAt = now;
          clockOffset = m.h + rtt / 2 - now;
        }
        return;
      }
      // until the first pong: a rough offset from the message stamp
      if (bestRtt === Infinity && 'now' in m && typeof m.now === 'number') clockOffset = m.now - Date.now();
      if (m.t === 'hello') {
        ui.clear();
        for (const [k, v] of m.ui) ui.set(k, v);
        notifyUi();
        if (m.s) onState(m.s);
      } else if (m.t === 'state') onState(m.s);
      else if (m.t === 'ui') {
        ui.set(m.k, m.v);
        notifyUi();
      }
    });
    const lost = () => {
      clearTimeout(timer);
      if (pinger) clearInterval(pinger);
      if (!alive) return;
      alive = false;
      setStatus({ state: 'connecting', viewers: 0 });
      setTimeout(connect, 1500);
    };
    c.on('close', lost);
    c.on('error', lost);
  };
  const boot = () => {
    p = new Peer({ debug: 0 });
    p.on('open', connect);
    // the tablet is not there yet (app closed, OBS mode off): keep knocking
    p.on('error', (e: Error & { type?: string }) => {
      if (e.type === 'peer-unavailable') {
        setStatus({ state: 'connecting', viewers: 0 });
        setTimeout(connect, 2500);
      } else {
        setStatus({ state: 'error', detail: e.type });
        p?.destroy();
        setTimeout(boot, 3000);
      }
    });
    p.on('disconnected', () => p && !p.destroyed && setTimeout(() => p?.reconnect(), 2000));
  };
  boot();
}
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __obs: () => LinkStatus }).__obs = () => status;

/**
 * Sound kit: recorded effects (Mixkit + Kenney casino pack), mixed and mastered by
 * tools/sfx/build.py. Samples are decoded once while the app is idle and played through one
 * compressed bus; the AudioContext is unlocked on the first tap (iOS).
 */
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let level = 0.6;
function audio() {
  if (!ctx) {
    const A = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!A) return null;
    ctx = new A();
    out = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    out.connect(comp).connect(ctx.destination);
    out.gain.value = level;
  }
  // 'suspended' (no click yet) or Safari's 'interrupted' (after a call or the screen lock)
  if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
  return ctx;
}
export function setVolume(v: number) {
  level = Math.max(0, Math.min(1, v));
  if (out) out.gain.value = level;
}
/** OBS mirror: no one ever taps it, and OBS allows sound without a tap: start right away */
/** the context only while it really plays: sounds asked for while the browser still blocks audio
 *  are dropped instead of piling up and all firing late once it unlocks */
function live() {
  const c = audio();
  return c && c.state === 'running' ? c : null;
}
/** is sound actually able to play (a browser keeps it locked until the first click) */
export function audioRunning() {
  return !!ctx && ctx.state === 'running';
}
export function startAudioNow() {
  audio();
  load();
}
export function unlockAudio() {
  // Creating the AudioContext and decoding the samples costs ~100+ ms on a Mac: do it while the app
  // is idle after start-up, so the first tap only has to resume an existing context.
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const warm = () => {
    audio();
    load();
  };
  // after the home screen has settled (its entrance animations take ~1.5 s)
  setTimeout(() => (idle ? idle(warm, { timeout: 2000 }) : warm()), 2200);
  const once = () => {
    audio();
    load();
    window.removeEventListener('pointerdown', once);
    window.removeEventListener('keydown', once);
  };
  window.addEventListener('pointerdown', once);
  window.addEventListener('keydown', once);
}

const names = [
  // built by tools/sfx/build.py
  'spin', 'peg', 'lock',
  // crystal sounds (picked with the animation in Settings / Gallery)
  'e1', 'e2', 'e3', 'e4', 'riffle', 'tap',
  // Kenney casino pack (CC0)
  'slide1', 'slide2', 'slide3', 'slide4', 'place', 'place3', 'shove3', 'fan', 'fan2', 'correct', 'fail',
] as const;
type Sample = (typeof names)[number];
const buffers = new Map<Sample, AudioBuffer>();
let loading = false,
  retries = 0;
function load() {
  const c = audio();
  if (!c || loading) return;
  const missing = names.filter((n) => !buffers.has(n));
  if (!missing.length) return;
  loading = true;
  void Promise.all(
    missing.map((n) =>
      fetch(`${import.meta.env.BASE_URL}sfx/${n}.m4a`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
        .then((b) => new Promise<AudioBuffer>((ok, bad) => c.decodeAudioData(b, ok, bad)))
        .then((buf) => void buffers.set(n, buf))
        .catch(() => {}),
    ),
  ).then(() => {
    loading = false;
    // anything that failed (flaky network, a deploy switching over) is fetched again shortly
    if (names.some((n) => !buffers.has(n)) && retries++ < 6) setTimeout(load, 4000 * retries);
  });
}
type Voice = { stop: (fade?: number) => void };
/** Play sample `n` `at` seconds from now; a negative `at` starts it that far into the clip. */
function play(n: Sample, gain = 1, rate = 1, at = 0): Voice | false {
  const c = live(),
    buf = buffers.get(n);
  if (!c || !out || !buf || level <= 0) return false;
  const src = c.createBufferSource(),
    g = c.createGain();
  src.buffer = buf;
  src.playbackRate.value = rate;
  g.gain.value = gain;
  src.connect(g).connect(out);
  src.start(c.currentTime + Math.max(0, at), Math.max(0, -at) * rate);
  return {
    stop: (fade = 0.12) => {
      const t = c.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + fade);
      try {
        src.stop(t + fade + 0.02);
      } catch {
        /* already stopped */
      }
    },
  };
}
const vary = (x = 0.08) => 1 + (Math.random() * 2 - 1) * x;

/** Crystal sound styles (built by tools/sfx/build.py). */
export const CRYSTAL_SOUNDS = [
  { id: 'e1', en: '1 Energy', ru: '1 Энергия' },
  { id: 'e2', en: '2 Electricity', ru: '2 Электричество' },
  { id: 'e3', en: '3 Tech', ru: '3 Технологии' },
  { id: 'e4', en: '4 Energy + tech', ru: '4 Энергия + техника' },
] as const;
export type CrystalSoundId = (typeof CRYSTAL_SOUNDS)[number]['id'];
const CS_KEY = 'mcr.crystalSound';
export function getCrystalSound(): CrystalSoundId {
  try {
    const v = localStorage.getItem(CS_KEY);
    if (CRYSTAL_SOUNDS.some((c) => c.id === v)) return v as CrystalSoundId;
  } catch {
    /* private mode */
  }
  return 'e1';
}
export function setCrystalSound(id: CrystalSoundId) {
  try {
    localStorage.setItem(CS_KEY, id);
  } catch {
    /* private mode */
  }
}
/** Crystal reveal: every crystal sound has its release at 0.9 s, placed on the burst at `burst` s;
 *  the slam opening adds the crystal hitting the floor. */
export function playCrystalReveal(burst: number, land: number, intro: 'shatter' | 'slam' | 'surge' = 'shatter', style: CrystalSoundId = getCrystalSound(), startedAt?: number) {
  const c = audio();
  // `startedAt` (performance.now of the animation's first frame) re-aligns the sound to the picture,
  // and the device's output latency is taken off so the hit is heard on the frame it is seen
  const late = (startedAt ? Math.max(0, (performance.now() - startedAt) / 1000) : 0) + (c ? (c.outputLatency || c.baseLatency || 0) : 0);
  play(style, 1, 1, burst - 0.9 - late);
  if (intro === 'slam') play('lock', 0.7, 1, burst * 0.34 - late);
  void land; // one hit only: the release; the hero's landing is silent
}

/* ---- synth layer (the original answer stings and the two synthesised shuffles) ---- */
function tone(freq: number, dur: number, type: OscillatorType, gain: number, at = 0, slide?: number) {
  const c = live();
  if (!c || !out || level <= 0) return;
  const t = c.currentTime + at,
    o = c.createOscillator(),
    g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}
function noise(dur: number, gain: number, from: number, to: number, at = 0) {
  const c = live();
  if (!c || !out || level <= 0) return;
  const t = c.currentTime + at,
    buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate),
    d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource(),
    f = c.createBiquadFilter(),
    g = c.createGain();
  src.buffer = buf;
  f.type = 'bandpass';
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t);
}
let noiseBuf: AudioBuffer | null = null;
function whiteNoise(c: AudioContext) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}
/** One noise grain through a filter with a fast attack and exponential decay. */
function grain(at: number, dur: number, gain: number, type: BiquadFilterType, freq: number, q: number, toFreq?: number): Voice | false {
  const c = live();
  if (!c || !out || level <= 0) return false;
  const t = c.currentTime + at,
    src = c.createBufferSource(),
    f = c.createBiquadFilter(),
    g = c.createGain();
  src.buffer = whiteNoise(c);
  f.type = type;
  f.frequency.setValueAtTime(freq, t);
  if (toFreq) f.frequency.exponentialRampToValueAtTime(toFreq, t + dur);
  f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.004, dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 0.8);
  src.stop(t + dur + 0.02);
  return {
    stop: (fade = 0.06) => {
      const n = c.currentTime;
      g.gain.cancelScheduledValues(n);
      g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), n);
      g.gain.exponentialRampToValueAtTime(0.0001, n + fade);
    },
  };
}
/** A single card edge snapping off the thumb: bright, papery, ~10ms. */
const snap = (at: number, gain: number, bright: number) => [grain(at, 0.012 + Math.random() * 0.008, gain, 'bandpass', bright * (0.85 + Math.random() * 0.3), 1.1), grain(at, 0.006, gain * 0.5, 'highpass', 5200, 0.7)];
/** A card landing flat on the pile: soft, low, felt-like. */
const tap = (at: number, gain: number) => [grain(at, 0.05, gain, 'lowpass', 1400, 0.9, 380), grain(at, 0.018, gain * 0.35, 'bandpass', 2600, 1.4)];
/** Air moved by a packet travelling across the table. */
const swish = (at: number, dur: number, gain: number, from = 700, to = 3200) => [grain(at, dur, gain, 'bandpass', from, 0.8, to)];
/** Riffle: dozens of snaps that accelerate in, peak, and thin out like a real thumb release. */
function riffleRun(at: number, span: number, n: number, gain: number, bright: number) {
  const vs: (Voice | false)[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1),
      t = at + span * (0.55 * u + 0.45 * u * u) + (Math.random() - 0.5) * 0.006,
      env = Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.06));
    vs.push(...snap(t, gain * (0.35 + 0.65 * env), bright * (0.9 + 0.25 * u)));
  }
  vs.push(...swish(at, span * 1.05, gain * 0.35, 1800, 900));
  return vs;
}
/** Bridge / cascade: the arched halves falling back in a soft descending purr. */
function cascade(at: number, span: number, n: number, gain: number) {
  const vs: (Voice | false)[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    vs.push(...snap(at + span * u + (Math.random() - 0.5) * 0.004, gain * (1 - u * 0.6), 2600 - u * 1100));
  }
  vs.push(...swish(at, span, gain * 0.4, 2400, 600));
  return vs;
}

/* Shuffle timeline (seconds from the moment shuffling starts):
 *  0.00–0.33 fan out · 0.33–0.66 split into two packets · 0.66–1.20 riffle #1 · 1.22 square up
 *  1.22–1.55 second cut · 1.55–2.14 riffle #2 · 2.09 square up → hero card rises */
type H = Voice | false;
const CUTS = [
  [0.33, 0.66, 1.22],
  [1.22, 1.55, 2.09],
] as const;
const shuffles: (() => H[])[] = [
  // A — "Казино": crisp synthesised table riffle with a tight thumb release
  () => {
    const v: H[] = [];
    for (let i = 0; i < 6; i++) v.push(...snap(0.04 + i * 0.045, 0.22, 3000 + i * 150));
    v.push(...swish(0.02, 0.3, 0.12, 900, 2600));
    for (const [cut, riff, square] of CUTS) {
      v.push(...swish(cut + 0.02, 0.28, 0.2, 600, 2400), play('slide4', 0.35, 1.25, cut + 0.02));
      v.push(...tap(cut + 0.27, 0.35), ...tap(cut + 0.3, 0.3));
      v.push(...riffleRun(riff, 0.36, cut < 1 ? 30 : 32, 0.5, 3200));
      for (let i = 0; i < 7; i++) v.push(...tap(riff + 0.31 + i * 0.035, 0.14));
      v.push(...tap(square, 0.6), play('place3', 0.35, 1.1, square), ...tap(square + 0.07, 0.35));
    }
    return v;
  },
  // B — "Бридж": softer synthesised air riffle with a cascading bridge finish
  () => {
    const v: H[] = [];
    v.push(play('fan2', 0.45, 1.25), ...swish(0, 0.34, 0.14, 500, 2200));
    for (const [cut, riff, square] of CUTS) {
      v.push(...swish(cut, 0.3, 0.22, 400, 1800), play('shove3', 0.3, 1.2, cut + 0.03));
      v.push(...tap(cut + 0.29, 0.32));
      v.push(...riffleRun(riff, 0.3, cut < 1 ? 38 : 40, 0.42, 2500));
      v.push(...cascade(riff + 0.3, 0.24, 22, 0.32));
      v.push(...tap(square, 0.55), ...tap(square + 0.05, 0.25), play('place', 0.3, 0.95, square));
    }
    return v;
  },
  // C — recorded deck riffle
  () => {
    const v: H[] = [play('slide3', 0.5, 1.2)];
    for (const [cut, riff, square] of CUTS) {
      v.push(play('slide4', 0.4, 1.15 * vary(0.05), cut + 0.02));
      v.push(play('riffle', 0.85, vary(0.04), riff - 0.08));
      v.push(play('place3', 0.5, 1.05, square), play('place', 0.3, 1.2, square + 0.07));
    }
    return v;
  },
];
let lastShuffle = -1;
/** One of the shuffle performances at random, never the same twice in a row. */
function shuffle(pick?: number): Voice[] {
  let k = Math.floor((pick ?? Math.random()) * shuffles.length);
  if (pick === undefined && k === lastShuffle) k = (k + 1 + Math.floor(Math.random() * (shuffles.length - 1))) % shuffles.length;
  lastShuffle = k;
  return shuffles[k]().filter((x): x is Voice => !!x);
}

export const sfx = {
  /** Wheel peg hitting the flapper. `speed` 0..1 shapes loudness and pitch. */
  tick: (speed = 0.5) => play('peg', 0.3 + speed * 0.45, (0.92 + speed * 0.22) * vary(0.04)),
  thunk: () => play('lock', 0.9),
  whoosh: () => play('spin', 0.8),
  flip: () => {
    play('slide2', 0.9, vary());
    play('place', 0.9, 1, 0.12);
  },
  /** Card shuffle; returns a stopper so the sound ends exactly when the deck settles. */
  /** `pick` (0..1) chooses the performance: the round seed passes it so OBS plays the same one */
  riffle: (pick?: number) => {
    const v = shuffle(pick);
    return () => v.forEach((h) => h.stop(0.08));
  },
  slide: () => play(Math.random() < 0.5 ? 'slide1' : 'slide2', 0.7, vary(0.1)),
  /** Card reveal (the original sting): a swept shimmer, a deep swell, a soft bright chord and a fan of cards. */
  reveal: () => {
    noise(1.1, 0.22, 5000, 180);
    tone(82, 1.6, 'sine', 0.45, 0, 41);
    tone(164, 1.2, 'triangle', 0.12, 0.02, 82);
    [392, 494, 587, 784].forEach((f, i) => tone(f, 1.6, 'sine', 0.05, 0.05 + i * 0.03));
    play('fan', 0.9);
  },
  correct: () => {
    play('correct', 1);
    [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.6, 'sine', 0.07, 0.05 + i * 0.07));
  },
  fail: () => {
    if (!play('fail', 1)) tone(196, 0.5, 'sawtooth', 0.12, 0, 98);
    tone(110, 0.8, 'sine', 0.25, 0, 55);
  },
  click: () => play('tap', 0.6, vary(0.05)),
};
/** Every sound with a label, for the sound check in Settings. */
export const soundCheck: { id: string; en: string; ru: string; play: () => void }[] = [
  { id: 'spin', en: 'Wheel spin', ru: 'Запуск колеса', play: () => sfx.whoosh() },
  {
    id: 'peg',
    en: 'Wheel ticks',
    ru: 'Щелчки колеса',
    play: () => {
      let t = 0;
      for (let i = 0; i < 14; i++) {
        t += 40 + i * i * 2.2;
        setTimeout(() => sfx.tick(1 - i / 14), t);
      }
    },
  },
  { id: 'lock', en: 'Wheel stops', ru: 'Остановка колеса', play: () => sfx.thunk() },
  {
    id: 'shuffle',
    en: 'Card shuffle',
    ru: 'Тасовка карт',
    play: () => {
      const stop = sfx.riffle();
      setTimeout(stop, 2300);
    },
  },
  { id: 'flip', en: 'Card flip', ru: 'Переворот карты', play: () => sfx.flip() },
  { id: 'reveal', en: 'Card reveal', ru: 'Раскрытие карты', play: () => sfx.reveal() },
  { id: 'win', en: 'Correct', ru: 'Угадал', play: () => sfx.correct() },
  { id: 'lose', en: 'Wrong', ru: 'Не угадал', play: () => sfx.fail() },
  { id: 'tap', en: 'Button', ru: 'Кнопка', play: () => sfx.click() },
];

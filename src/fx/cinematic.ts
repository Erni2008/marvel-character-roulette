/**
 * Trailer-grade sound design for the hero reveal, synthesised (offline, no samples):
 * a hall reverb bus, a riser that cuts to silence right before the hit, a layered impact
 * (sub drop + distorted punch + crack + hundreds of glass tinkles), a slow-motion swell,
 * and a landing boom with a choir-like pad chord.
 */
import { audioBus } from './sound';

let reverb: { c: AudioContext; input: GainNode } | null = null;
function hall(c: AudioContext, out: GainNode) {
  if (reverb && reverb.c === c) return reverb.input;
  const len = Math.floor(c.sampleRate * 3.2),
    ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  const conv = c.createConvolver(),
    input = c.createGain(),
    wet = c.createGain();
  conv.buffer = ir;
  wet.gain.value = 0.55;
  input.connect(conv).connect(wet).connect(out);
  reverb = { c, input };
  return input;
}

interface Bus {
  c: AudioContext;
  dry: GainNode;
  wet: AudioNode;
  t0: number;
}
function voice(b: Bus, node: AudioNode, send = 0.35) {
  node.connect(b.dry);
  if (send > 0) {
    const s = b.c.createGain();
    s.gain.value = send;
    node.connect(s).connect(b.wet);
  }
}
function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}
function osc(b: Bus, type: OscillatorType, f0: number, f1: number, at: number, dur: number, peak: number, attack = 0.005, send = 0.35) {
  const t = b.t0 + at,
    o = b.c.createOscillator(),
    g = b.c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, attack, dur);
  o.connect(g);
  voice(b, g, send);
  o.start(t);
  o.stop(t + attack + dur + 0.05);
}
let noiseBuf: AudioBuffer | null = null;
function noiseSrc(c: AudioContext) {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  return s;
}
function noise(b: Bus, type: BiquadFilterType, f0: number, f1: number, at: number, dur: number, peak: number, attack = 0.005, send = 0.35, q = 0.8) {
  const t = b.t0 + at,
    s = noiseSrc(b.c),
    f = b.c.createBiquadFilter(),
    g = b.c.createGain();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + attack + dur);
  env(g, t, peak, attack, dur);
  s.connect(f).connect(g);
  voice(b, g, send);
  s.start(t, Math.random());
  s.stop(t + attack + dur + 0.05);
}
function drive(c: AudioContext, amount: number) {
  const w = c.createWaveShaper(),
    n = 1024,
    curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount);
  }
  w.curve = curve;
  return w;
}

/** burst = crystal shatters (s), land = hero lands (s), both from now. */
export function playCrystalReveal(burst: number, land: number) {
  const bus = audioBus();
  if (!bus) return;
  const { c, out } = bus,
    dry = c.createGain();
  dry.gain.value = 0.9;
  dry.connect(out);
  const b: Bus = { c, dry, wet: hall(c, out), t0: c.currentTime + 0.02 };
  const gap = 0.11; // silence right before the hit

  // ---- charge: heartbeat, stress crackle, riser that cuts dead
  [0.12, 0.45, 0.7, 0.86].map((f) => f * burst).forEach((at, i) => at < burst - gap && osc(b, 'sine', 62, 38, at, 0.24, 0.35 + i * 0.08, 0.004, 0.2));
  for (let i = 0; i < 14; i++) {
    const at = burst * 0.2 + (burst * 0.8 - gap) * Math.pow(Math.random(), 0.6);
    noise(b, 'highpass', 3500, 6000, at, 0.03, 0.05 + Math.random() * 0.08, 0.002, 0.5, 2);
  }
  const rise = burst - gap;
  {
    const t = b.t0,
      s = noiseSrc(c),
      f = c.createBiquadFilter(),
      g = c.createGain();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(250, t);
    f.frequency.exponentialRampToValueAtTime(7000, t + rise);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + rise);
    g.gain.setValueAtTime(0.0001, t + rise + 0.005);
    s.connect(f).connect(g);
    voice(b, g, 0.25);
    s.start(t);
    s.stop(t + rise + 0.02);
    const o = c.createOscillator(),
      lp = c.createBiquadFilter(),
      og = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(720, t + rise);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(400, t);
    lp.frequency.exponentialRampToValueAtTime(3500, t + rise);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.06, t + rise);
    og.gain.setValueAtTime(0.0001, t + rise + 0.005);
    o.connect(lp).connect(og);
    voice(b, og, 0.2);
    o.start(t);
    o.stop(t + rise + 0.02);
  }

  // ---- HIT
  osc(b, 'sine', 75, 26, burst, 1.6, 0.95, 0.003, 0.25);
  {
    const t = b.t0 + burst,
      s = noiseSrc(c),
      lp = c.createBiquadFilter(),
      dr = drive(c, 6),
      g = c.createGain();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.25);
    env(g, t, 0.55, 0.002, 0.22);
    s.connect(lp).connect(dr).connect(g);
    voice(b, g, 0.4);
    s.start(t);
    s.stop(t + 0.3);
  }
  noise(b, 'highpass', 2500, 1200, burst, 0.35, 0.5, 0.002, 0.5);
  for (let i = 0; i < 70; i++) {
    const at = burst + 0.01 + Math.pow(Math.random(), 1.8) * 1.4,
      f = 2200 + Math.random() * 5800;
    osc(b, 'sine', f, f * 0.98, at, 0.05 + Math.random() * 0.25, 0.012 + Math.random() * 0.03, 0.001, 0.8);
  }
  // slow-motion swell after the hit
  noise(b, 'lowpass', 300, 1800, burst + 0.12, 0.45, 0.12, 0.25, 0.7);

  // ---- LAND: reverse swell into a boom + choir pad
  noise(b, 'bandpass', 600, 4000, Math.max(burst + 0.05, land - 0.35), 0.32, 0.18, 0.3, 0.3, 1.2);
  osc(b, 'sine', 58, 27, land, 2.2, 0.8, 0.004, 0.35);
  {
    const t = b.t0 + land,
      s = noiseSrc(c),
      lp = c.createBiquadFilter(),
      g = c.createGain();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + 0.5);
    env(g, t, 0.4, 0.003, 0.45);
    s.connect(lp).connect(g);
    voice(b, g, 0.5);
    s.start(t);
    s.stop(t + 0.55);
  }
  // pad: detuned saws through a lowpass, minor chord, slow attack, long tail
  const pad = c.createBiquadFilter();
  pad.type = 'lowpass';
  pad.frequency.value = 1400;
  pad.Q.value = 0.6;
  const pg = c.createGain();
  env(pg, b.t0 + land, 0.16, 0.25, 2.6);
  pad.connect(pg);
  voice(b, pg, 0.9);
  for (const f of [110, 130.8, 164.8, 220, 329.6]) {
    for (const det of [-6, 0, 7]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      const og = c.createGain();
      og.gain.value = 0.08;
      o.connect(og).connect(pad);
      o.start(b.t0 + land);
      o.stop(b.t0 + land + 3.2);
    }
  }
  [1318, 1760, 2093].forEach((f, i) => osc(b, 'sine', f, f, land + 0.1 + i * 0.06, 1.8, 0.025, 0.05, 0.9));
}

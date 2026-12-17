#!/usr/bin/env python3
"""
Builds the game's sound kit (public/sfx/*.m4a) from recorded effects.

Sources: Mixkit free sound effects (https://mixkit.co/license/#sfxFree) and Kenney 'Impact Sounds'
(CC0). No music or tonal stings: everything is a recorded sound. Each game event is a small mix: clips are trimmed to their
transient, layered, faded, peak-normalised and encoded to AAC.

    python3 tools/sfx/build.py            # downloads sources into node_modules/.cache/sfx
"""
import os, subprocess, sys
import numpy as np
from scipy.io import wavfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'sfx')
CACHE = os.path.join(ROOT, 'node_modules', '.cache', 'sfx')
SR = 48000


def mixkit(i: int) -> np.ndarray:
    os.makedirs(CACHE, exist_ok=True)
    mp3, wav = os.path.join(CACHE, f'{i}.mp3'), os.path.join(CACHE, f'{i}.wav')
    if not os.path.exists(mp3):
        url = f'https://assets.mixkit.co/active_storage/sfx/{i}/{i}-preview.mp3'
        subprocess.run(['curl', '-sfL', '-A', 'Mozilla/5.0', url, '-o', mp3], check=True)
    return decode(mp3, wav)


def kenney(name: str) -> np.ndarray:
    """Kenney 'Impact Sounds' (CC0): real glass, metal and stone hits."""
    d = os.path.join(CACHE, 'kenney-impact')
    if not os.path.isdir(d):
        os.makedirs(CACHE, exist_ok=True)
        pid = '6173736574732f696d706163742d736f756e6473'
        link = subprocess.run(['curl', '-sfL', '-A', 'Mozilla/5.0', '-e', 'https://kenney.nl/assets/impact-sounds', f'https://kenney.nl/download-link/{pid}'], check=True, capture_output=True).stdout
        z = os.path.join(CACHE, 'kenney-impact.zip')
        subprocess.run(['curl', '-sfL', '-A', 'Mozilla/5.0', __import__('json').loads(link)['url'], '-o', z], check=True)
        subprocess.run(['unzip', '-oq', z, '-d', d], check=True)
    return decode(os.path.join(d, 'Audio', f'{name}.ogg'), os.path.join(CACHE, f'k_{name}.wav'))


def pitch(x: np.ndarray, rate: float) -> np.ndarray:
    """Resample so the clip plays `rate` times faster (and higher)."""
    n = int(len(x) / rate)
    t = np.linspace(0, len(x) - 1, n)
    return np.stack([np.interp(t, np.arange(len(x)), x[:, c]) for c in range(2)], 1).astype(np.float32)


def decode(src: str, wav: str) -> np.ndarray:
    if not os.path.exists(wav):
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', src, '-ac', '2', '-ar', str(SR), wav], check=True)
    sr, x = wavfile.read(wav)
    return x.astype(np.float32) / 32768


def cut(x: np.ndarray, start: float, end: float | None = None, fade_in=0.002, fade_out=0.02) -> np.ndarray:
    a = int(start * SR)
    b = len(x) if end is None else min(len(x), int(end * SR))
    y = x[a:b].copy()
    fi, fo = max(1, int(fade_in * SR)), max(1, int(fade_out * SR))
    y[:fi] *= np.linspace(0, 1, fi)[:, None]
    y[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 2
    return y


def db(v: float) -> float:
    return 10 ** (v / 20)


def lay(*parts: tuple[np.ndarray, float, float]) -> np.ndarray:
    """parts: (clip, at seconds, gain dB)"""
    n = max(int(at * SR) + len(c) for c, at, _ in parts)
    out = np.zeros((n, 2), np.float32)
    for c, at, g in parts:
        a = int(at * SR)
        out[a : a + len(c)] += c * db(g)
    return out


def lowpass(x: np.ndarray, hz: float) -> np.ndarray:
    from scipy.signal import butter, sosfilt

    return sosfilt(butter(2, hz, 'low', fs=SR, output='sos'), x, axis=0).astype(np.float32)


def hall(x: np.ndarray, wet_db=-12.0, seconds=1.8, tone_hz=5000.0) -> np.ndarray:
    """Stereo hall: decorrelated, darkening noise tails; keeps the dry signal and appends the tail."""
    from scipy.signal import fftconvolve

    rng = np.random.default_rng(3)
    n = int(seconds * SR)
    env = np.exp(-np.linspace(0, 6.9, n))[:, None]
    ir = lowpass(rng.standard_normal((n, 2)).astype(np.float32), tone_hz) * env
    ir[: int(0.012 * SR)] = 0  # pre-delay
    ir /= np.sqrt((ir ** 2).sum(0))
    y = np.concatenate([x, np.zeros((n, 2), np.float32)])
    wet = np.stack([fftconvolve(y[:, c], ir[:, c])[: len(y)] for c in range(2)], 1)
    return y + wet.astype(np.float32) * db(wet_db)


def pan(x: np.ndarray, a: float, b: float) -> np.ndarray:
    """equal-power pan sweep from a to b (-1 left … 1 right) over the clip"""
    p = np.linspace(a, b, len(x))
    th = (p + 1) * np.pi / 4
    m = x.mean(1)
    return np.stack([m * np.cos(th), m * np.sin(th)], 1).astype(np.float32) * 1.2


def tame(x: np.ndarray, thresh_db=-16.0, ratio=4.0, release=0.12) -> np.ndarray:
    """gentle peak compressor: keeps hits from jumping out of the mix"""
    e = np.abs(x).max(1)
    a = np.exp(-1 / (release * SR))
    env = np.empty_like(e)
    v = 0.0
    for i, s_ in enumerate(e):  # fast attack, smooth release
        v = s_ if s_ > v else a * v + (1 - a) * s_
        env[i] = v
    lv = 20 * np.log10(env + 1e-9)
    over = np.maximum(0, lv - thresh_db)
    g = db(-over * (1 - 1 / ratio))
    return (x * g[:, None]).astype(np.float32)


def finish(name: str, x: np.ndarray, peak=-1.0, tail_db=-60):
    # soft-clip any layer pile-up, normalise, drop the silent tail
    x = np.tanh(x * 1.1) / np.tanh(1.1) if np.abs(x).max() > 1 else x
    x = x * (db(peak) / (np.abs(x).max() + 1e-9))
    env = np.abs(x).max(1)
    loud = np.nonzero(env > db(tail_db))[0]
    x = x[: (loud[-1] + int(0.02 * SR)) if len(loud) else len(x)]
    wav = os.path.join(CACHE, f'out_{name}.wav')
    wavfile.write(wav, SR, (np.clip(x, -1, 1) * 32767).astype(np.int16))
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', '160k', os.path.join(OUT, f'{name}.m4a')], check=True)
    print(f'{name:10s} {len(x) / SR:5.2f}s')


def main():
    rng = np.random.default_rng(7)
    stomp = mixkit(3049)
    # wheel: spin-up whoosh with a deep body
    finish('spin', lay((cut(mixkit(1469), 0.25, 1.5, 0.01, 0.3), 0, 0), (cut(mixkit(1143), 0.25, 1.8, 0.05, 0.5), 0, -9)), -2)
    # wheel: one flapper click on a peg (pitched per tick in code)
    finish('peg', cut(mixkit(2857), 0.088, 0.15, 0.0005, 0.03), -3)
    # wheel stops: metal latch with a heavy body
    finish('lock', lay((cut(mixkit(2858), 0.0, 0.5, 0.001, 0.1), 0, 0), (cut(stomp, 0, 0.7, 0.001, 0.3), 0, -5)))

    rng = np.random.default_rng(7)
    # ---- crystal sounds: each is a full charge → release sequence with the release at B = 0.9 s
    B = 0.9

    # No explosions: energy / electricity / tech, layered and moving in stereo; the release is a
    # charged whoosh + zap with one hard punch on it, and the bed is compressed.
    flow = cut(mixkit(2589), 0.75, 1.62, 0.3, 0.01)
    crackle = cut(mixkit(2600), 0.0, 0.6, 0.1, 0.01)
    laser_in = cut(mixkit(1287), 0.1, 0.45, 0.08, 0.06)  # only the charge, not the blast
    # airy cinematic whooshes (the electric one buzzed like a trimmer as it faded: 'vzzzz')
    ewhoosh = cut(mixkit(1469), 0.35, 1.6, 0.005, 0.6)
    ewhoosh_in = cut(mixkit(1492), 0.35, 1.05, 0.2, 0.01)
    glow = cut(mixkit(2586), 1.3, 3.4, 0.2, 1.2)
    sweep = cut(mixkit(3114), 0.1, 1.1, 0.005, 0.4)
    soft = lowpass(cut(stomp, 0, 0.6, 0.001, 0.3), 220)
    # a quiet, rounded hit right on the release (felt more than heard)
    # the release hit: a hard, dry punch with body — transient exactly on 0.9 s
    hard = mixkit(2143)
    t_hard = 0.03  # where its transient sits in the file
    thud = lay((cut(hard, t_hard - 0.002, 0.6, 0.0005, 0.25), 0, 0),
               (cut(stomp, 0, 0.6, 0.0005, 0.3), 0, -4),
               (cut(kenney('impactPunch_heavy_000'), 0, 0.5, 0.0005, 0.2), 0, -7))
    mech = cut(mixkit(3117), 0.0, 0.55, 0.005, 0.15)
    zap = cut(mixkit(2968), 0.0, 0.32, 0.001, 0.12)

    def sparks(t0, t1, n, g0, g1):
        out = []
        for k in range(n):
            u = k / max(1, n - 1)
            src = mixkit(2967 if k % 2 else 2968)
            o = rng.uniform(0, 0.8)
            out.append((pan(cut(src, o, o + rng.uniform(0.03, 0.07), 0.001, 0.02), *(rng.uniform(-0.8, 0.8),) * 2), t0 + (t1 - t0) * u ** 0.8, g0 + (g1 - g0) * u))
        return out

    def crystal(name, *parts):
        # the release hit goes in after the compressor so it keeps its full punch
        x = tame(lay(*parts))
        x = lay((x, 0, 0), (thud, B - 0.002, -5))
        finish(name, hall(x, -15), -3)

    crystal('e1',  # energy
            (flow, B - len(flow) / SR, -2), (laser_in, B - 0.02 - len(laser_in) / SR, -7), (crackle, B - 0.62, -9),
            (pan(ewhoosh_in, 0.7, 0), B - len(ewhoosh_in) / SR, -10),
            (pan(ewhoosh, -0.7, 0.7), B, -3), (sweep, B + 0.02, -9), (soft, B, -10), (glow, B + 0.1, -9))
    crystal('e2',  # electricity
            (crackle, B - 0.62, 0), (cut(mixkit(2599), 3.0, 3.6, 0.25, 0.01), B - 0.6, -7), *sparks(0.25, B - 0.03, 9, -18, -8),
            (zap, B, -2), (pan(ewhoosh, 0.7, -0.7), B, -4), (lowpass(cut(mixkit(2599), 3.6, 4.4, 0.002, 0.5), 900), B, -14), (glow, B + 0.1, -11))
    crystal('e3',  # tech
            (pan(mech, -0.5, 0.5), 0.0, -4), (cut(mixkit(2850), 0.0, 0.5, 0.001, 0.1), 0.42, -7), (cut(mixkit(3120), 0.0, 0.5, 0.001, 0.1), 0.6, -6),
            (flow, B - len(flow) / SR, -7),
            (sweep, B, -3), (pan(ewhoosh, -0.6, 0.6), B, -6), (cut(mixkit(2858), 0.0, 0.4, 0.001, 0.1), B + 0.02, -10), (soft, B, -10), (glow, B + 0.12, -11))
    crystal('e4',  # energy + tech
            (pan(mech, 0.5, -0.5), 0.0, -7), (flow, B - len(flow) / SR, -3), (laser_in, B - 0.02 - len(laser_in) / SR, -8),
            *sparks(0.45, B - 0.03, 6, -20, -11), (pan(ewhoosh_in, -0.7, 0), B - len(ewhoosh_in) / SR, -10),
            (pan(ewhoosh, 0.7, -0.7), B, -3), (sweep, B + 0.01, -7), (zap, B, -9), (soft, B, -10), (glow, B + 0.1, -9))

    # cards
    finish('riffle', cut(mixkit(3175), 0.3, 1.5, 0.01, 0.2), -2)
    # ui
    finish('tap', cut(mixkit(3124), 0.0, 0.06, 0.0005, 0.01), -6)


if __name__ == '__main__':
    sys.exit(main())

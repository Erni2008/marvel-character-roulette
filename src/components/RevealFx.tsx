import { rng } from '../domain/seed';
import { sideFade } from '../domain/fullBody';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Character, Language } from '../domain/game';
import { characterName } from '../domain/game';
import { asset, identity } from '../domain/identity';
import { CLASS_INFO, heroClass } from '../domain/heroClass';
import { playCrystalReveal } from '../fx/sound';

/**
 * Hero reveal. The scene (nebula, volumetric rays, hero materialising with burning edges, rim light,
 * 3D particles, camera) is WebGL — see revealGL.ts, loaded on demand. The typography (letterbox,
 * giant name, lower-third nameplate) is DOM on top. Without WebGL a plain CSS fade is used.
 */
export const REVEALS = [
  { id: 'impact', en: 'Impact', ru: 'Удар' },
  { id: 'portal', en: 'Portal', ru: 'Портал' },
  { id: 'doors', en: 'Split', ru: 'Разлом' },
  { id: 'depth', en: 'Radiance', ru: 'Сияние' },
  { id: 'scan', en: 'Silhouette scan', ru: 'Сканер' },
] as const;
export type RevealId = (typeof REVEALS)[number]['id'];
/** The crystal charges and shatters at CRYSTAL_S; the hero then lands LAND_S[variant] later. */
export const CRYSTAL_S = 0.9;
export const LAND_S: Record<RevealId, number> = { impact: 0.25, portal: 0.45, doors: 0.4, depth: 0.42, scan: 0.6 };
/** real seconds the slow-motion after the shatter adds to the timeline */
export const REVEAL_LAG = 0.14;
/** how long the hero stays on screen after landing (tap closes earlier) */
export const HOLD_S = 6.5;
const LAND: Record<RevealId, number> = Object.fromEntries(
  Object.entries(LAND_S).map(([k, v]) => [k, CRYSTAL_S + v + REVEAL_LAG]),
) as Record<RevealId, number>;
export const REVEAL_MS = 8200; // upper bound; each reveal uses LAND + HOLD

export const CRYSTAL_INTROS = [
  { id: 'shatter', en: 'Shatter', ru: 'Взрыв' },
  { id: 'slam', en: 'Drop & slam', ru: 'Падение' },
  { id: 'surge', en: 'Energy surge', ru: 'Импульс' },
] as const;
export type CrystalIntroId = (typeof CRYSTAL_INTROS)[number]['id'];
export function randomIntro(): CrystalIntroId {
  return CRYSTAL_INTROS[Math.floor(Math.random() * CRYSTAL_INTROS.length)].id;
}
export const CRYSTAL_SRCS = ['crystals/basic.webp', 'crystals/titan.webp'];
/** share of reveals that get the crystal cinematic; the rest keep the plain card/wheel reveal */
export const REVEAL_BGS = [
  { id: 'temple', en: 'Temple', ru: 'Храм' },
  { id: 'colosseum', en: 'Colosseum', ru: 'Колизей' },
  { id: 'studio', en: 'Studio', ru: 'Студия' },
  { id: 'energy', en: 'Energy', ru: 'Энергия' },
] as const;
export type RevealBg = (typeof REVEAL_BGS)[number]['id'];
/** a fixed background, or 'random': a different one each reveal */
export type RevealBgPref = RevealBg | 'random';
const BG_KEY = 'roulette.revealBg.v3';
export function getRevealBg(): RevealBgPref {
  try {
    const v = localStorage.getItem(BG_KEY);
    if (REVEAL_BGS.some((b) => b.id === v)) return v as RevealBg;
  } catch {
    /* optional */
  }
  return 'random';
}
export function setRevealBg(v: RevealBgPref) {
  try {
    localStorage.setItem(BG_KEY, v);
  } catch {
    /* optional */
  }
}
let lastBg: RevealBg | null = null;
/** The background for the next reveal: the fixed one, or a random one never repeated twice in a row. */
export function pickRevealBg(): RevealBg {
  const pref = getRevealBg();
  if (pref !== 'random') return pref;
  const pool = REVEAL_BGS.filter((b) => b.id !== lastBg);
  lastBg = pool[Math.floor(Math.random() * pool.length)].id;
  return lastBg;
}

let last: RevealId | null = null;
/** Random reveal, never the same one twice in a row. */
export function randomReveal(): RevealId {
  const pool = REVEALS.filter((r) => r.id !== last);
  last = pool[Math.floor(Math.random() * pool.length)].id;
  return last;
}

export function RevealFx({
  variant,
  character,
  language,
  onDone,
  intro: forcedIntro,
  bg,
  seed,
}: {
  intro?: CrystalIntroId;
  /** location override (preview); the game uses the background chosen in Settings */
  bg?: RevealBg;
  /** round seed: the crystal's look comes from it (same on the tablet and in OBS) */
  seed?: string;
  variant: RevealId;
  character: Character;
  language: Language;
  onDone?: () => void;
}) {
  const img = character.imagePath ? asset(character.imagePath) : '';
  const [state, setState] = useState<'loading' | 'gl' | 'css'>('loading');
  const host = useRef<HTMLDivElement>(null);
  const id = identity(character);
  const [intro] = useState<CrystalIntroId>(() => forcedIntro ?? randomIntro());
  const [bgUsed] = useState<RevealBg>(() => bg ?? pickRevealBg());

  useEffect(() => {
    let alive = true,
      dispose: (() => void) | null = null;
    const probe = img ? new Image() : null;
    if (probe) probe.src = img;
    const decoded = probe
      ? Promise.race([probe.decode().catch(() => {}), new Promise((r) => setTimeout(r, 900))])
      : Promise.resolve();
    let heroPic: { pic: ImageBitmap | HTMLImageElement; w: number; h: number; bitmap: boolean } | null = null;
    Promise.all([decoded, import('./revealGL').then((gl) => gl.loadCrystals(CRYSTAL_SRCS.map(asset)).then(() => gl))])
      .then(async ([, gl]) => {
        // hand the GPU a ready bitmap: no re-decode in the first frame of the reveal
        if (probe && probe.naturalWidth) heroPic = { ...(await gl.toBitmap(probe, true)), w: probe.naturalWidth, h: probe.naturalHeight };
        return gl;
      })
      .then((gl) => {
        if (!alive || !host.current) return;
        const low = document.documentElement.dataset.quality === 'low';
        dispose = gl.webglAvailable()
          ? gl.playRevealGL(host.current, heroPic, variant, id, low, { intro, bg: bg ?? bgUsed, sideFade: sideFade(character.imagePath), rng: seed ? rng(`${seed}:crystal`) : undefined, onStart: (t) => playCrystalReveal(CRYSTAL_S, LAND[variant], intro, undefined, t) })
          : null;
        setState(dispose ? 'gl' : 'css');
      })
      .catch(() => alive && setState('css'));
    return () => {
      alive = false;
      dispose?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, variant, bg]);

  useEffect(() => {
    // the WebGL reveal starts its own sound on its first frame; the CSS fallback starts it here
    if (state !== 'css') return;
    playCrystalReveal(CRYSTAL_S, LAND[variant], intro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  useEffect(() => {
    if (state === 'loading') return;
    const t = setTimeout(() => onDone?.(), (LAND[variant] + HOLD_S) * 1000);
    return () => clearTimeout(t);
  }, [state, onDone]);

  const cls = heroClass(character),
    name = characterName(character, language),
    sub = language === 'ru' && character.nameRu ? character.name : '',
    ru = language === 'ru';
  return (
    <div
      className={`rfx rfx-${variant} ${state !== 'loading' ? 'go' : ''} ${state === 'css' ? 'rfx-nogl' : ''}`}
      role="presentation"
      style={
        {
          '--glow': id.glow,
          '--a': id.a,
          '--b': id.b,
          '--cls': cls ? CLASS_INFO[cls].color : id.glow,
          '--land': `${LAND[variant]}s`,
          '--life': `${LAND[variant] + HOLD_S}s`,
        } as CSSProperties
      }
      onClick={state !== 'loading' ? () => onDone?.() : undefined}
    >
      <div className="rfx-gl-host" ref={host} />
      {state === 'css' && (
        <div className="rfx-cam">
          <div className="rfx-hero">{img ? <img src={img} alt="" draggable={false} /> : <div className="rfx-mono" />}</div>
        </div>
      )}
      <div className="rfx-bar top" />
      <div className="rfx-bar bottom" />
      <div className="rfx-plate">
        <div className="rfx-kicker">
          <span>{ru ? 'ГЕРОЙ ВЫБРАН' : 'HERO SELECTED'}</span>
          {cls && (
            <em>
              {CLASS_INFO[cls].icon} {ru ? CLASS_INFO[cls].ru : CLASS_INFO[cls].en}
            </em>
          )}
        </div>
        <strong className={name.length > 22 ? 'long' : name.length > 14 ? 'mid' : ''} aria-label={name}>
          {[...name].map((ch, i) => (
            <span key={i} className="ch" style={{ '--i': i } as CSSProperties}>
              {ch}
            </span>
          ))}
        </strong>
        {sub && <small>{sub}</small>}
        <i className="rfx-rule" />
      </div>
      <span className="rfx-tap">{ru ? 'Нажми, чтобы продолжить' : 'Tap to continue'}</span>
    </div>
  );
}

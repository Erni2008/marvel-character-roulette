import { artScale } from '../domain/artScale';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import { motion as m } from 'motion/react';
import type { MotionValue } from 'motion/react';
import { characterName } from '../domain/game';
import type { Character } from '../domain/game';
import { placeOnFace, isMcocImage } from '../domain/faceFocus';
import { asset, identity, monogram } from '../domain/identity';
import { useGame } from '../app/Store';
import { sfx } from '../fx/sound';
import { drawSliceTop, heroBitmapNow, preloadHeroes } from '../graphics/heroBitmaps';

export type Tone = 'red' | 'blue' | 'green' | 'silver' | 'gold';
const hues: Record<Tone, string> = {
  red: '#ff2e43',
  blue: '#3d8bff',
  green: '#2fe38a',
  silver: '#c9d2e3',
  gold: '#f3c56b',
};

/** Kept for API compatibility: a thin luminous corner frame. */
export function IlluminatedFrame({ tone = 'red', className = '' }: { tone?: Tone; shape?: string; className?: string }) {
  return <span className={`lux-frame ${className}`} style={{ '--accent': hues[tone] } as CSSProperties} aria-hidden="true" />;
}

export function MetallicButton({
  children,
  tone = 'red',
  shape = 'button',
  className = '',
  onClick,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; shape?: 'button' | 'tile'; children: ReactNode }) {
  const { motion } = useGame();
  const { onAnimationStart: _a, onDrag: _b, onDragStart: _c, onDragEnd: _d, ...props } = rest;
  return (
    <m.button
      type="button"
      {...props}
      onClick={(e) => {
        sfx.click();
        onClick?.(e);
      }}
      className={`metallic-button tone-${tone} ${shape === 'tile' ? 'metallic-tile' : ''} ${className}`}
      style={{ '--accent': hues[tone], ...props.style } as CSSProperties}
      whileTap={motion ? { scale: 0.96 } : undefined}
      transition={{ type: 'spring', stiffness: 520, damping: 28 }}
    >
      <span className="btn-plate" aria-hidden="true" />
      <span className="metallic-button-content">{children}</span>
      <span className="button-sweep" aria-hidden="true" />
    </m.button>
  );
}

export function BrandEmblem({ className = '', silver = false }: { className?: string; silver?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 200 200" className={`brand-emblem ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor={silver ? '#ffffff' : '#fff3d1'} />
          <stop offset=".35" stopColor={silver ? '#c9ced8' : '#f0b34a'} />
          <stop offset=".55" stopColor={silver ? '#4c5263' : '#8a5a16'} />
          <stop offset=".8" stopColor={silver ? '#eef1f6' : '#f7d488'} />
          <stop offset="1" stopColor={silver ? '#6d7486' : '#7a4e12'} />
        </linearGradient>
        <radialGradient id={`${id}-c`}>
          <stop stopColor={silver ? '#2a2d38' : '#ff3a4c'} />
          <stop offset=".7" stopColor={silver ? '#12131a' : '#8c0717'} />
          <stop offset="1" stopColor={silver ? '#07070b' : '#3a020a'} />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="92" fill={`url(#${id}-c)`} stroke={`url(#${id}-g)`} strokeWidth="7" />
      <circle cx="100" cy="100" r="78" fill="none" stroke="#ffd98a" strokeOpacity=".35" strokeWidth="1.5" strokeDasharray="2 5" />
      <path d="M100 26 L117 79 L173 79 L128 111 L145 165 L100 132 L55 165 L72 111 L27 79 L83 79 Z" fill={`url(#${id}-g)`} stroke="#3a0208" strokeWidth="3" />
    </svg>
  );
}


function artStyle(imagePath: string): CSSProperties | undefined {
  const a = artScale(imagePath);
  return a
    ? { transform: `${a.y ? `translateY(${a.y}%) ` : ''}scale(${(1.06 * a.scale).toFixed(3)})`, transformOrigin: `50% ${a.origin}%` }
    : undefined;
}

export function CharacterCard({
  character,
  front = false,
  className = '',
  showName = true,
  lazy = false,
}: {
  character?: Character | null;
  front?: boolean;
  tone?: Tone;
  className?: string;
  showName?: boolean;
  /** long grids: load and decode the art only when the card nears the screen */
  lazy?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const { settings } = useGame();
  const name = character ? characterName(character, settings.language) : '';
  const id = identity(character);
  const style = { '--a': id.a, '--b': id.b, '--glow': id.glow } as CSSProperties;
  if (!front || !character)
    return (
      <div className={`character-card card-back real-card ${className}`} aria-hidden="true">
        <img className="rc-face" src={asset('art/card-back-neon.webp')} alt="" draggable={false} />
        <div className="rc-gloss" />
      </div>
    );
  const art = character.imagePath && !broken;
  const cut = name.indexOf(' ('),
    mid = (() => {
      // split a long multi-word name at the space closest to its middle
      let best = -1;
      for (let i = 0; i < name.length; i++) if (name[i] === ' ' && (best < 0 || Math.abs(i - name.length / 2) < Math.abs(best - name.length / 2))) best = i;
      return best;
    })(),
    lines = name.length > 20 && cut > 0 ? [name.slice(0, cut), name.slice(cut + 1)] : name.length > 17 && mid > 0 ? [name.slice(0, mid), name.slice(mid + 1)] : [name],
    two = showName && lines.length > 1;
  return (
    <div className={`character-card card-front real-card ${art ? 'has-art' : 'no-art'}${two ? ' two-line' : ''} ${className}`} style={style} data-character-id={character.id}>
      <img className="rc-face" src={asset('art/card-front-neon.webp')} alt="" draggable={false} />
      <div className="rc-window">
        <div className="rc-tint" />
        {art ? (
          <img className="character-art" src={asset(character.imagePath)} alt={name} decoding={lazy ? "async" : "sync"} loading={lazy ? "lazy" : "eager"} onError={() => setBroken(true)} draggable={false} style={artStyle(character.imagePath)} />
        ) : (
          <div className="cc-mono neutral-silhouette" aria-hidden="true">
            <span className="cc-mono-fill">{monogram(character.name)}</span>
          </div>
        )}
      </div>
      <span className="cc-number">№ {character.id.replace(/\D/g, '').padStart(3, '0')}</span>
      {showName && (
        <div className="character-name" title={name} style={{ '--fit': Math.min(1, 12 / Math.max(...lines.map((l) => l.length), 1)) } as CSSProperties}>
          <span>
            {lines.map((l, i) => (
              <span key={i} className={`cn-line${l.startsWith('(') ? ' cn-sub' : ''}`}>{l}</span>
            ))}
          </span>
        </div>
      )}
      <div className="rc-gloss" />
    </div>
  );
}

export function CardFan() {
  return (
    <div className="card-fan" aria-hidden="true">
      {[-2, -1, 1, 2, 0].map((n) => (
        <div className={`fan-leaf leaf-${n + 2}`} key={n} style={{ '--leaf': n } as CSSProperties}>
          <CharacterCard />
        </div>
      ))}
    </div>
  );
}

const C = 500;
const polar = (r: number, a: number) => [C + r * Math.cos(((a - 90) * Math.PI) / 180), C + r * Math.sin(((a - 90) * Math.PI) / 180)];
function arc(r1: number, r2: number, a1: number, a2: number) {
  const big = a2 - a1 > 180 ? 1 : 0,
    p = polar(r2, a1),
    q = polar(r2, a2),
    s = polar(r1, a2),
    t = polar(r1, a1);
  return `M${p.join(' ')}A${r2} ${r2} 0 ${big} 1 ${q.join(' ')}L${s.join(' ')}A${r1} ${r1} 0 ${big} 0 ${t.join(' ')}Z`;
}

export function RouletteWheel({
  rotation = 0,
  count = 16,
  entries,
  selectedIndex = -1,
  decorative = false,
  restRotation = 0,
  variant = 'game',
}: {
  /** 'custom': photo fills each slice with the name on it, small empty hub (user-made wheels). */
  variant?: 'game' | 'custom';
  restRotation?: number;
  rotation?: number | MotionValue<number>;
  count?: number;
  entries?: Character[];
  selectedIndex?: number;
  decorative?: boolean;
}) {
  const id = useId().replace(/:/g, '');
  const spin = useRef<HTMLDivElement>(null);
  const { settings } = useGame();
  const n = entries?.length || count;
  useEffect(() => {
    if (typeof rotation === 'number') return;
    const apply = (v: number) => {
      if (spin.current) spin.current.style.transform = `rotate(${v}deg)`;
    };
    apply(rotation.get());
    return rotation.on('change', apply);
  }, [rotation]);
  const step = 360 / n;
  // Geometry (viewBox 1000): bezel 500→452, faces 452→158, hub inside 158.
  const custom = variant === 'custom';
  const R_OUT = 452,
    R_IN = custom ? 92 : 158,
    dense = custom ? n > 40 : n > 24, // whole roster: every slot is a portrait sliver, names live in the hub readout
    R_SPLIT = dense ? R_IN + 18 : 318; // portrait window outside, name plate inside
  const wedge = arc(R_IN, R_OUT, -step / 2, step / 2),
    portraitWindow = arc(R_SPLIT, R_OUT - 6, -step / 2, step / 2),
    chord = 2 * R_OUT * Math.sin(((step / 2) * Math.PI) / 180);
  const segments = useMemo(
    () =>
      Array.from({ length: n }, (_, i) => {
        const c = entries?.[i];
        return { c, ident: identity(c ?? { id: `x-${i}`, name: '', imagePath: '', enabled: true }) };
      }),
    [n, entries],
  );
  const bulbs = dense ? 48 : Math.max(24, n * 2);
  const won = selectedIndex >= 0;
  // Dense wheels are painted once into a bitmap; spinning is then a pure GPU rotation of one layer.
  const disc = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!dense) return;
    const canvas = disc.current;
    if (!canvas) return;
    let cancelled = false;
    const paint = () => {
      if (cancelled) return;
      const css = canvas.parentElement?.clientWidth || 700,
        S = Math.round(Math.min(2048, Math.max(600, css * Math.min(2, window.devicePixelRatio || 1))));
      canvas.width = S;
      canvas.height = S;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(S / 1000, 0, 0, S / 1000, 0, 0);
      const rad = Math.PI / 180,
        half = (step / 2) * rad;
      segments.forEach(({ c, ident }, i) => {
        const a = (i + 0.5) * step;
        ctx.save();
        ctx.translate(C, C);
        ctx.rotate(a * rad);
        ctx.translate(-C, -C);
        // wedge pointing up, like the SVG base frame
        ctx.beginPath();
        ctx.arc(C, C, R_OUT, -Math.PI / 2 - half, -Math.PI / 2 + half);
        ctx.arc(C, C, R_IN, -Math.PI / 2 + half, -Math.PI / 2 - half, true);
        ctx.closePath();
        ctx.fillStyle = i % 2 ? '#8e0f22' : '#161a26';
        ctx.fill();
        ctx.clip();
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = ident.a;
        ctx.fillRect(C - 80, C - R_OUT, 160, R_OUT - R_IN);
        ctx.globalAlpha = 1;
        const bmp = c?.imagePath ? heroBitmapNow(asset(c.imagePath)) : null;
        if (bmp) drawSliceTop(ctx, bmp, C - 75, C - R_OUT - 6, 150, 380);
        const fade = ctx.createLinearGradient(0, C - R_OUT, 0, C - R_SPLIT);
        fade.addColorStop(0, 'rgba(0,0,0,0)');
        fade.addColorStop(0.55, 'rgba(0,0,0,0.1)');
        fade.addColorStop(1, 'rgba(0,0,0,0.85)');
        ctx.fillStyle = fade;
        ctx.fillRect(C - 80, C - R_OUT, 160, R_OUT - R_IN);
        // identity colour band on the rim
        ctx.beginPath();
        ctx.arc(C, C, R_OUT, -Math.PI / 2 - half, -Math.PI / 2 + half);
        ctx.arc(C, C, R_OUT - 16, -Math.PI / 2 + half, -Math.PI / 2 - half, true);
        ctx.closePath();
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = ident.glow;
        ctx.fill();
        ctx.restore();
      });
      // dividers
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const [x1, y1] = polar(R_OUT, i * step),
          [x2, y2] = polar(R_IN, i * step);
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
      // depth
      const depth = ctx.createRadialGradient(C, C, 0, C, C, 500);
      depth.addColorStop(0.3, 'rgba(0,0,0,0.5)');
      depth.addColorStop(0.5, 'rgba(0,0,0,0)');
      depth.addColorStop(0.86, 'rgba(0,0,0,0)');
      depth.addColorStop(0.905, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = depth;
      ctx.beginPath();
      ctx.arc(C, C, R_OUT, 0, Math.PI * 2);
      ctx.fill();
    };
    paint(); // colours first, portraits as soon as they are decoded
    const srcs = segments.flatMap(({ c }) => (c?.imagePath ? [asset(c.imagePath)] : []));
    preloadHeroes(srcs).then(paint);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dense, segments]);
  return (
    <div className={`roulette-wheel ${custom ? 'wheel-custom' : ''} ${decorative ? 'wheel-decorative' : ''} ${won ? 'wheel-won' : ''}`}>
      <div className="wheel-shadow" />
      <svg className="wheel-frame" viewBox="0 0 1000 1000" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#fff4d6" />
            <stop offset=".25" stopColor="#d49a32" />
            <stop offset=".5" stopColor="#6e4610" />
            <stop offset=".72" stopColor="#f2cd78" />
            <stop offset="1" stopColor="#8a5a14" />
          </linearGradient>
          <radialGradient id={`${id}-bezel`}>
            <stop offset=".9" stopColor="#1c1013" />
            <stop offset=".96" stopColor="#2b1519" />
            <stop offset="1" stopColor="#0a0507" />
          </radialGradient>
        </defs>
        <circle cx={C} cy={C} r="499" fill={`url(#${id}-gold)`} />
        <circle cx={C} cy={C} r="490" fill={`url(#${id}-bezel)`} />
        <circle cx={C} cy={C} r="462" fill="none" stroke={`url(#${id}-gold)`} strokeWidth="10" />
      </svg>
      <div className="wheel-spin" ref={spin} style={typeof rotation === 'number' ? { transform: `rotate(${rotation}deg)` } : undefined}>
        {dense && <canvas ref={disc} className="wheel-disc" aria-hidden="true" />}
        <svg viewBox="0 0 1000 1000" aria-hidden="true">
          <defs>
            <clipPath id={`${id}-win`} clipPathUnits="userSpaceOnUse">
              <path d={portraitWindow} />
            </clipPath>
            <linearGradient id={`${id}-fade`} x1="0" y1={C - R_OUT} x2="0" y2={C - R_SPLIT} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#000" stopOpacity="0" />
              <stop offset=".55" stopColor="#000" stopOpacity=".1" />
              <stop offset="1" stopColor="#000" stopOpacity=".85" />
            </linearGradient>
            {/* custom slices: dark toward the hub so the name reads over the photo */}
            <linearGradient id={`${id}-cfade`} x1="0" y1={C - R_IN} x2="0" y2={C - R_OUT} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#05020a" stopOpacity=".92" />
              <stop offset=".42" stopColor="#05020a" stopOpacity=".55" />
              <stop offset=".75" stopColor="#05020a" stopOpacity=".05" />
              <stop offset="1" stopColor="#05020a" stopOpacity="0" />
            </linearGradient>
            {/* custom slices: jewel-tone radial fills, dark at the hub, lit at the rim */}
            <radialGradient id={`${id}-crimson`} cx={C} cy={C} r={R_OUT} gradientUnits="userSpaceOnUse">
              <stop offset={R_IN / R_OUT} stopColor="#2a030b" />
              <stop offset=".62" stopColor="#7d0b1f" />
              <stop offset=".9" stopColor="#a8142c" />
              <stop offset="1" stopColor="#c11f37" />
            </radialGradient>
            <radialGradient id={`${id}-graphite`} cx={C} cy={C} r={R_OUT} gradientUnits="userSpaceOnUse">
              <stop offset={R_IN / R_OUT} stopColor="#07060b" />
              <stop offset=".62" stopColor="#17151e" />
              <stop offset=".9" stopColor="#2a2633" />
              <stop offset="1" stopColor="#3a3545" />
            </radialGradient>
            {/* darken a photo toward the slice edges so every portrait reads as framed */}
            <linearGradient id={`${id}-cside`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#05020a" stopOpacity=".75" />
              <stop offset=".22" stopColor="#05020a" stopOpacity="0" />
              <stop offset=".78" stopColor="#05020a" stopOpacity="0" />
              <stop offset="1" stopColor="#05020a" stopOpacity=".75" />
            </linearGradient>
            <linearGradient id={`${id}-divider`} x1="0" y1={C - R_OUT} x2="0" y2={C - R_IN} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#ffe9b0" />
              <stop offset=".45" stopColor="#d9a441" />
              <stop offset="1" stopColor="#6e4610" stopOpacity=".6" />
            </linearGradient>
            <filter id={`${id}-textshadow`} x="-20%" y="-60%" width="140%" height="220%">
              <feDropShadow dx="0" dy="0" stdDeviation="3.2" floodColor="#000" floodOpacity=".95" />
              <feDropShadow dx="0" dy="1.5" stdDeviation="1" floodColor="#000" floodOpacity=".8" />
            </filter>
            <clipPath id={`${id}-wedge`} clipPathUnits="userSpaceOnUse">
              <path d={wedge} />
            </clipPath>
            <radialGradient id={`${id}-depth`} cx="50%" cy="50%" r="50%">
              <stop offset=".3" stopColor="#000" stopOpacity=".5" />
              <stop offset=".5" stopColor="#000" stopOpacity="0" />
              <stop offset=".86" stopColor="#000" stopOpacity="0" />
              <stop offset=".905" stopColor="#000" stopOpacity=".45" />
            </radialGradient>
          </defs>
          <g className="wheel-rotor">
            {segments.map(({ c, ident }, i) => {
              const a = (i + 0.5) * step,
                label = c ? characterName(c, settings.language).toUpperCase() : '',
                room = R_SPLIT - R_IN - 30,
                base = n > 20 ? 17 : 22,
                fit = Math.max(13, Math.min(base, room / (label.length * 0.62))),
                squeeze = label.length * fit * 0.62 > room,
                // read upright where the wheel comes to rest: flip labels that land on the left half
                screen = (((a + restRotation) % 360) + 360) % 360,
                flip = screen > 180,
                ly = C - (R_IN + R_SPLIT) / 2;
              if (custom && !dense) {
                const text = c?.name ?? '',
                  upper = text.toUpperCase(),
                  photo = !!c?.imagePath,
                  span = R_OUT - R_IN,
                  // name sits on the inner part over a photo, or runs the whole slice without one
                  r1 = R_IN + 16,
                  r2 = photo ? R_IN + span * 0.64 : R_OUT - 22,
                  roomC = r2 - r1,
                  mid = (r1 + r2) / 2,
                  chordMid = 2 * mid * Math.sin(((step / 2) * Math.PI) / 180),
                  fitC = Math.max(11, Math.min(n <= 6 ? 40 : n <= 12 ? 32 : 24, chordMid * 0.62, roomC / Math.max(1, upper.length * 0.68))),
                  squeezeC = upper.length * fitC * 0.68 > roomC,
                  lyC = C - mid,
                  // exact bounds of this slice (pointing up). A slice of 180° (two entries) is a half-disc that
                  // reaches the centre line at its sides, so the box must go all the way down there.
                  halfRad = Math.min(Math.PI / 2, ((step / 2) * Math.PI) / 180),
                  boxW = 2 * R_OUT * Math.sin(halfRad) + 4,
                  boxTop = C - R_OUT - 2,
                  boxBottom = C - R_IN * Math.cos(halfRad) + 2,
                  box = { x: C - boxW / 2, y: boxTop, width: boxW, height: boxBottom - boxTop },
                  // the face sits on the slice axis in the outer part, sized to the slice width there
                  // head-and-shoulders framing: the face takes about a third of the slice width there
                  faceR = R_IN + span * (n <= 2 ? 0.58 : n <= 4 ? 0.66 : 0.72),
                  faceW = Math.min(2 * faceR * Math.sin(halfRad) * 0.34, span * 0.17),
                  // MCoC portraits are square cut-outs on transparency: fit the whole bust in the slice, no cover-zoom
                  mcocSize = Math.min(span * 0.78, 2 * faceR * Math.sin(halfRad) * 0.92),
                  place = !photo
                    ? null
                    : isMcocImage(c!.imagePath)
                      ? { x: C - mcocSize / 2, y: C - faceR - mcocSize * 0.42, width: mcocSize, height: mcocSize, flip: false }
                      : placeOnFace(c!.imagePath, box, { x: C, y: C - faceR }, faceW);
                return (
                  <g
                    key={i}
                    transform={`rotate(${a} ${C} ${C})`}
                    className={`seg-group seg-custom ${i === selectedIndex ? 'seg-win' : ''}`}
                  >
                    <path d={wedge} className="seg" fill={`url(#${id}-${i % 2 ? 'crimson' : 'graphite'})`} data-wheel-index={i} data-selected={i === selectedIndex ? true : undefined} />
                    {photo && (
                      <g clipPath={`url(#${id}-wedge)`}>
                        <image
                          href={asset(c!.imagePath)}
                          x={place!.x}
                          y={place!.y}
                          width={place!.width}
                          height={place!.height}
                          preserveAspectRatio="none"
                          transform={place!.flip ? `rotate(180 ${place!.x + place!.width / 2} ${place!.y + place!.height / 2})` : undefined}
                        />
                        <rect x={box.x} y={box.y} width={box.width} height={box.height} fill={`url(#${id}-cside)`} />
                        <rect x={box.x} y={box.y} width={box.width} height={box.height} fill={`url(#${id}-cfade)`} />
                      </g>
                    )}
                    {!decorative && upper && (
                      <text
                        x={C}
                        y={lyC}
                        className="seg-label seg-label-custom"
                        filter={`url(#${id}-textshadow)`}
                        fontSize={fitC}
                        textAnchor="middle"
                        dominantBaseline="central"
                        transform={`rotate(${flip ? 90 : -90} ${C} ${lyC})`}
                        {...(squeezeC ? { textLength: roomC, lengthAdjust: 'spacingAndGlyphs' } : {})}
                      >
                        {upper}
                      </text>
                    )}
                  </g>
                );
              }
              return (
                <g
                  key={i}
                  transform={`rotate(${a} ${C} ${C})`}
                  className={`seg-group ${i === selectedIndex ? 'seg-win' : ''}`}
                  style={{ '--glow': ident.glow } as CSSProperties}
                >
                  <path
                    d={wedge}
                    className="seg"
                    fill={dense ? (i === selectedIndex ? ident.glow : 'transparent') : i % 2 ? '#8e0f22' : '#161a26'}
                    fillOpacity={dense && i === selectedIndex ? 0.35 : undefined}
                    stroke={dense && i === selectedIndex ? '#ffe3a0' : undefined}
                    strokeWidth={dense && i === selectedIndex ? 3 : undefined}
                    data-wheel-index={i}
                    data-selected={i === selectedIndex ? true : undefined}
                  />
                  {!dense && c?.imagePath && (
                    <g clipPath={`url(#${id}-win)`}>
                      <rect x={C - chord / 2} y={C - R_OUT} width={chord} height={R_OUT - R_SPLIT} fill={ident.a} opacity=".55" />
                      <image
                        href={asset(c.imagePath)}
                        x={dense ? C - 75 : C - chord * 0.62}
                        y={dense ? C - R_OUT - 6 : C - R_OUT + 4}
                        width={dense ? 150 : chord * 1.24}
                        height={dense ? 380 : chord * 2.6}
                        preserveAspectRatio="xMidYMin slice"
                      />
                      <rect x={C - chord / 2} y={C - R_OUT} width={chord} height={R_OUT - R_SPLIT} fill={`url(#${id}-fade)`} />
                    </g>
                  )}
                  {!dense && <path d={arc(R_SPLIT - 3, R_SPLIT + 3, -step / 2, step / 2)} fill="#e7b85a" opacity=".85" />}
                  {!decorative && !dense && label && (
                    <text
                      x={C}
                      y={ly}
                      className="seg-label"
                      fontSize={fit}
                      textAnchor="middle"
                      dominantBaseline="central"
                      transform={`rotate(${flip ? 90 : -90} ${C} ${ly})`}
                      {...(squeeze ? { textLength: room, lengthAdjust: 'spacingAndGlyphs' } : {})}
                    >
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
            {!dense && Array.from({ length: n }, (_, i) => {
              const [x1, y1] = polar(R_OUT, i * step),
                [x2, y2] = polar(R_IN, i * step);
              if (custom)
                return (
                  <g key={`l${i}`}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#000" strokeOpacity=".55" strokeWidth="7" />
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={`url(#${id}-divider)`} strokeWidth="2.6" />
                  </g>
                );
              return <line key={`l${i}`} x1={x1} y1={y1} x2={x2} y2={y2} className={dense ? 'seg-divider seg-divider-thin' : 'seg-divider'} />;
            })}
            {!dense && !custom && <circle cx={C} cy={C} r={R_OUT} fill={`url(#${id}-depth)`} pointerEvents="none" />}
            {!dense && custom && (
              <g pointerEvents="none">
                <circle cx={C} cy={C} r={R_OUT - 7} fill="none" stroke="#000" strokeOpacity=".45" strokeWidth="14" />
                <circle cx={C} cy={C} r={R_OUT - 1.5} fill="none" stroke="#ffe3a0" strokeOpacity=".55" strokeWidth="2" />
                <circle cx={C} cy={C} r={R_IN + 9} fill="none" stroke="#000" strokeOpacity=".55" strokeWidth="18" />
              </g>
            )}
            {!dense && Array.from({ length: n }, (_, i) => {
              const [x, y] = polar(R_OUT - 10, i * step);
              return <circle key={`s${i}`} cx={x} cy={y} r="6" className="seg-stud" />;
            })}
          </g>
        </svg>
      </div>
      {dense && (
        <svg className="wheel-lens" viewBox="0 0 1000 1000" aria-hidden="true">
          <path
            d={`${arc(R_IN, R_OUT, 0, 359.99)} ${arc(R_IN, R_OUT + 4, -Math.max(step, 3) / 2, Math.max(step, 3) / 2)}`}
            fillRule="evenodd"
            fill="#05020a"
            opacity=".42"
          />
          <path d={arc(R_IN, R_OUT + 4, -Math.max(step, 3) / 2, Math.max(step, 3) / 2)} fill="none" stroke="#ffe3a0" strokeWidth="3.5" strokeLinejoin="round" />
        </svg>
      )}
      <svg className="wheel-hub" viewBox="0 0 1000 1000" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-hub`} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#fff4d6" />
            <stop offset=".3" stopColor="#c08524" />
            <stop offset=".55" stopColor="#4a2c05" />
            <stop offset=".78" stopColor="#ecc469" />
            <stop offset="1" stopColor="#6b430c" />
          </linearGradient>
          <radialGradient id={`${id}-core`}>
            <stop stopColor="#3a0c15" />
            <stop offset=".75" stopColor="#12050a" />
            <stop offset="1" stopColor="#050203" />
          </radialGradient>
        </defs>
        <circle cx={C} cy={C} r={R_IN + 4} fill="#050203" opacity=".6" />
        <circle cx={C} cy={C} r={R_IN} fill={`url(#${id}-hub)`} />
        <circle cx={C} cy={C} r={R_IN - 12} fill={`url(#${id}-core)`} />
        {!custom && <circle cx={C} cy={C} r={R_IN - 24} fill="none" stroke="#f3c56b" strokeOpacity=".35" strokeWidth="2" strokeDasharray="2 10" />}
        {custom && (
          <>
            <defs>
              <radialGradient id={`${id}-glass`} cx="50%" cy="38%" r="62%">
                <stop stopColor="#4a0d18" />
                <stop offset=".55" stopColor="#1a050b" />
                <stop offset="1" stopColor="#050104" />
              </radialGradient>
              <linearGradient id={`${id}-glint`} x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#fff" stopOpacity=".42" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <circle cx={C} cy={C} r={R_IN - 12} fill={`url(#${id}-glass)`} />
            <circle cx={C} cy={C} r={R_IN - 12} fill="none" stroke="#000" strokeOpacity=".6" strokeWidth="4" />
            <circle cx={C} cy={C} r={R_IN - 19} fill="none" stroke="#f3c56b" strokeOpacity=".4" strokeWidth="1.5" />
            <ellipse cx={C} cy={C - (R_IN - 12) * 0.45} rx={(R_IN - 12) * 0.62} ry={(R_IN - 12) * 0.36} fill={`url(#${id}-glint)`} />
          </>
        )}
      </svg>
      <svg className="wheel-bulbs" viewBox="0 0 1000 1000" aria-hidden="true">
        <defs>
          <radialGradient id={`${id}-bulb`}>
            <stop stopColor="#fffbe8" />
            <stop offset=".35" stopColor="#ffd77a" />
            <stop offset="1" stopColor="#ff9a2e" stopOpacity="0" />
          </radialGradient>
        </defs>
        {Array.from({ length: bulbs }, (_, i) => {
          const [x, y] = polar(476, (360 / bulbs) * (i + 0.5));
          return (
            <g key={i} className={`bulb bulb-${i % 2}`}>
              <circle cx={x} cy={y} r="18" fill={`url(#${id}-bulb)`} opacity=".6" />
              <circle cx={x} cy={y} r="5.5" fill="#fff6d8" />
            </g>
          );
        })}
      </svg>
      {!custom && (
        <div className="wheel-center">
          <BrandEmblem />
        </div>
      )}
      <div className="wheel-gloss" />
      <div className="wheel-pointer" aria-hidden="true">
        <svg viewBox="0 0 80 120">
          <defs>
            <linearGradient id={`${id}-ptr`} x1="0" x2="1">
              <stop stopColor="#fff3d1" />
              <stop offset=".5" stopColor="#e0a33a" />
              <stop offset="1" stopColor="#7a4e12" />
            </linearGradient>
          </defs>
          <path d="M40 116 L10 34 A32 32 0 1 1 70 34 Z" fill={`url(#${id}-ptr)`} stroke="#2a0106" strokeWidth="3" strokeLinejoin="round" />
          <path d="M40 104 L20 40 L60 40 Z" fill="#000" opacity=".18" />
          <circle cx="40" cy="34" r="12" fill="#c8102e" stroke="#fff1c9" strokeWidth="3" />
        </svg>
      </div>
    </div>
  );
}

export function CircularTimer({
  remaining,
  total,
  running,
  settled,
  toggle,
}: {
  remaining: number;
  total: number;
  running: boolean;
  settled: boolean;
  toggle: () => void;
}) {
  const { t } = useGame(),
    id = useId().replace(/:/g, ''),
    ratio = total ? remaining / total : 0,
    urgent = remaining <= 10 && !settled,
    time = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
  const R = 88,
    L = 2 * Math.PI * R;
  const [x, y] = [100 + R * Math.sin(ratio * 2 * Math.PI), 100 - R * Math.cos(ratio * 2 * Math.PI)];
  return (
    <button
      className={`circular-timer ${running ? 'is-running' : ''} ${urgent ? 'urgent' : ''} ${settled ? 'is-settled' : ''}`}
      onClick={toggle}
      disabled={settled}
      aria-label={settled ? t('Round complete', 'Раунд завершён') : running ? t('Pause timer', 'Приостановить таймер') : t('Resume timer', 'Продолжить таймер')}
    >
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-arc`} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor={urgent ? '#ff8a8a' : '#ffe6a3'} />
            <stop offset="1" stopColor={urgent ? '#ff1f3d' : '#e0a33a'} />
          </linearGradient>
          <filter id={`${id}-blur`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>
        <circle cx="100" cy="100" r="98" className="tm-plate" />
        <circle cx="100" cy="100" r={R} fill="none" stroke="#ffffff" strokeOpacity=".07" strokeWidth="9" />
        {Array.from({ length: 60 }, (_, i) => (
          <line key={i} x1="100" y1="22" x2="100" y2={i % 5 ? 26 : 30} stroke="#fff" strokeOpacity={i % 5 ? 0.15 : 0.4} strokeWidth={i % 5 ? 0.8 : 1.4} transform={`rotate(${i * 6} 100 100)`} />
        ))}
        <circle cx="100" cy="100" r={R} fill="none" stroke={`url(#${id}-arc)`} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${L * ratio} ${L}`} transform="rotate(-90 100 100)" filter={`url(#${id}-blur)`} opacity=".8" className="tm-arc" />
        <circle cx="100" cy="100" r={R} fill="none" stroke={`url(#${id}-arc)`} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${L * ratio} ${L}`} transform="rotate(-90 100 100)" className="tm-arc" />
        {ratio > 0 && <circle cx={x} cy={y} r="6" fill="#fff" className="tm-head" />}
      </svg>
      <span role="timer" aria-label={t(`${remaining} seconds remaining`, `${remaining} секунд осталось`)}>
        {time}
      </span>
      <small>{settled ? t('DONE', 'ГОТОВО') : running ? t('TAP TO PAUSE', 'ПАУЗА — ТАП') : t('PAUSED', 'ПАУЗА')}</small>
    </button>
  );
}

export function AtmosphericBackground({ city = false }: { city?: boolean }) {
  return (
    <div className={`atmospheric-background ${city ? 'is-home' : ''}`} aria-hidden="true">
      <div className="bg-base" />
      <div className="bg-beam beam-1" />
      <div className="bg-beam beam-2" />
      <div className="bg-beam beam-3" />
      <div className="bg-floor" />
      <div className="bg-embers">
        {Array.from({ length: 16 }, (_, n) => (
          <i key={n} style={{ '--i': n, '--x': `${(n * 61) % 100}%`, '--d': `${9 + ((n * 7) % 9)}s`, '--delay': `${-((n * 13) % 17)}s` } as CSSProperties} />
        ))}
      </div>
      <div className="bg-grain" />
      <div className="bg-vignette" />
    </div>
  );
}

export function CinematicPanel({ children, tone = 'blue', className = '' }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <section className={`cinematic-panel tone-${tone} ${className}`} style={{ '--accent': hues[tone] } as CSSProperties}>
      <div className="cinematic-panel-content">{children}</div>
    </section>
  );
}

/** Radial burst of particles for big moments. Pure CSS, mounted only briefly. */
export function Burst({ color = '#f3c56b', count = 28 }: { color?: string; count?: number }) {
  const parts = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        a: (360 / count) * i + Math.random() * 8,
        d: 140 + Math.random() * 220,
        s: 4 + Math.random() * 8,
        h: i % 3,
      })),
    [count],
  );
  return (
    <div className="burst" aria-hidden="true" style={{ '--c': color } as CSSProperties}>
      <i className="burst-ring" />
      <i className="burst-ring r2" />
      {parts.map((p, i) => (
        <b key={i} className={`bp h${p.h}`} style={{ '--a': `${p.a}deg`, '--d': `${p.d}px`, '--s': `${p.s}px` } as CSSProperties} />
      ))}
    </div>
  );
}

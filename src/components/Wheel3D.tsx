import { useEffect, useRef } from 'react';
import type { MotionValue } from 'motion/react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Character } from '../domain/game';
import { wheelIndexAtPointer } from '../domain/game';
import { asset } from '../domain/identity';
import { drawSliceTop, heroBitmapNow, preloadHeroes } from '../graphics/heroBitmaps';

/**
 * A real 3D prize wheel for the custom roulette.
 * The face (slices, photos, names) is painted once into a canvas texture; spinning only rotates a mesh,
 * so the GPU does the work. Gold rim, pegs, lamps and the pointer are lit by an environment map,
 * so glints travel across the metal and the lacquered face as the wheel turns.
 */

const TEX = 2048; // face texture size (px)
const FACE_R = 1; // face radius in world units
const HUB_R = 0.19;
const RIM_R = 1.06;

type Props = {
  entries: Character[];
  rotation: MotionValue<number>;
  winnerIndex: number;
  spinning: boolean;
  motion: boolean;
  /** Final wheel rotation (deg) of the current spin, so names are painted upright for where they stop. */
  restRotation?: number;
  onFail?: () => void;
};

/* ------------------------------------------------------------------ face painting (2D canvas) */

function paintFace(canvas: HTMLCanvasElement, entries: Character[], restDeg = 0) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const S = TEX,
    C = S / 2,
    R_OUT = S / 2 - 4,
    R_IN = (HUB_R / FACE_R) * (S / 2) + 26,
    n = Math.max(1, entries.length),
    step = (Math.PI * 2) / n,
    half = step / 2;
  ctx.clearRect(0, 0, S, S);
  if (!entries.length) {
    const g = ctx.createRadialGradient(C, C, R_IN, C, C, R_OUT);
    g.addColorStop(0, '#07060b');
    g.addColorStop(1, '#2a2633');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(C, C, R_OUT, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const crimson = ctx.createRadialGradient(C, C, R_IN, C, C, R_OUT);
  crimson.addColorStop(0, '#2a030b');
  crimson.addColorStop(0.55, '#7d0b1f');
  crimson.addColorStop(0.88, '#a8142c');
  crimson.addColorStop(1, '#c41f38');
  const graphite = ctx.createRadialGradient(C, C, R_IN, C, C, R_OUT);
  graphite.addColorStop(0, '#07060b');
  graphite.addColorStop(0.55, '#17151e');
  graphite.addColorStop(0.88, '#2a2633');
  graphite.addColorStop(1, '#3d3848');

  entries.forEach((c, i) => {
    const mid = (i + 0.5) * step; // clockwise from 12 o'clock
    ctx.save();
    ctx.translate(C, C);
    ctx.rotate(mid);
    ctx.translate(-C, -C);
    // wedge pointing straight up
    ctx.beginPath();
    ctx.arc(C, C, R_OUT, -Math.PI / 2 - half, -Math.PI / 2 + half);
    ctx.arc(C, C, R_IN, -Math.PI / 2 + half, -Math.PI / 2 - half, true);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? crimson : graphite;
    ctx.fill();
    ctx.clip();
    const chord = 2 * R_OUT * Math.sin(half),
      span = R_OUT - R_IN,
      photo = c.imagePath ? heroBitmapNow(asset(c.imagePath)) : null;
    if (photo) {
      const w = Math.min(chord * 1.06, S),
        x = C - w / 2,
        y = C - R_OUT;
      drawSliceTop(ctx, photo, x, y + 4, w, span + 20);
      // frame the portrait: darken the slice edges and fade toward the hub so the name reads
      const side = ctx.createLinearGradient(x, 0, x + w, 0);
      side.addColorStop(0, 'rgba(5,2,10,0.78)');
      side.addColorStop(0.22, 'rgba(5,2,10,0)');
      side.addColorStop(0.78, 'rgba(5,2,10,0)');
      side.addColorStop(1, 'rgba(5,2,10,0.78)');
      ctx.fillStyle = side;
      ctx.fillRect(x, y, w, span + 20);
      const fade = ctx.createLinearGradient(0, C - R_IN, 0, C - R_OUT);
      fade.addColorStop(0, 'rgba(5,2,10,0.94)');
      fade.addColorStop(0.42, 'rgba(5,2,10,0.55)');
      fade.addColorStop(0.75, 'rgba(5,2,10,0.05)');
      fade.addColorStop(1, 'rgba(5,2,10,0)');
      ctx.fillStyle = fade;
      ctx.fillRect(x, y, w, span + 20);
    }
    // lacquer highlight along the outer edge of every slice
    const lip = ctx.createLinearGradient(0, C - R_OUT, 0, C - R_OUT + 60);
    lip.addColorStop(0, 'rgba(255,235,200,0.22)');
    lip.addColorStop(1, 'rgba(255,235,200,0)');
    ctx.fillStyle = lip;
    ctx.fillRect(C - chord, C - R_OUT, chord * 2, 60);
    // name along the slice: over the photo on the inner part, or the whole slice without one
    const text = (c.name || '').toUpperCase(),
      r1 = R_IN + 28,
      r2 = photo ? R_IN + span * 0.64 : R_OUT - 46,
      room = r2 - r1,
      midR = (r1 + r2) / 2,
      chordMid = 2 * midR * Math.sin(half),
      size = Math.max(22, Math.min(n <= 6 ? 84 : n <= 12 ? 66 : 50, chordMid * 0.6, room / Math.max(1, text.length * 0.66)));
    if (text) {
      ctx.translate(C, C - midR);
      // read upright on the right half, flipped on the left half (where it stops)
      // where this slice ends up on screen when the wheel stops (labels must read upright there)
      const screenAngle = ((((mid * 180) / Math.PI + restDeg) % 360) + 360) % 360;
      ctx.rotate(screenAngle > 180 ? Math.PI / 2 : -Math.PI / 2);
      ctx.font = `italic 900 ${size}px Exo, 'Arial Black', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.95)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ffffff';
      const measured = ctx.measureText(text).width;
      if (measured > room) ctx.scale(room / measured, 1);
      ctx.fillText(text, 0, 2);
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  });

  // embossed gold dividers
  for (let i = 0; i < n; i++) {
    const a = i * step - Math.PI / 2,
      x1 = C + R_IN * Math.cos(a),
      y1 = C + R_IN * Math.sin(a),
      x2 = C + R_OUT * Math.cos(a),
      y2 = C + R_OUT * Math.sin(a);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const g = ctx.createLinearGradient(x2, y2, x1, y1);
    g.addColorStop(0, '#fff0c2');
    g.addColorStop(0.4, '#d9a441');
    g.addColorStop(1, 'rgba(110,70,16,0.6)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  // inner shadows at the rim and around the hub
  const rim = ctx.createRadialGradient(C, C, R_OUT - 70, C, C, R_OUT);
  rim.addColorStop(0, 'rgba(0,0,0,0)');
  rim.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(C, C, R_OUT, 0, Math.PI * 2);
  ctx.arc(C, C, R_OUT - 70, 0, Math.PI * 2, true);
  ctx.fill();
  const hub = ctx.createRadialGradient(C, C, R_IN - 10, C, C, R_IN + 70);
  hub.addColorStop(0, 'rgba(0,0,0,0.75)');
  hub.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hub;
  ctx.beginPath();
  ctx.arc(C, C, R_IN + 70, 0, Math.PI * 2);
  ctx.fill();
}

/* ------------------------------------------------------------------ small textures */

function glowTexture(color: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, color);
  g.addColorStop(0.25, color.replace(/[\d.]+\)$/, '0.45)'));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ component */

export default function Wheel3D({ entries, rotation, winnerIndex, spinning, motion, restRotation = 0, onFail }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{
    repaint: (entries: Character[]) => void;
    setWinner: (index: number, n: number) => void;
    setSpinning: (v: boolean) => void;
  } | null>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const restRef = useRef(restRotation);
  restRef.current = restRotation;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      onFail?.();
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
    camera.position.set(0, -0.12, 4.3);
    camera.lookAt(0, 0.02, 0);

    // lights: warm key, red rim from below, and a slow-moving glint light that keeps the metal alive
    scene.add(new THREE.AmbientLight(0xffffff, 0.25));
    const key = new THREE.DirectionalLight(0xfff1dc, 1.6);
    key.position.set(-2.5, 3, 4);
    scene.add(key);
    const rimLight = new THREE.PointLight(0xff2a4a, 14, 8);
    rimLight.position.set(0, -2.2, 1.2);
    scene.add(rimLight);
    const glint = new THREE.PointLight(0xffe6b8, 10, 7);
    glint.position.set(1.5, 1.5, 2);
    scene.add(glint);

    // whole wheel (tilts and sways); disc (spins) inside it
    const wheel = new THREE.Group();
    scene.add(wheel);
    const disc = new THREE.Group();
    wheel.add(disc);

    const gold = new THREE.MeshStandardMaterial({ color: 0xe0a94a, metalness: 1, roughness: 0.26, envMapIntensity: 1.25 });
    const goldBright = new THREE.MeshStandardMaterial({ color: 0xffd98a, metalness: 1, roughness: 0.16, envMapIntensity: 1.4 });
    // body: deep crimson metallic paint (metal reflections take the paint colour, so no grey wash)
    const lacquer = new THREE.MeshPhysicalMaterial({ color: 0x5a0a1a, metalness: 0.75, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.15, envMapIntensity: 0.55 });

    // back plate: the body of the wheel
    const back = new THREE.Mesh(new THREE.CylinderGeometry(RIM_R + 0.09, RIM_R + 0.13, 0.32, 128), lacquer);
    back.rotation.x = Math.PI / 2;
    back.position.z = -0.2;
    wheel.add(back);
    // gold trim around the back edge of the body
    const trim = new THREE.Mesh(new THREE.TorusGeometry(RIM_R + 0.13, 0.022, 16, 200), gold);
    trim.position.z = -0.36;
    wheel.add(trim);

    // face: painted canvas on a disc, lacquered so reflections slide over it as it turns
    const faceCanvas = document.createElement('canvas');
    faceCanvas.width = faceCanvas.height = TEX;
    const faceTex = new THREE.CanvasTexture(faceCanvas);
    faceTex.colorSpace = THREE.SRGBColorSpace;
    faceTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    // The painted face keeps its exact colours (unlit); a separate additive "lacquer" layer on top
    // adds only specular glints, so highlights glide across the wheel without washing it out.
    const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, toneMapped: false });
    const face = new THREE.Mesh(new THREE.CircleGeometry(FACE_R, 160), faceMat);
    face.position.z = 0.02;
    disc.add(face);
    // Lacquer reflection: a soft elongated highlight that drifts over the face (fixed to the body,
    // so the face spins under it like under a real studio light).
    const shineCanvas = document.createElement('canvas');
    shineCanvas.width = 256;
    shineCanvas.height = 256;
    {
      const g = shineCanvas.getContext('2d')!;
      const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      grad.addColorStop(0, 'rgba(255,240,220,1)');
      grad.addColorStop(0.35, 'rgba(255,240,220,0.35)');
      grad.addColorStop(1, 'rgba(255,240,220,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
    }
    const shineTex = new THREE.CanvasTexture(shineCanvas);
    shineTex.colorSpace = THREE.SRGBColorSpace;
    const shineMat = new THREE.MeshBasicMaterial({ map: shineTex, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const shine = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.55), shineMat);
    shine.position.z = 0.035;
    wheel.add(shine);

    // disc edge
    const edge = new THREE.Mesh(new THREE.CylinderGeometry(FACE_R, FACE_R, 0.08, 160, 1, true), gold);
    edge.rotation.x = Math.PI / 2;
    edge.position.z = -0.02;
    disc.add(edge);

    // winner overlays (on the disc): dim everything else, light the winning slice
    const dimMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false });
    const dim = new THREE.Mesh(new THREE.RingGeometry(HUB_R, FACE_R * 0.985, 96), dimMat);
    dim.position.z = 0.03;
    disc.add(dim);
    const winMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const win = new THREE.Mesh(new THREE.RingGeometry(HUB_R, FACE_R * 0.985, 48), winMat);
    win.position.z = 0.031;
    disc.add(win);

    // pegs on the rim, one per divider
    const pegGeo = new THREE.CylinderGeometry(0.016, 0.02, 0.09, 16);
    let pegs: THREE.Mesh[] = [];
    const buildPegs = (n: number) => {
      pegs.forEach((p) => disc.remove(p));
      pegs = [];
      const count = n > 0 ? n : 16;
      for (let i = 0; i < count; i++) {
        const a = Math.PI / 2 - (i / count) * Math.PI * 2;
        const p = new THREE.Mesh(pegGeo, goldBright);
        p.rotation.x = Math.PI / 2;
        p.position.set(Math.cos(a) * 0.955, Math.sin(a) * 0.955, 0.065);
        disc.add(p);
        pegs.push(p);
      }
    };

    // gold rim: a heavy outer torus plus a bright inner bead
    const rim = new THREE.Mesh(new THREE.TorusGeometry(RIM_R, 0.075, 40, 200), gold);
    rim.position.z = 0.02;
    wheel.add(rim);
    const bead = new THREE.Mesh(new THREE.TorusGeometry(FACE_R + 0.008, 0.016, 16, 200), goldBright);
    bead.position.z = 0.04;
    wheel.add(bead);

    // lamps on the rim with additive glow sprites
    const LAMPS = 28;
    const lampGeo = new THREE.SphereGeometry(0.03, 20, 14);
    const glowTex = glowTexture('rgba(255,214,140,1)');
    const lamps: { mat: THREE.MeshStandardMaterial; glow: THREE.SpriteMaterial }[] = [];
    for (let i = 0; i < LAMPS; i++) {
      const a = Math.PI / 2 - ((i + 0.5) / LAMPS) * Math.PI * 2;
      const mat = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffc46a, emissiveIntensity: 1, roughness: 0.3 });
      const lamp = new THREE.Mesh(lampGeo, mat);
      lamp.position.set(Math.cos(a) * RIM_R, Math.sin(a) * RIM_R, 0.095);
      wheel.add(lamp);
      const glowMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.6 });
      const glowSprite = new THREE.Sprite(glowMat);
      glowSprite.scale.set(0.2, 0.2, 1);
      glowSprite.position.copy(lamp.position).setZ(0.12);
      wheel.add(glowSprite);
      lamps.push({ mat, glow: glowMat });
    }

    // hub: gold collar and a glass dome (the centre stays empty)
    const collar = new THREE.Mesh(new THREE.TorusGeometry(HUB_R, 0.03, 24, 96), goldBright);
    collar.position.z = 0.05;
    wheel.add(collar);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(HUB_R - 0.02, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshPhysicalMaterial({ color: 0x5a0d1c, metalness: 0.1, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0.4 }),
    );
    dome.rotation.x = Math.PI / 2;
    dome.scale.set(1, 0.42, 1);
    dome.position.z = 0.04;
    wheel.add(dome);

    // pointer: a gold teardrop at 12 o'clock that flicks on every peg
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.2);
    shape.lineTo(-0.085, 0.02);
    shape.absarc(0, 0.04, 0.09, Math.PI + 0.22, -0.22, true);
    shape.lineTo(0, -0.2);
    const ptrGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.014, bevelSegments: 4, curveSegments: 24 });
    const pointerPivot = new THREE.Group();
    pointerPivot.position.set(0, RIM_R + 0.07, 0.16);
    wheel.add(pointerPivot);
    const pointerMesh = new THREE.Mesh(ptrGeo, goldBright);
    pointerMesh.position.set(0, -0.04, -0.025);
    pointerPivot.add(pointerMesh);
    const gem = new THREE.Mesh(
      new THREE.SphereGeometry(0.038, 24, 16),
      new THREE.MeshPhysicalMaterial({ color: 0xd0102e, roughness: 0.05, clearcoat: 1, emissive: 0x500010 }),
    );
    gem.position.set(0, 0.0, 0.05);
    pointerPivot.add(gem);

    // -------------------------------------------------------------- state
    let pointerKick = 0,
      lastIndex = -1,
      winnerOn = false,
      isSpinning = false,
      px = 0,
      py = 0,
      tx = 0,
      ty = 0,
      frame = 0,
      disposed = false;
    const t0 = performance.now();

    const resize = () => {
      const w = el.clientWidth || 600,
        h = el.clientHeight || w;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const repaint = (list: Character[]) => {
      paintFace(faceCanvas, list, restRef.current);
      faceTex.needsUpdate = true;
      buildPegs(list.length);
    };
    const setWinner = (index: number, n: number) => {
      winnerOn = index >= 0 && n > 0;
      if (!winnerOn) {
        dimMat.opacity = 0;
        winMat.opacity = 0;
        return;
      }
      const step = (Math.PI * 2) / n,
        a1 = index * step,
        a2 = (index + 1) * step;
      // slices run clockwise from 12 o'clock; RingGeometry angles run counter-clockwise from 3 o'clock
      dim.geometry.dispose();
      dim.geometry = new THREE.RingGeometry(HUB_R, FACE_R * 0.985, 96, 1, Math.PI / 2 - a1, Math.PI * 2 - step);
      win.geometry.dispose();
      win.geometry = new THREE.RingGeometry(HUB_R, FACE_R * 0.985, 48, 1, Math.PI / 2 - a2, step);
    };
    api.current = {
      repaint,
      setWinner,
      setSpinning: (v) => {
        isSpinning = v;
      },
    };
    repaint(entriesRef.current);
    // repaint once fonts and photos are ready
    document.fonts?.load("italic 900 60px Exo").then(() => !disposed && repaint(entriesRef.current));
    preloadHeroes(entriesRef.current.filter((c) => c.imagePath).map((c) => asset(c.imagePath))).then(() => !disposed && repaint(entriesRef.current));

    const onPointer = (e: PointerEvent) => {
      tx = (e.clientX / window.innerWidth) * 2 - 1;
      ty = (e.clientY / window.innerHeight) * 2 - 1;
    };
    if (motion && window.matchMedia('(hover: hover) and (pointer: fine)').matches) window.addEventListener('pointermove', onPointer);

    const unsub = rotation.on('change', (v) => {
      const n = entriesRef.current.length;
      if (!n) return;
      const i = wheelIndexAtPointer(v, n);
      if (i !== lastIndex) {
        if (lastIndex !== -1) pointerKick = Math.min(1, pointerKick + 0.7);
        lastIndex = i;
      }
    });

    const render = (now: number) => {
      if (disposed) return;
      const t = (now - t0) / 1000;
      disc.rotation.z = (-rotation.get() * Math.PI) / 180;
      // alive: gentle sway, pointer parallax, a slowly orbiting glint light
      px += (tx - px) * 0.06;
      py += (ty - py) * 0.06;
      const sway = motion ? 1 : 0;
      wheel.rotation.x = -0.34 + sway * (Math.sin(t * 0.45) * 0.04 + py * 0.1);
      wheel.rotation.y = 0.1 * Math.sin(t * 0.0) + sway * (Math.sin(t * 0.31) * 0.08 + px * 0.18);
      wheel.position.y = sway * Math.sin(t * 0.7) * 0.015;
      glint.position.set(Math.cos(t * 0.5) * 2.2, 1.2 + Math.sin(t * 0.37) * 0.8, 2);
      if (motion) {
        const sx = Math.sin(t * 0.23) * 0.38,
          sy = 0.42 + Math.sin(t * 0.17) * 0.12;
        shine.position.set(sx, sy, 0.035);
        shine.rotation.z = 0.5 + Math.sin(t * 0.2) * 0.15;
      } else {
        shine.position.set(-0.25, 0.45, 0.035);
        shine.rotation.z = 0.5;
      }
      // pointer flick decays like a spring
      pointerKick *= 0.82;
      pointerPivot.rotation.z = -pointerKick * 0.45;
      // lamps: slow breathing chase at rest, fast chase while spinning, all flashing on the win
      for (let i = 0; i < LAMPS; i++) {
        let v: number;
        if (winnerOn) v = Math.floor(t * 6) % 2 === i % 2 ? 1 : 0.25;
        else if (isSpinning) v = ((i + Math.floor(t * 18)) % 4 === 0 ? 1 : 0.3);
        else v = 0.55 + 0.45 * Math.sin(t * 2.2 - (i / LAMPS) * Math.PI * 4);
        if (!motion) v = 0.8;
        lamps[i].mat.emissiveIntensity = 0.4 + v * 1.6;
        lamps[i].glow.opacity = 0.15 + v * 0.65;
      }
      if (winnerOn) {
        const pulse = motion ? 0.5 + 0.5 * Math.sin(t * 5) : 0.6;
        dimMat.opacity = Math.min(0.55, dimMat.opacity + 0.04);
        winMat.opacity = 0.08 + pulse * 0.14;
      }
      renderer.render(scene, camera);
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);

    const lost = (e: Event) => {
      e.preventDefault();
      onFail?.();
    };
    renderer.domElement.addEventListener('webglcontextlost', lost);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      unsub();
      ro.disconnect();
      window.removeEventListener('pointermove', onPointer);
      renderer.domElement.removeEventListener('webglcontextlost', lost);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
      faceTex.dispose();
      shineTex.dispose();
      glowTex.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
    // The scene is built once; entries / winner / spinning are pushed through `api`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motion]);

  useEffect(() => {
    api.current?.repaint(entries);
    const srcs = entries.filter((c) => c.imagePath).map((c) => asset(c.imagePath));
    if (srcs.length) preloadHeroes(srcs).then(() => api.current?.repaint(entriesRef.current));
  }, [entries]);
  useEffect(() => api.current?.setWinner(winnerIndex, entries.length), [winnerIndex, entries.length]);
  useEffect(() => api.current?.setSpinning(spinning), [spinning]);
  useEffect(() => api.current?.repaint(entriesRef.current), [restRotation]);

  return <div ref={host} className="wheel-3d" aria-hidden="true" />;
}

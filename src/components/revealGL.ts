/**
 * WebGL hero reveal (three.js), "crystal opening" style. One shared renderer, created lazily.
 * Timeline:  0 → CRYSTAL_S   a crystal (tinted to the hero's colour) hovers, energy is sucked in,
 *                            it shakes harder and cracks of light spread over it;
 *            CRYSTAL_S       it shatters: flash, 3D shards, light pillar, shockwave;
 *            → land          the hero materialises (5 entrance styles) and lands;
 *            after           the camera slowly orbits, a light sweep moves over the hero.
 * The hero is not a flat card: the plane is displaced along its blurred alpha (a relief built from
 * the silhouette) and lit with normals derived from it, so the orbit reads as volume.
 * Everything is shader-driven; the CPU updates a handful of uniforms per frame.
 */
import * as THREE from 'three';
import type { RevealBg, RevealId } from './RevealFx';
import { CRYSTAL_S, LAND_S, REVEAL_LAG, getRevealBg } from './RevealFx';
import { buildSet } from './revealSets';

const NOISE = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a*noise(p); p *= 2.03; a *= 0.5; } return v; }
`;

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/* ------------------------------------------------------------------ background */
const BG_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uIn, uRing, uAspect, uBg, uFloorY;
uniform vec3 uA, uB, uGlow;
uniform vec2 uCenter;
${NOISE}
void main(){
  vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  vec2 c = vec2((uCenter.x - 0.5) * uAspect, uCenter.y - 0.5);
  vec2 d = p - c; float r = length(d);
  vec2 dir = d / max(r, 1e-4);
  float fl = uFloorY - 0.5;
  vec3 col;
  if (uBg < 0.5) {
    // ---- STUDIO: dark stage, spotlight from above, dust in the beam, glossy floor, LED wall
    float h = p.y - fl;
    col = mix(vec3(0.016, 0.015, 0.022), vec3(0.035, 0.032, 0.045), smoothstep(0.6, 0.0, abs(h - 0.15)));
    // back wall: soft vertical LED strips tinted by the hero
    float strips = pow(abs(sin((p.x + 0.07) * 9.0)), 60.0) * smoothstep(-0.05, 0.25, h) * (1.0 - smoothstep(0.25, 0.6, h));
    col += uB * 0.9 * strips * (0.6 + 0.4 * sin(uTime * 1.3 + p.x * 4.0));
    // wall wash behind the hero
    col += uGlow * 0.16 * exp(-(d.x * d.x * 5.0 + d.y * d.y * 3.0));
    // spotlight cone from the top, widening towards the floor
    float top = 0.62;
    float k = clamp((top - p.y) / (top - fl), 0.0, 1.0);
    float w = 0.05 + k * 0.34;
    float cone = exp(-pow((p.x - c.x) / w, 2.0)) * smoothstep(0.0, 0.25, k) * step(fl, p.y);
    float dust = fbm(vec2(p.x * 14.0, p.y * 6.0 + uTime * 0.25)) * fbm(p * 30.0 - uTime * 0.1);
    col += mix(vec3(1.0, 0.96, 0.9), uGlow, 0.2) * cone * (0.2 + dust * 0.4);
    // hot source at the top of the beam
    col += vec3(1.0, 0.97, 0.9) * exp(-pow((p.x - c.x) / 0.06, 2.0) - pow((p.y - top) / 0.05, 2.0)) * 0.9;
    // floor: darker, with a light pool under the hero and a faint horizon highlight
    if (h < 0.0) {
      col = vec3(0.01, 0.01, 0.014);
      float pool = exp(-pow((p.x - c.x) / 0.42, 2.0) - pow(h / 0.07, 2.0));
      col += mix(vec3(1.0), uGlow, 0.35) * pool * 0.6;
      float refl = exp(-pow((p.x - c.x) / 0.9, 2.0)) * exp(h * 14.0);
      col += uB * 0.35 * refl;
    }
    col += uGlow * 0.18 * exp(-h * h * 9000.0) * exp(-pow((p.x - c.x) / 0.8, 2.0));
  } else if (uBg < 1.5) {
    // ---- COMIC VS: hard diagonal slabs in hero colours, halftone, speed lines
    vec2 q = mat2(0.94, -0.34, 0.34, 0.94) * p;
    float band = floor(q.x * 3.2 + uTime * 0.15);
    float shade = fract(sin(band * 12.9898) * 43758.5);
    col = mix(uB * 0.5, uA * 0.75, step(0.5, shade)) * (0.5 + 0.2 * shade);
    // big hero-colour slash behind the figure
    float slash = smoothstep(0.004, 0.0, abs(q.x - (c.x * 0.94 + c.y * 0.34)) - 0.22);
    col = mix(col, uGlow * 0.6, slash);
    // halftone dots growing towards the edges
    vec2 g = fract(p * 70.0) - 0.5;
    float rad = 0.12 + 0.3 * smoothstep(0.2, 1.0, length(p));
    col = mix(col, col * 0.35, smoothstep(rad, rad - 0.06, length(g)));
    // speed lines out of the hero
    float lines = step(0.86, noise(vec2(atan(d.y, d.x) * 40.0 / 6.2832 * 6.0, 0.0) + vec2(floor(uTime * 12.0) * 3.1, 0.0)));
    col = mix(col, vec3(1.0), lines * smoothstep(0.25, 0.9, r) * 0.35);
    col += uGlow * 0.25 * exp(-r * r * 6.0);
  } else if (uBg < 2.5) {
    // ---- ENERGY: nebula + volumetric rays
    float neb = fbm(p * 2.2 + vec2(uTime * 0.04, -uTime * 0.02));
    float neb2 = fbm(p * 5.0 - vec2(uTime * 0.03, 0.0));
    col = mix(vec3(0.012, 0.01, 0.02), uB * 0.35, smoothstep(0.3, 0.95, neb));
    col += uA * 0.22 * smoothstep(0.45, 1.0, neb2) * (1.0 - smoothstep(0.0, 1.1, r));
    float rays = fbm(dir * 3.2 + vec2(uTime * 0.05, -uTime * 0.04) + r * 0.35);
    rays = pow(smoothstep(0.35, 0.95, rays), 2.0) * (1.0 - smoothstep(0.05, 1.2, r));
    col += uGlow * rays * 0.45;
    col += uGlow * 0.32 * exp(-r * r * 7.0);
  } else {
    // ---- VAULT: dark chamber, glowing emblem ring on the wall, light shafts, hex platform
    float h = p.y - fl;
    col = mix(vec3(0.012, 0.012, 0.018), vec3(0.03, 0.03, 0.042), smoothstep(0.7, 0.0, abs(h - 0.2)));
    // wall panels
    float panel = smoothstep(0.004, 0.0, abs(fract(p.x * 4.0 + 0.5) - 0.5) - 0.002) * step(0.0, h);
    col += vec3(0.05, 0.05, 0.07) * panel * (1.0 - smoothstep(0.0, 0.7, h));
    col += uB * 0.25 * exp(-d.x * d.x * 2.0) * step(0.0, h);
    // emblem ring behind the hero, slowly turning, with tick marks
    float R = 0.36;
    float ang = atan(d.y, d.x) + uTime * 0.12;
    float ticks = step(0.75, fract(ang * 36.0 / 6.2832)) ;
    float ring1 = exp(-pow((r - R) * 160.0, 2.0));
    float ring2 = exp(-pow((r - R * 1.12) * 260.0, 2.0)) * ticks;
    float ring3 = exp(-pow((r - R * 0.82) * 300.0, 2.0)) * step(0.5, fract(ang * 3.0 / 6.2832 + 0.25));
    col += uGlow * (ring1 * 1.1 + ring2 * 0.7 + ring3 * 0.5) * step(fl, p.y);
    col += uGlow * 0.22 * exp(-r * r * 9.0);
    // light shafts from above-left/right with dust
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float x0 = c.x + (fi - 1.0) * 0.55;
      float sx = p.x - x0 - (0.62 - p.y) * (fi - 1.0) * 0.35;
      float shaft = exp(-pow(sx / (0.05 + (0.62 - p.y) * 0.08), 2.0)) * step(fl, p.y);
      float dust = fbm(vec2(p.x * 16.0, p.y * 5.0 + uTime * 0.2 + fi));
      col += mix(vec3(0.9, 0.95, 1.0), uGlow, 0.3) * shaft * (0.05 + dust * 0.1) * (fi == 1.0 ? 1.6 : 1.0);
    }
    // floor + platform
    if (h < 0.0) {
      col = vec3(0.008, 0.008, 0.012);
      vec2 e = vec2((p.x - c.x) / 0.6, h / 0.075);
      float er = length(e);
      // hex tiles inside the platform
      vec2 hp = vec2(p.x * 22.0, h * 90.0);
      vec2 hq = vec2(hp.x + 0.5 * mod(floor(hp.y), 2.0), hp.y);
      float hex = smoothstep(0.08, 0.0, min(abs(fract(hq.x) - 0.5), abs(fract(hq.y) - 0.5)) - 0.42);
      col += uGlow * hex * 0.08 * (1.0 - smoothstep(0.6, 1.0, er));
      col += mix(vec3(1.0), uGlow, 0.4) * 0.45 * exp(-er * er * 2.5);
      col += uGlow * 1.3 * exp(-pow((er - 1.0) * 22.0, 2.0));
      col += uGlow * 0.5 * exp(-pow((er - 1.22) * 40.0, 2.0)) * step(0.5, fract(atan(e.y, e.x) * 12.0 / 6.2832 + uTime * 0.2));
      col += uB * 0.25 * exp(-pow((p.x - c.x) / 0.9, 2.0)) * exp(h * 12.0);
    }
    col += uGlow * 0.12 * exp(-h * h * 6000.0);
  }

  if (uRing > 0.0) {
    float R = 0.62 * min(uRing * 1.6, 1.0);
    float burn = fbm(dir * 4.0 + vec2(uTime * 2.0, r * 8.0));
    float ring = exp(-pow((r - R) * (34.0 - 10.0 * burn), 2.0));
    vec3 fire = mix(vec3(1.0, 0.35, 0.02), vec3(1.0, 0.92, 0.6), burn);
    col += fire * ring * 2.2 * (1.0 - smoothstep(0.75, 1.0, uRing));
  }
  col *= 1.0 - smoothstep(0.5, 1.3, length(vec2(p.x * 0.75, p.y)));
  gl_FragColor = vec4(col * uIn, 1.0);
}`;

/* ------------------------------------------------------------------ hero (relief + lighting) */
const HERO_VERT = /* glsl */ `
uniform sampler2D map;
uniform float uPad, uRelief;
varying vec2 vUv;
void main(){
  vUv = uv;
  vec2 iuv = (uv - 0.5) * uPad + 0.5;
  float a = 0.0;
  if (iuv.x > 0.0 && iuv.x < 1.0 && iuv.y > 0.0 && iuv.y < 1.0) a = textureLod(map, iuv, 4.0).a;
  vec3 pos = position + vec3(0.0, 0.0, a * a * uRelief);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}`;
const HERO_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D map;
uniform float uProg, uTime, uMode, uFlash, uPad, uAb, uReflect, uLight, uAura, uLit, uRim, uGround;
uniform vec3 uGlow, uRimL, uRimR, uRimT;
${NOISE}
vec4 tex(vec2 uv, float bias){
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
  return texture2D(map, uv, bias);
}
float A(vec2 uv){ return tex(uv, 3.0).a; }
void main(){
  vec2 uv = (vUv - 0.5) * uPad + 0.5;
  // texture is premultiplied (clean filtering, no dark fringe); un-premultiply for lighting
  vec4 c = tex(uv, 0.0);
  // no fades at the art's edges: full-length heroes keep crisp feet and heads
  // drop the near-invisible alpha haze some arts carry: it would draw the image rectangle as an outline
  c *= smoothstep(0.015, 0.05, c.a);
  // and a hair of the art's border (sub-texel filtering there drew the image rectangle into the light-shaft mask)
  c *= step(0.004, uv.x) * step(0.004, 1.0 - uv.x) * step(0.004, uv.y) * step(0.004, 1.0 - uv.y);
  if (uAb > 0.001) { c.r = tex(uv + vec2(uAb, 0.0), 0.0).r; c.b = tex(uv - vec2(uAb, 0.0), 0.0).b; }
  vec3 base = c.rgb / max(c.a, 0.004);
  float n = fbm(uv * 9.0 + uTime * 0.05);
  float th;
  if (uMode < 0.5)      th = n - uProg * 1.25 + 0.1;
  else if (uMode < 1.5) th = length(uv - vec2(0.5, 0.55)) * 1.1 - uProg * 1.05 + n * 0.18;
  else if (uMode < 2.5) th = abs(uv.x - 0.5) * 1.6 - uProg * 1.0 + n * 0.12;
  else if (uMode < 3.5) th = -1.0;
  else                  th = uv.x * 1.2 - uProg * 1.5 + 0.15 + n * 0.12;
  float vis = 1.0 - smoothstep(-0.015, 0.015, th);
  float edge = (1.0 - smoothstep(0.0, 0.06, abs(th))) * step(-0.5, th) * (1.0 - step(0.999, uProg));
  float a = c.a * (uMode > 3.5 ? 1.0 : vis);
  if (uReflect > 0.5) {
    float f = (1.0 - smoothstep(0.0, 0.32, uv.y)) * 0.24;
    gl_FragColor = vec4(base * a * f, a * f);
    return;
  }
  vec3 col = base;
  if (uMode > 3.5) col *= vis;
  if (uMode > 2.5 && uMode < 3.5) { col = mix(vec3(1.0), col, smoothstep(0.15, 1.0, uProg)); a *= smoothstep(0.0, 0.25, uProg); }
  // exact card colours once lit; while entering, the hero is a backlit silhouette that a band of light
  // sweeps up from the feet (colour only — the figure itself never changes)
  if (uLit < 0.999) {
    float lv = uLit * 1.35 - 0.2;
    float lit = smoothstep(lv + 0.06, lv - 0.06, uv.y);
    col = mix(col * 0.06, col, lit) + mix(uGlow, vec3(1.0), 0.5) * exp(-pow((uv.y - lv) * 22.0, 2.0)) * 0.9 * step(0.001, uLit);
  }
  // the location lights the hero: warm/cool rim light catching the silhouette from each side and
  // from above, and a little contact shade at the feet — colour only, the figure never changes
  if (uRim > 0.001) {
    vec2 o = vec2(0.014, 0.009);
    // solid body only (ignores faint smoke / alpha haze); edge samples clamp to the art, so the
    // image border never reads as an outline
    float body = smoothstep(0.35, 0.9, c.a);
    float rl = body * (1.0 - texture2D(map, clamp(uv - vec2(o.x, 0.0), 0.0, 1.0), 1.0).a);
    float rr = body * (1.0 - texture2D(map, clamp(uv + vec2(o.x, 0.0), 0.0, 1.0), 1.0).a);
    float rt = body * (1.0 - texture2D(map, clamp(uv + vec2(0.0, o.y), 0.0, 1.0), 1.0).a);
    float lum = dot(base, vec3(0.299, 0.587, 0.114));
    col += (uRimL * rl + uRimR * rr + uRimT * rt * 0.8) * uRim * (0.55 + 0.45 * lum);
    col *= mix(1.0, 0.8, uGround * (1.0 - smoothstep(0.0, 0.06, uv.y)));
  }
  col = mix(col, vec3(1.0), uFlash);
  vec3 burn = mix(uGlow, vec3(1.0, 0.95, 0.8), 0.5) * 2.2;
  vec3 outc = col * a + burn * edge * c.a;
  float outa = max(a, edge * c.a);
  // short energy flare around the body at the landing only
  if (uAura > 0.001) {
    float halo = texture2D(map, clamp(uv, 0.0, 1.0), 3.0).a;
    float ring = smoothstep(0.05, 0.4, halo) * (1.0 - smoothstep(0.02, 0.3, c.a));
    float fl1 = fbm(vec2(uv.x * 9.0, uv.y * 4.0 - uTime * 1.6));
    float fl2 = fbm(vec2(uv.x * 17.0 + 3.0, uv.y * 7.0 - uTime * 2.4));
    float aura = ring * smoothstep(0.5, 0.9, fl1 * 0.65 + fl2 * 0.45) * uAura;
    outc += mix(uGlow, vec3(1.0), 0.3) * aura;
    outa = max(outa, aura * 0.6);
  }
  gl_FragColor = vec4(outc, outa);
}`;

/* ------------------------------------------------------------------ 3D crystal */
const CRYS_VERT = /* glsl */ `
varying vec3 vN, vV, vP;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  #ifdef USE_INSTANCING
    wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vN = normalize(mat3(viewMatrix) * mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  #else
    vN = normalize(normalMatrix * normal);
  #endif
  vP = position * 2.0 + wp.xyz * 0.15;
  vec4 mv = viewMatrix * wp;
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const CRYS_FRAG = /* glsl */ `
precision highp float;
varying vec3 vN, vV, vP;
uniform vec3 uColor, uCrackCol;
uniform float uCrack, uHeat, uTime, uDissolve, uStyle, uGain;
${NOISE}
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(fract(h + vec3(0.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }
vec2 h2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float cracks(vec2 p){
  vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); vec2 o = h2(i + g);
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return 1.0 - smoothstep(0.0, 0.06, d2 - d1);
}
// procedural studio environment (view space): soft boxes above, a horizon band, dark floor
vec3 envLight(vec3 d, vec3 tint){
  vec3 e = mix(vec3(0.02, 0.02, 0.03), tint * 0.25, smoothstep(-0.2, 0.3, d.y));
  e += vec3(1.0) * smoothstep(0.72, 0.8, d.y) * smoothstep(0.55, 0.2, abs(d.x)) * 1.6;
  e += vec3(1.0, 0.95, 0.9) * smoothstep(0.85, 0.95, abs(d.x)) * smoothstep(0.6, 0.0, abs(d.y)) * 0.9;
  e += tint * exp(-d.y * d.y * 40.0) * 0.8;
  return e;
}
void main(){
  vec3 N = normalize(vN), V = normalize(vV);
  if (!gl_FrontFacing) N = -N;
  float ndv = max(dot(N, V), 0.0);
  float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  vec3 col = uColor;
  if (uStyle > 0.5 && uStyle < 1.5) col = hsv(fract(vP.y * 0.35 + vP.x * 0.2 + uTime * 0.12), 0.6, 1.0);
  float dark = uStyle > 2.5 ? 0.4 : 1.0;
  // gem: studio environment reflected on the facets + light refracted through the body with
  // per-channel dispersion, internal facet lines and sparkling glints
  vec3 Rv = reflect(-V, N);
  vec3 refl = envLight(Rv, col);
  vec3 tr;
  tr.r = envLight(refract(-V, N, 1.0 / 2.30), col).r;
  tr.g = envLight(refract(-V, N, 1.0 / 2.42), col).g;
  tr.b = envLight(refract(-V, N, 1.0 / 2.55), col).b;
  vec3 Rr = refract(-V, N, 1.0 / 2.42);
  float facets = smoothstep(0.82, 0.97, abs(sin(dot(Rr, vec3(7.0, 5.0, 3.0)) + vP.y * 1.5)));
  float inner = fbm(vP.xy * 1.7 + vP.z + uTime * 0.25);
  vec3 body = col * (tr * 0.9 + 0.12) * (0.55 + 0.6 * inner) + col * facets * 0.35;
  vec3 c = mix(body * dark, refl, fres);
  vec3 L1 = normalize(vec3(0.5, 0.8, 0.6));
  float glint = pow(max(dot(Rv, L1), 0.0), 220.0);
  c += vec3(1.0) * glint * 3.0;
  c += mix(col, vec3(1.0), 0.4) * pow(1.0 - ndv, 3.0) * 0.45;
  // cracks of light spreading over the faces
  float cr = cracks(vP.xy * 2.2 + vP.z * 0.7) * step(fbm(vP.xy * 0.9 + 3.0), uCrack * 1.1);
  c += uCrackCol * cr * 1.6 * uCrack;
  c += uCrackCol * 0.18 * (0.5 + 0.5 * sin(uTime * (6.0 + uHeat * 20.0))) * uHeat;
  c *= 1.0 + uHeat * 0.3;
  if (uDissolve > 0.0) {
    float th = fbm(vP.xy * 1.4 + vec2(0.0, -uTime * 0.6)) + (vP.y * 0.12) - uDissolve * 1.3 + 0.1;
    if (th < 0.0) discard;
    c += uCrackCol * 1.4 * (1.0 - smoothstep(0.0, 0.05, th));
  }
  gl_FragColor = vec4(c * uGain, 1.0);
}`;

/* ------------------------------------------------------------------ game crystal artwork (2D art, made alive) */
const ART_COMMON = /* glsl */ `
uniform sampler2D map;
uniform float uHue, uTime, uBase;
vec3 rgb2hsv(vec3 c){
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y), e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c){ vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
// uHue: hue shift in turns (0 = the artwork's own colours)
// only the stone's own hue family is shifted, so accents (the Titan's gold veins) keep their colour
vec3 hueRot(vec3 c, float a){
  if (abs(a) < 1e-4) return c;
  vec3 h = rgb2hsv(c);
  float dh = abs(fract(h.x - uBase + 0.5) - 0.5);
  float w = 1.0 - smoothstep(0.12, 0.2, dh);
  h.x = fract(h.x + a * w);
  return hsv2rgb(h);
}
vec4 art(vec2 uv){ vec4 c = texture2D(map, uv); c.rgb = hueRot(c.rgb, uHue); return c; }
`;
const ART_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uCrackCol;
uniform float uCrack, uHeat, uDissolve, uSweep;
${NOISE}
${ART_COMMON}
vec2 h2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float cracks(vec2 p){
  vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); vec2 o = h2(i + g);
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return 1.0 - smoothstep(0.0, 0.05, d2 - d1);
}
void main(){
  vec4 c = art(vUv);
  if (c.a < 0.02) discard;
  vec3 col = c.rgb;
  // light sweep gliding across the facets + facet glints
  float band = exp(-pow((vUv.x * 0.8 + vUv.y * 0.6 - uSweep) * 7.0, 2.0));
  float l = dot(col, vec3(0.3, 0.59, 0.11));
  col += vec3(1.0) * band * (0.12 + 0.35 * smoothstep(0.4, 0.9, l));
  col += vec3(1.0) * pow(max(0.0, sin((vUv.x * 40.0 + vUv.y * 23.0) + uTime * 2.0)), 60.0) * smoothstep(0.55, 0.95, l) * 0.6;
  // charging: heats up, pulses, cracks of light spread over the art
  col *= 1.0 + uHeat * 0.18;
  col += uCrackCol * 0.12 * (0.5 + 0.5 * sin(uTime * (8.0 + uHeat * 22.0))) * uHeat;
  float cr = cracks(vUv * 6.0) * step(fbm(vUv * 3.0), uCrack * 1.15);
  col += uCrackCol * cr * 1.4 * uCrack;
  float a = c.a;
  if (uDissolve > 0.0) {
    float th = fbm(vUv * 5.0 + vec2(0.0, -uTime * 0.8)) - uDissolve * 1.25 + 0.12 + (1.0 - vUv.y) * 0.25 * uDissolve;
    if (th < 0.0) discard;
    col += uCrackCol * 1.6 * (1.0 - smoothstep(0.0, 0.05, th));
  }
  gl_FragColor = vec4(col, a);
}`;
const ART_SHARD_VERT = /* glsl */ `
attribute vec3 aCenter, aVel, aAxis;
attribute float aSpin;
uniform float uT, uBurst, uSplit;
varying vec2 vUv; varying float vA; varying float vSplit;
vec3 rot(vec3 v, vec3 k, float a){ return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
void main(){
  vUv = uv;
  float t = max(uT - uBurst, 0.0);
  // split phase: just before the burst the pieces crack apart a little and tilt
  float pre = clamp((uT - (uBurst - uSplit)) / uSplit, 0.0, 1.0);
  vSplit = pre * (1.0 - step(uBurst, uT));
  vec3 out2 = normalize(vec3(aVel.xy, 0.0) + 1e-5);
  vec3 local = rot(position - aCenter, aAxis, aSpin * t + pre * 0.12);
  vec3 p = aCenter + local + out2 * pre * pre * 0.06 * length(aVel.xy) / 3.0 + aVel * (1.0 - exp(-t * 2.8)) / 2.8 + vec3(0.0, -1.4 * t * t, 0.0);
  vA = uT < uBurst - uSplit ? 0.0 : 1.0 - smoothstep(0.55, 1.2, t);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const ART_SHARD_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv; varying float vA; varying float vSplit;
uniform vec3 uCrackCol;
${ART_COMMON}
void main(){
  vec4 c = art(vUv);
  float a = c.a * vA;
  if (a < 0.03) discard;
  gl_FragColor = vec4(c.rgb * (1.25 + vSplit * 0.6) + uCrackCol * (0.25 + vSplit * 0.5), a);
}`;

/* ------------------------------------------------------------------ arena set */
const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uAspect, uIn;
uniform vec3 uA, uB, uGlow;
${NOISE}
void main(){
  vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  float r = length(p - vec2(0.0, 0.02));
  vec3 col = mix(uB * 0.18, vec3(0.006, 0.006, 0.01), smoothstep(0.0, 0.75, r));
  float neb = fbm(p * 3.0 + vec2(uTime * 0.02, 0.0));
  col += uA * 0.16 * smoothstep(0.5, 1.0, neb) * (1.0 - smoothstep(0.1, 0.9, r));
  col += uGlow * 0.22 * exp(-r * r * 10.0);
  // distant stars
  vec2 g = floor(vUv * vec2(260.0 * uAspect, 260.0));
  float st = step(0.996, hash(g)) * (0.5 + 0.5 * sin(uTime * 2.0 + hash(g + 3.1) * 30.0));
  col += vec3(0.8, 0.85, 1.0) * st * 0.5;
  gl_FragColor = vec4(col * uIn, 1.0);
}`;
const FLOOR_VERT = /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FLOOR_FRAG = /* glsl */ `
precision highp float;
varying vec3 vW;
uniform float uTime, uIn, uRad, uShock;
uniform vec3 uGlow, uB;
${NOISE}
void main(){
  vec2 q = vW.xz;
  float r = length(q), ang = atan(q.y, q.x);
  vec3 col = vec3(0.022, 0.022, 0.03);
  // hex tiles
  vec2 h = q * 1.6; h.x += 0.5 * mod(floor(h.y), 2.0);
  vec2 f = abs(fract(h) - 0.5);
  float tile = smoothstep(0.47, 0.5, max(f.x, f.y));
  col += uGlow * tile * 0.2 * exp(-r * 0.1);
  // platform glow + engraved rings, the outer one slowly running
  col += mix(vec3(1.0), uGlow, 0.4) * 0.3 * exp(-pow(r / (uRad * 0.8), 2.0));
  col += uGlow * 1.4 * exp(-pow((r - uRad) * 18.0, 2.0));
  col += uGlow * 0.7 * exp(-pow((r - uRad * 1.3) * 40.0, 2.0)) * step(0.5, fract(ang * 16.0 / 6.2832 + uTime * 0.15));
  col += uGlow * 0.4 * exp(-pow((r - uRad * 2.1) * 25.0, 2.0));
  // radial light lines
  col += uGlow * 0.12 * pow(abs(sin(ang * 12.0)), 80.0) * exp(-abs(r - uRad * 1.7) * 1.2);
  // glossy sheen from the back light
  col += uB * 0.35 * exp(-pow(q.x / 4.0, 2.0)) * smoothstep(-2.0, -14.0, q.y);
  // glossy reflection of the light beam / back ring on the floor
  col += uGlow * 0.28 * exp(-pow(q.x / 2.2, 2.0)) * exp(-abs(q.y + 5.0) * 0.25);
  col += uGlow * 0.2 * exp(-pow((abs(q.x) - 4.5) * 1.5, 2.0)) * smoothstep(-1.0, -10.0, q.y);
  // shockwave racing over the floor at the shatter
  if (uShock > 0.0) { float sr = uShock * 14.0; col += mix(uGlow, vec3(1.0), 0.4) * exp(-pow((r - sr) * 3.0, 2.0)) * exp(-uShock * 2.2) * 2.0; }
  col *= 1.0 - smoothstep(9.0, 22.0, r);
  gl_FragColor = vec4(col * uIn, 1.0);
}`;
const BEAM_VERT = /* glsl */ `varying vec3 vN, vV; varying vec2 vUv; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const BEAM_FRAG = /* glsl */ `
precision highp float;
varying vec3 vN, vV; varying vec2 vUv;
uniform float uTime, uI;
uniform vec3 uGlow;
${NOISE}
void main(){
  float core = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
  float dust = 0.6 + 0.4 * fbm(vec2(vUv.x * 10.0, vUv.y * 3.0 - uTime * 0.35));
  float a = core * dust * smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.85, 1.0, vUv.y)) * uI;
  gl_FragColor = vec4(mix(vec3(1.0, 0.97, 0.92), uGlow, 0.3) * a * 0.35, 1.0);
}`;
const PILLAR_VERT = /* glsl */ `varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const PILLAR_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv; varying vec3 vN;
uniform float uTime, uI;
uniform vec3 uGlow;
void main(){
  float side = abs(vN.x) > 0.5 ? 0.55 : 1.0;
  vec3 c = vec3(0.03, 0.03, 0.04) * side;
  float edge = smoothstep(0.1, 0.0, min(vUv.x, 1.0 - vUv.x));
  float fade = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  float pulse = 0.6 + 0.4 * sin(vUv.y * 30.0 - uTime * 3.0);
  c += uGlow * edge * fade * (0.9 + 0.5 * pulse) * uI * (vN.z > 0.5 ? 1.0 : 0.25);
  gl_FragColor = vec4(c, 1.0);
}`;
const STREAK_VERT = /* glsl */ `
attribute vec3 aVel; attribute vec2 aLife; attribute float aEnd;
uniform float uTime, uStart;
varying float vA;
vec3 at(float tt){ float k = clamp(tt / aLife.y, 0.0, 1.0); return position + aVel * (1.0 - pow(1.0 - k, 3.0)) + vec3(0.0, -1.6 * k * k, 0.0); }
void main(){
  float t = uTime - uStart - aLife.x;
  float k = clamp(t / aLife.y, 0.0, 1.0);
  vec3 p = aEnd > 0.5 ? at(t) : at(max(0.0, t - 0.06 - 0.05 * (1.0 - k)));
  vA = t < 0.0 ? 0.0 : (1.0 - k) * (aEnd > 0.5 ? 1.0 : 0.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const STREAK_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uGlow; varying float vA;
void main(){ gl_FragColor = vec4(mix(uGlow, vec3(1.0, 0.96, 0.88), 0.55) * vA * 2.2, vA); }`;
const RING_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uI, uDash;
uniform vec3 uGlow;
void main(){
  float on = uDash > 0.5 ? step(0.35, fract(vUv.x * uDash + uTime * 0.05)) : 1.0;
  gl_FragColor = vec4(uGlow * 1.6 * on * uI, 1.0);
}`;

/* ------------------------------------------------------------------ overlay: flare, pillar, fog, flash */
const FX_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uFlare, uFog, uPillar, uWhite, uAspect;
uniform vec3 uGlow;
uniform vec2 uCenter, uFloor;
${NOISE}
void main(){
  vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  vec2 c = vec2((uCenter.x - 0.5) * uAspect, uCenter.y - 0.5);
  vec2 d = p - c;
  float streak = exp(-d.y * d.y * 9000.0) * exp(-abs(d.x) * 1.4);
  float wide = exp(-d.y * d.y * 400.0) * exp(-abs(d.x) * 3.0) * 0.35;
  float core = exp(-dot(d, d) * 90.0);
  vec3 colr = (mix(uGlow, vec3(0.7, 0.85, 1.0), 0.5) * (streak + wide) + vec3(1.0) * core * 0.8) * uFlare;
  // light pillar at the shatter
  if (uPillar > 0.002) {
    float w = 0.03 + 0.1 * (1.0 - uPillar);
    float pk = exp(-d.x * d.x / (w * w));
    if (pk > 0.002) colr += mix(vec3(1.0), uGlow, 0.35) * pk * (0.65 + 0.35 * fbm(vec2(d.x * 30.0, p.y * 4.0 - uTime * 6.0))) * uPillar * 0.9;
  }
  float fy = (vUv.y - uFloor.y);
  float band = exp(-fy * fy * 220.0) * uFog;
  if (band > 0.003) colr += mix(uGlow, vec3(0.8), 0.6) * fbm(vec2(p.x * 2.5 - uTime * 0.12, fy * 6.0 + uTime * 0.05)) * band * 0.55;
  colr += vec3(uWhite);
  gl_FragColor = vec4(colr, 1.0);
}`;

/* ------------------------------------------------------------------ particles */
const PART_VERT = /* glsl */ `
attribute vec3 aVel; attribute vec2 aLife;
uniform float uTime, uLand, uScale, uMode;
uniform vec3 uTarget;
varying float vA; varying float vDisc;
void main(){
  vDisc = uMode > 2.5 ? 1.0 : 0.0;
  float t; vec3 p;
  if (uMode > 1.5) {
    // implode: sucked into the crystal until it shatters
    t = uTime - aLife.x;
    float k = clamp(t / aLife.y, 0.0, 1.0);
    p = mix(position, uTarget, k * k);
    vA = (t < 0.0 || k >= 1.0 || uTime > uLand) ? 0.0 : smoothstep(0.0, 0.25, k);
  } else if (uMode > 0.5) {
    t = uTime - uLand - aLife.x;
    float k = clamp(t / aLife.y, 0.0, 1.0);
    p = position + vec3(aVel.xy, 0.0) * (1.0 - pow(1.0 - k, 3.0)) * 3.2 + vec3(0.0, -0.9 * k * k, 0.0);
    vA = t < 0.0 ? 0.0 : (1.0 - k);
  } else if (uMode > 2.5) {
    // out-of-focus bokeh drifting right in front of the lens
    p = position + vec3(sin(uTime * 0.25 + aVel.x * 6.0) * 0.35, sin(uTime * 0.18 + aVel.x * 3.0) * 0.25, 0.0);
    vA = 0.22 * smoothstep(0.0, 0.8, uTime - uLand) * (0.6 + 0.4 * sin(uTime * 0.8 + aVel.x * 10.0));
  } else {
    t = mod(uTime + aLife.x, aLife.y);
    float k = t / aLife.y;
    p = position + vec3(sin(k * 6.0 + aVel.x * 9.0) * 0.25, k * 6.5, 0.0);
    vA = sin(k * 3.14159) * 0.8;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = aVel.z * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const PART_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uGlow; varying float vA; varying float vDisc;
void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d);
  float a = smoothstep(0.5, 0.0, r); a *= a;
  if (vDisc > 0.5) { a = smoothstep(0.5, 0.42, r) * (0.7 + 0.3 * smoothstep(0.3, 0.48, r)); gl_FragColor = vec4(mix(uGlow, vec3(1.0), 0.4) * a * vA, a * vA); return; }
  gl_FragColor = vec4(mix(uGlow, vec3(1.0, 0.95, 0.85), smoothstep(0.25, 0.0, r)) * a * vA, a * vA); }`;

/* ------------------------------------------------------------------ post-processing */
const POST_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const RAYS_FRAG = /* glsl */ `
precision highp float; varying vec2 vUv;
uniform sampler2D tMask; uniform vec2 uLight; uniform float uAspect;
void main(){
  // radial blur of (light disc × not-hero) towards the light: crepuscular rays around the silhouette
  vec2 dir = (uLight - vUv) / 40.0;
  vec2 p = vUv;
  float acc = 0.0, w = 1.0;
  for (int i = 0; i < 40; i++) {
    vec2 q = (p - uLight) * vec2(uAspect, 1.0);
    float disc = exp(-dot(q, q) * 16.0) * 1.6 + exp(-dot(q, q) * 2.2) * 0.35;
    acc += disc * (1.0 - texture2D(tMask, p).a) * w;
    w *= 0.965;
    p += dir;
  }
  gl_FragColor = vec4(vec3(acc / 40.0 * 2.4), 1.0);
}`;
const BRIGHT_FRAG = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tSrc;
void main(){
  // 4-tap box downsample + soft-knee threshold
  vec2 px = 1.0 / vec2(textureSize(tSrc, 0));
  vec3 c = (texture2D(tSrc, vUv + px * vec2(-1, -1)).rgb + texture2D(tSrc, vUv + px * vec2(1, -1)).rgb +
            texture2D(tSrc, vUv + px * vec2(-1, 1)).rgb + texture2D(tSrc, vUv + px * vec2(1, 1)).rgb) * 0.25;
  float l = max(c.r, max(c.g, c.b));
  float k = clamp(l - 0.72, 0.0, 0.5); k = k * k / 0.5;
  float w = max(k, l - 1.22) / max(l, 1e-4);
  gl_FragColor = vec4(c * w, 1.0);
}`;
const BLUR_FRAG = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uDir;
void main(){
  vec2 px = uDir / vec2(textureSize(tSrc, 0));
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227;
  c += (texture2D(tSrc, vUv + px * 1.385).rgb + texture2D(tSrc, vUv - px * 1.385).rgb) * 0.316;
  c += (texture2D(tSrc, vUv + px * 3.231).rgb + texture2D(tSrc, vUv - px * 3.231).rgb) * 0.070;
  gl_FragColor = vec4(c, 1.0);
}`;
const COMP_FRAG = /* glsl */ `
precision highp float; varying vec2 vUv;
uniform sampler2D tScene, tBloomA, tBloomB, tRays;
uniform float uTime, uAb, uBloom, uAspect, uWave, uImpact, uRaysI;
uniform vec2 uWaveC;
uniform vec3 uRayCol;
uniform vec3 uTint;
${NOISE}
void main(){
  // shockwave: a refracting ring racing out from the crystal
  vec2 uv = vUv;
  if (uWave > 0.0) {
    vec2 wd = (uv - uWaveC) * vec2(uAspect, 1.0);
    float wr = length(wd), R = uWave * 1.6;
    float ring = exp(-pow((wr - R) * 14.0, 2.0)) * exp(-uWave * 2.5);
    uv -= normalize(wd + 1e-5) / vec2(uAspect, 1.0) * ring * 0.035;
  }
  vec2 d = uv - 0.5;
  float r2 = dot(d * vec2(uAspect, 1.0), d * vec2(uAspect, 1.0));
  vec2 off = d * (0.004 * r2 + uAb);
  vec3 c;
  vec4 mid = texture2D(tScene, uv);
  c.r = texture2D(tScene, uv + off).r;
  c.g = mid.g;
  c.b = texture2D(tScene, uv - off).b;
  // light shafts streaming from behind the hero's silhouette
  c += texture2D(tRays, uv).rgb * uRayCol * uRaysI;
  vec3 bloom = texture2D(tBloomA, vUv).rgb * 0.9 + texture2D(tBloomB, vUv).rgb * 1.1;
  c += bloom * uBloom;
  // film shoulder: linear below 0.75, compressed smoothly towards 1
  vec3 over = max(c - 0.75, 0.0);
  c = c - over + 0.25 * (1.0 - exp(-over * 4.0));
  // grade: cool shadows, warm highlights, gentle S-curve
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c * vec3(0.9, 0.99, 1.08), c * vec3(1.06, 1.0, 0.92), smoothstep(0.15, 0.75, l));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
  // vignette + grain
  c *= 1.0 - 0.55 * smoothstep(0.25, 0.95, length(d * vec2(uAspect * 0.8, 1.0)));
  c += (hash(vUv * 1700.0 + fract(uTime * 13.0) * 61.0) - 0.5) * 0.035;
  // impact frames: one white frame with the crystal as a black silhouette, then a negative
  if (uImpact > 0.5) {
    float sil = clamp(mid.a, 0.0, 1.0);
    c = uImpact < 1.5 ? vec3(1.0 - sil) : vec3(1.0) - clamp(c * 1.4, 0.0, 1.0);
  }
  gl_FragColor = vec4(max(c, 0.0), 1.0);
}`;

/* ------------------------------------------------------------------ setup */
let shared: THREE.WebGLRenderer | null = null;
function renderer(): THREE.WebGLRenderer | null {
  if (shared) return shared;
  try {
    shared = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
    shared.outputColorSpace = THREE.SRGBColorSpace;
    return shared;
  } catch {
    return null;
  }
}
export function webglAvailable(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/** a GPU-ready bitmap (flipped + decoded off the main thread) or a plain image as fallback */
type Pic = (HTMLImageElement | ImageBitmap) & { ready?: boolean };
/** Decode + flip (+ premultiply) an image into an ImageBitmap so uploading it to the GPU never re-decodes. */
export async function toBitmap(img: HTMLImageElement, premultiply: boolean): Promise<{ pic: Pic; bitmap: boolean }> {
  try {
    if (typeof createImageBitmap === 'function') {
      // from the file's bytes (a Blob) the browser decodes on a worker thread; from an <img> it would
      // decode again on the main thread
      const blob = await fetch(img.currentSrc || img.src).then((r) => (r.ok ? r.blob() : Promise.reject()));
      const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: premultiply ? 'premultiply' : 'none' });
      return { pic: bmp, bitmap: true };
    }
  } catch {
    /* fall back to the element */
  }
  return { pic: img, bitmap: false };
}
interface CrystalArt {
  img: HTMLImageElement;
  alpha: { w: number; h: number; data: Uint8ClampedArray } | null;
  /** dominant hue of the art (0..1), used to colour the extra debris */
  hue: number;
}
const crystalArts: CrystalArt[] = [];
let crystalLoad: Promise<void> | null = null;
/** The game crystal artworks (7★ basic, Titan) + a small alpha map of each for cutting shards. */
export function loadCrystals(srcs: string[]): Promise<void> {
  crystalLoad ??= Promise.all(
    srcs.map((src, i) => {
      const img = new Image();
      img.src = src;
      return img.decode().then(
        () => {
          const cv = document.createElement('canvas');
          cv.width = 48;
          cv.height = 54;
          const ctx = cv.getContext('2d');
          let alpha: CrystalArt['alpha'] = null;
          if (ctx) {
            ctx.drawImage(img, 0, 0, 48, 54);
            alpha = { w: 48, h: 54, data: ctx.getImageData(0, 0, 48, 54).data };
          }
          crystalArts[i] = { img, alpha, hue: /titan/.test(src) ? 0.43 : 0.77 };
        },
        () => {},
      );
    }),
  ).then(() => {});
  return crystalLoad;
}

let warmed = false;
/** materials from the warm-up, kept so their compiled shader programs stay cached */
const warmKeep: THREE.Material[] = [];
/** Compile all reveal shaders ahead of time (three caches programs), so the first reveal never stalls. */
export function warmupRevealGL(crystalSrcs?: string[]) {
  if (warmed || !webglAvailable()) return;
  warmed = true;
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10px;top:-10px;width:8px;height:8px;opacity:0;pointer-events:none';
  document.body.appendChild(host);
  const img = new Image(4, 4);
  const c = document.createElement('canvas');
  c.width = c.height = 4;
  img.src = c.toDataURL();
  // one background at a time, each compiled asynchronously, in idle time — never a frame hitch
  const bgs: RevealBg[] = ['temple', 'colosseum', 'arena', 'vault'];
  const idle = (cb: () => void) => {
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(cb, { timeout: 1500 });
    else setTimeout(cb, 120);
  };
  const next = (i: number) => {
    if (i >= bgs.length) return host.remove();
    idle(() => {
      let stop: (() => void) | null = null;
      stop = playRevealGL(host, img, 'impact', { a: '#800', b: '#222', glow: '#f80' }, false, {
        bg: bgs[i],
        warm: () => {
          stop?.();
          next(i + 1);
        },
      });
      if (!stop) host.remove();
    });
  };
  Promise.all([img.decode(), crystalSrcs ? loadCrystals(crystalSrcs) : Promise.resolve()]).then(
    () => next(0),
    () => host.remove(),
  );
}

export type CrystalIntro = 'shatter' | 'slam' | 'dissolve' | 'surge';
export type CrystalStyle = 'hero' | 'gold' | 'prism' | 'ice' | 'void' | 'original' | 'crimson' | 'emerald';
const STYLES: CrystalStyle[] = ['original', 'original', 'crimson', 'gold', 'emerald', 'ice'];
/** hue rotation (turns) applied to the crystal artwork per style */
/** target hue (0..1) for each colour variant of the crystal artwork; `original` keeps the art as is */
const ART_HUE: Partial<Record<CrystalStyle, number>> = { crimson: 0.985, gold: 0.115, emerald: 0.38, ice: 0.6 };
const BG_INDEX: Record<RevealBg, number> = { studio: 0, comic: 1, energy: 2, vault: 3, arena: 3, temple: 3, colosseum: 3 };
const MODE: Record<RevealId, number> = { impact: 0, portal: 1, doors: 2, depth: 3, scan: 4 };

/** Any CSS colour (hsl with spaces, hex, rgb…) → THREE.Color, parsed by the browser itself. */
let parser: CanvasRenderingContext2D | null = null;
const col = (css: string) => {
  parser ??= document.createElement('canvas').getContext('2d');
  const c = new THREE.Color('#f3c56b');
  if (!parser) return c;
  parser.fillStyle = '#f3c56b';
  parser.fillStyle = css;
  const v = String(parser.fillStyle);
  const m = v.match(/^rgba?\(([^)]+)\)/);
  if (v.startsWith('#')) c.setStyle(v, THREE.SRGBColorSpace);
  else if (m) {
    const [r, g, b] = m[1].split(',').map((x) => parseFloat(x) / 255);
    c.setRGB(r, g, b, THREE.SRGBColorSpace);
  }
  return c;
};

/** Mounts the scene into `host`, returns a disposer. */
export function playRevealGL(
  host: HTMLElement,
  image: HTMLImageElement | { pic: Pic; w: number; h: number; bitmap: boolean } | null,
  variant: RevealId,
  colors: { a: string; b: string; glow: string },
  lowQuality: boolean,
  opts: { intro?: CrystalIntro; style?: CrystalStyle; bg?: RevealBg; warm?: () => void } = {},
): (() => void) | null {
  const intro: CrystalIntro = opts.intro ?? 'shatter',
    style: CrystalStyle =
      opts.style ??
      (import.meta.env.DEV ? (window as unknown as { __crysStyle?: CrystalStyle }).__crysStyle : undefined) ??
      STYLES[Math.floor(Math.random() * STYLES.length)];
  const r = renderer();
  if (!r) return null;
  const w = host.clientWidth,
    h = host.clientHeight,
    aspect = w / h;
  r.setPixelRatio(Math.min(lowQuality ? 1.25 : 2, window.devicePixelRatio || 1));
  r.setSize(w, h, false);
  r.domElement.className = 'rfx-gl';
  host.appendChild(r.domElement);

  // `scene` goes through bloom/grade; `heroScene` is drawn on top untouched, pixel-exact like the card
  const scene = new THREE.Scene(),
    heroScene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(35, aspect, 0.1, 100);
  camera.position.set(0, 0, 10);
  const tame = (c: THREE.Color, l: number, minS: number) => {
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    if (hsl.s < 0.15) return new THREE.Color().setHSL(0.11, 0.85, l);
    return new THREE.Color().setHSL(hsl.h, Math.max(minS, hsl.s), l);
  };
  const glow = tame(col(colors.glow), 0.55, 0.75),
    A = tame(col(colors.a), 0.35, 0.6),
    B = tame(col(colors.b), 0.22, 0.5);

  const onLocation = (opts.bg ?? getRevealBg()) === 'temple' || (opts.bg ?? getRevealBg()) === 'colosseum';
  const visH = 2 * 10 * Math.tan(THREE.MathUtils.degToRad(17.5)),
    visW = visH * aspect,
    imgAspect = image ? ('pic' in image ? image.w / image.h : image.naturalWidth / image.naturalHeight || 0.75) : 0.75,
    // as big as the screen allows (bigger still on the temple / colosseum locations),
    // but never wider than 94% of the width
    heroH = Math.min(visH * (onLocation ? 0.87 : 0.8), (visW * 0.94) / imgAspect),
    heroW = heroH * imgAspect,
    pad = 1.3,
    heroX = 0,
    feetY = -visH / 2 + visH * (onLocation ? 0.06 : 0.095),
    heroY = feetY + heroH / 2,
    burstT = CRYSTAL_S,
    SPLIT = 0.16,
    start = burstT,
    land = burstT + LAND_S[variant];

  // background (oversized so the orbiting camera never sees its edge)
  const BGS = 1.35,
    bgDist = 10,
    bgH = 2 * (10 + bgDist) * Math.tan(THREE.MathUtils.degToRad(17.5)) * BGS;
  const bgMat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: BG_FRAG,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uIn: { value: 0 },
      uRing: { value: 0 },
      uAspect: { value: aspect },
      uA: { value: A },
      uB: { value: B },
      uGlow: { value: glow },
      uCenter: { value: new THREE.Vector2(0.5 + heroX / (visH * aspect) / BGS, 0.5 + (heroY + heroH * 0.1) / visH / BGS) },
      uFloorY: { value: 0.5 + feetY / visH / BGS },
      uBg: { value: BG_INDEX[opts.bg ?? getRevealBg()] },
    },
  });
  const bgId = opts.bg ?? getRevealBg(),
    arena = bgId === 'arena';
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: SKY_FRAG,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uIn: { value: 0 }, uRing: { value: 0 }, uAspect: { value: aspect }, uA: { value: A }, uB: { value: B }, uGlow: { value: glow } },
  });
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(bgH * aspect, bgH), arena ? skyMat : bgMat);
  const bgU = (arena ? skyMat : bgMat).uniforms;
  bg.position.z = -bgDist;
  const setId = bgId === 'temple' || bgId === 'colosseum' ? bgId : null;
  if (!setId) scene.add(bg);

  // hero: subdivided plane, displaced by its own blurred silhouette
  let texture: THREE.Texture | null = null;
  if (image) {
    const isBmp = 'pic' in image && image.bitmap;
    texture = new THREE.Texture(('pic' in image ? image.pic : image) as THREE.Texture['image']);
    texture.colorSpace = THREE.NoColorSpace;
    // a bitmap comes flipped and premultiplied already; a plain image is converted on upload
    texture.flipY = !isBmp;
    texture.premultiplyAlpha = !isBmp;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
  }
  const heroMat = new THREE.ShaderMaterial({
    vertexShader: HERO_VERT,
    fragmentShader: HERO_FRAG,
    transparent: true,
    depthWrite: false,
    uniforms: {
      map: { value: texture },
      uProg: { value: 0 },
      uTime: { value: 0 },
      uMode: { value: MODE[variant] },
      uAb: { value: 0 },
      uReflect: { value: 0 },
      uLight: { value: 2.2 },
      uRelief: { value: 0 },
      uAura: { value: 0 },
      uLit: { value: 1 },
      uRim: { value: 0 },
      uGround: { value: 0 },
      uRimL: { value: new THREE.Color(1, 0.55, 0.24) },
      uRimR: { value: new THREE.Color(1, 0.55, 0.24) },
      uRimT: { value: new THREE.Color(0.55, 0.68, 1) },
      uFlash: { value: 0 },
      uPad: { value: pad },
      uGlow: { value: glow },
    },
  });
  const heroGeo = new THREE.PlaneGeometry(heroW * pad, heroH * pad);
  heroMat.premultipliedAlpha = true;
  const hero = new THREE.Mesh(heroGeo, heroMat);
  hero.position.set(heroX, heroY, 0);
  hero.visible = false;
  if (image) heroScene.add(hero);
  const reflMat = heroMat.clone();
  reflMat.uniforms.map.value = texture;
  reflMat.uniforms.uGlow.value = glow;
  reflMat.uniforms.uReflect.value = 1;
  reflMat.uniforms.uRelief.value = 0;
  reflMat.uniforms.uAura.value = 0;
  const refl = new THREE.Mesh(heroGeo, reflMat);
  refl.scale.y = -1;
  refl.position.set(heroX, 2 * feetY - heroY, -0.01);
  refl.visible = false;
  if (image && !lowQuality) heroScene.add(refl);

  // ---------------------------------------------------------------- crystal look
  const CRYS_COL: Record<CrystalStyle, THREE.Color> = {
    hero: glow,
    gold: new THREE.Color().setHSL(0.11, 0.9, 0.55),
    prism: new THREE.Color(1, 1, 1),
    ice: new THREE.Color().setHSL(0.53, 0.85, 0.62),
    void: new THREE.Color().setHSL(0.76, 0.9, 0.5),
    original: new THREE.Color().setHSL(0.78, 0.7, 0.6),
    crimson: new THREE.Color().setHSL(0.98, 0.85, 0.55),
    emerald: new THREE.Color().setHSL(0.38, 0.8, 0.5),
  };
  const crysColor = CRYS_COL[style],
    crackCol =
      style === 'void'
        ? new THREE.Color().setHSL(0.8, 1, 0.7)
        : style === 'prism'
          ? new THREE.Color(1, 1, 1)
          : crysColor.clone().lerp(new THREE.Color(1, 1, 1), 0.55);
  const crysMat = new THREE.ShaderMaterial({
    vertexShader: CRYS_VERT,
    fragmentShader: CRYS_FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: crysColor },
      uCrackCol: { value: crackCol },
      uCrack: { value: 0 },
      uHeat: { value: 0 },
      uTime: { value: 0 },
      uDissolve: { value: 0 },
      uStyle: { value: style === 'prism' ? 1 : style === 'void' ? 3 : 0 },
      uGain: { value: 1 },
    },
  });

  // ---------------------------------------------------------------- 3D crystal cluster (centred)
  const crysH = Math.min(visH * 0.38, visW * 0.5),
    crysPos = new THREE.Vector3(0, Math.max(heroY, feetY + crysH * 0.8), 0.6);
  const prismGeo = (rad: number, len: number) => {
    const g = new THREE.LatheGeometry(
      [new THREE.Vector2(0, -len * 0.16), new THREE.Vector2(rad, 0), new THREE.Vector2(rad * 0.9, len * 0.74), new THREE.Vector2(0, len)],
      6,
    ).toNonIndexed();
    g.computeVertexNormals(); // non-indexed → flat facets
    return g;
  };
  const crystal = new THREE.Group();
  crystal.position.copy(crysPos);
  scene.add(crystal);
  interface Piece {
    mesh: THREE.Mesh;
    p0: THREE.Vector3;
    r0: THREE.Euler;
    vel: THREE.Vector3;
    spin: THREE.Vector3;
  }
  const pieces: Piece[] = [];
  const addPiece = (rad: number, len: number, a: number, tilt: number, off: number) => {
    const m = new THREE.Mesh(prismGeo(rad * crysH, len * crysH), crysMat);
    m.position.set(Math.cos(a) * off * crysH, -0.42 * crysH, Math.sin(a) * off * crysH);
    m.rotation.set(Math.sin(a) * tilt, a * 0.3, -Math.cos(a) * tilt);
    crystal.add(m);
    const out = new THREE.Vector3(Math.cos(a), 0.6, Math.sin(a) * 0.6).normalize();
    pieces.push({
      mesh: m,
      p0: m.position.clone(),
      r0: m.rotation.clone(),
      vel: out.multiplyScalar(crysH * (1.6 + Math.random() * 1.6)),
      spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(10),
    });
  };
  addPiece(0.17, 1.0, Math.PI / 2, 0, 0);
  const ringCount = lowQuality ? 6 : 9;
  for (let i = 0; i < ringCount; i++) {
    const a = (i / ringCount) * Math.PI * 2 + Math.random() * 0.4;
    addPiece(0.07 + Math.random() * 0.06, 0.42 + Math.random() * 0.36, a, 0.32 + Math.random() * 0.32, 0.07);
  }
  pieces[0].vel.set(0, crysH * 2.4, crysH * 0.6);

  // the game crystal artwork (7★ / Titan) — used whenever it is loaded; the prism cluster is the fallback
  const artPick = crystalArts.filter(Boolean),
    forcedArt = import.meta.env.DEV ? (window as unknown as { __forceArt?: number }).__forceArt : undefined,
    art = artPick.length ? (forcedArt !== undefined ? (artPick[forcedArt] ?? artPick[0]) : Math.random() < 0.35 && artPick[1] ? artPick[1] : artPick[0]) : null;
  let artMat: THREE.ShaderMaterial | null = null,
    artShardMat: THREE.ShaderMaterial | null = null,
    artTex: THREE.Texture | null = null;
  const target = ART_HUE[style];
  const hueTurn = art && target !== undefined ? target - art.hue : 0;
  if (art) {
    // debris and cracks follow the art's own colour
    const artHue = (art.hue + hueTurn + 1) % 1;
    crysColor.setHSL(artHue, 0.75, 0.55);
    crackCol.setHSL(artHue, 0.9, 0.82);
    artTex = new THREE.Texture(art.img);
    artTex.colorSpace = THREE.NoColorSpace;
    artTex.generateMipmaps = true;
    artTex.minFilter = THREE.LinearMipmapLinearFilter;
    artTex.anisotropy = 4;
    artTex.needsUpdate = true;
    const aw = crysH * 1.12 * (art.img.naturalWidth / art.img.naturalHeight),
      ah = crysH * 1.12;
    artMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: ART_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        map: { value: artTex },
        uHue: { value: hueTurn },
        uBase: { value: art.hue },
        uTime: { value: 0 },
        uCrackCol: { value: crackCol },
        uCrack: { value: 0 },
        uHeat: { value: 0 },
        uDissolve: { value: 0 },
        uSweep: { value: -1 },
      },
    });
    for (const pc of pieces) pc.mesh.visible = false;
    const artMesh = new THREE.Mesh(new THREE.PlaneGeometry(aw, ah), artMat);
    artMesh.position.y = 0.06 * crysH;
    crystal.add(artMesh);
    // shards cut from the artwork along a jittered triangle grid (only where the art is opaque)
    const gx = lowQuality ? 8 : 13,
      gy = lowQuality ? 9 : 16,
      pts: [number, number][][] = [];
    for (let j = 0; j <= gy; j++) {
      pts[j] = [];
      for (let i = 0; i <= gx; i++)
        pts[j][i] = [(i + (i > 0 && i < gx ? (Math.random() - 0.5) * 0.7 : 0)) / gx, (j + (j > 0 && j < gy ? (Math.random() - 0.5) * 0.7 : 0)) / gy];
    }
    const P: number[] = [],
      U: number[] = [],
      C: number[] = [],
      V: number[] = [],
      X: number[] = [],
      S: number[] = [];
    const opaque = (u: number, v: number) => {
      const am = art.alpha;
      if (!am) return true;
      const x = Math.min(am.w - 1, Math.max(0, Math.floor(u * am.w))),
        y = Math.min(am.h - 1, Math.max(0, Math.floor((1 - v) * am.h)));
      return am.data[(y * am.w + x) * 4 + 3] > 60;
    };
    const cy = crysPos.y + artMesh.position.y;
    const toW = (q: [number, number]) => [crysPos.x + (q[0] - 0.5) * aw, cy + (q[1] - 0.5) * ah, crysPos.z + 0.01];
    const tri = (a: [number, number], b: [number, number], c: [number, number]) => {
      const cu = (a[0] + b[0] + c[0]) / 3,
        cv = (a[1] + b[1] + c[1]) / 3;
      if (!opaque(cu, cv)) return;
      const cw = toW([cu, cv]),
        dx = cw[0] - crysPos.x,
        dy = cw[1] - cy,
        len = Math.hypot(dx, dy) || 1,
        sp = crysH * (2.8 + Math.random() * 3.4),
        vel = [(dx / len) * sp, (dy / len) * sp * 0.8 + crysH * 1.2, crysH * (0.4 + Math.random() * 2.2)];
      const ax = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        spin = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 8);
      for (const q of [a, b, c]) {
        P.push(...toW(q));
        U.push(q[0], q[1]);
        C.push(...cw);
        V.push(...vel);
        X.push(ax.x, ax.y, ax.z);
        S.push(spin);
      }
    };
    for (let j = 0; j < gy; j++)
      for (let i = 0; i < gx; i++) {
        tri(pts[j][i], pts[j][i + 1], pts[j + 1][i + 1]);
        tri(pts[j][i], pts[j + 1][i + 1], pts[j + 1][i]);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setAttribute('aCenter', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('aVel', new THREE.Float32BufferAttribute(V, 3));
    g.setAttribute('aAxis', new THREE.Float32BufferAttribute(X, 3));
    g.setAttribute('aSpin', new THREE.Float32BufferAttribute(S, 1));
    artShardMat = new THREE.ShaderMaterial({
      vertexShader: ART_SHARD_VERT,
      fragmentShader: ART_SHARD_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { map: { value: artTex }, uHue: { value: hueTurn }, uBase: { value: art.hue }, uTime: { value: 0 }, uT: { value: 0 }, uBurst: { value: burstT }, uSplit: { value: SPLIT }, uCrackCol: { value: crackCol } },
    });
    const shardMesh = new THREE.Mesh(g, artShardMat);
    shardMesh.frustumCulled = false;
    shardMesh.visible = true; // every opening ends by cracking apart and exploding
    scene.add(shardMesh);
  }

  // burst chunks (instanced tetrahedra)
  const CHUNKS = lowQuality ? 40 : 96,
    chunkGeo = new THREE.TetrahedronGeometry(1).toNonIndexed();
  chunkGeo.computeVertexNormals();
  const chunks = new THREE.InstancedMesh(chunkGeo, crysMat, CHUNKS);
  chunks.frustumCulled = false;
  chunks.visible = false;
  const chunkData = Array.from({ length: CHUNKS }, () => {
    const a = Math.random() * Math.PI * 2,
      e = (Math.random() - 0.3) * 1.2;
    return {
      v: new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e) + 0.4, Math.sin(a) * Math.cos(e) * 0.7).multiplyScalar(crysH * (1.2 + Math.random() * 2.4)),
      s: crysH * (0.025 + Math.random() * 0.05),
      ax: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
      w: 4 + Math.random() * 10,
    };
  });
  const tmpM = new THREE.Matrix4(),
    tmpQ = new THREE.Quaternion(),
    tmpS = new THREE.Vector3(),
    tmpP = new THREE.Vector3();
  scene.add(chunks);

  // ---------------------------------------------------------------- 3D battle sets (temple / colosseum)
  const battleSet = setId ? buildSet(setId, scene, { visH, visW, feetY, heroY, heroH, glow, lowQuality }) : null;

  // ---------------------------------------------------------------- arena set (real 3D: floor, platform, rings, light beam, debris)
  const R = Math.max(heroW * 0.55, crysH * 0.9);
  let floorMat: THREE.ShaderMaterial | null = null,
    beamMat: THREE.ShaderMaterial | null = null,
    ring2: THREE.Mesh | null = null,
    debris: THREE.InstancedMesh | null = null;
  const ringMats: THREE.ShaderMaterial[] = [];
  const pillarMats: THREE.ShaderMaterial[] = [];
  const debrisData: { p: THREE.Vector3; ax: THREE.Vector3; w: number; s: number; ph: number }[] = [];
  if (arena) {
    floorMat = new THREE.ShaderMaterial({
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uIn: { value: 0 }, uRad: { value: R }, uShock: { value: 0 }, uGlow: { value: glow }, uB: { value: B } },
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = feetY - 0.16;
    scene.add(floor);
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 1.05, 0.16, 72), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.03, 0.03, 0.04) }));
    plat.position.y = feetY - 0.08;
    scene.add(plat);
    const mkRing = (rad: number, tube: number, dash: number) => {
      const m = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: RING_FRAG,
        uniforms: { uTime: { value: 0 }, uI: { value: 0 }, uDash: { value: dash }, uGlow: { value: glow } },
      });
      ringMats.push(m);
      const mesh = new THREE.Mesh(new THREE.TorusGeometry(rad, tube, 8, 220), m);
      mesh.position.set(0, heroY + heroH * 0.06, -7);
      scene.add(mesh);
      return mesh;
    };
    const ringR = visH * 0.62;
    mkRing(ringR, 0.03, 0);
    ring2 = mkRing(ringR * 1.1, 0.02, 30);
    mkRing(ringR * 0.84, 0.012, 0);
    beamMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uI: { value: 0 }, uGlow: { value: glow } },
    });
    const beamH = visH * 1.4;
    const beam = new THREE.Mesh(new THREE.ConeGeometry(R * 1.15, beamH, 48, 1, true), beamMat);
    beam.position.set(0, feetY + beamH / 2, -0.3);
    scene.add(beam);
    // architecture: glowing monoliths receding on both sides
    for (const sx of [-1, 1])
      for (let i = 0; i < 3; i++) {
        const pm = new THREE.ShaderMaterial({ vertexShader: PILLAR_VERT, fragmentShader: PILLAR_FRAG, uniforms: { uTime: { value: 0 }, uI: { value: 0 }, uGlow: { value: glow } } });
        pillarMats.push(pm);
        const pil = new THREE.Mesh(new THREE.BoxGeometry(0.7, visH * 2.4, 0.7), pm);
        pil.position.set(sx * (visW * 0.5 + 1.2 + i * 2.6), feetY + visH * 1.2 - 0.16, -3 - i * 5);
        scene.add(pil);
      }
    // floating crystal debris far behind the hero
    const N = lowQuality ? 14 : 34;
    const dMat = crysMat.clone();
    dMat.uniforms.uGain.value = 0.55;
    dMat.uniforms.uColor.value = crysColor;
    dMat.uniforms.uCrackCol.value = crackCol;
    const dGeo = new THREE.OctahedronGeometry(1).toNonIndexed();
    dGeo.computeVertexNormals();
    debris = new THREE.InstancedMesh(dGeo, dMat, N);
    debris.frustumCulled = false;
    for (let i = 0; i < N; i++)
      debrisData.push({
        p: new THREE.Vector3((Math.random() - 0.5) * 22, feetY + 0.6 + Math.random() * visH * 1.1, -4 - Math.random() * 12),
        ax: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        w: 0.2 + Math.random() * 0.6,
        s: 0.06 + Math.random() * 0.18,
        ph: Math.random() * 6.28,
      });
    scene.add(debris);
  }

  // overlay: flare, pillar, fog, flash
  const fxDist = 0.6,
    fxH = 2 * (10 - fxDist) * Math.tan(THREE.MathUtils.degToRad(17.5)) * 1.3,
    fxMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FX_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uFlare: { value: 0 },
        uFog: { value: 0 },
        uPillar: { value: 0 },
        uWhite: { value: 0 },
        uGlow: { value: glow },
        uAspect: { value: aspect },
        uCenter: { value: new THREE.Vector2(0.5 + heroX / (fxH * aspect), 0.5 + (heroY + heroH * 0.12) / fxH) },
        uFloor: { value: new THREE.Vector2(0, 0.5 + feetY / fxH + 0.01) },
      },
    });
  const fx = new THREE.Mesh(new THREE.PlaneGeometry(fxH * aspect, fxH), fxMat);
  fx.position.z = fxDist;
  scene.add(fx); // low-res layer, bloomed

  // particles
  const makePoints = (n: number, mode: 0 | 1 | 2 | 3) => {
    const pos = new Float32Array(n * 3),
      vel = new Float32Array(n * 3),
      life = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      if (mode === 1) {
        const a = Math.random() * Math.PI * 2,
          s = 0.5 + Math.random();
        pos.set([heroX, heroY + heroH * 0.12, 0.5], i * 3);
        vel.set([Math.cos(a) * s * 1.4, Math.sin(a) * s * 1.1 + 0.3, 10 + Math.random() * 22], i * 3);
        life.set([Math.random() * 0.12, 0.9 + Math.random() * 1.1], i * 2);
      } else if (mode === 2) {
        const a = Math.random() * Math.PI * 2,
          rr = 2.2 + Math.random() * 3;
        pos.set([crysPos.x + Math.cos(a) * rr, crysPos.y + Math.sin(a) * rr * 0.8, crysPos.z + (Math.random() - 0.5) * 3], i * 3);
        vel.set([0, 0, 8 + Math.random() * 16], i * 3);
        life.set([Math.random() * (burstT - 0.5), 0.45 + Math.random() * 0.4], i * 2);
      } else if (mode === 3) {
        pos.set([(Math.random() - 0.5) * 3.2, (Math.random() - 0.5) * 1.8, 6.2 + Math.random() * 1.4], i * 3);
        vel.set([Math.random(), 0, 30 + Math.random() * 50], i * 3);
      } else {
        pos.set([(Math.random() - 0.5) * visH * aspect * 1.2, -visH * 0.6, (Math.random() - 0.5) * 8], i * 3);
        vel.set([Math.random(), 0, 6 + Math.random() * 14], i * 3);
        life.set([Math.random() * 8, 5 + Math.random() * 4], i * 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    g.setAttribute('aLife', new THREE.BufferAttribute(life, 2));
    const m = new THREE.ShaderMaterial({
      vertexShader: PART_VERT,
      fragmentShader: PART_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uLand: { value: mode === 2 || mode === 3 ? burstT : land },
        uScale: { value: h * 0.012 * r.getPixelRatio() },
        uMode: { value: mode },
        uTarget: { value: crysPos },
        uGlow: { value: glow },
      },
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    scene.add(pts);
    return m;
  };
  const partMats = [
    makePoints(lowQuality ? 60 : 160, 0),
    makePoints(lowQuality ? 40 : 90, 1),
    makePoints(lowQuality ? 60 : 140, 2),
    makePoints(lowQuality ? 0 : 14, 3),
  ];

  // motion-blurred spark streaks: one burst from the crystal, one when the hero lands
  const streakMats: THREE.ShaderMaterial[] = [];
  const makeStreaks = (n: number, origin: THREE.Vector3, startT: number, power: number) => {
    const pos: number[] = [],
      vel: number[] = [],
      life: number[] = [],
      end: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        e = (Math.random() - 0.25) * 1.3,
        sp = power * (0.5 + Math.random()),
        v = [Math.cos(a) * Math.cos(e) * sp, (Math.sin(e) + 0.25) * sp, Math.sin(a) * Math.cos(e) * sp * 0.6],
        l = [Math.random() * 0.08, 0.6 + Math.random() * 0.8];
      for (const en of [0, 1]) {
        pos.push(origin.x, origin.y, origin.z);
        vel.push(...v);
        life.push(...l);
        end.push(en);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aVel', new THREE.Float32BufferAttribute(vel, 3));
    g.setAttribute('aLife', new THREE.Float32BufferAttribute(life, 2));
    g.setAttribute('aEnd', new THREE.Float32BufferAttribute(end, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: STREAK_VERT,
      fragmentShader: STREAK_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uStart: { value: startT }, uGlow: { value: glow } },
    });
    streakMats.push(m);
    const ls = new THREE.LineSegments(g, m);
    ls.frustumCulled = false;
    scene.add(ls);
  };
  makeStreaks(lowQuality ? 90 : 240, crysPos, burstT, crysH * 2.6);
  makeStreaks(lowQuality ? 50 : 120, new THREE.Vector3(0, feetY + heroH * 0.35, 0.8), land, heroH * 0.9);

  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (m && m.blending === THREE.AdditiveBlending) {
      m.blending = THREE.CustomBlending;
      m.blendEquation = THREE.AddEquation;
      m.blendSrc = THREE.SrcAlphaFactor;
      m.blendDst = THREE.OneFactor;
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneFactor;
    }
  });

  // post chain: scene (HDR) → bright/downsample ¼ → blur → ⅛ → blur → composite to screen
  const pr = r.getPixelRatio(),
    W = Math.max(2, Math.round(w * pr * (lowQuality ? 0.5 : 0.65))),
    H = Math.max(2, Math.round(h * pr * (lowQuality ? 0.5 : 0.65))),
    rtOpts = { type: THREE.HalfFloatType, depthBuffer: false, colorSpace: THREE.NoColorSpace } as const;
  const rtScene = new THREE.WebGLRenderTarget(W, H, { ...rtOpts, depthBuffer: true }),
    q4 = [new THREE.WebGLRenderTarget(W >> 2, H >> 2, rtOpts), new THREE.WebGLRenderTarget(W >> 2, H >> 2, rtOpts)],
    q8 = [new THREE.WebGLRenderTarget(W >> 3, H >> 3, rtOpts), new THREE.WebGLRenderTarget(W >> 3, H >> 3, rtOpts)];
  const rtMask = new THREE.WebGLRenderTarget(W >> 2, H >> 2, { depthBuffer: false }),
    rtRays = new THREE.WebGLRenderTarget(W >> 2, H >> 2, rtOpts);
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    postScene = new THREE.Scene(),
    quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  postScene.add(quad);
  const mk = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({ vertexShader: POST_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  const brightMat = mk(BRIGHT_FRAG, { tSrc: { value: null } }),
    blurMat = mk(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2(1, 0) } }),
    compMat = mk(COMP_FRAG, {
      tScene: { value: rtScene.texture },
      tBloomA: { value: q4[0].texture },
      tBloomB: { value: lowQuality ? q4[0].texture : q8[0].texture },
      uTime: { value: 0 },
      uAb: { value: 0 },
      uBloom: { value: lowQuality ? 0.3 : 0.7 },
      uAspect: { value: aspect },
      tRays: { value: rtRays.texture },
      uRaysI: { value: 0 },
      uRayCol: { value: glow.clone().lerp(new THREE.Color(1, 1, 1), 0.45) },
      uWave: { value: 0 },
      uWaveC: { value: new THREE.Vector2(0.5, 0.5) },
      uImpact: { value: 0 },
    });
  const raysMat = mk(RAYS_FRAG, { tMask: { value: rtMask.texture }, uLight: { value: new THREE.Vector2(0.5, 0.6) }, uAspect: { value: aspect } });
  const maskScene = new THREE.Scene();
  const pass = (m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
    quad.material = m;
    r.setRenderTarget(target);
    r.render(postScene, postCam);
  };
  const blur = (pair: THREE.WebGLRenderTarget[]) => {
    blurMat.uniforms.tSrc.value = pair[0].texture;
    blurMat.uniforms.uDir.value.set(1, 0);
    pass(blurMat, pair[1]);
    blurMat.uniforms.tSrc.value = pair[1].texture;
    blurMat.uniforms.uDir.value.set(0, 1);
    pass(blurMat, pair[0]);
  };
  const renderFrame = (t: number, ab: number) => {
    battleSet?.prerender(r, camera);
    r.setRenderTarget(rtScene);
    r.setClearColor(0x000000, 0);
    r.render(scene, camera);
    r.setClearColor(0x000000, 1);
    brightMat.uniforms.tSrc.value = rtScene.texture;
    pass(brightMat, q4[0]);
    blur(q4);
    if (!degraded) {
      blurMat.uniforms.tSrc.value = q4[0].texture;
      blurMat.uniforms.uDir.value.set(0.5, 0.5);
      pass(blurMat, q8[0]);
      blur(q8);
    }
    // hero silhouette → low-res mask → light shafts (only while they are visible)
    if (compMat.uniforms.uRaysI.value > 0.002 && hero.visible) {
      maskScene.add(hero);
      r.setRenderTarget(rtMask);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(maskScene, heroCam);
      r.setClearColor(0x000000, 1);
      heroScene.add(hero);
      pass(raysMat, rtRays);
    }
    compMat.uniforms.uTime.value = t;
    compMat.uniforms.uAb.value = ab;
    pass(compMat, null);
    r.autoClear = false;
    r.render(heroScene, heroCam);
    r.autoClear = true;
  };

  // the hero's own camera: where the scene camera comes to rest, and it never moves
  const heroCam = new THREE.PerspectiveCamera(35, aspect, 0.1, 100);
  heroCam.position.set(0, 0, 10.4 - land * 0.25);
  heroCam.updateProjectionMatrix();
  // adaptive quality: if frames run slow, drop the background resolution and the second bloom level once
  let slowFrames = 0,
    degraded = lowQuality,
    lastNow = 0;
  const degrade = () => {
    degraded = true;
    const s2 = 0.5;
    rtScene.setSize(Math.max(2, Math.round(w * pr * s2)), Math.max(2, Math.round(h * pr * s2)));
    q4.forEach((x) => x.setSize(Math.max(1, Math.round((w * pr * s2) / 4)), Math.max(1, Math.round((h * pr * s2) / 4))));
    compMat.uniforms.tBloomB.value = q4[0].texture;
    compMat.uniforms.uBloom.value = 0.3;
  };

  const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  let raf = 0,
    t0 = 0,
    slamHit = 0;
  const frame = (now: number) => {
    if (!t0) t0 = now;
    if (lastNow) {
      // adaptive quality in two steps: 1) lighter background + bloom, 2) lower output resolution
      slowFrames = now - lastNow > 21 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      if (slowFrames > 10 && !degraded) {
        degrade();
        slowFrames = 0;
      } else if (slowFrames > 10 && degraded && r.getPixelRatio() > 1.25) {
        r.setPixelRatio(1.25);
        r.setSize(w, h, false);
        slowFrames = 0;
      }
    }
    lastNow = now;
    const dbg = import.meta.env.DEV ? (window as unknown as { __revealT?: number }).__revealT : undefined;
    const rt = dbg ?? (now - t0) / 1000;
    // bullet time: the scene clock slows to ~⅓ just after the shatter, then catches up (REVEAL_LAG total)
    const sw = Math.min(1, Math.max(0, (rt - burstT) / 0.3));
    const t = rt - REVEAL_LAG * sw * sw * (3 - 2 * sw);
    const prog = ease((t - start) / Math.max(0.01, land - start));
    bgU.uTime.value = t;
    bgU.uIn.value = 0.35 + 0.65 * ease((t - burstT + 0.1) / 0.4);
    bgU.uRing.value = variant === 'portal' ? Math.min(1, Math.max(0, t - burstT) / 2.6) : 0;

    // crystal phase — 3D cluster, four different openings
    const charge = Math.min(1, t / burstT),
      sinceB = t - burstT;
    {
      const appear = ease(t / 0.45),
        shakeK = Math.max(0, (t - burstT * 0.3) / (burstT * 0.7)),
        sh = shakeK * shakeK * crysH * 0.03;
      let y = crysPos.y + Math.sin(t * 2.0) * crysH * 0.025,
        sc = (0.75 + 0.25 * appear) * (1 + shakeK * shakeK * 0.05),
        sy = 1;
      slamHit = 0;
      crysMat.uniforms.uCrack.value = Math.max(0, (charge - 0.3) / 0.7);
      crysMat.uniforms.uDissolve.value = 0;
      if (intro === 'slam') {
        const tHit = burstT * 0.34;
        const fall = Math.min(1, t / tHit);
        y = crysPos.y + visH * (1 - fall * fall);
        slamHit = Math.max(0, 1 - Math.abs(t - tHit) / 0.15);
        const sq = t > tHit ? Math.exp(-(t - tHit) * 10) * Math.cos((t - tHit) * 32) * 0.12 : 0;
        sc = 1;
        sy = 1 - sq;
        crysMat.uniforms.uCrack.value = Math.max(0, (t - tHit) / (burstT - tHit));
      } else if (intro === 'dissolve') {
        crysMat.uniforms.uCrack.value = 0;
        crysMat.uniforms.uDissolve.value = Math.max(0, (t - burstT * 0.35) / (burstT * 0.65));
      } else if (intro === 'surge') {
        // swells with energy, then implodes into a point
        y = crysPos.y + ease(t / burstT) * crysH * 0.15;
        const swell = ease((t - 0.3) / (burstT - 0.55)),
          collapse = ease((t - (burstT - 0.22)) / 0.22);
        void collapse;
        sc = (0.75 + 0.25 * appear) * (1 + swell * 0.2);
        crysMat.uniforms.uCrack.value = swell * 0.6;
      }
      crystal.position.set(crysPos.x + (Math.random() - 0.5) * sh, y + (Math.random() - 0.5) * sh, crysPos.z);
      if (artMat) crystal.rotation.set(Math.sin(t * 1.3) * 0.06, Math.sin(t * 0.9) * 0.1, (Math.random() - 0.5) * sh * 0.4);
      else crystal.rotation.set(0.12 + Math.sin(t * 0.9) * 0.05, Math.sin(t * 0.7) * 0.18, (Math.random() - 0.5) * sh * 0.4);
      const inhale = ease((t - (burstT - 0.2)) / 0.2) * (sinceB < 0 ? 1 : 0);
      sc *= 1 - 0.14 * inhale;
      crystal.scale.set(sc, sc * sy, sc);
      crysMat.uniforms.uHeat.value = charge * charge;
      crysMat.uniforms.uTime.value = t;
      if (artMat) {
        const au = artMat.uniforms;
        au.uTime.value = t;
        au.uHeat.value = charge * charge;
        au.uCrack.value = crysMat.uniforms.uCrack.value;
        au.uDissolve.value = crysMat.uniforms.uDissolve.value;
        au.uSweep.value = -0.4 + ((t * 1.6) % 2.4);
      }
      if (artShardMat) {
        artShardMat.uniforms.uT.value = t;
        artShardMat.uniforms.uTime.value = t;
      }
      // fracture: the prisms break off and fly apart in 3D, shrinking away
      const breaks = intro === 'shatter' || intro === 'slam';
      for (const pc of pieces) {
        if (sinceB > 0 && breaks) {
          const k = sinceB,
            drag = (1 - Math.exp(-k * 2.4)) / 2.4;
          pc.mesh.position.set(pc.p0.x + pc.vel.x * drag, pc.p0.y + pc.vel.y * drag - 2.2 * k * k, pc.p0.z + pc.vel.z * drag);
          pc.mesh.rotation.set(pc.r0.x + pc.spin.x * k, pc.r0.y + pc.spin.y * k, pc.r0.z + pc.spin.z * k);
          pc.mesh.scale.setScalar(Math.max(0.001, 1 - k / 0.9));
        } else {
          pc.mesh.position.copy(pc.p0);
          pc.mesh.rotation.copy(pc.r0);
          pc.mesh.scale.setScalar(1);
        }
      }
      crystal.visible = artMat ? t < burstT - SPLIT : sinceB < 0 || (breaks && sinceB < 0.95);
      chunks.visible = sinceB > 0 && sinceB < 1.3;
      if (chunks.visible) {
        for (let i = 0; i < CHUNKS; i++) {
          const c = chunkData[i],
            drag = (1 - Math.exp(-sinceB * 2.2)) / 2.2,
            f = Math.max(0.001, 1 - sinceB / 1.2);
          tmpP.set(crysPos.x + c.v.x * drag, crysPos.y + c.v.y * drag - 2.0 * sinceB * sinceB, crysPos.z + c.v.z * drag);
          tmpQ.setFromAxisAngle(c.ax, c.w * sinceB);
          tmpS.setScalar(c.s * f);
          chunks.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
        }
        chunks.instanceMatrix.needsUpdate = true;
      }
    }
    if (battleSet) battleSet.update(t, ease((t - burstT + 0.2) / 0.8), sinceB);
    if (arena) {
      const on = ease((t - burstT + 0.2) / 0.8);
      if (floorMat) {
        floorMat.uniforms.uTime.value = t;
        floorMat.uniforms.uIn.value = 0.35 + 0.65 * on;
      }
      for (const m of ringMats) {
        m.uniforms.uTime.value = t;
        m.uniforms.uI.value = 0.15 + 0.85 * on;
      }
      if (ring2) ring2.rotation.z = t * 0.08;
      for (const m of pillarMats) {
        m.uniforms.uTime.value = t;
        m.uniforms.uI.value = 0.2 + 0.8 * on;
      }
      if (floorMat) floorMat.uniforms.uShock.value = Math.max(0, sinceB);
      if (beamMat) {
        beamMat.uniforms.uTime.value = t;
        beamMat.uniforms.uI.value = 0.25 + 0.75 * on + Math.max(0, 1 - Math.abs(sinceB) / 0.4) * 1.2;
      }
      if (debris) {
        for (let i = 0; i < debrisData.length; i++) {
          const d = debrisData[i];
          tmpP.set(d.p.x, d.p.y + Math.sin(t * 0.6 + d.ph) * 0.15, d.p.z);
          tmpQ.setFromAxisAngle(d.ax, t * d.w + d.ph);
          tmpS.setScalar(d.s);
          debris.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
        }
        debris.instanceMatrix.needsUpdate = true;
        (debris.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      }
    }

    // hero
    hero.visible = t >= start - 0.02;
    heroMat.uniforms.uTime.value = t;
    heroMat.uniforms.uProg.value = prog;
    heroMat.uniforms.uAb.value = 0;
    heroMat.uniforms.uFlash.value =
      variant === 'impact' ? Math.max(0, 1 - Math.abs(t - land) / 0.14) * 0.4 : Math.max(0, 1 - Math.abs(t - land) / 0.15) * 0.25;
    heroMat.uniforms.uLight.value = 2.4 - Math.max(0, t - land) * 0.7;
    heroMat.uniforms.uAura.value = 0;
    // rim light from the location: fires flicker on the temple, spotlights + torches in the arena
    {
      const after = Math.min(1, Math.max(0, (t - start) / 0.6));
      const fl = (k: number) => 0.85 + 0.15 * Math.sin(t * 13 + k) * Math.sin(t * 7.3 + k * 2);
      const u = heroMat.uniforms;
      if (setId === 'temple') {
        u.uRim.value = 0.55 * after;
        (u.uRimL.value as THREE.Color).setRGB(1, 0.52, 0.2).multiplyScalar(fl(0));
        (u.uRimR.value as THREE.Color).setRGB(1, 0.52, 0.2).multiplyScalar(fl(3));
        (u.uRimT.value as THREE.Color).setRGB(0.5, 0.64, 1);
      } else if (setId === 'colosseum') {
        u.uRim.value = 0.6 * after;
        (u.uRimL.value as THREE.Color).setRGB(0.85, 0.88, 1);
        (u.uRimR.value as THREE.Color).setRGB(1, 0.6, 0.3).multiplyScalar(fl(1));
        (u.uRimT.value as THREE.Color).setRGB(0.7, 0.75, 1);
      } else {
        u.uRim.value = 0.35 * after;
        (u.uRimL.value as THREE.Color).copy(glow);
        (u.uRimR.value as THREE.Color).copy(glow);
        (u.uRimT.value as THREE.Color).setRGB(1, 1, 1);
      }
      u.uGround.value = setId ? 1 : 0.5;
    }
    reflMat.uniforms.uTime.value = t;
    reflMat.uniforms.uProg.value = prog;
    // the hero never moves, scales or shakes: entrances are reveal masks/light only
    refl.visible = hero.visible;

    // overlay
    const since = t - burstT;
    fxMat.uniforms.uTime.value = t;
    fxMat.uniforms.uWhite.value = since >= 0 ? Math.exp(-since * 12) * 0.5 : Math.max(0, (t - burstT + 0.08) / 0.08) * 0.1;
    fxMat.uniforms.uPillar.value = since >= 0 ? Math.exp(-since * 3.6) : 0;
    const splitK = Math.max(0, Math.min(1, (t - (burstT - SPLIT)) / SPLIT)) * (since < 0 ? 1 : 0);
    fxMat.uniforms.uFlare.value = t < land ? (since >= 0 ? Math.exp(-since * 4) * 0.8 : splitK * splitK * 1.1) : Math.exp(-(t - land) * 2.2) * 1.1 + 0.08;
    fxMat.uniforms.uFog.value = ease(t / 1.2);
    for (const m of partMats) m.uniforms.uTime.value = t;
    for (const m of streakMats) m.uniforms.uTime.value = t;

    // camera: never rotates (the hero plane stays parallel to the screen — no keystone distortion).
    // Handheld drift + push-in until the landing, then it settles and holds still so the hero is crisp.
    const shake =
      Math.max(0, 1 - Math.abs(t - land) / 0.35) * (variant === 'impact' ? 0.07 : 0.035) +
      Math.max(0, 1 - Math.abs(since) / 0.3) * 0.08 +
      slamHit * 0.1;
    const settle = 1 - ease((t - land) / 0.6),
      tz = Math.min(t, land);
    const hx = (Math.sin(t * 1.3) + 0.5 * Math.sin(t * 2.7 + 1.3)) * 0.025 * settle,
      hy = (Math.sin(t * 1.1 + 2.0) + 0.5 * Math.sin(t * 2.3 + 0.7)) * 0.02 * settle;
    const base = new THREE.Vector3(hx + Math.sin(t * 61) * shake, hy + Math.cos(t * 47) * shake, 10.4 - tz * 0.25);
    if (since < 0) {
      // crystal close-up: arc around it and push in, easing back to the hero framing at the burst
      const k = ease(t / burstT),
        back = ease((t - (burstT - 0.3)) / 0.3),
        arc = artMat ? 0 : (0.32 - 0.5 * k) * (1 - back),
        dist = (10.4 - crysPos.z) * (1 - 0.32 * k * (1 - back));
      camera.position.set(crysPos.x + Math.sin(arc) * dist + base.x, crysPos.y * (1 - back) + 0.35 * (1 - back) + base.y, crysPos.z + Math.cos(arc) * dist);
      camera.lookAt(crysPos.x, crysPos.y * (1 - back), crysPos.z * (1 - back));
    } else {
      camera.position.copy(base);
      camera.rotation.set(0, 0, 0);
    }
    const punch = Math.max(0, 1 - Math.abs(t - land) / 0.4);
    camera.fov = 35 - punch * punch * 1.6 - Math.max(0, 1 - Math.abs(since) / 0.3) * 1.2;
    camera.updateProjectionMatrix();
    // impact frames (real time, 2 frames' worth each), shockwave, bloom pump
    const rb = rt - burstT;
    compMat.uniforms.uImpact.value = rb >= 0 && rb < 0.045 ? 1 : rb >= 0.045 && rb < 0.09 ? 2 : 0;
    compMat.uniforms.uWave.value = sinceB > 0 ? sinceB : 0;
    tmpP.copy(crysPos).project(camera);
    compMat.uniforms.uWaveC.value.set(tmpP.x * 0.5 + 0.5, tmpP.y * 0.5 + 0.5);
    compMat.uniforms.uBloom.value = (degraded ? 0.3 : 0.7) * (1 + (sinceB > 0 ? 2.2 * Math.exp(-sinceB * 3.5) : 0) + Math.max(0, 1 - Math.abs(t - land) / 0.3) * 0.8);
    // backlight shafts: blaze at the landing, then stay as a gentle halo of light behind the hero
    const tl = t - land;
    compMat.uniforms.uRaysI.value = (t < start ? 0 : tl < 0 ? 0.6 * ease((t - start) / Math.max(0.05, land - start)) : 0.55 + 0.9 * Math.exp(-tl * 2.2)) * (setId ? 0.45 : 1);
    tmpP.set(0, heroY + heroH * 0.18, -0.5).project(heroCam);
    raysMat.uniforms.uLight.value.set(tmpP.x * 0.5 + 0.5, tmpP.y * 0.5 + 0.5);
    heroMat.uniforms.uLit.value = variant === 'depth' ? 1 : Math.min(1, Math.max(0, (t - (land - 0.1)) / 0.55));
    renderFrame(t, punch * punch * 0.006 + Math.max(0, 1 - Math.abs(since) / 0.25) * 0.008);
    raf = requestAnimationFrame(frame);
  };
  if (opts.warm) {
    // warm-up: compile every program this reveal needs, for the exact targets it renders to,
    // without blocking (KHR_parallel_shader_compile), then hand back
    const postRT = new THREE.Scene(),
      postScreen = new THREE.Scene();
    for (const m of [brightMat, blurMat, raysMat]) postRT.add(Object.assign(new THREE.Mesh(quad.geometry, m), { frustumCulled: false }));
    postScreen.add(Object.assign(new THREE.Mesh(quad.geometry, compMat), { frustumCulled: false }));
    const jobs: Promise<unknown>[] = [];
    r.setRenderTarget(rtScene);
    jobs.push(r.compileAsync(scene, camera));
    r.setRenderTarget(rtMask);
    jobs.push(r.compileAsync(heroScene, heroCam));
    r.setRenderTarget(q4[0]);
    jobs.push(r.compileAsync(postRT, postCam));
    r.setRenderTarget(null);
    jobs.push(r.compileAsync(heroScene, heroCam), r.compileAsync(postScreen, postCam));
    Promise.all(jobs).then(opts.warm, opts.warm);
  } else {
    r.compile(scene, camera);
    renderFrame(0, 0);
    raf = requestAnimationFrame(frame);
  }

  return () => {
    cancelAnimationFrame(raf);
    const seen = new Set<unknown>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      for (const x of [m.geometry, m.material as THREE.Material | undefined])
        if (x && !seen.has(x)) {
          seen.add(x);
          // warm-up keeps its materials alive: disposing them would delete the freshly compiled programs
          if (opts.warm && x instanceof THREE.Material) warmKeep.push(x);
          else (x as { dispose?: () => void }).dispose?.();
        }
    });
    texture?.dispose();
    artTex?.dispose();
    battleSet?.dispose();
    for (const x of [rtScene, rtMask, rtRays, ...q4, ...q8]) x.dispose();
    for (const m of [brightMat, blurMat, compMat, raysMat]) if (opts.warm) warmKeep.push(m);
    else m.dispose();
    if (opts.warm) warmKeep.push(heroMat, reflMat);
    quad.geometry.dispose();
    r.setRenderTarget(null);
    r.domElement.remove();
  };
}

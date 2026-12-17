/**
 * Original 3D battle sets for the hero reveal (all procedural — no external art):
 *  - temple:     a vast dark hall of polished black marble, two rows of colossal fluted columns
 *                receding into the haze, burning braziers whose light scatters in the air, moonlight
 *                shafts from high windows, a monumental bronze door at the end with light leaking
 *                through the seam, a ring of runes under the hero;
 *  - colosseum:  a sand arena after the rain (puddles mirror the torches), two tiers of arches with
 *                real pilasters and cornices, a packed crowd in the stands with camera flashes,
 *                sweeping stadium spotlights that swing onto the hero at the reveal, a stormy sky
 *                whose lightning lights up the whole arena.
 * Realism comes from a few cheap but physically-motivated tricks: a planar mirror pass for the
 * floor, analytic light in-scattering in the haze (closed-form integral per light), height fog,
 * screen-space bump mapping. Everything stays within the iPad's 60 fps budget; the mirror pass is
 * skipped on low quality.
 */
import * as THREE from 'three';

export type SetId = 'temple' | 'colosseum';
export interface SetCtx {
  visH: number;
  visW: number;
  feetY: number;
  heroY: number;
  heroH: number;
  glow: THREE.Color;
  lowQuality: boolean;
}
export interface BattleSet {
  update: (t: number, on: number, sinceBurst: number) => void;
  /** renders the floor mirror; call before the main scene render */
  prerender: (r: THREE.WebGLRenderer, camera: THREE.Camera) => void;
  dispose: () => void;
}

const NOISE = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float fbm2(vec2 p){ return noise(p) * 0.65 + noise(p * 2.3 + 7.1) * 0.35; }
float fbm3(vec2 p){ return noise(p) * 0.5 + noise(p * 2.1 + 3.7) * 0.3 + noise(p * 4.3 + 9.2) * 0.2; }
`;

/* lighting shared by every surface: ambient, key light, flickering fires, lightning, haze */
const LIGHTING = /* glsl */ `
uniform vec3 uKeyPos, uKeyCol, uFogCol, uGlow;
uniform float uFogNear, uFogFar, uFogFall, uTime, uOn, uFlash, uBolt, uScatter, uFireBoost;
uniform vec3 uFire[8];
uniform float uFireN;
uniform float uFloorY;
float flicker(float i){ return 0.8 + 0.2 * sin(uTime * 13.0 + i * 2.3) * sin(uTime * 7.3 + i) + 0.06 * sin(uTime * 31.0 + i * 5.0); }
vec3 light(vec3 P, vec3 N, vec3 albedo){
  vec3 c = albedo * (0.06 + 0.035 * uOn) + albedo * vec3(0.025, 0.04, 0.075);
  vec3 L = uKeyPos - P; float d = length(L); L /= d;
  c += albedo * uKeyCol * max(dot(N, L), 0.0) * (8.0 / (1.0 + d * d * 0.09)) * (0.6 + 0.4 * uOn);
  for (int i = 0; i < 8; i++) {
    if (float(i) >= uFireN) break;
    vec3 F = uFire[i] - P; float fd = length(F); F /= fd;
    // wrapped diffuse: fire light creeps a little around the curve of a column
    float w = max((dot(N, F) + 0.25) / 1.25, 0.0);
    c += albedo * vec3(1.0, 0.52, 0.2) * w * flicker(float(i)) * uFireBoost * (2.4 / (1.0 + fd * fd * 0.32));
  }
  // lightning: a cold flash from the sky
  c += albedo * vec3(0.55, 0.65, 1.0) * uBolt * (0.35 + 0.65 * max(N.y, 0.0)) * 1.4;
  c += albedo * uGlow * uFlash * 1.5;
  return c;
}
// perturb a normal by a procedural height field (Mikkelsen screen-space bump)
vec3 bumped(vec3 P, vec3 N, float h, float k){
  vec3 dpx = dFdx(P), dpy = dFdy(P);
  float hx = dFdx(h), hy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2);
  return normalize(abs(det) * N - g * k);
}
// glossy highlights of the fires and the key light
vec3 sheen(vec3 P, vec3 N, float gloss){
  vec3 V = normalize(cameraPosition - P), c = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (float(i) >= uFireN) break;
    vec3 L = normalize(uFire[i] - P), H = normalize(L + V);
    float d = length(uFire[i] - P);
    c += vec3(1.0, 0.6, 0.28) * pow(max(dot(N, H), 0.0), gloss) * (3.0 / (1.0 + d * d * 0.12)) * uFireBoost;
  }
  vec3 Hk = normalize(normalize(uKeyPos - P) + V);
  c += uKeyCol * pow(max(dot(N, Hk), 0.0), gloss * 0.5) * 0.35 * (0.35 + 0.65 * uOn);
  return c;
}
float ao(vec3 P){ return 0.4 + 0.6 * smoothstep(0.0, 1.8, P.y - uFloorY); }
// light scattered by the haze between the eye and P from a point light at S
// (closed-form integral of 1/(h² + t²) along the view ray)
float inscat(vec3 ro, vec3 rd, float L, vec3 S, float minH){
  vec3 w = S - ro; float tc = dot(w, rd);
  float h = sqrt(max(dot(w, w) - tc * tc, minH * minH));
  return (atan((L - tc) / h) - atan(-tc / h)) / h;
}
vec3 scatter(vec3 P){
  vec3 ro = cameraPosition, rd = P - ro; float L = length(rd); rd /= L;
  vec3 s = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (float(i) >= uFireN) break;
    s += vec3(1.0, 0.48, 0.16) * inscat(ro, rd, L, uFire[i], 0.3) * flicker(float(i));
  }
  s *= 0.02 * uFireBoost;
  vec3 aura = vec3(0.0, uFloorY + 0.8, -0.4);
  s += uGlow * inscat(ro, rd, L, aura, 1.2) * (0.004 + 0.008 * uOn + 0.08 * uFlash);
  return s * uScatter;
}
vec3 fogged(vec3 c, vec3 P){
  float d = length(P - cameraPosition);
  float f = smoothstep(uFogNear, uFogFar, d);
  // height fog: thick near the floor, thinning towards the vaults
  f *= 0.5 + 0.6 * exp(-max(P.y - uFloorY, 0.0) * uFogFall);
  vec3 fc = uFogCol + vec3(0.25, 0.3, 0.45) * uBolt * 0.35;
  return mix(c, fc, clamp(f, 0.0, 1.0)) + scatter(P);
}
`;

const SURF_VERT = /* glsl */ `
varying vec3 vP, vN; varying vec2 vUv;
void main(){
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const INST_VERT = /* glsl */ `
varying vec3 vP, vN; varying vec2 vUv;
void main(){
  vUv = uv;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/* dressed stone: ashlar blocks with mortar lines, weathering and grime at the foot */
const STONE_FRAG = /* glsl */ `
precision highp float;
varying vec3 vP, vN; varying vec2 vUv;
uniform vec3 uStone; uniform vec2 uTile;
${NOISE}
${LIGHTING}
void main(){
  vec2 b = vUv * uTile;
  b.x += 0.5 * mod(floor(b.y), 2.0);
  vec2 f = fract(b);
  float mortar = smoothstep(0.0, 0.04, f.y) * smoothstep(0.0, 0.04, 1.0 - f.y) * smoothstep(0.0, 0.02, f.x) * smoothstep(0.0, 0.02, 1.0 - f.x);
  float grain = fbm3(vUv * uTile * 3.0 + floor(b) * 1.7);
  float tone = 0.8 + 0.4 * hash(floor(b));
  float grime = mix(0.55, 1.0, smoothstep(0.0, 2.5, vP.y - uFloorY));
  vec3 albedo = uStone * tone * (0.55 + 0.45 * grain) * (0.35 + 0.65 * mortar) * grime * ao(vP);
  vec3 N0 = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 N = bumped(vP, N0, grain * 0.6 + mortar * 0.5, 1.2);
  vec3 c = light(vP, N, albedo) + sheen(vP, N, 40.0) * 0.12 * (0.4 + 0.6 * grain);
  gl_FragColor = vec4(fogged(c, vP), 1.0);
}`;

/* lathe-turned column: fluted shaft (fluting is real relief via the bump), drums, polished sheen */
const COLUMN_FRAG = /* glsl */ `
precision highp float;
varying vec3 vP, vN; varying vec2 vUv;
uniform vec3 uStone; uniform vec2 uShaft; uniform float uDrum;
${NOISE}
${LIGHTING}
void main(){
  float inShaft = step(uShaft.x, vP.y) * step(vP.y, uShaft.y);
  float a = vUv.x * 6.28318 * 12.0;
  float flute = inShaft * (1.0 - pow(abs(sin(a)), 0.35));
  float drum = inShaft * (1.0 - smoothstep(0.0, 0.025, abs(fract((vP.y - uShaft.x) / uDrum) - 0.5) - 0.475));
  float grain = fbm3(vec2(vUv.x * 40.0, vP.y * 1.3));
  float veins = smoothstep(0.62, 0.7, fbm2(vec2(vUv.x * 18.0 + vP.y * 0.4, vP.y * 0.25)));
  float grime = mix(0.5, 1.0, smoothstep(0.0, 3.0, vP.y - uFloorY));
  vec3 albedo = uStone * (0.6 + 0.4 * grain) * (1.0 - flute * 0.35) * (1.0 - drum * 0.5) * grime * ao(vP);
  albedo = mix(albedo, uStone * 1.8, veins * 0.25);
  vec3 N = bumped(vP, normalize(vN), flute * 0.9 + grain * 0.15, 1.4);
  vec3 c = light(vP, N, albedo) + sheen(vP, N, 55.0) * 0.22 * (1.0 - flute * 0.5);
  gl_FragColor = vec4(fogged(c, vP), 1.0);
}`;

/* floor: polished marble slabs (temple) or rain-soaked sand with puddles (colosseum), both
   picking up a real mirror image of the hall; rune ring and a shockwave of light at the reveal */
const FLOOR_FRAG = /* glsl */ `
precision highp float;
varying vec3 vP, vN; varying vec2 vUv;
uniform vec3 uStone; uniform float uRad, uSand, uSince; uniform vec2 uShadow;
uniform vec4 uSpot[4];
uniform float uSpotN;
#ifdef REFL
uniform sampler2D tRefl; uniform mat4 uTexMat;
#endif
${NOISE}
${LIGHTING}
void main(){
  vec2 q = vP.xz;
  float r = length(q), ang = atan(q.y, q.x);
  vec3 V = normalize(cameraPosition - vP);
  vec3 albedo; float gloss, hgt, bumpK, wet;
  if (uSand > 0.5) {
    // packed sand: large dunes of tone, raked rings, footprints of grit; puddles where it is low
    float big = fbm3(q * 0.35), mid = fbm2(q * 1.6);
    float rake = 0.5 + 0.5 * sin(r * 9.0 + fbm2(q * 0.8) * 3.0);
    float puddle = smoothstep(0.68, 0.73, big + mid * 0.1);
    float damp = smoothstep(0.55, 0.7, big + mid * 0.1);
    albedo = uStone * (0.72 + 0.28 * mid) * (0.92 + 0.08 * rake);
    albedo *= mix(1.0, 0.6, damp);
    hgt = mid * 0.5 + rake * 0.25 * (1.0 - puddle);
    bumpK = mix(0.5, 0.05, puddle);
    gloss = mix(18.0, 120.0, puddle);
    wet = mix(0.06 + damp * 0.12, 0.9, puddle);
  } else {
    // polished black marble: slabs with fine seams and pale veins, each slab rotated differently
    vec2 s = q * 0.5; vec2 cell = floor(s), f = fract(s);
    float seam = smoothstep(0.0, 0.012, f.x) * smoothstep(0.0, 0.012, 1.0 - f.x) * smoothstep(0.0, 0.012, f.y) * smoothstep(0.0, 0.012, 1.0 - f.y);
    float rot = hash(cell) * 6.28;
    vec2 vq = mat2(cos(rot), -sin(rot), sin(rot), cos(rot)) * q * 0.7 + cell * 5.3;
    float warp = fbm3(vq * 1.2);
    float vein = 1.0 - smoothstep(0.0, 0.08, abs(sin((vq.x + warp * 2.8) * 2.2)));
    float fine = 1.0 - smoothstep(0.0, 0.05, abs(sin((vq.y * 1.7 + warp * 4.0) * 3.1)));
    albedo = uStone * (0.75 + 0.5 * fbm2(vq * 3.0)) * (0.82 + 0.36 * hash(cell));
    albedo += vec3(0.42, 0.4, 0.38) * (vein * 0.55 + fine * 0.2) * (0.5 + 0.5 * warp);
    albedo *= 0.3 + 0.7 * seam;
    hgt = (1.0 - seam) * 0.8 + fbm2(q * 6.0) * 0.04;
    bumpK = 0.7;
    gloss = 140.0;
    wet = 0.85 * seam;
  }
  vec3 N = bumped(vP, vec3(0.0, 1.0, 0.0), hgt, bumpK);
  vec3 c = light(vP, N, albedo);
  // stadium spotlight pools
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uSpotN) break;
    vec2 dq = (q - uSpot[i].xy) / uSpot[i].z;
    c += albedo * vec3(0.9, 0.93, 1.0) * exp(-dot(dq, dq) * 1.6) * uSpot[i].w * 2.2;
  }
  // mirror: Fresnel-weighted reflection of the hall, streaked by the surface (wet / polished look)
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  float reflK = wet * mix(0.22, 1.0, fres);
#ifdef REFL
  vec4 pc = uTexMat * vec4(vP, 1.0);
  vec2 ruv = pc.xy / pc.w + (N.xz) * vec2(0.05, 0.08);
  float sp = uSand > 0.5 ? 0.004 : 0.007;
  vec3 refl = texture2D(tRefl, ruv).rgb * 0.36
    + (texture2D(tRefl, ruv + vec2(0.0, sp)).rgb + texture2D(tRefl, ruv - vec2(0.0, sp)).rgb) * 0.22
    + (texture2D(tRefl, ruv + vec2(0.0, sp * 2.5)).rgb + texture2D(tRefl, ruv - vec2(0.0, sp * 2.5)).rgb) * 0.1;
  c = c * (1.0 - reflK * 0.5) + refl * reflK;
#else
  c += sheen(vP, N, gloss) * reflK * 0.6;
#endif
  c += sheen(vP, N, gloss) * reflK * 0.15;
  // contact shadow under the hero's feet
  vec2 sh = vec2(q.x / uShadow.x, q.y / uShadow.y);
  c *= 1.0 - 0.65 * exp(-dot(sh, sh) * 2.2);
  // rune ring: two engraved circles with glyph ticks between them, slowly charging with light
  float ringA = exp(-pow((r - uRad) * 26.0, 2.0)), ringB = exp(-pow((r - uRad * 0.82) * 34.0, 2.0));
  float band = smoothstep(uRad * 0.84, uRad * 0.86, r) * (1.0 - smoothstep(uRad * 0.97, uRad * 0.99, r));
  float glyph = step(0.55, fract(ang * 30.0 / 6.2832)) * step(0.3, hash(vec2(floor(ang * 30.0 / 6.2832), 1.0))) * band;
  float pulse = 0.75 + 0.25 * sin(uTime * 2.0 - r * 3.0);
  c += uGlow * (ringA * 1.4 + ringB * 0.9 + glyph * 0.8) * pulse * (0.25 + 0.75 * uOn);
  c += uGlow * 0.22 * exp(-pow(r / uRad, 2.0) * 2.0) * uOn;
  // reveal shockwave: a band of light racing out across the floor
  if (uSince > 0.0) {
    float wr = uSince * 11.0;
    c += mix(uGlow, vec3(1.0), 0.35) * exp(-pow((r - wr) * 0.9, 2.0)) * exp(-uSince * 1.6) * 1.6;
  }
  gl_FragColor = vec4(fogged(c, vP), 1.0);
}`;

/* fire: a layered, tapering flame with a hot core and a blue root, on a camera-facing quad */
const FIRE_VERT = /* glsl */ `
varying vec2 vUv;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
  gl_Position = projectionMatrix * mv;
}`;
const FIRE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uSeed, uBoost;
${NOISE}
void main(){
  vec2 p = vUv - vec2(0.5, 0.1);
  float t = uTime + uSeed;
  float y = max(p.y, 0.0);
  float n1 = noise(vec2(p.x * 6.0, p.y * 4.0 - t * 4.2)), n2 = noise(vec2(p.x * 14.0 + 3.0, p.y * 9.0 - t * 7.0));
  float n = n1 * 0.65 + n2 * 0.35;
  float sway = sin(t * 2.3) * 0.04 * y + (n - 0.5) * 0.22 * y;
  float dx = abs(p.x - sway);
  float w = 0.25 * (1.0 - smoothstep(0.0, 0.8, y)) + 0.015;
  float body = smoothstep(w, w * 0.2, dx) * smoothstep(-0.07, 0.03, p.y);
  body *= smoothstep(0.85, 0.3, y + (n - 0.5) * 0.45);
  float core = smoothstep(w * 0.55, 0.0, dx) * smoothstep(0.42, 0.02, y + (n2 - 0.5) * 0.15);
  vec3 col = mix(vec3(0.85, 0.16, 0.02), vec3(1.0, 0.6, 0.16), body);
  col = mix(col, vec3(1.0, 0.92, 0.68), core);
  col += vec3(0.25, 0.4, 1.0) * smoothstep(0.05, -0.03, p.y) * smoothstep(0.12, 0.0, dx) * 0.6;
  gl_FragColor = vec4(col * (body * 1.5 + core * 1.6) * uBoost, 1.0);
}`;

/* sky for the colosseum: storm clouds lit by a hidden moon, silver linings, lightning, stars */
const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uBolt, uBoltX;
uniform vec3 uGlow;
${NOISE}
void main(){
  vec2 p = vUv;
  vec3 col = mix(vec3(0.2, 0.09, 0.07), vec3(0.02, 0.025, 0.06), smoothstep(0.3, 0.62, p.y));
  vec2 moon = vec2(0.66, 0.56);
  float md = length((p - moon) * vec2(2.0, 1.0));
  col += vec3(0.4, 0.48, 0.65) * exp(-md * 9.0) * 0.6 + vec3(0.9, 0.93, 1.0) * smoothstep(0.022, 0.016, md) * 1.2;
  float drift = uTime * 0.015;
  float c1 = fbm3(vec2(p.x * 3.0 + drift, p.y * 5.0));
  float c2 = fbm3(vec2(p.x * 7.0 - drift * 1.6, p.y * 11.0) + c1 * 1.5);
  float dens = smoothstep(0.38, 0.75, c1 * 0.6 + c2 * 0.5);
  // clouds lit from the moon side: brighter rims where the density drops off
  float rim = smoothstep(0.0, 0.25, dens) * (1.0 - smoothstep(0.25, 0.8, dens));
  vec3 cloud = mix(vec3(0.05, 0.045, 0.06), vec3(0.11, 0.1, 0.13), c2) + vec3(0.5, 0.58, 0.75) * rim * exp(-md * 2.2) * 0.5;
  cloud += vec3(0.35, 0.14, 0.06) * (1.0 - smoothstep(0.3, 0.55, p.y)) * 0.45; // fires glowing on the underside
  col = mix(col, cloud, dens);
  // lightning lights the clouds from inside around the strike
  float near = exp(-pow((p.x - uBoltX) * 3.0, 2.0));
  col += vec3(0.7, 0.75, 1.0) * uBolt * (0.25 + dens * 1.2) * (0.35 + near);
  // the bolt itself: a jagged line from the clouds
  float bx = uBoltX + (noise(vec2(p.y * 14.0, uBoltX * 9.0)) - 0.5) * 0.06 + (noise(vec2(p.y * 50.0, uBoltX * 3.0)) - 0.5) * 0.012;
  col += vec3(0.85, 0.9, 1.0) * uBolt * exp(-abs(p.x - bx) * 900.0) * smoothstep(0.45, 0.6, p.y) * 3.0;
  float st = step(0.997, hash(floor(p * vec2(900.0, 500.0)))) * smoothstep(0.5, 0.6, p.y) * (1.0 - dens);
  col += vec3(st) * 0.55;
  gl_FragColor = vec4(col, 1.0);
}`;

/* far wall of the temple: ashlar wall with a monumental bronze door, light leaking through the seam */
const GATE_FRAG = /* glsl */ `
precision highp float;
varying vec3 vP, vN; varying vec2 vUv;
uniform vec3 uStone;
${NOISE}
${LIGHTING}
void main(){
  vec2 p = vUv - 0.5; p.x *= 1.62;
  vec2 bl = vec2(vUv.x * 22.0, vUv.y * 15.0);
  bl.x += 0.5 * mod(floor(bl.y), 2.0);
  vec2 bf = fract(bl);
  float mort = smoothstep(0.0, 0.05, bf.y) * smoothstep(0.0, 0.05, 1.0 - bf.y) * smoothstep(0.0, 0.03, bf.x) * smoothstep(0.0, 0.03, 1.0 - bf.x);
  vec3 albedo = uStone * (0.5 + 0.5 * fbm2(vUv * 30.0 + floor(bl))) * (0.4 + 0.6 * mort) * (0.8 + 0.4 * hash(floor(bl)));
  // arched doorway
  float archR = 0.2;
  vec2 ap = p - vec2(0.0, -0.17);
  float dist = ap.y < 0.0 ? abs(ap.x) : length(ap);
  float inArch = step(dist, archR) * step(-0.5, ap.y);
  float frame = step(dist, archR + 0.035) * (1.0 - inArch);
  // door leaves: bronze panels with studs
  vec2 dp = vec2(abs(ap.x), ap.y + 0.33);
  vec2 pc = fract(dp * vec2(14.0, 9.0));
  float panel = smoothstep(0.0, 0.08, pc.x) * smoothstep(0.0, 0.08, 1.0 - pc.x) * smoothstep(0.0, 0.08, pc.y) * smoothstep(0.0, 0.08, 1.0 - pc.y);
  vec3 bronze = vec3(0.3, 0.19, 0.09) * (0.55 + 0.45 * fbm2(vUv * 60.0)) * (0.6 + 0.4 * panel);
  vec3 base = mix(albedo * (1.0 + frame * 0.5), bronze, inArch);
  vec3 N = bumped(vP, vec3(0.0, 0.0, 1.0), mort * 0.5 + panel * inArch * 0.6, 1.0);
  vec3 c = light(vP, N, base);
  c += sheen(vP, N, 30.0) * inArch * 0.25;
  c = fogged(c, vP);
  // light leaking through the seam and under the door, brighter as the hero arrives
  float seam = exp(-abs(ap.x) * 700.0) * inArch;
  float under = exp(-abs(ap.y + 0.36) * 120.0) * step(abs(ap.x), archR);
  float charge = 0.35 + 1.6 * uOn + 2.5 * uFlash;
  c += mix(uGlow, vec3(1.0), 0.4) * (seam * 2.2 + under * 0.7) * charge;
  // emblem: concentric rings and spokes cast across the two leaves
  vec2 ep = ap - vec2(0.0, -0.1);
  float er = length(ep), ea = atan(ep.y, ep.x);
  float emblem = exp(-pow((er - 0.1) * 160.0, 2.0)) + exp(-pow((er - 0.065) * 200.0, 2.0)) * 0.7 + step(0.93, abs(sin(ea * 4.0))) * step(er, 0.1) * step(0.065, er) * 0.6;
  c += uGlow * emblem * (0.15 + 0.7 * uOn) * inArch;
  c += uGlow * 0.08 * exp(-er * er * 60.0) * uOn;
  gl_FragColor = vec4(c, 1.0);
}`;

/* cloth banner waving in a draught; hero colour with a gold border and an emblem */
const CLOTH_VERT = /* glsl */ `
uniform float uTime, uSeed;
varying vec2 vUv; varying vec3 vP; varying float vShade;
void main(){
  vUv = uv;
  vec3 p = position;
  float hang = 1.0 - uv.y;
  float wave = sin(uTime * 1.6 + uv.y * 5.0 + uSeed);
  p.z += wave * 0.18 * hang + sin(uTime * 2.7 + uv.x * 4.0 + uSeed) * 0.05 * hang;
  p.x += sin(uTime * 1.1 + uv.y * 3.0 + uSeed) * 0.05 * hang;
  vShade = 0.75 + 0.25 * cos(uTime * 1.6 + uv.y * 5.0 + uSeed) * hang + 0.25 * (1.0 - hang);
  vec4 w = modelMatrix * vec4(p, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const CLOTH_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv; varying vec3 vP; varying float vShade;
uniform vec3 uCloth;
${NOISE}
${LIGHTING}
void main(){
  vec2 u = vUv;
  if (u.y < 0.12 && abs(u.x - 0.5) > (0.12 - u.y) * 4.0) discard; // swallow-tail cut
  float border = step(u.x, 0.06) + step(0.94, u.x) + step(0.95, u.y);
  vec3 albedo = mix(uCloth, vec3(0.75, 0.58, 0.22), clamp(border, 0.0, 1.0));
  float d = length((u - vec2(0.5, 0.58)) * vec2(1.0, 1.6));
  albedo = mix(albedo, vec3(0.85, 0.68, 0.3), (1.0 - smoothstep(0.17, 0.19, d)) * smoothstep(0.1, 0.12, d));
  albedo *= 0.75 + 0.25 * fbm2(u * vec2(60.0, 8.0));
  vec3 c = light(vP, vec3(0.0, 0.0, 1.0), albedo) * 1.15 * vShade;
  gl_FragColor = vec4(fogged(c, vP), 1.0);
}`;

/* volumetric cone of light (fresnel-shaped core, dust drifting through) */
const CONE_VERT = /* glsl */ `varying vec3 vN, vV; varying vec2 vUv; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const CONE_FRAG = /* glsl */ `
precision highp float;
varying vec3 vN, vV; varying vec2 vUv;
uniform float uTime, uI, uFall;
uniform vec3 uCol;
${NOISE}
void main(){
  float core = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
  float dust = 0.55 + 0.45 * fbm2(vec2(vUv.x * 14.0, vUv.y * 4.0 - uTime * 0.25));
  float along = mix(smoothstep(0.0, 0.3, vUv.y), pow(vUv.y, 1.6), uFall);
  gl_FragColor = vec4(uCol * core * dust * along * uI, 1.0);
}`;

/* drifting fog sheet (additive, very low alpha) */
const FOG_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uI, uSeed;
uniform vec3 uCol;
${NOISE}
void main(){
  vec2 p = vUv * vec2(3.0, 1.2) + vec2(uTime * 0.035 + uSeed, uSeed * 0.3);
  float n = fbm3(p) * fbm2(p * 1.9 + 4.0 - uTime * 0.025);
  float band = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
  float edge = smoothstep(0.0, 0.15, vUv.x) * (1.0 - smoothstep(0.85, 1.0, vUv.x));
  gl_FragColor = vec4(uCol * n * band * edge * uI, 1.0);
}`;
/* slanted shaft of light from a high window */
const RAY_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uI, uSeed;
uniform vec3 uCol;
${NOISE}
void main(){
  float across = smoothstep(0.0, 0.35, vUv.x) * (1.0 - smoothstep(0.65, 1.0, vUv.x));
  float along = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y)) * (0.5 + 0.5 * vUv.y);
  float dust = 0.55 + 0.45 * fbm2(vec2(vUv.x * 6.0, vUv.y * 3.0 - uTime * 0.08));
  // clouds passing in front of the moon make the shaft breathe
  float breathe = 0.75 + 0.25 * sin(uTime * 0.6 + uSeed) * sin(uTime * 0.23 + uSeed * 2.0);
  gl_FragColor = vec4(uCol * across * along * dust * breathe * uI, 1.0);
}`;
/* round additive glow around a flame */
const GLOW_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uSeed, uBoost;
void main(){
  float r = length(vUv - 0.5) * 2.0;
  float flick = 0.85 + 0.15 * sin(uTime * 11.0 + uSeed) * sin(uTime * 5.3 + uSeed * 2.0);
  float a = exp(-r * r * 5.0) * flick;
  gl_FragColor = vec4(vec3(1.0, 0.45, 0.12) * a * 0.32 * uBoost, 1.0);
}`;
const EMBER_VERT = /* glsl */ `
attribute vec3 aSeed;
uniform float uTime, uScale;
varying float vA;
void main(){
  float life = 2.5 + aSeed.y * 2.0;
  float t = mod(uTime + aSeed.x * life, life) / life;
  vec3 p = position + vec3(sin(t * 6.0 + aSeed.z * 9.0) * 0.25 + t * t * 0.4, t * 3.2, cos(t * 5.0 + aSeed.z * 7.0) * 0.15);
  vA = sin(t * 3.14159) * (1.0 - t * 0.4) * (0.6 + 0.4 * sin(uTime * 20.0 + aSeed.x * 40.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = (2.5 + aSeed.z * 3.5) * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const EMBER_FRAG = /* glsl */ `
precision highp float;
varying float vA;
void main(){ float r = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, r) * vA; gl_FragColor = vec4(vec3(1.0, 0.55, 0.18) * a * 1.6, 1.0); }`;

/* colosseum: two tiers of arcades on the inside of the ring */
const TIER_FRAG = /* glsl */ `
precision highp float;
varying vec3 vP, vN; varying vec2 vUv;
uniform vec3 uStone; uniform float uArches;
${NOISE}
${LIGHTING}
void main(){
  vec2 a = vec2(vUv.x * uArches, vUv.y * 2.0);
  vec2 f = fract(a);
  vec2 ap = vec2((f.x - 0.5) * 1.6, f.y - 0.45);
  float arch = ap.y < 0.0 ? step(abs(ap.x), 0.38) * step(0.1, f.y) : step(length(ap), 0.38);
  float voussoir = (1.0 - arch) * step(length(ap), 0.46) * step(0.0, ap.y);
  vec2 bl = vec2(vUv.x * uArches * 4.0, vUv.y * 16.0);
  bl.x += 0.5 * mod(floor(bl.y), 2.0);
  vec2 bf = fract(bl);
  float mort = smoothstep(0.0, 0.06, bf.y) * smoothstep(0.0, 0.06, 1.0 - bf.y) * smoothstep(0.0, 0.03, bf.x) * smoothstep(0.0, 0.03, 1.0 - bf.x);
  float grain = fbm3(vUv * vec2(uArches * 6.0, 18.0));
  vec3 albedo = uStone * (0.55 + 0.45 * grain) * (0.5 + 0.5 * mort) * (0.85 + 0.3 * hash(floor(bl))) * ao(vP);
  albedo *= 1.0 + voussoir * 0.25;
  vec3 N0 = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 N = bumped(vP, N0, mort * 0.5 + grain * 0.3, 1.0);
  vec3 c = light(vP, N, albedo) * (1.0 - arch);
  // the dark passages behind the arches, warmed by torches deep inside
  float cell = floor(a.x) + floor(a.y) * 37.0;
  float inner = 0.5 + 0.5 * sin(uTime * 7.0 + cell * 2.1) * sin(uTime * 3.1 + cell);
  c += arch * (vec3(0.02, 0.015, 0.02) + vec3(1.0, 0.42, 0.12) * (0.03 + 0.06 * inner * step(0.55, hash(vec2(cell, 3.0)))) * (1.0 - f.y * 0.8));
  gl_FragColor = vec4(fogged(c, vP), 1.0);
}`;

/* the stands: rows of spectators, swaying, cheering harder and flashing cameras at the reveal */
const CROWD_FRAG = /* glsl */ `
precision highp float;
varying vec3 vP, vN; varying vec2 vUv;
uniform vec3 uStone; uniform float uCheer;
${NOISE}
${LIGHTING}
void main(){
  vec2 g = vec2(vUv.x * 300.0, vUv.y * 13.0);
  vec2 cell = floor(g), f = fract(g);
  float h = hash(cell), h2 = hash(cell + 17.0);
  float jump = (0.04 + uCheer * 0.12) * max(sin(uTime * (3.5 + h * 4.0) + h * 30.0), 0.0) * step(0.4, h2);
  vec2 q = f - vec2(0.5 + (h2 - 0.5) * 0.14, 0.1 + jump);
  // a seated spectator: rounded shoulders and torso, a head above
  float torso = 1.0 - smoothstep(0.85, 1.0, length(vec2(q.x / 0.4, (q.y - 0.18) / 0.3)));
  torso = max(torso, step(abs(q.x), 0.38) * step(q.y, 0.18) * step(-0.1, q.y));
  float head = 1.0 - smoothstep(0.8, 1.0, length(vec2(q.x / 0.19, (q.y - 0.6) / 0.13)));
  // raised arms waving when they cheer
  float side = sign(h - 0.5);
  float arms = step(0.65, h2) * step(0.3, uCheer) * (1.0 - smoothstep(0.05, 0.09, abs(q.x - side * (0.3 + sin(uTime * 7.0 + h * 9.0) * 0.06)))) * step(0.3, q.y) * step(q.y, 0.85);
  float filled = step(0.08, h);
  float person = clamp(max(torso, arms), 0.0, 1.0) * filled;
  head *= filled;
  vec3 cloth = (0.5 + 0.5 * cos(6.28 * (h * 2.3 + vec3(0.0, 0.33, 0.67)))) * 0.32 + 0.05;
  cloth = mix(cloth, vec3(0.06), step(0.75, h2) * 0.8);
  vec3 skin = mix(vec3(0.62, 0.43, 0.32), vec3(0.24, 0.15, 0.1), h2);
  float step_ = smoothstep(0.0, 0.05, f.y) * (1.0 - smoothstep(0.05, 0.1, f.y));
  vec3 seat = uStone * (0.22 + 0.35 * step_);
  vec3 albedo = mix(mix(seat, cloth, person), skin, head);
  vec3 N = -normalize(vN);
  vec3 c = light(vP, N, albedo) + albedo * vec3(0.55, 0.45, 0.38) * (0.35 + 0.25 * uCheer) * (1.0 - g.y / 13.0 * 0.6);
  // camera flashes — a few at any time, a storm of them right after the reveal
  float fl = step(0.9975 - uCheer * 0.006, hash(cell + floor(uTime * 9.0 + h * 13.0)));
  c += vec3(1.0, 0.97, 0.92) * fl * max(head, person * 0.5) * 4.0;
  gl_FragColor = vec4(fogged(c, vP), 1.0);
}`;

const SKY_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export function buildSet(id: SetId, scene: THREE.Scene, ctx: SetCtx): BattleSet {
  const { visH, feetY, heroY, heroH, glow, lowQuality } = ctx;
  const R = Math.max(1.6, heroH * 0.32);
  const fires: THREE.Vector3[] = [];
  const temple = id === 'temple';
  const lit = {
    uKeyPos: { value: new THREE.Vector3(0, feetY + visH * 1.6, -1.5) },
    uKeyCol: { value: temple ? new THREE.Color(0.58, 0.7, 1.0) : new THREE.Color(0.7, 0.76, 1.0) },
    uFogCol: { value: temple ? new THREE.Color(0.022, 0.028, 0.042) : new THREE.Color(0.05, 0.032, 0.036) },
    uFogNear: { value: temple ? 7 : 14 },
    uFogFar: { value: temple ? 46 : 62 },
    uFogFall: { value: temple ? 0.14 : 0.1 },
    uGlow: { value: glow },
    uTime: { value: 0 },
    uOn: { value: 0 },
    uFlash: { value: 0 },
    uBolt: { value: 0 },
    uScatter: { value: 1 },
    uFireBoost: { value: 1 },
    uFire: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
    uFireN: { value: 0 },
    uFloorY: { value: feetY },
  };
  const mats: THREE.ShaderMaterial[] = [];
  const stone = (color: THREE.Color, tile: [number, number], side: THREE.Side = THREE.FrontSide) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: SURF_VERT,
      fragmentShader: STONE_FRAG,
      side,
      uniforms: { ...lit, uStone: { value: color }, uTile: { value: new THREE.Vector2(...tile) } },
    });
    mats.push(m);
    return m;
  };
  const fireMats: THREE.ShaderMaterial[] = [];
  const fireQuads: { q: THREE.Mesh; s: number }[] = [];
  const emberSources: THREE.Vector3[] = [];
  const atmoMats: THREE.ShaderMaterial[] = [];
  const glowSprite = (x: number, y: number, z: number, size: number) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: FIRE_VERT,
      fragmentShader: GLOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uSeed: { value: Math.random() * 10 }, uBoost: { value: 1 } },
    });
    fireMats.push(m);
    const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    q.position.set(x, y, z);
    q.scale.set(size, size, 1);
    scene.add(q);
  };
  const addFire = (x: number, y: number, z: number, size: number) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: FIRE_VERT,
      fragmentShader: FIRE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uSeed: { value: Math.random() * 10 }, uBoost: { value: 1 } },
    });
    fireMats.push(m);
    const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.7), m);
    q.position.set(x, y + size * 0.6, z);
    q.scale.set(size, size, 1);
    scene.add(q);
    fireQuads.push({ q, s: size });
    glowSprite(x, y + size * 0.55, z - 0.05, size * 3.0);
    emberSources.push(new THREE.Vector3(x, y + size * 0.7, z));
    if (fires.length < 8) fires.push(new THREE.Vector3(x, y + size * 0.55, z));
  };
  const additive = (frag: string, uniforms: Record<string, THREE.IUniform>) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, ...uniforms },
    });
    atmoMats.push(m);
    return m;
  };
  const fogSheet = (z: number, y: number, w: number, h: number, col: THREE.Color, i: number) => {
    const m = additive(FOG_FRAG, { uI: { value: i }, uSeed: { value: Math.random() * 20 }, uCol: { value: col } });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    q.position.set(0, y, z);
    scene.add(q);
  };
  const lightRay = (x: number, y: number, z: number, w: number, h: number, rotZ: number, col: THREE.Color, i: number) => {
    const m = additive(RAY_FRAG, { uI: { value: i }, uCol: { value: col }, uSeed: { value: Math.random() * 10 } });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    q.position.set(x, y, z);
    q.rotation.z = rotZ;
    scene.add(q);
    return q;
  };
  const coneMats: THREE.ShaderMaterial[] = [];
  const cone = (rTop: number, rBot: number, len: number, col: THREE.Color, i: number, fall: number) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: CONE_VERT,
      fragmentShader: CONE_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uI: { value: i }, uCol: { value: col }, uFall: { value: fall } },
    });
    coneMats.push(m);
    const g = new THREE.CylinderGeometry(rTop, rBot, len, 32, 1, true);
    return { m, g };
  };

  // ------------------------------------------------------------ floor (+ mirror pass)
  const rtRefl = lowQuality ? null : new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, colorSpace: THREE.NoColorSpace });
  const texMat = new THREE.Matrix4();
  const spots = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 1, 0));
  const floorMat = new THREE.ShaderMaterial({
    vertexShader: SURF_VERT,
    fragmentShader: FLOOR_FRAG,
    defines: rtRefl ? { REFL: 1 } : {},
    uniforms: {
      ...lit,
      uStone: { value: temple ? new THREE.Color(0.075, 0.072, 0.08) : new THREE.Color(0.6, 0.44, 0.3) },
      uRad: { value: R },
      uSand: { value: temple ? 0 : 1 },
      uSince: { value: 0 },
      uSpot: { value: spots },
      uSpotN: { value: 0 },
      uShadow: { value: new THREE.Vector2(Math.max(0.8, heroH * 0.16), Math.max(0.4, heroH * 0.07)) },
      tRefl: { value: rtRefl?.texture ?? null },
      uTexMat: { value: texMat },
    },
  });
  mats.push(floorMat);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = feetY - 0.04;
  scene.add(floor);

  let skyMat: THREE.ShaderMaterial | null = null;
  let crowdMat: THREE.ShaderMaterial | null = null;
  const clothMats: THREE.ShaderMaterial[] = [];
  const banner = (x: number, y: number, z: number, w: number, h: number, rotY = 0) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: CLOTH_VERT,
      fragmentShader: CLOTH_FRAG,
      side: THREE.DoubleSide,
      uniforms: { ...lit, uCloth: { value: glow.clone().multiplyScalar(0.32) }, uSeed: { value: Math.random() * 10 } },
    });
    clothMats.push(m);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 4, 16), m);
    b.position.set(x, y - h / 2, z);
    b.rotation.y = rotY;
    scene.add(b);
  };
  let shaftMat: THREE.ShaderMaterial | null = null;
  const sweepers: { pivot: THREE.Object3D; lamp: THREE.Vector3; base: number; aim: number; phase: number; len: number; rTop: number; rBot: number; m: THREE.ShaderMaterial }[] = [];

  if (temple) {
    // ---------------------------------------------------------- temple
    const capY = feetY + visH * 1.42,
      colStone = new THREE.Color(0.34, 0.315, 0.3);
    // one lathe profile for the whole column: base mouldings, a shaft with entasis, necking, echinus
    const prof: [number, number][] = [
      [0.8, 0.5],
      [0.82, 0.56],
      [0.82, 0.66],
      [0.75, 0.72],
      [0.7, 0.76],
      [0.73, 0.8],
      [0.76, 0.86],
      [0.7, 0.92],
      [0.64, 0.98],
    ];
    const shaftTop = capY - feetY - 0.62;
    for (let k = 1; k <= 6; k++) {
      const s = k / 6;
      prof.push([0.64 - 0.06 * s * s + 0.015 * Math.sin(s * Math.PI), 0.98 + (shaftTop - 0.98) * s]);
    }
    prof.push([0.6, shaftTop + 0.04], [0.64, shaftTop + 0.08], [0.6, shaftTop + 0.12], [0.62, shaftTop + 0.3], [0.78, shaftTop + 0.48], [0.88, shaftTop + 0.56], [0.88, shaftTop + 0.62]);
    const colGeo = new THREE.LatheGeometry(
      prof.map(([r, y]) => new THREE.Vector2(r, y)),
      lowQuality ? 32 : 56,
    );
    const colMat = new THREE.ShaderMaterial({
      vertexShader: SURF_VERT,
      fragmentShader: COLUMN_FRAG,
      uniforms: { ...lit, uStone: { value: colStone }, uShaft: { value: new THREE.Vector2(feetY + 0.98, feetY + shaftTop) }, uDrum: { value: 1.7 } },
    });
    mats.push(colMat);
    const block = stone(colStone.clone().multiplyScalar(0.8), [2, 1]);
    const metal = stone(new THREE.Color(0.16, 0.12, 0.08), [1, 1]);
    const rows = lowQuality ? 4 : 6;
    for (const sx of [-1, 1])
      for (let i = 0; i < rows; i++) {
        const x = sx * (ctx.visW * 0.42 + 1.6 + i * 0.15),
          z = 1.5 - i * 5.5;
        const col = new THREE.Mesh(colGeo, colMat);
        col.position.set(x, feetY, z);
        scene.add(col);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.5, 1.8), block);
        plinth.position.set(x, feetY + 0.25, z);
        scene.add(plinth);
        const abacus = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.34, 1.95), block);
        abacus.position.set(x, capY + 0.17, z);
        scene.add(abacus);
        // architrave running along the colonnade
        if (i < rows - 1) {
          const arch = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 5.5), block);
          arch.position.set(x, capY + 0.34 + 0.45, z - 2.75);
          scene.add(arch);
        }
        if (i < 3) banner(x - sx * 0.68, capY - 0.5, z + 0.0, 1.0, visH * 0.75);
        if (i % 2 === 0) {
          // brazier: a slim bronze stand with a wide bowl
          const bx = x - sx * 1.15;
          const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 1.9, 8), metal);
          stand.position.set(bx, feetY + 0.95, z);
          scene.add(stand);
          const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.12, 12), metal);
          foot.position.set(bx, feetY + 0.06, z);
          scene.add(foot);
          const bowl = new THREE.Mesh(
            new THREE.LatheGeometry([new THREE.Vector2(0.04, 0), new THREE.Vector2(0.22, 0.05), new THREE.Vector2(0.42, 0.22), new THREE.Vector2(0.48, 0.34), new THREE.Vector2(0.44, 0.36)], 16),
            metal,
          );
          bowl.position.set(bx, feetY + 1.9, z);
          scene.add(bowl);
          addFire(bx, feetY + 2.2, z, 1.2);
        }
      }
    // the far wall with the bronze door
    const gateMat = new THREE.ShaderMaterial({
      vertexShader: SURF_VERT,
      fragmentShader: GATE_FRAG,
      uniforms: { ...lit, uStone: { value: new THREE.Color(0.3, 0.28, 0.27) } },
    });
    mats.push(gateMat);
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(60, 37), gateMat);
    gate.position.set(0, feetY + 14, -28);
    scene.add(gate);
    // steps leading up to the door
    for (let s = 0; s < 4; s++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(16 - s * 1.6, 0.32, 1.2), block);
      st.position.set(0, feetY + 0.16 + s * 0.32, -27.4 + s * -0.0 + (3 - s) * 1.0);
      scene.add(st);
    }
    // two great braziers flanking the door
    for (const sx of [-1, 1]) {
      const ped = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.4, 1.2), block);
      ped.position.set(sx * 7.5, feetY + 1.2, -25);
      scene.add(ped);
      addFire(sx * 7.5, feetY + 2.45, -25, 1.9);
    }
    // the central shaft from an opening in the roof
    const sc = cone(R * 0.55, R * 1.25, visH * 1.9, new THREE.Color(1.0, 0.93, 0.8), 0, 0);
    shaftMat = sc.m;
    const shaft2 = new THREE.Mesh(sc.g, sc.m);
    shaft2.position.set(0, feetY + (visH * 1.9) / 2, -0.6);
    scene.add(shaft2);
    // side walls with tall arched niches behind the colonnades
    const nicheMat = new THREE.ShaderMaterial({
      vertexShader: SURF_VERT,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vP, vN; varying vec2 vUv;
        uniform vec3 uStone;
        ${NOISE}
        ${LIGHTING}
        void main(){
          vec2 a = vec2(vUv.x * 6.0, vUv.y);
          vec2 f = fract(a);
          vec2 ap = vec2((f.x - 0.5) * 2.2, vUv.y - 0.55);
          float arch = ap.y < 0.0 ? step(abs(ap.x), 0.6) * step(0.06, vUv.y) : step(length(vec2(ap.x, ap.y * 1.6)), 0.6);
          vec2 bl = vec2(vUv.x * 40.0, vUv.y * 22.0); bl.x += 0.5 * mod(floor(bl.y), 2.0);
          vec2 bf = fract(bl);
          float mort = smoothstep(0.0, 0.06, bf.y) * smoothstep(0.0, 0.06, 1.0 - bf.y) * smoothstep(0.0, 0.04, bf.x) * smoothstep(0.0, 0.04, 1.0 - bf.x);
          vec3 albedo = uStone * (0.55 + 0.45 * fbm2(vUv * vec2(40.0, 12.0))) * (0.5 + 0.5 * mort) * ao(vP);
          vec3 N = bumped(vP, normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0), mort * 0.5, 1.0);
          vec3 c = light(vP, N, albedo) * (1.0 - arch * 0.8);
          gl_FragColor = vec4(fogged(c, vP), 1.0);
        }`,
      side: THREE.DoubleSide,
      uniforms: { ...lit, uStone: { value: new THREE.Color(0.24, 0.22, 0.22) } },
    });
    mats.push(nicheMat);
    for (const sx of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(34, visH * 2.6), nicheMat);
      wall.rotation.y = (sx * Math.PI) / 2;
      wall.position.set(sx * (ctx.visW * 0.42 + 4.2), feetY + visH * 1.3 - 0.04, -12);
      scene.add(wall);
    }
    // moonlight through high windows: slanted volumetric shafts crossing the hall
    const moon = new THREE.Color(0.5, 0.64, 1.0);
    lightRay(-3.2, feetY + visH * 0.95, -6, 2.2, visH * 2.6, 0.32, moon, 0.26);
    lightRay(3.6, feetY + visH * 0.95, -11, 2.6, visH * 2.8, -0.28, moon, 0.22);
    lightRay(-1.2, feetY + visH * 1.0, -17, 3.0, visH * 3.0, 0.22, moon, 0.18);
    // layered fog: low warm haze near the fires, cooler mist further back
    fogSheet(-2, feetY + 0.9, 40, 3.2, new THREE.Color(0.3, 0.18, 0.11), 0.28);
    fogSheet(-9, feetY + 1.8, 50, 5.5, new THREE.Color(0.14, 0.17, 0.26), 0.26);
    fogSheet(-18, feetY + 3.0, 60, 9, new THREE.Color(0.11, 0.14, 0.22), 0.24);
    // ceiling beams above (mostly lost in darkness, they frame the light shaft)
    const beam = stone(new THREE.Color(0.22, 0.2, 0.19), [8, 1]);
    for (let i = 0; i < rows; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(ctx.visW * 1.4 + 6, 0.9, 1.0), beam);
      b.position.set(0, feetY + visH * 1.62, 1.5 - i * 5.5);
      scene.add(b);
    }
  } else {
    // ---------------------------------------------------------- colosseum
    const ringR = 17,
      cz = -9,
      tierH = 3.2,
      wallTop = feetY + tierH * 2,
      wallStone = new THREE.Color(0.52, 0.4, 0.3),
      arches = 56;
    const tierMat = new THREE.ShaderMaterial({
      vertexShader: SURF_VERT,
      fragmentShader: TIER_FRAG,
      side: THREE.BackSide,
      uniforms: { ...lit, uStone: { value: wallStone }, uArches: { value: arches } },
    });
    mats.push(tierMat);
    const seg = lowQuality ? 56 : 112;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(ringR, ringR, tierH * 2, seg, 1, true), tierMat);
    wall.position.set(0, feetY + tierH, cz);
    scene.add(wall);
    // pilasters between the arches and cornices between the tiers — real geometry so they catch light
    const far: number[] = [];
    for (let k = 0; k < arches; k++) {
      const th = (k / arches) * Math.PI * 2;
      if (Math.cos(th) < -0.15) far.push(th);
    }
    const pil = stone(wallStone.clone().multiplyScalar(1.05), [1, 6]);
    const pilMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, tierH * 2, 0.34), pil, far.length);
    pil.vertexShader = INST_VERT;
    const m4 = new THREE.Matrix4(),
      qq = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0);
    far.forEach((th, i) => {
      const rr = ringR - 0.16;
      qq.setFromAxisAngle(up, th);
      m4.compose(new THREE.Vector3(Math.sin(th) * rr, feetY + tierH, cz + Math.cos(th) * rr), qq, new THREE.Vector3(1, 1, 1));
      pilMesh.setMatrixAt(i, m4);
    });
    scene.add(pilMesh);
    const corn = stone(wallStone.clone().multiplyScalar(1.1), [arches * 2, 1], THREE.BackSide);
    for (const [y, rr, h] of [
      [feetY + tierH, ringR - 0.38, 0.3],
      [wallTop - 0.1, ringR - 0.45, 0.4],
    ] as const) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, h, seg, 1, true), corn);
      c.position.set(0, y, cz);
      scene.add(c);
    }
    // the low podium wall around the sand
    const pod = stone(new THREE.Color(0.32, 0.25, 0.2), [arches * 3, 2], THREE.BackSide);
    const podium = new THREE.Mesh(new THREE.CylinderGeometry(ringR - 2.2, ringR - 2.2, 1.3, seg, 1, true), pod);
    podium.position.set(0, feetY + 0.65, cz);
    scene.add(podium);
    const podCap = new THREE.Mesh(new THREE.CylinderGeometry(ringR - 2.3, ringR - 2.3, 0.14, seg, 1, true), corn);
    podCap.position.set(0, feetY + 1.32, cz);
    scene.add(podCap);
    // the stands with the crowd above the arcades
    crowdMat = new THREE.ShaderMaterial({
      vertexShader: SURF_VERT,
      fragmentShader: CROWD_FRAG,
      side: THREE.BackSide,
      uniforms: { ...lit, uStone: { value: wallStone }, uCheer: { value: 0 } },
    });
    mats.push(crowdMat);
    const stands = new THREE.Mesh(new THREE.CylinderGeometry(ringR + 10, ringR + 0.2, 6.5, seg, 1, true), crowdMat);
    stands.position.set(0, wallTop + 3.25, cz);
    scene.add(stands);
    // torches on the podium wall
    const metal = stone(new THREE.Color(0.14, 0.1, 0.07), [1, 1]);
    const n = lowQuality ? 6 : 8;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (0.18 + (0.64 * i) / (n - 1));
      const rr = ringR - 2.4,
        x = Math.cos(a) * rr,
        z = cz - Math.sin(a) * rr;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.4, 6), metal);
      pole.position.set(x, feetY + 1.3 + 0.7, z);
      scene.add(pole);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.1, 0.24, 10), metal);
      cup.position.set(x, feetY + 2.7, z);
      scene.add(cup);
      addFire(x, feetY + 2.78, z, 0.85);
    }
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.22 + (0.56 * i) / 6);
      banner(Math.cos(a) * (ringR - 0.5), wallTop - 0.3, cz - Math.sin(a) * (ringR - 0.5), 1.3, 2.4, Math.PI / 2 - a);
    }
    // stadium spotlights from the top of the walls: sweep the sand, then swing onto the hero
    const lampY = wallTop + 1.4;
    for (const [sx, z] of [
      [-1, -15],
      [1, -15],
      [-1, -4],
      [1, -4],
    ] as const) {
      const len = 16,
        rTop = 0.12,
        rBot = 2.0;
      const c = cone(rTop, rBot, len, new THREE.Color(0.85, 0.88, 1.0), 0.35, 1);
      c.g.translate(0, -len / 2, 0); // tip at the lamp
      const pivot = new THREE.Object3D();
      pivot.position.set(sx * 10, lampY, z);
      pivot.add(new THREE.Mesh(c.g, c.m));
      scene.add(pivot);
      glowSprite(sx * 10, lampY, z, 1.4);
      const lamp = pivot.position.clone();
      const aim = Math.atan((0 - lamp.x) / (lamp.y - feetY));
      sweepers.push({ pivot, lamp, base: aim * 0.55, aim, phase: Math.random() * 6, len, rTop, rBot, m: c.m });
    }
    floorMat.uniforms.uSpotN.value = sweepers.length;
    fogSheet(-4, feetY + 0.8, 50, 3.4, new THREE.Color(0.3, 0.17, 0.11), 0.26);
    fogSheet(-12, feetY + 2.2, 60, 6, new THREE.Color(0.18, 0.14, 0.2), 0.22);
    skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uBolt: { value: 0 }, uBoltX: { value: 0.3 }, uGlow: { value: glow } },
    });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(160, 60), skyMat);
    sky.position.set(0, feetY + 20, -62);
    sky.renderOrder = -1;
    scene.add(sky);
  }
  let emberMat: THREE.ShaderMaterial | null = null;
  if (emberSources.length && !lowQuality) {
    const per = 14,
      pos: number[] = [],
      seed: number[] = [];
    for (const f of emberSources)
      for (let k = 0; k < per; k++) {
        pos.push(f.x + (Math.random() - 0.5) * 0.5, f.y, f.z + (Math.random() - 0.5) * 0.4);
        seed.push(Math.random(), Math.random(), Math.random());
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 3));
    emberMat = new THREE.ShaderMaterial({
      vertexShader: EMBER_VERT,
      fragmentShader: EMBER_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uScale: { value: 60 } },
    });
    const pts = new THREE.Points(g, emberMat);
    pts.frustumCulled = false;
    scene.add(pts);
  }
  // the nearest fires light the scene (the light loop is capped at 8)
  lit.uFireN.value = fires.length;
  fires.forEach((f, i) => lit.uFire.value[i].copy(f));
  void heroY;

  // ------------------------------------------------------------ mirror camera
  const vcam = new THREE.PerspectiveCamera();
  const camPos = new THREE.Vector3(),
    look = new THREE.Vector3(),
    upV = new THREE.Vector3(),
    rot = new THREE.Matrix4(),
    size = new THREE.Vector2(),
    clear = new THREE.Color();
  const mirrorY = feetY - 0.04;

  let nextBolt = 1.5 + Math.random() * 2,
    bolt = 0,
    struck = false;
  return {
    update(t, on, sinceBurst) {
      lit.uTime.value = t;
      lit.uOn.value = on;
      lit.uFlash.value = sinceBurst > 0 ? Math.exp(-sinceBurst * 5) : 0;
      // the fires flare up with the reveal, then settle
      const flare = sinceBurst > 0 ? Math.exp(-sinceBurst * 1.8) : 0;
      lit.uFireBoost.value = 1 + flare * 0.9;
      floorMat.uniforms.uSince.value = sinceBurst > 0 ? sinceBurst : 0;
      for (const m of fireMats) {
        m.uniforms.uTime.value = t;
        m.uniforms.uBoost.value = 1 + flare * 0.8;
      }
      for (const f of fireQuads) f.q.scale.set(f.s * (1 + flare * 0.25), f.s * (1 + flare * 0.6), 1);
      for (const m of atmoMats) m.uniforms.uTime.value = t;
      for (const m of coneMats) m.uniforms.uTime.value = t;
      if (emberMat) emberMat.uniforms.uTime.value = t;
      // spotlights: lazy sweeps, converging on the hero for a few seconds after the reveal
      const conv = sinceBurst > -0.25 ? Math.min(1, (sinceBurst + 0.25) / 0.5) * (1 - Math.min(1, Math.max(0, sinceBurst - 3.2) / 1.5)) : 0;
      const cv = conv * conv * (3 - 2 * conv);
      sweepers.forEach((sw, i) => {
        const a = sw.base + Math.sin(t * 0.45 + sw.phase) * 0.32;
        const ang = a + (sw.aim - a) * cv;
        sw.pivot.rotation.z = ang;
        const drop = sw.lamp.y - feetY,
          dist = drop / Math.cos(ang);
        sw.m.uniforms.uI.value = 0.3 + 0.25 * cv;
        spots[i].set(sw.lamp.x + Math.tan(ang) * drop, sw.lamp.z, sw.rTop + ((sw.rBot - sw.rTop) * Math.min(dist, sw.len)) / sw.len + 0.4, 0.5 + 0.5 * cv);
      });
      if (crowdMat) crowdMat.uniforms.uCheer.value = on * (0.55 + 0.45 * Math.exp(-Math.max(0, sinceBurst) * 0.4));
      if (shaftMat) {
        shaftMat.uniforms.uTime.value = t;
        shaftMat.uniforms.uI.value = 0.03 + 0.05 * on + (sinceBurst > 0 ? Math.exp(-sinceBurst * 3) * 0.12 : 0);
      }
      if (skyMat) {
        // a strike right at the reveal, then the storm keeps rumbling
        if ((sinceBurst > 0 && !struck) || t > nextBolt) {
          struck = struck || sinceBurst > 0;
          bolt = 1;
          skyMat.uniforms.uBoltX.value = 0.15 + Math.random() * 0.7;
          nextBolt = t + 3 + Math.random() * 3;
        }
        bolt *= 0.88;
        const b = bolt * (0.55 + 0.45 * Math.sin(t * 60)) * (bolt > 0.5 ? 1 : 0.6);
        skyMat.uniforms.uTime.value = t;
        skyMat.uniforms.uBolt.value = b;
        lit.uBolt.value = b * 0.5;
      }
    },
    prerender(r, camera) {
      if (!rtRefl) return;
      r.getDrawingBufferSize(size);
      const w = Math.max(2, Math.round(size.x * 0.33)),
        h = Math.max(2, Math.round(size.y * 0.33));
      if (rtRefl.width !== w || rtRefl.height !== h) rtRefl.setSize(w, h);
      // mirror the camera in the floor plane
      camera.updateMatrixWorld();
      camPos.setFromMatrixPosition(camera.matrixWorld);
      rot.extractRotation(camera.matrixWorld);
      look.set(0, 0, -1).applyMatrix4(rot);
      upV.set(0, 1, 0).applyMatrix4(rot);
      vcam.position.set(camPos.x, 2 * mirrorY - camPos.y, camPos.z);
      look.y = -look.y;
      upV.y = -upV.y;
      vcam.up.copy(upV);
      vcam.lookAt(look.add(vcam.position));
      vcam.updateMatrixWorld();
      vcam.projectionMatrix.copy(camera.projectionMatrix);
      vcam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
      floor.visible = false;
      r.getClearColor(clear);
      const alpha = r.getClearAlpha();
      r.setRenderTarget(rtRefl);
      r.setClearColor(lit.uFogCol.value, 1);
      r.clear();
      r.render(scene, vcam);
      r.setClearColor(clear, alpha);
      floor.visible = true;
    },
    dispose() {
      rtRefl?.dispose();
    },
  };
}

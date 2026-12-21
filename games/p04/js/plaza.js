// The frozen plaza: paving, houses, fountain (glass sculpture <-> real water), planters,
// flag poles (boards <-> cloth), bunting.
import * as THREE from '../lib/three.module.min.js';
import { softU, SOFT_GLSL, softMaterial } from './soft.js';
import { patchMaterial, srgb, NOISE_GLSL } from './materials.js';
import { WIND_GLSL } from './wind.js';
import { Flag } from './cloth.js';

export const FOUNTAIN = new THREE.Vector3(-3.7, 0, -7.5);
export const PLANTERS = [38, -38, 98, -98, 152, -152].map((d) => { const a = (d * Math.PI) / 180; return new THREE.Vector3(Math.sin(a) * 3.35, 0, Math.cos(a) * 3.35); });
export const POLES = [[3.3, -5.9], [-8.4, -7.0], [9.6, -3.0], [-9.9, -0.4], [7.4, 6.4], [-7.4, 6.4]].map(([x, z]) => new THREE.Vector3(x, 0, z));
export const R_PLAZA = 21;
export const POLE_H = 4.3;

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ------------------------------------------------------------------ geometry builder (flat shaded parts)
class Builder {
  constructor() { this.P = []; this.N = []; this.C = []; this.m = new THREE.Matrix4(); this.nm = new THREE.Matrix3(); this.v = new THREE.Vector3(); this.n = new THREE.Vector3(); }
  set(m) { this.m.copy(m); this.nm.getNormalMatrix(m); return this; }
  tri(a, b, c, col, alpha = 1) {
    const n = this.n.subVectors(b, a).cross(this.v.subVectors(c, a)).normalize().clone();
    for (const p of [a, b, c]) { this.v.copy(p).applyMatrix4(this.m); this.P.push(this.v.x, this.v.y, this.v.z); this.n.copy(n).applyMatrix3(this.nm).normalize(); this.N.push(this.n.x, this.n.y, this.n.z); this.C.push(col.r, col.g, col.b, alpha); }
  }
  quad(a, b, c, d, col, alpha) { this.tri(a, b, c, col, alpha); this.tri(a, c, d, col, alpha); }
  box(cx, cy, cz, sx, sy, sz, col, alpha = 1) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    this.quad(V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1), col, alpha);
    this.quad(V(x1, y0, z0), V(x0, y0, z0), V(x0, y1, z0), V(x1, y1, z0), col, alpha);
    this.quad(V(x1, y0, z1), V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1), col, alpha);
    this.quad(V(x0, y0, z0), V(x0, y0, z1), V(x0, y1, z1), V(x0, y1, z0), col, alpha);
    this.quad(V(x0, y1, z1), V(x1, y1, z1), V(x1, y1, z0), V(x0, y1, z0), col, alpha);
    this.quad(V(x0, y0, z0), V(x1, y0, z0), V(x1, y0, z1), V(x0, y0, z1), col, alpha);
  }
  // gabled roof: ridge along z
  roof(cx, y, cz, w, h, d, col) {
    const V = (x, yy, z) => new THREE.Vector3(x, yy, z);
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    this.quad(V(x0, y, z1), V(cx, y + h, z1), V(cx, y + h, z0), V(x0, y, z0), col);
    this.quad(V(x1, y, z0), V(cx, y + h, z0), V(cx, y + h, z1), V(x1, y, z1), col);
    this.tri(V(x0, y, z1), V(x1, y, z1), V(cx, y + h, z1), col);
    this.tri(V(x1, y, z0), V(x0, y, z0), V(cx, y + h, z0), col);
    this.quad(V(x0, y, z0), V(x1, y, z0), V(x1, y, z1), V(x0, y, z1), col);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 4));
    return g;
  }
}

// ------------------------------------------------------------------ ground
function makeGround() {
  const geo = new THREE.CircleGeometry(140, 96); geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  patchMaterial(mat, {
    key: 'ground', uniforms: { ...softU, uTime: softU.uTime },
    fragPars: SOFT_GLSL + /* glsl */ `
      uniform float uTime;
      vec3 gN; `,
    color: /* glsl */ `
      float sf = softAt(vWorldPos.xz);
      {
        vec2 p = vWorldPos.xz; float r = length(p), a = atan(p.x, p.y);
        float inPlaza = smoothstep(${(R_PLAZA + 0.4).toFixed(1)}, ${(R_PLAZA - 0.2).toFixed(1)}, r);
        // radial cobbles
        float rw = 0.46; float ri = floor(r / rw), rf = fract(r / rw);
        float nb = max(6.0, floor(6.2831853 * (ri + 0.5) * rw / 0.56));
        float aa = a / 6.2831853 * nb + hash21(vec2(ri, 3.0)) * 5.0;
        float ai = floor(aa), af = fract(aa);
        vec2 q = vec2(af - 0.5, rf - 0.5);
        float mort = smoothstep(0.4, 0.48, max(abs(q.x), abs(q.y)));
        float h = hash21(vec2(ai, ri)), h2 = hash21(vec2(ri, ai) + 7.7);
        // alive: warm sandstone with rosy / honey tiles and a flower rosette around the centre
        vec3 stone = mix(vec3(0.66, 0.56, 0.45), vec3(0.82, 0.71, 0.58), h);
        stone = mix(stone, vec3(0.80, 0.55, 0.5), step(0.8, h2) * 0.6);
        float pet = abs(sin(a * 4.0));                       // 8-petal rosette
        float ros = smoothstep(0.08, -0.08, r - (1.3 + 1.5 * pow(pet, 0.7))) * step(0.62, r);
        float ros2 = smoothstep(0.08, -0.08, r - (0.9 + 0.8 * pow(abs(cos(a * 4.0)), 0.7)));
        stone = mix(stone, mix(vec3(0.86, 0.47, 0.56), vec3(0.93, 0.7, 0.36), ros2), ros * 0.8);
        float band = smoothstep(0.14, 0.08, abs(r - 3.9)) + smoothstep(0.2, 0.12, abs(r - 13.6)) + smoothstep(0.22, 0.14, abs(r - ${(R_PLAZA - 0.5).toFixed(1)}));
        stone = mix(stone, vec3(0.9, 0.8, 0.66), clamp(band, 0.0, 1.0) * 0.8);
        vec3 moss = mix(vec3(0.36, 0.42, 0.2), vec3(0.5, 0.4, 0.26), vnoise(p * 2.3));
        vec3 soft = mix(stone * (0.9 + 0.14 * vnoise(p * 9.0)), moss, mort * (0.55 + 0.45 * vnoise(p * 1.1)));
        // meadow outside the plaza
        vec3 grass = mix(vec3(0.32, 0.55, 0.2), vec3(0.5, 0.7, 0.28), fbm2(p * 0.35)) * (0.85 + 0.3 * vnoise(p * 6.0));
        soft = mix(grass, soft, inPlaza);
        // frozen: glossy plastic checker tiles, mould seams
        float chk = step(0.5, fract((ai + ri) * 0.5));
        vec3 froz = mix(vec3(0.52, 0.58, 0.7), vec3(0.66, 0.71, 0.82), chk) * (1.0 - 0.3 * mort);
        froz = mix(vec3(0.5, 0.6, 0.6) * (0.92 + 0.08 * step(0.5, fract(p.x * 0.25))), froz, inPlaza);
        diffuseColor.rgb = mix(froz, soft, sf);
        pmRough = mix(0.16, mix(0.95, 0.78, inPlaza), sf);
        // rounded stones (alive) vs flat (frozen)
        gN = vec3(q.x, 0.0, q.y) * smoothstep(0.25, 0.5, max(abs(q.x), abs(q.y))) * 1.6 * sf * inPlaza;
        // travelling front of the soft wind + faint ember on the frontier
        float front = exp(-pow((r - uRingR) / 0.5, 2.0)) * uRingA;
        float edge = exp(-pow(softEdge(p) / 0.16, 2.0)) * (0.25 + 0.75 * uRingA);
        pmEmissive = vec3(1.0, 0.82, 0.62) * (front * 0.55 + edge * 0.5);
      }`,
    normal: /* glsl */ `
      { vec3 wn = normalize(vec3(-gN.x, 1.0, -gN.z)); normal = normalize(transformDirection(wn, viewMatrix)); }`,
  });
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true;
  return m;
}

// ------------------------------------------------------------------ houses
function makeHouses() {
  const b = new Builder(), rnd = rng(77);
  const plaster = [srgb(1.0, 0.9, 0.74), srgb(1.0, 0.8, 0.72), srgb(0.78, 0.9, 0.8), srgb(0.76, 0.86, 0.96), srgb(0.9, 0.82, 0.95), srgb(1.0, 0.94, 0.62), srgb(1.0, 0.85, 0.85)];
  const roofs = [srgb(0.78, 0.33, 0.25), srgb(0.36, 0.42, 0.6), srgb(0.55, 0.28, 0.42), srgb(0.85, 0.45, 0.3)];
  const timber = srgb(0.42, 0.27, 0.18), glass = srgb(1.0, 0.86, 0.55), door = srgb(0.5, 0.3, 0.2), white = srgb(0.97, 0.95, 0.9);
  const N = 15;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + 0.2, R = R_PLAZA + 4.2 + rnd() * 1.6;
    p.set(Math.sin(a) * R, 0, Math.cos(a) * R);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a + Math.PI + (rnd() - 0.5) * 0.15);   // face the centre (+z local = front)
    b.set(m.compose(p, q, s));
    const w = 5.2 + rnd() * 2.4, h = 4.2 + rnd() * 2.6, d = 5.5, rh = 2.4 + rnd() * 1.6;
    const pc = plaster[i % plaster.length], rc = roofs[(i * 3) % roofs.length];
    b.box(0, h / 2, 0, w, h, d, pc);
    b.box(0, 0.25, 0, w + 0.2, 0.5, d + 0.2, srgb(0.7, 0.64, 0.58));                     // stone footing
    // roof with overhang (ridge runs left-right so the gable faces sideways; add a front dormer)
    const rm = new THREE.Matrix4().compose(p, q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2)), s);
    b.set(rm); b.roof(0, h, 0, d + 1.0, rh, w + 0.8, rc); b.set(m);
    b.box(w * 0.28, h + rh * 0.75, -0.6, 0.7, rh * 0.9, 0.7, srgb(0.72, 0.5, 0.42));     // chimney
    // timber frame
    const zf = d / 2 + 0.04;
    for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) b.box(x, h / 2, zf, 0.24, h, 0.1, timber);
    b.box(0, h - 0.12, zf, w, 0.24, 0.1, timber); b.box(0, h * 0.52, zf, w, 0.2, 0.1, timber);
    // door + windows (alpha 0 = glowing glass)
    const dx = (rnd() - 0.5) * (w - 2.4);
    b.box(dx, 1.05, zf + 0.02, 1.1, 2.1, 0.12, door); b.box(dx, 2.2, zf + 0.02, 1.3, 0.18, 0.16, timber);
    b.box(dx + 0.35, 1.05, zf + 0.1, 0.1, 0.1, 0.1, srgb(1, 0.8, 0.3));
    const nw = w > 6.4 ? 3 : 2;
    for (let k = 0; k < nw; k++) {
      const wx = ((k + 0.5) / nw - 0.5) * (w - 1.0);
      for (const wy of [h * 0.76, h * 0.3]) {
        if (wy < 2.6 && Math.abs(wx - dx) < 1.3) continue;
        b.box(wx, wy, zf, 1.0, 1.15, 0.08, white); b.box(wx, wy, zf + 0.03, 0.8, 0.95, 0.08, glass, 0);
        b.box(wx, wy, zf + 0.06, 0.07, 0.95, 0.06, white); b.box(wx, wy, zf + 0.06, 0.8, 0.07, 0.06, white);
        b.box(wx, wy - 0.72, zf + 0.14, 1.1, 0.22, 0.3, timber);                        // flower box
        for (let f = 0; f < 5; f++) b.box(wx - 0.44 + f * 0.22, wy - 0.52, zf + 0.16, 0.17, 0.17, 0.17, [srgb(1, 0.4, 0.55), srgb(1, 0.85, 0.3), srgb(0.95, 0.5, 0.9)][(f + k + i) % 3]);
      }
    }
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  softMaterial(mat, {
    key: 'house',
    color: /* glsl */ `
      #ifdef USE_COLOR_ALPHA
        float glassM = 1.0 - vColor.a;
        pmEmissive = diffuseColor.rgb * glassM * (0.25 + 1.6 * uDusk);
        pmRough = mix(0.82, 0.15, glassM);
      #endif`,
  });
  const mesh = new THREE.Mesh(b.build(), mat); mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

// ------------------------------------------------------------------ fountain
const DROP_VERT = /* glsl */ `
uniform float uTime, uPow, uOn;
${WIND_GLSL}
attribute vec3 aP0; attribute vec3 aV0; attribute vec4 aData;   // life, phase, size, group(0 jet,1 spill,2 arc)
varying vec3 vN; varying vec3 vV; varying float vFade;
void main(){
  float boost = aData.w < 0.5 || aData.w > 1.5 ? sqrt(max(uPow, 0.01)) : 1.0;
  float life = aData.x * boost;
  float tau = fract((uTime + aData.y * life) / life) * life;
  vec3 v0 = aV0 * boost;
  vec3 c = aP0 + v0 * tau + vec3(0.0, -4.9, 0.0) * tau * tau;
  vec3 w = windAt(c + vec3(0.0, 0.0, 0.0));
  c += w * tau * tau * 0.22;
  vec3 vel = v0 + vec3(0.0, -9.8, 0.0) * tau;
  float sp = length(vel);
  vec3 dir = vel / max(sp, 1e-3);
  // stretch the bead along its velocity
  float st = 1.0 + sp * 0.45;
  vec3 lp = position * aData.z * (0.6 + 0.4 * uOn);
  lp += dir * dot(lp, dir) * (st - 1.0);
  vFade = smoothstep(0.0, 0.06, tau) * uOn * step(aData.y, uPow + 0.25);
  vec4 mv = viewMatrix * vec4((modelMatrix * vec4(c, 1.0)).xyz + lp * vFade, 1.0);
  vN = normalize(normalMatrix * normal); vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const DROP_FRAG = /* glsl */ `
#include <common>
uniform vec3 uSky, uSun, uSunDirV;
varying vec3 vN; varying vec3 vV; varying float vFade;
void main(){
  if (vFade < 0.01) discard;
  vec3 N = normalize(vN), V = normalize(vV);
  float f = pow(1.0 - saturate(dot(N, V)), 2.0);
  vec3 col = mix(vec3(0.7, 0.9, 1.0) * uSky * 1.2, uSky * 1.6 + 0.4, f);
  float sp = pow(saturate(dot(N, normalize(uSunDirV + V))), 60.0);
  col += uSun * sp * 1.2;
  gl_FragColor = vec4(col, 0.85);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const WATER_VERT = /* glsl */ `
varying vec3 vW; varying vec3 vVp;
void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vVp = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const WATER_FRAG = /* glsl */ `
#include <common>
uniform float uTime, uSoft; uniform vec3 uSky, uSun, uSunDir, uCenter;
varying vec3 vW; varying vec3 vVp;
${NOISE_GLSL}
void main(){
  vec2 p = vW.xz - uCenter.xz; float r = length(p);
  // alive: rings spreading from where the falling water lands + wind chop
  float h1 = sin(r * 14.0 - uTime * 6.0) * 0.5 + sin((r - 1.15) * 22.0 - uTime * 9.0) * 0.35 * smoothstep(2.6, 1.0, r);
  vec2 g = normalize(p + 1e-4) * (cos(r * 14.0 - uTime * 6.0) * 0.16 + cos((r - 1.15) * 22.0 - uTime * 9.0) * 0.14);
  g += (vec2(vnoise(vW.xz * 6.0 + uTime * 0.8), vnoise(vW.zx * 6.0 - uTime * 0.7)) - 0.5) * 0.35;
  // frozen: cut-glass facets
  vec2 cell = floor(vW.xz * 3.2); vec2 fz = (vec2(hash21(cell), hash21(cell + 9.1)) - 0.5) * 0.9;
  vec2 gg = mix(fz, g, uSoft);
  vec3 N = normalize(vec3(-gg.x, 1.0, -gg.y));
  vec3 V = normalize(cameraPosition - vW);
  float f = 0.04 + 0.96 * pow(1.0 - saturate(dot(N, V)), 4.0);
  vec3 deep = mix(vec3(0.62, 0.72, 0.8), vec3(0.08, 0.42, 0.5), uSoft);
  vec3 refl = mix(uSky * 0.9, uSky * 1.6, saturate(reflect(-V, N).y));
  vec3 col = mix(deep * (0.5 + 0.5 * uSky), refl, f);
  col += uSun * pow(saturate(dot(N, normalize(uSunDir + V))), mix(30.0, 220.0, uSoft)) * mix(0.5, 2.5, uSoft);
  // foam where the water falls in
  float foam = smoothstep(0.75, 1.0, vnoise(p * 9.0 - uTime * 1.5)) * (exp(-pow((r - 1.2) / 0.22, 2.0)) + exp(-pow((r - 0.66) / 0.14, 2.0))) * uSoft;
  col = mix(col, vec3(1.0), foam * 0.7);
  gl_FragColor = vec4(col, mix(0.92, 0.82, uSoft));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeFountain(shared) {
  const g = new THREE.Group(); g.position.copy(FOUNTAIN);
  const prof = [[2.2, 0], [2.78, 0], [2.84, 0.1], [2.72, 0.5], [2.86, 0.58], [2.84, 0.7], [2.56, 0.7], [2.45, 0.6], [2.45, 0.14], [0.6, 0.14], [0.52, 0.32], [0.3, 0.5], [0.24, 1.0], [0.4, 1.16], [1.0, 1.26], [1.22, 1.43], [1.17, 1.48], [0.95, 1.37], [0.22, 1.31], [0.16, 1.8], [0.3, 1.9], [0.58, 1.98], [0.69, 2.13], [0.65, 2.17], [0.5, 2.08], [0.13, 2.04], [0.1, 2.3], [0.19, 2.38], [0.08, 2.5], [0.001, 2.64]];
  const lathe = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 56);
  const stoneMat = new THREE.MeshStandardMaterial({ color: srgb(0.9, 0.86, 0.78), roughness: 0.75 });
  softMaterial(stoneMat, { key: 'stone', color: /* glsl */ `diffuseColor.rgb *= 0.88 + 0.2 * fbm2(vWorldPos.xz * 3.0 + vWorldPos.y * 2.0);` });
  const stone = new THREE.Mesh(lathe, stoneMat); stone.castShadow = true; stone.receiveShadow = true; g.add(stone);

  // water surfaces
  const wU = { uTime: shared.uTime, uSoft: { value: 0 }, uSky: shared.uAmbSky, uSun: shared.uLightColor, uSunDir: { value: shared.lightDirWorld }, uCenter: { value: FOUNTAIN } };
  const waterMat = new THREE.ShaderMaterial({ vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, uniforms: wU, transparent: true });
  for (const [r, y] of [[2.46, 0.57], [1.14, 1.41], [0.63, 2.11]]) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(r, 48), waterMat); d.rotation.x = -Math.PI / 2; d.position.y = y; g.add(d);
  }

  // frozen water: glass sculpture of the jets
  const glassMat = new THREE.MeshPhysicalMaterial({ color: srgb(0.78, 0.9, 1.0), roughness: 0.06, transparent: true, opacity: 0.6, envMapIntensity: 2.2, clearcoat: 1, clearcoatRoughness: 0.05, flatShading: true });
  const glass = new THREE.Group(); g.add(glass);
  const arcs = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    const p0 = new THREE.Vector3(Math.cos(a) * 2.3, 0.72, Math.sin(a) * 2.3), v0 = new THREE.Vector3(-Math.cos(a) * 2.0, 5.0, -Math.sin(a) * 2.0);
    arcs.push({ p0, v0, life: 0.85 });
    const pts = []; for (let k = 0; k <= 12; k++) { const t = (k / 12) * 0.85; pts.push(new THREE.Vector3(p0.x + v0.x * t, p0.y + v0.y * t - 4.9 * t * t, p0.z + v0.z * t)); }
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.055, 5), glassMat); glass.add(tube);
  }
  // central plume + frozen curtains under the bowl rims
  const plume = new THREE.Mesh(new THREE.LatheGeometry([[0.05, 2.5], [0.09, 3.0], [0.22, 3.25], [0.34, 3.2], [0.42, 2.95], [0.3, 3.05], [0.2, 2.9], [0.3, 2.6], [0.38, 2.3]].map(([r, y]) => new THREE.Vector2(r, y)), 9), glassMat); glass.add(plume);
  for (const [r, y0, y1] of [[1.19, 1.44, 0.6], [0.67, 2.14, 1.44]]) {
    const n = 26, pos = [];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 0.62) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      const yb = y1 + ((i * 7) % 5) * 0.03, rb = r + 0.2;
      pos.push(Math.cos(a0) * r, y0, Math.sin(a0) * r, Math.cos(am) * rb, yb, Math.sin(am) * rb, Math.cos(a1) * r, y0, Math.sin(a1) * r);
      pos.push(Math.cos(a0) * r, y0, Math.sin(a0) * r, Math.cos(am) * (rb - 0.07), yb, Math.sin(am) * (rb - 0.07), Math.cos(am) * rb, yb, Math.sin(am) * rb);
    }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.computeVertexNormals();
    const cm = new THREE.Mesh(cg, glassMat); cm.material.side = THREE.DoubleSide; glass.add(cm);
  }

  // live water: stateless ballistic droplets
  const rnd = rng(5);
  const P0 = [], V0 = [], D = [];
  const emit = (p, v, life, size, group) => { P0.push(p.x, p.y, p.z); V0.push(v.x, v.y, v.z); D.push(life, rnd(), size, group); };
  for (let i = 0; i < 1100; i++) { const a = rnd() * 6.283, s = Math.sqrt(rnd()) * 0.42, vy = 3.7 + rnd() * 0.5; emit(new THREE.Vector3(0, 2.62, 0), new THREE.Vector3(Math.cos(a) * s, vy, Math.sin(a) * s), (vy + Math.sqrt(vy * vy + 9.8)) / 9.8, 0.013 + rnd() * 0.017, 0); }
  for (let i = 0; i < 800; i++) { const a = rnd() * 6.283, s = 0.4 + rnd() * 0.25; emit(new THREE.Vector3(Math.cos(a) * 0.66, 2.14, Math.sin(a) * 0.66), new THREE.Vector3(Math.cos(a) * s, 0.15, Math.sin(a) * s), 0.4, 0.011 + rnd() * 0.012, 1); }
  for (let i = 0; i < 1400; i++) { const a = rnd() * 6.283, s = 0.55 + rnd() * 0.3; emit(new THREE.Vector3(Math.cos(a) * 1.18, 1.45, Math.sin(a) * 1.18), new THREE.Vector3(Math.cos(a) * s, 0.2, Math.sin(a) * s), 0.445, 0.012 + rnd() * 0.014, 1); }
  for (const arc of arcs) for (let i = 0; i < 130; i++) { const j = 1 + (rnd() - 0.5) * 0.06; emit(arc.p0, arc.v0.clone().multiplyScalar(j).add(new THREE.Vector3((rnd() - 0.5) * 0.12, 0, (rnd() - 0.5) * 0.12)), arc.life * j, 0.011 + rnd() * 0.012, 2); }
  const dg = new THREE.InstancedBufferGeometry().copy(new THREE.IcosahedronGeometry(1, 0));
  dg.instanceCount = D.length / 4;
  dg.setAttribute('aP0', new THREE.InstancedBufferAttribute(new Float32Array(P0), 3));
  dg.setAttribute('aV0', new THREE.InstancedBufferAttribute(new Float32Array(V0), 3));
  dg.setAttribute('aData', new THREE.InstancedBufferAttribute(new Float32Array(D), 4));
  const dU = { uTime: shared.uTime, uPow: { value: 1 }, uOn: { value: 0 }, uSky: shared.uAmbSky, uSun: shared.uLightColor, uSunDirV: { value: new THREE.Vector3() }, ...shared.windU };
  const drops = new THREE.Mesh(dg, new THREE.ShaderMaterial({ vertexShader: DROP_VERT, fragmentShader: DROP_FRAG, uniforms: dU, transparent: true, depthWrite: false }));
  drops.frustumCulled = false; drops.renderOrder = 3; drops.visible = false; g.add(drops);
  drops.onBeforeRender = (r, s, cam) => { dU.uSunDirV.value.copy(shared.lightDirWorld).transformDirection(cam.matrixWorldInverse); };

  // rainbow in the spray (a thin 3D arc)
  const rb = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.16, 6, 48, Math.PI), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uA: { value: 0 } },
    vertexShader: 'varying vec3 vP; varying vec3 vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `uniform float uA; varying vec3 vP; varying vec3 vN;
      void main(){ float t = clamp((length(vP.xy) - 3.24) / 0.32, 0.0, 1.0);
        vec3 c = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + t * 0.85 + 0.05));
        float fade = smoothstep(0.0, 0.5, vP.y) * sin(3.14159 * t);
        gl_FragColor = vec4(c * fade * uA * 0.2, 1.0); }`,
  }));
  rb.position.set(0, 0.6, -0.6); rb.scale.set(1, 1.0, 0.15); rb.renderOrder = 4; g.add(rb);

  const st = { soft: 0, pow: 0, t: 0, on: false };
  return {
    group: g, radius: Math.hypot(FOUNTAIN.x, FOUNTAIN.z),
    update(dt, softR) {
      if (!st.on && softR > Math.hypot(FOUNTAIN.x, FOUNTAIN.z) - 1.0) { st.on = true; st.t = 0; drops.visible = true; }
      if (!st.on) return false;
      const first = st.t === 0;
      st.t += dt;
      st.soft = Math.min(1, st.soft + dt * 2.2);
      wU.uSoft.value = st.soft; dU.uOn.value = st.soft;
      // eruption: big burst, then settle
      dU.uPow.value = st.t < 0.4 ? st.t / 0.4 * 2.3 : 1.0 + 1.3 * Math.exp(-(st.t - 0.4) / 2.4) + 0.08 * Math.sin(st.t * 0.9);
      const gs = Math.max(0, 1 - st.soft * 1.6);
      glassMat.opacity = 0.6 * gs; glass.visible = gs > 0.01; glass.scale.setScalar(1 + (1 - gs) * 0.15);
      rb.material.uniforms.uA.value = Math.min(1, st.t / 3) * (0.55 + 0.45 * Math.exp(-st.t / 14));
      return first;
    },
    surge() { if (st.on) st.t = Math.min(st.t, 0.4); },
    get on() { return st.on; },
  };
}

// ------------------------------------------------------------------ planters
function makePlanters() {
  const prof = [[0.34, 0], [0.4, 0.04], [0.3, 0.12], [0.36, 0.2], [0.58, 0.42], [0.62, 0.5], [0.56, 0.5], [0.5, 0.44], [0.0, 0.44]].map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(prof, 28);
  const mat = new THREE.MeshStandardMaterial({ color: srgb(0.92, 0.84, 0.74), roughness: 0.7 });
  softMaterial(mat, { key: 'planter', color: /* glsl */ `
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.2, 0.12), smoothstep(0.435, 0.44, vObjPos.y) * step(length(vObjPos.xz), 0.52));
    diffuseColor.rgb *= 0.9 + 0.15 * fbm2(vObjPos.xz * 8.0 + vObjPos.y * 5.0);` });
  const im = new THREE.InstancedMesh(geo, mat, PLANTERS.length);
  const m = new THREE.Matrix4();
  PLANTERS.forEach((p, i) => im.setMatrixAt(i, m.makeTranslation(p.x, 0, p.z)));
  im.castShadow = true; im.receiveShadow = true;
  return im;
}

// ------------------------------------------------------------------ flags
const FLAG_FRAG = /* glsl */ `
  { vec2 uvf = vUv0; vec2 c = (uvf - vec2(0.5, 0.5)) * vec2(1.5, 1.0);
    vec3 base = uFlagA;
    float m = 0.0, ctr = 0.0;
    if (uFlagT < 0.5) { // heart
      vec2 h = c * 3.2; h.y = -h.y + 0.25; float a = atan(h.x, -h.y) / 3.14159; float rr = length(h);
      float sh = (13.0 * abs(a) - 22.0 * a * a + 10.0 * abs(a) * a * a) / (6.0 - 5.0 * abs(a));
      m = smoothstep(0.03, -0.03, rr - sh * 0.9);
    } else if (uFlagT < 1.5) { // flower
      float a = atan(c.y, c.x), rr = length(c);
      m = smoothstep(0.02, -0.02, rr - (0.2 + 0.1 * cos(a * 6.0)));
      ctr = smoothstep(0.09, 0.07, rr);
    } else if (uFlagT < 2.5) { // star
      float a = atan(c.x, c.y), rr = length(c); float k = 1.2566371; float aa = abs(mod(a + k * 0.5, k) - k * 0.5);
      float sr = 0.3 * 0.125 * 0.5878 / (0.125 * 0.5878 * cos(aa) + (0.3 - 0.125 * 0.809) * sin(aa));
      m = smoothstep(0.015, -0.015, rr - sr);
    } else { // crown stripes
      m = step(0.5, fract(uvf.y * 4.0));
    }
    diffuseColor.rgb = mix(mix(base, uFlagB, m), uGoldF, ctr);
    float border = max(smoothstep(0.06, 0.04, uvf.y), smoothstep(0.94, 0.96, uvf.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, uGoldF, border);
    diffuseColor.rgb *= 0.95 + 0.05 * sin(uvf.x * 500.0) * sin(uvf.y * 320.0);
  }`;
function makeFlags(scene, wind) {
  const cols = [[srgb(1.0, 0.95, 0.9), srgb(0.95, 0.3, 0.5)], [srgb(0.55, 0.8, 1.0), srgb(1.0, 0.95, 0.75)], [srgb(1.0, 0.82, 0.3), srgb(0.9, 0.35, 0.45)], [srgb(0.75, 0.6, 0.95), srgb(1.0, 0.9, 0.5)], [srgb(1.0, 0.6, 0.7), srgb(1.0, 1.0, 1.0)], [srgb(0.55, 0.85, 0.7), srgb(1.0, 0.95, 0.8)]];
  const poleMat = new THREE.MeshStandardMaterial({ color: srgb(0.95, 0.93, 0.88), roughness: 0.5 });
  softMaterial(poleMat, { key: 'pole', color: `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.78, 0.35), step(${(POLE_H - 0.08).toFixed(2)}, vObjPos.y)); pmMetal = step(${(POLE_H - 0.08).toFixed(2)}, vObjPos.y); pmRough = mix(0.5, 0.25, pmMetal);` });
  const poleGeo = new THREE.CylinderGeometry(0.045, 0.07, POLE_H, 10).translate(0, POLE_H / 2, 0);
  const ballGeo = new THREE.SphereGeometry(0.11, 14, 10).translate(0, POLE_H + 0.06, 0);
  const flags = [];
  const NX = 15, NY = 10, W = 1.55, H = 0.95, FLAG_Y = POLE_H - 0.6;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  POLES.forEach((p, i) => {
    const pole = new THREE.Mesh(poleGeo, poleMat), ball = new THREE.Mesh(ballGeo, poleMat);
    pole.position.copy(p); ball.position.copy(p); pole.castShadow = true; scene.add(pole, ball);
    const uniforms = { uSoftObj: { value: 0 }, uFlagA: { value: cols[i][0] }, uFlagB: { value: cols[i][1] }, uFlagT: { value: i % 4 }, uGoldF: { value: srgb(1.0, 0.8, 0.4) } };
    const mk = () => softMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }), { mode: 'object', key: 'flag', uniforms, fragPars: 'uniform vec3 uFlagA, uFlagB, uGoldF; uniform float uFlagT;', color: FLAG_FRAG });
    // frozen: a stiff board
    const yaw = Math.atan2(-wind.dir.y, wind.dir.x);
    const board = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.05).translate(W / 2 + 0.06, 0, 0), mk());
    board.position.set(p.x, FLAG_Y, p.z); board.rotation.y = yaw; board.castShadow = true; scene.add(board);
    // soft: cloth
    const cloth = new Flag({ nx: NX, ny: NY, w: W, h: H, dragN: 6, dragT: 0.4 });
    e.set(0, yaw, 0); q.setFromEuler(e); m4.compose(new THREE.Vector3(p.x, FLAG_Y, p.z).add(new THREE.Vector3(0.06, 0, 0).applyQuaternion(q)), q, new THREE.Vector3(1, 1, 1));
    cloth.place(m4);
    const g = new THREE.BufferGeometry();
    const uv = new Float32Array(NX * NY * 2), idx = [];
    for (let j = 0; j < NY; j++) for (let k = 0; k < NX; k++) { uv[(j * NX + k) * 2] = k / (NX - 1); uv[(j * NX + k) * 2 + 1] = 1 - j / (NY - 1); if (k < NX - 1 && j < NY - 1) { const a = j * NX + k; idx.push(a, a + NX, a + 1, a + 1, a + NX, a + NX + 1); } }
    g.setAttribute('position', new THREE.BufferAttribute(cloth.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(cloth.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(p.x, FLAG_Y, p.z), 3);
    const mesh = new THREE.Mesh(g, mk()); mesh.castShadow = true; mesh.visible = false; scene.add(mesh);
    flags.push({ p, board, cloth, mesh, uniforms, soft: false, t: 0, r: Math.hypot(p.x, p.z), i });
  });
  const env = { gravity: 9.8, wind, omega: 0 };
  let tick = 0;
  return {
    flags,
    update(dt, softR) {
      const fresh = []; tick++;
      for (const f of flags) {
        if (!f.soft && softR > f.r) { f.soft = true; f.t = 0; f.board.visible = false; f.mesh.visible = true; fresh.push(f); }
        if (!f.soft) continue;
        f.t += dt;
        f.uniforms.uSoftObj.value = Math.min(1, f.t * 2.5);
        if (((f.i + tick) & 1) === 0) {
          f.cloth.step(Math.min(dt * 2, 1 / 28), env);
          f.mesh.geometry.attributes.position.needsUpdate = true; f.mesh.geometry.attributes.normal.needsUpdate = true;
        }
      }
      return fresh;
    },
  };
}

// ------------------------------------------------------------------ bunting
function makeBunting(shared) {
  const P = [], C = [], PV = [], AX = [], rnd = rng(31);
  const colsB = [srgb(1.0, 0.45, 0.6), srgb(1.0, 0.85, 0.35), srgb(0.5, 0.8, 1.0), srgb(0.65, 0.9, 0.6), srgb(0.85, 0.65, 1.0), srgb(1.0, 0.97, 0.9)];
  const strings = [];
  const top = (p) => new THREE.Vector3(p.x, POLE_H - 0.04, p.z);
  const order = [0, 2, 4, 5, 3, 1, 0];
  for (let i = 0; i < order.length - 1; i++) strings.push([top(POLES[order[i]]), top(POLES[order[i + 1]])]);
  for (const i of [2, 3, 4, 5]) { const p = POLES[i], d = p.clone().setY(0).normalize(); strings.push([top(p), new THREE.Vector3(d.x * (R_PLAZA + 2.4), 4.2, d.z * (R_PLAZA + 2.4))]); }
  const line = [];
  for (const [a, b] of strings) {
    const len = a.distanceTo(b), n = Math.floor(len / 0.5), sag = 0.05 * len + 0.25;
    const dir = b.clone().sub(a).normalize();
    const at = (t) => new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0));
    for (let k = 0; k < 24; k++) { const p0 = at(k / 24), p1 = at((k + 1) / 24); line.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z); }
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, c = at(t), col = colsB[(k + strings.length) % colsB.length];
      const hw = 0.15, h = 0.36;
      const v = [c.clone().addScaledVector(dir, -hw), c.clone().addScaledVector(dir, hw), c.clone().add(new THREE.Vector3(0, -h, 0))];
      for (const p of v) { P.push(p.x, p.y, p.z); C.push(col.r, col.g, col.b); PV.push(c.x, c.y, c.z, rnd() * 6.283); AX.push(dir.x, dir.y, dir.z); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aPivot', new THREE.Float32BufferAttribute(PV, 4)); g.setAttribute('aAxis', new THREE.Float32BufferAttribute(AX, 3));
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  softMaterial(mat, {
    key: 'bunting', uniforms: { ...shared.windU },
    vertPars: SOFT_GLSL + WIND_GLSL + 'attribute vec4 aPivot; attribute vec3 aAxis;',
    vert: /* glsl */ `{
      float sfv = softAt(aPivot.xz);
      vec3 w = windAt(aPivot.xyz);
      vec3 perp = cross(aAxis, vec3(0.0, 1.0, 0.0));
      float ang = sfv * (dot(w, perp) * 0.35 + (0.12 + 0.1 * length(w)) * sin(uWTime * (5.0 + aPivot.w) + aPivot.w * 7.0));
      vec3 rel = transformed - aPivot.xyz; float c = cos(ang), s = sin(ang);
      transformed = aPivot.xyz + rel * c + cross(aAxis, rel) * s + aAxis * dot(aAxis, rel) * (1.0 - c);
    }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true;
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x8a7a6a }));
  const grp = new THREE.Group(); grp.add(mesh, lines);
  return grp;
}

export function createPlaza(world) {
  const { scene, shared, wind } = world;
  softU.uTime = shared.uTime;
  const ground = makeGround(); scene.add(ground);
  const houses = makeHouses(); scene.add(houses);
  const fountain = makeFountain(shared); scene.add(fountain.group);
  scene.add(makePlanters());
  const flags = makeFlags(scene, wind);
  scene.add(makeBunting(shared));
  return { ground, houses, fountain, flags };
}

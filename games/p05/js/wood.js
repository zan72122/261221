// Wood that remembers being a tree.
// One shader carries a surface continuously from scratched polished furniture (life 0) through healed,
// glowing wood (1), an "awakening" stage where the varnish crazes and cracks open along the grain (1..1.6),
// to living bark with moss (2.3..3).  life is a per-vertex attribute written by the CPU (see furniture.js).
import * as THREE from 'three';
import { U, GLSL_NOISE, GLSL_PULSE, bindShared } from './shared.js';
import { FloatBuf, UintBuf, vnoise } from './util.js';

// species table: polished colours, bark colours, bark pattern (along freq, around freq, kind 0 furrowed / 1 smooth with marks)
export const SPECIES = [
  { name: 'cherry', woodA: [0.50, 0.215, 0.095], woodB: [0.27, 0.095, 0.045], barkA: [0.58, 0.40, 0.30], barkB: [0.30, 0.135, 0.105], bp: [150, 20, 1] },
  { name: 'oak', woodA: [0.47, 0.30, 0.14], woodB: [0.27, 0.16, 0.07], barkA: [0.13, 0.11, 0.09], barkB: [0.40, 0.35, 0.29], bp: [16, 170, 0] },
  { name: 'birch', woodA: [0.66, 0.50, 0.30], woodB: [0.46, 0.32, 0.17], barkA: [0.10, 0.085, 0.08], barkB: [0.86, 0.84, 0.78], bp: [130, 16, 1] },
  { name: 'maple', woodA: [0.56, 0.36, 0.19], woodB: [0.36, 0.20, 0.10], barkA: [0.16, 0.14, 0.12], barkB: [0.45, 0.41, 0.36], bp: [18, 160, 0] },
  { name: 'apple', woodA: [0.45, 0.24, 0.13], woodB: [0.25, 0.115, 0.06], barkA: [0.15, 0.115, 0.095], barkB: [0.42, 0.34, 0.29], bp: [20, 190, 0] },
  { name: 'willow', woodA: [0.50, 0.37, 0.20], woodB: [0.31, 0.21, 0.10], barkA: [0.14, 0.125, 0.085], barkB: [0.43, 0.40, 0.27], bp: [14, 180, 0] },
  { name: 'wisteria', woodA: [0.40, 0.25, 0.16], woodB: [0.22, 0.12, 0.075], barkA: [0.17, 0.14, 0.12], barkB: [0.48, 0.42, 0.37], bp: [12, 150, 0] },
  { name: 'beam', woodA: [0.30, 0.19, 0.10], woodB: [0.16, 0.095, 0.05], barkA: [0.13, 0.11, 0.09], barkB: [0.38, 0.33, 0.27], bp: [7, 70, 0] },
  { name: 'floor', woodA: [0.47, 0.30, 0.14], woodB: [0.27, 0.16, 0.07], barkA: [0.17, 0.125, 0.085], barkB: [0.40, 0.31, 0.21], bp: [9, 110, 0] },
];
export const NS = SPECIES.length;
const flat = (k) => SPECIES.map((s) => new THREE.Vector3(...s[k]));
export const woodUniforms = {
  uWoodA: { value: flat('woodA') }, uWoodB: { value: flat('woodB') }, uBarkA: { value: flat('barkA') }, uBarkB: { value: flat('barkB') }, uBarkP: { value: flat('bp') },
};

// ---- fragment: the whole material response as one function -------------------------------------------------
export const GLSL_WOOD_FRAG = /* glsl */`
${GLSL_NOISE}
${GLSL_PULSE}
uniform vec3 uWoodA[${NS}]; uniform vec3 uWoodB[${NS}]; uniform vec3 uBarkA[${NS}]; uniform vec3 uBarkB[${NS}]; uniform vec3 uBarkP[${NS}];
struct WoodOut { vec3 col; float rough; vec3 n; vec3 emis; float coat; };
// bark pattern shared with the tube (branch) shader.  W = (along, c1, c2) in metres. returns colour, height in a.
// the bark noise is stretched ~10:1 along the limb, so its texels are many pixels long: ease the lattice
// interpolation or every contour line turns into a staircase of texel-sized steps
vec3 softTexel(vec3 q){ vec3 u = q + 0.5; vec3 i = floor(u); vec3 f = u - i; f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return (i + f - 0.5) * 0.015625; }
vec4 barkPattern(vec3 W, int si, vec4 fib, vec4 lowf, float lodW){
  vec3 bp = uBarkP[si];
  vec3 q = vec3(W.x * bp.x, W.y * bp.y, W.z * bp.y);
  float lod = lodW + log2(bp.y);
  float fibK = smoothstep(-1.2, -2.8, lodW + 8.23);
  vec4 bq = textureLod(uNoise3, softTexel(q + 3.1), lod);
  float bv = 0.5 + (bq.r + bq.g - 1.0) * 0.72;      // two channels: finer steps than one 8-bit lookup
  float bw = textureLod(uNoise3, softTexel(q * 0.31 + 9.7), lod - 1.69).r;
  // furrows are thin contour lines of the stretched noise (level kept off 0.5 so distant mips read as plain plates)
  float fw = 0.016 + 0.024 * bw;
  float aa = exp2(lod) * 0.16, w1 = max(fw, aa);
  float furrow = (1.0 - smoothstep(w1 * 0.2, w1 * 1.5, abs(bv - 0.57))) * clamp(fw * 1.6 / max(aa, 1e-4), 0.2, 1.0);
  float plate = clamp(0.35 + 0.9 * (bw - 0.3) + (fib.a - 0.5) * 0.7 * fibK + (bv - 0.5) * 0.8, 0.0, 1.0);
  float plateH = plate;
  // relief is shaded from screen-space derivatives (one value per 2x2 pixels), so the height that feeds it must
  // never change faster than a few pixels: V-grooves at least ~4 px wide, and no fibre detail once it is pixel-sized

  float groove = 1.0 - smoothstep(0.0, max(fw * 2.2, aa * 3.6), abs(bv - 0.57));
  float hF = (1.0 - groove) * (0.55 + 0.45 * plateH);
  vec3 colF = mix(uBarkA[si] * 1.6, uBarkB[si], plate) * mix(0.5, 1.0, 1.0 - furrow);
  float dash = smoothstep(0.6, 0.69, bq.r);
  vec3 colS = mix(uBarkB[si], uBarkA[si], dash * 0.9) * (0.8 + 0.4 * lowf.b) * (0.9 + 0.2 * bw);
  float hS = 0.4 + smoothstep(0.6 - aa * 2.0, 0.69 + aa * 2.0, bq.r) * 0.5 + (bw - 0.5) * 0.25;
  float k1 = step(0.5, bp.z);
  return vec4(mix(colF, colS, k1), mix(hF, hS, k1));
}
WoodOut woodSurface(vec3 P, vec3 G, vec3 W, float life0, float specF, vec3 N, vec3 NW, vec3 viewPos){
  WoodOut o;
  int si = int(specF + 0.5);
  vec4 fib  = n3v(vec3(W.x * 5.0, W.y * 300.0, W.z * 300.0));
  vec4 lowf = n3v(vec3(W.x * 1.6, W.y * 22.0, W.z * 22.0) + 7.3);
  float life = life0 + (lowf.r - 0.5) * 0.30 + (fib.g - 0.5) * 0.12;
  float heal = clamp(life, 0.0, 1.0);
  float awake = smoothstep(1.0, 1.55, life);
  float bark = smoothstep(1.3, 2.3, life);

  // --- polished timber: growth rings cut by the board (wandering along its length), fibres, pores
  float wander = (lowf.g - 0.5) * 5.0 + (n3(vec3(W.x * 0.9, W.y * 5.0, W.z * 5.0) + 4.4) - 0.5) * 9.0;
  float r0 = length(W.yz);
  float rr = r0 * 62.0 + sin(r0 * 23.0) * 1.3 + wander + W.x * 1.1;
  float ring = fract(rr);
  float late = smoothstep(0.35, 0.9, ring) * (1.0 - smoothstep(0.93, 1.0, ring));
  float ringTone = n3(vec3(floor(rr) * 0.37, 1.5, 2.5));
  vec3 col = mix(uWoodA[si], uWoodB[si], clamp(late * (0.35 + 0.5 * ringTone) + (fib.r - 0.5) * 0.55 + (lowf.b - 0.5) * 0.5, 0.0, 1.0));
  col *= 0.9 + 0.25 * lowf.a;
  col *= 1.0 - 0.28 * smoothstep(0.68, 0.9, fib.b) * (0.3 + 0.7 * late);
  float rough = 0.36 - 0.08 * late;
  float coat = 1.0;

  // --- damage: scuffed dull varnish, long pale scratches, a few gouges.  "wearPatch" orders how deep each one is.
  float lodP = log2(max(length(dFdx(P)), length(dFdy(P))) + 1e-6);
  float lodW = log2(max(length(dFdx(W)), length(dFdy(W))) + 1e-6);
  float wearPatch = n3(P * 5.5 + 1.7);
  float hurt = smoothstep(0.0, 0.16, wearPatch + 0.12 - heal * 1.14);
  float scratch = 0.0, dmg = 0.0, gouge = 0.0;
  if (hurt > 0.0) {     // explicit LODs: these lookups sit inside a branch
    vec3 Pa = vec3(P.x * 0.94 + P.z * 0.34, P.y, -P.x * 0.34 + P.z * 0.94);
    vec3 an = abs(NW);
    float na = textureLod(uNoise3, (Pa * vec3(6.0, 110.0, 110.0) + 3.0) * 0.015625, lodP + 6.78).r;
    float nb = textureLod(uNoise3, (Pa * vec3(110.0, 110.0, 6.0) + 5.0) * 0.015625, lodP + 6.78).r;
    float nc = textureLod(uNoise3, (Pa * vec3(110.0, 6.0, 110.0) + 8.0) * 0.015625, lodP + 6.78).r;
    float ng = textureLod(uNoise3, (Pa * vec3(40.0, 40.0, 3.0) + 6.0) * 0.015625, lodP + 5.32).r;
    float nh = textureLod(uNoise3, (Pa * vec3(3.0, 44.0, 44.0) + 2.0) * 0.015625, lodP + 5.46).r;
    float sa = (1.0 - smoothstep(0.008, 0.026, abs(na - 0.68))) * (1.0 - an.x);
    float sb = (1.0 - smoothstep(0.008, 0.026, abs(nb - 0.68))) * (1.0 - an.z);
    float sc = (1.0 - smoothstep(0.008, 0.026, abs(nc - 0.68))) * (1.0 - an.y);
    gouge = max((1.0 - smoothstep(0.004, 0.013, abs(ng - 0.7))) * (1.0 - an.z), (1.0 - smoothstep(0.004, 0.013, abs(nh - 0.71))) * (1.0 - an.x));
    scratch = clamp(max(sa, max(sb, sc)) * 0.7 + gouge, 0.0, 1.0);
    float scuff = smoothstep(0.4, 0.7, textureLod(uNoise3, (P * 14.0 + 4.0) * 0.015625, lodP + 3.8).r);
    dmg = hurt * scratch;
    float dull = hurt * (0.25 + 0.75 * scuff);
    col = mix(col, col * 0.7 + vec3(0.10, 0.09, 0.075), dull * 0.6);
    col = mix(col, vec3(0.60, 0.48, 0.34) * (1.0 - 0.5 * gouge), dmg * 0.8);
    rough = mix(rough, 0.9, max(dull * 0.9, dmg));
    coat *= 1.0 - max(dull * 0.92, dmg);
  }
  col *= 1.0 + 0.25 * heal * (1.0 - bark);

  // --- awakening: the varnish crazes, cracks open along the grain
  float crack = 0.0, crackH = 0.0;
  if (awake > 0.0) {
    if (bark < 0.995) {
      vec4 cq = textureLod(uNoise3, (vec3(W.x * 3.0, W.y * 120.0, W.z * 120.0) + 11.0) * 0.015625, lodW + 6.9);
      float cf = 0.5 + (cq.r + cq.b - 1.0) * 0.72;
      float cmask = smoothstep(0.42, 0.6, textureLod(uNoise3, (vec3(W.x * 2.0, W.y * 14.0, W.z * 14.0) + 2.0) * 0.015625, lodW + 3.8).r);
      float cw = 0.012 + 0.075 * awake;
      float caa = exp2(lodW + 6.9) * 0.16, cw1 = max(cw, caa);
      crack = (1.0 - smoothstep(cw1 * 0.35, cw1 * 1.2, abs(cf - 0.62))) * clamp(cw * 1.6 / max(caa, 1e-4), 0.2, 1.0) * cmask * awake * (1.0 - bark * 0.85);
      crackH = (1.0 - smoothstep(0.0, max(cw * 1.5, caa * 3.6), abs(cf - 0.62))) * cmask * awake * (1.0 - bark * 0.85);
      col = mix(col, vec3(0.05, 0.032, 0.022), crack * 0.95);
    }
    rough = mix(rough, 0.92, max(awake * 0.65, crack));
    coat *= 1.0 - smoothstep(0.05, 0.75, awake + (fib.a - 0.5) * 0.7);
  }

  // --- bark
  vec4 bk = vec4(0.0);
  float k1 = step(0.5, uBarkP[si].z);
  float moss = 0.0, mossN = 0.5;
  if (bark > 0.0) {
    bk = barkPattern(W, si, fib, lowf, lodW);
    col = mix(col, bk.rgb, bark);
    rough = mix(rough, mix(0.97, 0.66, k1), bark);
    if (life > 2.3) {
      mossN = textureLod(uNoise3, (P * 9.0 + 2.2) * 0.015625, lodP + 3.17).r * 0.6 + textureLod(uNoise3, P * 33.0 * 0.015625, lodP + 5.04).r * 0.4;
      moss = smoothstep(2.3, 3.1, life) * smoothstep(0.3, 0.9, NW.y) * smoothstep(0.44, 0.62, mossN + (life - 2.7) * 0.2);
      col = mix(col, mix(vec3(0.05, 0.12, 0.02), vec3(0.17, 0.30, 0.05), fib.r), moss * 0.88);
      rough = mix(rough, 1.0, moss);
    }
  }

  // --- relief
  float hh = bk.a * mix(0.010, 0.004, k1) * bark - crackH * 0.004 + moss * (mossN - 0.4) * 0.012 - dmg * 0.0009;
  vec3 dpx = dFdx(viewPos), dpy = dFdy(viewPos);
  float hx = dFdx(hh), hy = dFdy(hh);
  // slope limiter: a groove a few pixels wide must not swing the normal past ~35 degrees, or neighbouring
  // 2x2 pixel blocks (the resolution of these derivatives) flip between lit and dark
  float slope = length(vec2(hx, hy)) / max(max(length(dpx), length(dpy)), 1e-6);
  float lim = 1.0 / (1.0 + slope * 1.4);
  hx *= lim; hy *= lim;
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  o.n = normalize(abs(det) * N - sign(det) * (hx * r1 + hy * r2));

  // --- gold light running in the grain; scratches flare as they close
  float gold = goldPulse(P, G);
  float veins = fib.r * fib.r * fib.r * 3.4 + late * 0.7 + 0.08;
  float closing = scratch * smoothstep(0.3, 0.0, abs(wearPatch + 0.12 - heal * 1.14 - 0.08)) * step(heal, 0.999) * step(0.02, heal);
  o.emis = vec3(1.0, 0.66, 0.2) * (1.0 - exp(-gold * 0.7)) * (veins * 1.25 + closing * 4.0) * (1.0 - 0.6 * bark)
         + vec3(0.35, 0.8, 0.15) * crack * (0.03 + 0.5 * min(gold, 1.0));
  o.col = col; o.rough = rough; o.coat = coat;
  return o;
}
`;

const VERT_PARS = /* glsl */`
attribute vec3 aGrain; attribute vec3 aWood; attribute vec3 aMorph; attribute vec3 aMorphN; attribute float aLife; attribute float aSpec;
varying vec3 vWP; varying vec3 vGrain; varying vec3 vWood; varying float vLife; varying float vSpec; varying vec3 vWN;
${GLSL_NOISE}
`;
const VERT_NORMAL = /* glsl */`
float wLifeV = aLife + (n3(position * 4.0) - 0.5) * 0.5;
float wSw = smoothstep(1.45, 2.9, wLifeV);
vec3 objectNormal = normalize(mix(normal, aMorphN, wSw));
`;
const VERT_BEGIN = /* glsl */`
vec3 transformed = position + aMorph * wSw;
float wBk = smoothstep(1.2, 2.4, wLifeV);
transformed += objectNormal * ((n3(position * 11.0 + 3.0) - 0.42) * 0.012 + (n3(vec3(aWood.x * 4.0, aWood.y * 60.0, aWood.z * 60.0)) - 0.5) * 0.006) * wBk;
`;

export function injectWoodFragment(sh, extra = '') {
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vGrain; varying vec3 vWood; varying float vLife; varying float vSpec; varying vec3 vWN;\nvec3 wEmis; float wCoat;\n' + GLSL_WOOD_FRAG)
    .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
      { WoodOut wo = woodSurface(vWP, normalize(vGrain), vWood, vLife, vSpec, normal, normalize(vWN), -vViewPosition);
        diffuseColor.rgb = wo.col; roughnessFactor = wo.rough; normal = wo.n; wEmis = wo.emis; wCoat = wo.coat; ${extra} }`)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += wEmis;')
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = wCoat; material.clearcoatRoughness = 0.07;');
}
export function makeWoodMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.09 });
  m.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uPulse']);
    Object.assign(sh.uniforms, woodUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <beginnormal_vertex>', VERT_NORMAL)
      .replace('#include <begin_vertex>', VERT_BEGIN + '\nvWP = transformed; vGrain = aGrain; vWood = aWood; vLife = aLife; vSpec = aSpec; vWN = objectNormal;');
    injectWoodFragment(sh);
  };
  return m;
}
export function makeWoodDepthMaterial() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime']);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMorph; attribute float aLife;\n' + GLSL_NOISE)
      .replace('#include <begin_vertex>', 'float wLifeV = aLife + (n3(position * 4.0) - 0.5) * 0.5; float wSw = smoothstep(1.45, 2.9, wLifeV); vec3 transformed = position + aMorph * wSw;');
  };
  return m;
}

// =====================================================================================================
// Geometry builder: everything is a subdivided, welded, round-edged box pushed through a deformation.
// =====================================================================================================
const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

function axisLines(half, r, seg) {
  const inner = 2 * (half - r);
  const n = Math.max(1, Math.round(inner / seg));
  const out = [-half];
  for (let i = 0; i <= n; i++) out.push(-half + r + (inner * i) / n);
  out.push(half);
  return out;
}

export class WoodBuilder {
  constructor() {
    this.pos = new FloatBuf(1 << 16); this.nor = new FloatBuf(1 << 16); this.grain = new FloatBuf(1 << 16); this.wood = new FloatBuf(1 << 16);
    this.morph = new FloatBuf(1 << 16); this.morphN = new FloatBuf(1 << 16); this.life = new FloatBuf(1 << 14); this.spec = new FloatBuf(1 << 14);
    this.idx = new UintBuf(1 << 17);
    this.nv = 0;
    this.seedN = 1;
  }
  /**
   * opts: size [x,y,z], r edge radius, seg cell size, grain axis (0|1|2), M Matrix4 (local->world), spec, life,
   *       round: true -> cross-section (perpendicular to grain) becomes an ellipse,
   *       deform(p, u): mutate local point p (u = undeformed coords normalised to [-1,1]),
   *       morph(p, u, out): write the tree-form position for the deformed point p into out,
   *       pith [c1, c2] offset of the tree centre from the board (metres).
   */
  addBox(o) {
    const [sx, sy, sz] = o.size;
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const r = Math.min(o.r ?? 0.006, hx * 0.49, hy * 0.49, hz * 0.49);
    const seg = o.seg ?? 0.035;
    const segs = Array.isArray(seg) ? seg : [seg, seg, seg];
    const ax = axisLines(hx, r, segs[0]), ay = axisLines(hy, r, segs[1]), az = axisLines(hz, r, segs[2]);
    const nx = ax.length, ny = ay.length, nz = az.length;
    const g = o.grain ?? 1;
    const M = o.M || new THREE.Matrix4();
    const N3 = new THREE.Matrix3().getNormalMatrix(M);
    const map = new Map();
    const base = [], tgt = [], uu = [];
    const v0 = this.nv;
    const half = [hx, hy, hz];
    const c1 = (g + 1) % 3, c2 = (g + 2) % 3;
    const vert = (i, j, k) => {
      const key = (i * ny + j) * nz + k;
      let id = map.get(key);
      if (id !== undefined) return id;
      id = base.length / 3;
      map.set(key, id);
      _p.set(ax[i], ay[j], az[k]);
      const u = [ax[i] / hx, ay[j] / hy, az[k] / hz];
      if (o.round) {
        // map the square cross-section onto a disc
        const a = _p.getComponent(c1) / half[c1], b = _p.getComponent(c2) / half[c2];
        const m = Math.max(Math.abs(a), Math.abs(b), 1e-6), l = Math.hypot(a, b) || 1;
        _p.setComponent(c1, (a / l) * m * half[c1]); _p.setComponent(c2, (b / l) * m * half[c2]);
      } else {
        _q.set(Math.max(-hx + r, Math.min(hx - r, _p.x)), Math.max(-hy + r, Math.min(hy - r, _p.y)), Math.max(-hz + r, Math.min(hz - r, _p.z)));
        _n.subVectors(_p, _q);
        if (_n.lengthSq() > 1e-12) { _n.normalize(); _p.copy(_q).addScaledVector(_n, r); }
      }
      const und = _p.clone();
      if (o.deform) o.deform(_p, u, und);
      base.push(_p.x, _p.y, _p.z);
      if (o.morph) { _q.copy(_p); o.morph(_p, u, _q, und); tgt.push(_q.x, _q.y, _q.z); } else tgt.push(_p.x, _p.y, _p.z);
      uu.push(und.x, und.y, und.z);
      return id;
    };
    const tris = [];
    const quad = (a, b, c, d) => { tris.push(a, b, c, a, c, d); };
    for (let j = 0; j < ny - 1; j++) for (let k = 0; k < nz - 1; k++) {
      quad(vert(0, j, k), vert(0, j, k + 1), vert(0, j + 1, k + 1), vert(0, j + 1, k));
      quad(vert(nx - 1, j, k), vert(nx - 1, j + 1, k), vert(nx - 1, j + 1, k + 1), vert(nx - 1, j, k + 1));
    }
    for (let i = 0; i < nx - 1; i++) for (let k = 0; k < nz - 1; k++) {
      if (!o.noBottom) quad(vert(i, 0, k), vert(i + 1, 0, k), vert(i + 1, 0, k + 1), vert(i, 0, k + 1));
      quad(vert(i, ny - 1, k), vert(i, ny - 1, k + 1), vert(i + 1, ny - 1, k + 1), vert(i + 1, ny - 1, k));
    }
    for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) {
      quad(vert(i, j, 0), vert(i, j + 1, 0), vert(i + 1, j + 1, 0), vert(i + 1, j, 0));
      quad(vert(i, j, nz - 1), vert(i + 1, j, nz - 1), vert(i + 1, j + 1, nz - 1), vert(i, j + 1, nz - 1));
    }
    const n = base.length / 3;
    const smooth = (P) => {
      const N = new Float32Array(n * 3);
      for (let t = 0; t < tris.length; t += 3) {
        const i0 = tris[t] * 3, i1 = tris[t + 1] * 3, i2 = tris[t + 2] * 3;
        _a.set(P[i1] - P[i0], P[i1 + 1] - P[i0 + 1], P[i1 + 2] - P[i0 + 2]);
        _b.set(P[i2] - P[i0], P[i2 + 1] - P[i0 + 1], P[i2 + 2] - P[i0 + 2]);
        _c.crossVectors(_a, _b);
        for (const i of [i0, i1, i2]) { N[i] += _c.x; N[i + 1] += _c.y; N[i + 2] += _c.z; }
      }
      return N;
    };
    const N0 = smooth(base), N1 = o.morph ? smooth(tgt) : N0;
    const pith = o.pith || [0.08 + 0.17 * vnoise(this.seedN * 7.1, 1.3, 2.2), (vnoise(this.seedN * 3.7, 9.1, 4.4) - 0.5) * 0.2];
    const along0 = vnoise(this.seedN * 1.9, 5.5, 8.8) * 20.0;
    this.seedN++;
    const gdir = new THREE.Vector3().setComponent(g, 1).transformDirection(M);
    const life = o.life ?? 0, spec = o.spec ?? 0;
    for (let i = 0; i < n; i++) {
      _p.set(base[i * 3], base[i * 3 + 1], base[i * 3 + 2]).applyMatrix4(M);
      _q.set(tgt[i * 3], tgt[i * 3 + 1], tgt[i * 3 + 2]).applyMatrix4(M);
      this.pos.push3(_p.x, _p.y, _p.z);
      this.morph.push3(_q.x - _p.x, _q.y - _p.y, _q.z - _p.z);
      _n.set(N0[i * 3], N0[i * 3 + 1], N0[i * 3 + 2]).applyMatrix3(N3).normalize(); this.nor.push3(_n.x, _n.y, _n.z);
      _n.set(N1[i * 3], N1[i * 3 + 1], N1[i * 3 + 2]).applyMatrix3(N3).normalize(); this.morphN.push3(_n.x, _n.y, _n.z);
      this.grain.push3(gdir.x, gdir.y, gdir.z);
      const w = [uu[i * 3], uu[i * 3 + 1], uu[i * 3 + 2]];
      this.wood.push3(w[g] + along0, w[c1] + pith[0], w[c2] + pith[1]);
      this.life.push1(life); this.spec.push1(spec);
    }
    for (let t = 0; t < tris.length; t += 3) this.idx.push3(tris[t] + v0, tris[t + 1] + v0, tris[t + 2] + v0);
    this.nv += n;
    return { v0, v1: this.nv };
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.done(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.done(), 3));
    g.setAttribute('aGrain', new THREE.BufferAttribute(this.grain.done(), 3));
    g.setAttribute('aWood', new THREE.BufferAttribute(this.wood.done(), 3));
    g.setAttribute('aMorph', new THREE.BufferAttribute(this.morph.done(), 3));
    g.setAttribute('aMorphN', new THREE.BufferAttribute(this.morphN.done(), 3));
    const life = new THREE.BufferAttribute(this.life.done(), 1); life.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aLife', life);
    g.setAttribute('aSpec', new THREE.BufferAttribute(this.spec.done(), 1));
    g.setIndex(new THREE.BufferAttribute(this.idx.done(), 1));
    return g;
  }
}

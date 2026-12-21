// Flowers (planters + ground bloom that follows the soft wind), blossom trees (plastic balls <-> thousands
// of rustling sprigs) and CPU-simulated petals that ride the shared wind, land, pile up and get stirred again.
import * as THREE from '../lib/three.module.min.js';
import { softU, SOFT_GLSL, softMaterial } from './soft.js';
import { patchMaterial, srgb } from './materials.js';
import { WIND_GLSL } from './wind.js';
import { PLANTERS, FOUNTAIN, POLES, R_PLAZA } from './plaza.js';

export const TREES = [[-150, 15.6], [150, 14.6], [-106, 16.5], [100, 16.2], [-58, 17.2], [56, 17.0], [178, 17.8], [-28, 19.2], [24, 19.4]]
  .map(([d, r], i) => { const a = (d * Math.PI) / 180; return { x: Math.sin(a) * r, z: Math.cos(a) * r, r, s: 0.9 + ((i * 37) % 10) * 0.03 }; });

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

class Tri {
  constructor() { this.P = []; this.C = []; this.W = []; }
  // w = (bend weight, open weight)
  tri(a, b, c, col, wa, wb, wc) { this.P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.C.push(col.r, col.g, col.b); this.W.push(...wa, ...wb, ...wc); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(this.W, 2));
    g.computeVertexNormals();
    return g;
  }
}

// ------------------------------------------------------------------ flowers
// unit flower: stem up to y=1, head of `np` petals of radius ~0.45 around (0,1,0). White petals are tinted per instance.
function flowerGeo(np, leafy) {
  const t = new Tri();
  const stem = srgb(0.35, 0.6, 0.25), white = new THREE.Color(1, 1, 1), ctr = srgb(1.0, 0.8, 0.25), leaf = srgb(0.3, 0.62, 0.28);
  const R = 0.035;
  for (let i = 0; i < 5; i++) {                                    // stem: 5-sided tube, 3 segments
    const a0 = (i / 5) * 6.283, a1 = ((i + 1) / 5) * 6.283;
    for (let k = 0; k < 3; k++) {
      const y0 = k / 3, y1 = (k + 1) / 3;
      const A = [Math.cos(a0) * R, y0, Math.sin(a0) * R], B = [Math.cos(a1) * R, y0, Math.sin(a1) * R], C = [Math.cos(a1) * R, y1, Math.sin(a1) * R], D = [Math.cos(a0) * R, y1, Math.sin(a0) * R];
      t.tri(A, C, B, stem, [y0, 0], [y1, 0], [y0, 0]); t.tri(A, D, C, stem, [y0, 0], [y1, 0], [y1, 0]);
    }
  }
  if (leafy) for (const s of [1, -1]) {                             // two leaves on the stem
    const A = [0, 0.3, 0], B = [s * 0.22, 0.5, 0.09], C = [s * 0.42, 0.52, 0], D = [s * 0.22, 0.44, -0.09];
    t.tri(A, B, C, leaf, [0.3, 0], [0.45, 0], [0.5, 0]); t.tri(A, C, D, leaf, [0.3, 0], [0.5, 0], [0.45, 0]);
  }
  for (let i = 0; i < np; i++) {                                    // petals (open weight 1 at the tip)
    const a = (i / np) * 6.283, da = (3.1416 / np) * 0.92;
    const c = Math.cos(a), s = Math.sin(a), cl = Math.cos(a - da), sl = Math.sin(a - da), cr = Math.cos(a + da), sr = Math.sin(a + da);
    const A = [c * 0.06, 1.0, s * 0.06], L = [cl * 0.3, 1.05, sl * 0.3], T = [c * 0.47, 1.0, s * 0.47], Rr = [cr * 0.3, 1.05, sr * 0.3], M = [c * 0.28, 0.99, s * 0.28];
    t.tri(A, M, L, white, [1, 0.1], [1, 0.6], [1, 0.65]); t.tri(L, M, T, white, [1, 0.65], [1, 0.6], [1, 1]);
    t.tri(A, Rr, M, white, [1, 0.1], [1, 0.65], [1, 0.6]); t.tri(M, Rr, T, white, [1, 0.6], [1, 0.65], [1, 1]);
  }
  for (let i = 0; i < 6; i++) {                                     // centre dome
    const a0 = (i / 6) * 6.283, a1 = ((i + 1) / 6) * 6.283;
    t.tri([0, 1.09, 0], [Math.cos(a1) * 0.11, 1.02, Math.sin(a1) * 0.11], [Math.cos(a0) * 0.11, 1.02, Math.sin(a0) * 0.11], ctr, [1, 0], [1, 0], [1, 0]);
  }
  return t.geo();
}

const FLOWER_VERT_PARS = SOFT_GLSL + WIND_GLSL + /* glsl */ `
attribute vec2 aW; attribute vec3 aBase; attribute vec4 aParm; attribute vec3 aTint;   // aParm: height, rot, phase, potted(1)/wild(0)+threshold
uniform float uGrow;
varying float vSoftF; varying float vPetal;
vec3 flowerPos(vec3 p, out float sfv){
  float potted = step(1.5, aParm.w), thr = fract(aParm.w);
  float se = softEdge(aBase.xz);
  sfv = smoothstep(0.3, -0.3, se);
  // wild flowers sprout after the soft wind has passed and keep growing the deeper they are inside
  float grow = mix(smoothstep(0.2, -4.0 - thr * 5.0, se) * step(thr, 0.3 + 0.7 * uGrow), 1.0, potted);
  float bloom = mix(sfv * smoothstep(-0.2, -2.0, se), sfv, potted);
  // closed bud when frozen: petals folded up; open flat when soft
  float op = aW.y;
  vec3 q = p;
  q.xz *= mix(1.0, mix(0.28, 1.0 + 0.1 * sin(uWTime * 0.6 + aParm.z), bloom), step(0.01, op));
  q.y += op * mix(0.42, 0.0, bloom);
  float cr = cos(aParm.y), sr = sin(aParm.y);
  q.xz = mat2(cr, -sr, sr, cr) * q.xz;
  float hgt = aParm.x * grow * (0.85 + 0.15 * bloom);
  q *= vec3(hgt, hgt, hgt) * vec3(0.9, 1.0, 0.9);
  // bend with the shared wind (quadratic along the stem), plus a slow nod
  vec3 w = windAt(aBase + vec3(0.0, hgt, 0.0));
  float bw = aW.x * aW.x * hgt * sfv;
  q.xz += (w.xz * 0.16 + 0.05 * vec2(sin(uWTime * 2.3 + aParm.z * 9.0), cos(uWTime * 1.9 + aParm.z * 7.0)) * (0.3 + length(w.xz))) * bw;
  q.y -= dot(w.xz, w.xz) * 0.012 * bw;
  return aBase + q;
}`;

function makeFlowers(shared) {
  const rnd = rng(11);
  const base = [], parm = [], tint = [];
  const tints = [srgb(1.0, 0.45, 0.62), srgb(1.0, 0.86, 0.3), srgb(1.0, 1.0, 1.0), srgb(0.78, 0.55, 1.0), srgb(1.0, 0.62, 0.35), srgb(1.0, 0.7, 0.8), srgb(0.55, 0.75, 1.0)];
  const add = (x, y, z, h, potted, ti) => { base.push(x, y, z); parm.push(h, rnd() * 6.283, rnd(), (potted ? 2 : 0) + rnd() * 0.98); const c = tints[ti % tints.length]; tint.push(c.r, c.g, c.b); };
  PLANTERS.forEach((p, pi) => {
    for (let i = 0; i < 26; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.46; add(p.x + Math.cos(a) * r, 0.44, p.z + Math.sin(a) * r, 0.34 + rnd() * 0.3 - r * 0.2, true, pi + (i % 3 === 0 ? 2 : 0)); }
  });
  // fountain rim + pole feet + house fronts + cracks all over the plaza + meadow
  const blocked = (x, z) => {
    if (Math.hypot(x - FOUNTAIN.x, z - FOUNTAIN.z) < 3.0) return true;
    if (Math.hypot(x, z) < 1.7) return true;
    return false;
  };
  for (let i = 0; i < 90; i++) { const a = rnd() * 6.283, r = 2.95 + rnd() * 0.5; add(FOUNTAIN.x + Math.cos(a) * r, 0, FOUNTAIN.z + Math.sin(a) * r, 0.2 + rnd() * 0.22, false, Math.floor(rnd() * 7)); }
  for (const p of POLES) for (let i = 0; i < 14; i++) { const a = rnd() * 6.283, r = 0.12 + rnd() * 0.4; add(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r, 0.18 + rnd() * 0.25, false, Math.floor(rnd() * 7)); }
  let n = 0;
  while (n < 2600) {
    // density grows toward the edge of the plaza and into the meadow; clumps
    const r = 2.2 + Math.pow(rnd(), 0.6) * 30, a = rnd() * 6.283;
    const cx = Math.sin(a) * r, cz = Math.cos(a) * r;
    const cn = r < 12 ? 2 : 5 + Math.floor(rnd() * 5), ti = Math.floor(rnd() * 7);
    for (let k = 0; k < cn; k++) {
      const x = cx + (rnd() - 0.5) * (r < 12 ? 0.5 : 1.6), z = cz + (rnd() - 0.5) * (r < 12 ? 0.5 : 1.6);
      if (blocked(x, z)) continue;
      const rr = Math.hypot(x, z);
      if (rr > R_PLAZA + 2.4 && rr < R_PLAZA + 10.5) continue;      // houses stand here
      add(x, 0, z, (rr < R_PLAZA ? 0.13 + rnd() * 0.16 : 0.22 + rnd() * 0.3), false, rnd() < 0.7 ? ti : Math.floor(rnd() * 7)); n++;
    }
  }
  const uniforms = { ...shared.windU, uGrow: { value: 0 } };
  const group = new THREE.Group();
  const count = base.length / 3;
  // two flower models share the instance list (alternate instances)
  for (const [gi, g0] of [flowerGeo(6, true), flowerGeo(9, true)].entries()) {
    const idx = []; for (let i = gi; i < count; i += 2) idx.push(i);
    const pick = (arr, k) => { const o = new Float32Array(idx.length * k); idx.forEach((id, j) => { for (let c = 0; c < k; c++) o[j * k + c] = arr[id * k + c]; }); return o; };
    const g = new THREE.InstancedBufferGeometry().copy(g0); g.instanceCount = idx.length;
    g.setAttribute('aBase', new THREE.InstancedBufferAttribute(pick(base, 3), 3));
    g.setAttribute('aParm', new THREE.InstancedBufferAttribute(pick(parm, 4), 4));
    g.setAttribute('aTint', new THREE.InstancedBufferAttribute(pick(tint, 3), 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
    patchMaterial(mat, {
      key: 'flower', uniforms: { ...softU, ...uniforms },
      vertPars: FLOWER_VERT_PARS,
      vert: /* glsl */ `{ float sfv; transformed = flowerPos(position, sfv); vSoftF = sfv; vPetal = step(0.01, aW.y);
        #ifdef USE_COLOR
          vColor.rgb *= mix(vec3(1.0), aTint, vPetal);
        #endif
      }`,
      fragPars: SOFT_GLSL + 'varying float vSoftF; varying float vPetal;',
      color: /* glsl */ `
        diffuseColor.rgb = mix(frozenTone(diffuseColor.rgb), diffuseColor.rgb, vSoftF);
        pmRough = mix(0.18, 0.62, vSoftF);
        // petals glow a little when the light comes through them
        pmEmissive = diffuseColor.rgb * vPetal * 0.12 * vSoftF;`,
    });
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; group.add(m);
  }
  return { group, uniforms };
}

// ------------------------------------------------------------------ trees
function sprigGeo() {
  const t = new Tri();
  const pet = srgb(1.0, 0.84, 0.9), pet2 = srgb(1.0, 0.68, 0.8), ctr = srgb(1.0, 0.78, 0.35), leaf = srgb(0.36, 0.62, 0.26), leaf2 = srgb(0.5, 0.74, 0.3);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.283, da = 0.5;
    const c = Math.cos(a), s = Math.sin(a);
    const A = [c * 0.03, 0.06, s * 0.03], L = [Math.cos(a - da) * 0.12, 0.1, Math.sin(a - da) * 0.12], T = [c * 0.2, 0.07, s * 0.2], R = [Math.cos(a + da) * 0.12, 0.1, Math.sin(a + da) * 0.12];
    t.tri(A, T, L, i % 2 ? pet : pet2, [0.3, 0], [1, 0], [0.7, 0]); t.tri(A, R, T, pet, [0.3, 0], [0.7, 0], [1, 0]);
  }
  for (let i = 0; i < 4; i++) { const a0 = (i / 4) * 6.283, a1 = ((i + 1) / 4) * 6.283; t.tri([0, 0.1, 0], [Math.cos(a1) * 0.035, 0.065, Math.sin(a1) * 0.035], [Math.cos(a0) * 0.035, 0.065, Math.sin(a0) * 0.035], ctr, [0.3, 0], [0.3, 0], [0.3, 0]); }
  for (const [a, len, col] of [[0.6, 0.34, leaf], [2.9, 0.3, leaf2], [4.6, 0.36, leaf]]) {     // leaves folded along the midrib
    const c = Math.cos(a), s = Math.sin(a), px = -s, pz = c;
    const A = [c * 0.05, 0.0, s * 0.05], T = [c * len, -0.04, s * len], M = [c * len * 0.5, 0.0, s * len * 0.5];
    const L = [M[0] + px * 0.075, 0.04, M[2] + pz * 0.075], R = [M[0] - px * 0.075, 0.04, M[2] - pz * 0.075];
    t.tri(A, L, T, col, [0.2, 0], [0.8, 0], [1, 0]); t.tri(A, T, R, col, [0.2, 0], [1, 0], [0.8, 0]);
  }
  return t.geo();
}

function makeTrees(shared) {
  const group = new THREE.Group(), rnd = rng(23);
  // trunks (lathe with a flare + three boughs)
  const trunkMat = new THREE.MeshStandardMaterial({ color: srgb(0.45, 0.32, 0.24), roughness: 0.9 });
  softMaterial(trunkMat, { key: 'trunk', color: 'diffuseColor.rgb *= 0.75 + 0.5 * fbm2(vec2(atan(vObjPos.x, vObjPos.z) * 3.0, vObjPos.y * 1.5));' });
  const trunkGeo = new THREE.LatheGeometry([[0.42, 0], [0.3, 0.25], [0.22, 0.9], [0.2, 2.0], [0.24, 2.9], [0.12, 3.6], [0.0, 4.2]].map(([r, y]) => new THREE.Vector2(r, y)), 12);
  const boughGeo = new THREE.CylinderGeometry(0.06, 0.13, 1.9, 7).translate(0, 0.95, 0);
  const ballGeo = new THREE.IcosahedronGeometry(1, 3);
  const shellMat = new THREE.MeshStandardMaterial({ color: srgb(1.0, 0.72, 0.82), roughness: 0.3 });
  softMaterial(shellMat, { key: 'treeShell', color: 'if (sf > 0.5) discard;' });
  const coreMat = new THREE.MeshStandardMaterial({ color: srgb(0.3, 0.5, 0.24), roughness: 0.95 });
  softMaterial(coreMat, { key: 'treeCore', color: 'if (sf < 0.5) discard; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.6, 0.72), 0.35 * fbm2(vWorldPos.xz * 2.0 + vWorldPos.y * 1.7)) * (0.7 + 0.5 * fbm2(vWorldPos.xy * 3.0 + vWorldPos.z));' });
  const balls = [];
  const sBase = [], sNrm = [], sParm = [];
  TREES.forEach((T, ti) => {
    const s = T.s;
    const tr = new THREE.Mesh(trunkGeo, trunkMat); tr.position.set(T.x, 0, T.z); tr.scale.setScalar(s); tr.rotation.y = rnd() * 6; tr.castShadow = true; group.add(tr);
    const lobes = [[0, 4.5, 0, 2.25], [1.5, 3.9, 0.5, 1.55], [-1.3, 4.0, -0.7, 1.6], [0.2, 4.1, 1.5, 1.4], [-0.3, 5.6, -0.2, 1.5]];
    const ry = rnd() * 6.283, cy = Math.cos(ry), sy = Math.sin(ry);
    lobes.forEach(([lx, ly, lz, lr], li) => {
      const c = new THREE.Vector3(T.x + (lx * cy + lz * sy) * s, ly * s, T.z + (-lx * sy + lz * cy) * s), R = lr * s;
      balls.push({ c, R });
      const shell = new THREE.Mesh(ballGeo, shellMat); shell.position.copy(c); shell.scale.setScalar(R); shell.castShadow = true; group.add(shell);
      const core = new THREE.Mesh(ballGeo, coreMat); core.position.copy(c); core.scale.setScalar(R * 0.86); group.add(core);
      if (li > 0 && li < 4) { const b = new THREE.Mesh(boughGeo, trunkMat); b.position.set(T.x, 2.5 * s, T.z); b.lookAt(c); b.rotateX(Math.PI / 2); b.scale.setScalar(s); group.add(b); }
    });
    // sprigs on the outer shell of the union of lobes
    const mine = balls.slice(-lobes.length);
    let placed = 0, guard = 0;
    while (placed < 470 && guard++ < 6000) {
      const L = mine[Math.floor(rnd() * mine.length)];
      const u = rnd() * 2 - 1, a = rnd() * 6.283, q = Math.sqrt(1 - u * u);
      const n = new THREE.Vector3(q * Math.cos(a), u, q * Math.sin(a));
      if (n.y < -0.55) continue;
      const p = L.c.clone().addScaledVector(n, L.R * (0.9 + rnd() * 0.12));
      if (mine.some((o) => o !== L && p.distanceTo(o.c) < o.R * 0.88)) continue;
      sBase.push(p.x, p.y, p.z); sNrm.push(n.x, n.y, n.z); sParm.push(1.25 + rnd() * 0.9, rnd() * 6.283, rnd(), rnd());
      placed++;
    }
  });
  const g = new THREE.InstancedBufferGeometry().copy(sprigGeo()); g.instanceCount = sParm.length / 4;
  g.setAttribute('aBase', new THREE.InstancedBufferAttribute(new Float32Array(sBase), 3));
  g.setAttribute('aNrm', new THREE.InstancedBufferAttribute(new Float32Array(sNrm), 3));
  g.setAttribute('aParm', new THREE.InstancedBufferAttribute(new Float32Array(sParm), 4));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, side: THREE.DoubleSide });
  patchMaterial(mat, {
    key: 'sprig', uniforms: { ...softU, ...shared.windU },
    vertPars: SOFT_GLSL + WIND_GLSL + /* glsl */ `
      attribute vec2 aW; attribute vec3 aBase; attribute vec3 aNrm; attribute vec4 aParm;
      varying float vLit;
      mat3 sprigBasis(out vec3 w){
        w = windAt(aBase);
        // the whole sprig leans downwind and flutters; the flutter rate rises with wind speed
        float sp = length(w);
        vec3 n = normalize(aNrm + w * 0.1 + 0.16 * (0.4 + sp) * vec3(sin(uWTime * (4.0 + aParm.z * 5.0) + aParm.z * 40.0), 0.0, cos(uWTime * (3.3 + aParm.w * 5.0) + aParm.w * 31.0)));
        vec3 t = normalize(cross(n, vec3(0.31, 0.9, 0.22)));
        vec3 b = cross(n, t);
        float c = cos(aParm.y), s = sin(aParm.y);
        return mat3(t * c + b * s, n, b * c - t * s);
      }`,
    vertNormal: /* glsl */ `{ vec3 w0; mat3 B0 = sprigBasis(w0); objectNormal = B0 * objectNormal; }`,
    vert: /* glsl */ `{
      vec3 w; mat3 B = sprigBasis(w);
      float sfv = smoothstep(0.0, -1.2 - aParm.w * 1.5, softEdge(aBase.xz));
      vec3 q = position * aParm.x * sfv;
      q.y += aW.x * 0.03 * sin(uWTime * 9.0 + aParm.z * 50.0) * length(w);
      transformed = aBase + B * q + w * 0.035 * aW.x;
      vLit = 0.75 + 0.5 * aParm.w;
    }`,
    fragPars: 'varying float vLit;',
    color: 'diffuseColor.rgb *= vLit; pmEmissive = diffuseColor.rgb * 0.08;',
  });
  const sprigs = new THREE.Mesh(g, mat); sprigs.frustumCulled = false; sprigs.receiveShadow = false; group.add(sprigs);
  return { group, balls };
}

// ------------------------------------------------------------------ petals
const N_PET = 3600;
function makePetals(wind) {
  // one curved petal (a little bowl), true 3D
  const t = new Tri(), w = new THREE.Color(1, 1, 1);
  const P = (x, z) => [x * (1 - 0.25 * Math.abs(x)), 0.7 * x * x + 0.3 * (z - 0.5) * (z - 0.5), z];
  const rows = [[0.0, 0.0], [0.2, 0.14], [0.36, 0.36], [0.44, 0.6], [0.38, 0.82], [0.2, 0.96], [0.0, 1.0]];
  for (let i = 0; i < rows.length - 1; i++) {
    const [w0, z0] = rows[i], [w1, z1] = rows[i + 1];
    const A = P(-w0, z0), B = P(w0, z0), C = P(w1, z1), D = P(-w1, z1), M0 = P(0, z0), M1 = P(0, z1);
    t.tri(A, M0, M1, w, [0, 0], [0, 0], [0, 0]); t.tri(A, M1, D, w, [0, 0], [0, 0], [0, 0]);
    t.tri(M0, B, C, w, [0, 0], [0, 0], [0, 0]); t.tri(M0, C, M1, w, [0, 0], [0, 0], [0, 0]);
  }
  const geo = t.geo(); geo.translate(0, 0, -0.5); geo.deleteAttribute('color'); geo.deleteAttribute('aW');
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, side: THREE.DoubleSide });
  patchMaterial(mat, { key: 'petal', color: 'pmEmissive = diffuseColor.rgb * 0.16;' });
  const mesh = new THREE.InstancedMesh(geo, mat, N_PET);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;
  const cols = [srgb(1.0, 0.78, 0.86), srgb(1.0, 0.9, 0.93), srgb(1.0, 0.62, 0.76), srgb(1.0, 0.96, 0.85), srgb(0.98, 0.72, 0.9)];
  const c = new THREE.Color();
  for (let i = 0; i < N_PET; i++) { c.copy(cols[i % cols.length]); mesh.setColorAt(i, c); }
  const pos = new Float32Array(N_PET * 3), vel = new Float32Array(N_PET * 3), ph = new Float32Array(N_PET * 4);   // ph: spin phase, spin rate, tilt, size
  const state = new Uint8Array(N_PET);       // 0 dormant, 1 flying, 2 landed
  const age = new Float32Array(N_PET);
  const m = mesh.instanceMatrix.array; m.fill(0);
  let cursor = 0, landed = 0;
  const _w = [0, 0, 0];
  const q = new THREE.Quaternion(), e = new THREE.Euler(), mat4 = new THREE.Matrix4(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  function write(i) {
    const s = ph[i * 4 + 3];
    if (state[i] === 2) e.set(0.12 * Math.sin(ph[i * 4] * 7), ph[i * 4], 0.1 * Math.cos(ph[i * 4] * 5));
    else e.set(ph[i * 4] * 1.3 + ph[i * 4 + 2], ph[i * 4] * 0.7, ph[i * 4] + ph[i * 4 + 2] * 2);
    q.setFromEuler(e); v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); sc.set(s, s, s);
    mat4.compose(v, q, sc); mat4.toArray(m, i * 16);
  }
  function spawn(x, y, z, vx, vy, vz) {
    // recycle: dormant first, otherwise the oldest slot in round-robin order
    let i = cursor; cursor = (cursor + 1) % N_PET;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    ph[i * 4] = Math.random() * 6.283; ph[i * 4 + 1] = 3 + Math.random() * 6; ph[i * 4 + 2] = Math.random() * 6.283; ph[i * 4 + 3] = 0.05 + Math.random() * 0.035;
    state[i] = 1; age[i] = 0;
  }
  function update(dt) {
    let fly = 0; landed = 0;
    for (let i = 0; i < N_PET; i++) {
      const st = state[i]; if (st === 0) continue;
      const a = i * 3;
      if (st === 2) {
        landed++;
        // a strong gust (twirl vortex, ring pulse) picks landed petals up again
        if (((i + frame) & 7) === 0) {
          wind.sample(pos[a], 0.1, pos[a + 2], _w);
          const sp2 = _w[0] * _w[0] + _w[2] * _w[2];
          if (sp2 > 3.2 + ph[i * 4 + 2]) { state[i] = 1; vel[a] = _w[0] * 0.5; vel[a + 1] = 1.2 + Math.random() * 1.6 + Math.sqrt(sp2) * 0.25; vel[a + 2] = _w[2] * 0.5; age[i] = 0; }
          else if (sp2 > 0.9) { // skitter along the ground
            pos[a] += _w[0] * dt * 0.9; pos[a + 2] += _w[2] * dt * 0.9; ph[i * 4] += dt * 3; write(i);
          }
        }
        continue;
      }
      fly++;
      age[i] += dt;
      wind.sample(pos[a], pos[a + 1], pos[a + 2], _w);
      const p0 = ph[i * 4] += ph[i * 4 + 1] * dt;
      // flutter: the petal slides sideways as it rocks, and falls slower when flat
      const fl = Math.sin(p0), k = 2.6 * dt;
      vel[a] += (_w[0] + fl * 0.8 * Math.cos(ph[i * 4 + 2]) - vel[a]) * k;
      vel[a + 2] += (_w[2] + fl * 0.8 * Math.sin(ph[i * 4 + 2]) - vel[a + 2]) * k;
      vel[a + 1] += (_w[1] * 1.6 - 0.55 - 0.3 * Math.abs(Math.cos(p0)) - vel[a + 1]) * k;
      pos[a] += vel[a] * dt; pos[a + 1] += vel[a + 1] * dt; pos[a + 2] += vel[a + 2] * dt;
      if (pos[a + 1] < 0.015 + (i % 7) * 0.002) {
        const d = Math.hypot(pos[a] - FOUNTAIN.x, pos[a + 2] - FOUNTAIN.z);
        pos[a + 1] = 0.015 + (i % 7) * 0.002; state[i] = 2;
        if (d < 2.86) pos[a + 1] = d < 2.46 ? 0.585 : 0.71;        // lands on the water / rim of the fountain
      }
      write(i);
    }
    frame++;
    mesh.instanceMatrix.needsUpdate = true;
    return fly;
  }
  let frame = 0;
  return { mesh, spawn, update, get landed() { return landed; } };
}

// ------------------------------------------------------------------
export function createFlora(world) {
  const { scene, shared, wind } = world;
  const flowers = makeFlowers(shared); scene.add(flowers.group);
  const trees = makeTrees(shared); scene.add(trees.group);
  const petals = makePetals(wind); scene.add(petals.mesh);
  let acc = 0, grow = 0;
  return {
    flowers, trees, petals,
    // petals fly off the skirt hem / a point
    burst(x, y, z, n, speed = 2.2, up = 1.5) {
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = speed * (0.4 + Math.random() * 0.8); petals.spawn(x + Math.cos(a) * 0.25, y + Math.random() * 0.3, z + Math.sin(a) * 0.25, Math.cos(a) * s, up * (0.3 + Math.random()), Math.sin(a) * s); }
    },
    update(dt, softR, t) {
      // soft trees shed petals steadily; more when the gust passes through them
      grow = Math.min(1, grow + dt / 240 * (softR > 3 ? 1 : 0));
      flowers.uniforms.uGrow.value = grow;
      const live = trees.balls.filter((b) => Math.hypot(b.c.x, b.c.z) + 1.0 < softR);
      if (live.length) {
        acc += dt * (5 + live.length * 1.1);
        while (acc > 1) {
          acc -= 1;
          const b = live[Math.floor(Math.random() * live.length)];
          const g = wind.gustAt(b.c.x, b.c.z);
          if (Math.random() > 0.25 + g * 0.6) continue;
          const a = Math.random() * 6.283, u = Math.random() * 1.2 - 0.4, q = Math.sqrt(Math.max(0, 1 - u * u));
          petals.spawn(b.c.x + q * Math.cos(a) * b.R, b.c.y + u * b.R, b.c.z + q * Math.sin(a) * b.R, 0, -0.2, 0);
        }
      }
      return petals.update(dt);
    },
  };
}

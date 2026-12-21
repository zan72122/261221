// Falling petals that settle and stay on the (heaved) floor, and the gold motes that fly from the
// princess's hand to wherever the wood is being traced.  Both are small solid meshes, instanced.
import * as THREE from 'three';
import { U, GLSL_NOISE, GLSL_FLOOR, bindShared, clockData } from './shared.js';
import { makeRng, TAU } from './util.js';

// ---------------------------------------------------------------------------------------------------
function petalGeometry() {
  // lies in XZ (normal +Y), base at the origin, length 1 along +Z, gently cupped
  const P = [[0, 0], [-0.42, 0.42], [0.42, 0.42], [-0.34, 0.9], [0.34, 0.9], [0, 0.78]];
  const pos = [], nor = [], uv = [];
  for (const [x, z] of P) { const y = 0.3 * x * x + 0.12 * z * z; pos.push(x, y, z); const n = new THREE.Vector3(-0.6 * x, 1, -0.24 * z).normalize(); nor.push(n.x, n.y, n.z); uv.push(x, z); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([0, 2, 1, 1, 2, 5, 1, 5, 3, 2, 4, 5]);
  return g;
}
const PETAL_PARS = /* glsl */`
attribute vec4 iA; attribute vec4 iB; attribute vec2 aLeaf;
varying vec3 vPC;
${GLSL_NOISE}
${GLSL_FLOOR}
`;
const PETAL_NORMAL = /* glsl */`
float pTau = uTime - iA.w;
float pSeed = iB.x;
float pFall = (iA.y - 0.03) / iB.y;
float pT = clamp(pTau, 0.0, pFall);
vec3 pC = iA.xyz;
float pFl = smoothstep(0.0, 1.2, pT);
pC.y -= iB.y * pT * (0.85 + 0.15 * sin(pT * 2.1 + pSeed * 30.0));
pC.x += iB.z * pT + sin(pT * 1.7 + pSeed * 60.0) * 0.2 * pFl;
pC.z += iB.w * pT + cos(pT * 1.3 + pSeed * 90.0) * 0.2 * pFl;
float pGround = floorLift(pC.xz) * 0.92 + 0.005 + fract(pSeed * 7.7) * 0.008;
pC.y = max(pC.y, pGround);
float pAir = smoothstep(0.0, 0.06, pC.y - pGround);
float a1 = (pSeed * 40.0 + pT * (2.6 + 2.4 * fract(pSeed * 3.3))) * pAir + (fract(pSeed * 13.1) - 0.5) * 0.5 * (1.0 - pAir);
float a2 = pSeed * 70.0 + pT * (1.4 + 2.0 * fract(pSeed * 5.1));
float a3 = (pSeed * 23.0 + pT * 1.9) * pAir;
float c1 = cos(a1), s1 = sin(a1), c2 = cos(a2), s2 = sin(a2), c3 = cos(a3), s3 = sin(a3);
mat3 pR = mat3(c2, 0.0, -s2, 0.0, 1.0, 0.0, s2, 0.0, c2) * mat3(1.0, 0.0, 0.0, 0.0, c1, s1, 0.0, -s1, c1) * mat3(c3, s3, 0.0, -s3, c3, 0.0, 0.0, 0.0, 1.0);
vec3 objectNormal = pR * normal;
`;
const PETAL_BEGIN = /* glsl */`
float pS = (0.026 + 0.014 * fract(pSeed * 17.3)) * step(0.0, pTau) * step(0.5, iA.y);
vec3 transformed = pC + pR * (position - vec3(0.0, 0.0, 0.45)) * pS;
`;

export function buildPetals(scene, flora, N = 6000) {
  const g = new THREE.InstancedBufferGeometry();
  const pg = petalGeometry();
  g.index = pg.index; for (const k of ['position', 'normal', 'aLeaf']) g.setAttribute(k, pg.getAttribute(k));
  const aA = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), aB = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
  aA.setUsage(THREE.DynamicDrawUsage); aB.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < N; i++) { aA.array[i * 4 + 3] = 1e9; aB.array[i * 4 + 1] = 1; }
  g.setAttribute('iA', aA); g.setAttribute('iB', aB); g.instanceCount = 0;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uFloorTex', 'uFloorRect']);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + PETAL_PARS)
      .replace('#include <beginnormal_vertex>', PETAL_NORMAL)
      .replace('#include <begin_vertex>', PETAL_BEGIN + '\nvPC = vec3(aLeaf, pSeed);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPC; vec3 fTrans;')
      .replace('#include <lights_physical_pars_fragment>', /* glsl */`#include <lights_physical_pars_fragment>
        #undef RE_Direct
        void RE_Direct_Petal( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
          RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
          reflectedLight.directDiffuse += directLight.color * fTrans * (saturate( dot( -geometryNormal, directLight.direction ) ) * 0.7 + 0.08);
        }
        #define RE_Direct RE_Direct_Petal`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        { float d = vPC.y; float h = fract(vPC.z * 9.1);
          vec3 c = mix(vec3(0.86, 0.42, 0.52), vec3(0.98, 0.80, 0.84), smoothstep(0.0, 0.7, d)) * (0.72 + 0.12 * h);
          diffuseColor.rgb = c; fTrans = c * vec3(0.9, 0.6, 0.65); }`);
  };
  const dmat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  dmat.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uFloorTex', 'uFloorRect']);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + PETAL_PARS).replace('#include <begin_vertex>', PETAL_NORMAL + PETAL_BEGIN);
  };
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.customDepthMaterial = dmat;
  scene.add(mesh);
  const rng = makeRng(808);
  const src = flora.blossoms, ns = src.length / 5;
  let head = 0, acc = 0, lo = N, hi = -1;
  const put = (x, y, z, t0, speed, dx, dz) => {
    const i = head++ % N;
    aA.array.set([x, y, z, t0], i * 4); aB.array.set([rng(), speed, dx, dz], i * 4);
    if (i < lo) lo = i; if (i > hi) hi = i;
    if (g.instanceCount < N) g.instanceCount = Math.max(g.instanceCount, i + 1);
  };
  const petals = {
    mesh, count: () => Math.min(head, N),
    // drop n petals from open blossoms (wind = current drift, m/s)
    shed(n, t, wind) {
      if (!ns) return;
      for (let k = 0; k < n; k++) {
        let best = -1;
        for (let tr = 0; tr < 4; tr++) {
          const j = rng.int(ns) * 5; if (clockData[src[j + 4]] < src[j + 3]) continue;
          if (best < 0 || (src[j + 2] > src[best + 2] && rng() < 0.75)) best = j;
        }
        if (best < 0) continue;
        put(src[best] + rng.range(-0.05, 0.05), src[best + 1] - 0.03, src[best + 2] + rng.range(-0.05, 0.05), t + rng() * 0.3, rng.range(0.55, 1.05), wind.x * rng.range(0.6, 1.4) + rng.range(-0.08, 0.08), wind.z * rng.range(0.6, 1.4) + rng.range(-0.08, 0.08));
      }
    },
    // a handful thrown from a point (when the finger brushes blossom)
    puff(p, n, t) { for (let k = 0; k < n; k++) put(p.x + rng.range(-0.1, 0.1), Math.max(0.6, p.y + rng.range(0, 0.25)), p.z + rng.range(-0.1, 0.1), t + rng() * 0.2, rng.range(0.4, 0.8), rng.range(-0.25, 0.25), rng.range(-0.25, 0.25)); },
    update(dt, t, rate, wind) {
      acc += rate * dt; const n = Math.floor(acc); acc -= n; if (n) petals.shed(n, t, wind);
      if (hi >= lo) { aA.addUpdateRange(lo * 4, (hi - lo + 1) * 4); aB.addUpdateRange(lo * 4, (hi - lo + 1) * 4); aA.needsUpdate = true; aB.needsUpdate = true; lo = N; hi = -1; }
    },
  };
  return petals;
}

// ---------------------------------------------------------------------------------------------------
export function buildMotes(scene, N = 360) {
  const og = new THREE.OctahedronGeometry(1, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = og.index; g.setAttribute('position', og.getAttribute('position')); g.setAttribute('normal', og.getAttribute('normal'));
  const aA = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), aB = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
  aA.setUsage(THREE.DynamicDrawUsage); aB.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < N; i++) aA.array[i * 4 + 3] = -1e9;
  g.setAttribute('iA', aA); g.setAttribute('iB', aB); g.instanceCount = N;
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5.0, 3.1, 0.9) });
  mat.onBeforeCompile = (sh) => {
    bindShared(sh, ['uTime']);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute vec4 iA; attribute vec4 iB;')
      .replace('#include <begin_vertex>', /* glsl */`
        float sd = iB.w; float dur = 0.55 + 0.5 * fract(sd * 7.3);
        float k = (uTime - iA.w) / dur;
        float e = k * k * (3.0 - 2.0 * k);
        vec3 a = iA.xyz, b = iB.xyz; vec3 ab = b - a; float L = length(ab) + 1e-4;
        vec3 side = normalize(cross(ab / L, vec3(0.31, 0.9, 0.29)) + 1e-4), up2 = cross(side, ab / L);
        float ph = sd * 6.283 * 3.0, arc = sin(3.14159 * clamp(k, 0.0, 1.0));
        vec3 c = mix(a, b, e) + (side * cos(ph + k * 5.0) + up2 * sin(ph + k * 5.0)) * arc * (0.05 + 0.1 * L) * (0.4 + fract(sd * 3.1)) + vec3(0.0, arc * 0.12 * L, 0.0);
        float sz = (0.006 + 0.007 * fract(sd * 11.7)) * sqrt(max(arc, 0.0)) * step(0.0, k) * step(k, 1.0);
        float sp = uTime * 6.0 + ph; float cs = cos(sp), sn = sin(sp);
        vec3 lp = vec3(position.x * cs - position.z * sn, position.y * 1.5, position.x * sn + position.z * cs);
        vec3 transformed = c + lp * sz;`);
  };
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; scene.add(mesh);
  let head = 0, lo = N, hi = -1; const rng = makeRng(55);
  return {
    mesh,
    emit(a, b, t, n = 1) {
      for (let k = 0; k < n; k++) {
        const i = head++ % N;
        aA.array.set([a.x + rng.range(-0.02, 0.02), a.y + rng.range(-0.02, 0.02), a.z + rng.range(-0.02, 0.02), t + rng() * 0.08], i * 4);
        aB.array.set([b.x + rng.range(-0.05, 0.05), b.y + rng.range(-0.03, 0.05), b.z + rng.range(-0.05, 0.05), rng()], i * 4);
        if (i < lo) lo = i; if (i > hi) hi = i;
      }
    },
    update() { if (hi >= lo) { aA.addUpdateRange(lo * 4, (hi - lo + 1) * 4); aB.addUpdateRange(lo * 4, (hi - lo + 1) * 4); aA.needsUpdate = true; aB.needsUpdate = true; lo = N; hi = -1; } },
  };
}

// ---------------------------------------------------------------------------------------------------
// Butterflies that come once the room has blossom for them: two hinged wings and a body, flapping in the
// vertex shader as they wander a loop around the flowering furniture.
export function buildButterflies(scene, spots) {
  const pos = [], side = [], idx = [];
  // wings in the XZ plane, hinge on the Z axis; aSide = -1 | +1 (0 = body)
  const wing = (s) => { const b = pos.length / 3; pos.push(0, 0, 0.35, s * 1.0, 0, 0.75, s * 0.9, 0, -0.05, 0, 0, -0.1, s * 0.6, 0, -0.75, 0, 0, -0.45); for (let i = 0; i < 6; i++) side.push(s); idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b + 3, b + 2, b + 4, b + 3, b + 4, b + 5); };
  wing(-1); wing(1);
  { const b = pos.length / 3; pos.push(0, 0.05, 0.5, -0.06, 0, 0, 0.06, 0, 0, 0, 0.04, -0.55); for (let i = 0; i < 4; i++) side.push(0); idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1)); g.setIndex(idx);
  const nor = new Float32Array(pos.length); for (let i = 1; i < nor.length; i += 3) nor[i] = 1; g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const N = spots.length, rng = makeRng(77);
  const aC = new Float32Array(N * 4), aD = new Float32Array(N * 4);
  const hues = [0.13, 0.58, 0.93, 0.08, 0.75, 0.52];
  spots.forEach((s, i) => { aC.set([s.x, s.y, s.z, s.r], i * 4); aD.set([rng() * 6.28, rng.range(0.35, 0.6), hues[i % hues.length], 1e9], i * 4); });
  const attrD = new THREE.InstancedBufferAttribute(aD, 4); attrD.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iC', new THREE.InstancedBufferAttribute(aC, 4)); g.setAttribute('iD', attrD); g.instanceCount = N;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide });
  const VERT = /* glsl */`
    float bt = uTime * iD.y, ph = iD.x;
    vec3 bp0 = iC.xyz + vec3(cos(bt + ph) * iC.w, sin(bt * 1.7 + ph) * 0.3 + sin(uTime * 2.3 + ph) * 0.06, sin(bt * 1.3 + ph * 2.0) * iC.w * 0.8);
    float bt1 = bt + 0.06;
    vec3 bp1 = iC.xyz + vec3(cos(bt1 + ph) * iC.w, sin(bt1 * 1.7 + ph) * 0.3 + sin(uTime * 2.3 + ph) * 0.06, sin(bt1 * 1.3 + ph * 2.0) * iC.w * 0.8);
    vec3 fw = normalize(bp1 - bp0), rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw)), up = cross(fw, rt);
    float flap = sin(uTime * 19.0 + ph * 7.0) * 0.95 + 0.25;
    float ca = cos(flap), sa = sin(flap);
    vec3 lp = position; vec3 ln = vec3(0.0, 1.0, 0.0);
    if (aSide != 0.0) { lp = vec3(position.x * ca, abs(position.x) * sa, position.z); ln = vec3(-aSide * sa, ca, 0.0); }
    float bs = 0.05 * smoothstep(0.0, 2.0, uTime - iD.w);
  `;
  mat.onBeforeCompile = (sh) => {
    bindShared(sh, ['uTime']);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute float aSide; attribute vec4 iC; attribute vec4 iD; varying vec3 vBf;')
      .replace('#include <beginnormal_vertex>', VERT + 'vec3 objectNormal = rt * ln.x + up * ln.y + fw * ln.z;')
      .replace('#include <begin_vertex>', 'vec3 transformed = bp0 + (rt * lp.x + up * lp.y + fw * lp.z) * bs; vBf = vec3(position.x, position.z, iD.z);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBf;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        { float h = vBf.z; vec3 base = clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); base = mix(vec3(1.0), base, 0.75);
          float d = length(vBf.xy * vec2(1.0, 0.8)); float edge = smoothstep(0.62, 0.9, d);
          vec3 c = mix(base, vec3(0.08, 0.05, 0.05), edge); c = mix(c, vec3(1.0, 0.95, 0.8), smoothstep(0.12, 0.0, abs(d - 0.45)) * 0.5);
          if (abs(vBf.x) < 0.07) c = vec3(0.1, 0.07, 0.06);
          diffuseColor.rgb = c; }`);
  };
  const dmat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  dmat.onBeforeCompile = (sh) => {
    bindShared(sh, ['uTime']);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute float aSide; attribute vec4 iC; attribute vec4 iD;')
      .replace('#include <begin_vertex>', VERT + 'vec3 transformed = bp0 + (rt * lp.x + up * lp.y + fw * lp.z) * bs;');
  };
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = true; mesh.customDepthMaterial = dmat; scene.add(mesh);
  let shown = 0;
  return { mesh, count: N, shown: () => shown, release(t) { if (shown < N) { aD[shown * 4 + 3] = t; attrD.needsUpdate = true; shown++; } } };
}

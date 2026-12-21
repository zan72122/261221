// Dress parts built procedurally: layered petal skirt, puffed sleeves and the gold-leaf crown.
import * as THREE from 'three';
import { B } from './rig.js';
import { patchLighting, NOISE_GLSL } from './skin.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- shared cloth material
// vertex attributes: cloth = (tone 0 ivory..1 cherry pink, gold 0/1, sway 0..1, shade 0..1)
export function makeClothMaterial(uni, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uni);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 cloth; varying vec4 vCloth; varying vec3 vBind;
uniform float uTime; uniform vec3 uSwing; uniform vec3 uWindL; uniform float uFlutter;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vCloth = cloth; vBind = position;
  #ifdef PR_SKIRT
  {
    float k = cloth.z; float k2 = k * k;
    float ang = atan( position.x, position.z );
    // lagging twist and swing of the hem (driven by springs on the CPU)
    float tw = uSwing.z * k2; float cs = cos( tw ), sn = sin( tw );
    transformed.xz = mat2( cs, -sn, sn, cs ) * transformed.xz;
    transformed.xz += uSwing.xy * k2;
    transformed.y += 0.35 * k2 * dot( uSwing.xy, normalize( position.xz + 1e-4 ) ) * 0.4;
    // ripples running round the hem; stronger with wind and motion
    float amp = ( 0.006 + 0.022 * uFlutter ) * k2;
    vec2 rad = normalize( position.xz + 1e-4 );
    float rp = sin( ang * 7.0 + uTime * 1.7 + position.y * 9.0 ) + 0.6 * sin( ang * 13.0 - uTime * 2.3 + position.y * 15.0 );
    transformed.xz += rad * rp * amp;
    float wl = length( uWindL.xz );
    transformed.xz += uWindL.xz * k2 * ( 0.05 + 0.03 * sin( uTime * 2.6 + ang * 3.0 ) );
    transformed.y += wl * k2 * 0.02 * sin( uTime * 3.3 + ang * 5.0 );
  }
  #endif`);
    patchLighting(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vCloth; varying vec3 vBind;
uniform vec3 uIvory; uniform vec3 uPink; uniform vec3 uGold;
${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float prTone = vCloth.x; float prGold = smoothstep( 0.45, 0.55, vCloth.y );
  vec3 prC = mix( uIvory, uPink, prTone );
  // fine weave + soft satin streaks along the fall of the cloth
  float prW = prNoise( vBind * vec3( 700.0, 260.0, 700.0 ) ) * 0.5 + prNoise( vBind * vec3( 90.0, 14.0, 90.0 ) ) * 0.5;
  prC *= 0.93 + 0.10 * prW;
  prC = mix( prC, uGold, prGold );
  diffuseColor.rgb = prC;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix( 0.58, 0.36, prGold );`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor = prGold * 0.8;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  prSSS = vec3( 0.28, 0.22, 0.20 ) * ( 1.0 - prGold ); prSSSAmt = 1.0 - prGold; prThin = 0.25 * ( 1.0 - prGold ); prThinCol = vec3( 1.0, 0.62, 0.62 ); prShadowK = 0.9;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  float prSh = mix( 1.0, vCloth.w, 0.85 );
  reflectedLight.indirectDiffuse *= prSh; reflectedLight.directDiffuse *= mix( 1.0, prSh, 0.5 );
  // satin sheen at grazing angles
  float prRim = pow( 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) ), 3.0 );
  reflectedLight.indirectSpecular += prRim * 0.10 * mix( vec3( 1.0 ), diffuseColor.rgb, 0.5 ) * ( reflectedLight.indirectDiffuse.g * 2.0 + 0.08 ) * prSh;`);
  };
  if (opts.skirt) mat.defines = { PR_SKIRT: 1 };
  mat.customProgramCacheKey = () => 'pr-cloth' + (opts.skirt ? 'S' : '');
  return mat;
}

export function makeClothUniforms() {
  return {
    uTime: { value: 0 }, uSwing: { value: new THREE.Vector3() }, uWindL: { value: new THREE.Vector3() }, uFlutter: { value: 0 },
    uIvory: { value: new THREE.Color(0xf7efe0) }, uPink: { value: new THREE.Color(0xf2a3b6) }, uGold: { value: new THREE.Color(0xe9b44c) },
  };
}

class Builder {
  constructor() { this.pos = []; this.nrm = []; this.cloth = []; this.idx = []; this.si = []; this.sw = []; }
  vert(p, c, skin) { this.pos.push(p[0], p[1], p[2]); this.cloth.push(c[0], c[1], c[2], c[3]); if (skin) { this.si.push(skin[0], skin[1], 0, 0); this.sw.push(1 - skin[2], skin[2], 0, 0); } return this.pos.length / 3 - 1; }
  grid(nu, nv, fn, wrap = false) {      // fn(i, j) -> vertex index
    const ids = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) ids.push(wrap && i === nu ? ids[j * (nu + 1)] : fn(i, j));
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = ids[j * (nu + 1) + i], b = ids[j * (nu + 1) + i + 1], c = ids[(j + 1) * (nu + 1) + i], d = ids[(j + 1) * (nu + 1) + i + 1]; this.idx.push(a, c, b, b, c, d); }
  }
  build(skinned) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('cloth', new THREE.Float32BufferAttribute(this.cloth, 4));
    if (skinned) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4)); }
    g.setIndex(this.idx); g.computeVertexNormals();
    return g;
  }
}

// ---------------------------------------------------------------- skirt
// Local frame = body space (the mesh hangs from the hips).  Waist at y = Y0, hem just above the floor.
export const SKIRT = { y0: 1.004, y1: 0.022, rx0: 0.097, rz0: 0.070, cz: -0.006, R: 0.50 };
function skirtRadius(v) { return Math.pow(Math.sin(Math.min(v, 1) * Math.PI * 0.5), 0.72); }
function skirtPoint(ang, v, off, out) {
  const s = skirtRadius(v);
  // folds: deeper towards the hem
  const fold = (0.5 + 0.5 * Math.cos(ang * 10)) * 0.030 * v * v + 0.012 * Math.sin(ang * 23 + 1.3) * v * v;
  const rx = mix(SKIRT.rx0, SKIRT.R, s) + off - fold, rz = mix(SKIRT.rz0, SKIRT.R * 0.97, s) + off - fold;
  out[0] = Math.sin(ang) * rx; out[1] = mix(SKIRT.y0, SKIRT.y1, v); out[2] = SKIRT.cz + Math.cos(ang) * rz;
  return out;
}
export function makeSkirtGeometry() {
  const b = new Builder(); const p = [0, 0, 0];
  // under-skirt: full bell, deep cherry pink towards the scalloped hem
  const NU = 96, NV = 26;
  b.grid(NU, NV, (i, j) => {
    const ang = i / NU * Math.PI * 2; let v = j / NV;
    const scallop = 0.018 * Math.abs(Math.sin(ang * 10));
    skirtPoint(ang, v, 0, p); if (j === NV) p[1] += scallop;
    const tone = sstep(0.25, 1.0, v) * 0.95 + 0.05;
    const hem = v > 0.97 ? 1 : 0;
    return b.vert(p, [tone, hem, v, 1 - 0.45 * sstep(0.0, 0.5, v) * (1 - sstep(0.75, 1, v))]);
  }, true);
  // petal layers: each petal hangs from the waist and ends in a rounded point
  const layers = [
    { n: 8, len: 0.86, off: 0.007, phase: 0.5, tone0: 0.30, tone1: 0.80, width: 1.34 },
    { n: 8, len: 0.62, off: 0.016, phase: 0.0, tone0: 0.02, tone1: 0.46, width: 1.30 },
    { n: 8, len: 0.36, off: 0.024, phase: 0.5, tone0: 0.0, tone1: 0.12, width: 1.22 },
  ];
  for (const L of layers) {
    for (let k = 0; k < L.n; k++) {
      const a0 = (k + L.phase) / L.n * Math.PI * 2, half = Math.PI / L.n * L.width;
      const PU = 12, PV = 16;
      b.grid(PU, PV, (i, j) => {
        const u = i / PU * 2 - 1, t = j / PV;                      // t along the petal
        const wid = Math.pow(Math.max(1 - Math.pow(t, 2.6), 0), 0.62);   // rounded, pointed tip
        const v = t * L.len;
        const ang = a0 + u * half * wid;
        const lift = L.off * (0.4 + 0.6 * sstep(0, 0.2, t)) + 0.012 * t * t * (1 - u * u * 0.3) + 0.010 * u * u * wid * t;   // tips curl out
        skirtPoint(ang, v, lift, p);
        const edge = Math.abs(u) > 0.95 || j === PV ? 1 : 0;
        const tone = mix(L.tone0, L.tone1, Math.pow(t, 1.3));
        return b.vert(p, [tone, edge && t > 0.08 ? 1 : 0, v, 1]);
      });
    }
  }
  // waist sash: a soft gold band hiding the join with the bodice
  const SU = 64, SV = 5;
  b.grid(SU, SV, (i, j) => {
    const ang = i / SU * Math.PI * 2, t = j / SV;
    const bulge = Math.sin(t * Math.PI) * 0.007 + 0.027;
    const y = SKIRT.y0 + 0.016 - t * 0.036;
    const s = skirtRadius(Math.max((SKIRT.y0 - y) / (SKIRT.y0 - SKIRT.y1), 0));
    const rx = mix(SKIRT.rx0, SKIRT.R, s) + bulge - 0.022 * (1 - t) * 0, rz = mix(SKIRT.rz0, SKIRT.R * 0.97, s) + bulge;
    p[0] = Math.sin(ang) * rx; p[1] = y; p[2] = SKIRT.cz + Math.cos(ang) * rz;
    return b.vert(p, [0.0, 1, 0, 1]);
  }, true);
  return b.build(false);
}

// ---------------------------------------------------------------- sleeves (both, skinned chest -> upper arm)
export function makeSleeveGeometry(rig) {
  const b = new Builder(); const p = [0, 0, 0];
  for (const side of [1, -1]) {
    const S = rig.bindPos[side > 0 ? B.uaL : B.uaR];
    const dir = side > 0 ? rig.dirL : rig.dirR, yv = side > 0 ? rig.yL : rig.yR;
    const zv = new THREE.Vector3().crossVectors(dir, yv);
    const ua = side > 0 ? B.uaL : B.uaR;
    const NU = 40, NV = 18;
    b.grid(NU, NV, (i, j) => {
      const th = i / NU * Math.PI * 2, t = j / NV;
      // profile along the arm: from the top of the shoulder (tucked under the neckline) out to the cuff
      const u = mix(-0.030, 0.104, t);
      // closed at the shoulder end (r = 0 at t = 0): an open ring there showed as a dark dot on top of the puff
      let r = 0.050 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.7);
      const cuff = sstep(0.86, 1.0, t);
      r = mix(r, 0.0325, cuff);
      const gather = (0.5 + 0.5 * Math.cos(th * 14)) * 0.0045 * (sstep(0.0, 0.25, t) * (1 - sstep(0.6, 0.9, t)) * 0.4 + sstep(0.62, 0.86, t) * (1 - cuff));
      r = Math.max(r - gather * sstep(0.0, 0.08, t), 0);
      // puff more on the outer/upper side, flatter against the body
      const outer = Math.cos(th);                               // +1 = lateral
      r *= 1 + 0.10 * outer * (1 - cuff);
      const cx = u, cy = Math.cos(th) * r + 0.004 * (1 - cuff), cz = Math.sin(th) * r;
      p[0] = S.x + dir.x * cx + yv.x * cy + zv.x * cz; p[1] = S.y + dir.y * cx + yv.y * cy + zv.y * cz; p[2] = S.z + dir.z * cx + yv.z * cy + zv.z * cz;
      const w = sstep(-0.01, 0.075, u);
      const gold = t > 0.93 ? 1 : 0;
      return b.vert(p, [0.62 - 0.12 * Math.sin(Math.PI * t), gold, 0, 0.72 + 0.28 * sstep(-0.6, 0.6, outer)], [B.chest, ua, w]);
    }, true);
  }
  return b.build(true);
}

// ---------------------------------------------------------------- crown (gold leaves + pink gems), head space = body bind space
export function makeCrown(hairPos, meta) {
  const H = meta.head;
  // tilted plane through the upper forehead / crown
  const c0 = new THREE.Vector3(H[0], H[1] + 0.074, H[2] - 0.022);
  const tilt = -0.30;                                            // rad, front edge higher than the back
  const nPl = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
  const ex = new THREE.Vector3(1, 0, 0), ez = new THREE.Vector3().crossVectors(ex, nPl);   // ez points to the front
  const NB = 72; const rad = new Float32Array(NB).fill(0);
  const v = new THREE.Vector3();
  for (let i = 0; i < hairPos.length; i += 3) {
    v.set(hairPos[i] - c0.x, hairPos[i + 1] - c0.y, hairPos[i + 2] - c0.z);
    const h = v.dot(nPl); if (Math.abs(h) > 0.006) continue;
    const x = v.dot(ex), z = v.dot(ez); const r = Math.hypot(x, z); if (r > 0.14) continue;
    const bi = ((Math.round(Math.atan2(x, z) / (Math.PI * 2) * NB) % NB) + NB) % NB;
    if (r > rad[bi]) rad[bi] = r;
  }
  // fill gaps and smooth
  for (let it = 0; it < 4; it++) { const c = Float32Array.from(rad); for (let i = 0; i < NB; i++) { const a = c[(i + NB - 1) % NB], b2 = c[(i + 1) % NB]; rad[i] = c[i] < 0.03 ? Math.max(a, b2) : it < 2 ? Math.max(c[i], (a + b2) * 0.5 * 0.98) : (a + 2 * c[i] + b2) / 4; } }
  const R = (ang) => { const f = ((ang / (Math.PI * 2) * NB) % NB + NB) % NB; const i = Math.floor(f), t = f - i; return (rad[i] * (1 - t) + rad[(i + 1) % NB] * t) || 0.09; };
  const P = (ang, r, h, out) => out.copy(c0).addScaledVector(ex, Math.sin(ang) * r).addScaledVector(ez, Math.cos(ang) * r).addScaledVector(nPl, h);

  const pos = [], gem = [], idx = []; const q = new THREE.Vector3(), q2 = new THREE.Vector3();
  const add = (p, g) => { pos.push(p.x, p.y, p.z); gem.push(g); return pos.length / 3 - 1; };
  // band: flattened tube following the hair
  const NS = 72, NT = 6, A0 = -1.85, A1 = 1.85;
  const ring = [];
  for (let i = 0; i <= NS; i++) {
    const ang = A0 + (A1 - A0) * i / NS; const endK = Math.min(1, (1 - Math.abs(ang) / A1) * 6);
    const r = R(ang) + 0.0022 - 0.008 * (1 - endK);
    const drop = -0.035 * Math.pow(Math.max(Math.abs(ang) - 1.15, 0), 1.5);
    for (let j = 0; j < NT; j++) { const a = j / NT * Math.PI * 2; P(ang, r + Math.cos(a) * 0.0017, drop + Math.sin(a) * 0.0036 * (0.3 + 0.7 * endK), q); ring.push(add(q, 0)); }
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NT; j++) { const a = ring[i * NT + j], b2 = ring[i * NT + (j + 1) % NT], c = ring[(i + 1) * NT + j], d = ring[(i + 1) * NT + (j + 1) % NT]; idx.push(a, b2, c, b2, d, c); }
  // leaves: pointed ovals with a centre crease, leaning outwards
  const leaf = (ang, len, wid, lean, roll) => {
    const r0 = R(ang) + 0.003; const base = P(ang, r0, 0.002, new THREE.Vector3());
    const out = P(ang, 1, 0, new THREE.Vector3()).sub(c0).normalize();
    const upv = nPl.clone().multiplyScalar(Math.cos(lean)).addScaledVector(out, Math.sin(lean)).normalize();
    const sidev = new THREE.Vector3().crossVectors(upv, out).normalize();
    sidev.applyAxisAngle(upv, roll);
    const nv = new THREE.Vector3().crossVectors(sidev, upv).normalize();
    const NL = 7; const ids = [];
    for (let j = 0; j <= NL; j++) {
      const t = j / NL; const w = wid * Math.sin(Math.PI * Math.pow(t, 0.62)) * (1 - 0.25 * t);
      const bend = 0.22 * len * t * t;
      for (let i = -1; i <= 1; i++) {
        q2.copy(base).addScaledVector(upv, len * t).addScaledVector(sidev, i * w).addScaledVector(nv, bend + (i === 0 ? 0.0012 : 0) * Math.sin(Math.PI * t));
        ids.push(add(q2, 0));
      }
    }
    for (let j = 0; j < NL; j++) for (let i = 0; i < 2; i++) { const a = ids[j * 3 + i], b2 = ids[j * 3 + i + 1], c = ids[(j + 1) * 3 + i], d = ids[(j + 1) * 3 + i + 1]; idx.push(a, b2, c, b2, d, c); }
  };
  const gemAt = (ang, h, size) => {
    const g = new THREE.IcosahedronGeometry(size, 1); const gp = g.attributes.position; const gi = g.index;
    const centre = P(ang, R(ang) + 0.0042, h, new THREE.Vector3()); const base = pos.length / 3;
    for (let i = 0; i < gp.count; i++) { q.fromBufferAttribute(gp, i); q.z *= 0.75; q.add(centre); add(q, 1); }
    if (gi) for (let i = 0; i < gi.count; i++) idx.push(base + gi.getX(i)); else for (let i = 0; i < gp.count; i++) idx.push(base + i);
  };
  const leavesAt = [0, 0.30, -0.30, 0.60, -0.60, 0.92, -0.92, 1.26, -1.26];
  leavesAt.forEach((a, i) => {
    const k = 1 - Math.abs(a) / 1.5;
    leaf(a, 0.022 + 0.030 * k * k, 0.0085 + 0.006 * k, 0.30, 0);
    if (i > 0) { const s = Math.sign(a); leaf(a - s * 0.15, 0.014 + 0.014 * k, 0.006 + 0.003 * k, 0.55, s * 0.5); }
    gemAt(a, 0.0045, i === 0 ? 0.0056 : 0.0036 + 0.0012 * k);
  });
  leaf(0.15, 0.022, 0.0065, 0.55, 0.5); leaf(-0.15, 0.022, 0.0065, 0.55, -0.5);
  for (const a of [1.5, -1.5]) gemAt(a, -0.035 * Math.pow(0.35, 1.5), 0.0022);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('gem', new THREE.Float32BufferAttribute(gem, 1));
  g.setIndex(idx); g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.7, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float gem; varying float vGem;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGem = gem;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGem;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = mix( vec3( 1.0, 0.76, 0.28 ), vec3( 0.98, 0.42, 0.60 ), vGem );')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix( 0.34, 0.12, vGem );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = mix( 0.55, 0.05, vGem );')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += mix( vec3( 0.14, 0.09, 0.02 ), vec3( 0.16, 0.03, 0.07 ), vGem );');
  };
  mat.customProgramCacheKey = () => 'pr-crown';
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- skirt spring (hem lags behind the root)
export function makeSkirtSpring() {
  const p = new THREE.Vector3(), vel = new THREE.Vector3(), tgt = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let yaw = 0, yawV = 0, inited = false, flutter = 0;
  return {
    step(dt, rootWorld, rootInv, out) {          // out: Vector3 (swing x, swing z, twist) in body space
      tgt.setFromMatrixPosition(rootWorld);
      q.setFromRotationMatrix(rootWorld); e.setFromQuaternion(q, 'YXZ');
      if (!inited || tgt.distanceToSquared(p) > 1.0) { p.copy(tgt); vel.set(0, 0, 0); yaw = e.y; yawV = 0; inited = true; }
      const h = clamp(dt, 1 / 240, 1 / 30);
      // damped spring, slightly under-damped so the hem swings once or twice
      d.subVectors(tgt, p); vel.addScaledVector(d, 46 * h).multiplyScalar(Math.exp(-5.2 * h)); p.addScaledVector(vel, h);
      let dy = e.y - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      yawV = (yawV + dy * 38 * h) * Math.exp(-4.6 * h); yaw += yawV * h;
      d.subVectors(p, tgt); const sp = vel.length() + Math.abs(yawV) * 0.3;
      flutter += (clamp(sp * 1.6, 0, 1) - flutter) * (1 - Math.exp(-3 * h));
      d.transformDirection(rootInv).multiplyScalar(Math.min(p.distanceTo(tgt), 0.22));
      let tw = yaw - e.y; tw = clamp(Math.atan2(Math.sin(tw), Math.cos(tw)), -0.7, 0.7);
      out.set(d.x, d.z, tw);
      return flutter;
    },
  };
}

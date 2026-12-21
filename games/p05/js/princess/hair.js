// Hair: sculpted mesh skinned to the head and to three simulated chains (long back hair, two front locks),
// anisotropic strand shading, and the flowers that can be tucked into it.
import * as THREE from 'three';
import { octDecode } from './binload.js';
import { B } from './rig.js';
import { patchLighting, NOISE_GLSL } from './skin.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const BACK_Y = [1.325, 1.215, 1.095, 0.965, 0.835, 0.705];
const FRONT_Y = [1.380, 1.300, 1.205];

// two-bone weights for a hair point from its lock group and rest height
function weightsFor(group, y, out) {
  let a, b, t;
  if (group === 1) {
    if (y >= BACK_Y[0]) { a = B.head; b = B.hb0; t = 1 - sstep(BACK_Y[0], 1.405, y); }
    else {
      let i = 0; while (i < 4 && y < BACK_Y[i + 1]) i++;
      a = B.hb0 + i; b = a + 1; t = clamp((BACK_Y[i] - y) / (BACK_Y[i] - BACK_Y[i + 1]), 0, 1);
    }
  } else if (group === 2 || group === 3) {
    const f0 = group === 2 ? B.hfL0 : B.hfR0;
    if (y >= FRONT_Y[0]) { a = B.head; b = f0; t = 1 - sstep(FRONT_Y[0], 1.43, y); }
    else if (y >= FRONT_Y[1]) { a = f0; b = f0 + 1; t = (FRONT_Y[0] - y) / (FRONT_Y[0] - FRONT_Y[1]); }
    else { a = f0 + 1; b = f0 + 2; t = clamp((FRONT_Y[1] - y) / (FRONT_Y[1] - FRONT_Y[2]), 0, 1); }
  } else { a = B.head; b = B.head; t = 0; }
  out.a = a; out.b = b; out.t = t;
  return out;
}

export function makeHair(sec, meta, rig) {
  const A = sec.attrs;
  const g = new THREE.BufferGeometry();
  const pos = A.position.data, n = pos.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(octDecode(A.normalOct.data), 3));
  g.setAttribute('flowDir', new THREE.BufferAttribute(octDecode(A.flowOct.data), 3));
  g.setAttribute('hairA', new THREE.BufferAttribute(A.hairA.data, 4, true));
  g.setIndex(new THREE.BufferAttribute(sec.index, 1));
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), hang = new Float32Array(n);
  const w = {}; const hb = A.hairB.data;
  for (let v = 0; v < n; v++) {
    const grp = hb[v * 4], y = pos[v * 3 + 1];
    weightsFor(grp, y, w);
    si[v * 4] = w.a; si[v * 4 + 1] = w.b; sw[v * 4] = 1 - w.t; sw[v * 4 + 1] = w.t;
    hang[v] = grp === 1 ? sstep(1.40, 0.85, y) : grp >= 2 ? 0.7 * sstep(1.39, 1.15, y) : 0;
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setAttribute('hang', new THREE.BufferAttribute(hang, 1));

  const uni = {
    uTime: { value: 0 },
    uWindL: { value: new V3() },                              // wind in body space
    uHairRoot: { value: new THREE.Color(0x96642a) },
    uHairMid: { value: new THREE.Color(0xc48d3c) },
    uHairTip: { value: new THREE.Color(0xce9c4e) },
    uHeadY: { value: meta.head[1] },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 });
  mat.userData.uniforms = uni;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uni);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 flowDir; attribute vec4 hairA; attribute float hang;
uniform float uTime; uniform vec3 uWindL;
varying vec3 vFlow; varying vec4 vHairA; varying vec3 vBind;`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
  vec3 prF = flowDir;
  #ifdef USE_SKINNING
    prF = ( skinMatrix * vec4( prF, 0.0 ) ).xyz;
  #endif
  vFlow = normalize( ( modelViewMatrix * vec4( prF, 0.0 ) ).xyz );
  vHairA = hairA; vBind = position;`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
  {
    float ph = hairA.w * 6.2832 + position.y * 7.0 + position.x * 9.0;
    float wl = length( uWindL );
    vec3 sw = vec3( sin( uTime * 1.25 + ph ), 0.0, cos( uTime * 1.05 + ph * 1.3 ) ) * 0.0035;
    sw += uWindL * ( 0.035 + 0.03 * sin( uTime * ( 2.2 + wl ) + ph * 1.7 ) ) + vec3( 0.0, 1.0, 0.0 ) * wl * 0.01 * sin( uTime * 3.1 + ph );
    transformed += sw * hang * ( 0.35 + 0.65 * hairA.y );
  }`);
    patchLighting(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vFlow; varying vec4 vHairA; varying vec3 vBind;
uniform vec3 uHairRoot; uniform vec3 uHairMid; uniform vec3 uHairTip; uniform float uHeadY;
vec3 prHairT = vec3( 0.0, 1.0, 0.0 ); vec3 prHairN = vec3( 0.0, 0.0, 1.0 ); vec3 prHairCol = vec3( 1.0 ); float prHairShift = 0.0; float prHairAO = 1.0;
${NOISE_GLSL}
float prStrand( vec3 T, vec3 H, float e ){ float d = dot( T, H ); float s = sqrt( max( 1.0 - d * d, 0.0 ) ); return smoothstep( -1.0, 0.0, d ) * pow( s, e ); }
vec3 prHairSpec( vec3 L, vec3 V, float nl ){
  vec3 H = normalize( L + V );
  vec3 t1 = normalize( prHairT + prHairN * ( -0.12 + prHairShift ) );
  vec3 t2 = normalize( prHairT + prHairN * ( 0.22 + prHairShift * 1.6 ) );
  float lit = smoothstep( -0.25, 0.45, nl );
  return ( vec3( 1.0, 0.96, 0.86 ) * prStrand( t1, H, 110.0 ) * 0.10 + prHairCol * prStrand( t2, H, 26.0 ) * 0.20 ) * lit * prHairAO;
}`)
      .replace('reflectedLight.directDiffuse += prIrr * diffuseBRDF * ( 1.0 - F );',
        'reflectedLight.directDiffuse += prIrr * diffuseBRDF * ( 1.0 - F );\n\treflectedLight.directSpecular += prHairSpec( directLight.direction, geometryViewDir, prNL ) * directLight.color;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  float prAc = vHairA.x * 64.0;          // mm across the lock
  float prT = vHairA.y; float prAO = vHairA.z; float prRnd = vHairA.w;
  float prS1 = prNoise( vec3( prAc * 1.7 + prRnd * 91.0, prRnd * 37.0, vBind.y * 3.0 ) );
  float prS2 = prNoise( vec3( prAc * 0.42 + prRnd * 17.0, prRnd * 11.0, vBind.y * 2.0 ) );
  float prS3 = prNoise( vec3( prAc * 5.5 + prRnd * 53.0, vBind.y * 14.0, prRnd * 7.0 ) );
  // triangles that straddle two locks interpolate unrelated strand coordinates: flatten the strand pattern there
  float prDa = length( vec2( dFdx( prAc ), dFdy( prAc ) ) ) + 60.0 * length( vec2( dFdx( prRnd ), dFdy( prRnd ) ) );
  float prDp = 1000.0 * length( vec2( length( dFdx( vBind ) ), length( dFdy( vBind ) ) ) ) + 1e-5;
  float prEdge = smoothstep( 1.5, 3.2, prDa / prDp );
  float prAlt = prNoise( vec3( vBind.x * 800.0, vBind.y * 24.0, vBind.z * 800.0 ) );
  prS1 = mix( prS1, prAlt, prEdge ); prS2 = mix( prS2, 0.5, prEdge ); prS3 = mix( prS3, prAlt, prEdge );
  float prStr = prS1 * 0.5 + prS2 * 0.3 + prS3 * 0.2;
  float prLen = smoothstep( uHeadY + 0.10, uHeadY - 0.72, vBind.y );
  vec3 prC = mix( uHairMid, uHairTip, prLen );
  prC = mix( uHairRoot, prC, smoothstep( uHeadY + 0.135, uHeadY + 0.05, vBind.y ) * 0.72 + 0.28 );
  prC *= 0.80 + 0.40 * prStr;
  prC = mix( prC, prC * vec3( 1.08, 1.03, 0.9 ), prS2 );
  diffuseColor.rgb = prC;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec3 prTv = normalize( vFlow - normal * dot( vFlow, normal ) );
    vec3 prBv = cross( normal, prTv );
    float prTilt = ( prS1 - 0.5 ) * 0.55 + ( prS3 - 0.5 ) * 0.35;
    normal = normalize( normal + prBv * prTilt );
    prHairT = prTv; prHairN = normal; prHairShift = ( prStr - 0.5 ) * 0.5; prHairCol = diffuseColor.rgb * 1.7; prHairAO = mix( prAO, 1.0, 0.15 );
  }`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  prSSS = vec3( 0.36, 0.26, 0.14 ); prSSSAmt = 1.0; prThin = 0.55 * prAO; prThinCol = vec3( 1.0, 0.72, 0.30 ); prShadowK = 0.8;
  material.specularF90 = 0.35;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  float prAOk = mix( prAO, 1.0, 0.1 );
  reflectedLight.indirectDiffuse *= prAOk * ( 0.75 + 0.25 * prAOk );
  reflectedLight.directDiffuse *= mix( 1.0, prAOk, 0.55 );
  reflectedLight.directSpecular *= mix( 1.0, prAOk, 0.6 ); reflectedLight.indirectSpecular *= prAOk * 0.5;
  // soft sheen from the sky/ambient along the strands
  vec3 prUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
  reflectedLight.indirectSpecular += prHairCol * prStrand( normalize( prHairT + prHairN * 0.15 ), normalize( prUp + geometryViewDir ), 10.0 ) * 0.10 * prAOk * ( reflectedLight.indirectDiffuse.g + 0.06 );`);
  };
  mat.customProgramCacheKey = () => 'pr-hair';
  return { geometry: g, material: mat, uniforms: uni };
}

// ------------------------------------------------------------------------------------------------
// Chain simulation.  Nodes live in world space so that moving / turning the root leaves the hair behind
// for a moment (inertia); bone matrices are written back in body space.
export function makeHairSim(rig) {
  const mk = (ids, ref0, inward, stiff, slack) => ({
    ids, n: ids.length, inward: new V3(...inward), stiff, slack,
    p: ids.map(() => new V3()), prev: ids.map(() => new V3()),
    rest: ids.map((b) => rig.bindPos[b].clone()), ref0,
    len: ids.map((b, i) => (i ? rig.bindPos[b].distanceTo(rig.bindPos[ids[i - 1]]) : 0)),
  });
  const chains = [
    mk([B.hb0, B.hb1, B.hb2, B.hb3, B.hb4, B.hb5], 0.5, [0, 0, 1], 9, 1.0),
    mk([B.hfL0, B.hfL1, B.hfL2], 1.0, [-0.35, 0, -1], 14, 0.6),
    mk([B.hfR0, B.hfR1, B.hfR2], 1.0, [0.35, 0, -1], 14, 0.6),
  ];
  for (const c of chains) c.inward.normalize();
  let inited = false;
  const tgt = new V3(), d = new V3(), tmp = new V3(), tmp2 = new V3();
  const qHead = new Q4(), qChest = new Q4(), qRef = new Q4(), qArc = new Q4(), mHead = new M4(), mChest = new M4(), mT = new M4();
  const headBindInv = rig.bind[B.head].clone().invert(), chestBindInv = rig.bind[B.chest].clone().invert();
  const one = new V3(1, 1, 1), wind = new V3();
  const restDir = new V3(), curDir = new V3();

  function step(dt, rootWorld, rootInv, windW, t) {
    const cur = rig.cur;
    mHead.multiplyMatrices(cur[B.head], headBindInv); mChest.multiplyMatrices(cur[B.chest], chestBindInv);
    qHead.setFromRotationMatrix(mHead); qChest.setFromRotationMatrix(mChest);
    const h = clamp(dt, 1 / 240, 1 / 30);
    for (const c of chains) {
      // targets (rest shape carried by head for the first node, by the chest further down) in world space
      for (let i = 0; i < c.n; i++) {
        const k = i === 0 ? 1 : i === 1 ? c.ref0 * 0.45 : 0;
        tgt.copy(c.rest[i]).applyMatrix4(mChest);
        if (k > 0) { tmp.copy(c.rest[i]).applyMatrix4(mHead); tgt.lerp(tmp, k); }
        tgt.applyMatrix4(rootWorld);
        if (!inited || i === 0) { c.p[i].copy(tgt); if (!inited) c.prev[i].copy(tgt); continue; }
        const p = c.p[i], pv = c.prev[i];
        d.subVectors(p, pv);
        if (d.lengthSq() > 0.25) d.set(0, 0, 0);                 // teleport
        d.multiplyScalar(Math.exp(-3.2 * h));
        pv.copy(p);
        const gust = 0.6 + 0.4 * Math.sin(t * 1.7 + i * 0.9 + c.ids[0]);
        wind.copy(windW).multiplyScalar(gust * 0.9 * h * h * (0.4 + 0.6 * i / (c.n - 1)));
        p.add(d).add(wind);
        p.y -= 2.2 * h * h;                                      // a little gravity (the spring holds the shape)
        // spring towards the rest shape; weaker towards the tips
        const ks = 1 - Math.exp(-c.stiff * (1.25 - 0.6 * i / (c.n - 1)) * h);
        p.lerp(tgt, ks);
        // limit deviation and keep out of the body
        d.subVectors(p, tgt);
        const maxDev = c.slack * (0.035 + 0.05 * i);
        const dl = d.length(); if (dl > maxDev) d.multiplyScalar(maxDev / dl);
        tmp.copy(c.inward).transformDirection(rootWorld);
        const pen = d.dot(tmp); if (pen > 0.006) d.addScaledVector(tmp, -(pen - 0.006));
        p.addVectors(tgt, d);
        // keep segment length
        d.subVectors(p, c.p[i - 1]); const l = d.length() || 1e-6; p.copy(c.p[i - 1]).addScaledVector(d, c.len[i] / l);
      }
    }
    inited = true;
    // bone matrices in body space
    for (const c of chains) {
      for (let i = 0; i < c.n; i++) {
        const a = i < c.n - 1 ? i : i - 1;
        restDir.subVectors(c.rest[a + 1], c.rest[a]).normalize();
        tmp.copy(c.p[a]).applyMatrix4(rootInv); tmp2.copy(c.p[a + 1]).applyMatrix4(rootInv);
        curDir.subVectors(tmp2, tmp).normalize();
        const k = i === 0 ? c.ref0 : i === 1 ? c.ref0 * 0.4 : 0;
        qRef.copy(qChest); if (k > 0) qRef.slerp(qHead, k);
        tmp2.copy(restDir).applyQuaternion(qRef);
        qArc.setFromUnitVectors(tmp2, curDir).multiply(qRef);
        tmp.copy(c.p[i]).applyMatrix4(rootInv);
        cur[c.ids[i]].compose(tmp, qArc, one);
      }
    }
    void mT;
  }
  return { step, chains, reset() { inited = false; } };
}

// ------------------------------------------------------------------------------------------------
// Flowers tucked in the hair: instanced little five-petal blossoms on baked anchors.
function flowerGeometry() {
  const pos = [], nrm = [], col = [], idx = [];
  const petals = 5;
  const add = (x, y, z, nx, ny, nz, r, g, b) => { pos.push(x, y, z); nrm.push(nx, ny, nz); col.push(r, g, b); return pos.length / 3 - 1; };
  for (let p = 0; p < petals; p++) {
    const a0 = p / petals * Math.PI * 2;
    const ca = Math.cos(a0), sa = Math.sin(a0);
    const NU = 4, NV = 5; const base = pos.length / 3;
    for (let j = 0; j <= NV; j++) {
      const v = j / NV;                               // along the petal
      const wid = Math.sin(Math.PI * Math.pow(v, 0.75)) * 0.36 + 0.04 * (1 - v);
      for (let i = 0; i <= NU; i++) {
        const u = i / NU * 2 - 1;
        const lx = u * wid, ly = v * 0.9 + 0.08;
        const notch = v > 0.8 ? -0.06 * (1 - Math.abs(u)) * (v - 0.8) / 0.2 : 0;
        const cup = 0.22 * v * v + 0.16 * u * u * wid - 0.04;       // petals curl up a little
        const x = lx * ca - (ly + notch) * sa, z = lx * sa + (ly + notch) * ca;
        const k = 0.72 + 0.28 * v;
        add(x, cup, z, -x * 0.35, 1, -z * 0.35, k, k, k);
      }
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = base + j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d2 = c + 1; idx.push(a, c, b, b, c, d2); }
  }
  // centre: a tiny dome
  const base = pos.length / 3; const R = 0.16;
  add(0, 0.10, 0, 0, 1, 0, 3.2, 2.2, 0.35);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; add(Math.cos(a) * R, 0.03, Math.sin(a) * R, Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6, 2.8, 1.7, 0.25); }
  for (let i = 0; i < 8; i++) idx.push(base, base + 1 + (i + 1) % 8, base + 1 + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function makeHairFlowers(anchors, rig, max = 40) {
  const geom = flowerGeometry();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geom, mat, max);
  mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // order the anchors so that the first flowers land where they are seen best (around the face), then spread
  const order = anchors.map((a, i) => i).sort((i, j) => score(anchors[j]) - score(anchors[i]));
  function score(a) { return (a[1] > 1.36 ? 2 : 0) + a[5] * 1.2 + Math.abs(a[3]) * 0.3 + a[1] * 0.4; }
  const list = [];
  const w = {}, m = new M4(), mA = new M4(), mB = new M4(), q = new Q4(), q2 = new Q4(), p = new V3(), s = new V3(), nn = new V3(), up = new V3(0, 1, 0);
  const inv = rig.skeleton.boneInverses;
  const c = new THREE.Color();
  return {
    mesh,
    add(colorHex) {
      if (list.length >= Math.min(max, anchors.length)) return false;
      const a = anchors[order[list.length]];
      weightsFor(a[6], a[1], w);
      const size = 0.017 + 0.007 * ((list.length * 0.618) % 1);
      nn.set(a[3], a[4], a[5]).normalize();
      q.setFromUnitVectors(up, nn); q2.setFromAxisAngle(up, list.length * 2.4); q.multiply(q2);
      list.push({ pos: new V3(a[0], a[1], a[2]).addScaledVector(nn, 0.003), q: q.clone(), a: w.a, b: w.b, t: w.t, age: 0, size });
      mesh.setColorAt(list.length - 1, c.set(colorHex)); mesh.instanceColor.needsUpdate = true;
      mesh.count = list.length;
      return true;
    },
    update(dt) {
      if (!list.length) return;
      const cur = rig.cur;
      for (let i = 0; i < list.length; i++) {
        const f = list[i]; f.age += dt;
        const k = Math.min(f.age / 0.55, 1); const sc = f.size * (1 - Math.pow(1 - k, 3)) * (1 + 0.35 * Math.sin(k * Math.PI));
        mA.multiplyMatrices(cur[f.a], inv[f.a]);
        if (f.t > 0.001) { mB.multiplyMatrices(cur[f.b], inv[f.b]); const ea = mA.elements, eb = mB.elements; for (let e = 0; e < 16; e++) ea[e] += (eb[e] - ea[e]) * f.t; }
        m.compose(f.pos, f.q, s.set(sc, sc, sc)); m.premultiply(mA);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
      void p;
    },
    count: () => list.length,
  };
}

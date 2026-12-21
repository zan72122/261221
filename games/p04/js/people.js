// Townspeople: frozen plastic dolls caught mid-gesture. When the soft wind reaches one, their clothes
// become real cloth, they turn to the princess and spin along with her (a beat late, like a wave).
import * as THREE from '../lib/three.module.min.js';
import { softMaterial } from './soft.js';
import { srgb } from './materials.js';
import { Skirt } from './cloth.js';

const D2R = Math.PI / 180;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrapPi = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };

// angle (deg from +z, toward +x), radius, kind, hair, palette index
const CAST = [
  [62, 4.6, 'woman', 'bun', 0], [112, 5.2, 'girl', 'braids', 1], [152, 4.9, 'man', 'hat', 2], [-68, 4.8, 'girl', 'pony', 3], [-122, 5.0, 'woman', 'kerchief', 4],
  [40, 9.5, 'man', 'short', 5], [85, 8.8, 'woman', 'pony', 6], [128, 9.6, 'girl', 'bun', 7], [165, 10.5, 'woman', 'braids', 8],
  [-40, 9.4, 'woman', 'bun', 9], [-88, 8.6, 'boy', 'short', 10], [-150, 12.0, 'man', 'hat', 11], [14, 13.5, 'girl', 'braids', 12], [-14, 14.0, 'boy', 'short', 13],
];
const DRESS = [
  [srgb(1.0, 0.48, 0.62), srgb(1.0, 0.95, 0.9)], [srgb(1.0, 0.82, 0.3), srgb(1.0, 1.0, 1.0)], [srgb(0.36, 0.55, 0.85), srgb(0.95, 0.9, 0.75)], [srgb(0.72, 0.56, 0.95), srgb(1.0, 0.95, 1.0)],
  [srgb(0.4, 0.78, 0.66), srgb(1.0, 0.98, 0.85)], [srgb(0.85, 0.42, 0.32), srgb(1.0, 0.9, 0.7)], [srgb(1.0, 0.62, 0.4), srgb(1.0, 0.97, 0.9)], [srgb(0.5, 0.78, 1.0), srgb(1.0, 1.0, 1.0)],
  [srgb(0.95, 0.4, 0.5), srgb(1.0, 0.85, 0.5)], [srgb(0.62, 0.82, 0.4), srgb(1.0, 1.0, 0.9)], [srgb(0.3, 0.62, 0.6), srgb(1.0, 0.9, 0.6)], [srgb(0.6, 0.42, 0.7), srgb(0.95, 0.85, 0.6)],
  [srgb(1.0, 0.7, 0.82), srgb(1.0, 1.0, 1.0)], [srgb(0.95, 0.75, 0.3), srgb(0.5, 0.35, 0.25)],
];
const HAIRC = [srgb(0.3, 0.19, 0.12), srgb(0.5, 0.3, 0.16), srgb(0.14, 0.1, 0.09), srgb(0.62, 0.3, 0.16), srgb(0.72, 0.7, 0.68), srgb(0.4, 0.26, 0.15)];
const SKINC = [srgb(1.0, 0.86, 0.76), srgb(0.96, 0.78, 0.66), srgb(0.84, 0.64, 0.5), srgb(1.0, 0.88, 0.8)];

const G = {
  head: new THREE.SphereGeometry(1, 30, 22),
  cap: new THREE.SphereGeometry(1, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
  sph: new THREE.SphereGeometry(1, 14, 10),
  mouth: new THREE.TorusGeometry(0.03, 0.0065, 6, 12, Math.PI * 0.8),
  torso: new THREE.LatheGeometry([[0.0, 0.8], [0.13, 0.82], [0.145, 0.9], [0.118, 0.99], [0.128, 1.1], [0.15, 1.2], [0.135, 1.275], [0.06, 1.315], [0, 1.32]].map(([r, y]) => new THREE.Vector2(r, y)), 20),
  neck: new THREE.CylinderGeometry(0.042, 0.048, 0.1, 10),
  upper: new THREE.CapsuleGeometry(0.04, 0.2, 4, 10).translate(0, -0.13, 0),
  lower: new THREE.CapsuleGeometry(0.033, 0.2, 4, 10).translate(0, -0.12, 0),
  leg: new THREE.CapsuleGeometry(0.056, 0.66, 4, 10).translate(0, 0.42, 0),
  belt: new THREE.TorusGeometry(0.121, 0.022, 8, 22),
  brim: new THREE.CylinderGeometry(0.21, 0.22, 0.014, 22),
  crown: new THREE.CylinderGeometry(0.1, 0.118, 0.1, 18),
  tail: new THREE.ConeGeometry(0.05, 0.26, 10).translate(0, -0.13, 0),
};

const SKIRT_PARS = 'uniform vec3 uColA, uColB; uniform float uPat;';
const SKIRT_COLOR = /* glsl */ `
  { vec2 u = vUv0; vec3 c = uColA;
    if (uPat < 0.5) { c = mix(c, c * 0.82 + 0.1, step(0.5, fract(u.x * 13.0)) * 0.6); }
    else if (uPat < 1.5) { vec2 g = fract(u * vec2(26.0, 6.0)) - 0.5; c = mix(c, uColB, smoothstep(0.3, 0.24, length(g))); }
    else if (uPat < 2.5) { float gx = step(0.5, fract(u.x * 20.0)), gy = step(0.5, fract(u.y * 5.0)); c = mix(c, uColB, 0.35 * (gx + gy)); }
    else { float pet = abs(sin(u.x * 3.14159 * 6.0)); c = mix(c, uColB, smoothstep(0.1, 0.0, u.y - 0.45 - 0.4 * pet) * 0.0 + smoothstep(0.02, 0.0, abs(u.y - 0.55 - 0.3 * pet) - 0.04)); }
    // hem band + scallops
    float hem = smoothstep(0.86, 0.88, u.y + 0.03 * sin(u.x * 3.14159 * 26.0));
    c = mix(c, uColB, hem);
    diffuseColor.rgb = c;
    // woven sheen
    diffuseColor.rgb *= 0.93 + 0.07 * sin(u.x * 900.0) * sin(u.y * 260.0);
  }`;

function buildPerson(def, index, world) {
  const [deg, r, kind, hairStyle, pal] = def;
  const a = deg * D2R;
  const child = kind === 'girl' || kind === 'boy', fem = kind === 'woman' || kind === 'girl';
  const s = child ? 0.66 + (index % 3) * 0.04 : fem ? 0.98 : 1.06;
  const uSoftObj = { value: 0 };
  const mk = (color, rough, key, extra = {}) => softMaterial(new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra.mat }), { mode: 'object', key, uniforms: { uSoftObj, ...(extra.uniforms || {}) }, fragPars: extra.fragPars, color: extra.color });
  const [cA, cB] = DRESS[pal % DRESS.length];
  const skinC = SKINC[index % SKINC.length], hairC = HAIRC[(index * 5 + 1) % HAIRC.length];
  const skin = mk(skinC, 0.55, 'pskin', { color: /* glsl */ `
      { // blush + soft face shading painted in the head's own space (unit sphere)
        vec3 hp = normalize(vObjPos);
        float ch = smoothstep(0.34, 0.1, distance(hp, normalize(vec3(0.56, -0.3, 0.76)))) + smoothstep(0.34, 0.1, distance(hp, normalize(vec3(-0.56, -0.3, 0.76))));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.5, 0.52), ch * 0.4 * uFace);
      }`, fragPars: 'uniform float uFace;', uniforms: { uFace: { value: 0 } } });
  const face = mk(skinC, 0.55, 'pskin', { color: /* glsl */ `
      { vec3 hp = normalize(vObjPos);
        float ch = smoothstep(0.34, 0.1, distance(hp, normalize(vec3(0.56, -0.3, 0.76)))) + smoothstep(0.34, 0.1, distance(hp, normalize(vec3(-0.56, -0.3, 0.76))));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.5, 0.52), ch * 0.4 * uFace);
      }`, fragPars: 'uniform float uFace;', uniforms: { uFace: { value: 1 } } });
  const hair = mk(hairC, 0.5, 'phair');
  const top = mk(fem ? cB : cA, 0.75, 'ptop');
  const legM = mk(fem ? srgb(0.98, 0.96, 0.94) : srgb(0.36, 0.3, 0.28), 0.8, 'ptop');
  const shoe = mk(fem ? cA.clone().multiplyScalar(0.55) : srgb(0.25, 0.17, 0.12), 0.4, 'ptop');
  const accent = mk(kind === 'man' ? srgb(0.45, 0.33, 0.22) : cA, 0.7, 'ptop');
  const eyeM = mk(srgb(0.16, 0.1, 0.07), 0.08, 'peye');
  const mouthM = mk(srgb(0.85, 0.32, 0.36), 0.5, 'ptop');

  const root = new THREE.Group(); root.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
  const body = new THREE.Group(); body.scale.setScalar(s); root.add(body);
  const add = (parent, geo, mat, pos, scl, rot) => { const m = new THREE.Mesh(geo, mat); if (pos) m.position.set(...pos); if (scl) m.scale.set(...(scl.length ? scl : [scl, scl, scl])); if (rot) m.rotation.set(...rot); m.castShadow = !(scl && (scl.length ? Math.max(...scl) : scl) < 0.05) && geo !== G.mouth; parent.add(m); return m; };

  // legs + shoes
  for (const sd of [1, -1]) { add(body, G.leg, legM, [sd * 0.072, 0, 0]); add(body, G.sph, shoe, [sd * 0.072, 0.045, 0.035], [0.062, 0.045, 0.115]); }
  // torso (slightly flattened front-to-back), belt, neck
  const torso = new THREE.Group(); body.add(torso);
  add(torso, G.torso, top, null, [1, 1, 0.78]);
  add(torso, G.belt, accent, [0, 0.975, 0], [1, 0.8, 1], [Math.PI / 2, 0, 0]);
  add(torso, G.neck, skin, [0, 1.335, 0]);
  // head
  const hs = child ? 1.22 : 1.0;
  const head = new THREE.Group(); head.position.set(0, 1.47 + (hs - 1) * 0.1, 0.005); head.scale.setScalar(hs); torso.add(head);
  add(head, G.head, face, null, [0.135, 0.15, 0.14]);
  add(head, G.sph, skin, [0, -0.03, 0.136], 0.017);
  for (const sd of [1, -1]) add(head, G.sph, skin, [sd * 0.133, -0.005, 0], [0.014, 0.03, 0.022]);
  const eyes = [1, -1].map((sd) => add(head, G.sph, eyeM, [sd * 0.05, 0.006, 0.124], [0.02, 0.026, 0.012]));
  for (const sd of [1, -1]) add(head, G.sph, hair, [sd * 0.05, 0.05, 0.127], [0.024, 0.005, 0.006], [0, 0, -sd * 0.12]);
  add(head, G.mouth, mouthM, [0, -0.058, 0.126], null, [-0.25, 0, Math.PI + Math.PI * 0.1]);
  // hair
  const swing = [];   // pivots that sway when soft
  const capMesh = add(head, G.cap, hairStyle === 'kerchief' ? accent : hair, [0, 0.008, -0.012], [0.146, 0.16, 0.153], [-0.3, 0, 0]);
  if (hairStyle !== 'kerchief') for (const sd of [1, -1]) add(head, G.sph, hair, [sd * 0.105, -0.01, -0.03], [0.05, 0.1, 0.09]);
  if (hairStyle === 'bun') add(head, G.sph, hair, [0, 0.15, -0.06], 0.062);
  if (hairStyle === 'kerchief') { const p = new THREE.Group(); p.position.set(0, -0.02, -0.13); head.add(p); add(p, G.tail, accent, null, [1.4, 0.8, 0.6], [0.5, 0, 0]); swing.push({ g: p, k: 0.6, rest: 0.0 }); add(head, G.sph, hair, [0, 0.07, 0.1], [0.09, 0.05, 0.05]); }
  if (hairStyle === 'pony') { const p = new THREE.Group(); p.position.set(0, 0.07, -0.135); head.add(p); add(p, G.tail, hair, null, [1.2, 1.5, 1.2], [0.35, 0, 0]); swing.push({ g: p, k: 1.0, rest: 0 }); }
  if (hairStyle === 'braids') for (const sd of [1, -1]) {
    const p = new THREE.Group(); p.position.set(sd * 0.118, -0.06, -0.02); head.add(p);
    for (let k = 0; k < 5; k++) add(p, G.sph, hair, [0, -0.03 - k * 0.048, 0], [0.03 - k * 0.002, 0.034, 0.03 - k * 0.002]);
    add(p, G.sph, accent, [0, -0.27, 0], 0.022);
    swing.push({ g: p, k: 1.0, rest: 0, side: sd });
  }
  if (hairStyle === 'hat') { add(head, G.brim, accent, [0, 0.085, 0], null, [-0.12, 0, 0]); add(head, G.crown, accent, [0, 0.14, -0.006], null, [-0.12, 0, 0]); add(head, G.crown, mk(cA, 0.7, 'ptop'), [0, 0.105, -0.003], [1.04, 0.3, 1.04], [-0.12, 0, 0]); }
  // arms
  const arms = [1, -1].map((sd) => {
    const sh = new THREE.Group(); sh.position.set(sd * 0.163, 1.245, 0); torso.add(sh);
    add(sh, G.sph, top, null, [0.058, 0.055, 0.058]);
    add(sh, G.upper, top);
    const el = new THREE.Group(); el.position.set(0, -0.26, 0); sh.add(el);
    add(el, G.lower, fem ? skin : top);
    add(el, G.sph, skin, [0, -0.265, 0], [0.036, 0.045, 0.03]);
    return { sh, el, sd };
  });

  // garment: real cloth (frozen until softened)
  const long = kind === 'woman';
  const waistY = long || kind === 'girl' ? 0.985 : 0.99;
  const L = (long ? 0.8 : kind === 'girl' ? 0.56 : 0.38) * s;
  const hipR = 0.15 * s;
  const cloth = new Skirt({
    cols: 28, rows: long ? 9 : 7, length: L, flare: fem ? 0.8 : 0.6, waist: { rx: 0.123 * s, rz: 0.1 * s },
    dragN: 4.5, dragT: 0.6, spinUp: 4.2, spinDown: 1.3, bend: 0.25, iterations: 4,
    bell: (h) => (h < 0.93 * s ? hipR * (h < 0.1 * s ? 0.7 : 1) : 0),
    lenFn: kind === 'man' || kind === 'boy' ? undefined : (u) => 1 + 0.025 * Math.cos(u * Math.PI * 2 * 7),
  });
  const skirtMat = softMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, side: THREE.DoubleSide }), {
    mode: 'object', key: 'pskirt', uniforms: { uSoftObj, uColA: { value: cA }, uColB: { value: cB }, uPat: { value: index % 4 } }, fragPars: SKIRT_PARS, color: SKIRT_COLOR,
  });
  const env = { gravity: 9.8, wind: world.wind, omega: 0, floorY: 0 };
  const faceYaw = Math.atan2(-root.position.x, -root.position.z);
  // frozen pose: caught mid-step, mid-wave, mid-turn
  const fz = {
    yaw: faceYaw + ((index * 2.4) % 2.6) - 1.3 + (index % 2 ? 1.6 : -1.2),
    lean: ((index * 37) % 9 - 4) * 0.012, armL: [(-30 + (index * 53) % 80), 14 + (index * 17) % 40], armR: [(40 - (index * 29) % 90), 12 + (index * 31) % 100],
    elL: -10 - (index * 13) % 70, elR: -15 - (index * 41) % 80, head: ((index * 23) % 9 - 4) * 0.08,
  };
  const P = {
    root, body, torso, head, arms, eyes, swing, cloth, env, uSoftObj, r, s, kind, child, faceYaw, fz, index,
    yaw: fz.yaw, omega: 0, spin: 0, soft: false, softT: 0, t: index * 1.7, waveT: 3 + index, wave: 0, blinkT: 2 + index * 0.37, hop: 0, waistY, face: face,
  };
  applyPose(P, 0, 0);
  root.updateMatrixWorld(true);
  cloth.setWaist(body.matrixWorld, waistY, 0, 1 / s);
  cloth.reset(0, 9);
  // let the cloth settle, give it a swing and freeze it mid-motion
  for (let i = 0; i < 46; i++) { env.omega = i > 30 ? (index % 2 ? 3.2 : -3.2) : 0; cloth.step(1 / 60, env, 1); }
  env.omega = 0;
  const mesh = new THREE.Mesh(cloth.makeGeometry(2), skirtMat); mesh.castShadow = true; mesh.frustumCulled = false;
  P.mesh = mesh;
  return P;
}

function applyPose(P, k, dt) {
  // k = softness 0..1 blends frozen pose -> live animation
  const { fz, t, spin, arms, body, torso, head } = P;
  P.root.rotation.y = P.yaw;
  const bounce = P.child ? 0.03 : 0.012;
  body.position.y = k * (bounce * Math.abs(Math.sin(t * (P.child ? 3.1 : 2.0))) * (0.4 + spin) + P.hop * 0.1) * P.s;
  torso.rotation.set(THREE.MathUtils.lerp(fz.lean, -0.03 * spin + 0.012 * Math.sin(t * 0.9), k), 0, THREE.MathUtils.lerp(fz.lean * 0.6, 0.03 * Math.sin(t * 1.1) * (1 - spin), k));
  head.rotation.set(THREE.MathUtils.lerp(0.05, -0.08 - 0.08 * spin + 0.03 * Math.sin(t * 0.7), k), THREE.MathUtils.lerp(fz.head, 0.12 * Math.sin(t * 0.5), k), THREE.MathUtils.lerp(0, 0.07 * Math.sin(t * 0.8) + 0.1 * spin, k));
  for (const A of arms) {
    const L = A.sd > 0;
    const f = L ? fz.armL : fz.armR, fe = L ? fz.elL : fz.elR;
    // live: relaxed, arms float out when spinning, right arm waves now and then
    let ab = 10 + 60 * spin + 3 * Math.sin(t * 1.3 + A.sd), fl = 4 * Math.sin(t * 1.0 + A.sd * 2) * (1 - spin), elb = -14 - 10 * spin;
    if (!L && P.wave > 0) { const w = Math.sin(Math.min(1, P.wave) * Math.PI); ab = THREE.MathUtils.lerp(ab, 150 + 14 * Math.sin(t * 11), w); elb = THREE.MathUtils.lerp(elb, -30, w); }
    if (P.child && L && P.wave > 0) { const w = Math.sin(Math.min(1, P.wave) * Math.PI); ab = THREE.MathUtils.lerp(ab, 150 - 14 * Math.sin(t * 11), w); }
    A.sh.rotation.set(THREE.MathUtils.lerp(-f[0], fl, k) * D2R, 0, A.sd * THREE.MathUtils.lerp(f[1], ab, k) * D2R, 'ZXY');
    A.el.rotation.set(THREE.MathUtils.lerp(fe, elb, k) * D2R, 0, 0);
  }
  for (const sw of P.swing) {
    const g = sw.g;
    g.rotation.x = k * (0.12 * Math.sin(t * 2.3 + P.index) + 0.5 * spin * sw.k) * (sw.side ? 0.3 : 1);
    g.rotation.z = k * ((sw.side || 0) * 0.9 * spin + 0.1 * Math.sin(t * 1.9 + P.index * 2));
  }
}

export function createPeople(world) {
  const { scene } = world;
  const list = CAST.map((d, i) => buildPerson(d, i, world));
  for (const P of list) scene.add(P.root, P.mesh);
  // ring buffer of the princess's spin so the crowd answers like a wave
  const HN = 256, hist = new Float32Array(HN); let hi = 0, hAcc = 0; const HDT = 1 / 40;
  const pastOmega = (delay) => { const k = Math.min(HN - 1, Math.round(delay / HDT)); return hist[(hi - k + HN * 2) % HN]; };
  let tick = 0;
  return {
    list,
    update(dt, softR, princessOmega) {
      hAcc += dt; while (hAcc >= HDT) { hAcc -= HDT; hi = (hi + 1) % HN; hist[hi] = princessOmega; }
      const fresh = [];
      tick++;
      for (const P of list) {
        if (!P.soft) { if (softR > P.r + 0.15) { P.soft = true; fresh.push(P); P.hop = 1; } else continue; }
        P.softT += dt; P.t += dt;
        const k = Math.min(1, P.softT / 0.9), ks = k * k * (3 - 2 * k);
        P.uSoftObj.value = Math.min(1, P.softT / 0.5);
        P.hop = Math.max(0, P.hop - dt * 2.2);
        // spin with the princess, delayed by distance
        const target = pastOmega(0.25 + P.r / 9) * (P.child ? 1.05 : 0.9);
        if (Math.abs(target) > 1.3) P.omega = damp(P.omega, target, 4, dt);
        else { const diff = wrapPi(P.faceYaw - P.yaw); P.omega += (diff * 12 - P.omega * 6.5) * dt; }
        P.yaw += P.omega * dt;
        const sp = THREE.MathUtils.smoothstep(Math.abs(P.omega), 1.2, 5.5);
        P.spin = damp(P.spin, sp, sp > P.spin ? 6 : 2.5, dt);
        // waving at her
        P.waveT -= dt; if (P.waveT < 0 && P.spin < 0.2) { P.wave = 0.001; P.waveT = 7 + Math.random() * 9; }
        if (P.wave > 0) { P.wave += dt / 1.8; if (P.wave >= 1) P.wave = 0; }
        // blink
        P.blinkT -= dt; const bl = P.blinkT < 0.12 ? 0.15 : 1; if (P.blinkT < 0) P.blinkT = 1.5 + Math.random() * 4;
        const joy = 1 + 0.0 * P.spin;
        for (const e of P.eyes) e.scale.y = 0.026 * bl * (1 - 0.45 * P.spin) * joy;
        applyPose(P, ks, dt);
        P.root.updateMatrixWorld(true);
        P.env.omega = P.omega;
        P.cloth.setWaist(P.body.matrixWorld, P.waistY, 0, 1 / P.s);
        // cloth of the crowd runs at half rate, staggered between neighbours
        const mask = world.lite ? 3 : 1;
        if (((P.index + tick) & mask) === 0) { P.cloth.step(Math.min(dt * (mask + 1), 1 / 24), P.env, 1); P.cloth.updateGeometry(); }
      }
      return fresh;
    },
  };
}

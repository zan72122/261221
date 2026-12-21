// The princess: baked head + body parts on a small procedural rig, three-layer cloth skirt,
// simulated hair, and all of her animation (twirl, spotting, breathing, blinking, gaze).
import * as THREE from '../lib/three.module.min.js';
import { buildHead } from './head.js';
import { Hair } from './hair.js';
import { Skirt } from './cloth.js';
import { makeSkinMaterial } from './skin.js';
import { patchMaterial, srgb } from './materials.js';

const D2R = Math.PI / 180;
const wrapPi = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
const damp = (cur, tgt, lambda, dt) => cur + (tgt - cur) * (1 - Math.exp(-lambda * dt));
const sstep = THREE.MathUtils.smoothstep;

function mirrorGeometry(g) {
  const m = g.clone();
  const p = m.attributes.position, n = m.attributes.normal;
  for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); }
  if (n) { const a = n.array; for (let i = 0; i < a.length; i += 3) a[i] = -a[i]; }
  const ix = m.index.array;
  for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  return m;
}

export const DRESS = {
  rose: srgb(0.93, 0.36, 0.52), roseDeep: srgb(0.78, 0.2, 0.4), cream: srgb(1.0, 0.94, 0.86),
  gold: srgb(1.0, 0.78, 0.34), blush: srgb(1.0, 0.8, 0.86), ivory: srgb(1.0, 0.96, 0.9),
};

export function createPrincess(ctx) {
  const { packs, shared, wind, scene } = ctx;
  const body = packs.body, RIG = body.extra.rig, S = 0.01;
  const root = new THREE.Group();
  const rest = new THREE.Group(); rest.scale.setScalar(S); rest.position.y = -RIG.floorY * S; root.add(rest);
  const torso = new THREE.Group(); torso.position.fromArray(RIG.waist); rest.add(torso);
  const unTorso = new THREE.Vector3().fromArray(RIG.waist).negate();
  const inTorso = (o) => { o.position.copy(unTorso); torso.add(o); return o; };

  // ------------------------------------------------ head + bust
  const head = buildHead(packs.head, shared);
  inTorso(head.root);
  const bust = new THREE.Mesh(body.geo.bust, head.skinMat);
  bust.customDepthMaterial = head.skin.customDepthMaterial; bust.castShadow = true; bust.frustumCulled = false;
  head.root.add(bust);
  // hair cap (scalp) under the strands
  const capMat = new THREE.MeshPhysicalMaterial({ color: srgb(0.8, 0.55, 0.19), roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color(1, 0.8, 0.4) });
  const cap = new THREE.Mesh(packs.head.geo.cap, capMat); cap.castShadow = true;
  head.headGroup.add(cap);

  // ------------------------------------------------ tiara
  const goldMat = new THREE.MeshPhysicalMaterial({ color: DRESS.gold, metalness: 1.0, roughness: 0.24, envMapIntensity: 1.6, vertexColors: true });
  patchMaterial(goldMat, { key: 'gold', ao: true });
  const tiara = new THREE.Mesh(body.geo.tiara, goldMat); tiara.castShadow = true;
  head.headGroup.add(tiara);
  const gemCols = [srgb(1.0, 0.25, 0.5), srgb(0.45, 0.85, 1.0), srgb(1.0, 0.95, 0.8)];
  const gemGeo = new THREE.IcosahedronGeometry(1, 2);
  const gems = [];
  for (const [x, y, z, r, ci] of body.extra.gems) {
    const gm = new THREE.MeshPhysicalMaterial({ color: gemCols[ci], roughness: 0.05, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2, emissive: gemCols[ci], emissiveIntensity: 0.25, flatShading: true });
    const m = new THREE.Mesh(gemGeo, gm); m.position.set(x, y, z); m.scale.setScalar(r);
    head.headGroup.add(m); gems.push(m);
  }

  // ------------------------------------------------ bodice
  const bodiceMat = new THREE.MeshPhysicalMaterial({ color: DRESS.rose, vertexColors: true, roughness: 0.4, sheen: 1.0, sheenColor: srgb(1.0, 0.72, 0.8), sheenRoughness: 0.35, envMapIntensity: 0.9 });
  patchMaterial(bodiceMat, {
    key: 'bodice', ao: true,
    uniforms: { uCream: { value: DRESS.cream }, uGold: { value: DRESS.gold } },
    fragPars: 'uniform vec3 uCream; uniform vec3 uGold;',
    color: /* glsl */ `{
      vec3 p = vObjPos; float ax = abs(p.x);
      float frontM = smoothstep(-2.4, -1.0, p.z);
      float wP = mix(1.2, 4.3, smoothstep(-53.0, -28.5, p.y));
      float panel = smoothstep(wP + 0.1, wP - 0.1, ax) * frontM;
      float edge = smoothstep(0.34, 0.14, abs(ax - wP)) * frontM;
      float u = p.x / wP, v = p.y / 2.7;
      float lace = min(abs(fract(v + u * 0.5) - 0.5), abs(fract(v - u * 0.5) - 0.5));
      float laceM = smoothstep(0.1, 0.05, lace) * panel * smoothstep(1.0, 0.86, abs(u));
      // brocade on the rose silk: small repeating florets woven in
      vec2 bq = vec2(atan(p.x, p.z + 1.7) * 9.0, p.y * 0.42);
      vec2 bc = fract(bq) - 0.5; float bd = length(bc);
      float floret = smoothstep(0.3, 0.22, bd) * (0.5 + 0.5 * cos(atan(bc.y, bc.x) * 5.0)) * (1.0 - panel);
      vec3 base = mix(diffuseColor.rgb * (1.0 - 0.22 * floret), uCream, panel);
      // fine weave on the cream stomacher
      base *= 1.0 - 0.05 * panel * (0.5 + 0.5 * sin(p.y * 22.0)) ;
      float g = max(edge, laceM);
      diffuseColor.rgb = mix(base, uGold, g);
      pmMetal = g; pmRough = mix(mix(0.4, 0.55, panel), 0.28, g);
    }`,
  });
  const bodice = new THREE.Mesh(body.geo.bodice, bodiceMat); bodice.castShadow = true; bodice.receiveShadow = true;
  inTorso(bodice);
  const trim = new THREE.Mesh(body.geo.trim, goldMat); trim.castShadow = true; inTorso(trim);
  const brooch = new THREE.Mesh(gemGeo, new THREE.MeshPhysicalMaterial({ color: gemCols[0], roughness: 0.05, clearcoat: 1, envMapIntensity: 2.2, emissive: gemCols[0], emissiveIntensity: 0.3, flatShading: true }));
  brooch.position.fromArray(body.extra.brooch).add(unTorso); brooch.position.z += 0.35; brooch.scale.set(0.95, 1.1, 0.6);
  torso.add(brooch);

  // ------------------------------------------------ legs / shoes
  const legMat = new THREE.MeshPhysicalMaterial({ color: DRESS.ivory, vertexColors: true, roughness: 0.75, sheen: 0.6, sheenColor: new THREE.Color(1, 1, 1) });
  patchMaterial(legMat, { key: 'legs', ao: true });
  const legs = new THREE.Mesh(body.geo.legs, legMat); legs.castShadow = true; rest.add(legs);
  const shoeMat = new THREE.MeshPhysicalMaterial({ color: DRESS.rose, vertexColors: true, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  patchMaterial(shoeMat, { key: 'shoes', ao: true });
  const shoes = new THREE.Mesh(body.geo.shoes, shoeMat); shoes.castShadow = true; rest.add(shoes);

  // ------------------------------------------------ arms + puff sleeves
  const armShared = { uHeadMat: { value: new THREE.Matrix4() }, uHeadBlend: { value: 0 } };
  const armMat = makeSkinMaterial(armShared);
  const puffMat = new THREE.MeshPhysicalMaterial({ color: DRESS.blush, vertexColors: true, roughness: 0.42, sheen: 1.0, sheenColor: srgb(1, 0.85, 0.9), sheenRoughness: 0.3 });
  patchMaterial(puffMat, {
    key: 'puff', ao: true, uniforms: { uRose: { value: DRESS.rose }, uGold: { value: DRESS.gold } }, fragPars: 'uniform vec3 uRose; uniform vec3 uGold;',
    color: /* glsl */ `{
      vec3 p = vObjPos; float th = atan(p.z, abs(p.x) - 1.0);
      float stripe = smoothstep(-0.2, 0.2, cos(th * 11.0));
      float cuff = smoothstep(0.9, 0.5, abs(p.y + 7.1));
      diffuseColor.rgb = mix(diffuseColor.rgb, uRose, stripe * 0.75 * (1.0 - cuff));
      diffuseColor.rgb = mix(diffuseColor.rgb, uGold, cuff); pmMetal = cuff; pmRough = mix(0.42, 0.28, cuff);
    }`,
  });
  const arms = {};
  for (const side of [1, -1]) {
    const sh = new THREE.Bone(), el = new THREE.Bone(), wr = new THREE.Bone();
    sh.position.set(side * RIG.shoulder[0], RIG.shoulder[1], RIG.shoulder[2]).add(unTorso);
    el.position.set(0, RIG.elbowY, 0); wr.position.set(0, RIG.wristY - RIG.elbowY, 0);
    torso.add(sh); sh.add(el); el.add(wr);
    const geo = side > 0 ? body.geo.arm : mirrorGeometry(body.geo.arm);
    const mesh = new THREE.SkinnedMesh(geo, armMat);
    mesh.position.copy(sh.position); mesh.castShadow = true; mesh.frustumCulled = false;
    torso.add(mesh);
    const puff = new THREE.Mesh(side > 0 ? body.geo.puff : mirrorGeometry(body.geo.puff), puffMat);
    puff.castShadow = true; sh.add(puff);
    arms[side] = { sh, el, wr, mesh, puff };
  }
  root.updateMatrixWorld(true);
  for (const side of [1, -1]) { const a = arms[side]; a.mesh.bind(new THREE.Skeleton([a.sh, a.el, a.wr])); a.mesh.normalizeSkinWeights(); }

  // ------------------------------------------------ skirt: lining / tulle / silk
  const waistY = RIG.waistRing.y - RIG.waist[1], waistCz = RIG.waistRing.cz - RIG.waist[2];
  const waist = { rx: RIG.waistRing.rx * S, rz: RIG.waistRing.rz * S };
  const bell = (h) => 0.082 + 0.365 * Math.pow(Math.max(0, 1 - h / 0.93), 0.62);
  const lining = new Skirt({ cols: 48, rows: 12, length: 0.87, flare: 0.5, waist, dragN: 3, dragT: 0.4, spinUp: 5, spinDown: 2.2, bend: 0.3, bell, iterations: 4 });
  const tulle = new Skirt({ cols: 72, rows: 18, length: 0.9, flare: 0.92, waist, dragN: 8.5, dragT: 1.3, spinUp: 3.0, spinDown: 0.75, bend: 0.12, bendH: 0.6, inner: lining, gap: 0.014, iterations: 6, damp: 0.99 });
  const petals = 8;
  const silk = new Skirt({
    cols: 80, rows: 18, length: 0.64, flare: 0.78, waist, dragN: 4.2, dragT: 0.5, spinUp: 4.6, spinDown: 1.3, bend: 0.22, inner: tulle, gap: 0.012, iterations: 7,
    lenFn: (u) => 0.82 + 0.18 * Math.pow(Math.abs(Math.sin(Math.PI * petals * u)), 0.55),
  });
  const layers = [lining, tulle, silk];
  const env = { gravity: 9.8, wind, omega: 0, floorY: 0 };

  const silkMat = new THREE.MeshPhysicalMaterial({ color: DRESS.rose, roughness: 0.34, side: THREE.DoubleSide, sheen: 1.0, sheenColor: srgb(1.0, 0.7, 0.8), sheenRoughness: 0.28, envMapIntensity: 1.0, anisotropy: 0.35 });
  patchMaterial(silkMat, {
    key: 'silk', uniforms: { uGold: { value: DRESS.gold }, uDeep: { value: DRESS.roseDeep }, uPetals: { value: petals } },
    fragPars: 'uniform vec3 uGold; uniform vec3 uDeep; uniform float uPetals;',
    color: /* glsl */ `{
      float u = vUv0.x, v = vUv0.y;
      float pet = abs(sin(3.14159265 * uPetals * u));
      // petal gradient: deeper rose toward the waist and along the petal seams
      diffuseColor.rgb = mix(uDeep, diffuseColor.rgb, smoothstep(0.0, 0.5, v) * (0.75 + 0.25 * pet));
      // gold hem band + embroidered vine above it
      float hem = smoothstep(0.955, 0.972, v);
      float vine = smoothstep(0.022, 0.008, abs(v - 0.88 - 0.022 * sin(u * 6.2831853 * uPetals * 3.0))) ;
      float dots = smoothstep(0.3, 0.2, length(fract(vec2(u * uPetals * 12.0, v * 26.0)) - 0.5)) * smoothstep(0.7, 0.8, v) * smoothstep(0.93, 0.9, v) * step(0.5, fract(floor(u * uPetals * 12.0) * 0.5 + floor(v * 26.0) * 0.5 + 0.25));
      float g = max(hem, max(vine, dots * 0.9));
      if (!gl_FrontFacing) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.9), 0.55); g *= 0.3; }
      diffuseColor.rgb = mix(diffuseColor.rgb, uGold, g);
      pmMetal = g * 0.9; pmRough = mix(0.34, 0.3, g);
      // fine satin weave shimmer
      diffuseColor.rgb *= 0.96 + 0.06 * sin(u * 2600.0) * sin(v * 700.0);
    }`,
  });
  const tulleMat = new THREE.MeshPhysicalMaterial({ color: DRESS.blush, roughness: 0.85, side: THREE.DoubleSide, transparent: true, opacity: 1, depthWrite: false, sheen: 1.0, sheenColor: new THREE.Color(1, 0.9, 0.95), sheenRoughness: 0.6, envMapIntensity: 0.3 });
  const uTime = shared.uTime;
  patchMaterial(tulleMat, {
    key: 'tulle', uniforms: { uTime },
    fragPars: 'uniform float uTime;',
    color: /* glsl */ `
      float tulleSpark = 0.0;
      {
        float v = vUv0.y;
        // colour grades from blush at the waist to warm cream at the hem
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.93, 0.84), smoothstep(0.35, 1.0, v) * 0.7);
        vec2 cell = vUv0 * vec2(1100.0, 300.0);
        vec2 ci = floor(cell); float h = hash21(ci);
        float tw = pow(max(0.0, sin(uTime * (1.5 + h * 3.0) + h * 40.0 + vViewPosition.x * 30.0 + vViewPosition.y * 22.0)), 12.0);
        tulleSpark = step(0.972, h) * tw * smoothstep(0.5, 0.15, length(fract(cell) - 0.5));
        pmEmissive = vec3(1.0, 0.9, 0.8) * tulleSpark * 2.2;
      }`,
    post: /* glsl */ `{
      // net fabric: sheer face-on, denser at grazing angles and where it gathers
      float nv = abs(dot(normalize(normal), normalize(vViewPosition)));
      float a = mix(0.9, 0.3, pow(nv, 0.8));
      a *= mix(0.7, 1.0, smoothstep(0.0, 0.25, vUv0.y));
      diffuseColor.a = clamp(a + tulleSpark, 0.0, 1.0);
    }`,
  });
  const liningMat = new THREE.MeshPhysicalMaterial({ color: DRESS.ivory, roughness: 0.6, side: THREE.DoubleSide, sheen: 0.6, sheenColor: new THREE.Color(1, 1, 1), sheenRoughness: 0.5 });
  patchMaterial(liningMat, {
    key: 'lining',
    color: /* glsl */ `{
      // petticoat: three ruffle tiers, each shaded under the one above and finished with a scalloped lace edge
      float v = vUv0.y;
      float pl = sin(vUv0.x * 6.2831853 * 42.0);
      vec3 c = mix(vec3(1.0, 0.93, 0.9), vec3(1.0, 0.8, 0.86), smoothstep(0.15, 1.0, v));
      float tv = v * 3.0 + 0.05 * sin(vUv0.x * 6.2831853 * 28.0);
      float tf = fract(tv);
      c *= 0.74 + 0.26 * smoothstep(0.0, 0.4, tf);
      c = mix(c, vec3(1.0, 0.97, 0.95), smoothstep(0.85, 0.9, tf) * 0.85);
      c *= 0.92 + 0.08 * pl;
      diffuseColor.rgb = c;
    }`,
  });
  const skirtMeshes = [];
  const mats = [liningMat, tulleMat, silkMat], subs = [2, 2, 2];
  layers.forEach((L, i) => {
    const m = new THREE.Mesh(L.makeGeometry(subs[i]), mats[i]);
    m.castShadow = i !== 1; m.receiveShadow = true; m.frustumCulled = false;
    m.renderOrder = i === 1 ? 5 : 0;
    scene.add(m); skirtMeshes.push(m);
  });
  // waistband (gold sash) hides the gathered top edge
  const sash = new THREE.Mesh(new THREE.TorusGeometry(1, 0.09, 10, 64), goldMat);
  sash.rotation.x = Math.PI / 2; sash.scale.set(RIG.waistRing.rx + 0.25, RIG.waistRing.rz + 0.25, 8);
  sash.position.set(0, waistY - 0.1, waistCz); torso.add(sash);

  // ------------------------------------------------ hair
  const hair = new Hair(head.headGroup, wind, { scale: S });
  scene.add(hair.mesh);

  // ------------------------------------------------ animation state
  const st = {
    yaw: 0, omega: 0, spin: 0,            // spin = smoothed 0..1 "how hard am I twirling"
    headYaw: 0, headPitch: 0, headRoll: 0,
    blinkT: 2, blink: 0, blinkPhase: -1, smile: 0.25, joy: 0,
    gazeYaw: 0, gazePitch: 0, glanceT: 3, glanceX: 0, glanceY: 0,
    lookTarget: null, lookTimer: 0,
    t: 0, settle: true, dir: 1,
  };
  const v3 = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const colPts = {
    head: [[0, 1.6, -0.9, 9.5], [0, -3.4, 3.2, 7.3]],
    torso: [[0, -13.5, -1.6, 3.9], [0, -31, -1.0, 10.8], [10.5, -24.5, -2.4, 6.4], [-10.5, -24.5, -2.4, 6.4], [0, -45, -1.6, 8.6], [0, -21, 7.5, 7.5], [9.0, -21.5, 3.6, 6.2], [-9.0, -21.5, 3.6, 6.2]],
  };

  function placeWaist() {
    torso.updateWorldMatrix(true, false);
    for (const L of layers) L.setWaist(torso.matrixWorld, waistY, waistCz, 100);
  }
  function pose(dt) {
    const f = st.spin, t = st.t;
    // whole body
    root.rotation.y = st.yaw;
    root.position.y = 0.028 * f + 0.004 * Math.sin(t * 1.7);
    torso.rotation.set((-0.035 * f) + 0.006 * Math.sin(t * 0.8), 0, 0.014 * Math.sin(t * 0.63) * (1 - f));
    torso.position.y = RIG.waist[1] + 0.12 * Math.sin(t * 1.9);
    // arms
    for (const side of [1, -1]) {
      const a = arms[side];
      const ab = THREE.MathUtils.lerp(20, 68, f) + 2.0 * Math.sin(t * 0.9 + side) * (1 - f);
      const fl = THREE.MathUtils.lerp(-8, -4, f);
      a.sh.rotation.set(fl * D2R, 0, side * ab * D2R, 'ZXY');
      a.sh.position.y = RIG.shoulder[1] - RIG.waist[1] + 0.22 * Math.sin(t * 1.9 + 0.6);
      a.el.rotation.set(THREE.MathUtils.lerp(-30, -10, f) * D2R, 0, side * THREE.MathUtils.lerp(-10, 4, f) * D2R);
      a.wr.rotation.set(THREE.MathUtils.lerp(8, -14, f) * D2R, side * -20 * D2R, side * THREE.MathUtils.lerp(-16, 12, f) * D2R);
    }
    // head
    Object.assign(head.state, { yaw: st.headYaw, pitch: st.headPitch, roll: st.headRoll, blink: st.blink, smile: st.smile, browUp: 0.15 + 0.4 * st.joy, ooh: 0, gazeYaw: st.gazeYaw, gazePitch: st.gazePitch });
    head.apply();
  }

  function update(dt, camPos) {
    st.t += dt;
    // ---- spin dynamics
    const camYaw = Math.atan2(camPos.x - root.position.x, camPos.z - root.position.z);
    if (Math.abs(st.omega) < 1.3) {
      // settle to face the camera
      const diff = wrapPi(camYaw - st.yaw);
      st.omega += (diff * 14 - st.omega * 7) * dt;
    } else {
      st.omega *= Math.exp(-dt / 1.7);
    }
    st.yaw += st.omega * dt;
    st.spin = damp(st.spin, sstep(Math.abs(st.omega), 1.2, 6.0), st.spin < sstep(Math.abs(st.omega), 1.2, 6.0) ? 6 : 2.2, dt);
    st.joy = damp(st.joy, st.spin, 3, dt);
    // ---- head: spotting toward the camera while the body turns
    const rel = wrapPi(camYaw - st.yaw);
    const tgtHead = Math.abs(rel) < 1.25 ? THREE.MathUtils.clamp(rel * 0.8, -0.95, 0.95) : 0;
    st.headYaw = damp(st.headYaw, tgtHead, Math.abs(rel) < 1.25 ? 14 : 22, dt);
    const camEl = Math.atan2(camPos.y - 1.42, Math.hypot(camPos.x - root.position.x, camPos.z - root.position.z));
    st.headPitch = damp(st.headPitch, -camEl * 0.35 - 0.1 * st.spin + 0.02 * Math.sin(st.t * 0.7), 5, dt);
    st.headRoll = damp(st.headRoll, 0.05 * Math.sin(st.t * 0.45) + 0.1 * st.spin * st.dir, 4, dt);
    // ---- eyes
    st.glanceT -= dt;
    if (st.glanceT < 0) { st.glanceT = 1.2 + Math.random() * 3.2; const away = Math.random() < 0.35; st.glanceX = away ? (Math.random() - 0.5) * 0.5 : (Math.random() - 0.5) * 0.06; st.glanceY = away ? (Math.random() - 0.3) * 0.2 : 0; }
    let gy = wrapPi(rel - st.headYaw) + st.glanceX, gp = camEl + st.headPitch * 0.6 + st.glanceY;
    if (st.lookTimer > 0 && st.lookTarget) {
      st.lookTimer -= dt;
      const ly = Math.atan2(st.lookTarget.x - root.position.x, st.lookTarget.z - root.position.z);
      gy = wrapPi(ly - st.yaw - st.headYaw); gp = -0.25;
    }
    st.gazeYaw = damp(st.gazeYaw, THREE.MathUtils.clamp(gy, -0.5, 0.5), 22, dt);
    st.gazePitch = damp(st.gazePitch, THREE.MathUtils.clamp(gp, -0.35, 0.3), 22, dt);
    // ---- blink
    st.blinkT -= dt;
    if (st.blinkT < 0 && st.blinkPhase < 0) { st.blinkPhase = 0; st.blinkT = 1.8 + Math.random() * 3.6; if (Math.random() < 0.18) st.blinkT = 0.28; }
    if (st.blinkPhase >= 0) {
      st.blinkPhase += dt / 0.19;
      const ph = st.blinkPhase;
      st.blink = ph < 0.4 ? ph / 0.4 : Math.max(0, 1 - (ph - 0.4) / 0.6);
      if (ph >= 1) { st.blinkPhase = -1; st.blink = 0; }
    }
    const happyEyes = 0.3 * sstep(st.joy, 0.5, 1.0);
    st.blink = Math.max(st.blinkPhase >= 0 ? st.blink : 0, happyEyes);
    st.smile = damp(st.smile, 0.3 + 0.7 * st.joy + 0.05 * Math.sin(st.t * 0.5), 5, dt);

    pose(dt);
    root.updateMatrixWorld(true);

    // ---- cloth
    env.omega = st.omega;
    placeWaist();
    const h = Math.min(dt, 1 / 30);
    for (const L of layers) L.step(h, env, 1);
    for (const L of layers) L.updateGeometry();

    // ---- hair colliders (world)
    const cs = hair.colliders; cs.length = 0;
    const addSph = (mat, a) => { v3.set(a[0], a[1], a[2]).applyMatrix4(mat); cs.push([v3.x, v3.y, v3.z, a[3] * S]); };
    for (const a of colPts.head) addSph(head.headGroup.matrixWorld, a);
    m4.copy(torso.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(unTorso.x, unTorso.y, unTorso.z));
    for (const a of colPts.torso) addSph(m4, a);
    const caps = hair.capsules; caps.length = 0;
    for (const side of [1, -1]) {
      const a = arms[side];
      const p0 = new THREE.Vector3().setFromMatrixPosition(a.sh.matrixWorld), p1 = new THREE.Vector3().setFromMatrixPosition(a.el.matrixWorld), p2 = new THREE.Vector3().setFromMatrixPosition(a.wr.matrixWorld);
      caps.push([p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, 0.036], [p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, 0.03]);
    }
    // skirt as a cone from the waist to the current silk hem
    let hy = 0, hr = 0; const hemRow = (silk.rows - 1) * silk.cols;
    for (let c = 0; c < silk.cols; c += 4) { const i = (hemRow + c) * 3; hy += silk.p[i + 1]; hr += Math.hypot(silk.p[i] - silk.axis.x, silk.p[i + 2] - silk.axis.z); }
    const nSample = silk.cols / 4; hy /= nSample; hr /= nSample;
    hair.cone = { x: silk.axis.x, z: silk.axis.z, topY: silk.axis.y, topR: 0.1, botY: hy, botR: hr + 0.02 };
    { const te = torso.matrixWorld.elements, fl = Math.hypot(te[8], te[10]) || 1; hair.wall = { ax: te[12], az: te[14], fx: te[8] / fl, fz: te[10] / fl, y0: root.position.y }; }
    hair.step(h, env);
    hair.updateMesh();
    // gems twinkle
    for (let i = 0; i < gems.length; i++) gems[i].material.emissiveIntensity = 0.2 + 0.25 * Math.max(0, Math.sin(st.t * 2.3 + i * 1.9));
  }

  // settle the cloth and hair before the first frame
  function prewarm() {
    pose(0); root.updateMatrixWorld(true); placeWaist();
    lining.reset(0, 10); tulle.reset(0, 14); silk.reset(0, 8);
    const cam = new THREE.Vector3(0, 1.5, 5);
    for (let i = 0; i < 90; i++) update(1 / 60, cam);
  }

  return {
    root, head, hair, layers, silk, tulle, lining, st, update, prewarm, torso, arms,
    // add spin energy; dir = +1 / -1
    twirl(power = 1, dir = 0) {
      if (dir === 0) dir = Math.abs(st.omega) > 1.3 ? Math.sign(st.omega) : st.dir;
      st.dir = dir;
      const target = dir * (5.2 + 2.6 * Math.min(1.6, power));
      st.omega = Math.abs(st.omega) > Math.abs(target) * 0.6 ? dir * Math.min(10.5, Math.abs(st.omega) + 2.2 * power) : target;
    },
    drive(omega) { st.omega = THREE.MathUtils.clamp(omega, -10.5, 10.5); if (Math.abs(omega) > 1.3) st.dir = Math.sign(omega); },
    lookAt(p, sec = 0.6) { st.lookTarget = p.clone(); st.lookTimer = sec; },
    get flare() { return silk.flareNow; },
    faceWorld(out) { return out.set(0, 0, 0).applyMatrix4(head.headGroup.matrixWorld); },
  };
}

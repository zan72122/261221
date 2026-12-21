// The princess: assembly, behaviour and the public interface used by the game.
import * as THREE from 'three';
import { loadBin, octDecode } from './binload.js';
import { makeRig, torsoSkin, B } from './rig.js';
import { makeFaceUniforms, makeSkinMaterial } from './skin.js';
import { makeEyeGeometry, makeEyeMaterial } from './eyes.js';
import { makeHair, makeHairSim, makeHairFlowers } from './hair.js';
import { makeArmGeometry, makeArmPoser } from './arms.js';
import { makeFaceHair, makeTeeth } from './face.js';
import { makeClothMaterial, makeClothUniforms, makeSkirtGeometry, makeSleeveGeometry, makeCrown, makeSkirtSpring } from './dress.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const HEAD_SCALE = 1.09;   // the head is sculpted at natural size and enlarged a little for a storybook look
const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));

function geomFromSection(sec) {
  const g = new THREE.BufferGeometry();
  const A = sec.attrs;
  g.setAttribute('position', new THREE.BufferAttribute(A.position.data, 3));
  if (A.normalOct) g.setAttribute('normal', new THREE.BufferAttribute(octDecode(A.normalOct.data), 3));
  for (const k of ['maskA', 'maskB', 'morphA', 'morphB']) if (A[k]) g.setAttribute(k, new THREE.BufferAttribute(A[k].data, 4, true));
  if (sec.index) g.setIndex(new THREE.BufferAttribute(sec.index, 1));
  return g;
}

export async function createPrincess(opts = {}) {
  const assetBase = opts.assetBase || new URL('../../assets/', import.meta.url);
  const url = (f) => new URL(f, assetBase).href;
  const [skinBin, hairBin, armBin] = await Promise.all([loadBin(url('princess_skin.bin')), loadBin(url('princess_hair.bin')), loadBin(url('princess_arm.bin'))]);
  const meta = skinBin.meta;
  const root = new THREE.Group(); root.name = 'princess';
  const rig = makeRig();
  for (const b of rig.bones) root.add(b);
  const face = makeFaceUniforms(meta);
  const meshes = [];
  const addSkinned = (geom, mat) => {
    const m = new THREE.SkinnedMesh(geom, mat);
    m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
    root.add(m); m.bind(rig.skeleton, new M4());
    meshes.push(m); return m;
  };

  // ---------------------------------------------------------------- skin (head, neck, torso)
  {
    const sec = skinBin.sections.skin;
    const g = geomFromSection(sec);
    const mb = sec.attrs.morphB.data; const n = mb.length / 4; const neck = new Float32Array(n);
    for (let i = 0; i < n; i++) neck[i] = mb[i * 4 + 2] / 255;
    const { si, sw } = torsoSkin(sec.attrs.position.data, neck);
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    addSkinned(g, makeSkinMaterial(face, { faceY: meta.head[1] }));
  }

  // ---------------------------------------------------------------- arms
  addSkinned(makeArmGeometry(armBin.sections.arm, armBin.meta), makeSkinMaterial(face, { face: false, shadowSoft: 1.0 }));
  const armPoser = makeArmPoser(rig, armBin.meta);
  const reachW = new V3(); let reachOn = false; let lastArm = 1;

  // ---------------------------------------------------------------- hair
  const hair = makeHair(hairBin.sections.hair, meta, rig);
  addSkinned(hair.geometry, hair.material);
  const hairSim = makeHairSim(rig);
  const flowers = makeHairFlowers(hairBin.meta.anchors || [], rig, 40);
  root.add(flowers.mesh);
  const windW = new V3(), windL = new V3();

  hair.material.side = THREE.DoubleSide; hair.material.shadowSide = THREE.DoubleSide;

  // ---------------------------------------------------------------- dress
  const clothU = makeClothUniforms();
  const sleeves = addSkinned(makeSleeveGeometry(rig), makeClothMaterial(clothU));
  const hipGroup = new THREE.Group(); hipGroup.matrixAutoUpdate = false; root.add(hipGroup);
  const hipBindInv = rig.bind[B.hips].clone().invert();
  const skirt = new THREE.Mesh(makeSkirtGeometry(), makeClothMaterial(clothU, { skirt: true }));
  skirt.frustumCulled = false; skirt.castShadow = true; skirt.receiveShadow = true; hipGroup.add(skirt);
  const skirtSpring = makeSkirtSpring();
  void sleeves;

  // ---------------------------------------------------------------- head group (rigid attachments)
  const headGroup = new THREE.Group(); headGroup.matrixAutoUpdate = false; root.add(headGroup);
  const headBindInv = rig.bind[B.head].clone().invert();
  const E = meta.eye, H = meta.head;
  const eyes = [];
  {
    const g = makeEyeGeometry(E.R - 0.00015, E.iris);
    for (const side of [1, -1]) {
      const mat = makeEyeMaterial(meta, face); mat.userData.uniforms.uSide.value = side;
      const m = new THREE.Mesh(g, mat); m.position.set(H[0] + side * E.x, H[1] + E.y, H[2] + E.z);
      m.frustumCulled = false; m.receiveShadow = true;
      headGroup.add(m); eyes.push({ mesh: m, side, yaw: 0, pitch: 0, mat });
    }
  }

  headGroup.add(makeCrown(hairBin.sections.hair.attrs.position.data, meta));
  if (skinBin.sections.facehair) headGroup.add(makeFaceHair(skinBin.sections.facehair, face));
  const teeth = makeTeeth(meta); headGroup.add(teeth);

  // ---------------------------------------------------------------- state
  const S = {
    t: 0, camera: null,
    lookTarget: null, lookW: 0,
    headYaw: 0, headPitch: 0, headRoll: 0, torsoYaw: 0,
    eyeYaw: 0, eyePitch: 0,
    blink: 0, blinkT: 2.0, blinkPhase: -1, blinkDouble: false,
    mood: { smile: 0.25, awe: 0 }, smile: 0.25, awe: 0,
    breath: 0, lean: 0, reachYaw: 0, sway: 0,
    react: { kind: null, t: 0, dur: 1 }, rPitch: 0, rRoll: 0, hop: 0, bob: 0,
    wander: { next: 3 + Math.random() * 3, until: 0, off: new V3() }, sacc: { next: 0, y: 0, p: 0 }, lastWant: 0,
  };
  const G = { clasp: new V3(0.034, 1.205, 0.165), claspN: new V3(-1, 0.05, -0.25), chest: new V3(0.028, 1.215, 0.112), chestN: new V3(-0.25, -0.1, -1), mouth: new V3(-0.062, 1.318, 0.140), mouthN: new V3(0.25, 0.0, -1), mouthF: new V3(0.96, 0.24, -0.05) };
  const gTmp = new V3(), gTmpN = new V3();
  const tmpV = new V3(), tmpV2 = new V3(), tmpQ = new Q4(), tmpM = new M4(), tmpE = new THREE.Euler();
  const rootInv = new M4();

  function pose(dt) {
    const c = rig.cur, bp = rig.bindPos;
    const br = Math.sin(S.t * 1.55) * 0.5 + 0.5;
    const hp = S.headPitch + S.rPitch, hr = S.headRoll + S.rRoll;
    S.sway = Math.sin(S.t * 0.43) * 0.014 + Math.sin(S.t * 0.71 + 1.3) * 0.006;
    // spine chain FK
    const chain = [B.hips, B.spine, B.chest, B.neck1, B.neck2, B.head];
    const rots = [
      [S.lean * 0.25, (S.torsoYaw + S.reachYaw) * 0.25, S.sway * 0.4],
      [0.012 * br - 0.01 + S.lean * 0.40 + S.bob, (S.torsoYaw + S.reachYaw) * 0.35, S.sway * 0.3],
      [-0.022 * br + S.lean * 0.35 + S.bob, (S.torsoYaw + S.reachYaw) * 0.40, S.sway * 0.3],
      [hp * 0.22, S.headYaw * 0.22, hr * 0.2],
      [hp * 0.30, S.headYaw * 0.30, hr * 0.3],
      [hp * 0.48, S.headYaw * 0.48, hr * 0.5],
    ];
    let parent = null;
    for (let i = 0; i < chain.length; i++) {
      const b = chain[i];
      tmpE.set(rots[i][0], rots[i][1], rots[i][2], 'YXZ'); tmpQ.setFromEuler(tmpE);
      const off = parent === null ? tmpV.copy(bp[b]).setY(bp[b].y + S.hop) : tmpV.copy(bp[b]).sub(bp[chain[i - 1]]);
      tmpM.compose(off, tmpQ, b === B.head ? tmpV2.set(HEAD_SCALE, HEAD_SCALE, HEAD_SCALE) : tmpV2.set(1, 1, 1));
      if (parent === null) c[b].copy(tmpM); else c[b].multiplyMatrices(c[parent], tmpM);
      parent = b;
    }
    // everything else stays at bind for now, carried by the chest
    const chestDelta = tmpM.multiplyMatrices(c[B.chest], rig.bind[B.chest].clone().invert());
    void chestDelta;
    // arms (IK); the reach target is kept in world space and re-expressed in body space every frame
    let tb = null;
    if (reachOn) {
      tb = tmpV.copy(reachW).applyMatrix4(rootInv);
      const sx = tb.x >= 0 ? 0.14 : -0.14; const dx = tb.x - sx, dy = tb.y - 1.26, dz = tb.z + 0.01; const dist = Math.hypot(dx, dy, dz);
      const front = sstep(-0.05, 0.25, tb.z);
      S.lean = damp(S.lean, clamp((dist - 0.40) * 0.9, 0, 0.30) * front * sstep(1.5, 1.0, tb.y), 3.5, dt);
      S.reachYaw = damp(S.reachYaw, clamp(Math.atan2(tb.x, Math.max(tb.z, 0.15)) * 0.45, -0.5, 0.5) * sstep(0.35, 0.6, dist), 3.5, dt);
    } else { S.lean = damp(S.lean, 0, 3, dt); S.reachYaw = damp(S.reachYaw, 0, 3, dt); }
    const picked = armPoser.reach(tb); if (picked >= 0) lastArm = picked;
    armPoser.update(dt, S.t, br, S.sway);
    hairSim.step(dt, root.matrixWorld, rootInv, windW, S.t);
    rig.apply();
    hipGroup.matrix.multiplyMatrices(c[B.hips], hipBindInv); hipGroup.matrixWorldNeedsUpdate = true;
    clothU.uFlutter.value = skirtSpring.step(dt, root.matrixWorld, rootInv, clothU.uSwing.value);
    clothU.uTime.value = S.t;
    flowers.update(dt);
    hair.uniforms.uTime.value = S.t; hair.uniforms.uWindL.value.copy(windW).transformDirection(rootInv).multiplyScalar(Math.min(windW.length(), 3));
    clothU.uWindL.value.copy(hair.uniforms.uWindL.value);
    headGroup.matrix.multiplyMatrices(c[B.head], headBindInv); headGroup.matrixWorldNeedsUpdate = true;
  }

  function updateGaze(dt) {
    root.updateWorldMatrix(true, false);
    rootInv.copy(root.matrixWorld).invert();
    // target in body space
    let tgt = null;
    if (S.lookTarget) tgt = tmpV.copy(S.lookTarget).applyMatrix4(rootInv);
    else if (S.camera) {
      tgt = S.camera.getWorldPosition(tmpV).applyMatrix4(rootInv);
      // now and then her eyes wander off for a moment
      const W = S.wander;
      if (S.t > W.next) { W.until = S.t + 0.7 + Math.random() * 1.1; W.next = W.until + 3.5 + Math.random() * 5; const d0 = Math.max(tgt.length(), 0.5); W.off.set((Math.random() - 0.5) * 0.9 * d0, (Math.random() - 0.35) * 0.35 * d0, 0); }
      if (S.t < W.until) tgt.add(W.off);
    }
    if (S.t > S.sacc.next) { S.sacc.next = S.t + 0.5 + Math.random() * 1.2; S.sacc.y = (Math.random() - 0.5) * 0.03; S.sacc.p = (Math.random() - 0.5) * 0.02; }
    let wantYaw = 0, wantPitch = 0;
    if (tgt) {
      const hx = tgt.x - H[0], hy = tgt.y - (H[1] + E.y), hz = tgt.z - H[2];
      wantYaw = Math.atan2(hx, Math.max(hz, 0.05 * Math.abs(hx)));
      if (hz < 0) wantYaw = Math.sign(hx || 1) * (Math.PI - Math.abs(Math.atan2(hx, -hz)));
      wantPitch = -Math.atan2(hy, Math.hypot(hx, hz));
    }
    if (Math.abs(wantYaw - S.lastWant) > 0.45 && S.blinkPhase < 0) S.blinkT = 0;      // blink on big gaze shifts
    S.lastWant = wantYaw;
    const yawTotal = clamp(wantYaw, -2.2, 2.2), pitchTotal = clamp(wantPitch, -1.1, 0.7);
    // the eyes lead, the head follows most of the way, the torso takes what is beyond the neck's range
    const headYawT = clamp(yawTotal * 0.78, -1.25, 1.25), headPitchT = clamp(pitchTotal * 0.72, -0.75, 0.5);
    const torsoT = clamp((yawTotal - headYawT) * 0.9, -0.7, 0.7);
    S.headYaw = damp(S.headYaw, headYawT, 5.5, dt); S.headPitch = damp(S.headPitch, headPitchT, 5.5, dt);
    S.torsoYaw = damp(S.torsoYaw, torsoT, 3.0, dt);
    S.headRoll = damp(S.headRoll, -S.headYaw * 0.08 + Math.sin(S.t * 0.37) * 0.025, 3, dt);
    const ey = clamp(yawTotal - S.headYaw - S.torsoYaw + S.sacc.y, -0.5, 0.5), ep = clamp(pitchTotal - S.headPitch - S.rPitch * 0.6 + S.sacc.p, -0.38, 0.38);
    S.eyeYaw = damp(S.eyeYaw, ey, 18, dt); S.eyePitch = damp(S.eyePitch, ep, 18, dt);
    // vergence: each eye turns in towards a near target
    const dist = tgt ? Math.max(Math.hypot(tgt.x - H[0], tgt.y - H[1], tgt.z - H[2]), 0.25) : 5;
    const verg = Math.atan(E.x * HEAD_SCALE / dist) * 0.85;
    for (const e of eyes) {
      tmpE.set(S.eyePitch, S.eyeYaw - e.side * verg, 0, 'YXZ');
      e.mesh.quaternion.setFromEuler(tmpE);
      e.mat.userData.uniforms.uSock.value.setFromMatrix4(tmpM.makeRotationFromQuaternion(e.mesh.quaternion));
    }
  }

  function updateBlink(dt) {
    S.blinkT -= dt;
    if (S.blinkT <= 0 && S.blinkPhase < 0) { S.blinkPhase = 0; S.blinkDouble = Math.random() < 0.18; }
    if (S.blinkPhase >= 0) {
      S.blinkPhase += dt;
      const p = S.blinkPhase;
      const close = 0.075, hold = 0.03, open = 0.15;
      let b;
      if (p < close) b = sstep(0, close, p); else if (p < close + hold) b = 1; else b = 1 - sstep(close + hold, close + hold + open, p);
      S.blink = b;
      if (p > close + hold + open) {
        S.blinkPhase = -1;
        if (S.blinkDouble) { S.blinkDouble = false; S.blinkT = 0.12; } else S.blinkT = 2.2 + Math.random() * 3.6;
      }
    }
  }

  const api = {
    root, height: 1.58, _state: S, _face: face, _rig: rig, _eyes: eyes,
    update(dt, t) {
      dt = Math.min(dt, 0.1); S.t = t;
      updateBlink(dt);
      updateGaze(dt);
      S.smile = damp(S.smile, S.mood.smile, 4, dt); S.awe = damp(S.awe, S.mood.awe, 4, dt);
      // short reactions layered on the mood
      const R = S.react; let rk = 0;
      if (R.kind) { R.t += dt; const u = R.t / R.dur; if (u >= 1) R.kind = null; else rk = sstep(0, 0.16, u) * (1 - sstep(0.70, 1, u)); }
      const joy = R.kind === 'joy' ? rk : 0, won = R.kind === 'wonder' ? rk : 0, gig = R.kind === 'giggle' ? rk : 0;
      const smile = clamp(S.smile + joy * 0.9 + gig * 0.85 + won * 0.1, 0, 1.15), awe = clamp(S.awe + won * 0.9, 0, 1.1);
      S.rPitch = -0.16 * S.awe - 0.14 * won - 0.07 * joy + 0.05 * gig;
      S.rRoll = 0.11 * gig * Math.sin(R.t * 5.0) + 0.06 * joy * Math.sin(R.t * 7.0) + 0.05 * won;
      S.hop = joy * 0.018 * Math.abs(Math.sin(R.t * 8.5));
      S.bob = gig * 0.022 * Math.sin(R.t * 24.0);
      armPoser.gesture(0, G.clasp, G.claspN, joy); armPoser.gesture(1, gTmp.copy(G.clasp).setX(-G.clasp.x), gTmpN.copy(G.claspN).setX(-G.claspN.x), joy);
      if (won > 0) armPoser.gesture(0, G.chest, G.chestN, won);
      if (gig > 0) armPoser.gesture(1, G.mouth, G.mouthN, gig, G.mouthF);
      const wide = awe * 0.16 + clamp(-S.eyePitch * 0.25, 0, 0.08);
      const lidDown = clamp(S.eyePitch * 0.55, 0, 0.3);
      const bl = clamp(S.blink + (1 - S.blink) * (0.04 + lidDown + gig * 0.62 + joy * 0.07) - wide, -0.25, 1);
      face.uBlink.value.set(bl, bl);
      face.uSquint.value = smile * 0.55 + gig * 0.35 + joy * 0.38;
      face.uSmile.value = smile;
      face.uJaw.value = -0.012 + awe * 0.072 + smile * 0.010 + joy * 0.004 + gig * 0.006;   // joy / giggle are closed-lip smiles
      face.uPucker.value = awe * 0.7;
      face.uBrow.value.set(awe * 0.9 + smile * 0.15 + joy * 0.3, awe * 0.5 + gig * 0.2);
      teeth.position.y = -clamp(face.uJaw.value, 0, 0.1) * 0.048;
      teeth.visible = face.uJaw.value > 0.010;                 // closed lips: nothing may glint through the slit
      pose(dt);
    },
    setCamera(cam) { S.camera = cam; },
    lookAt(p) { S.lookTarget = p ? (S.lookTarget || new V3()).copy(p) : null; },
    reach(p) { if (p) { reachW.copy(p); reachOn = true; } else reachOn = false; },
    react(kind) { const d = { joy: 1.7, wonder: 1.9, giggle: 1.5 }[kind]; if (d) { S.react.kind = kind; S.react.t = 0; S.react.dur = d; } },
    setMood(m) { if (m.smile !== undefined) S.mood.smile = m.smile; if (m.awe !== undefined) S.mood.awe = m.awe; },
    getHeadPos(out) { return out.set(H[0], H[1], H[2]).applyMatrix4(headGroup.matrix).applyMatrix4(root.matrixWorld); },
    getHandPos(out) { return out.copy(armPoser.arms[lastArm].palm).applyMatrix4(root.matrixWorld); },
    setWind(v) { windW.copy(v); },
    addHairFlower(colorHex = 0xffb7d0) { return flowers.add(colorHex); },
    pick(raycaster) {
      const o = raycaster.ray.origin, d = raycaster.ray.direction;
      root.updateWorldMatrix(true, false); rootInv.copy(root.matrixWorld).invert();
      const lo = tmpV.copy(o).applyMatrix4(rootInv), ld = tmpV2.copy(d).transformDirection(rootInv);
      // capsule along the body axis
      const r = 0.34;
      for (let i = 0; i <= 8; i++) {
        const cy = 0.15 + (1.45 - 0.15) * i / 8;
        const ox = lo.x, oy = lo.y - cy, oz = lo.z;
        const bq = ox * ld.x + oy * ld.y + oz * ld.z; const cq = ox * ox + oy * oy + oz * oz - r * r;
        if (bq * bq - cq >= 0 && -bq + Math.sqrt(bq * bq - cq) > 0) return true;
      }
      return false;
    },
  };
  api.update(0.016, 0);
  return api;
}

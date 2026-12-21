// 姫: 顔・髪・体を組み立て、呼吸・まばたき・視線・頭の向き・腕のしぐさ・魔法の毛束を動かす
import { THREE } from './gl.js';
import { PRINCESS } from './world.js';
import { buildFace, buildLashesAndBrows } from './face.js';
import { buildHeadHair } from './hair.js';
import { buildBody, BODY } from './body.js';
import { buildRiver, DynLock, RIVER } from './lock.js';
import { rng, lerp, clamp, smooth, damp } from './util.js';

const PIV_H = new THREE.Vector3(0, -0.070, -0.010), PIV_N = new THREE.Vector3(0, -0.140, -0.028);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const HEAD_S = 1.12;   // 絵本の姫らしく、頭を少し大きめに
const tick = () => new Promise((r) => setTimeout(r, 0));

export async function buildPrincess(scene, q = 0.85) {
  const group = new THREE.Group(); group.position.copy(PRINCESS.pos); group.rotation.y = PRINCESS.yaw; group.name = 'princess';
  const bodyG = new THREE.Group(); bodyG.position.set(0, BODY.HY, 0); group.add(bodyG);
  scene.add(group);
  const face = buildFace(q); await tick();
  buildLashesAndBrows(face);
  const FU = face.FU;
  bodyG.add(face.mesh, face.headGroup);
  const hair = buildHeadHair(FU); bodyG.add(hair); await tick();
  const body = buildBody(FU); for (const m of body.meshes) bodyG.add(m);
  const river = buildRiver(FU); bodyG.add(river);
  group.updateMatrixWorld(true);
  // 魔法の毛束の根もと（床の上、流れる髪の先）
  const end = RIVER[RIVER.length - 1];
  const anchor = bodyG.localToWorld(V(end[0], end[1], end[2]));
  const lock = new DynLock(scene, FU, anchor);

  const R = rng(123);
  const st = {
    yaw: 0, pitch: 0, roll: 0, gx: 0, gy: 0, blink: 0, tBlink: 2.0, blinkN: 1, smile: 0.25, open: 0, brow: 0,
    armL: V(0.07, -0.515, 0.185), armR: V(-0.07, -0.525, 0.175), guide: 0, joy: 0, sacT: 0, sacX: 0, sacY: 0, surprise: 0,
  };
  const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _e = new THREE.Euler(), _v = V(0, 0, 0), _v2 = V(0, 0, 0), _q = new THREE.Quaternion(), _inv = new THREE.Matrix4();
  const headLocal = V(0, 0, 0.0);
  const P = {
    group, bodyG, face, FU, lock, st,
    extraCasters: [lock.mesh],
    headWorld(out) { return bodyG.localToWorld(out.set(0, -0.01, 0.02)); },
    faceWorld(out) { return out.set(0, -0.014, 0.078).applyMatrix4(face.headGroup.matrix).applyMatrix4(bodyG.matrixWorld); },   // 顔のまんなか（頭の向きこみ）
    update(time, dt, c) {
      // --- 呼吸
      FU.uBreath.value = 0.5 + 0.5 * Math.sin(time * 1.35) + 0.15 * Math.sin(time * 0.31);
      // --- まばたき（ときどき2回つづけて）
      st.tBlink -= dt;
      if (st.tBlink < 0) { st.blinkT = 0; st.tBlink = R.range(2.2, 5.5); st.blinkN = R() < 0.22 ? 2 : 1; }
      if (st.blinkT != null) {
        st.blinkT += dt; const T1 = 0.075, T2 = 0.13, per = T1 + T2 + 0.06; const k = st.blinkT % per, n = Math.floor(st.blinkT / per);
        st.blink = n >= st.blinkN ? 0 : k < T1 ? k / T1 : Math.max(0, 1 - (k - T1) / T2);
        if (n >= st.blinkN) st.blinkT = null;
      }
      // --- 気持ち
      const joy = c.mood || 0;
      st.joy = damp(st.joy, joy, 3.0, dt);
      st.surprise = damp(st.surprise, c.phase === 'shatter' ? 1 : 0, c.phase === 'shatter' ? 9 : 1.6, dt);
      const smileT = 0.22 + 0.62 * st.joy + 0.16 * (c.dawn || 0) + 0.05 * Math.sin(time * 0.4) - 0.2 * st.surprise;
      st.smile = damp(st.smile, clamp(smileT, 0, 1), 4, dt);
      st.open = damp(st.open, 0.75 * st.surprise + 0.22 * st.joy * (0.5 + 0.5 * Math.sin(time * 2.0)), 8, dt);
      st.brow = damp(st.brow, st.surprise + 0.5 * st.joy, 6, dt);
      // --- 見る先 → 頭の向きと目
      group.updateMatrixWorld();
      const hw = P.headWorld(_v);
      _inv.copy(bodyG.matrixWorld).invert();
      _v2.copy(c.look).applyMatrix4(_inv);       // 頭の座標での注視点
      const dx = _v2.x, dy = _v2.y + 0.0, dz = _v2.z;
      let yawT = Math.atan2(dx, Math.max(0.05, dz) + (dz < 0.05 ? 0 : 0)), pitT = Math.atan2(dy, Math.hypot(dx, dz));
      if (dz < 0.05) yawT = dx > 0 ? Math.PI * 0.5 + Math.atan2(-dz, Math.abs(dx)) * 0.6 : -Math.PI * 0.5 - Math.atan2(-dz, Math.abs(dx)) * 0.6;
      yawT = clamp(yawT, -1.5, 1.75); pitT = clamp(pitT, -0.75, 0.6);
      const hy = clamp(yawT * 0.58, -0.90, 0.98), hp = clamp(pitT * 0.60, -0.42, 0.34);
      st.yaw = damp(st.yaw, hy + 0.025 * Math.sin(time * 0.37), 3.2, dt);
      st.pitch = damp(st.pitch, hp + 0.02 * Math.sin(time * 0.53 + 1), 3.2, dt);
      st.roll = damp(st.roll, -0.10 * st.yaw * 0 + 0.07 * st.joy * Math.sin(time * 1.1) + 0.035 * Math.sin(time * 0.29) + 0.06 * hy, 2.5, dt);
      // 目は頭より先に動く。小さな視線のゆれも入れる
      st.sacT -= dt; if (st.sacT < 0) { st.sacT = R.range(0.5, 2.2); st.sacX = R.range(-0.03, 0.03); st.sacY = R.range(-0.02, 0.02); }
      const ex = clamp(yawT - st.yaw, -0.62, 0.62) + st.sacX, ey = clamp(pitT - st.pitch, -0.40, 0.40) + st.sacY;
      st.gx = damp(st.gx, ex, 16, dt); st.gy = damp(st.gy, ey, 16, dt);
      FU.uGaze.value.set(Math.sin(st.gx), Math.sin(st.gy), Math.cos(st.gx) * Math.cos(st.gy)).normalize();
      FU.uBlinkL.value = FU.uBlinkR.value = clamp(0.10 + 0.90 * st.blink + 0.08 * st.joy + 0.25 * Math.max(0, -st.gy) - 0.10 * st.surprise, 0, 1);
      FU.uSmile.value = st.smile; FU.uOpen.value = st.open; FU.uBrowUp.value = st.brow;
      // --- 首と頭の骨
      _e.set(-st.pitch * 0.4, st.yaw * 0.4, st.roll * 0.4, 'YXZ');
      _m1.makeTranslation(PIV_N.x, PIV_N.y, PIV_N.z).multiply(_m2.makeRotationFromEuler(_e)).multiply(_m3.makeTranslation(-PIV_N.x, -PIV_N.y, -PIV_N.z));
      FU.uNeckM.value.copy(_m1);
      _e.set(-st.pitch * 0.6, st.yaw * 0.6, st.roll * 0.6, 'YXZ');
      _m1.multiply(_m2.makeTranslation(PIV_H.x, PIV_H.y, PIV_H.z)).multiply(_m3.makeRotationFromEuler(_e)).multiply(_m2.makeScale(HEAD_S, HEAD_S, HEAD_S)).multiply(_m2.makeTranslation(-PIV_H.x, -PIV_H.y, -PIV_H.z));
      FU.uHeadM.value.copy(_m1);
      face.headGroup.matrix.copy(_m1); face.headGroup.matrixWorldNeedsUpdate = true;
      // --- 腕: ひざの上 / 髪をみちびく（左手を毛先へ） / よろこび（胸の前で手を合わせる）
      const guideT = (c.lockMode === 'reach' || c.lockMode === 'carry' || c.lockMode === 'trace') ? 1 : 0;
      st.guide = damp(st.guide, guideT * (1 - st.joy), 2.6, dt);
      const br = 0.004 * Math.sin(time * 1.35);
      // 毛先の方向へ手をのばす（体の座標で）
      _v2.copy(lock.tip).applyMatrix4(_inv);
      const S = body.arms[0].S;
      _v.subVectors(_v2, S); const dl = _v.length() || 1; _v.multiplyScalar(1 / dl);
      _v.x = Math.max(_v.x, 0.25); _v.z = Math.max(_v.z, 0.05); _v.y = clamp(_v.y, -0.55, 0.45); _v.normalize();
      const gW = _v2.copy(S).addScaledVector(_v, 0.40); gW.y += 0.02 * Math.sin(time * 1.9); gW.x += 0.015 * Math.sin(time * 1.3);
      const restL = _v.set(0.060, -0.515 + br, 0.190), joyL = V(0.030, -0.335 + br, 0.150);
      const tL = restL.clone().lerp(gW, st.guide).lerp(joyL, st.joy);
      st.armL.lerp(tL, 1 - Math.exp(-dt * 5));
      const restR = V(-0.045, -0.528 + br, 0.200), joyR = V(-0.030, -0.340 + br, 0.150), watchR = V(-0.02, -0.40, 0.16);
      const tR = restR.lerp(watchR, st.guide * 0.6).lerp(joyR, st.joy);
      st.armR.lerp(tR, 1 - Math.exp(-dt * 5));
      // 手首の向き: ひざの上では手のひらを下に、のばすときは手のひらを上にひらく
      _e.set(lerp(-0.2, -0.5, st.guide), lerp(1.25, -0.4, st.guide) - 0.6 * st.joy, lerp(0.35, 0.0, st.guide), 'YXZ'); _q.setFromEuler(_e);
      body.solveArm(body.arms[0], st.armL, _v.set(0.75, -0.45 - 0.3 * st.guide, -0.5), _q);
      _e.set(-0.2, -1.25 + 0.6 * st.joy, -0.35, 'YXZ'); _q.setFromEuler(_e);
      body.solveArm(body.arms[1], st.armR, _v.set(-0.75, -0.45, -0.5), _q);
      // --- 魔法の毛束
      lock.update(time, dt, c.tip, c.lockMode === 'carry' ? 1 : 0, c.glow || 0);
      void hw; void headLocal;
    },
  };
  return P;
}

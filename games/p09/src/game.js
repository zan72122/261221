// 場面の組み立てと進行:
//  しずか（とかした髪が床の川）→ もつれ風（葉っぱが舞い、髪が毛玉に）→ くしで結び目をほどく（小鳥・どんぐり・リボンが出てきて、色の糸を三つ編みへ）
//  → 7割ほどけると毛先が窓の外へ流れ落ち、塔の壁を伝って草原へ（触れた草がほどけて花が咲く）→ 部屋へもどる → また風が来る（くり返し）
import { THREE, G, smooth01, lerp } from './gl.js';
import { buildRoom, ROOM } from './room.js';
import { buildSky } from './sky.js';
import { buildPrincess } from './princess/princess.js';
import { headPoint } from './princess/rig.js';
import { Life } from './princess/life.js';
import { Locks, NL } from './locks.js';
import { buildComb, buildKnots } from './comb.js';
import { Sparkles, WindMotes } from './fx.js';
import { Item, THREAD_COLORS } from './items.js';
import { Meadow } from './meadow.js';
import { MAX_THREADS } from './braid.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const dampV = (v, t, k, dt) => v.lerp(t, 1 - Math.exp(-k * dt));
const SAVE_KEY = 'p09_v1';
const NEED = 21, TOTAL = 30, MAX_ACTIVE = 5, IDLE_AUTO = 6.5;
const ITEM_AT = { 5: 'bird', 12: 'acorn', 18: 'ribbon' };
const GOLD = [1.0, 0.82, 0.45];

// カメラの構図
const CAM = {
  play: { pos: [-0.58, 1.28, 2.08], tgt: [0.44, 0.66, 0.08], fov: 36 },
  winIn: { pos: [-0.95, 1.30, 1.10], tgt: [0.60, 0.95, -0.10], fov: 36 },
  outA: { pos: [2.60, 1.62, 0.32], tgt: [0.95, 1.18, -0.10], fov: 36 },
  outB: { pos: [8.6, 2.3, 1.9], tgt: [2.2, -1.0, 0.6], fov: 50 },
};

function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s && s.v === 1) return s; } catch (e) { /* 保存なし */ }
  return { v: 1, cycles: 0, threads: [], blooms: [] };
}
const newOut = () => ({ p: new THREE.Vector3(), t: new THREE.Vector3(), u: new THREE.Vector3(), s: new THREE.Vector3() });

export class Game {
  constructor({ renderer, post, shadow, qs, dev }) {
    this.r = renderer; this.post = post; this.shadow = shadow; this.qs = qs; this.dev = dev;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 4 / 3, 0.03, 900);
    this.t = 0; this.devRun = !dev;
    this.ptr = { down: false, ndc: new THREE.Vector2(), downT: 0, fresh: false, id: -1 };
    this.idle = 0;
    this.ray = new THREE.Raycaster();
    this.tmp = Array.from({ length: 8 }, () => new THREE.Vector3());
    this.po = newOut(); this.po2 = newOut();
    this.CAMS = CAM;
  }
  async init() {
    const S = this.scene;
    this.save = this.qs.has('fresh') ? { v: 1, cycles: 0, threads: [], blooms: [] } : loadSave();
    this.sky = buildSky(); S.add(this.sky.group);
    this.room = buildRoom(); S.add(this.room.group);
    this.meadow = new Meadow(); S.add(this.meadow.group);
    this.princess = await buildPrincess({ base: './', quality: +(this.qs.get('hq') || 1) });
    const P = this.princess;
    P.root.position.set(0.28, 0.46 + 0.62, -0.12);
    P.root.rotation.y = -0.22;
    S.add(P.root);
    this.life = new Life(P);
    P.root.updateMatrixWorld();
    this.locks = new Locks(P); S.add(this.locks.mesh);
    const bq = this.qs.get('B'); if (bq) { const v = bq.split(',').map(Number); this.locks.B.set(v[0], 0, v[1]); }
    this.locks.buildPaths(this.meadowAngle());
    this.meadow.mapPath(this.locks.winPath, this.locks.groundS);
    this.meadow.load(this.save.blooms, 0);
    // くし・結び目・きらめき・風
    this.comb = buildComb(); S.add(this.comb.group); this.comb.group.scale.setScalar(1.8); this.comb.group.visible = false;
    this.combPos = new THREE.Vector3(); this.combQ = new THREE.Quaternion(); this.combVel = new THREE.Vector3();
    this.knots = buildKnots(8); S.add(this.knots.mesh);
    this.kn = Array.from({ length: this.knots.max }, () => ({ on: false, dir: new THREE.Vector3(), prog: 0, pop: -1, born: 0 }));
    this.spark = new Sparkles(360); S.add(this.spark.mesh);
    this.motes = new WindMotes(90); S.add(this.motes.mesh);
    this.motes.mat.uniforms.uWin.value.copy(ROOM.winCenter);
    this.motes.mat.uniforms.uC.value.set(this.locks.B.x - 0.3, 0.25, this.locks.B.z - 0.2);
    // 出てきたもの（部屋に残る）
    this.items = [];
    // 三つ編みの糸（保存から）
    this.save.threads.slice(-MAX_THREADS).forEach((c, j) => P.braid.setThread(j, c, 1.6));
    this.threadAnim = [];
    // 光
    G.uSunDir.value.set(0.80, 0.48, -0.36).normalize();
    this.sunBase = new THREE.Color(3.6, 3.0, 2.2);
    G.uSunCol.value.copy(this.sunBase);
    G.uKeyDir.value.set(-0.55, 0.35, 0.76).normalize();
    G.uKeyCol.value.setRGB(0.62, 0.56, 0.50);
    G.uAmbSky.value.setRGB(0.26, 0.27, 0.30); G.uAmbGnd.value.setRGB(0.22, 0.15, 0.10); G.uAmbWin.value.setRGB(0.10, 0.12, 0.15);
    G.uBouncePos.value.set(-0.2, 0.05, 0.6); G.uBounceCol.value.setRGB(0.55, 0.36, 0.20);
    this.shadow.fit(new THREE.Vector3(0.1, 0.8, -0.05), 1.7, 12);
    // カメラ
    this.cam = { pos: new THREE.Vector3(...CAM.play.pos), tgt: new THREE.Vector3(...CAM.play.tgt), fov: CAM.play.fov };
    this.camGoal = 'play'; this.camK = 2;
    // 状態
    this.comb01 = 1; this.tangle = 0; this.windAmt = 0; this.sunMul = 1;
    this.glossBase = Math.min(0.72, 0.18 + 0.13 * this.save.cycles);
    G.uGloss.value = this.glossBase;
    this.phase = 'calm'; this.pt = 0; this.flags = {}; this.calmDur = 4.2;
    this.pops = 0; this.spawned = 0; this.nextSpawn = 0; this.auto = false; this.autoTarget = -1;
    this.lookHold = 0; this.lookPt = new THREE.Vector3(); this.seat = 'stool';
    this.armHold = { L: 0, R: 0 };
    this.combOut = 0;
    // 開発用
    const st = this.qs.get('lam'); if (st !== null) { this.locks.lam.fill(+st); this.locks.lamT.fill(+st); }
    this.bindInput();
  }
  meadowAngle() { return [1.0, -0.95, 0.6, -0.55, 1.2, -1.15, 0.3][this.save.cycles % 7]; }
  // ---------- 入力（タップとドラッグだけ） ----------
  bindInput() {
    const el = this.r.domElement;
    el.style.touchAction = 'none';
    const setN = (e) => { this.ptr.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1); };
    el.addEventListener('pointerdown', (e) => {
      if (this.ptr.down) return;
      setN(e); this.ptr.down = true; this.ptr.fresh = true; this.ptr.downT = this.t; this.idle = 0; this.ptr.id = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* なし */ }
    });
    el.addEventListener('pointermove', (e) => { if (this.ptr.down && e.pointerId !== this.ptr.id) return; setN(e); if (this.ptr.down) this.idle = 0; });
    const up = (e) => { if (e.pointerId !== this.ptr.id) return; this.ptr.down = false; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  // 画面の点 → 毛玉の表面（当たらないときは毛玉の中心をとおる面）
  pick(out) {
    this.ray.setFromCamera(this.ptr.ndc, this.camera);
    const c = this.locks.ballCenter(this.tmp[0]).clone();
    const R = Math.max(this.locks.R, 0.08) * 1.08 + 0.03;
    if (this.ray.ray.intersectSphere(new THREE.Sphere(c, R), out)) return true;
    const n = this.tmp[1].subVectors(this.camera.position, c).normalize();
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, c);
    if (!this.ray.ray.intersectPlane(pl, out)) out.copy(c);
    // 毛玉のふちへ寄せる（少し外れても、くしは毛玉をなでる）
    const d = out.distanceTo(c);
    if (d < R * 1.9) { const dir = this.tmp[1].subVectors(out, c).normalize(); out.copy(c).addScaledVector(dir, R); return true; }
    return false;
  }
  hitPrincess() {
    this.ray.setFromCamera(this.ptr.ndc, this.camera);
    const P = this.princess, h = this.tmp[2].set(0, 0.0, 0.0); headPoint(h); P.root.localToWorld(h);
    if (this.ray.ray.distanceSqToPoint(h) < 0.13 * 0.13) return 'head';
    const b = this.tmp[3].set(0, -0.36, 0.03).applyMatrix4(P.RIG.uMChest.value); P.root.localToWorld(b);
    if (this.ray.ray.distanceSqToPoint(b) < 0.16 * 0.16) return 'body';
    return null;
  }
  // ---------- 進行 ----------
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  go(phase) { this.phase = phase; this.pt = 0; this.flags = {}; }
  update(dt) {
    this.t += dt; this.pt += dt; this.idle += dt; G.uTime.value = this.t;
    const t = this.t, P = this.princess, L = this.locks, life = this.life;
    const ptr = this.ptr, fresh = ptr.fresh; ptr.fresh = false;
    const F = this.flags;
    // 姫をタップ → 照れてほっぺに手、にっこり
    let tappedPrincess = false;
    if (fresh && this.phase !== 'flow') {
      const hp = this.hitPrincess();
      if (hp) {
        tappedPrincess = true;
        life.feel('joy', 1.8); P.body.pose('R', 'cheek', 4); this.armHold.R = 1.8;
        const h = this.tmp[4].set(0.03, -0.03, 0.06); headPoint(h); P.root.localToWorld(h);
        this.spark.emit(h, 14, t, { color: [1.0, 0.6, 0.8], spread: 0.12, speed: 0.15, up: 0.1, size: 0.006 });
        ptr.down = false;
      }
    }
    // ---- 段階ごと ----
    if (this.phase === 'calm') {
      this.comb01 = damp(this.comb01, 1, 1.5, dt); this.tangle = damp(this.tangle, 0, 1.5, dt);
      this.windAmt = damp(this.windAmt, 0, 1.5, dt);
      this.motes.mat.uniforms.uAmt.value = damp(this.motes.mat.uniforms.uAmt.value, 0, 2, dt);
      // ときどき窓の外を見る
      if (this.lookHold <= 0 && Math.sin(t * 0.21) > 0.93) this.lookAt(this.tmp[5].copy(ROOM.winCenter).add(this.tmp[6].set(1.5, -0.6, 0.2)), 2.2, 0.9);
      if (this.pt > this.calmDur || (fresh && !tappedPrincess && this.pt > 3 && this.save.cycles > 0)) this.go('wind');
    } else if (this.phase === 'wind') {
      if (!F.start) {
        F.start = true; this.motes.mat.uniforms.uT0.value = t; life.feel('surprise', 2.4); this.lookAt(ROOM.winCenter, 2.0, 1.0);
        P.body.pose('L', 'chest', 3); P.body.pose('R', 'chest', 3); this.armHold.L = this.armHold.R = 2.6;
      }
      this.motes.mat.uniforms.uAmt.value = damp(this.motes.mat.uniforms.uAmt.value, this.pt < 6.5 ? 1 : 0, 2, dt);
      this.windAmt = damp(this.windAmt, this.pt < 5.5 ? 1 : 0, 1.6, dt);
      // 外に出ていた髪をまず部屋へもどす
      if (L.flowT1 > 0) L.flowT1 = Math.max(0, L.flowT1 - dt * L.flowRhoMax / 3.2);
      else if (!F.tangled && this.pt > 0.8) {
        F.tangled = true; L.setTangled(true);
        if (this.save.cycles > 0) this.meadow.tangleAgain();
        // 次の周回の草原の向き
        L.buildPaths(this.meadowAngle()); this.meadow.mapPath(L.winPath, L.groundS);
      }
      this.comb01 = damp(this.comb01, 0, 1.2, dt); this.tangle = damp(this.tangle, F.tangled ? 1 : 0, 1.2, dt);
      if (!F.lookBall && this.pt > 2.4) { F.lookBall = true; this.lookAt(L.ballCenter(this.tmp[5]), 2.5, 1.0); }
      if (F.tangled && this.pt > 6.0 && L.remaining() > 0.97) this.go('play');
    } else if (this.phase === 'play') {
      this.motes.mat.uniforms.uAmt.value = damp(this.motes.mat.uniforms.uAmt.value, 0, 1.2, dt);
      this.windAmt = damp(this.windAmt, 0, 1.5, dt);
      this.updatePlay(dt, fresh && !tappedPrincess);
    } else if (this.phase === 'flow') {
      this.updateFlow(dt);
    }
    if (this.phase !== 'flow') this.post.fade = Math.max(0, this.post.fade - dt * 2.2);
    // ---- 姫 ----
    if (this.lookHold > 0) { this.lookHold -= dt; dampV(life.look, this.lookPt, 4, dt); }
    else {
      // ふだんはカメラ（見ている人）を見る。ときどきよそ見
      const c = this.tmp[6].copy(this.camera.position);
      if (Math.sin(t * 0.33 + 1.3) > 0.8) c.add(this.tmp[7].set(0.4, -0.3, 0.2));
      dampV(life.look, c, 3, dt); life.lookW = damp(life.lookW, 1, 2, dt);
    }
    for (const s of ['L', 'R']) { if (this.armHold[s] > 0) { this.armHold[s] -= dt; if (this.armHold[s] <= 0) P.body.pose(s, this.restPose(s), 2.2); } }
    life.update(dt);
    P.body.update(dt, t);
    // 頭の髪のツヤ・はね毛、長い髪のそろい具合（とかすほど天使の輪がそろう。周回ごとに下地が上がる）
    const gl = Math.min(1, this.glossBase + this.comb01 * (1 - this.glossBase) * 0.75);
    G.uGloss.value = damp(G.uGloss.value, gl, 2, dt);
    P.hair.update(t, { order: lerp(0.32, 0.80 + 0.15 * this.glossBase, this.comb01), frizz: this.tangle * (1 - this.comb01) });
    L.mat.uniforms.uLockOrder.value = 0.30 + 0.62 * G.uGloss.value;
    L.mat.uniforms.uMess.value = 0.35 * this.tangle * (1 - this.comb01);
    // 風
    const wa = this.windAmt;
    G.uWind.value.set((-0.8 + 0.3 * Math.sin(t * 1.7)) * wa, 0.25 * wa * Math.sin(t * 2.3), (0.4 * Math.sin(t * 1.1)) * wa, wa);
    L.wind = wa * 0.8;
    L.update(dt, t);
    this.updateItems(dt);
    this.updateThreads(dt);
    // 光: 雲がときどき太陽をかくす。風のときは少し暗い
    const cloud = smooth01(0.55, 0.95, Math.sin(t * 0.045) * Math.sin(t * 0.031 + 1.3) * 0.5 + 0.5);
    this.sunMul = damp(this.sunMul, (1 - 0.22 * cloud) * (1 - 0.25 * wa), 1.5, dt);
    G.uSunCol.value.copy(this.sunBase).multiplyScalar(this.sunMul);
    G.uSunDir.value.set(0.80 + 0.03 * Math.sin(t * 0.02), 0.48 + 0.02 * Math.sin(t * 0.027), -0.36).normalize();
    // 外は明るいので露出を下げ、窓の中の姫を照らす光を強める
    const outside = this.phase === 'flow' && this.flags.out && !this.flags.back;
    const expT = outside ? (this.flags.crane ? 0.56 : 0.41) : 1.0;
    this.post.exposure = Math.abs(expT - this.post.exposure) > 0.3 ? expT : damp(this.post.exposure, expT, 0.8, dt);
    G.uKeyCol.value.setRGB(0.62, 0.56, 0.50).multiplyScalar(outside ? 0.9 : 1.0);
    this.updateCamera(dt);
  }
  restPose(s) { if (this.phase === 'flow') return this.seat === 'window' ? 'sillFront' : s === 'L' ? 'sill' : 'lap'; if (this.phase === 'play' && this.auto && s === 'L') return 'reach'; return 'lap'; }
  lookAt(p, hold, w = 1) { this.lookPt.copy(p); this.lookHold = hold; this.life.lookW = w; }
  // ---------- くしで結び目をほどく ----------
  updatePlay(dt, fresh) {
    const t = this.t, L = this.locks, P = this.princess, life = this.life, F = this.flags;
    const ptr = this.ptr;
    if (!F.start) {
      F.start = true; this.pops = 0; this.spawned = 0; this.nextSpawn = 0.4;
      this.comb.group.visible = true; this.comb.group.scale.setScalar(1.8);
      L.ballCenter(this.combPos).add(this.tmp[0].set(0, 0.5, 0));
      this.spark.emit(this.combPos, 30, t, { color: GOLD, spread: 0.2, speed: 0.4, size: 0.008 });
      life.feel('happy', 2.0); this.lookAt(this.combPos, 1.8, 0.9);
      this.idle = 0;
    }
    // 結び目を出す
    const active = this.kn.filter((k) => k.on && k.pop < 0).length;
    this.nextSpawn -= dt;
    if (this.nextSpawn <= 0 && active < MAX_ACTIVE && this.spawned < TOTAL) { this.spawnKnot(); this.nextSpawn = 0.35 + Math.random() * 0.3; }
    // くしの動き
    const c = L.ballCenter(this.tmp[0]).clone();
    const toCam = this.tmp[1].subVectors(this.camera.position, c).normalize().clone();
    const goal = this.tmp[2], nrm = this.tmp[3];
    let onBall = false;
    this.auto = this.idle > IDLE_AUTO && !ptr.down;
    if (ptr.down) {
      onBall = this.pick(goal);
      nrm.subVectors(goal, c).normalize();
      goal.addScaledVector(nrm, 0.035);
      if (F.reach) { F.reach = false; P.body.pose('L', 'lap', 2); }
    } else if (this.auto) {
      // ひとりでに: いちばん近い結び目へ行って、くるくるなでる（姫が手をかざす）
      const cur = this.kn[this.autoTarget];
      if (!cur || !cur.on || cur.pop >= 0) {
        let best = -1, bd = 1e9;
        this.kn.forEach((k, i) => { if (k.on && k.pop < 0) { const d = this.knotPos(k, this.tmp[4]).distanceTo(this.combPos); if (d < bd) { bd = d; best = i; } } });
        this.autoTarget = best;
      }
      if (!F.reach) { F.reach = true; P.body.pose('L', 'reach', 2); life.feel('focus', 2.5); }
      if (this.autoTarget >= 0) {
        const k = this.kn[this.autoTarget];
        this.knotPos(k, goal);
        const tx = this.tmp[5].crossVectors(k.dir, toCam).normalize();
        goal.addScaledVector(tx, Math.sin(t * 5.5) * 0.05).addScaledVector(k.dir, 0.04 + 0.015 * Math.cos(t * 5.5));
        nrm.copy(k.dir); onBall = true;
        this.lookAt(goal, 0.5, 0.9);
      } else { goal.copy(c).addScaledVector(toCam, L.R + 0.12).add(this.tmp[5].set(0, 0.25, 0)); nrm.copy(toCam); }
    } else {
      // まっている: 毛玉の上でふわふわ
      const R = Math.max(L.R, 0.1);
      goal.copy(c).addScaledVector(toCam, R * 0.6 + 0.10).add(this.tmp[5].set(0, R + 0.12 + Math.sin(t * 2.1) * 0.02, 0));
      nrm.set(0, 1, 0).addScaledVector(toCam, 0.3).normalize();
      if (F.reach) { F.reach = false; P.body.pose('L', 'lap', 2); }
    }
    const prev = this.tmp[6].copy(this.combPos);
    dampV(this.combPos, goal, ptr.down ? 22 : this.auto ? 5 : 3, dt);
    const mv = prev.distanceTo(this.combPos);
    this.combVel.subVectors(this.combPos, prev).divideScalar(Math.max(dt, 1e-3));
    this.orientComb(nrm, toCam, dt);
    this.comb.mat.uniforms.uGlow.value = damp(this.comb.mat.uniforms.uGlow.value, onBall ? 0.6 : 0.15 + 0.1 * Math.sin(t * 3), 6, dt);
    // 結び目に効かせる
    let near = -1, nd = 1e9;
    this.kn.forEach((k, i) => {
      if (!k.on || k.pop >= 0) return;
      const kp = this.knotPos(k, this.tmp[4]);
      const d = kp.distanceTo(this.combPos);
      if (d < nd) { nd = d; near = i; }
      const hitR = 0.16;
      if ((ptr.down || this.auto) && d < hitR) {
        k.prog += (this.auto ? dt * 0.55 : mv * 7.0 + dt * 0.35) * (1 - (d / hitR) * 0.5);
        if (fresh && ptr.down) k.prog += 0.5;
        if (Math.random() < 0.25) this.spark.emit(kp, 1, t, { color: GOLD, spread: 0.05, speed: 0.2, size: 0.004, life: 0.6 });
      }
      if (k.prog >= 1) this.popKnot(i);
    });
    this.knots.mesh.material.uniforms.uHi.value = this.auto ? this.autoTarget : near;
    // なでるだけでも少しずつほどける（毛のきらめきの尾）
    if ((ptr.down && onBall) || this.auto) {
      this.strokeAcc = (this.strokeAcc || 0) + mv;
      if (Math.random() < Math.min(1, mv * 40)) this.spark.emit(this.combPos, 1, t, { color: GOLD, spread: 0.06, speed: 0.1, size: 0.004, life: 0.8, up: 0.05 });
      if (this.strokeAcc > 0.6) { this.strokeAcc = 0; const i = this.leastLock(); L.lamT[i] = Math.min(1, L.lamT[i] + 0.03); }
      if (ptr.down) this.lookAt(this.combPos, 0.6, 0.85);
    }
    this.comb01 = damp(this.comb01, Math.min(1, this.pops / NEED), 3, dt);
    if (this.pops >= NEED) this.go('flow');
  }
  knotPos(k, out) { return this.locks.ballSurface(k.dir, out).addScaledVector(k.dir, 0.006); }
  spawnKnot() {
    const i = this.kn.findIndex((k) => !k.on); if (i < 0) return;
    const L = this.locks, c = L.ballCenter(this.tmp[0]);
    const toCam = this.tmp[1].subVectors(this.camera.position, c).normalize();
    const d = this.tmp[2];
    for (let tries = 0; tries < 30; tries++) {
      d.set(Math.random() - 0.5, Math.random() - 0.35, Math.random() - 0.5).normalize().addScaledVector(toCam, 0.9).normalize();
      if (d.dot(toCam) < 0.35 || d.y < -0.2) continue;
      if (this.kn.some((k) => k.on && k.pop < 0 && k.dir.dot(d) > 0.86)) continue;
      break;
    }
    const k = this.kn[i]; k.on = true; k.dir.copy(d); k.prog = 0; k.pop = -1; k.born = this.t; this.spawned++;
  }
  popKnot(i) {
    const k = this.kn[i], t = this.t, L = this.locks;
    k.pop = t; this.pops++;
    const kp = this.knotPos(k, this.tmp[4]).clone();
    this.spark.emit(kp, 26, t, { color: GOLD, spread: 0.12, speed: 0.55, size: 0.007, up: 0.35 });
    // 毛束がほどけて毛先が流れる
    for (let n = 0; n < 3; n++) { const j = this.leastLock(); L.lamT[j] = Math.min(1, L.lamT[j] + 0.32); }
    this.life.feel('happy', 1.4); this.lookAt(kp, 1.0, 0.9);
    // 中から出てくるもの
    const kind = ITEM_AT[this.pops];
    if (kind) this.emergeItem(kind, kp, k.dir.clone());
  }
  leastLock() { const L = this.locks; let b = 0, bv = 9; for (let i = 0; i < NL; i++) { const v = L.lamT[i] + Math.random() * 0.15; if (v < bv) { bv = v; b = i; } } return b; }
  // ---------- 小鳥・どんぐり・リボンと糸 ----------
  emergeItem(kind, p, n) {
    const same = this.items.filter((it) => it.kind === kind);
    let it;
    if (same.length >= 3) { it = same[0]; this.items.splice(this.items.indexOf(it), 1); } else { it = new Item(kind); this.scene.add(it.group); }
    const nb = this.items.filter((x) => x.kind === kind).length;
    this.items.push(it);
    const wc = ROOM.winCenter;
    let rest;
    if (kind === 'bird') rest = new THREE.Vector3(wc.x - 0.16, ROOM.sill + 0.064, wc.z + 0.30 - nb * 0.2);
    else if (kind === 'acorn') rest = new THREE.Vector3(0.56 + nb * 0.09, 0.052, 0.30 - nb * 0.10);
    else if (nb === 0) rest = this.braidEnd(new THREE.Vector3());
    else rest = new THREE.Vector3(wc.x - 0.2, ROOM.sill + 0.02, wc.z - 0.25 + nb * 0.1);
    it.follow = kind === 'ribbon' && nb === 0;
    it.emerge(p, n, rest, kind === 'ribbon' ? null : this.camera.position);
    it.onRest = (item) => this.launchThread(item);
    this.life.feel('surprise', 0.8);
  }
  braidEnd(out) { const P = this.princess; out.copy(P.braid.endSkin).applyMatrix4(P.RIG.uMChest.value); return P.root.localToWorld(out); }
  braidMid(out) { const P = this.princess; out.copy(P.braid.midSkin).applyMatrix4(P.RIG.uMChest.value); return P.root.localToWorld(out); }
  updateItems(dt) {
    for (const it of this.items) {
      if (it.follow && it.state !== 'emerge' && it.state !== 'hidden') {
        const e = this.braidEnd(this.tmp[0]);
        if (it.state === 'travel') it.to.copy(e);
        else if (it.state === 'rest') { it.group.position.copy(e).add(this.tmp[1].set(0, -0.004, 0.010)); it.group.rotation.set(0, this.princess.root.rotation.y, Math.sin(this.t * 1.3) * 0.1); }
      }
      it.update(dt, this.t);
    }
  }
  launchThread(item) {
    const col = THREAD_COLORS[item.kind];
    const j = this.save.threads.length % MAX_THREADS;
    if (this.save.threads.length >= MAX_THREADS) this.save.threads.shift();
    this.save.threads.push(col);
    this.threadAnim.push({ j, col, t: 0, from: item.group.position.clone(), pos: item.group.position.clone() });
    this.princess.braid.setThread(j, col, 0);
    this.persist();
  }
  updateThreads(dt) {
    const P = this.princess, br = P.braid;
    for (const a of this.threadAnim) {
      const fly = 1.3, was = a.t;
      a.t += dt;
      if (a.t < fly) {
        const k = smooth01(0, 1, a.t / fly), to = this.braidMid(this.tmp[0]);
        a.pos.lerpVectors(a.from, to, k); a.pos.y += Math.sin(k * Math.PI) * 0.25;
        this.spark.emit(a.pos, 2, this.t, { color: a.col, spread: 0.02, speed: 0.05, size: 0.005, life: 0.7, up: 0 });
      } else {
        if (was < fly) { this.life.feel('joy', 2.4); P.body.pose('R', 'braid', 3); this.armHold.R = 3.2; this.lookAt(this.braidMid(this.tmp[2]), 2.6, 0.7); }
        br.reveal[a.j] = Math.min(1.6, (a.t - fly) / 2.4);
        if (Math.random() < 0.3 && br.reveal[a.j] < 1) { const e = this.braidPoint(br.reveal[a.j], this.tmp[1]); this.spark.emit(e, 1, this.t, { color: a.col, spread: 0.02, speed: 0.05, size: 0.004, life: 0.5, up: 0 }); }
      }
    }
    this.threadAnim = this.threadAnim.filter((a) => a.t < 1.3 + 2.4 * 1.6);
  }
  braidPoint(u, out) {
    const P = this.princess, br = P.braid, o = this.po;
    br.path.eval(u * br.path.length, o); out.copy(o.p); headPoint(out); return P.root.localToWorld(out);
  }
  // ---------- 毛先が窓の外へ ----------
  updateFlow(dt) {
    const t = this.t, L = this.locks, P = this.princess, life = this.life, F = this.flags, pt = this.pt;
    if (!F.start) {
      F.start = true;
      this.kn.forEach((k) => { if (k.on && k.pop < 0) { k.pop = t; this.spark.emit(this.knotPos(k, this.tmp[0]), 18, t, { color: GOLD, spread: 0.1, speed: 0.6, size: 0.007, up: 0.4 }); } });
      L.setTangled(false);
      life.feel('joy', 3); this.lookAt(ROOM.winCenter, 3.0, 1.0);
      this.spark.emit(this.combPos, 40, t, { color: GOLD, spread: 0.25, speed: 0.7, size: 0.008, up: 0.4 });
      this.combOut = 1;
      this.camGoal = 'winIn'; this.camK = 1.2;
    }
    if (this.combOut > 0) { this.combOut = Math.max(0, this.combOut - dt * 2.5); this.comb.group.scale.setScalar(1.8 * this.combOut); if (this.combOut === 0) this.comb.group.visible = false; }
    this.comb01 = damp(this.comb01, 1, 2, dt);
    // 姫は窓のほうを向く
    life.chestTarget.yaw = damp(life.chestTarget.yaw, this.seat === 'window' ? 0 : 0.42, 1.5, dt);
    if (!F.arm && pt > 0.6) { F.arm = true; P.body.pose('L', 'sill', 1.8); }
    // 髪が床から浮いて窓へ
    if (pt > 0.5) L.flowT1 = Math.min(L.flowRhoMax, L.flowT1 + dt * L.flowRhoMax / 9.0);
    // 外へ
    const cut1 = 3.0, cut2 = 16.5;
    if (pt > cut1 - 0.45 && pt < cut1 + 0.45) this.post.fade = 1 - Math.abs(pt - cut1) / 0.45;
    else if (pt > cut2 - 0.45 && pt < cut2 + 0.45) this.post.fade = 1 - Math.abs(pt - cut2) / 0.45;
    else this.post.fade = 0;
    if (!F.out && pt > cut1) {
      F.out = true; this.snapCam('outA'); this.camGoal = 'outA'; this.camK = 0.5; this.shadow.fit(new THREE.Vector3(1.0, 0.6, -0.1), 1.6, 12);
      this.seatAt('window'); P.body.pose('L', 'sillFront', 3); P.body.pose('R', 'sillFront', 3); this.armHold.L = this.armHold.R = 0;
    }
    if (F.out && !F.crane && pt > 7.0) { F.crane = true; this.camGoal = 'outB'; this.camK = 0.35; }
    if (F.out && !F.back) {
      // 毛先の届いたところの草がほどけて花が咲く
      const front = L.flowLen - (L.flowRhoMax - L.flowT1);
      const n = this.meadow.touch(front, (w) => 0.20 * (1 + 7 * smooth01(L.groundS, L.groundS + 4, w)), t);
      if (n && Math.random() < 0.5) { L.winPath.eval(Math.max(front, L.groundS), this.po2); this.spark.emit(this.po2.p, 3, t, { color: [1.0, 0.75, 0.85], spread: 0.6, speed: 0.4, size: 0.02, up: 0.5, life: 1.4 }); }
      L.winPath.eval(Math.max(Math.min(front, L.flowLen), L.sillS + 0.5), this.po2);
      this.lookAt(this.po2.p, 0.5, 1.0);
      if (pt > 11.5 && !F.wave) { F.wave = true; life.feel('joy', 3); P.body.pose('L', 'wave', 3); this.armHold.L = 2.6; }
    }
    if (!F.back && pt > cut2) {
      F.back = true; this.snapCam('play'); this.camGoal = 'play'; this.camK = 2;
      this.shadow.fit(new THREE.Vector3(0.1, 0.8, -0.05), 1.7, 12);
      this.seatAt('stool');
      this.save.cycles++; this.glossBase = Math.min(0.72, 0.18 + 0.13 * this.save.cycles);
      this.save.blooms = this.meadow.save(); this.persist();
      life.chestTarget.yaw = 0.0; P.body.pose('L', 'lap', 1.5); life.feel('happy', 3);
      this.calmDur = 16; this.go('calm');
    }
  }
  // 姫の座る場所: 'stool'（いつもの腰かけ）/ 'window'（窓辺に寄って外を見る）
  seatAt(kind) {
    const P = this.princess, L = this.locks;
    if (kind === 'window') { P.root.position.set(0.74, 1.40, -0.10); P.root.rotation.y = 1.42; this.life.chestTarget.yaw = 0; this.life.chest.yaw = 0; }
    else { P.root.position.set(0.28, 1.08, -0.12); P.root.rotation.y = -0.22; this.life.chestTarget.yaw = 0; this.life.chest.yaw = 0; }
    P.root.updateMatrixWorld();
    this.seat = kind;
    L.buildPaths(this.meadowAngle());
    this.life.update(0.001); P.body.snap();
  }
  persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch (e) { /* 保存できない */ } }
  // ---------- くしの向き（歯を毛玉へ、飾りの面をこちらへ） ----------
  orientComb(nrm, toCam, dt) {
    const Y = this.tmp[4].copy(nrm).normalize();
    const Z = this.tmp[5].copy(toCam).addScaledVector(Y, -toCam.dot(Y));
    if (Z.lengthSq() < 1e-4) Z.set(0, 0, 1); Z.normalize();
    const X = this.tmp[6].crossVectors(Y, Z).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    const roll = Math.max(-0.5, Math.min(0.5, this.combVel.dot(X) * 0.6));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -roll + Math.sin(this.t * 1.7) * 0.06));
    this.combQ.slerp(q, 1 - Math.exp(-10 * dt));
    this.comb.group.position.copy(this.combPos);
    this.comb.group.quaternion.copy(this.combQ);
  }
  // ---------- カメラ ----------
  snapCam(name) { const c = CAM[name]; this.cam.pos.set(...c.pos); this.cam.tgt.set(...c.tgt); this.cam.fov = c.fov; }
  updateCamera(dt) {
    const c = CAM[this.camGoal], k = this.camK;
    dampV(this.cam.pos, this.tmp[0].set(...c.pos), k, dt); dampV(this.cam.tgt, this.tmp[1].set(...c.tgt), k, dt);
    this.cam.fov = damp(this.cam.fov, c.fov, k, dt);
  }
  render() {
    const c = this.camera, t = this.t;
    const ov = this.qs.get('cam');
    if (ov) { const v = ov.split(',').map(Number); c.position.set(v[0], v[1], v[2]); c.lookAt(v[3], v[4], v[5]); if (v[6]) { c.fov = v[6]; c.updateProjectionMatrix(); } }
    else {
      // ゆっくり息をするようなカメラのゆれ
      c.position.copy(this.cam.pos).add(this.tmp[7].set(Math.sin(t * 0.13) * 0.025, Math.sin(t * 0.17) * 0.012, Math.cos(t * 0.11) * 0.025));
      c.lookAt(this.cam.tgt);
      if (Math.abs(c.fov - this.cam.fov) > 1e-3) { c.fov = this.cam.fov; c.updateProjectionMatrix(); }
    }
    c.updateMatrixWorld();
    // 結び目のインスタンス
    const ki = this.knots.inst, kn = this.knots.nrm;
    this.kn.forEach((k, i) => {
      if (!k.on) { ki[i * 4 + 3] = 0; return; }
      const p = this.knotPos(k, this.tmp[0]);
      const appear = smooth01(0, 0.5, this.t - k.born);
      let w = Math.min(k.prog, 0.95) * 0.5;
      if (k.pop >= 0) { w = Math.min(1, 0.5 + (this.t - k.pop) / 0.5); if (w >= 1) k.on = false; }
      ki[i * 4] = p.x; ki[i * 4 + 1] = p.y; ki[i * 4 + 2] = p.z; ki[i * 4 + 3] = 0.085 * appear * (1 + 0.2 * Math.sin(appear * Math.PI));
      kn[i * 4] = k.dir.x; kn[i * 4 + 1] = k.dir.y; kn[i * 4 + 2] = k.dir.z; kn[i * 4 + 3] = w;
    });
    this.knots.attrs[0].needsUpdate = this.knots.attrs[1].needsUpdate = true;
    this.shadow.render(this.scene);
    this.post.render(this.scene, c);
  }
  devApi() {
    const g = this;
    return {
      run: (on = true) => { g.devRun = on; },
      advance: (sec, step = 1 / 30) => { for (let t = 0; t < sec; t += step) g.update(step); g.render(); return g.info(); },
      pop: (n = 1) => { let m = 0, guard = 0; while (m < n && guard++ < 200) { const i = g.kn.findIndex((k) => k.on && k.pop < 0); if (i < 0) { g.spawnKnot(); g.update(0.1); continue; } g.popKnot(i); g.update(0.3); m++; } g.render(); return g.info(); },
      touch: (x, y, down = true) => { g.ptr.ndc.set(x, y); if (down && !g.ptr.down) g.ptr.fresh = true; g.ptr.down = down; g.idle = 0; },
      info: () => g.info(),
      game: g,
    };
  }
  info() { return { t: +this.t.toFixed(2), phase: this.phase, pt: +this.pt.toFixed(2), pops: this.pops, rem: +this.locks.remaining().toFixed(2), flow: +this.locks.flowT1.toFixed(2), cycles: this.save.cycles, blooms: this.meadow.nBloom }; }
}

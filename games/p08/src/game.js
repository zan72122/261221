// 場面の進行: 夜 → 流れ星 → 割れる → かけらをはめる → ひびを金でなぞる → 朝日 → また夜（金の線は残る）
import { THREE, U } from './gl.js';
import { WIN, ROOM, PRINCESS, wallZ } from './world.js';
import { buildRoom } from './room.js';
import { buildSky } from './sky.js';
import { WindowSys } from './windowsys.js';
import { Gold, goldMaterial } from './gold.js';
import { WindowLight, makeShafts } from './lights.js';
import { Sparks, buildMotes } from './fx.js';
import { buildPrincess } from './princess.js';
import { rng, lerp, clamp, smooth, ease, easeOut, damp } from './util.js';

const KEY = 'p08_kintsugi_v1';
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const L_MOON = V(0.07, 0.914, -0.40).normalize();
// 朝日の向き（面 → 光源）: 床 → ドレス → 壁へと光の模様が動いていく
// 最後の向きは毎フレーム、姫の顔に三日月（金色）の光が落ちるように決める（applyLight）
const L_DAWN = [L_MOON, V(0.34, 0.70, -0.62).normalize(), V(0.62, 0.52, -0.58).normalize(), V(0.88, 0.18, -0.43).normalize(), V(0.76, 0.03, -0.65).normalize()];
const MOON_SPOT = [-0.209, -0.048];   // 三日月のいちばん太いところ（窓の中心から, m）
const C_NIGHT = new THREE.Color(0.56, 0.72, 1.10).multiplyScalar(2.7), C_DAWN = new THREE.Color(1.46, 1.08, 0.78).multiplyScalar(2.25);
const SHOTS = {
  work: { pos: V(-0.22, 1.96, 2.84), tgt: V(-0.30, 0.90, 0.15), fov: 51 },
  crack: { pos: V(-0.18, 1.72, 2.30), tgt: V(-0.26, 1.22, 0.10), fov: 48 },
  dawn: { pos: V(1.30, 1.70, 2.70), tgt: V(-1.10, 0.90, 0.80), fov: 52 },   // 右手から: 姫と、光の模様が落ちる左の壁
};

function loadSave() { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.rounds)) return s; } catch (e) { /* 保存が使えなくても遊べる */ } return { rounds: [], count: 0 }; }
function storeSave(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* 同上 */ } }

export class Game {
  constructor(renderer, post, opt = {}) {
    this.r = renderer; this.post = post; this.opt = opt;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(48, 4 / 3, 0.05, 400);
    this.cam.layers.enable(0);
    this.time = 0; this.pt = 0; this.phase = 'boot'; this.idle = 0; this.w = 1; this.h = 1; this.dpr = 1;
    this.save = opt.fresh ? { rounds: [], count: 0 } : loadSave();
    this.R = rng(opt.seed != null ? opt.seed : (Date.now() % 1e9));
    this.room = buildRoom(this.scene);
    this.sky = buildSky(this.scene);
    this.win = new WindowSys(this.scene);
    this.goldMat = goldMaterial();
    this.gold = null;
    this.light = new WindowLight(renderer, this.win.group, this.win.mat, [this.goldMat]);
    for (const m of this.room.casters) this.light.addCaster(m);
    this.fx = new Sparks(this.scene);
    this.motes = buildMotes(this.scene, [-1.6, 0.05, 0.25, 1.0, 2.2, 2.6]);
    if (opt.shafts) post.shafts = makeShafts(post, this.cam);
    // 映りこみ用の全方位の絵
    this.cubeRT = new THREE.WebGLCubeRenderTarget(96, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cubeCam = new THREE.CubeCamera(0.05, 60, this.cubeRT); this.cubeCam.position.set(WIN.C.x - 0.1, WIN.C.y - 0.15, 0.55);
    this.envT = 0; this.envFace = null; this.envDefault = U.uEnv.value;
    // カメラ
    this.shot = { pos: SHOTS.work.pos.clone(), tgt: SHOTS.work.tgt.clone(), fov: 48 };
    this.camCur = { pos: SHOTS.work.pos.clone(), tgt: SHOTS.work.tgt.clone(), fov: 48 };
    this.shake = 0; this.flash = 0; this.dawn = 0; this.dawnDir = 0;
    this.L = L_MOON.clone();
    this.tipTarget = V(0, 1, 1); this.held = null; this.auto = false; this.lockMode = 'idle'; this.ptr = { down: false, x: 0, y: 0, t: 0 };
    this.fixedCount = 0; this.joy = 0;
    this._ray = new THREE.Raycaster(); this._v = V(0, 0, 0); this._v2 = V(0, 0, 0); this._ndc = new THREE.Vector2();
    this.ready = this.init();
  }

  async init() {
    await new Promise((r) => setTimeout(r, 30));
    this.princess = await buildPrincess(this.scene, this.opt.q || 0.85);
    this.light.addCasters(this.princess.group);
    for (const m of this.princess.extraCasters || []) this.light.addCaster(m);
    this.newRound(true);
    this.setPhase('intro');
    this.applyLight(0); this.updateCamera(0, true);
    for (let i = 0; i < 20; i++) this.tick(1 / 30, true);   // 髪などを落ちつかせる
    this.time = 0; this.pt = 0;
  }

  resize(w, h, dpr) { this.w = w; this.h = h; this.dpr = dpr; this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.win.mat.uniforms.uRes.value.set(Math.floor(w * dpr), Math.floor(h * dpr)); }

  // --- 夜のはじまり: 前の夜までの金の線をガラスにうめこみ、新しい割れ方を用意する
  newRound(first) {
    const s = this.save;
    this.win.bakeInlay(s.rounds);
    let impact, tries = 0;
    do { const a = this.R.range(0, Math.PI * 2), r = this.R.range(0.04, 0.24); impact = [r * Math.cos(a) - 0.02, r * Math.sin(a) + 0.02]; tries++; }
    while (tries < 20 && s.rounds.some((q) => Math.hypot(q.impact[0] - impact[0], q.impact[1] - impact[1]) < 0.16));
    this.round = { impact, seed: 1 + Math.floor(this.R() * 1e6) };
    if (this.gold) { this.gold.dispose(this.win.group); this.gold = null; }
    this.fr = this.win.build(impact, this.round.seed);
    this.gold = new Gold(this.win.group, this.fr, this.goldMat);
    this.fixedCount = 0; this.held = null; this.lockMode = 'idle'; this.auto = false;
    this.light.goboDirty = true; this.first = !!first;
  }

  setPhase(p) { this.phase = p; this.pt = 0; this.idle = 0; }

  info() {
    const cells = this.win.cells;
    return { phase: this.phase, pt: +this.pt.toFixed(2), time: +this.time.toFixed(2), fallen: cells.filter((c) => c.fallen).length, fixed: cells.filter((c) => c.state === 'fixed').length,
      floor: cells.filter((c) => c.state === 'floor').map((c) => this.screenOf(this.win.worldPos(c))), gold: this.gold ? +this.gold.progress.toFixed(3) : 0, rounds: this.save.rounds.length, dawn: +this.dawn.toFixed(2), lock: this.lockMode };
  }
  screenOf(wp) { this._v.copy(wp).project(this.cam); return [Math.round((this._v.x * 0.5 + 0.5) * this.w), Math.round((0.5 - this._v.y * 0.5) * this.h)]; }

  // --- 入力
  pointer(type, x, y) {
    this.idle = 0; this.ptr.x = x; this.ptr.y = y;
    if (type === 'down') { this.ptr.down = true; this.ptr.t = this.time; this.onDown(x, y); }
    else if (type === 'up') { this.ptr.down = false; }
  }
  rayTo(x, y) { this._ndc.set((x / this.w) * 2 - 1, 1 - (y / this.h) * 2); this._ray.setFromCamera(this._ndc, this.cam); return this._ray.ray; }
  // 指の先の、床と窓の前の面（L字）上の点
  surfacePoint(x, y, out) {
    const ray = this.rayTo(x, y), o = ray.origin, d = ray.direction;
    let tF = d.y < -1e-4 ? (0.13 - o.y) / d.y : 1e9, tW = d.z < -1e-4 ? (0.10 - o.z) / d.z : 1e9;
    const t = Math.min(tF, tW, 12);
    out.copy(o).addScaledVector(d, t);
    out.x = clamp(out.x, -0.75, 1.05); out.y = clamp(out.y, 0.10, 2.15); out.z = clamp(out.z, 0.08, 1.9);
    return out;
  }
  windowPoint(x, y, out) {
    const ray = this.rayTo(x, y), o = ray.origin, d = ray.direction;
    const t = (0.03 - o.z) / d.z; out.copy(o).addScaledVector(d, t);
    let dx = out.x - WIN.C.x, dy = out.y - WIN.C.y; const l = Math.hypot(dx, dy), m = WIN.R * 0.97;
    if (l > m) { dx *= m / l; dy *= m / l; }
    out.set(WIN.C.x + dx, WIN.C.y + dy, 0.03); return out;
  }
  onDown(x, y) {
    if (this.phase === 'pieces' && !this.held) {
      // 指の近くのかけらを選ぶ（大きめの当たり判定）
      let best = null, bd = 1e9;
      for (const c of this.win.cells) if (c.state === 'floor') { const s = this.screenOf(this.win.worldPos(c)); const d = Math.hypot(s[0] - x, s[1] - y); if (d < bd) { bd = d; best = c; } }
      const lim = Math.max(110, Math.min(this.w, this.h) * 0.16);
      if (best && bd < lim) this.pick(best, false);
    }
  }
  pick(c, auto) { this.held = c; this.auto = auto; this.lockMode = 'reach'; this.tReach = this.time; }

  // --- 毎フレーム
  tick(dt, quiet) {
    const t = (this.time += dt); this.pt += dt; this.idle += dt;
    U.uTime.value = t;
    const P = this.princess, win = this.win;
    // 進行
    this.runPhase(dt);
    // 窓
    const ev = win.update(t, dt);
    for (const e of ev) this.onWinEvent(e);
    // 金
    if (this.gold) {
      let tipW = null;
      if (this.phase === 'cracks' && P) { const tp = P.lock.tip; if (tp.z < 0.09) tipW = [tp.x - WIN.C.x, tp.y - WIN.C.y]; }
      if (tipW && this.pt > 0.6) { const n = this.gold.ignite(tipW[0], tipW[1], 0.055, t); if (n) { this._v.set(tipW[0] + WIN.C.x, tipW[1] + WIN.C.y, 0.02); this.fx.burst(this._v, 5, 0.5, new THREE.Color(3.0, 1.6, 0.4), 0.5, 0.004, 0.2, 1.5); } }
      const moving = this.gold.update(t, dt, tipW);
      if (moving) this.light.goboDirty = true;
      // 流れの先頭を光らせる（2か所まで）
      const hot = this.gold.hot;
      for (let i = 0; i < 2; i++) {
        const k = hot.length ? Math.floor(((i + 0.5) / 2) * hot.length) : -1;
        if (k >= 0) { const h = hot[(k + Math.floor(t * 3)) % hot.length]; U.uPLPos.value[3 + i].set(h[0] + WIN.C.x, h[1] + WIN.C.y, 0.045); U.uPLCol.value[3 + i].set(1.5, 0.62, 0.16, 0.30); if (!quiet && Math.random() < dt * 5) { this._v.set(h[0] + WIN.C.x, h[1] + WIN.C.y, 0.02); this.fx.burst(this._v, 1, 0.35, new THREE.Color(3.2, 1.5, 0.35), 0.6, 0.0035, 0.3, 1.6); } }
        else U.uPLCol.value[3 + i].set(0, 0, 0, 1);
      }
    }
    // 床のかけらの上に、ときどき小さなきらめきが立ちのぼる
    if (!quiet && this.phase === 'pieces') for (const c of win.cells) if (c.state === 'floor' && Math.random() < dt * 1.6) {
      win.worldPos(c, this._v); this._v.x += (Math.random() - 0.5) * 0.08; this._v.z += (Math.random() - 0.5) * 0.08; this._v.y += 0.02;
      this.fx.emit(this._v, this._v2.set(0, 0.16 + Math.random() * 0.12, 0), this._spk || (this._spk = new THREE.Color(1.8, 1.9, 2.4)), 1.0 + Math.random() * 0.6, 0.0045, 0.0, 0.0);
    }
    if (win.changed) { this.light.goboDirty = true; win.changed = false; }
    // 姫と髪
    this.updateLock(dt);
    if (P) {
      const look = this.lookTarget();
      P.update(t, dt, { look: look.p, lookW: look.w, mood: this.joy, tip: this.tipTarget, lockMode: this.lockMode, glow: this.phase === 'cracks' ? 1 : this.lockMode === 'idle' ? 0.15 : 0.45, dawn: this.dawn, phase: this.phase });
      // 毛先の光
      const tp = P.lock.tip, g = this.phase === 'cracks' ? 1.0 : 0.35;
      U.uPLPos.value[5].set(tp.x, tp.y, tp.z + 0.03); U.uPLCol.value[5].set(1.3 * g, 0.85 * g, 0.32 * g, 0.26);
    }
    this.room.update(t, 1 - 0.6 * this.dawn);   // 朝はろうそくの光が目立たなくなる
    // はまった瞬間などの光
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.2);
    this.joy = Math.max(0, this.joy - dt * 0.22);
    this.applyLight(dt);
    this.fx.update(t, dt);
    this.updateCamera(dt);
  }

  runPhase(dt) {
    const t = this.pt, P = this.princess;
    switch (this.phase) {
      case 'intro':
        // 姫の顔のアップからはじまり、引いていく
        if (t > 4.2) this.setPhase('star');
        break;
      case 'night':
        if (t > 3.0) this.setPhase('star');
        break;
      case 'star': {
        // 流れ星が窓へ向かってくる
        const dur = 1.9, u = clamp(t / dur, 0, 1);
        const b = this._v.set(WIN.C.x + this.round.impact[0], WIN.C.y + this.round.impact[1], -0.05);
        const a = this._v2.set(b.x + 26, b.y + 30, b.z - 85);
        this.sky.setStar(a, b, Math.pow(u, 1.5), 16, smooth(0, 0.15, u) * (1 - smooth(0.97, 1, u)) * 1.0);
        this.sky.SU.uFlash.value = 0.25 * Math.pow(u, 6);
        if (u >= 1) {
          this.sky.setStar(a, b, 1, 1, 0); this.sky.SU.uFlash.value = 0;
          const n = Math.min(4 + Math.min(3, this.save.count), 7);
          this.win.shatter(this.time, n, this.round.seed);
          this.flash = 1; this.shake = 1;
          const ip = V(b.x, b.y, 0.03);
          this.fx.burst(ip, 70, 2.6, new THREE.Color(1.6, 1.9, 2.6), 1.1, 0.007, 0.25, 2.4);
          this.fx.burst(ip, 30, 1.2, new THREE.Color(2.6, 2.2, 1.2), 1.4, 0.005, 0.4, 1.2);
          this.setPhase('shatter');
        }
        break;
      }
      case 'shatter':
        if (t > 1.2 && !this.win.cells.some((c) => c.state === 'falling' || (c.fallen && c.state === 'cracked'))) this.setPhase('pieces');
        break;
      case 'pieces':
        // しばらく触られなければ、姫が自分で1枚ずつ直していく
        if (!this.held && this.idle > (this.fixedCount === 0 ? 9 : 6.5)) { const c = this.nearestFloorCell(); if (c) { this.pick(c, true); this.idle = 0; } }
        if (!this.win.cells.some((c) => c.fallen && c.state !== 'fixed') && t > 0.5) { this.joy = 1; this.setPhase('piecesDone'); }
        break;
      case 'piecesDone':
        if (t > 2.0) this.setPhase('cracks');
        break;
      case 'cracks':
        if (this.gold.complete && this.gold.fronts.length === 0) { this.joy = 1; this.setPhase('cracksDone'); }
        break;
      case 'cracksDone':
        if (t > 2.6) { this.setPhase('dawn'); }
        break;
      case 'dawn': {
        // 朝日がのぼる。光の模様が床からドレス、壁へ
        this.dawn = smooth(0, 9, t);
        this.dawnDir = smooth(1.0, 19, t);
        if (t > 4 && t < 20) this.joy = Math.max(this.joy, 0.7);
        if (!this.saved && t > 2) {
          this.saved = true; const s = this.save;
          s.rounds.push({ impact: this.round.impact, seed: this.round.seed }); if (s.rounds.length > 6) s.rounds.shift();
          s.count = (s.count || 0) + 1; storeSave(s);
        }
        if (t > 27) this.setPhase('dusk');
        break;
      }
      case 'dusk': {
        // また夜へ。金の線は窓にのこる
        this.dawn = 1 - smooth(0, 7, t); this.dawnDir = 1 - smooth(0, 6, t);
        if (t > 4.0 && !this.swapped) { this.swapped = true; this.newRound(false); }
        if (t > 8.0) { this.saved = false; this.swapped = false; this.dawn = 0; this.dawnDir = 0; this.setPhase('night'); }
        break;
      }
      default: break;
    }
    void P; void dt;
  }

  nearestFloorCell() {
    let best = null, bd = 1e9; const tp = this.princess ? this.princess.lock.tip : this.tipTarget;
    for (const c of this.win.cells) if (c.state === 'floor') { const d = this.win.worldPos(c, this._v).distanceTo(tp); if (d < bd) { bd = d; best = c; } }
    return best;
  }

  onWinEvent(e) {
    const c = e.cell, wp = this.win.worldPos(c, V(0, 0, 0));
    if (e.type === 'land') { this.fx.burst(wp, 8, 0.7, new THREE.Color(1.2, 1.5, 2.2), 0.6, 0.004, 0.8, 2.0); this.shake = Math.max(this.shake, 0.12); }
    else if (e.type === 'fixed') {
      this.fixedCount++; this.flash = Math.max(this.flash, 0.7); this.joy = Math.max(this.joy, 0.8);
      // かけらのふちにそってきらめく
      const col = new THREE.Color(2.4, 2.0, 1.1), p = V(0, 0, 0), v = V(0, 0, 0);
      const poly = c.d.poly;
      for (let i = 0; i < poly.length; i += 1) { p.set(poly[i][0] + WIN.C.x, poly[i][1] + WIN.C.y, 0.02); v.set((poly[i][0] - c.d.cx) * 3, (poly[i][1] - c.d.cy) * 3 + 0.2, 0.6 + Math.random() * 0.5); this.fx.emit(p, v, col, 0.7 + Math.random() * 0.5, 0.005, 0.8, 2.0); }
      if (this.envFace < 0) this.envFace = 0;
    }
  }

  // --- 魔法の髪の先の行き先
  updateLock(dt) {
    const P = this.princess, tip = P ? P.lock.tip : this.tipTarget, t = this.time, tgt = this.tipTarget;
    const rest = this._v2.set(0.12 + 0.05 * Math.sin(t * 0.41), 0.17 + 0.05 * Math.sin(t * 0.7), 1.04 + 0.04 * Math.sin(t * 0.53));
    if (this.phase === 'pieces' || this.phase === 'piecesDone') {
      const c = this.held;
      if (!c) { this.lockMode = 'idle'; tgt.lerp(rest, 1 - Math.exp(-dt * 2.5)); return; }
      if (this.lockMode === 'reach') {
        const wp = this.win.worldPos(c, this._v); wp.y += 0.035;
        tgt.lerp(wp, 1 - Math.exp(-dt * 7));
        if (tip.distanceTo(wp) < 0.075 || t - this.tReach > 1.6) { this.lockMode = 'carry'; this.tCarry = t; c.mesh.layers.enable(4); }
      } else if (this.lockMode === 'carry') {
        const home = this._v.copy(c.home).add(WIN.C); home.z = 0.22;
        if (this.ptr.down && !this.auto) this.surfacePoint(this.ptr.x, this.ptr.y, tgt);
        else { // 手をはなしたら、髪が自分で窓まで運ぶ
          this.auto = true;
          const k = 1 - Math.exp(-dt * 2.6); tgt.lerp(home, k);
        }
        tgt.y = Math.max(tgt.y, 0.14);
        // かけらは毛先にのる（少しゆれる）
        const q = this._q || (this._q = new THREE.Quaternion()), e = this._e || (this._e = new THREE.Euler());
        const up = smooth(0.25, 1.1, tip.y);
        e.set(-Math.PI / 2 * (1 - up * 0.82) + 0.10 * Math.sin(t * 2.3), 0.5 * Math.sin(t * 0.9 + c.rnd * 6), 0.10 * Math.sin(t * 1.7 + 1), 'YXZ'); q.setFromEuler(e);
        const cp = this._v3 || (this._v3 = V(0, 0, 0)); cp.copy(tip); cp.y += 0.030 + 0.03 * up; cp.z += 0.02 * up;
        this.win.carry(c, cp, q, 1 - Math.exp(-dt * 14));
        // 窓に近づくと吸いよせられる
        const d = tip.distanceTo(home);
        if (d < 0.40 && t - this.tCarry > 0.25) { this.win.send(c, t); this.held = null; this.lockMode = 'idle'; this.auto = false; }
      }
    } else if (this.phase === 'cracks') {
      this.lockMode = 'trace';
      if (this.ptr.down) { this.windowPoint(this.ptr.x, this.ptr.y, tgt); this.autoTrace = false; }
      else if (this.idle > (this.gold.progress < 0.01 ? 7 : 4.5) || this.autoTrace) {
        // 自動でなぞる
        this.autoTrace = true;
        const n = this.gold.nextTarget(tip.x - WIN.C.x, tip.y - WIN.C.y);
        if (n) { this._v.set(n[0] + WIN.C.x, n[1] + WIN.C.y, 0.03); const d = this._v.distanceTo(tgt); tgt.lerp(this._v, Math.min(1, (0.30 * dt) / Math.max(d, 1e-4))); }
      } else if (this.pt < 1.5 || this.gold.progress < 0.01) {
        // はじめは、ひびの近くで毛先が待っている
        this._v.set(WIN.C.x + this.round.impact[0] + 0.10 * Math.cos(t * 0.8), WIN.C.y + this.round.impact[1] + 0.10 * Math.sin(t * 0.8), 0.10);
        tgt.lerp(this._v, 1 - Math.exp(-dt * 2.0));
      }
    } else {
      this.lockMode = 'idle'; this.autoTrace = false;
      if (this.phase === 'dawn' || this.phase === 'cracksDone') rest.set(0.10 + 0.08 * Math.sin(t * 0.5), 0.30 + 0.12 * Math.sin(t * 0.8), 1.06 + 0.06 * Math.sin(t * 0.6));
      tgt.lerp(rest, 1 - Math.exp(-dt * 1.6));
    }
  }

  // 姫がどこを見るか
  lookTarget() {
    const P = this.princess, t = this.time, cam = this.cam.position;
    const o = { p: this._look || (this._look = V(0, 0, 0)), w: 1 };
    const tip = P ? P.lock.tip : this.tipTarget;
    const toCam = () => o.p.copy(cam);
    switch (this.phase) {
      case 'intro': if (this.pt < 3.1) toCam(); else o.p.set(WIN.C.x, WIN.C.y + 0.1, 0.0); break;
      case 'night': if (Math.sin(t * 0.35) > 0.2) toCam(); else o.p.set(WIN.C.x, WIN.C.y, 0); break;
      case 'star': case 'shatter': o.p.set(WIN.C.x + this.round.impact[0], WIN.C.y + this.round.impact[1], 0); break;
      case 'pieces': if (this.held || this.pt < 1.0) o.p.copy(tip); else if (this.joy > 0.35) toCam(); else if (Math.sin(t * 0.5) > 0.3) toCam(); else { const c = this.nearestFloorCell(); if (c) this.win.worldPos(c, o.p); else toCam(); } break;
      case 'piecesDone': toCam(); break;
      case 'cracks': if (this.idle < 3 || this.autoTrace) o.p.copy(tip); else if (Math.sin(t * 0.45) > 0.1) toCam(); else o.p.copy(tip); break;
      case 'cracksDone': toCam(); break;
      case 'dawn':
        // 明るくなる窓 → ドレスに落ちた光 → 壁の光 → こちらを見てほほえむ（ときどき、手もとの光に目を落とす）
        if (this.pt < 4.5) o.p.set(WIN.C.x, WIN.C.y, 0);
        else if (this.pt < 10.5) o.p.set(-0.55, 0.30, 0.95);
        else if (this.pt < 15.5) o.p.set(-2.2, 0.9, 1.4);
        else if (this.pt > 21 && Math.sin((this.pt - 21) * 1.05) > 0.72) o.p.set(-0.62, 0.55, 0.98);
        else toCam();
        break;
      default: toCam();
    }
    return o;
  }

  applyLight(dt) {
    const d = this.dawn, dd = this.dawnDir;
    // 光の向き（夜は月、朝は日の出の方角へ）
    const n = L_DAWN.length - 1, x = dd * n, i = Math.min(n - 1, Math.floor(x)), f = x - i;
    if (this.princess) {
      const fw = this.princess.faceWorld(this._v), lf = this._v2.set(WIN.C.x + MOON_SPOT[0] - fw.x, WIN.C.y + MOON_SPOT[1] - fw.y, -fw.z).normalize();
      lf.y = Math.max(lf.y, 0.02); lf.normalize();
      L_DAWN[n].lerp(lf, dt > 0 ? 1 - Math.exp(-dt * 2.5) : 1).normalize();
    }
    this.L.copy(L_DAWN[i]).lerp(L_DAWN[i + 1], smooth(0, 1, f)).normalize();
    U.uWinDir.value.copy(this.L);
    const fl = this.flash;
    U.uWinCol.value.copy(C_NIGHT).lerp(C_DAWN, d).multiplyScalar(1 + fl * 1.5 + 0.03 * Math.sin(this.time * 0.9));
    this.win.mat.uniforms.uSkyGlow.value.setRGB(lerp(0.12, 1.75, d) + fl * 0.6, lerp(0.18, 1.12, d) + fl * 0.7, lerp(0.40, 0.66, d) + fl * 1.0);
    // 朝も環境光は控えめにして、窓からの色の光と、その照り返しで部屋を明るくする
    U.uAmbTop.value.setRGB(lerp(0.050, 0.215, d), lerp(0.060, 0.185, d), lerp(0.110, 0.200, d));
    U.uAmbBot.value.setRGB(lerp(0.046, 0.150, d), lerp(0.033, 0.105, d), lerp(0.028, 0.080, d));
    this.sky.SU.uDawn.value = d;
    this.sky.SU.uSunDir.value.set(this.L.x, Math.max(0.03, this.L.y * 0.25), this.L.z).normalize();
    // 床の光だまりからの照り返し
    const tt = Math.min(2.6, WIN.C.y / Math.max(0.1, this.L.y));
    U.uBouncePos.value.set(WIN.C.x - this.L.x * tt, 0.05, -this.L.z * tt);
    U.uBounceCol.value.copy(U.uWinCol.value).multiplyScalar(0.10 + 0.09 * d);
    U.uWobble.value = 1;
    this.post.exposure = lerp(1.30, 0.90, d) * (1 + fl * 0.25);
    this.post.bloomGain = lerp(0.55, 0.50, d);
    if (this.post.shafts) { /* 朝は光の筋が濃い */ }
    void dt;
  }

  updateCamera(dt, snap) {
    const P = this.princess, t = this.time, s = this.shot;
    let src = SHOTS.work, rate = 1.3;
    const head = P ? P.headWorld(this._v) : this._v.set(-0.9, 1.4, 0.7);
    if (this.phase === 'intro') {
      if (this.pt < 3.0) { // 顔のアップ
        s.pos.set(head.x + 0.36, head.y + 0.03, head.z + 0.92); s.tgt.set(head.x + 0.02, head.y - 0.025, head.z); s.fov = 27; src = null; rate = 3.0;
      } else rate = 1.1;
    } else if (this.phase === 'cracks' || this.phase === 'cracksDone') src = SHOTS.crack;
    else if (this.phase === 'dawn') {
      if (this.pt < 3.5) src = SHOTS.crack;                      // まず、明るくなっていく窓
      else if (this.pt < 18.5) { src = SHOTS.dawn; rate = 0.55; }  // 右へまわりこむ
      else { // 朝の光の中の姫へ寄る
        s.pos.set(head.x + 1.18, head.y + 0.05, head.z + 0.50); s.tgt.set(head.x + 0.0, head.y - 0.07, head.z + 0.02); s.fov = 33; src = null; rate = 0.5;
      }
    } else if (this.phase === 'dusk') { src = SHOTS.work; rate = 0.6; }
    if (src) { s.pos.copy(src.pos); s.tgt.copy(src.tgt); s.fov = src.fov; }
    if (this.opt.cam) { const q = this.opt.cam; s.pos.set(q[0], q[1], q[2]); s.tgt.set(q[3], q[4], q[5]); s.fov = q[6] || 50; snap = true; }
    const c = this.camCur, k = snap ? 1 : 1 - Math.exp(-dt * rate);
    c.pos.lerp(s.pos, k); c.tgt.lerp(s.tgt, k); c.fov = lerp(c.fov, s.fov, k);
    this.shake = Math.max(0, this.shake - dt * 1.8);
    const sh = this.shake * this.shake * 0.05;
    this.cam.position.set(c.pos.x + 0.012 * Math.sin(t * 0.23) + sh * Math.sin(t * 61), c.pos.y + 0.008 * Math.sin(t * 0.31 + 1) + sh * Math.sin(t * 73 + 1), c.pos.z + 0.010 * Math.sin(t * 0.19 + 2));
    // たて長の画面では広く映す
    const hHalf = Math.tan((c.fov * Math.PI) / 360) * 1.333;
    this.cam.fov = this.cam.aspect < 1.333 ? (Math.atan(hHalf / this.cam.aspect) * 360) / Math.PI : c.fov;
    this.cam.lookAt(c.tgt.x + sh * Math.sin(t * 47), c.tgt.y + sh * Math.sin(t * 53), c.tgt.z);
    this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
  }

  render() {
    const r = this.r;
    this.scene.updateMatrixWorld();
    // 映りこみ: はじめは全面、そのあとは 1 フレームに 1 面ずつ撮りなおす（負荷をならす）
    if (this.envFace == null) {
      this.win.group.visible = false; r.autoClear = true; U.uEnv.value = this.envDefault;
      this.cubeCam.update(r, this.scene);
      this.win.group.visible = true; r.autoClear = false; r.setRenderTarget(null);
      U.uEnv.value = this.cubeRT.texture; U.uEnvGain.value = 1.0; this.envFace = -1; this.envT = this.time;
    } else if (this.envFace < 0 && this.time - this.envT > (this.phase === 'dawn' || this.phase === 'dusk' ? 0.5 : 2.5)) this.envFace = 0;
    if (this.envFace >= 0) {
      const f = this.envFace, rt = this.cubeRT, gm = rt.texture.generateMipmaps;
      this.win.group.visible = false; r.autoClear = true; U.uEnv.value = this.envDefault;
      rt.texture.generateMipmaps = f === 5;
      r.setRenderTarget(rt, f); r.render(this.scene, this.cubeCam.children[f]); r.setRenderTarget(null);
      rt.texture.generateMipmaps = gm;
      this.win.group.visible = true; r.autoClear = false; U.uEnv.value = rt.texture;
      this.envFace = f === 5 ? -1 : f + 1; if (f === 5) this.envT = this.time;
    }
    this.light.update(this.scene);
    this.win.mat.uniforms.uRefr.value = this.post.rtRefr.texture;
    this.post.render(this.scene, this.cam, this.time);
  }
}

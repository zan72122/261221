// Game logic: the draggable light, the shadow persona that reaches for the crown's shadow, the theft, the curtsey,
// the cabinet that fills up, camera moves, sparkles and the unattended "auto" mode.  No text, no failure state.
import { THREE, G, makeGlow, makeMat, lin, setCast } from './core.js';
import { makeHeadwear, HEADWEAR_COUNT } from './crowns.js';

const V3 = THREE.Vector3;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3();

// ------------------------------------------------------------------------------------------------ sparkles
class Sparks {
  constructor(scene, max = 520) {
    this.max = max; this.n = 0; this.cursor = 0;
    const geo = new THREE.OctahedronGeometry(1, 0);
    this.col = new Float32Array(max * 4);
    geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(this.col, 4));
    const mat = makeGlow({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertPars: `attribute vec4 aCol; varying vec4 vCol;`, vertMain: `vCol = aCol;`,
      fragPars: `varying vec4 vCol;`,
      surface: `float f = 0.55 + 0.45 * abs(dot(N, V)); col = vCol.rgb * vCol.a * f * 2.2; alpha = 1.0;`,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max); this.mesh.frustumCulled = false; this.mesh.layers.set(0);
    scene.add(this.mesh);
    this.p = []; for (let i = 0; i < max; i++) this.p.push({ life: 0, max: 1, pos: new V3(), vel: new V3(), size: 0.01, r: 1, g: 1, b: 1, grav: 0, drag: 1, spin: 0, settle: false, tw: 0 });
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.s = new V3(); this.e = new THREE.Euler();
    this.onSettle = null;
  }
  emit(pos, o = {}) {
    const p = this.p[this.cursor]; this.cursor = (this.cursor + 1) % this.max;
    p.pos.copy(pos); const sp = o.speed === undefined ? 0.6 : o.speed;
    const th = Math.random() * 6.283, cz = Math.random() * 2 - 1, sz = Math.sqrt(1 - cz * cz), k = sp * (0.35 + 0.65 * Math.random());
    p.vel.set(Math.cos(th) * sz * k, cz * k + (o.up || 0), Math.sin(th) * sz * k); if (o.vel) p.vel.add(o.vel);
    p.max = p.life = (o.life || 1.2) * (0.6 + 0.8 * Math.random()); p.size = (o.size || 0.014) * (0.5 + Math.random());
    const c = o.col || [1.0, 0.86, 0.5]; const j = 0.85 + 0.3 * Math.random(); p.r = c[0] * j; p.g = c[1] * j; p.b = c[2] * j;
    p.grav = o.grav === undefined ? 0.5 : o.grav; p.drag = o.drag === undefined ? 1.6 : o.drag; p.spin = Math.random() * 6; p.settle = !!o.settle; p.tw = 6 + Math.random() * 10;
  }
  burst(pos, n, o) { for (let i = 0; i < n; i++) this.emit(pos, o); }
  update(dt, t) {
    const M = this.mesh; let any = false;
    for (let i = 0; i < this.max; i++) {
      const p = this.p[i];
      if (p.life <= 0) { if (p._live) { this.s.set(0, 0, 0); this.m.compose(p.pos, this.q.identity(), this.s); M.setMatrixAt(i, this.m); p._live = false; any = true; } continue; }
      p.life -= dt; p._live = true; any = true;
      p.vel.y -= p.grav * dt; p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt)); p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.012) { p.pos.y = 0.012; if (p.settle && this.onSettle) { this.onSettle(p); p.life = 0; } else { p.vel.set(0, 0, 0); } }
      const k = p.life / p.max; const a = sstep(0, 0.25, k) * (0.55 + 0.45 * Math.sin(t * p.tw + p.spin));
      const s = p.size * (0.4 + 0.6 * k);
      this.e.set(p.spin + t * 2, p.spin * 2 + t * 3, 0); this.q.setFromEuler(this.e); this.s.set(s, s * 1.6, s);
      this.m.compose(p.pos, this.q, this.s); M.setMatrixAt(i, this.m);
      this.col[i * 4] = p.r; this.col[i * 4 + 1] = p.g; this.col[i * 4 + 2] = p.b; this.col[i * 4 + 3] = a;
    }
    if (any) { M.instanceMatrix.needsUpdate = true; M.geometry.attributes.aCol.needsUpdate = true; }
  }
}
// glitter that has fallen on the floor and stays there (a trace of every theft)
class Dust {
  constructor(scene, max = 900) {
    this.max = max; this.n = 0;
    const geo = new THREE.OctahedronGeometry(1, 0); geo.scale(1, 0.35, 1);
    this.seed = new Float32Array(max * 4);
    geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(this.seed, 4));
    const mat = makeMat({
      name: 'dust', shq: 1, cast: 'none',
      vertPars: `attribute vec4 aCol; varying vec4 vCol;`, vertMain: `vCol = aCol;`, fragPars: `varying vec4 vCol;`,
      surface: `s.albedo = vCol.rgb; s.metal = 1.0; s.rough = 0.22;
        float tw = pow(max(0.0, sin(uTime * (1.2 + vCol.a * 2.5) + vCol.a * 40.0 + dot(V, vec3(9.0, 5.0, 7.0)))), 16.0);
        s.emissive = vCol.rgb * (0.05 + 1.8 * tw);`,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max); this.mesh.frustumCulled = false; this.mesh.count = 0; setCast(this.mesh, { orb: false });
    scene.add(this.mesh); this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.s = new V3(); this.e = new THREE.Euler();
  }
  add(pos, r, g, b) {
    const i = this.n % this.max; this.n++;
    const s = 0.006 + Math.random() * 0.007;
    this.e.set((Math.random() - 0.5) * 0.5, Math.random() * 6, (Math.random() - 0.5) * 0.5); this.q.setFromEuler(this.e); this.s.set(s, s, s);
    _a.set(pos.x, 0.004 + Math.random() * 0.002, pos.z); this.m.compose(_a, this.q, this.s); this.mesh.setMatrixAt(i, this.m);
    this.seed[i * 4] = r; this.seed[i * 4 + 1] = g; this.seed[i * 4 + 2] = b; this.seed[i * 4 + 3] = Math.random();
    this.mesh.count = Math.min(this.n, this.max); this.mesh.instanceMatrix.needsUpdate = true; this.mesh.geometry.attributes.aCol.needsUpdate = true;
  }
}

// ------------------------------------------------------------------------------------------------ game
const SUB_COL = [[1.0, 0.36, 0.50], [1.0, 0.80, 0.28], [0.30, 0.74, 1.0]];
const CAM = {
  wide: { p: [0, 1.5, 6.0], l: [0.12, 1.80, -1], f: 43 },
  intro: { p: [0.22, 1.50, 1.55], l: [0, 1.47, 0], f: 26 },
  bow: { p: [0.78, 1.28, 3.45], l: [0.05, 1.15, 0], f: 30 },
  cab: { p: [-0.45, 1.5, 5.7], l: [-1.0, 1.50, -2], f: 42 },
  steal: { p: [0.25, 1.5, 6.0], l: [0.5, 2.0, -1], f: 44 },
};

export class Game {
  constructor(engine, { stage, king, pr, dancer }) {
    this.engine = engine; this.stage = stage; this.king = king; this.pr = pr; this.dancer = dancer; this.rig = pr.rig;
    const sc = engine.scene;
    G.uOrbFall.value = 20.0;
    // night: let the floating light dominate so that the wall shadows read strongly
    G.uAmbSky.value.multiplyScalar(0.80); G.uAmbGround.value.multiplyScalar(0.80); this.candleK = 0.72;
    this.CAM = CAM;
    // ---- orb
    this.orbPos = new V3(1.9, 2.25, 2.4); this.orbVel = new V3(); this.orbTarget = this.orbPos.clone();
    this.split = 0; this.splitT = 0; this.splitAng = 0;
    const core = makeGlow({ uniforms: { uC: { value: new V3(1, 0.9, 0.7) } }, fragPars: `uniform vec3 uC;`, surface: `float f = pow(max(dot(N, V), 0.0), 1.5); col = uC * (1.2 + 5.0 * f);` });
    const halo = makeGlow({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uC: { value: new V3(1, 0.8, 0.5) } }, fragPars: `uniform vec3 uC;`, surface: `float f = pow(max(dot(N, V), 0.0), 3.5); col = uC * f * 0.55; alpha = 1.0;` });
    this.orbGroup = new THREE.Group(); sc.add(this.orbGroup);
    this.orbCore = new THREE.Mesh(new THREE.SphereGeometry(0.042, 24, 16), core); this.orbHalo = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), halo);
    this.orbGroup.add(this.orbCore, this.orbHalo);
    this.subs = SUB_COL.map((c) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.030, 16, 12), makeGlow({ uniforms: { uC: { value: new V3(c[0], c[1], c[2]) } }, fragPars: `uniform vec3 uC;`, surface: `float f = pow(max(dot(N, V), 0.0), 1.5); col = uC * (1.5 + 5.0 * f);` }));
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), makeGlow({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uC: { value: new V3(c[0], c[1], c[2]) } }, fragPars: `uniform vec3 uC;`, surface: `float f = pow(max(dot(N, V), 0.0), 3.5); col = uC * f * 0.5; alpha = 1.0;` }));
      m.add(h); m.visible = false; sc.add(m); return m;
    });
    this.sparks = new Sparks(sc); this.dust = new Dust(sc);
    this.sparks.onSettle = (p) => this.dust.add(p.pos, p.r, p.g, p.b);
    // key light on her face that does not cast shadows (candle slot 5)
    G.uCandlePos.value[5].set(0.5, 2.3, 3.4); G.uCandleCol.value[5].copy(lin(0xffdcc0, 1.1));
    // ---- state
    this.state = 'intro'; this.t = 0; this.stateT = 0; this.idle = 0; this.auto = false; this.autoPhase = 0; this.readyT = 0; this.notReadyT = 0;
    this.stolen = 0; this.headCrown = null; this.flying = null; this.ghost = null; this.onHeadT = 0;
    this.pw = 0; this.pSide = 'L'; this.pTarget = new V3(); this.pScale = 1; this.pCurl = -0.5; this.pWave = 0; this.pPalm = new V3(0, 0, -1);
    this.realWrist = { L: new V3(), R: new V3() }; this.reachQ = new V3(); this.reachDist = 9; this.reachOK = false; this.crownW = new V3();
    this.handC = new V3(); this.carryU = 0; this.grabQ = new V3(); this.ghostScale0 = 1; this._applied = false;
    this.cam = { p: new V3(...CAM.intro.p), l: new V3(...CAM.intro.l), f: CAM.intro.f, tp: new V3(...CAM.intro.p), tl: new V3(...CAM.intro.l), tf: CAM.intro.f, rate: 1.4 };
    this.camMode = 'intro';
    this.cabOpen = 0.0; this.cabGlow = 0.12;
    engine.preShadow = () => this.preShadow(); engine.postShadow = () => this.postShadow();
    this._bindInput(engine.canvas);
    this.ray = new THREE.Raycaster(); this.ndc = new THREE.Vector2();
    king.onCrowned = () => { this.kingReady = true; };
    this.loot = []; this.restoreLoot();
    this.kingReady = true;
    this.applyCamera(0);
  }

  // ---------------------------------------------------------------- input
  _bindInput(el) {
    this.ptr = null;
    const pos = (e) => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r.width, r.height]; };
    el.addEventListener('pointerdown', (e) => {
      if (this.ptr) return; const [x, y] = pos(e);
      this.ptr = { id: e.pointerId, x0: x, y0: y, x, y, t0: performance.now(), moved: false };
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      this.touch();
      e.preventDefault();
    }, { passive: false });
    el.addEventListener('pointermove', (e) => {
      const p = this.ptr; if (!p || p.id !== e.pointerId) return; const [x, y, w, h] = pos(e);
      p.x = x; p.y = y;
      if (!p.moved && Math.hypot((x - p.x0) * w, (y - p.y0) * h) > 14) p.moved = true;
      if (p.moved) this.dragTo(x, y);
      this.touch();
    });
    const up = (e) => {
      const p = this.ptr; if (!p || p.id !== e.pointerId) return; this.ptr = null;
      if (!p.moved && performance.now() - p.t0 < 450) this.tap(p.x, p.y);
      this.touch();
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', (e) => { if (this.ptr && this.ptr.id === e.pointerId) this.ptr = null; });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  touch() { this.idle = 0; this.auto = false; }
  /** screen (0..1) -> point on the light's surface: the nearer to the princess on screen, the closer behind her */
  pick(x, y, out) {
    const cam = this.engine.camera; this.ndc.set(x * 2 - 1, 1 - y * 2); this.ray.setFromCamera(this.ndc, cam);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    let z = 2.0, px = 0, py = 1;
    for (let i = 0; i < 7; i++) { const t = (z - o.z) / d.z; px = clamp(o.x + d.x * t, -3.5, 3.5); py = clamp(o.y + d.y * t, 0.25, 3.0); z = this.surfZ(px, py); }
    return out.set(px, py, z);
  }
  surfZ(x, y) { const prx = this.rig.pelvisPos.x, prz = this.rig.pelvisPos.z; return clamp(prz + 0.95 + 0.80 * Math.hypot(x - prx, (y - 1.15) * 0.8), 0.9, 3.5); }
  dragTo(x, y) { if (this.state === 'intro') this.setState('play'); this.pick(x, y, this.orbTarget); }
  tap(x, y) {
    if (this.state === 'intro') this.setState('play');
    if (this.state === 'play' && this.reachOK && this.readyT > 0.15) { this.startSteal(); return; }
    // on the orb -> split / merge
    _a.copy(this.orbPos).project(this.engine.camera);
    const dx = (x - (_a.x * 0.5 + 0.5)) * this.engine.cssW, dy = (y - (0.5 - _a.y * 0.5)) * this.engine.cssH;
    if (Math.hypot(dx, dy) < 70) { this.splitT = this.splitT > 0.5 ? 0 : 1; this.sparks.burst(this.orbPos, 16, { speed: 0.9, life: 0.8, size: 0.012 }); return; }
    this.pick(x, y, this.orbTarget);
  }

  setState(s) { this.state = s; this.stateT = 0; }

  // the secret cabinet remembers what was taken (also across visits)
  lootScale(c) { const R = c.userData.radius || 0.2, H = c.userData.height || 0.25; return Math.min(0.19 / R, 0.24 / H); }
  restoreLoot() {
    let list = [];
    try { list = JSON.parse(localStorage.getItem('p06.loot') || '[]'); } catch (e) { list = []; }
    if (!Array.isArray(list)) list = [];
    const slots = this.stage.cabinet.slots;
    list = list.filter((k) => Number.isInteger(k) && k >= 0 && k < HEADWEAR_COUNT).slice(-slots.length);
    for (const sl of slots) while (sl.children.length) sl.remove(sl.children[0]);
    list.forEach((kind, i) => {
      const c = makeHeadwear(kind); c.scale.setScalar(this.lootScale(c)); c.rotation.y = ((i * 37) % 11 - 5) * 0.05;
      slots[i].add(c);
    });
    this.loot = list; this.kept = list.length;
  }
  saveLoot(kind) {
    const n = this.stage.cabinet.slots.length;
    if (this.loot.length >= n) this.loot[(this.kept - 1) % n] = kind; else this.loot.push(kind);
    try { localStorage.setItem('p06.loot', JSON.stringify(this.loot)); } catch (e) { /* private mode: keep it for this visit only */ }
  }

  // ---------------------------------------------------------------- per-frame
  update(dt, time) {
    this.t += dt; this.stateT += dt; this.idle += dt;
    const rig = this.rig, king = this.king;
    // the persona needs the real wrists
    this.realWrist.L.copy(rig.side.L.wristW); this.realWrist.R.copy(rig.side.R.wristW);
    if (this.state === 'intro' && this.stateT > 5.5) this.setState('play');
    if (this.idle > (this.stolen ? 16 : 13) && !this.ptr) this.auto = true;
    for (let k = 0; k < 4; k++) G.uCandleCol.value[k].multiplyScalar(this.candleK);
    this.updateOrb(dt, time);
    this.updateReach(dt);
    this.updateSteal(dt, time);
    this.updateLoot(dt, time);
    // king watches her (or the place his crown used to be...)
    rig.headTop(_a); king.lookTarget.lerp(_b.set(_a.x, _a.y - 0.15, _a.z), Math.min(1, dt * 3));
    // cabinet
    const cab = this.stage.cabinet;
    const have = this.kept;
    const wantOpen = this.flying ? 1 : Math.min(0.85, have ? 0.30 + 0.05 * have : 0.0);
    this.cabOpen += (wantOpen - this.cabOpen) * Math.min(1, dt * 2); cab.setReveal(this.cabOpen);
    const wantGlow = this.flying ? 1 : (have ? 0.42 : 0.10) + 0.05 * Math.sin(time * 0.8);
    this.cabGlow += (wantGlow - this.cabGlow) * Math.min(1, dt * 2); cab.setGlow(this.cabGlow);
    this.sparks.update(dt, time);
    this.updateCamera(dt, time);
  }

  updateOrb(dt, time) {
    // unattended: the light goes looking for mischief by itself
    if (this.auto && this.state === 'play') {
      const s = this.rig.side.L.shoulderW;
      if (this.canSteal()) {
        _a.copy(this.crownW).sub(s).normalize(); _b.copy(s).addScaledVector(_a, -1.7); _b.y = clamp(_b.y - 0.1, 0.4, 2.4);
        _b.z = this.surfZ(_b.x, _b.y);
      } else _b.set(Math.sin(time * 0.21) * 2.3, 1.55 + 0.65 * Math.sin(time * 0.33 + 1), 2.2), _b.z = this.surfZ(_b.x, _b.y);
      _c.copy(_b).sub(this.orbTarget); const l = _c.length(); if (l > 1e-4) this.orbTarget.addScaledVector(_c, Math.min(1, 0.55 * dt / l));
    } else if (this.state === 'intro') {
      this.orbTarget.set(1.9 + 0.2 * Math.sin(time * 0.7), 2.25 + 0.1 * Math.sin(time * 1.1), 2.4);
    }
    // floaty spring
    const w = 8.5; _a.copy(this.orbTarget); _a.y += 0.035 * Math.sin(time * 1.7); _a.x += 0.02 * Math.sin(time * 1.1);
    this.orbVel.x += (w * w * (_a.x - this.orbPos.x) - 2 * w * this.orbVel.x) * dt; this.orbVel.y += (w * w * (_a.y - this.orbPos.y) - 2 * w * this.orbVel.y) * dt; this.orbVel.z += (w * w * (_a.z - this.orbPos.z) - 2 * w * this.orbVel.z) * dt;
    this.orbPos.addScaledVector(this.orbVel, dt);
    this.split += (this.splitT - this.split) * Math.min(1, dt * 5); this.splitAng += dt * 0.5;
    const d2 = _b.copy(this.orbPos).sub(this.rig.chestPos).lengthSq();
    const I = clamp(1.0 * (d2 + G.uOrbFall.value), 18, 50) * (0.97 + 0.03 * Math.sin(time * 9.0) * Math.sin(time * 5.3));
    if (this.split > 0.03) {
      G.uOrbCount.value = 3;
      for (let i = 0; i < 3; i++) {
        const a = this.splitAng + i * 2.0944; const r = 0.42 * this.split;
        G.uOrbPos.value[i].set(this.orbPos.x + Math.cos(a) * r, this.orbPos.y + Math.sin(a) * r * 0.8, this.orbPos.z + Math.sin(a * 0.7) * 0.05);
        const c = SUB_COL[i]; const k = I * lerp(0.36, 0.60, this.split); const m = 1 - this.split;
        G.uOrbCol.value[i].set(lerp(c[0], 1.0, m) * k, lerp(c[1], 0.9, m) * k, lerp(c[2], 0.75, m) * k);
        this.subs[i].visible = true; this.subs[i].position.copy(G.uOrbPos.value[i]);
      }
      this.orbGroup.visible = this.split < 0.5;
    } else {
      G.uOrbCount.value = 1; G.uOrbPos.value[0].copy(this.orbPos); G.uOrbCol.value[0].set(1.0 * I, 0.90 * I, 0.74 * I);
      for (const s of this.subs) s.visible = false; this.orbGroup.visible = true;
    }
    this.orbGroup.position.copy(this.orbPos);
    const pulse = 1 + 0.06 * Math.sin(time * 3.1) + (this.reachOK ? 0.18 * Math.sin(time * 9) : 0);
    this.orbHalo.scale.setScalar(pulse);
    // a few motes trail the light and settle
    if (Math.random() < dt * (3 + this.orbVel.length() * 10)) this.sparks.emit(this.orbPos, { speed: 0.12, life: 1.6, size: 0.007, grav: 0.25, col: [1, 0.85, 0.55] });
  }

  canSteal() { return this.king.hasCrown && this.kingReady && !this.headCrown && !this.flying && this.state === 'play'; }

  updateReach(dt) {
    const rig = this.rig, O = G.uOrbPos.value[0];
    let want = 0, ok = false;
    if (this.state === 'play' && this.canSteal()) {
      this.king.getCrownWorld(this.crownW);
      const C = this.crownW; let best = 9, bs = 'L';
      for (const k of ['L', 'R']) {
        const S = rig.side[k].shoulderW; _a.copy(C).sub(O); const t = clamp(_b.copy(S).sub(O).dot(_a) / _a.lengthSq(), 0.03, 0.97);
        _c.copy(O).addScaledVector(_a, t); const d = _c.distanceTo(S) + (k === 'R' ? 0.06 : 0);
        if (d < best) { best = d; bs = k; this.reachQ.copy(_c); this._t = t; }
      }
      // do not flip arms while already reaching
      if (this.pw < 0.15) this.pSide = bs; else { const S = rig.side[this.pSide].shoulderW; _a.copy(C).sub(O); const t = clamp(_b.copy(S).sub(O).dot(_a) / _a.lengthSq(), 0.03, 0.97); this.reachQ.copy(O).addScaledVector(_a, t); best = this.reachQ.distanceTo(S); this._t = t; }
      this.reachDist = best;
      // slide the grasp point further along the ray, behind her as seen from the light: the arm that only exists in
      // the shadow passes then never darkens her own face or bodice, and its shadow still lands on the crown's
      { _a.copy(C).sub(O); const rl = _a.length(); _a.multiplyScalar(1 / rl); const mr = 0.475 * 1.85 + 0.04;
        const ex = Math.min(0.40, Math.sqrt(Math.max(0, mr * mr - best * best)), Math.max(0, rl * (0.95 - this._t)));
        this.reachQ.addScaledVector(_a, ex); this.reachLen = Math.hypot(best, ex); }
      const away = this.reachQ.distanceTo(O);
      want = sstep(2.0, 0.95, best) * sstep(0.2, 0.4, away);
      ok = best < 0.86 && away > 0.3 && this._t > 0.04 && this._t < 0.96;
    }
    if (this.state === 'play') {
      this.pw += (want - this.pw) * Math.min(1, dt * 4);
      const S = rig.side[this.pSide].shoulderW;
      // wrist sits a little short of the ray so that the palm covers it
      const sc = clamp((this.reachLen || this.reachDist) / 0.46, 1, 1.85);
      _a.copy(this.reachQ).sub(S); const l = _a.length() || 1; const reach = Math.min(l, 0.475 * 1.85 + 0.09);
      _a.multiplyScalar((reach - 0.075 * sc) / l).add(S);
      this.pTarget.copy(this.realWrist[this.pSide]).lerp(_a, this.pw);
      this.pScale = lerp(1, sc, this.pw);
      this.pPalm.copy(this.crownW).sub(O).normalize();
      this.reachOK = ok && this.pw > 0.8;
      if (this.reachOK) { this.readyT += dt; this.notReadyT = 0; } else { this.notReadyT += dt; if (this.notReadyT > 0.3) this.readyT = 0; }
      // greedy fingers: open wide and wiggle when the shadows meet
      this.pCurl += ((this.reachOK ? -0.9 : -0.35) - this.pCurl) * Math.min(1, dt * 6);
      this.pWave = this.reachOK ? this.t * 9 : this.t * 3;
      if (this.reachOK) {
        // twinkles on the real crown invite a tap
        if (Math.random() < dt * 14) { _a.copy(this.crownW); _a.x += (Math.random() - 0.5) * 0.4; _a.y += (Math.random() - 0.3) * 0.35; _a.z += 0.15; this.sparks.emit(_a, { speed: 0.1, life: 0.8, size: 0.016, grav: -0.1, col: [1, 0.9, 0.6] }); }
        if (this.readyT > (this.auto ? 3.0 : 9.0)) this.startSteal();
      }
    }
  }

  startSteal() {
    if (!this.canSteal()) return;
    this.setState('grab'); this.grabQ.copy(this.reachQ); this.carryU = 0;
    this.sparks.burst(this.crownW, 10, { speed: 0.5, life: 0.6, size: 0.014 });
  }

  updateSteal(dt, time) {
    const rig = this.rig, O = G.uOrbPos.value[0], st = this.stateT;
    if (this.state === 'grab') {
      // fingers close on the crown's shadow
      this.pw = Math.min(1, this.pw + dt * 4);
      this.pCurl = lerp(-0.9, 0.55, sstep(0.12, 0.5, st)); this.pWave = 0;
      if (st > 0.55 && !this.ghost) {
        const c = this.king.steal(); this.kingReady = false;
        if (c) {
          this.ghost = c; c.traverse((m) => { if (m.isMesh) setCast(m, { main: false }); });
          this.sparks.burst(this.crownW, 46, { speed: 1.5, life: 1.0, size: 0.022, col: [1, 0.88, 0.55], settle: true, grav: 1.2 });
          this.sparks.burst(this.crownW, 18, { speed: 0.5, life: 1.4, size: 0.03, grav: -0.2, col: [1, 1, 0.9] });
          this.ghostScale0 = this.grabQ.distanceTo(O) / Math.max(0.5, this.crownW.distanceTo(O));
          this.ghostR = c.userData.radius || 0.2; this.ghostQ0 = c.quaternion.clone();
        }
      }
      if (st > 0.8) this.setState('carry');
    } else if (this.state === 'carry') {
      const u = sstep(0, 1.7, st); this.carryU = u;
      const S = rig.side[this.pSide].shoulderW;
      rig.headTop(_a); _a.y += 0.10;                    // above her real head, on the far side from the light
      _d.copy(_a).sub(O).normalize(); _a.addScaledVector(_d, 0.22 * (1 - sstep(0.75, 1.0, u)));
      _b.copy(this.grabQ).lerp(_a, u); _b.y += 0.35 * Math.sin(Math.PI * u) * (1 - u * 0.5);
      // wrist target: short of the carried point
      _c.copy(_b).sub(S); const l = _c.length() || 1; const sc = clamp(l / 0.46, 1, 1.85);
      this.pScale = sc; this.pTarget.copy(S).addScaledVector(_c, Math.max(0.2, (Math.min(l, 0.96) - 0.07 * sc)) / l);
      this.pCurl = 0.55; this.pPalm.set(0, -1, 0).lerp(_d.copy(this.crownW).sub(O).normalize(), 1 - u).normalize();
      if (st > 1.75) {
        // the real crown appears on her head
        const c = this.ghost; this.ghost = null;
        if (c) {
          rig.B.head.add(c); const sc2 = 0.070 / (this.ghostR || 0.2);
          c.position.set(0, 0.146, -0.012); c.quaternion.identity(); c.rotation.set(-0.10, 0, 0); c.scale.setScalar(sc2); c.userData.seat = sc2;
          c.traverse((m) => { if (m.isMesh) setCast(m, {}); });
          this.headCrown = c; this.onHeadT = 0; this.stolen++;
          rig.headTop(_a); this.sparks.burst(_a, 60, { speed: 1.3, life: 1.3, size: 0.02, col: [1, 0.85, 0.5], settle: true, grav: 1.0, up: 0.5 });
          this.sparks.burst(_a, 20, { speed: 0.4, life: 1.6, size: 0.028, grav: -0.15, col: [1, 0.8, 0.95] });
        }
        this.setState('bow');
        this.dancer.reverence(() => { if (this.state === 'bow') this.setState('play'); });
      }
    } else if (this.state === 'bow') {
      this.pw = Math.max(0, this.pw - dt * 2.2); this.pScale = lerp(1, this.pScale, 0.9); this.pTarget.lerp(this.realWrist[this.pSide], Math.min(1, dt * 6)); this.pCurl += (0 - this.pCurl) * Math.min(1, dt * 4);
      if (st > 9) this.setState('play');
    }
  }

  // crown on her head for a while, then it slips away to the secret cabinet and stays there
  updateLoot(dt, time) {
    const c = this.headCrown;
    if (c) {
      this.onHeadT += dt;
      const k = Math.min(1, this.onHeadT / 0.5); const b = Math.sin(k * Math.PI * 2.5) * (1 - k) * 0.25; c.scale.setScalar(c.userData.seat * (1 + b));
      if (Math.random() < dt * 5) { c.getWorldPosition(_a); _a.x += (Math.random() - 0.5) * 0.12; _a.y += 0.03 + Math.random() * 0.08; this.sparks.emit(_a, { speed: 0.05, life: 0.9, size: 0.009, grav: -0.05 }); }
      if (this.onHeadT > 11 && this.state === 'play' && !this.dancer.bowing) {
        this.engine.scene.attach(c); this.headCrown = null;
        this.kept++;
        const slot = this.stage.cabinet.slots[(this.kept - 1) % this.stage.cabinet.slots.length];
        this.saveLoot(c.userData.kind | 0);
        this.flying = { c, slot, t: 0, p0: c.position.clone(), q0: c.quaternion.clone(), s0: c.scale.x, s1: this.lootScale(c) };
        this.sparks.burst(c.position, 24, { speed: 0.8, life: 1.0, size: 0.016 });
      }
    }
    const f = this.flying;
    if (f) {
      f.t += dt; const u = sstep(0, 2.6, f.t);
      f.slot.getWorldPosition(_a); f.slot.getWorldQuaternion(_q);
      _b.copy(f.p0).lerp(_a, u); _b.y += 1.3 * Math.sin(Math.PI * u) * (1 - 0.3 * u);
      f.c.position.copy(_b); f.c.scale.setScalar(lerp(f.s0, f.s1, u));
      _q2.setFromAxisAngle(_up, (1 - u) * 9.0); f.c.quaternion.copy(f.q0).slerp(_q, u).multiply(_q2);
      if (Math.random() < dt * 60) this.sparks.emit(_b, { speed: 0.25, life: 1.3, size: 0.013, grav: 0.6, settle: Math.random() < 0.5, col: [1, 0.86, 0.5] });
      if (f.t >= 2.6) {
        while (f.slot.children.length) f.slot.remove(f.slot.children[0]);
        f.slot.add(f.c); f.c.position.set(0, 0, 0); f.c.quaternion.identity(); f.c.rotation.y = (Math.random() - 0.5) * 0.5; f.c.scale.setScalar(f.s1);
        this.sparks.burst(_a, 30, { speed: 0.7, life: 1.2, size: 0.016 });
        this.flying = null;
      }
    }
  }

  // ---------------------------------------------------------------- shadow persona (only exists while the shadow maps render)
  preShadow() {
    this._applied = false;
    if (this.pw < 0.01) return;
    const rig = this.rig, s = rig.side[this.pSide];
    rig.solveArm(s, this.dancer.pose, this.pTarget, { scale: this.pScale, curl: this.pCurl, spread: 1.4, wave: this.pWave * (this.state === 'play' ? 1 : 0), flex: 0.05, palm: this.pPalm });
    rig.applyArm(s); this._applied = true;
    this.handC.copy(s.wristW).addScaledVector(s.fingerDirW, 0.075 * this.pScale);
    const g = this.ghost;
    if (g) {
      const O = G.uOrbPos.value[0];
      const u = this.state === 'carry' ? this.carryU : 0;
      const seat = 0.070 / (this.ghostR || 0.2);
      if (u < 0.86) { g.position.copy(this.handC).addScaledVector(s.palmW, 0.02); }
      else { rig.headTop(_a); _a.y -= 0.02; g.position.copy(this.handC).lerp(_a, sstep(0.86, 1.0, u)); }
      g.scale.setScalar(lerp(this.ghostScale0, seat, sstep(0.0, 0.9, u)));
      g.quaternion.copy(this.ghostQ0).slerp(_q.copy(rig.headQ), u);
    }
  }
  postShadow() {
    if (!this._applied) return;
    const rig = this.rig, s = rig.side[this.pSide];
    rig.solveArm(s, this.dancer.pose); rig.applyArm(s);
  }

  // ---------------------------------------------------------------- camera
  updateCamera(dt, time) {
    let mode = 'wide';
    if (this.state === 'intro') mode = this.stateT < 2.6 ? 'intro' : 'wide';
    else if (this.state === 'grab' || this.state === 'carry') mode = 'steal';
    else if (this.state === 'bow') mode = this.stateT < 5.2 ? 'bow' : 'wide';
    else if (this.flying) mode = 'cab';
    const c = CAM[mode], cam = this.cam;
    cam.tp.set(...c.p); cam.tl.set(...c.l); cam.tf = c.f;
    const px = this.rig.pelvisPos.x;
    if (mode === 'wide' || mode === 'steal') { cam.tp.x += Math.sin(time * 0.13) * 0.16 + px * 0.15; cam.tp.y += Math.sin(time * 0.17) * 0.04; cam.tl.x += px * 0.25; }
    if (mode === 'bow' || mode === 'intro') { cam.tl.x += px; cam.tp.x += px; this.rig.headTop(_a); if (mode === 'intro') { cam.tl.y = _a.y - 0.13; cam.tp.y = _a.y - 0.10; } }
    const r = 1 - Math.exp(-dt * (mode === 'intro' ? 4 : (this.camMode === 'intro' ? 0.9 : 1.7)));
    if (mode !== 'intro') this.camMode = mode === 'wide' && this.stateT > 6 ? 'wide' : this.camMode;
    if (this.state !== 'intro') this.camMode = mode;
    cam.p.lerp(cam.tp, r); cam.l.lerp(cam.tl, r); cam.f += (cam.tf - cam.f) * r;
    this.applyCamera();
  }
  applyCamera() {
    const c = this.engine.camera, cam = this.cam;
    c.position.copy(cam.p); c.lookAt(cam.l);
    // keep the horizontal field on narrow (portrait-ish) windows
    const asp = c.aspect; const f = asp < 1.25 ? 2 * Math.atan(Math.tan(cam.f * Math.PI / 360) * 1.25 / asp) * 180 / Math.PI : cam.f;
    if (Math.abs(c.fov - f) > 1e-3) { c.fov = f; c.updateProjectionMatrix(); }
  }
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _up = new V3(0, 1, 0);

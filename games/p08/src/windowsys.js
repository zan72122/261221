// 窓: ひび割れたガラス片の管理（割れる波、落下、運ばれる、はまる）
import { THREE } from './gl.js';
import { WIN, FLOOR_AREA } from './world.js';
import { buildDesign } from './design.js';
import { fracture, chooseFallen } from './fracture.js';
import { glassMaterial, cellGeometry, lineCanvas } from './glass.js';
import { rng, lerp, clamp, ease, easeOut, smooth } from './util.js';

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _e = new THREE.Euler();
const QI = new THREE.Quaternion();

export class WindowSys {
  constructor(scene) {
    this.group = new THREE.Group(); this.group.position.copy(WIN.C); this.group.name = 'window';
    scene.add(this.group);
    this.design = buildDesign(7);
    this.crackTex = lineCanvas(1024); this.inlay = lineCanvas(1024);
    this.mat = glassMaterial({ design: this.design.tex, mask: this.design.mask, crack: this.crackTex.tex, inlay: this.inlay.tex });
    this.cells = []; this.fr = null; this.changed = true; this.tShatter = -1e9;
    this.floorY = -WIN.C.y + WIN.T / 2 + 0.0015;
  }

  // 新しい割れ方でガラス片を作る（割れる前は1枚に見える）
  build(impact, seed) {
    for (const c of this.cells) { this.group.remove(c.mesh); c.mesh.geometry.dispose(); }
    this.cells = [];
    const fr = this.fr = fracture(WIN.R, impact, seed);
    const R = rng(seed * 7 + 3);
    for (const cd of fr.cells) {
      const mesh = new THREE.Mesh(cellGeometry(cd), this.mat);
      mesh.position.set(cd.cx, cd.cy, 0);
      mesh.layers.set(1); mesh.layers.enable(3);
      const size = Math.sqrt(cd.area);
      const cell = {
        id: cd.id, d: cd, mesh, state: 'intact', crack: 0, tCrack: 1e9, lit: 1, flash: 0, beacon: 0, size,
        tilt: [R.range(-1, 1) * 0.010 / Math.max(0.12, size) * 0.12, R.range(-1, 1) * 0.010 / Math.max(0.12, size) * 0.12], dz: R.range(-0.0008, 0.0010),
        home: new THREE.Vector3(cd.cx, cd.cy, 0), fallen: false, rnd: R(), spinAxis: new THREE.Vector3(R.range(-1, 1), R.range(-1, 1), R.range(-0.5, 0.5)).normalize(),
        from: new THREE.Vector3(), to: new THREE.Vector3(), qFrom: new THREE.Quaternion(), qTo: new THREE.Quaternion(), t0: 0, dur: 1,
      };
      mesh.onBeforeRender = (r, s, cam, geo, mat) => { if (mat.uniforms.uCell) { mat.uniforms.uCell.value.set(cell.lit, cell.flash, cell.beacon, 0); mat.uniformsNeedUpdate = true; } };
      mesh.userData.cell = cell;
      this.group.add(mesh); this.cells.push(cell);
    }
    this.crackTex.clear(); this.crackTex.tex.needsUpdate = true;
    this.mat.uniforms.uHairline.value = 0;
    this.changed = true;
    return fr;
  }

  // 前の夜までに継いだ金の線を、ガラスにうめこまれた線として描く
  bakeInlay(rounds) {
    this.inlay.clear();
    const ctx = this.inlay.ctx;
    for (const r of rounds) {
      const fr = fracture(WIN.R, r.impact, r.seed);
      ctx.shadowColor = 'rgba(255,255,255,0.9)'; ctx.shadowBlur = 3;
      for (const e of fr.edges) this.inlay.draw(e.pts, e.kind === 'hair' ? 0.0045 : 0.0078, 1);
      ctx.shadowBlur = 0;
    }
    this.inlay.tex.needsUpdate = true; this.changed = true;
  }

  // 割れる: 当たった点から波のようにひびが走り、えらばれたかけらが床へ落ちる
  shatter(time, count, seed) {
    const fr = this.fr, R = rng(seed * 13 + 1);
    this.tShatter = time;
    const fallenIds = chooseFallen(fr, count, seed);
    // 落ちる場所（重ならないようにばらまく）
    const spots = [];
    for (let i = 0; i < fallenIds.length; i++) {
      let best = null, bd = -1;
      for (let k = 0; k < 40; k++) {
        const p = [R.range(FLOOR_AREA.x0, FLOOR_AREA.x1), R.range(FLOOR_AREA.z0, FLOOR_AREA.z1)];
        let d = 1e9; for (const s of spots) d = Math.min(d, Math.hypot(s[0] - p[0], s[1] - p[1]));
        if (d > bd) { bd = d; best = p; }
      }
      spots.push(best);
    }
    spots.sort((a, b) => a[0] - b[0]);
    const fall = fallenIds.map((id) => this.cells[id]).sort((a, b) => a.d.cx - b.d.cx);
    for (const c of this.cells) c.tCrack = time + c.d.dist / 2.6 + c.rnd * 0.04;
    fall.forEach((c, i) => {
      c.fallen = true; c.state = 'cracked';
      c.tFall = c.tCrack + 0.10 + R.range(0, 0.35);
      c.to.set(spots[i][0] - WIN.C.x, this.floorY, spots[i][1]);
      _e.set(-Math.PI / 2, R.range(-Math.PI, Math.PI), 0, 'YXZ');   // 前の面を上にして寝かせ、向きはばらばら
      c.qTo.setFromEuler(_e);
      c.spin = R.range(2.5, 5.0) * R.sign();
    });
    for (const c of this.cells) if (!c.fallen) c.state = 'cracked';
    // 細いひびの線
    for (const e of fr.edges) if (e.kind === 'hair') this.crackTex.draw(e.pts, 0.0026, 1);
    this.crackTex.tex.needsUpdate = true;
    return fall;
  }

  fallenCells() { return this.cells.filter((c) => c.fallen); }
  worldPos(c, out = new THREE.Vector3()) { return out.copy(c.mesh.position).add(WIN.C); }

  // かけらを運ぶ（世界座標と向き）
  carry(c, wp, quat, k) {
    c.state = 'carried';
    _v.copy(wp).sub(WIN.C);
    c.mesh.position.lerp(_v, k); c.mesh.quaternion.slerp(quat, k);
  }
  // もとの場所へ飛んで、はまる
  send(c, time) {
    c.state = 'returning'; c.t0 = time; c.from.copy(c.mesh.position); c.qFrom.copy(c.mesh.quaternion);
    c.dur = clamp(c.from.distanceTo(c.home) * 0.9 + 0.35, 0.45, 1.1);
  }

  update(time, dt) {
    let changed = false;
    const hl = smooth(0.1, 0.9, time - this.tShatter);
    if (this.mat.uniforms.uHairline.value !== hl) { this.mat.uniforms.uHairline.value = hl; changed = true; }
    const events = [];
    for (const c of this.cells) {
      const m = c.mesh;
      if (c.flash > 0) { c.flash = Math.max(0, c.flash - dt * 1.3); changed = true; }
      const bT = c.state === 'floor' ? 0.42 + 0.30 * Math.sin(time * 2.6 + c.rnd * 6.283) : c.state === 'carried' ? 0.30 : 0;
      c.beacon += (bT - c.beacon) * Math.min(1, dt * 5);
      if (c.state === 'cracked' || c.state === 'fixed') {
        const k = c.state === 'fixed' ? 1 : smooth(0, 0.14, time - c.tCrack);
        if (k !== c.crack) { c.crack = k; changed = true; if (c.crackEv !== true && k > 0) { c.crackEv = true; events.push({ type: 'crack', cell: c }); } }
        // 割れた瞬間は少し大きくずれて、すぐ落ちつく
        const kick = c.state === 'fixed' ? 0 : Math.exp(-Math.max(0, time - c.tCrack) * 9.0) * k * 2.5;
        m.rotation.set(c.tilt[0] * (k + kick), c.tilt[1] * (k + kick), 0);
        m.position.set(c.home.x, c.home.y, c.dz * (k + kick));
        const s = 1 - (0.0016 / c.size) * k; m.scale.set(s, s, 1);
        if (c.fallen && c.state === 'cracked' && time >= c.tFall) {
          c.state = 'falling'; c.t0 = time; c.from.copy(m.position); c.qFrom.copy(m.quaternion);
          const h = c.from.y - c.to.y; c.dur = Math.sqrt(2 * h / 7.5) + 0.06;
          m.layers.disable(3); m.layers.enable(4); c.lit = 0; changed = true;
          events.push({ type: 'fall', cell: c });
        }
      } else if (c.state === 'falling') {
        const t = time - c.t0, T1 = c.dur, Tb = 0.30;
        if (t < T1) {
          const u = t / T1, vy0 = 0.5, g = 2 * ((c.from.y - c.to.y) + vy0 * T1) / (T1 * T1);
          const eu = 1 - Math.pow(1 - u, 1.6);
          m.position.set(lerp(c.from.x, c.to.x, eu * 0.94), c.from.y + vy0 * t - 0.5 * g * t * t, lerp(c.from.z, c.to.z, eu * 0.94));
          _q.slerpQuaternions(c.qFrom, c.qTo, ease(Math.min(1, u * 1.15)));
          _q2.setFromAxisAngle(c.spinAxis, c.spin * (1 - u) * (1 - u) * Math.sin(Math.PI * Math.min(1, u * 1.1)));
          m.quaternion.copy(_q).multiply(_q2);
        } else if (t < T1 + Tb) {
          const u = (t - T1) / Tb;
          if (!c.hit) { c.hit = true; events.push({ type: 'land', cell: c }); }
          m.position.set(lerp(c.to.x * 0.94 + c.from.x * 0.06, c.to.x, u), c.to.y + 0.07 * Math.sin(Math.PI * u), lerp(c.to.z * 0.94 + c.from.z * 0.06, c.to.z, u));
          _q2.setFromAxisAngle(c.spinAxis, 0.35 * Math.sin(Math.PI * u) * (1 - u));
          m.quaternion.copy(c.qTo).multiply(_q2);
        } else { m.position.copy(c.to); m.quaternion.copy(c.qTo); c.state = 'floor'; events.push({ type: 'rest', cell: c }); }
        m.scale.set(1, 1, 1);
      } else if (c.state === 'returning') {
        const u = clamp((time - c.t0) / c.dur, 0, 1), eu = ease(u);
        m.position.lerpVectors(c.from, c.home, eu);
        m.position.z += 0.16 * Math.sin(Math.PI * eu) * (1 - eu * 0.5);      // 手前から吸いこまれる
        _q.copy(QI); m.quaternion.slerpQuaternions(c.qFrom, _q, easeOut(u));
        if (u >= 1) {
          c.state = 'fixed'; c.flash = 1; c.lit = 1; c.crack = 1;
          m.layers.enable(3); m.layers.disable(4); changed = true;
          events.push({ type: 'fixed', cell: c });
        }
      }
    }
    if (changed) this.changed = true;
    return events;
  }
}

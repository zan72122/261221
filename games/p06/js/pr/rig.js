// Princess rig: bones + a pose solver (IK legs/arms, FK spine/head/fingers).  A pose is a flat object of numbers (see POSE0).
import { THREE } from '../core.js';
import { J, BONES, BI, ARM_DIR, HAND_V, FINGERS, FINGER_NAMES, handDirToWorld, UPPER_LEN, FORE_LEN, THIGH_LEN, SHIN_LEN, BRAID_N } from './skel.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
export const HEAD_SCALE = 1.10;
const DEG = Math.PI / 180;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// quaternion of the orthonormal frame [d, h', d x h'] (h orthogonalised against d)
function basisQ(d, h, out) {
  _a.copy(d).normalize();
  _b.copy(h).addScaledVector(_a, -h.dot(_a));
  if (_b.lengthSq() < 1e-10) { _b.set(0, 0, 1).addScaledVector(_a, -_a.z); if (_b.lengthSq() < 1e-6) _b.set(1, 0, 0).addScaledVector(_a, -_a.x); }
  _b.normalize(); _c.crossVectors(_a, _b);
  _m.makeBasis(_a, _b, _c);
  return out.setFromRotationMatrix(_m);
}
const eul = new THREE.Euler();
function qYPR(yaw, pitch, roll, out) { eul.set(pitch, yaw, roll, 'YXZ'); return out.setFromEuler(eul); }

/** Default pose (fifth position, arms low).  Angles in radians, lengths in metres.
 *  Sided values use "outward positive" so symmetric poses read the same for both sides. */
export const POSE0 = {
  rx: 0, rz: 0, ryaw: 0,                       // dancer frame on the stage
  pw: 0.5, pdx: 0, pdz: 0, plie: 0, rise: 0, sup: 1, pyaw: 0, ppitch: 0, proll: 0,
  syaw: 0, spitch: 0, sroll: 0,                // upper body relative to the pelvis
  hyaw: 0, hpitch: 0, hroll: 0,                // head relative to the chest
  // arms: wrist target relative to the shoulder in the chest frame (x outward, y up, z forward), elbow pole, hand flex, palm roll, finger curl
  aLx: -0.085, aLy: -0.395, aLz: 0.165, aLpx: 1, aLpy: 0.05, aLpz: 0.25, aLf: 0.22, aLr: 0, aLc: 0,
  aRx: -0.085, aRy: -0.395, aRz: 0.165, aRpx: 1, aRpy: 0.05, aRpz: 0.25, aRf: 0.22, aRr: 0, aRc: 0,
  // legs: ball-of-foot target in the dancer frame (x outward, z forward), lift above the floor, pointe 0..1, turn-out yaw, knee yaw, support 0..1
  lLx: 0.128, lLz: -0.025, lLh: 0, lLp: 0, lLy: 1.05, lLk: 1.05, lLs: 1,
  lRx: 0.128, lRz: 0.055, lRh: 0, lRp: 0, lRy: 1.05, lRk: 1.05, lRs: 1,
};
export const POSE_KEYS = Object.keys(POSE0);

export class Rig {
  constructor() {
    this.root = new THREE.Group(); this.root.name = 'princessRig';
    this.bones = BONES.map((b) => { const o = new THREE.Bone(); o.name = b.name; return o; });
    this.rest = BONES.map((b) => V(b.pos));
    BONES.forEach((b, i) => {
      const o = this.bones[i];
      if (b.parent) { const pi = BI[b.parent]; this.bones[pi].add(o); o.position.copy(this.rest[i]).sub(this.rest[pi]); } else { this.root.add(o); o.position.copy(this.rest[i]); }
    });
    this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(this.bones);
    this.bones[BI.head].scale.setScalar(HEAD_SCALE);
    this.wq = BONES.map(() => new THREE.Quaternion());      // world quaternions (bind = identity)
    this.parent = BONES.map((b) => (b.parent ? BI[b.parent] : -1));
    this.B = {}; BONES.forEach((b, i) => { this.B[b.name] = this.bones[i]; });
    // rest-frame helpers
    this.side = {};
    for (const [sfx, sg] of [['L', 1], ['R', -1]]) {
      const m = (a) => new THREE.Vector3(a[0] * sg, a[1], a[2]);
      const hip = m(J.hip), knee = m(J.knee), ankle = m(J.ankle), ball = m(J.ball), tip = m(J.toeTip);
      const t0 = knee.clone().sub(hip).normalize(), s0 = ankle.clone().sub(knee).normalize();
      const armD = m(ARM_DIR), palmN = m(HAND_V).multiplyScalar(-1);
      const s = {
        sg, sfx,
        hipOff: hip.clone().sub(V(J.hips)), a2b: ball.clone().sub(ankle), b2t: tip.clone().sub(ball),
        thighInv: basisQ(t0, X, new THREE.Quaternion()).invert(), shinInv: basisQ(s0, X, new THREE.Quaternion()).invert(),
        clavOff: m(J.clav).sub(V(J.chest)), shOff: m(J.shoulder).sub(m(J.clav)),
        armInv: new THREE.Quaternion(), handInv: basisQ(armD, palmN, new THREE.Quaternion()).invert(),
        fingers: [],
        ids: { thigh: BI['thigh' + sfx], shin: BI['shin' + sfx], foot: BI['foot' + sfx], toe: BI['toe' + sfx], clav: BI['clav' + sfx], upper: BI['upperArm' + sfx], fore: BI['foreArm' + sfx], hand: BI['hand' + sfx] },
        // outputs
        ankleW: new THREE.Vector3(), ballW: new THREE.Vector3(), hipW: new THREE.Vector3(), shoulderW: new THREE.Vector3(), wristW: new THREE.Vector3(), handQ: new THREE.Quaternion(), elbowW: new THREE.Vector3(),
        footQ: new THREE.Quaternion(), shinQ: new THREE.Quaternion(), palmW: new THREE.Vector3(), fingerDirW: new THREE.Vector3(),
      };
      // arm rest frame: pole0 = -Z  ->  hinge0 = pole0 x dir0
      const h0 = new THREE.Vector3(0, 0, -1).cross(armD).normalize();
      basisQ(armD, h0, s.armInv).invert();
      // fingers: curl axes (rotate the finger towards the palm) and splay axis
      const palmC = [58, -16, 6];
      FINGERS.forEach((f, fi) => {
        const dirW = V(handDirToWorld(f.dir, sg)).normalize();
        let toward;
        if (fi === 0) { const tp = f.joints[3]; toward = V(handDirToWorld([palmC[0] - tp[0], palmC[1] - tp[1], palmC[2] - tp[2]], sg)).normalize(); } else toward = palmN.clone();
        const axis = dirW.clone().cross(toward).normalize();
        const splay = dirW.clone().cross(axis).normalize();
        s.fingers.push({ axis, splay, ids: [0, 1, 2].map((k) => BI[`${FINGER_NAMES[fi]}${k}${sfx}`]) });
      });
      this.side[sfx] = s;
    }
    this.pelvisPos = new THREE.Vector3(); this.pelvisQ = new THREE.Quaternion(); this.chestQ = new THREE.Quaternion(); this.chestPos = new THREE.Vector3();
    this.headQ = new THREE.Quaternion();
    this.breath = 0;        // -1..1, set by the animator
    this._qs = new THREE.Quaternion(); this._qc = new THREE.Quaternion(); this._qn = new THREE.Quaternion();
  }

  // ---- 2-bone IK: returns world quats for both segments. pole = unit hint for the middle joint.
  _ik(H, A, l1, l2, pole, inv1, inv2, q1, q2, midOut) {
    const d = _d.copy(A).sub(H); let dist = d.length();
    const dn = _e.copy(d).multiplyScalar(1 / Math.max(dist, 1e-6));
    dist = Math.min(dist, (l1 + l2) * 0.9995); dist = Math.max(dist, Math.abs(l1 - l2) + 0.002);
    const ca = Math.min(1, Math.max(-1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)));
    const sa = Math.sqrt(1 - ca * ca);
    const pp = new THREE.Vector3().copy(pole).addScaledVector(dn, -pole.dot(dn));
    if (pp.lengthSq() < 1e-8) pp.set(0, 0, 1).addScaledVector(dn, -dn.z);
    pp.normalize();
    const mid = midOut || new THREE.Vector3();
    mid.copy(H).addScaledVector(dn, l1 * ca).addScaledVector(pp, l1 * sa);
    const end = new THREE.Vector3().copy(H).addScaledVector(dn, dist);
    const hinge = new THREE.Vector3().crossVectors(pp, dn).normalize();
    const t1 = new THREE.Vector3().copy(mid).sub(H).normalize(), s1 = end.sub(mid).normalize();
    basisQ(t1, hinge, q1).multiply(inv1);
    basisQ(s1, hinge, q2).multiply(inv2);
    return mid;
  }

  /** Solve the whole body for pose p. */
  solve(p) {
    const wq = this.wq;
    const cy = Math.cos(p.ryaw), sy = Math.sin(p.ryaw);
    // --- pelvis orientation
    qYPR(p.ryaw + p.pyaw, p.ppitch, p.proll, this.pelvisQ);
    wq[BI.hips].copy(this.pelvisQ);
    // --- feet targets
    const L = this.side.L, R = this.side.R;
    for (const s of [L, R]) {
      const k = s.sfx;
      const fx = s.sg * p['l' + k + 'x'], fz = p['l' + k + 'z'];
      s.ballW.set(p.rx + fx * cy + fz * sy, 0, p.rz - fx * sy + fz * cy);
      s.lift = p['l' + k + 'h']; s.pt = p['l' + k + 'p']; s.sup = p['l' + k + 's'];
      s.footYaw = p.ryaw + s.sg * p['l' + k + 'y']; s.kneeYaw = p.ryaw + s.sg * p['l' + k + 'k'];
    }
    // --- pelvis position (horizontal): between the feet by weight
    const px = L.ballW.x + (R.ballW.x - L.ballW.x) * p.pw + p.pdx * cy + p.pdz * sy;
    const pz = L.ballW.z + (R.ballW.z - L.ballW.z) * p.pw - p.pdx * sy + p.pdz * cy;
    // --- feet: floor-mode orientation and ankle position
    let ySolved = 1e9, anySup = 0;
    for (const s of [L, R]) {
      const pf = s.pt * 82 * DEG;
      qYPR(s.footYaw, pf, 0, s.footQ);                       // +pitch about X sends the toes down
      s.toePitch = -pf * (1 - sstep(0.55, 1.0, s.pt));
      _q.setFromAxisAngle(X, s.toePitch); _q2.copy(s.footQ).multiply(_q);
      const tipRel = _a.copy(s.b2t).applyQuaternion(_q2);
      const by = s.lift + Math.max(0.022, 0.020 - tipRel.y);
      s.ballW.y = by;
      s.ankleW.copy(s.a2b).applyQuaternion(s.footQ).multiplyScalar(-1).add(s.ballW);
      // hip joint horizontal position
      s.hipW.copy(s.hipOff).applyQuaternion(this.pelvisQ); s.hipW.x += px; s.hipW.z += pz;   // y relative for now
      if (s.sup > 0.5) {
        const h = Math.hypot(s.hipW.x - s.ankleW.x, s.hipW.z - s.ankleW.z);
        const len = (THIGH_LEN + SHIN_LEN) * (1 - 0.0035 - p.plie * 0.21);
        const y = s.ankleW.y + Math.sqrt(Math.max(len * len - h * h, 0.01)) - s.hipW.y;
        ySolved = Math.min(ySolved, y); anySup = 1;
      }
    }
    const yStand = J.hips[1] - 0.004;
    const py = (anySup ? ySolved : yStand) * p.sup + yStand * (1 - p.sup) + p.rise;
    this.pelvisPos.set(px, py, pz);
    this.B.hips.position.copy(this.pelvisPos);
    // --- legs
    for (const s of [L, R]) {
      s.hipW.y += py;
      const pole = new THREE.Vector3(Math.sin(s.kneeYaw), 0.0, Math.cos(s.kneeYaw));
      const air = sstep(0.03, 0.12, s.lift) * (1 - s.sup);
      let ankle = s.ankleW;
      for (let it = 0; it < (air > 0.01 ? 3 : 1); it++) {
        this._ik(s.hipW, ankle, THIGH_LEN, SHIN_LEN, pole, s.thighInv, s.shinInv, wq[s.ids.thigh], wq[s.ids.shin]);
        if (air > 0.01) {
          // pointed foot continues the line of the shin
          _q.setFromAxisAngle(X, 66 * DEG * Math.max(s.pt, 0.3)); _q2.copy(wq[s.ids.shin]).multiply(_q);
          qYPR(s.footYaw, s.pt * 82 * DEG, 0, s.footQ).slerp(_q2, air);
          s.toePitch = (-s.pt * 82 * DEG * (1 - sstep(0.55, 1.0, s.pt))) * (1 - air) + 0.30 * air * s.pt;
          s.ankleW.copy(s.a2b).applyQuaternion(s.footQ).multiplyScalar(-1).add(s.ballW);
        }
      }
      wq[s.ids.foot].copy(s.footQ);
      _q.setFromAxisAngle(X, s.toePitch); wq[s.ids.toe].copy(s.footQ).multiply(_q);
      s.shinQ.copy(wq[s.ids.shin]);
    }
    // --- spine, chest
    const br = this.breath;
    qYPR(p.syaw * 0.40, p.spitch * 0.45, p.sroll * 0.45, _q); this._qs.copy(this.pelvisQ).multiply(_q);
    qYPR(p.syaw * 0.60, p.spitch * 0.55 - 0.012 * br, p.sroll * 0.55, _q); this._qc.copy(this._qs).multiply(_q);
    wq[BI.spine].copy(this._qs); wq[BI.chest].copy(this._qc); this.chestQ.copy(this._qc);
    const spineW = _a.copy(this.rest[BI.spine]).sub(this.rest[BI.hips]).applyQuaternion(this.pelvisQ).add(this.pelvisPos);
    this.chestPos.copy(this.rest[BI.chest]).sub(this.rest[BI.spine]).applyQuaternion(this._qs).add(spineW);
    // --- neck, head
    qYPR(p.hyaw * 0.38, p.hpitch * 0.40, p.hroll * 0.40, _q); this._qn.copy(this._qc).multiply(_q);
    qYPR(p.hyaw * 0.62, p.hpitch * 0.60, p.hroll * 0.60, _q); this.headQ.copy(this._qn).multiply(_q);
    wq[BI.neck].copy(this._qn); wq[BI.head].copy(this.headQ);
    // --- arms
    this.solveArm(L, p); this.solveArm(R, p);
    this.apply();
  }

  /** Arm IK. If `world` is given it is the wrist target in world space (used by the shadow persona). */
  solveArm(s, p, world, opt) {
    const wq = this.wq; const k = s.sfx;
    const tx = p['a' + k + 'x'], ty = p['a' + k + 'y'], tz = p['a' + k + 'z'];
    // clavicle follows the arm upwards a little
    let lift = Math.max(-0.25, Math.min(1, (ty + 0.05) / 0.42)) * 0.36 + 0.03 * this.breath;
    const target = new THREE.Vector3();
    if (world) { _a.copy(world).sub(this.chestPos).applyQuaternion(_q.copy(this.chestQ).invert()); lift = Math.max(-0.25, Math.min(1, (_a.y - 0.13 + 0.05) / 0.42)) * 0.36; }
    _q.setFromAxisAngle(Z, s.sg * lift); wq[s.ids.clav].copy(this.chestQ).multiply(_q);
    s.shoulderW.copy(s.shOff).applyQuaternion(wq[s.ids.clav]).add(_a.copy(s.clavOff).applyQuaternion(this.chestQ)).add(this.chestPos);
    const pole = new THREE.Vector3();
    if (world) {
      target.copy(world);
      if (opt && opt.pole) pole.copy(opt.pole); else pole.set(s.sg * 0.6, -0.7, -0.4).applyQuaternion(this.chestQ);
    } else {
      target.set(s.sg * tx, ty, tz).applyQuaternion(this.chestQ).add(s.shoulderW);
      pole.set(s.sg * p['a' + k + 'px'], p['a' + k + 'py'], p['a' + k + 'pz']).normalize().applyQuaternion(this.chestQ);
    }
    const sc = (opt && opt.scale) || 1;
    this.bones[s.ids.upper].scale.setScalar(sc); s.scale = sc;
    this._ik(s.shoulderW, target, UPPER_LEN * sc, FORE_LEN * sc, pole, s.armInv, s.armInv, wq[s.ids.upper], wq[s.ids.fore], s.elbowW);
    // wrist position actually reached
    const fdir = new THREE.Vector3().copy(ARM0[s.sfx]).applyQuaternion(wq[s.ids.fore]);
    s.wristW.copy(s.elbowW).addScaledVector(fdir, FORE_LEN * sc);
    // hand: palm faces away from the elbow pole (inside of the arm's curve), fingers continue the forearm with a soft break
    const flex = (opt && opt.flex !== undefined) ? opt.flex : p['a' + k + 'f'];
    const roll = (opt && opt.roll !== undefined) ? opt.roll : p['a' + k + 'r'];
    const pn = new THREE.Vector3().copy(pole).multiplyScalar(-1).addScaledVector(fdir, pole.dot(fdir)).normalize();
    if (opt && opt.palm) pn.copy(opt.palm).addScaledVector(fdir, -opt.palm.dot(fdir)).normalize();
    if (roll) pn.applyAxisAngle(fdir, s.sg * roll);
    const fd = new THREE.Vector3().copy(fdir).multiplyScalar(Math.cos(flex)).addScaledVector(pn, Math.sin(flex));
    const pn2 = new THREE.Vector3().copy(pn).multiplyScalar(Math.cos(flex)).addScaledVector(fdir, -Math.sin(flex));
    basisQ(fd, pn2, s.handQ).multiply(s.handInv);
    wq[s.ids.hand].copy(s.handQ);
    s.palmW.copy(pn2); s.fingerDirW.copy(fd);
    // forearm twist: share part of the hand's roll about the forearm axis
    _q.copy(wq[s.ids.fore]).invert().multiply(s.handQ);
    const ax = ARM0[s.sfx]; const dot = _q.x * ax.x + _q.y * ax.y + _q.z * ax.z;
    let tw = 2 * Math.atan2(dot, _q.w); if (tw > Math.PI) tw -= 2 * Math.PI; if (tw < -Math.PI) tw += 2 * Math.PI;
    _q2.setFromAxisAngle(ax, tw * 0.55); wq[s.ids.fore].multiply(_q2);
    // fingers
    const curl = (opt && opt.curl !== undefined) ? opt.curl : p['a' + k + 'c'];
    const spread = (opt && opt.spread !== undefined) ? opt.spread : 0.25;
    const base = [0.34, 0.10, 0.42, 0.36, 0.16];              // soft classical hand
    const sp = [0.30, 0.13, 0.0, -0.10, -0.24];
    const wave = (opt && opt.wave) || 0;
    s.fingers.forEach((f, fi) => {
      let c = curl >= 0 ? base[fi] + (1.35 - base[fi]) * curl : base[fi] * (1 + curl);
      if (wave) c += 0.35 * Math.sin(wave + fi * 1.1) * (fi === 0 ? 0.4 : 1);
      const amt = fi === 0 ? [0.55, 0.5, 0.6] : [0.85, 1.0, 0.7];
      let pq = s.handQ;
      for (let j = 0; j < 3; j++) {
        _q.setFromAxisAngle(f.axis, c * amt[j]);
        if (j === 0) { _q2.setFromAxisAngle(f.splay, sp[fi] * spread * (curl < 0 ? 1 - curl * 1.6 : Math.max(0, 1 - curl))); _q.premultiply(_q2); }
        wq[f.ids[j]].copy(pq).multiply(_q); pq = wq[f.ids[j]];
      }
    });
  }

  /** Write world quaternions into bone local rotations. */
  apply(from = 0, to = BONES.length - BRAID_N) {
    for (let i = from; i < to; i++) {
      const pi = this.parent[i];
      if (pi < 0) this.bones[i].quaternion.copy(this.wq[i]);
      else this.bones[i].quaternion.copy(_q.copy(this.wq[pi]).invert()).multiply(this.wq[i]);
    }
  }
  applyArm(s) {
    const ids = [s.ids.clav, s.ids.upper, s.ids.fore, s.ids.hand]; for (const f of s.fingers) ids.push(...f.ids);
    for (const i of ids) { const pi = this.parent[i]; this.bones[i].quaternion.copy(_q.copy(this.wq[pi]).invert()).multiply(this.wq[i]); }
  }
  /** world position of a bone joint (after root.updateMatrixWorld) */
  jointWorld(name, out) { return out.setFromMatrixPosition(this.B[name].matrixWorld); }
  headTop(out) { return out.set(0, 0.112 * HEAD_SCALE + 0.006, 0.0).applyQuaternion(this.headQ).add(_a.setFromMatrixPosition(this.B.head.matrixWorld)).add(_b.set(0, 0.06 * HEAD_SCALE, 0.012).applyQuaternion(this.headQ)); }
}
const ARM0 = { L: new THREE.Vector3(ARM_DIR[0], ARM_DIR[1], ARM_DIR[2]), R: new THREE.Vector3(-ARM_DIR[0], ARM_DIR[1], ARM_DIR[2]) };

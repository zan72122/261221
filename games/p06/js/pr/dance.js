// Procedural ballet: a looping adagio built from classical positions, interpolated with follow-through and a spring filter,
// plus breathing, blinking, gaze and a curtsey (reverence) that can be requested at any time.
import { THREE } from '../core.js';
import { POSE0, POSE_KEYS } from './rig.js';

const TAU = Math.PI * 2;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- arm shapes: [x, y, z, poleX, poleY, poleZ, flex, roll, curl]
const A = {
  bas: [-0.085, -0.395, 0.165, 1, 0.05, 0.25, 0.22, 0, 0],
  first: [-0.075, -0.205, 0.355, 1, -0.15, 0.0, 0.20, 0, 0],
  second: [0.395, -0.085, 0.130, 0.1, -0.45, -1, 0.12, 0, 0],
  fifth: [-0.070, 0.400, 0.110, 1, 0.1, -0.25, 0.24, 0, 0],
  demi: [0.300, -0.290, 0.090, 0.4, -0.2, -1, 0.16, 0, 0],
  low: [0.215, -0.380, 0.020, 0.5, 0.0, -1, 0.20, 0, 0],
  arabF: [0.030, 0.070, 0.455, 0.6, -1, 0, 0.04, 0.0, -0.2],
  arabB: [0.290, -0.110, -0.320, 0.3, -1, -0.3, 0.04, 0.0, -0.2],
  high: [0.230, 0.360, 0.060, 0.8, -0.5, -0.6, 0.10, 0, -0.1],
  heart: [-0.060, -0.060, 0.230, 1, -0.5, 0.0, 0.35, 0, 0.1],
  skirt: [0.270, -0.330, 0.060, 0.3, 0.1, -1, 0.42, 0.3, 0.25],
};
// ---- leg shapes: [x, z, lift, pointe, yaw, kneeYaw, support]
const TO = 1.05;
const L = {
  back5: [0.128, -0.025, 0, 0, TO, TO, 1], front5: [0.128, 0.055, 0, 0, TO, TO, 1],
  ptB: [0.030, -0.022, 0, 1, 0.6, 0.6, 1], ptF: [0.030, 0.040, 0, 1, 0.6, 0.6, 1],
  first: [0.105, 0.045, 0, 0, TO, TO, 1], second: [0.250, 0.040, 0, 0, TO, TO, 1],
  tenduS: [0.430, 0.030, 0, 0.74, 1.5, 1.2, 0], tenduF: [0.060, 0.400, 0, 0.74, 0.9, 0.9, 0], tenduB: [0.090, -0.400, 0, 0.74, 1.3, 1.3, 0],
  sup: [0.0, 0.0, 0, 1, 0.35, 0.35, 1], supFlat: [0.0, 0.0, 0, 0, 0.8, 0.8, 1],
  arab: [0.030, -0.740, 0.800, 1, 1.4, 1.4, 0], arabLow: [0.040, -0.560, 0.330, 1, 1.4, 1.4, 0],
  retire: [-0.030, 0.070, 0.520, 1, 1.2, 1.45, 0], coupe: [-0.02, 0.060, 0.18, 1, 1.2, 1.3, 0],
  devS: [0.640, 0.060, 0.700, 1, 1.5, 1.2, 0],
  step: [0.14, 0.02, 0, 0.5, 0.8, 0.8, 1],
};
function mk(o = {}) {
  const p = { ...POSE0 };
  const arm = (k, a) => { const n = ['x', 'y', 'z', 'px', 'py', 'pz', 'f', 'r', 'c']; n.forEach((s, i) => { p['a' + k + s] = a[i]; }); };
  const leg = (k, l) => { const n = ['x', 'z', 'h', 'p', 'y', 'k', 's']; n.forEach((s, i) => { p['l' + k + s] = l[i]; }); };
  arm('L', o.aL || A.bas); arm('R', o.aR || A.bas); leg('L', o.lL || L.back5); leg('R', o.lR || L.front5);
  for (const k in o) if (k in POSE0) p[k] = o[k];
  return p;
}
const K = (dur, hold, pose, extra = {}) => ({ dur, hold, pose, ...extra });

// ---- the adagio (she stays around the centre of the stage; origin of the dancer frame = (rx, rz))
function choreography() {
  const s = [];
  const prep = mk({ hyaw: 0.0, hpitch: 0.05 });
  s.push(K(1.6, 0.5, prep));
  // port de bras: first -> second, eyes follow the right hand
  s.push(K(1.5, 0.1, mk({ aL: A.first, aR: A.first, hpitch: 0.14, hyaw: 0.0, plie: 0.10 })));
  s.push(K(1.7, 0.4, mk({ aL: A.second, aR: A.second, hyaw: -0.32, hroll: -0.10, hpitch: -0.06, sroll: -0.03 })));
  // tendu to the side and close, with a small plie
  s.push(K(1.1, 0.25, mk({ aL: A.second, aR: A.second, lR: L.tenduS, pw: 0.12, hyaw: -0.25, hroll: -0.08 })));
  s.push(K(1.1, 0.1, mk({ aL: A.demi, aR: A.demi, lL: L.front5, lR: L.back5, plie: 0.32, hyaw: 0.1, hpitch: 0.08 })));
  // rise to pointe, arms to the crown
  s.push(K(1.3, 0.9, mk({ aL: A.fifth, aR: A.fifth, lL: L.ptF, lR: L.ptB, hpitch: -0.20, hyaw: 0.15, hroll: 0.06, spitch: -0.06 })));
  // step onto the left pointe: first arabesque
  s.push(K(1.0, 0.0, mk({ aL: A.first, aR: A.first, lL: L.front5, lR: L.back5, plie: 0.35, hpitch: 0.1 })));
  s.push(K(1.6, 1.9, mk({ aL: A.arabB, aR: A.arabF, lL: L.sup, lR: L.arab, pw: 0, rx: 0.02, ppitch: 0.36, spitch: -0.34, syaw: 0.10, hpitch: -0.10, hyaw: -0.12, pdz: 0.02 })));
  s.push(K(1.4, 0.1, mk({ aL: A.demi, aR: A.demi, lL: L.back5, lR: L.front5, plie: 0.30, hpitch: 0.06 })));
  // waltz balances side to side
  for (let i = 0; i < 2; i++) {
    s.push(K(1.0, 0.25, mk({ rx: 0.20, aL: A.second, aR: A.heart, lL: L.step, lR: L.coupe, pw: 0, plie: 0.16, sroll: 0.16, proll: 0.05, hroll: 0.16, hyaw: 0.30, lLp: 0 })));
    s.push(K(1.0, 0.25, mk({ rx: -0.20, aL: A.heart, aR: A.second, lR: L.step, lL: L.coupe, pw: 1, plie: 0.16, sroll: -0.16, proll: -0.05, hroll: -0.16, hyaw: -0.30, lRp: 0 })));
  }
  // preparation and pirouette (one and a half... a clean double) on the left pointe
  s.push(K(0.9, 0.2, mk({ rx: 0, aL: A.second, aR: A.first, lL: L.front5, lR: [0.14, -0.26, 0, 0, TO, TO, 1], pw: 0.35, plie: 0.42, hyaw: 0.1 })));
  s.push(K(0.45, 0.0, mk({ aL: A.first, aR: A.first, lL: L.sup, lR: L.retire, pw: 0, rx: 0.03, hyaw: 0.0, aLy: -0.16, aRy: -0.16 }), { ease: 'in' }));
  s.push(K(1.25, 0.0, mk({ aL: A.first, aR: A.first, lL: L.sup, lR: L.retire, pw: 0, rx: 0.03, aLy: -0.16, aRy: -0.16 }), { turn: 2, ease: 'lin', spot: 1 }));
  s.push(K(0.8, 0.7, mk({ aL: A.second, aR: A.second, lL: L.front5, lR: [0.15, -0.30, 0, 0, TO, TO, 1], pw: 0.3, plie: 0.25, rx: 0.0, hyaw: -0.2, hroll: -0.06, aLr: -0.5, aRr: -0.5 })));
  // bourree on pointe towards her left and back, swan arms
  s.push(K(1.0, 0.1, mk({ aL: A.fifth, aR: A.fifth, lL: L.ptB, lR: L.ptF, hpitch: -0.12 })));
  s.push(K(2.4, 0.2, mk({ rx: 0.45, aL: A.high, aR: A.demi, lL: L.ptB, lR: L.ptF, hyaw: 0.35, hroll: 0.10, sroll: 0.08 }), { bourree: 1, ease: 'lin' }));
  s.push(K(3.2, 0.2, mk({ rx: -0.30, aL: A.demi, aR: A.high, lL: L.ptB, lR: L.ptF, hyaw: -0.35, hroll: -0.10, sroll: -0.08 }), { bourree: 1, ease: 'lin' }));
  s.push(K(1.8, 0.2, mk({ rx: 0.0, aL: A.second, aR: A.second, lL: L.ptB, lR: L.ptF, hyaw: 0.0 }), { bourree: 1, ease: 'lin' }));
  // developpe to the side on flat, then two little jumps
  s.push(K(1.2, 0.1, mk({ aL: A.first, aR: A.first, lL: L.supFlat, lR: L.retire, pw: 0, rx: 0.03, lRh: 0.42 })));
  s.push(K(1.5, 1.3, mk({ aL: A.second, aR: A.high, lL: L.supFlat, lR: L.devS, pw: 0, rx: 0.03, proll: -0.14, sroll: 0.20, hyaw: -0.3, hroll: -0.1 })));
  s.push(K(1.3, 0.1, mk({ aL: A.bas, aR: A.bas, plie: 0.40, hpitch: 0.1 })));
  for (let i = 0; i < 2; i++) {
    s.push(K(0.30, 0.0, mk({ aL: A.demi, aR: A.demi, lL: [0.07, 0.0, 0.13, 1, 0.5, 0.5, 0], lR: [0.07, 0.03, 0.13, 1, 0.5, 0.5, 0], sup: 0, rise: 0.14, hpitch: -0.1 }), { ease: 'out' }));
    s.push(K(0.34, 0.12, mk({ aL: A.bas, aR: A.bas, lL: i ? L.back5 : L.front5, lR: i ? L.front5 : L.back5, plie: 0.42, hpitch: 0.08 }), { ease: 'in' }));
  }
  return s;
}
function reverenceSteps() {
  return [
    K(1.1, 0.1, mk({ aL: A.second, aR: A.second, lL: L.second, lR: L.tenduS, pw: 0.1, rx: 0.06, hyaw: 0.0, hpitch: -0.08 })),
    K(1.3, 1.5, mk({ aL: A.skirt, aR: A.skirt, lL: [0.13, 0.05, 0, 0, 0.9, 0.9, 1], lR: [0.02, -0.26, 0, 0.5, 0.7, 1.2, 0.6], pw: 0.22, rx: 0.06, plie: 0.62, spitch: 0.30, hpitch: 0.42, syaw: 0.0 })),
    K(1.3, 0.4, mk({ aL: A.demi, aR: A.demi, hpitch: -0.10, hyaw: 0.0 })),
  ];
}

const GROUP_DELAY = (k) => (k[0] === 'a' ? 0.14 : k[0] === 's' ? 0.05 : k[0] === 'h' ? 0.0 : 0.02);

export class Dancer {
  constructor(pr) {
    this.pr = pr; this.rig = pr.rig;
    this.seq = choreography(); this.i = 0; this.t = 0;
    this.from = { ...this.seq[0].pose }; this.cur = { ...this.seq[0].pose }; this.vel = {}; this.out = { ...this.seq[0].pose };
    for (const k of POSE_KEYS) this.vel[k] = 0;
    this.override = null; this.oi = 0;
    this.time = 0; this.blinkT = 2.2; this.blink = 0; this.gazeT = 0; this.gaze = new THREE.Vector2(); this.gazeTarget = new THREE.Vector2();
    this.smile = 0.35; this.smileT = 0.35; this.browT = 0;
    this.speed = 1; this.onStep = null; this.bowing = false; this.lookAt = null;
    this.camPos = new THREE.Vector3(0, 1.7, 8.6);
  }
  get step() { return this.override ? this.override[this.oi] : this.seq[this.i]; }
  /** curtsey now; resolves through onDone when she has risen again */
  reverence(onDone) {
    const c = this.cur; c.ryaw = Math.atan2(Math.sin(c.ryaw), Math.cos(c.ryaw)); this.out.ryaw = c.ryaw;
    this.from = { ...this.out }; this.override = reverenceSteps(); this.oi = 0; this.t = 0; this.bowing = true; this._done = onDone;
  }
  _advance() {
    const st = this.step;
    if (st.turn) { const d = TAU * st.turn; this.cur.ryaw -= d; this.out.ryaw -= d; }
    this.from = { ...this.cur };
    if (this.override) {
      this.oi++;
      if (this.oi >= this.override.length) { this.override = null; this.i = 0; this.bowing = false; if (this._done) { const f = this._done; this._done = null; f(); } }
    } else this.i = (this.i + 1) % this.seq.length;
    this.t = 0;
  }
  update(dt, time) {
    this.time += dt;
    const sdt = dt * this.speed;
    let st = this.step;
    this.t += sdt;
    if (this.t > st.dur + st.hold) { this._advance(); st = this.step; }
    const u0 = Math.min(1, this.t / st.dur);
    const to = st.pose;
    const cur = this.cur;
    for (const k of POSE_KEYS) {
      const d = GROUP_DELAY(k);
      let u = Math.min(1, Math.max(0, (u0 - d) / (1 - 0.14)));
      if (st.ease === 'lin') u = u0; else if (st.ease === 'in') u = u * u; else if (st.ease === 'out') u = 1 - (1 - u) * (1 - u); else u = u * u * (3 - 2 * u);
      let target = to[k];
      if (k === 'ryaw' && st.turn) target = this.from.ryaw + TAU * st.turn;
      cur[k] = this.from[k] + (target - this.from[k]) * u;
    }
    // automatic little arc for a foot that travels along the floor
    for (const s of ['L', 'R']) {
      const dx = to['l' + s + 'x'] - this.from['l' + s + 'x'], dz = to['l' + s + 'z'] - this.from['l' + s + 'z'];
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05 && to['l' + s + 'h'] < 0.02 && this.from['l' + s + 'h'] < 0.02 && !st.bourree) {
        const a = Math.sin(Math.PI * u0); cur['l' + s + 'h'] += a * Math.min(0.045, dist * 0.2); cur['l' + s + 'p'] = Math.max(cur['l' + s + 'p'], a * 0.55);
      }
    }
    // spring filter (critically damped) -> out
    const out = this.out, w = 15;
    for (const k of POSE_KEYS) {
      if (k === 'ryaw' && st.turn) { out[k] = cur[k]; this.vel[k] = 0; continue; }
      const acc = w * w * (cur[k] - out[k]) - 2 * w * this.vel[k];
      this.vel[k] += acc * Math.min(dt, 1 / 30); out[k] += this.vel[k] * Math.min(dt, 1 / 30);
    }
    const p = { ...out };
    const T = this.time;
    // ---- overlays
    if (st.bourree) {
      const ph = T * TAU * 6.5, k = sstep(0, 0.12, u0) * sstep(1, 0.92, u0) * 0.9 + 0.1;
      p.lLh += 0.014 * Math.max(0, Math.sin(ph)) * k; p.lRh += 0.014 * Math.max(0, -Math.sin(ph)) * k;
      p.lLz += 0.006 * Math.sin(ph) * k; p.lRz -= 0.006 * Math.sin(ph) * k;
      p.rise += 0.003 * Math.sin(ph * 2);
      const wv = T * TAU * 0.55;
      p.aLy += 0.07 * Math.sin(wv); p.aRy += 0.07 * Math.sin(wv + 2.2); p.aLf += 0.25 * Math.sin(wv - 0.9); p.aRf += 0.25 * Math.sin(wv + 1.3);
    }
    if (st.spot) {      // spotting: the head stays to the front and whips round
      const a = Math.atan2(Math.sin(p.ryaw), Math.cos(p.ryaw));
      p.hyaw = -Math.max(-1.15, Math.min(1.15, a)) * 0.9;
    }
    // breathing & living stillness
    const br = Math.sin(T * TAU * 0.26);
    this.rig.breath = br;
    p.pdx += 0.003 * Math.sin(T * 0.7) + 0.002 * Math.sin(T * 1.9);
    p.sroll += 0.006 * Math.sin(T * 0.53); p.spitch += 0.004 * br;
    p.hyaw += 0.025 * Math.sin(T * 0.41 + 1.0); p.hroll += 0.012 * Math.sin(T * 0.63); p.hpitch += 0.010 * Math.sin(T * 0.37 + 2.0);
    p.aLf += 0.05 * Math.sin(T * 1.1); p.aRf += 0.05 * Math.sin(T * 1.1 + 1.7);
    p.aLy += 0.004 * br; p.aRy += 0.004 * br;
    this.pose = p;
    this.rig.solve(p);
    this._face(dt);
  }
  _face(dt) {
    const pr = this.pr, PU = pr.PU;
    // blink
    this.blinkT -= dt;
    if (this.blinkT < 0) { this.blinkT = 2.2 + Math.random() * 3.2; this.blink = 1e-3; if (Math.random() < 0.18) this.blinkT = 0.32; }
    let lid = 0.15;
    if (this.blink > 0) { this.blink += dt / 0.17; const b = this.blink; lid = b < 0.4 ? b / 0.4 : Math.max(0, 1 - (b - 0.4) / 0.6); lid = 0.15 + 0.85 * lid * lid * (3 - 2 * lid); if (b >= 1) this.blink = 0; }
    const bow = this.bowing ? 1 : 0;
    this.smile += (this.smileT + 0.35 * bow - this.smile) * Math.min(1, dt * 3);
    const low = 0.20 + 0.35 * this.smile;
    const down = Math.max(0, this.pose.hpitch) * 0.6;
    PU.uLid.value.set(Math.min(1, lid + down * 0.5), low, Math.min(1, lid + down * 0.5), low);
    PU.uExpr.value.set(this.smile, 0.25 + this.browT, 0.25 * (1 - this.smile), 0);
    // gaze: mostly out to the audience, with small saccades
    this.gazeT -= dt;
    if (this.gazeT < 0) { this.gazeT = 0.7 + Math.random() * 2.2; this.gazeTarget.set((Math.random() - 0.5) * 0.16, (Math.random() - 0.5) * 0.08); }
    this.gaze.lerp(this.gazeTarget, Math.min(1, dt * 14));
    const e = _e.setFromQuaternion(this.rig.headQ, 'YXZ');
    const yaw = Math.max(-0.5, Math.min(0.5, -e.y * 0.75)) + this.gaze.x, pitch = Math.max(-0.3, Math.min(0.3, -e.x * 0.6 - 0.04)) + this.gaze.y;
    if (pr.eyes && pr.eyes.setGaze) pr.eyes.setGaze(yaw, pitch);
  }
}
const _e = new THREE.Euler();

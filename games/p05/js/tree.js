// The banquet table going home: a great cherry tree (and a smaller one further down the board), the
// roots that come out of its trestles, the shoots along the lying log, and the chandeliers it carries up.
import * as THREE from 'three';
import { allocClock, clockData } from './shared.js';
import { TABLE } from './furniture.js';
import { HALL } from './hall.js';
import { RISE_T0, RISE_T1 } from './flora.js';
import { buildChandelier } from './chandelier.js';
import { makeRng, clamp, smoothstep, TAU } from './util.js';

const V3 = THREE.Vector3;
const hsl = (h, s, l) => { const c = new THREE.Color().setHSL(h, s, l); return [c.r, c.g, c.b]; };
const ceilAt = (x) => Math.min(7.3, 10.4 - Math.abs(x) * 0.46);     // keep the crown under the tie beams and the roof slope

function sideDir(d, rng, side, up) {
  const s = new V3(rng() - 0.5, rng() - 0.5, rng() - 0.5); s.addScaledVector(d, -s.dot(d)).normalize();
  return s.multiplyScalar(side).addScaledVector(d, 0.7).add(new V3(0, up, 0)).normalize();
}

function growTree(flora, rng, T) {
  const { x, z, y0, S, clk, lifter } = T;
  const BL = { every: T.every, size: [0.056, 0.076], col: (r) => hsl(0.93 + r() * 0.035, 0.92, 0.83 + r() * 0.09), cluster: 3 };
  const LEAF = { set: 'simple', shape: 0, size: [0.06, 0.085], every: 0.3, col: (r) => hsl(0.2 + r() * 0.07, 0.55, 0.36 + r() * 0.08) };
  const _t = new V3();
  const fence = (p, d, st, rise) => {
    const cy = ceilAt(p.x) - rise - 0.35; if (p.y > cy) d.y -= (p.y - cy) * st * 9 + 0.04;
    if (Math.abs(p.x) > 5.3) d.x -= Math.sign(p.x) * (Math.abs(p.x) - 5.3) * st * 6;
    if (p.z > 3.4) d.z -= (p.z - 3.4) * st * 6;
    if (p.z < HALL.z0 + 2.5) d.z += (HALL.z0 + 2.5 - p.z) * st * 6;
    if (p.y < 2.2) d.y += (2.2 - p.y) * st * 3;
  };
  const trunk = flora.axis({ p0: new V3(x, y0, z), dir: new V3(0.04, 1, 0.06), len: 2.6 * S, r0: 0.6 * S, r1: 0.3 * S, taper: 0.45, t0: 0, speed: 0.55, seg: 0.15, curl: 0.1, up: 0.5, clk, spec: 0, ns: rng() * 100, flexTip: 0.003,
    growK: (r) => 1 / (3 + r * 14), radial: 16 });
  for (let i = 0; i < T.limbs; i++) {
    const isLift = !!lifter && i === 0;
    const P = trunk[clamp(Math.round((0.62 + 0.38 * rng()) * (trunk.length - 1)), 2, trunk.length - 1)];
    const az = isLift ? Math.atan2(lifter.target.z - P.p.z, lifter.target.x - P.p.x) : T.az0 + (i / T.limbs) * TAU + rng.range(-0.22, 0.22);
    const along = Math.abs(Math.sin(az));
    const dir = new V3(Math.cos(az), isLift ? 0.5 : rng.range(0.35, 0.8), Math.sin(az));
    const len = (isLift ? 6.4 : rng.range(3.4, 4.4) + along * rng.range(1.8, 3.2)) * S;
    const riseAmt = rng.range(0.5, 1.2) * S;
    const tc = isLift ? clamp(P.p.distanceTo(lifter.target) / len, 0.2, 0.8) : 1;
    const riseAt = (t) => (isLift ? lifter.lift * smoothstep(0, tc, t) + 0.5 * Math.max(0, t - tc) : riseAmt * Math.pow(t, 1.4));
    const limb = flora.axis({ p0: P.p.clone(), dir, len, r0: Math.min(P.r * 0.72, 0.24 * S), r1: 0.03, taper: 0.8, t0: P.birth + 0.3, speed: 0.6, seg: 0.2, curl: 0.3, up: 0.12, nf: 0.6, ns: rng() * 100, clk, spec: 0, flexTip: len * 0.012,
      growK: (r) => 1 / (2.5 + r * 22),
      steer: (p, d, t, st) => { if (isLift && t < tc) { _t.copy(lifter.target).sub(p).normalize(); d.lerp(_t, 0.4); } else fence(p, d, st, riseAt(t)); },
      riseFn: (p, t) => new V3(0, riseAt(t), 0) });
    const n2 = 5 + rng.int(3);
    for (let k = 0; k < n2; k++) {
      const Q = limb[clamp(Math.round((0.26 + 0.72 * (k + rng()) / n2) * (limb.length - 1)), 2, limb.length - 1)];
      const len2 = rng.range(1.5, 3.0) * S * (1.15 - 0.4 * Q.t);
      const b2 = flora.axis({ p0: Q.p.clone(), dir: sideDir(Q.d, rng, 0.9, 0.35), len: len2, r0: clamp(Q.r * 0.55, 0.022, 0.09), r1: 0.011, taper: 0.8, t0: Q.birth + 0.3, speed: 0.42, seg: 0.15, curl: 0.5, up: 0.22, nf: 0.9, ns: rng() * 100, clk, spec: 0,
        flex0: Q.flex, flexTip: len2 * 0.03, steer: (p, d, t, st) => fence(p, d, st, Q.rise.y),
        riseFn: (p, t) => new V3(0, Q.rise.y + 0.25 * t * t, 0) });
      flora.flowers(b2, BL, { clk, from: 0.3, delay: 3, set: flora.sets.blossom, collect: flora.blossoms }, rng);
      const n3 = 4 + rng.int(3);
      for (let j = 0; j < n3; j++) {
        const R = b2[clamp(Math.round((0.2 + 0.8 * (j + rng()) / n3) * (b2.length - 1)), 1, b2.length - 1)];
        const len3 = rng.range(0.6, 1.25) * Math.sqrt(S);
        const droop = rng() < 0.45;
        const tw = flora.axis({ p0: R.p.clone(), dir: sideDir(R.d, rng, 1.0, droop ? -0.2 : 0.15), len: len3, r0: clamp(R.r * 0.6, 0.007, 0.016), r1: 0.0035, t0: R.birth + 0.3, speed: 0.3, seg: 0.1, curl: 0.6, up: droop ? -1.5 : 0.3, nf: 2, ns: rng() * 100, clk, spec: 0,
          flex0: R.flex, flexTip: len3 * (droop ? 0.14 : 0.07), riseFn: () => R.rise });
        flora.flowers(tw, BL, { clk, from: 0.06, delay: 2.5, set: flora.sets.blossom, collect: flora.blossoms }, rng);
        flora.leaves(tw, LEAF, { clk, from: 0.5, delay: 9 }, rng);
      }
    }
  }
  // buttress roots pouring off the board and under the floor
  for (let i = 0; i < T.roots; i++) {
    const a = (i / T.roots) * TAU + rng.range(-0.3, 0.3) + 0.4;
    const site = { p: new V3(x + Math.sign(Math.cos(a)) * 0.55 * S, 0.5, z + Math.sin(a) * 0.9), d: new V3(Math.cos(a), 0, Math.sin(a)), size: 1 };
    flora.root(site, 0, rng, clk, { len: rng.range(3.0, 5.5) * S, r0: rng.range(0.11, 0.17) * S, depth: 2, speed: 0.34 });
  }
}

export function buildTree(scene, flora, furn) {
  const rng = makeRng(31337);
  const table = furn.table;
  table.rate = 0.2;
  table.binBoost = new Float32Array(table.bins.length).fill(-9);
  const clk1 = allocClock(), clk2 = allocClock();
  const gated = [{ clk: clk1, z: TABLE.trunkZ, gate: 2.0, rate: 1 }, { clk: clk2, z: TABLE.trunk2Z, gate: 2.0, rate: 0.9 }];

  const chand = [
    buildChandelier(scene, { x: 0, z: -4.8, ringY: 4.6, topY: HALL.ridgeH - 0.25, lift: 1.25, tilt: 0.2, contact: [0.3, 0], seed: 1, intensity: 3.6 }),
    buildChandelier(scene, { x: 0, z: -14, ringY: 4.6, topY: HALL.ridgeH - 0.25, lift: 0.8, tilt: -0.16, contact: [-0.3, 0], seed: 5, intensity: 3.2 }),
  ];
  const tgt = (c) => new V3(c.contact.x, c.contact.y - 0.12, c.contact.z);
  growTree(flora, rng, { x: 0.05, z: TABLE.trunkZ, y0: 0.86, S: 1, clk: clk1, limbs: 7, az0: 0.5, roots: 6, every: 0.058, lifter: { target: tgt(chand[0]), lift: chand[0].lift } });
  growTree(flora, rng, { x: -0.05, z: TABLE.trunk2Z, y0: 0.86, S: 0.66, clk: clk2, limbs: 5, az0: 1.9, roots: 4, every: 0.075, lifter: { target: tgt(chand[1]), lift: chand[1].lift } });

  // roots out of every trestle foot
  for (const L of table.legSites) {
    const clk = allocClock();
    flora.root({ p: new V3(L.x, 0.1, L.z), d: new V3(L.s, 0, rng.range(-0.9, 0.9)).normalize(), size: 1 }, 0, rng, clk, { len: rng.range(1.3, 2.7), r0: rng.range(0.04, 0.075), depth: 1, speed: 0.22 });
    gated.push({ clk, z: L.z, gate: 1.85, rate: 1 });
  }
  // blossom sprays standing up along the log
  for (let z = TABLE.z1 - 0.7; z > TABLE.z0 + 0.6; z -= rng.range(0.8, 1.4)) {
    if (Math.abs(z - TABLE.trunkZ) < 1.5 || Math.abs(z - TABLE.trunk2Z) < 1.2) continue;
    const clk = allocClock();
    const site = { p: new V3(rng.range(-0.5, 0.5), 0.9, z), d: new V3(rng.range(-0.5, 0.5), 1, rng.range(-0.4, 0.4)).normalize(), size: rng.range(0.9, 1.5) };
    flora.twig(site, 0, rng, clk, z > -8 ? 1.5 : 1.1);
    gated.push({ clk, z, gate: 2.3 + rng() * 0.4, rate: 0.8 });
  }

  const binOf = (z) => clamp(Math.floor((z - table.bin0) / table.binW), 0, table.bins.length - 1);
  let front = -1, z0 = 0;
  const tree = {
    clk1, clk2, chand,
    clock() { return Math.max(0, clockData[clk1]); },
    clock2() { return Math.max(0, clockData[clk2]); },
    started() { return clockData[clk1] > 0; },
    touch(z) { if (front < 0) { front = 0; z0 = z; } },
    update(dt, t) {
      if (table.awake) {
        if (front < 0) { // woke without being told where: start from its liveliest end
          let best = 0, bl = -1; for (let b = 0; b < table.bins.length; b++) if (table.binLife[b] > bl) { bl = table.binLife[b]; best = b; }
          z0 = table.bin0 + (best + 0.5) * table.binW; front = 0;
        }
        front += dt * 1.9;
        for (let b = 0; b < table.bins.length; b++) { const zb = table.bin0 + (b + 0.5) * table.binW; table.binBoost[b] = -Math.max(0, Math.abs(zb - z0) - front) * 0.8; }
        if (table.meanLife > 2.3) table.grown = true;
      }
      for (const g of gated) if (table.binLife[binOf(g.z)] > g.gate) clockData[g.clk] = Math.max(0, clockData[g.clk]) + dt * g.rate;
      chand[0].update(dt, t, smoothstep(RISE_T0, RISE_T1, clockData[clk1]));
      chand[1].update(dt, t, smoothstep(RISE_T0, RISE_T1, clockData[clk2]));
    },
  };
  return tree;
}

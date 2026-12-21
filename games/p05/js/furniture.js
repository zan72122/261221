// Chairs, the 20 m banquet table and the roof timbers: geometry (with tree-form morph targets),
// touch colliders, bud sites, and the per-vertex "life" bookkeeping on the CPU.
import * as THREE from 'three';
import { WoodBuilder, makeWoodMaterial, makeWoodDepthMaterial } from './wood.js';
import { PULSE_SPEED, PULSE_ANISO, PULSE_RMAX, clockData, allocClock } from './shared.js';
import { makeRng, vnoise, smoothstep, clamp } from './util.js';

export const TABLE = { x: 0, z0: -22, z1: -2, w: 1.6, top: 0.845, thick: 0.085, trunkZ: -7.6, trunk2Z: -16.4 };

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const T = (M, x, y, z, rx = 0, ry = 0, rz = 0) => M.clone().multiply(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1)));

// tree-form target for a stick-like part: thicker, flaring where it meets the floor, wobbly.
function treeMorph(o) {
  const g = o.g ?? 1, c1 = (g + 1) % 3, c2 = (g + 2) % 3, sd = o.seed || 0, nf = o.nf ?? 6, wob = o.wob ?? 0.012;
  return (p, u, out, und) => {
    let k = (o.thick ?? 1.5) - 1;
    if (o.flare) { const d = Math.abs(u[g] - o.end) * o.halfLen; k += o.flare * Math.exp(-d / (o.flareLen ?? 0.1)); }
    const n1 = vnoise(p.x * nf + sd, p.y * nf, p.z * nf) - 0.5, n2 = vnoise(p.x * nf + sd + 31.7, p.y * nf + 5.1, p.z * nf) - 0.5, n3 = vnoise(p.x * nf, p.y * nf + sd + 11.3, p.z * nf + 7.7) - 0.5;
    out.copy(p);
    const a = und.getComponent(c1), b = und.getComponent(c2);
    out.setComponent(c1, out.getComponent(c1) + a * k + n1 * wob * 2);
    out.setComponent(c2, out.getComponent(c2) + b * k + n2 * wob * 2);
    out.setComponent(g, out.getComponent(g) + n3 * wob);
    if (o.extra) o.extra(p, u, out, und);
  };
}

// ---------------------------------------------------------------------------------------------------
function buildChair(B, M, def) {
  const rng = makeRng(def.seed);
  const st = def.style;
  const w = st === 'throne' ? 0.72 : st === 'arm' ? 0.58 : 0.46;
  const d = st === 'throne' ? 0.6 : st === 'arm' ? 0.52 : 0.44;
  const sh = st === 'throne' ? 0.5 : 0.47;
  const bh = st === 'throne' ? 1.95 : st === 'arm' ? 1.24 : 1.06 + rng() * 0.06;
  const leg = st === 'throne' ? 0.085 : st === 'arm' ? 0.058 : 0.046;
  const seg = def.seg ?? 0.035;
  const spec = def.spec, life = def.life ?? 0;
  const lx = w / 2 - leg * 0.6, lz = d / 2 - leg * 0.6;
  const lean = st === 'throne' ? 0.07 : 0.11;
  const zBack = (y) => -lz - lean * Math.pow(clamp((y - sh) / (bh - sh), 0, 1), 1.4) - 0.03 * clamp(1 - y / sh, 0, 1);
  const v0 = B.nv;
  const common = { spec, life, seg };
  const turned = def.turned;
  const sd = def.seed * 0.37;

  // front legs
  const fl = sh - 0.02;
  for (const s of [-1, 1]) {
    B.addBox({ ...common, seg: [Math.min(seg, leg / 3), seg, Math.min(seg, leg / 3)], size: [leg, fl, leg], grain: 1, round: turned, r: 0.007, M: T(M, s * lx, fl / 2, lz),
      deform: (p, u) => { const t = (u[1] + 1) / 2; let k = 0.74 + 0.26 * t; if (turned) k *= 1 + 0.22 * Math.exp(-Math.pow((t - 0.78) / 0.05, 2)) + 0.14 * Math.exp(-Math.pow((t - 0.2) / 0.04, 2)); p.x *= k; p.z *= k; },
      morph: treeMorph({ g: 1, thick: 1.7, flare: 1.9, end: -1, halfLen: fl / 2, flareLen: 0.13, seed: sd + s, wob: 0.012 }) });
  }
  // back legs running up into the posts
  for (const s of [-1, 1]) {
    B.addBox({ ...common, seg: [Math.min(seg, leg / 3), seg, Math.min(seg, leg / 3)], size: [leg, bh, leg * 0.95], grain: 1, r: 0.007, M: T(M, s * lx, bh / 2, 0),
      deform: (p, u) => { const y = p.y + bh / 2; const t = clamp(y / sh, 0, 1); const k = 0.78 + 0.22 * t - 0.12 * clamp((y - sh) / (bh - sh), 0, 1); p.x *= k; p.z = p.z * k + zBack(y); },
      morph: treeMorph({ g: 1, thick: 1.55, flare: 1.9, end: -1, halfLen: bh / 2, flareLen: 0.13, seed: sd + 3 + s, wob: 0.014,
        extra: (p, u, out) => { const t = clamp((p.y + bh / 2 - sh) / (bh - sh), 0, 1); out.x += s * 0.05 * t * t; out.z -= 0.04 * t * t; } }) });
  }
  // seat
  B.addBox({ ...common, size: [w + 0.025, 0.038, d + 0.03], grain: 2, r: 0.012, M: T(M, 0, sh, 0.005),
    deform: (p, u) => { if (u[1] > 0) p.y -= 0.011 * (1 - u[0] * u[0]) * (1 - u[2] * u[2]); if (u[2] > 0.6) p.y -= 0.012 * Math.pow((u[2] - 0.6) / 0.4, 2); },
    morph: (p, u, out, und) => { out.copy(p); out.y += und.y * 1.6 + (u[1] > 0 ? 0.035 : -0.02) * (1 - u[0] * u[0] * 0.8) * (1 - u[2] * u[2] * 0.8); const n = vnoise(p.x * 9 + sd, p.z * 9, 3.3) - 0.5; out.x += u[0] * 0.02 + n * 0.02; out.z += u[2] * 0.02 + n * 0.015; } });
  // aprons + stretchers
  const thin = (size, grain, x, y, z, k) => B.addBox({ ...common, size, grain, r: 0.004, M: T(M, x, y, z), morph: treeMorph({ g: grain, thick: 1.7, seed: sd + k, wob: 0.008 }) });
  thin([w - 2 * leg, 0.055, 0.02], 0, 0, sh - 0.047, lz, 1); thin([w - 2 * leg, 0.055, 0.02], 0, 0, sh - 0.047, -lz, 2);
  thin([0.02, 0.055, d - 2 * leg], 2, lx, sh - 0.047, 0, 3); thin([0.02, 0.055, d - 2 * leg], 2, -lx, sh - 0.047, 0, 4);
  if (st !== 'throne') {
    thin([0.022, 0.03, d - 2 * leg + 0.02], 2, lx, 0.17, -0.004, 5); thin([0.022, 0.03, d - 2 * leg + 0.02], 2, -lx, 0.17, -0.004, 6);
    thin([w - 2 * leg + 0.03, 0.03, 0.022], 0, 0, 0.17, 0, 7);
  }
  // back
  const bw = w - 2 * leg * 0.6;
  const railH = st === 'throne' ? 0.2 : 0.09;
  const yTop = bh - railH / 2 + 0.01;
  B.addBox({ ...common, size: [bw + leg * 1.6, railH, 0.03], grain: 0, r: 0.009, M: T(M, 0, yTop, 0),
    deform: (p, u) => { const a = 1 - u[0] * u[0]; p.y += (st === 'throne' ? 0.16 : 0.035) * a * (u[1] > -0.5 ? 1 : 0.4); p.z += zBack(yTop + p.y) - 0.035 * a; },
    morph: treeMorph({ g: 0, thick: 1.5, seed: sd + 9, wob: 0.014, extra: (p, u, out) => { out.y += 0.03 * (1 - u[0] * u[0]); } }) });
  const back = def.back || 'slats';
  if (st === 'throne') {
    const ph = bh - sh - railH - 0.06;
    B.addBox({ ...common, size: [bw - 0.02, ph, 0.022], grain: 1, r: 0.006, M: T(M, 0, sh + 0.05 + ph / 2, 0),
      deform: (p, u) => { p.z += zBack(sh + 0.05 + ph / 2 + p.y) - 0.012 * (1 - u[0] * u[0]); },
      morph: treeMorph({ g: 1, thick: 2.0, seed: sd + 12, wob: 0.02 }) });
  } else if (back === 'slats') {
    const n = st === 'arm' ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const y = sh + 0.13 + ((bh - sh - 0.3) * i) / (n - 1 || 1) * 0.92;
      B.addBox({ ...common, size: [bw, 0.07, 0.016], grain: 0, r: 0.005, M: T(M, 0, y, 0),
        deform: (p, u) => { p.y += 0.012 * (1 - u[0] * u[0]); p.z += zBack(y + p.y) - 0.03 * (1 - u[0] * u[0]); },
        morph: treeMorph({ g: 0, thick: 1.8, seed: sd + 20 + i, wob: 0.012 }) });
    }
  } else if (back === 'splat') {
    const ph = bh - sh - railH - 0.05;
    B.addBox({ ...common, size: [0.17, ph, 0.016], grain: 1, r: 0.005, M: T(M, 0, sh + 0.03 + ph / 2, 0),
      deform: (p, u) => { const t = (u[1] + 1) / 2; p.x *= 0.72 + 0.5 * Math.sin(Math.PI * t) * (0.6 + 0.4 * Math.cos(t * 7)); p.z += zBack(sh + 0.03 + ph / 2 + p.y) - 0.02; },
      morph: treeMorph({ g: 1, thick: 1.9, seed: sd + 14, wob: 0.014 }) });
    B.addBox({ ...common, size: [bw, 0.05, 0.02], grain: 0, r: 0.005, M: T(M, 0, sh + 0.045, 0), deform: (p) => { p.z += zBack(sh + 0.045); }, morph: treeMorph({ g: 0, thick: 1.6, seed: sd + 15 }) });
  } else {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * (bw / n);
      const ph = bh - sh - railH - 0.02;
      B.addBox({ ...common, size: [0.024, ph, 0.024], grain: 1, round: true, M: T(M, x, sh + 0.02 + ph / 2, 0),
        deform: (p, u) => { const t = (u[1] + 1) / 2; const k = 0.8 + 0.45 * Math.sin(Math.PI * t); p.x *= k; p.z = p.z * k + zBack(sh + 0.02 + ph / 2 + p.y) - 0.035 * (1 - Math.pow(x / (bw / 2), 2)) * Math.sin(Math.PI * t * 0.5); },
        morph: treeMorph({ g: 1, thick: 2.0, seed: sd + 30 + i, wob: 0.012 }) });
    }
  }
  // arms
  if (st === 'arm' || st === 'throne') {
    const ay = sh + (st === 'throne' ? 0.26 : 0.215);
    for (const s of [-1, 1]) {
      B.addBox({ ...common, size: [leg * 0.95, 0.034, d + 0.02], grain: 2, r: 0.01, M: T(M, s * (lx + 0.005), ay, 0.02),
        deform: (p, u) => { p.y += 0.012 * Math.sin(u[2] * 2.2); if (u[2] > 0.5) { p.x *= 1 + 0.35 * (u[2] - 0.5) * 2; } },
        morph: treeMorph({ g: 2, thick: 1.6, seed: sd + 40 + s, wob: 0.012 }) });
      B.addBox({ ...common, size: [leg * 0.8, ay - sh, leg * 0.8], grain: 1, round: turned, r: 0.006, M: T(M, s * lx, (ay + sh) / 2, lz - 0.01), morph: treeMorph({ g: 1, thick: 1.7, seed: sd + 44 + s }) });
    }
  }
  const v1 = B.nv;

  // ---- colliders (chair frame) and bud sites
  const boxes = [
    { c: [0, sh, 0], h: [w / 2 + 0.03, 0.06, d / 2 + 0.03] },
    { c: [0, (sh + bh) / 2 + 0.03, zBack((sh + bh) / 2) - 0.0], h: [w / 2 + 0.04, (bh - sh) / 2 + 0.05, 0.09] },
    { c: [0, sh / 2, 0], h: [w / 2, sh / 2, d / 2] },
  ];
  const sites = [];
  const site = (kind, p, dir, size = 1) => sites.push({ kind, p: V(...p).applyMatrix4(M), d: V(...dir).transformDirection(M), size });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const a = Math.atan2(sz, sx) + rng.range(-0.5, 0.5);
    site('root', [sx * lx, 0.03, sz * lz + (sz < 0 ? -0.03 : 0)], [Math.cos(a), 0, Math.sin(a)], 0.8 + rng() * 0.5);
    if (rng() < 0.55) { const a2 = a + rng.sign() * rng.range(0.7, 1.3); site('root', [sx * lx, 0.03, sz * lz], [Math.cos(a2), 0, Math.sin(a2)], 0.5 + rng() * 0.4); }
  }
  for (const sx of [-1, 1]) site('twig', [sx * (lx + 0.01), bh - 0.01, zBack(bh)], [sx * 0.35 + rng.range(-0.15, 0.15), 1, -0.25 + rng.range(-0.2, 0.2)], 1.0 + rng() * 0.5);
  const nTop = st === 'throne' ? 5 : 3 + rng.int(2);
  for (let i = 0; i < nTop; i++) {
    const x = ((i + 0.5) / nTop - 0.5) * bw * 0.9 + rng.range(-0.03, 0.03);
    const arch = (st === 'throne' ? 0.16 : 0.035) * (1 - Math.pow(x / (bw / 2 + 0.04), 2));
    site('twig', [x, bh + arch + 0.02, zBack(bh) - 0.02], [x * 1.2 + rng.range(-0.25, 0.25), 1, rng.range(-0.45, 0.25)], 0.7 + rng() * 0.6);
  }
  for (const sx of [-1, 1]) if (rng() < 0.8) { const y = sh + rng.range(0.18, 0.5) * (bh - sh); site('twig', [sx * (lx + 0.02), y, zBack(y)], [sx, 0.6, rng.range(-0.5, 0.1)], 0.55 + rng() * 0.4); }
  for (const sx of [-1, 1]) if (rng() < 0.7) site('shoot', [sx * (w / 2 - 0.02), sh + 0.02, d / 2 - 0.03], [sx * 0.6, 0.8, 0.6], 0.5 + rng() * 0.3);
  if (st === 'arm' || st === 'throne') for (const sx of [-1, 1]) site('twig', [sx * (lx + 0.01), sh + 0.24, d / 2 + 0.02], [sx * 0.5, 0.7, 0.7], 0.6 + rng() * 0.3);
  if (rng() < 0.6) site('shoot', [rng.range(-0.1, 0.1), sh + 0.01, rng.range(-0.1, 0.12)], [rng.range(-0.3, 0.3), 1, rng.range(-0.2, 0.3)], 0.45);

  return { kind: 'chair', style: st, spec, v0, v1, M: M.clone(), inv: M.clone().invert(), boxes, sites, center: V(0, bh / 2, 0).applyMatrix4(M), radius: bh * 0.75, bh, sh };
}

// ---------------------------------------------------------------------------------------------------
function buildTable(B) {
  const L = TABLE.z1 - TABLE.z0, zc = (TABLE.z0 + TABLE.z1) / 2;
  const M = new THREE.Matrix4().makeTranslation(TABLE.x, 0, 0);
  const v0 = B.nv;
  const spec = 0;
  const hw = TABLE.w / 2;
  // top slab -> great lying trunk
  B.addBox({ spec, life: 0, size: [TABLE.w, TABLE.thick, L], grain: 2, r: 0.014, seg: [0.06, 0.04, 0.075], pith: [0.55, 0.14], M: T(M, 0, TABLE.top - TABLE.thick / 2, zc),
    deform: (p, u) => { if (Math.abs(u[2]) > 0.985) p.x *= 0.97; },
    morph: (p, u, out, und) => {
      const z = p.z + zc;
      const a = hw * (0.9 + 0.16 * (vnoise(z * 0.45, 2.2, 7.7) - 0.5));
      const prof = Math.pow(Math.max(0, 1 - Math.pow(p.x / hw, 2)), 0.42);
      const m1 = Math.exp(-Math.pow((z - TABLE.trunkZ) / 1.25, 2)), m2 = Math.exp(-Math.pow((z - TABLE.trunk2Z) / 1.1, 2));
      const endT = smoothstep(0, 2.4, Math.min(z - TABLE.z0, TABLE.z1 - z));
      const up = (0.22 + 0.16 * vnoise(z * 0.55, 4.1, 0.3) + 0.62 * m1 + 0.45 * m2) * (0.12 + 0.88 * endT * endT);
      const dn = (0.13 + 0.1 * vnoise(z * 0.7 + 5, 1.1, 3.3)) * (0.3 + 0.7 * endT);
      out.copy(p);
      out.x = (p.x / hw) * a * (1 + 0.25 * m1 + 0.18 * m2) * (0.5 + 0.5 * endT) + (vnoise(z * 0.38, 9.9, 1.2) - 0.5) * 0.22 * endT;
      out.y += -und.y * 0.7 * (1 - prof) + (und.y > 0 ? up : -dn) * prof;
      const kn = vnoise(p.x * 3.1 + 4, z * 2.3, 8.8) - 0.5;
      out.y += kn * 0.07 * prof * (und.y > 0 ? 1 : 0.4);
      out.z += (vnoise(p.x * 2, z * 1.7, 2.2) - 0.5) * 0.03;
    } });
  // trestles
  const trestleZ = [];
  for (let z = TABLE.z1 - 1.3; z > TABLE.z0 + 0.5; z -= 2.48) trestleZ.push(z);
  const legSites = [];
  trestleZ.forEach((z, ti) => {
    for (const s of [-1, 1]) {
      const lh = TABLE.top - TABLE.thick - 0.16;
      B.addBox({ spec, life: 0, size: [0.13, lh, 0.13], grain: 1, round: true, seg: 0.045, M: T(M, s * 0.5, 0.09 + lh / 2, z),
        deform: (p, u) => { const t = (u[1] + 1) / 2; const k = 0.82 + 0.3 * Math.exp(-Math.pow((t - 0.5) / 0.16, 2)) + 0.16 * Math.exp(-Math.pow((t - 0.9) / 0.04, 2)) + 0.16 * Math.exp(-Math.pow((t - 0.1) / 0.04, 2)); p.x *= k; p.z *= k; },
        morph: treeMorph({ g: 1, thick: 1.7, flare: 2.0, end: -1, halfLen: lh / 2, flareLen: 0.2, seed: ti * 3.1 + s, wob: 0.03, nf: 3.5 }) });
      legSites.push({ x: s * 0.5, z, s });
    }
    B.addBox({ spec, life: 0, size: [1.34, 0.09, 0.16], grain: 0, r: 0.02, seg: 0.05, M: T(M, 0, 0.045, z), morph: treeMorph({ g: 0, thick: 2.2, seed: ti * 5.3, wob: 0.035, nf: 3, extra: (p, u, out) => { out.y = Math.max(out.y, -0.03); } }) });
    B.addBox({ spec, life: 0, size: [1.3, 0.08, 0.13], grain: 0, r: 0.012, seg: 0.05, M: T(M, 0, TABLE.top - TABLE.thick - 0.04, z), morph: treeMorph({ g: 0, thick: 1.8, seed: ti * 7.7, wob: 0.03, nf: 3 }) });
  });
  // long stretcher
  B.addBox({ spec, life: 0, size: [0.075, 0.11, trestleZ[0] - trestleZ[trestleZ.length - 1] + 0.3], grain: 2, r: 0.012, seg: [0.04, 0.04, 0.09], M: T(M, 0, 0.33, (trestleZ[0] + trestleZ[trestleZ.length - 1]) / 2),
    morph: treeMorph({ g: 2, thick: 2.4, seed: 91, wob: 0.045, nf: 1.6 }) });
  const v1 = B.nv;
  const boxes = [
    { c: [0, TABLE.top - TABLE.thick / 2, zc], h: [hw, TABLE.thick / 2 + 0.01, L / 2], top: true },
    { c: [0, (TABLE.top - TABLE.thick) / 2, zc], h: [0.62, (TABLE.top - TABLE.thick) / 2, L / 2 - 0.6] },
  ];
  return { kind: 'table', spec, v0, v1, M, inv: M.clone().invert(), boxes, sites: [], legSites, trestleZ, center: V(0, 0.5, zc), radius: L / 2 + 1, binAxis: 2 };
}

function buildTrusses(B, hall) {
  const v0 = B.nv, spec = 7;
  const I = new THREE.Matrix4();
  const rise = hall.ridgeH - hall.wallH, run = 7.2, ang = Math.atan2(rise, run), rl = Math.hypot(rise, run);
  for (let z = hall.z0 + 2.2; z < hall.z1; z += 4.6) {
    B.addBox({ spec, life: 1, size: [14.2, 0.34, 0.3], grain: 0, r: 0.02, seg: 0.5, M: T(I, 0, hall.wallH - 0.1, z) });
    B.addBox({ spec, life: 1, size: [0.26, rise - 0.1, 0.26], grain: 1, r: 0.02, seg: 0.5, M: T(I, 0, hall.wallH + rise / 2, z) });
    for (const s of [-1, 1]) {
      B.addBox({ spec, life: 1, size: [rl, 0.3, 0.26], grain: 0, r: 0.02, seg: 0.6, M: T(I, s * run / 2, hall.wallH + rise / 2 + 0.05, z, 0, 0, -s * ang) });
      B.addBox({ spec, life: 1, size: [3.4, 0.2, 0.2], grain: 0, r: 0.02, seg: 0.4, M: T(I, s * 2.2, hall.wallH + 0.95, z, 0, 0, s * 0.62),
        deform: (p, u) => { p.y -= 0.28 * (1 - u[0] * u[0]); } });
      // wall posts with braces
      B.addBox({ spec, life: 1, size: [0.24, 3.2, 0.26], grain: 1, r: 0.02, seg: 0.5, M: T(I, s * 6.86, hall.wallH - 1.7, z) });
    }
  }
  for (const s of [-1, 1]) for (const k of [0.33, 0.66]) {
    B.addBox({ spec, life: 1, size: [0.2, 0.24, hall.z1 - hall.z0], grain: 2, r: 0.02, seg: 1.2, M: T(I, s * run * (1 - k), hall.wallH + rise * k + 0.2, (hall.z0 + hall.z1) / 2) });
  }
  B.addBox({ spec, life: 1, size: [0.24, 0.3, hall.z1 - hall.z0], grain: 2, r: 0.02, seg: 1.2, M: T(I, 0, hall.ridgeH - 0.1, (hall.z0 + hall.z1) / 2) });
  return { kind: 'beam', spec, v0, v1: B.nv, sites: [], boxes: [], center: V(0, 9, -12), radius: 30, M: I, inv: I };
}

// ---------------------------------------------------------------------------------------------------
export const CHAIR_LAYOUT = (() => {
  const out = [];
  const rng = makeRng(505);
  const specs = [0, 1, 2, 3, 4, 5, 1, 4, 2, 0, 3, 5];
  const backs = ['slats', 'splat', 'spindles'];
  // hero chairs near the princess
  out.push({ x: 0.32, z: 2.72, ry: -0.9, style: 'arm', spec: 4, back: 'slats', turned: true, seed: 11, seg: 0.028, hero: true });
  out.push({ x: 1.5, z: 1.15, ry: -0.95, style: 'side', spec: 2, back: 'spindles', turned: true, seed: 12, seg: 0.032, hero: true });
  out.push({ x: -1.6, z: 0.8, ry: 0.85, style: 'side', spec: 3, back: 'splat', turned: false, seed: 13, seg: 0.032, hero: true });
  // rows along the table
  let k = 0;
  for (let z = -2.75; z > -21.6; z -= 1.12) {
    for (const s of [-1, 1]) {
      const pulled = rng() < 0.22 ? rng.range(0.12, 0.4) : rng.range(0, 0.06);
      out.push({ x: s * (1.2 + pulled), z: z + rng.range(-0.08, 0.08), ry: (s > 0 ? -Math.PI / 2 : Math.PI / 2) + rng.range(-0.22, 0.22) * (pulled > 0.1 ? 2 : 1),
        style: 'side', spec: specs[k % specs.length], back: backs[(k * 7 + (s > 0 ? 1 : 0)) % 3], turned: rng() < 0.4, seed: 100 + k, seg: z > -7 ? 0.04 : z > -13 ? 0.055 : 0.085 });
      k++;
    }
  }
  out.push({ x: 0, z: -22.9, ry: 0, style: 'throne', spec: 6, back: 'panel', turned: true, seed: 77, seg: 0.06 });
  return out;
})();

export function buildFurniture(scene, hall) {
  const B = new WoodBuilder();
  const objects = [];
  for (const def of CHAIR_LAYOUT) {
    const M = new THREE.Matrix4().compose(V(def.x, 0, def.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, def.ry, 0)), V(1, 1, 1));
    const o = buildChair(B, M, def); o.hero = !!def.hero; objects.push(o);
  }
  const table = buildTable(B); objects.push(table);
  const beams = buildTrusses(B, hall); objects.push(beams);
  const geo = B.build();
  const mat = makeWoodMaterial();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.customDepthMaterial = makeWoodDepthMaterial();
  scene.add(mesh);

  const pos = geo.attributes.position.array, grain = geo.attributes.aGrain.array, morph = geo.attributes.aMorph.array;
  const lifeAttr = geo.attributes.aLife, life = lifeAttr.array;
  const nv = life.length;
  // static per-vertex phase: how late this bit of wood follows the object's ambient level (streaks along the grain)
  const phase = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    const gx = grain[i * 3], gy = grain[i * 3 + 1], gz = grain[i * 3 + 2];
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const al = x * gx + y * gy + z * gz;
    phase[i] = 0.85 * vnoise(al * 0.9 + 3.3, (x - al * gx) * 14 + (z - al * gz) * 9, (y - al * gy) * 14);
  }
  objects.forEach((o, i) => {
    o.id = i; o.amb = -1; o.energy = 0; o.maxLife = 0; o.meanLife = 0; o.dirty = false; o.awake = false;
    if (o.binAxis !== undefined) {
      o.bin0 = TABLE.z0 - 0.5; o.binW = 0.5; const nb = Math.ceil((TABLE.z1 - TABLE.z0 + 1) / o.binW); const lists = Array.from({ length: nb }, () => []);
      for (let v = o.v0; v < o.v1; v++) lists[clamp(Math.floor((pos[v * 3 + 2] - o.bin0) / o.binW), 0, nb - 1)].push(v);
      o.bins = lists.map((l) => Int32Array.from(l)); o.binLife = new Float32Array(nb);
    }
    // nearest vertex for each bud site
    for (const s of o.sites) {
      let best = -1, bd = 1e9;
      for (let v = o.v0; v < o.v1; v++) { const dx = pos[v * 3] - s.p.x, dy = pos[v * 3 + 1] - s.p.y, dz = pos[v * 3 + 2] - s.p.z; const dd = dx * dx + dy * dy + dz * dz; if (dd < bd) { bd = dd; best = v; } }
      s.v = best; s.clk = -1; s.obj = o;
    }
  });

  let dmin = nv, dmax = -1;
  const markDirty = (a, b) => { if (a < dmin) dmin = a; if (b > dmax) dmax = b; };

  const _ro = new THREE.Vector3(), _rd = new THREE.Vector3();
  function rayBox(ro, rd, c, h) {
    let t0 = -1e9, t1 = 1e9, ax = -1, sg = 0;
    for (let a = 0; a < 3; a++) {
      const o = ro.getComponent(a) - c[a], d = rd.getComponent(a);
      if (Math.abs(d) < 1e-8) { if (Math.abs(o) > h[a]) return null; continue; }
      let ta = (-h[a] - o) / d, tb = (h[a] - o) / d, s = -1;
      if (ta > tb) { const t = ta; ta = tb; tb = t; s = 1; }
      if (ta > t0) { t0 = ta; ax = a; sg = s; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) return null;
    }
    if (t1 < 0 || t0 < 0) return null;
    return { t: t0, ax, sg };
  }

  const furn = {
    mesh, objects, table, beams, life, pos, phase,
    chairs: objects.filter((o) => o.kind === 'chair'),
    // ray: THREE.Ray (world). returns nearest hit {obj, t, point, normal}
    raycast(ray, out) {
      let best = null;
      for (const o of objects) {
        if (!o.boxes.length) continue;
        _ro.copy(ray.origin).applyMatrix4(o.inv); _rd.copy(ray.direction).transformDirection(o.inv);
        for (const b of o.boxes) {
          let h = b.h, c = b.c;
          if (b.top && o.grown) { c = [b.c[0], b.c[1] + 0.16, b.c[2]]; h = [b.h[0], b.h[1] + 0.16, b.h[2]]; }
          const r = rayBox(_ro, _rd, c, h);
          if (r && (!best || r.t < best.t)) best = { obj: o, t: r.t, ax: r.ax, sg: r.sg };
        }
      }
      if (!best) return null;
      out.obj = best.obj; out.t = best.t;
      out.point.copy(ray.origin).addScaledVector(ray.direction, best.t);
      out.normal.set(0, 0, 0).setComponent(best.ax, best.sg).transformDirection(best.obj.M);
      return out;
    },
    // deposit life where the front of a gold pulse passes this frame
    applyPulse(p, t) {
      const age1 = t - p.t0, age0 = p.tPrev - p.t0;
      if (age1 <= 0) return;
      const R0 = Math.max(0, age0) * PULSE_SPEED, R1 = age1 * PULSE_SPEED;
      if (R0 > PULSE_RMAX) return;
      const reach = PULSE_RMAX / PULSE_ANISO + 0.2;
      const a2 = PULSE_ANISO * PULSE_ANISO;
      for (const o of objects) {
        if (o.kind === 'beam') continue;
        const dx = p.x - o.center.x, dy = p.y - o.center.y, dz = p.z - o.center.z;
        if (!o.bins && dx * dx + dy * dy + dz * dz > (o.radius + reach) * (o.radius + reach)) continue;
        if (o.bins && (Math.abs(p.x) > 3.2 || p.z < TABLE.z0 - reach || p.z > TABLE.z1 + reach)) continue;
        let touched = false;
        const run = (v) => {
          const lf = life[v];
          const sw = lf > 1.45 ? smoothstep(1.45, 2.9, lf) : 0;
          const ex = p.x - (pos[v * 3] + morph[v * 3] * sw), ey = p.y - (pos[v * 3 + 1] + morph[v * 3 + 1] * sw), ez = p.z - (pos[v * 3 + 2] + morph[v * 3 + 2] * sw);
          const al = ex * grain[v * 3] + ey * grain[v * 3 + 1] + ez * grain[v * 3 + 2];
          const d2 = al * al * a2 + Math.max(0, ex * ex + ey * ey + ez * ez - al * al);
          if (d2 >= R1 * R1 || d2 < R0 * R0) return;
          const dist = Math.sqrt(d2);
          const w = 1 - smoothstep(PULSE_RMAX * 0.2, PULSE_RMAX, dist);
          if (w <= 0) return;
          const nl = Math.min(3.3, lf + (p.gain * w) / (1 + 2.6 * Math.max(0, lf - 1)));
          if (nl > lf) { life[v] = nl; touched = true; }
        };
        if (o.bins) {
          const b0 = clamp(Math.floor((p.z - reach - o.bin0) / o.binW), 0, o.bins.length - 1), b1 = clamp(Math.floor((p.z + reach - o.bin0) / o.binW), 0, o.bins.length - 1);
          for (let b = b0; b <= b1; b++) { const l = o.bins[b]; for (let i = 0; i < l.length; i++) run(l[i]); }
        } else for (let v = o.v0; v < o.v1; v++) run(v);
        if (touched) { o.dirty = true; o.energy += p.gain; if (!o.awake) { o.awake = true; if (o.amb < 0) o.amb = 0; } markDirty(o.v0, o.v1); }
      }
    },
    wake(o, amb = 0) { if (!o.awake) { o.awake = true; o.amb = Math.max(o.amb, amb); } },
    _rr: 0,
    update(dt, t, rateK = 1) {
      // ambient creep (staggered) + statistics + bud clocks
      const n = objects.length;
      for (let k = 0; k < n; k++) {
        const o = objects[k];
        if (!o.awake || o.kind === 'beam') continue;
        o.amb = Math.min(3.25, o.amb + dt * (o.rate ?? 0.03) * rateK * (o.amb < 1 ? 2.2 : 1));
        if ((k + this._rr) % 5 !== 0 && !o.dirty) continue;
        let mx = 0, sum = 0; const amb = o.amb;
        if (o.bins) {
          for (let b = 0; b < o.bins.length; b++) {
            const l = o.bins[b]; let s = 0; const ab = amb + (o.binBoost ? o.binBoost[b] : 0);
            for (let i = 0; i < l.length; i++) { const v = l[i]; const a = ab - phase[v]; if (a > life[v]) life[v] = Math.min(3.3, a); s += life[v]; if (life[v] > mx) mx = life[v]; }
            o.binLife[b] = l.length ? s / l.length : 0; sum += s;
          }
        } else {
          for (let v = o.v0; v < o.v1; v++) { const a = amb - phase[v]; if (a > life[v]) life[v] = a; sum += life[v]; if (life[v] > mx) mx = life[v]; }
        }
        o.maxLife = mx; o.meanLife = sum / (o.v1 - o.v0); o.dirty = false; markDirty(o.v0, o.v1);
        const el = Math.min(0.5, t - (o.tLast ?? t)); o.tLast = t;
        for (const s of o.sites) {
          if (s.clk < 0) continue;
          const lf = life[s.v];
          if (lf > s.gate) { const c = clockData[s.clk]; clockData[s.clk] = (c < 0 ? 0 : c) + el * (0.55 + 0.6 * Math.min(1.5, lf - s.gate)) * (s.rate ?? 1); }
        }
      }
      this._rr++;
      if (dmax > dmin) { lifeAttr.addUpdateRange(dmin, dmax - dmin); lifeAttr.needsUpdate = true; dmin = nv; dmax = -1; }
    },
    setLife(o, x) { for (let v = o.v0; v < o.v1; v++) life[v] = x; o.amb = x; o.awake = true; markDirty(o.v0, o.v1); },
    lifeAt(o, point) { // rough local life near a world point (nearest of a sparse sample)
      let best = 0, bd = 1e9; const step = Math.max(1, Math.floor((o.v1 - o.v0) / 400));
      for (let v = o.v0; v < o.v1; v += step) { const dx = pos[v * 3] - point.x, dy = pos[v * 3 + 1] - point.y, dz = pos[v * 3 + 2] - point.z; const dd = dx * dx + dy * dy + dz * dz; if (dd < bd) { bd = dd; best = life[v]; } }
      return best;
    },
  };
  return furn;
}

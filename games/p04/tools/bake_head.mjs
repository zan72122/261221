// Bake the princess head: skin mesh (+AO, colour, morphs), hair cap, lashes, brows.
//   node bake_head.mjs [--fast]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshSDF, meshNormals, sdfAO, sdfThickness, Pack, clamp, mix, sstep, mulberry32, mergeMeshes, sdfNormals } from './sdflib.mjs';
import { EYE, lidCurves, sdHead, sdHairCap, skinColor, warpBlink, warpSmile, warpBrowUp, warpOoh, browCurve } from './sculpt_head.mjs';

const fast = process.argv.includes('--fast');
const here = path.dirname(fileURLToPath(import.meta.url));
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

// ------------------------------------------------------------------ skin
const H = fast ? 0.26 : 0.15;
const inEye = (x, y, z) => Math.hypot(Math.abs(x) - EYE.x, y - EYE.y, z - EYE.z) < EYE.R - 0.1;
const head = meshSDF(sdHead, {
  min: [-9.8, -14.6, -11.2], max: [9.8, 11.6, 11.4], h: H,
  focus: [
    { c: [3.45, 0.1, 8.2], s: 2.7, a: 0.5 }, { c: [-3.45, 0.1, 8.2], s: 2.7, a: 0.5 },
    { c: [0, -6.3, 9.0], s: 2.4, a: 0.58 }, { c: [0, -3.5, 9.6], s: 1.5, a: 0.35 },
  ],
  project: 3,
  keep: (x, y, z) => !inEye(x, y, z) && sdHairCap(x, y, z) > -0.45 && y > -14.2,
});
log('head verts', head.position.length / 3, 'tris', head.index.length / 3);

function bakeSkin(mesh, sdf) {
  const nv = mesh.position.length / 3;
  const color = new Float32Array(nv * 4), aux = new Float32Array(nv * 4);
  const o = {};
  for (let v = 0; v < nv; v++) {
    const x = mesh.position[v * 3], y = mesh.position[v * 3 + 1], z = mesh.position[v * 3 + 2];
    const nx = mesh.normal[v * 3], ny = mesh.normal[v * 3 + 1], nz = mesh.normal[v * 3 + 2];
    skinColor(x, y, z, nx, ny, nz, o);
    const ao = sdfAO(sdf, x, y, z, nx, ny, nz, 1.0);
    const aoFine = sdfAO(sdf, x, y, z, nx, ny, nz, 0.3);
    const th = sdfThickness(sdf, x, y, z, nx, ny, nz, 2.4);
    color[v * 4] = o.r; color[v * 4 + 1] = o.g; color[v * 4 + 2] = o.b; color[v * 4 + 3] = clamp(0.25 + 0.75 * Math.min(ao, mix(1, aoFine, 0.6)), 0, 1);
    aux[v * 4] = o.gloss; aux[v * 4 + 1] = th; aux[v * 4 + 2] = o.lash; aux[v * 4 + 3] = 0;
  }
  mesh.color = color; mesh.aux = aux;
}
bakeSkin(head, sdHead);
log('skin colours baked');

function morphFromWarp(mesh, name, warp, amt) {
  const nv = mesh.position.length / 3;
  const wp = new Float32Array(nv * 3), o = [0, 0, 0];
  let moved = 0;
  for (let v = 0; v < nv; v++) {
    warp(mesh.position[v * 3], mesh.position[v * 3 + 1], mesh.position[v * 3 + 2], amt, o);
    wp[v * 3] = o[0]; wp[v * 3 + 1] = o[1]; wp[v * 3 + 2] = o[2];
  }
  const n0 = mesh._gn || (mesh._gn = meshNormals(mesh.position, mesh.index));
  const n1 = meshNormals(wp, mesh.index);
  const dp = new Float32Array(nv * 3), dn = new Float32Array(nv * 3);
  for (let i = 0; i < nv * 3; i++) { dp[i] = wp[i] - mesh.position[i]; }
  for (let v = 0; v < nv; v++) {
    const m = Math.hypot(dp[v * 3], dp[v * 3 + 1], dp[v * 3 + 2]);
    if (m > 1e-5) { moved++; for (let s = 0; s < 3; s++) dn[v * 3 + s] = n1[v * 3 + s] - n0[v * 3 + s]; }
  }
  log('morph', name, 'moved', moved);
  return { name, position: dp, normal: dn };
}
const WARPS = [['blinkHalf', warpBlink, 0.5], ['blink', warpBlink, 1.0], ['smile', warpSmile, 1.0], ['browUp', warpBrowUp, 1.0], ['ooh', warpOoh, 1.0]];
head.morphs = WARPS.map(([n, w, a]) => morphFromWarp(head, n, w, a));
delete head._gn;

// ------------------------------------------------------------------ hair cap
const cap = meshSDF(sdHairCap, { min: [-10, -11, -12.5], max: [10, 12.6, 9.5], h: fast ? 0.4 : 0.27, project: 2 });
{
  const nv = cap.position.length / 3;
  const flow = new Float32Array(nv * 3);
  for (let v = 0; v < nv; v++) {
    const x = cap.position[v * 3], y = cap.position[v * 3 + 1], z = cap.position[v * 3 + 2];
    const nx = cap.normal[v * 3], ny = cap.normal[v * 3 + 1], nz = cap.normal[v * 3 + 2];
    // hair flows from the crown/part down and back
    let dx = Math.sign(x) * (0.35 + 0.25 * sstep(2, 8, z)), dy = -1, dz = -0.55 + 0.5 * sstep(-2, -9, z);
    const dn = dx * nx + dy * ny + dz * nz;
    dx -= nx * dn; dy -= ny * dn; dz -= nz * dn;
    const l = Math.hypot(dx, dy, dz) || 1;
    flow[v * 3] = dx / l * 0.5 + 0.5; flow[v * 3 + 1] = dy / l * 0.5 + 0.5; flow[v * 3 + 2] = dz / l * 0.5 + 0.5;
  }
  cap.flow = flow;
}
log('cap verts', cap.position.length / 3);

// ------------------------------------------------------------------ tube helper (lashes / brows)
function buildTubes(tubes, sides) {
  // tubes: [{pts:[[x,y,z,r]...], color:[r,g,b], anchor:[x,y,z] | perRing, up:[x,y,z]}]
  const P = [], N = [], C = [], A = [], I = [];
  for (const tb of tubes) {
    const base = P.length / 3, n = tb.pts.length;
    for (let i = 0; i < n; i++) {
      const p = tb.pts[i], pa = tb.pts[Math.max(0, i - 1)], pb = tb.pts[Math.min(n - 1, i + 1)];
      let tx = pb[0] - pa[0], ty = pb[1] - pa[1], tz = pb[2] - pa[2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const up = tb.up || [0, 1, 0];
      let bx = ty * up[2] - tz * up[1], by = tz * up[0] - tx * up[2], bz = tx * up[1] - ty * up[0];
      const bl = Math.hypot(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
      const ux = by * tz - bz * ty, uy = bz * tx - bx * tz, uz = bx * ty - by * tx;
      const an = tb.anchors ? tb.anchors[i] : tb.anchor;
      for (let s = 0; s < sides; s++) {
        const th = (s / sides) * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
        const fx = tb.flat || 1;
        const ox = (bx * cs * fx + ux * sn), oy = (by * cs * fx + uy * sn), oz = (bz * cs * fx + uz * sn);
        P.push(p[0] + ox * p[3], p[1] + oy * p[3], p[2] + oz * p[3]);
        const ol = Math.hypot(ox, oy, oz) || 1;
        N.push(ox / ol, oy / ol, oz / ol);
        const shade = tb.tipFade ? 1 - 0.0 * (i / (n - 1)) : 1;
        C.push(tb.color[0] * shade, tb.color[1] * shade, tb.color[2] * shade, 1);
        A.push(an[0], an[1], an[2]);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
      const a = base + i * sides + s, b = base + i * sides + ((s + 1) % sides), c = a + sides, d = b + sides;
      I.push(a, c, b, b, c, d);
    }
  }
  return { position: new Float32Array(P), normal: new Float32Array(N), color: new Float32Array(C), index: new Uint32Array(I), _anchor: new Float32Array(A) };
}
function eyePoint(side, r, a, e) {
  const ce = Math.cos(e);
  return [side * (EYE.x + r * ce * Math.sin(a)), EYE.y + r * Math.sin(e), EYE.z + r * ce * Math.cos(a)];
}
function eyeFrame(side, a, e) {
  const ce = Math.cos(e), se = Math.sin(e), ca = Math.cos(a), sa = Math.sin(a);
  return {
    rho: [side * ce * sa, se, ce * ca],
    eps: [side * -se * sa, ce, -se * ca],
    alp: [side * ca, 0, -sa],
  };
}
const aOfS = (s) => EYE.a0 + s * (s < 0 ? EYE.awIn : EYE.awOut);
const lc = {};
const rnd = mulberry32(77);
const LASHC = [0.12, 0.07, 0.05];

function buildLashes() {
  const tubes = [];
  for (const side of [1, -1]) {
    // lash line (eyeliner band) along the upper lid margin + outer wing
    const line = [], anchors = [];
    const M = 40;
    for (let i = 0; i <= M; i++) {
      const s = mix(-0.97, 1.0, i / M);
      const a = aOfS(s); lidCurves(a, lc);
      const e = lc.eu + 0.012;
      const r = EYE.R + EYE.lid * 0.86;
      const p = eyePoint(side, r, a, e);
      const w = 0.04 + 0.065 * sstep(-0.9, 0.9, s);
      line.push([p[0], p[1], p[2], w * sstep(-1.0, -0.82, s)]); anchors.push(eyePoint(side, r, a, lc.eu));
    }
    // wing
    {
      const a = aOfS(1.0); lidCurves(a, lc);
      const f = eyeFrame(side, a, lc.eu);
      const p0 = line[line.length - 1];
      for (let k = 1; k <= 4; k++) {
        const t = k / 4, L = 0.5;
        const q = [0, 0, 0];
        for (let c = 0; c < 3; c++) q[c] = p0[c] + L * t * (f.alp[c] * 0.86 + f.eps[c] * (0.25 + 0.3 * t) - f.rho[c] * 0.14 * t);
        line.push([q[0], q[1], q[2], 0.1 * (1 - t) + 0.006]); anchors.push(anchors[M]);
      }
    }
    tubes.push({ pts: line, anchors, color: LASHC, up: [0, 0, 1], kind: 'eye' });
    // upper lashes
    const NL = 46;
    for (let i = 0; i < NL; i++) {
      const s = mix(-0.8, 1.0, (i + 0.5 * rnd()) / NL);
      const a = aOfS(s); lidCurves(a, lc);
      const e = lc.eu + 0.008, r = EYE.R + EYE.lid * 0.88;
      const root = eyePoint(side, r, a, e), f = eyeFrame(side, a, e);
      const L = mix(0.36, 0.98, sstep(-0.8, 0.7, s)) * (0.72 + 0.4 * rnd()) * (i % 3 === 0 ? 1.0 : 0.8);
      const fan = 0.1 + 0.55 * s + (rnd() - 0.5) * 0.2;
      const curl = 0.62 + 0.3 * rnd();
      const pts = [];
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        const cr = t * (1 - 0.18 * t), ce = -0.2 * t + curl * t * t, ca = fan * t;
        pts.push([root[0] + L * (f.rho[0] * cr + f.eps[0] * ce + f.alp[0] * ca), root[1] + L * (f.rho[1] * cr + f.eps[1] * ce + f.alp[1] * ca), root[2] + L * (f.rho[2] * cr + f.eps[2] * ce + f.alp[2] * ca), 0.04 * Math.pow(1 - t, 0.9) + 0.004]);
      }
      tubes.push({ pts, anchor: eyePoint(side, r, a, lc.eu), color: LASHC, up: f.alp, kind: 'eye' });
    }
    // lower lashes (short, sparse, outer half)
    for (let i = 0; i < 12; i++) {
      const s = mix(-0.1, 0.96, (i + 0.5) / 12);
      const a = aOfS(s); lidCurves(a, lc);
      const e = lc.el - 0.01, r = EYE.R + EYE.lid * 0.9;
      const root = eyePoint(side, r, a, e), f = eyeFrame(side, a, e);
      const L = 0.2 + 0.14 * sstep(0, 0.9, s) + 0.06 * rnd();
      const pts = [];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        const cr = t * 0.85, ce = -(0.25 * t + 0.35 * t * t), ca = (0.2 + 0.5 * s) * t;
        pts.push([root[0] + L * (f.rho[0] * cr + f.eps[0] * ce + f.alp[0] * ca), root[1] + L * (f.rho[1] * cr + f.eps[1] * ce + f.alp[1] * ca), root[2] + L * (f.rho[2] * cr + f.eps[2] * ce + f.alp[2] * ca), 0.02 * (1 - t) + 0.003]);
      }
      tubes.push({ pts, anchor: eyePoint(side, r, a, lc.el), color: [0.25, 0.15, 0.1], up: f.alp, kind: 'eye' });
    }
  }
  return buildTubes(tubes, 5);
}

// project a point onto the skin along +z (Newton on z)
function snapZ(x, y, z) {
  for (let i = 0; i < 12; i++) {
    const d = sdHead(x, y, z);
    const g = (sdHead(x, y, z + 0.02) - sdHead(x, y, z - 0.02)) / 0.04;
    if (Math.abs(g) < 0.05) break;
    z -= clamp(d / g, -0.4, 0.4);
  }
  return z;
}
function buildBrows() {
  const tubes = [];
  const r2 = mulberry32(1234);
  for (const side of [1, -1]) {
    const NB = fast ? 150 : 260;
    for (let i = 0; i < NB; i++) {
      // sample along the brow curve
      const u = Math.pow(r2(), 0.85);
      const seg = Math.min(browCurve.length - 2, Math.floor(u * (browCurve.length - 1)));
      const lt = u * (browCurve.length - 1) - seg;
      const a = browCurve[seg], b = browCurve[seg + 1];
      const th = mix(a[2], b[2], lt);
      const off = (r2() * 2 - 1) * th * 0.9;
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty); tx /= tl; ty /= tl;
      const bx = mix(a[0], b[0], lt) - ty * off, by = mix(a[1], b[1], lt) + tx * off;
      // hair direction: follows the curve, lower hairs sweep upward at the inner end
      const upw = mix(0.55, 0.06, sstep(0.0, 0.45, u)) + (off < 0 ? 0.16 : -0.12);
      let dx = tx * 1.0 - ty * upw, dy = ty * 1.0 + tx * upw;
      const dl = Math.hypot(dx, dy); dx /= dl; dy /= dl;
      const L = mix(0.55, 0.3, u) * (0.75 + 0.5 * r2());
      const pts = [];
      for (let k = 0; k <= 3; k++) {
        const t = k / 3;
        const px = bx + dx * L * t, py = by + dy * L * t;
        const pz = snapZ(side * px, py, 9.5) + 0.025 + 0.03 * Math.sin(t * Math.PI);
        pts.push([side * px, py, pz, 0.034 * (1 - 0.8 * t) + 0.004]);
      }
      const shade = 0.82 + 0.4 * r2();
      tubes.push({ pts, anchor: pts[0].slice(0, 3), color: [0.52 * shade, 0.34 * shade, 0.17 * shade], up: [0, 0, 1], kind: 'brow' });
    }
  }
  return buildTubes(tubes, 3);
}

function rot(axis, ang, v) {
  const c = Math.cos(ang), s = Math.sin(ang), d = axis[0] * v[0] + axis[1] * v[1] + axis[2] * v[2];
  return [
    v[0] * c + (axis[1] * v[2] - axis[2] * v[1]) * s + axis[0] * d * (1 - c),
    v[1] * c + (axis[2] * v[0] - axis[0] * v[2]) * s + axis[1] * d * (1 - c),
    v[2] * c + (axis[0] * v[1] - axis[1] * v[0]) * s + axis[2] * d * (1 - c),
  ];
}
function anchoredMorph(mesh, name, warp, amt, mode) {
  const nv = mesh.position.length / 3;
  const dp = new Float32Array(nv * 3), dn = new Float32Array(nv * 3), o = [0, 0, 0];
  for (let v = 0; v < nv; v++) {
    const ax = mesh._anchor[v * 3], ay = mesh._anchor[v * 3 + 1], az = mesh._anchor[v * 3 + 2];
    warp(ax, ay, az, amt, o);
    const px = mesh.position[v * 3], py = mesh.position[v * 3 + 1], pz = mesh.position[v * 3 + 2];
    if (mode === 'eye') {
      const cx = Math.sign(ax) * EYE.x, cy = EYE.y, cz = EYE.z;
      const u = [ax - cx, ay - cy, az - cz], w = [o[0] - cx, o[1] - cy, o[2] - cz];
      const ul = Math.hypot(...u), wl = Math.hypot(...w);
      let axis = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const al = Math.hypot(...axis);
      if (al < 1e-7) continue;
      axis = axis.map((c) => c / al);
      const ang = Math.asin(clamp(al / (ul * wl), -1, 1));
      const q = rot(axis, ang, [px - cx, py - cy, pz - cz]);
      const sc = wl / ul;
      dp[v * 3] = cx + q[0] * sc - px; dp[v * 3 + 1] = cy + q[1] * sc - py; dp[v * 3 + 2] = cz + q[2] * sc - pz;
      const nq = rot(axis, ang, [mesh.normal[v * 3], mesh.normal[v * 3 + 1], mesh.normal[v * 3 + 2]]);
      dn[v * 3] = nq[0] - mesh.normal[v * 3]; dn[v * 3 + 1] = nq[1] - mesh.normal[v * 3 + 1]; dn[v * 3 + 2] = nq[2] - mesh.normal[v * 3 + 2];
    } else {
      dp[v * 3] = o[0] - ax; dp[v * 3 + 1] = o[1] - ay; dp[v * 3 + 2] = o[2] - az;
    }
  }
  return { name, position: dp, normal: dn };
}

const lashes = buildLashes();
lashes.morphs = [
  anchoredMorph(lashes, 'blinkHalf', warpBlink, 0.5, 'eye'),
  anchoredMorph(lashes, 'blink', warpBlink, 1.0, 'eye'),
  anchoredMorph(lashes, 'smile', warpSmile, 1.0, 'translate'),
];
delete lashes._anchor;
log('lashes verts', lashes.position.length / 3);
const brows = buildBrows();
brows.morphs = [
  anchoredMorph(brows, 'smile', warpSmile, 1.0, 'translate'),
  anchoredMorph(brows, 'browUp', warpBrowUp, 1.0, 'translate'),
];
delete brows._anchor;
log('brows verts', brows.position.length / 3);

// ------------------------------------------------------------------ write
const pack = new Pack();
pack.add('head', head);
pack.add('cap', cap);
pack.add('lashes', lashes);
pack.add('brows', brows);
pack.extra.eye = EYE;
const out = path.join(here, '..', 'assets', fast ? 'head_fast.bin' : 'head.bin');
const bytes = pack.write(out);
log('wrote', out, (bytes / 1e6).toFixed(2), 'MB');

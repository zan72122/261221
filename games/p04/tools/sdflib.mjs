// Offline SDF sculpting + meshing library (Node, no deps).
// Used by the bake_*.mjs scripts to turn analytic signed-distance sculpts into
// dense triangle meshes with per-vertex normals / colours / morph targets.
import fs from 'node:fs';

// ---------------------------------------------------------------- scalar math
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const sstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const gauss = (d, s) => Math.exp(-(d * d) / (s * s));

// polynomial smooth min / max (k = blend radius in distance units)
export function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
export function smax(a, b, k) {
  if (k <= 0) return Math.max(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}
// smooth subtraction: remove b from a
export const ssub = (a, b, k) => smax(a, -b, k);

// ---------------------------------------------------------------- primitives
export function sdSphere(x, y, z, cx, cy, cz, r) {
  const dx = x - cx, dy = y - cy, dz = z - cz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}
// iq's improved ellipsoid bound
export function sdEllipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const ax = px / rx, ay = py / ry, az = pz / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const bx = px / (rx * rx), by = py / (ry * ry), bz = pz / (rz * rz);
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  return (k0 * (k0 - 1)) / k1;
}
// ellipsoid with a rotation (3x3 row-major, world->local)
export function sdEllipsoidR(x, y, z, cx, cy, cz, rx, ry, rz, m) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const lx = m[0] * px + m[1] * py + m[2] * pz;
  const ly = m[3] * px + m[4] * py + m[5] * pz;
  const lz = m[6] * px + m[7] * py + m[8] * pz;
  return sdEllipsoid(lx, ly, lz, 0, 0, 0, rx, ry, rz);
}
export function sdCapsule(x, y, z, ax, ay, az, bx, by, bz, r) {
  const pax = x - ax, pay = y - ay, paz = z - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}
// capsule with linearly varying radius (approximate round cone)
export function sdCone(x, y, z, ax, ay, az, bx, by, bz, ra, rb) {
  const pax = x - ax, pay = y - ay, paz = z - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * h);
}
// polyline tube: pts = [[x,y,z,r], ...]  (hard union of round cones)
export function sdTube(x, y, z, pts) {
  let d = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const v = sdCone(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], a[3], b[3]);
    if (v < d) d = v;
  }
  return d;
}
export function sdTorus(x, y, z, cx, cy, cz, R, r, m) {
  // torus in local XY plane (axis = local z); m optional rotation world->local
  let px = x - cx, py = y - cy, pz = z - cz;
  if (m) {
    const lx = m[0] * px + m[1] * py + m[2] * pz;
    const ly = m[3] * px + m[4] * py + m[5] * pz;
    const lz = m[6] * px + m[7] * py + m[8] * pz;
    px = lx; py = ly; pz = lz;
  }
  const q = Math.sqrt(px * px + py * py) - R;
  return Math.sqrt(q * q + pz * pz) - r;
}
export function sdBox(x, y, z, cx, cy, cz, hx, hy, hz, r = 0) {
  const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r, qz = Math.abs(z - cz) - hz + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}
// rotation matrix helpers (row-major 3x3, transforms world->local for R^T usage)
export function rotXYZ(rx, ry, rz) {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  // R = Rz * Ry * Rx ; return R^T (world->local)
  const r = [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ];
  return [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]];
}

// value noise (for subtle organic variation)
function hash3(i, j, k) {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 100000) / 100000;
}
export function vnoise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const fx = x - i, fy = y - j, fz = z - k;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  let v = 0;
  for (let c = 0; c < 8; c++) {
    const a = c & 1, b = (c >> 1) & 1, d = (c >> 2) & 1;
    v += hash3(i + a, j + b, k + d) * (a ? ux : 1 - ux) * (b ? uy : 1 - uy) * (d ? uz : 1 - uz);
  }
  return v;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- meshing
// Naive surface nets on a (optionally warped) regular grid with narrow-band
// evaluation, followed by Newton projection onto the true isosurface.
//   sdf(x,y,z) -> distance
//   opts: { min:[x,y,z], max:[x,y,z], h, focus:[{c:[x,y,z], s, a}], project:2, keep(x,y,z)->bool }
export function meshSDF(sdf, opts) {
  const h = opts.h;
  const mn = opts.min, mx = opts.max;
  const nx = Math.ceil((mx[0] - mn[0]) / h) + 1;
  const ny = Math.ceil((mx[1] - mn[1]) / h) + 1;
  const nz = Math.ceil((mx[2] - mn[2]) / h) + 1;
  const focus = opts.focus || [];
  // warp: grid-space (world units) -> world. Compresses sampling toward focus centres.
  const W = [0, 0, 0];
  const warp = (gx, gy, gz) => {
    let x = gx, y = gy, z = gz;
    for (const f of focus) {
      const dx = gx - f.c[0], dy = gy - f.c[1], dz = gz - f.c[2];
      const e = f.a * Math.exp(-(dx * dx + dy * dy + dz * dz) / (f.s * f.s));
      x -= dx * e; y -= dy * e; z -= dz * e;
    }
    W[0] = x; W[1] = y; W[2] = z;
  };
  const N = nx * ny * nz;
  const val = new Float32Array(N).fill(NaN);
  const idx = (i, j, k) => i + nx * (j + ny * k);
  const evalAt = (i, j, k) => {
    const id = idx(i, j, k);
    let v = val[id];
    if (v !== v) {
      warp(mn[0] + i * h, mn[1] + j * h, mn[2] + k * h);
      v = sdf(W[0], W[1], W[2]);
      val[id] = v;
    }
    return v;
  };
  // coarse pass
  const B = opts.block || 4;
  const bdiag = B * h * 1.7320508 * 1.7;
  let evals = 0;
  for (let k = 0; k < nz - 1; k += B) for (let j = 0; j < ny - 1; j += B) for (let i = 0; i < nx - 1; i += B) {
    const i1 = Math.min(i + B, nx - 1), j1 = Math.min(j + B, ny - 1), k1 = Math.min(k + B, nz - 1);
    let mnAbs = 1e9, pos = 0, neg = 0;
    for (let c = 0; c < 8; c++) {
      const v = evalAt(c & 1 ? i1 : i, c & 2 ? j1 : j, c & 4 ? k1 : k);
      const a = Math.abs(v); if (a < mnAbs) mnAbs = a;
      if (v < 0) neg++; else pos++;
    }
    // centre sample too (helps thin features)
    const vc = evalAt((i + i1) >> 1, (j + j1) >> 1, (k + k1) >> 1);
    if (Math.abs(vc) < mnAbs) mnAbs = Math.abs(vc);
    if ((vc < 0) !== (neg > 0) || (neg && pos)) mnAbs = 0;
    if (mnAbs > bdiag) continue;
    for (let kk = k; kk <= k1; kk++) for (let jj = j; jj <= j1; jj++) for (let ii = i; ii <= i1; ii++) { evalAt(ii, jj, kk); evals++; }
  }
  // surface nets
  const cellV = new Int32Array(N).fill(-1);
  const P = [];
  const cornerOff = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0, ok = true;
    for (let c = 0; c < 8; c++) {
      const v = val[idx(i + cornerOff[c][0], j + cornerOff[c][1], k + cornerOff[c][2])];
      if (v !== v) { ok = false; break; }
      cv[c] = v; if (v < 0) mask |= 1 << c;
    }
    if (!ok || mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      const va = cv[a], vb = cv[b];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      sx += cornerOff[a][0] + (cornerOff[b][0] - cornerOff[a][0]) * t;
      sy += cornerOff[a][1] + (cornerOff[b][1] - cornerOff[a][1]) * t;
      sz += cornerOff[a][2] + (cornerOff[b][2] - cornerOff[a][2]) * t;
      n++;
    }
    warp(mn[0] + (i + sx / n) * h, mn[1] + (j + sy / n) * h, mn[2] + (k + sz / n) * h);
    cellV[idx(i, j, k)] = P.length / 3;
    P.push(W[0], W[1], W[2]);
  }
  // quads
  const tris = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) tris.push(a, c, b, a, d, c); else tris.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v0 = val[idx(i, j, k)];
    if (v0 !== v0) continue;
    const vx = val[idx(i + 1, j, k)], vy = val[idx(i, j + 1, k)], vz = val[idx(i, j, k + 1)];
    if (vx === vx && (v0 < 0) !== (vx < 0)) {
      quad(cellV[idx(i, j - 1, k - 1)], cellV[idx(i, j, k - 1)], cellV[idx(i, j, k)], cellV[idx(i, j - 1, k)], v0 >= 0);
    }
    if (vy === vy && (v0 < 0) !== (vy < 0)) {
      quad(cellV[idx(i - 1, j, k - 1)], cellV[idx(i - 1, j, k)], cellV[idx(i, j, k)], cellV[idx(i, j, k - 1)], v0 >= 0);
    }
    if (vz === vz && (v0 < 0) !== (vz < 0)) {
      quad(cellV[idx(i - 1, j - 1, k)], cellV[idx(i, j - 1, k)], cellV[idx(i, j, k)], cellV[idx(i - 1, j, k)], v0 >= 0);
    }
  }
  let pos = new Float32Array(P);
  let index = new Uint32Array(tris);
  // Newton projection
  const iters = opts.project === undefined ? 3 : opts.project;
  const e = opts.eps || h * 0.25;
  for (let it = 0; it < iters; it++) {
    for (let v = 0; v < pos.length; v += 3) {
      const x = pos[v], y = pos[v + 1], z = pos[v + 2];
      const d = sdf(x, y, z);
      const gx = sdf(x + e, y, z) - sdf(x - e, y, z);
      const gy = sdf(x, y + e, z) - sdf(x, y - e, z);
      const gz = sdf(x, y, z + e) - sdf(x, y, z - e);
      const g2 = (gx * gx + gy * gy + gz * gz) / (4 * e * e);
      if (g2 < 1e-8) continue;
      const s = clamp(d / g2, -h, h) / (2 * e) * 0.9;
      pos[v] = x - gx * s; pos[v + 1] = y - gy * s; pos[v + 2] = z - gz * s;
    }
  }
  let mesh = { position: pos, index };
  if (opts.keep) mesh = filterMesh(mesh, opts.keep);
  mesh = fixWinding(mesh, sdf, e);
  mesh.normal = sdfNormals(mesh.position, sdf, opts.neps || e);
  return mesh;
}

// Surface nets gives a consistently oriented manifold; decide the global orientation by vote
// (per-triangle fixes would punch holes into tight concave pockets).
function fixWinding(mesh, sdf, e) {
  const p = mesh.position, ix = mesh.index;
  let vote = 0;
  for (let t = 0; t < ix.length; t += 3 * 7) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (p[a] + p[b] + p[c]) / 3, my = (p[a + 1] + p[b + 1] + p[c + 1]) / 3, mz = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    const gx = sdf(mx + e, my, mz) - sdf(mx - e, my, mz);
    const gy = sdf(mx, my + e, mz) - sdf(mx, my - e, mz);
    const gz = sdf(mx, my, mz + e) - sdf(mx, my, mz - e);
    vote += nx * gx + ny * gy + nz * gz < 0 ? -1 : 1;
  }
  if (vote < 0) for (let t = 0; t < ix.length; t += 3) { const tmp = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = tmp; }
  return mesh;
}

export function sdfNormals(pos, sdf, e) {
  const n = new Float32Array(pos.length);
  for (let v = 0; v < pos.length; v += 3) {
    const x = pos[v], y = pos[v + 1], z = pos[v + 2];
    let gx = sdf(x + e, y, z) - sdf(x - e, y, z);
    let gy = sdf(x, y + e, z) - sdf(x, y - e, z);
    let gz = sdf(x, y, z + e) - sdf(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    n[v] = gx / l; n[v + 1] = gy / l; n[v + 2] = gz / l;
  }
  return n;
}

// area-weighted geometric normals
export function meshNormals(pos, index) {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
    n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
    n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
  }
  for (let v = 0; v < n.length; v += 3) {
    const l = Math.hypot(n[v], n[v + 1], n[v + 2]) || 1;
    n[v] /= l; n[v + 1] /= l; n[v + 2] /= l;
  }
  return n;
}

// drop triangles whose centroid fails keep(x,y,z); compact vertices
export function filterMesh(mesh, keep) {
  const p = mesh.position, ix = mesh.index;
  const out = [];
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const mx = (p[a] + p[b] + p[c]) / 3, my = (p[a + 1] + p[b + 1] + p[c + 1]) / 3, mz = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    if (keep(mx, my, mz)) out.push(ix[t], ix[t + 1], ix[t + 2]);
  }
  return compact({ ...mesh, index: new Uint32Array(out) });
}
export function compact(mesh) {
  const nv = mesh.position.length / 3;
  const remap = new Int32Array(nv).fill(-1);
  let c = 0;
  for (const i of mesh.index) if (remap[i] < 0) remap[i] = c++;
  const out = { index: mesh.index.map((i) => remap[i]) };
  for (const key of Object.keys(mesh)) {
    if (key === 'index') continue;
    const src = mesh[key];
    if (!src || !src.length) { out[key] = src; continue; }
    const size = src.length / nv;
    const dst = new src.constructor(c * size);
    for (let i = 0; i < nv; i++) if (remap[i] >= 0) for (let s = 0; s < size; s++) dst[remap[i] * size + s] = src[i * size + s];
    out[key] = dst;
  }
  return out;
}

// mirror a mesh in X (returns new mesh; flips winding)
export function mirrorX(mesh) {
  const out = {};
  for (const key of Object.keys(mesh)) out[key] = mesh[key].slice ? mesh[key].slice() : mesh[key];
  for (let v = 0; v < out.position.length; v += 3) { out.position[v] *= -1; if (out.normal) out.normal[v] *= -1; }
  for (let t = 0; t < out.index.length; t += 3) { const tmp = out.index[t + 1]; out.index[t + 1] = out.index[t + 2]; out.index[t + 2] = tmp; }
  return out;
}

export function mergeMeshes(list) {
  const keys = Object.keys(list[0]).filter((k) => k !== 'index');
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.position.length / 3; ni += m.index.length; }
  const out = { index: new Uint32Array(ni) };
  for (const k of keys) { const size = list[0][k].length / (list[0].position.length / 3); out[k] = new list[0][k].constructor(nv * size); }
  let vo = 0, io = 0;
  for (const m of list) {
    const n = m.position.length / 3;
    for (const k of keys) { const size = m[k].length / n; out[k].set(m[k], vo * size); }
    for (let i = 0; i < m.index.length; i++) out.index[io + i] = m.index[i] + vo;
    vo += n; io += m.index.length;
  }
  return out;
}

// SDF-based ambient occlusion and thickness
export function sdfAO(sdf, x, y, z, nx, ny, nz, scale = 1) {
  let occ = 0, w = 1, tot = 0;
  for (let i = 1; i <= 5; i++) {
    const hh = i * 0.32 * scale;
    const d = sdf(x + nx * hh, y + ny * hh, z + nz * hh);
    occ += clamp((hh - d) / hh, 0, 1) * w; tot += w; w *= 0.72;
  }
  return 1 - occ / tot;
}
export function sdfThickness(sdf, x, y, z, nx, ny, nz, maxT = 2.5) {
  // march inward along -n until we exit the solid again
  const steps = 10;
  for (let i = 1; i <= steps; i++) {
    const t = (i / steps) * maxT;
    if (sdf(x - nx * t, y - ny * t, z - nz * t) > 0) return t / maxT;
  }
  return 1;
}

// ---------------------------------------------------------------- tube helper (lashes / brows / trims)
export function buildTubes(tubes, sides) {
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

// ---------------------------------------------------------------- pack writer
// Pack: [u32 headerBytes][JSON header][pad][blobs]
export class Pack {
  constructor() { this.meshes = {}; this.chunks = []; this.offset = 0; this.extra = {}; }
  _blob(typed) {
    const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (buf.length % 4)) % 4;
    const off = this.offset;
    this.chunks.push(buf); if (pad) this.chunks.push(Buffer.alloc(pad));
    this.offset += buf.length + pad;
    return off;
  }
  // attrs: {name: {data: TypedArray, size, norm?}}
  add(name, mesh, opts = {}) {
    const nv = mesh.position.length / 3;
    const m = { nv, attrs: {}, morphs: [] };
    const put = (key, data, size, type, norm) => { m.attrs[key] = { off: this._blob(data), n: data.length, size, type, norm: !!norm }; };
    put('position', mesh.position, 3, 'f32');
    if (mesh.normal) put('normal', q8(mesh.normal), 3, 'i8', true);
    if (mesh.color) put('color', u8(mesh.color), mesh.color.length / nv, 'u8', true);
    for (const k of Object.keys(mesh)) {
      if (['position', 'normal', 'color', 'index', 'morphs'].includes(k)) continue;
      const d = mesh[k]; if (!d || !d.length) continue;
      const size = d.length / nv;
      if (d instanceof Float32Array && !opts.rawFloat?.includes(k)) put(k, u8(d), size, 'u8', true);
      else if (d instanceof Float32Array) put(k, d, size, 'f32');
      else if (d instanceof Uint8Array) put(k, d, size, 'u8', false);
      else if (d instanceof Uint16Array) put(k, d, size, 'u16', false);
    }
    if (mesh.index) {
      const ix = nv < 65536 ? new Uint16Array(mesh.index) : mesh.index;
      m.index = { off: this._blob(ix), n: ix.length, type: nv < 65536 ? 'u16' : 'u32' };
    }
    for (const mo of mesh.morphs || []) {
      // sparse: indices of moved verts + deltas
      const ids = [];
      for (let v = 0; v < nv; v++) {
        const dx = mo.position[v * 3], dy = mo.position[v * 3 + 1], dz = mo.position[v * 3 + 2];
        if (dx * dx + dy * dy + dz * dz > 1e-10) ids.push(v);
      }
      const idArr = new Uint32Array(ids);
      const dp = new Float32Array(ids.length * 3), dn = new Float32Array(ids.length * 3);
      ids.forEach((v, i) => { for (let s = 0; s < 3; s++) { dp[i * 3 + s] = mo.position[v * 3 + s]; dn[i * 3 + s] = mo.normal ? mo.normal[v * 3 + s] : 0; } });
      m.morphs.push({ name: mo.name, count: ids.length, ids: this._blob(idArr), dp: this._blob(dp), dn: this._blob(dn) });
    }
    if (opts.meta) m.meta = opts.meta;
    this.meshes[name] = m;
    return m;
  }
  write(file) {
    const header = Buffer.from(JSON.stringify({ meshes: this.meshes, extra: this.extra }), 'utf8');
    const pad = (4 - ((4 + header.length) % 4)) % 4;
    const head = Buffer.alloc(4); head.writeUInt32LE(header.length + pad, 0);
    fs.writeFileSync(file, Buffer.concat([head, header, Buffer.alloc(pad, 0x20), ...this.chunks]));
    return 4 + header.length + pad + this.offset;
  }
}
function q8(f) { const o = new Int8Array(f.length); for (let i = 0; i < f.length; i++) o[i] = Math.round(clamp(f[i], -1, 1) * 127); return o; }
function u8(f) { const o = new Uint8Array(f.length); for (let i = 0; i < f.length; i++) o[i] = Math.round(clamp(f[i], 0, 1) * 255); return o; }

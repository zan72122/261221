// Narrow-band surface nets mesher + SDF projection / normals / AO, and a tiny binary container writer.
import fs from 'node:fs';

// sdf(x,y,z)->number.  bmin/bmax: bounds.  h: cell size.
// opts.region(x,y,z)->number: only blocks whose centre has region > -opts.regionPad are meshed.
// opts.lip: Lipschitz safety factor for the narrow band (default 1.5)
export function meshSDF(sdf, bmin, bmax, h, opts = {}) {
  const B = opts.block || 4;
  const lip = opts.lip || 1.5;
  const nx = Math.ceil((bmax[0] - bmin[0]) / h / B) * B;
  const ny = Math.ceil((bmax[1] - bmin[1]) / h / B) * B;
  const nz = Math.ceil((bmax[2] - bmin[2]) / h / B) * B;
  const sx = nx + 1, sy = ny + 1, sz = nz + 1;
  const vals = new Float32Array(sx * sy * sz).fill(NaN);
  const X = (i) => bmin[0] + i * h, Y = (j) => bmin[1] + j * h, Z = (k) => bmin[2] + k * h;
  const idx = (i, j, k) => i + sx * (j + sy * k);
  const cbx = nx / B, cby = ny / B, cbz = nz / B;
  let evals = 0;
  for (let k = 0; k <= cbz; k++) for (let j = 0; j <= cby; j++) for (let i = 0; i <= cbx; i++) {
    vals[idx(i * B, j * B, k * B)] = sdf(X(i * B), Y(j * B), Z(k * B)); evals++;
  }
  const thr = B * h * Math.sqrt(3) * lip;
  const active = new Uint8Array(cbx * cby * cbz);
  const regionPad = opts.regionPad ?? (B * h * 2);
  let nActive = 0;
  for (let k = 0; k < cbz; k++) for (let j = 0; j < cby; j++) for (let i = 0; i < cbx; i++) {
    let m = Infinity;
    for (let c = 0; c < 8; c++) {
      const v = Math.abs(vals[idx((i + (c & 1)) * B, (j + ((c >> 1) & 1)) * B, (k + ((c >> 2) & 1)) * B)]);
      if (v < m) m = v;
    }
    if (m > thr) continue;
    if (opts.region && opts.region(X(i * B + B / 2), Y(j * B + B / 2), Z(k * B + B / 2)) < -regionPad) continue;
    active[i + cbx * (j + cby * k)] = 1; nActive++;
    for (let c = 0; c <= B; c++) for (let b = 0; b <= B; b++) for (let a = 0; a <= B; a++) {
      const id = idx(i * B + a, j * B + b, k * B + c);
      if (vals[id] !== vals[id]) { vals[id] = sdf(X(i * B + a), Y(j * B + b), Z(k * B + c)); evals++; }
    }
  }
  // vertices
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const cidx = (i, j, k) => i + nx * (j + ny * k);
  const pos = [];
  const cv = new Float64Array(8);
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cells = [];
  for (let bk = 0; bk < cbz; bk++) for (let bj = 0; bj < cby; bj++) for (let bi = 0; bi < cbx; bi++) {
    if (!active[bi + cbx * (bj + cby * bk)]) continue;
    for (let c = 0; c < B; c++) for (let b = 0; b < B; b++) for (let a = 0; a < B; a++) {
      const i = bi * B + a, j = bj * B + b, k = bk * B + c;
      let mask = 0;
      for (let n = 0; n < 8; n++) {
        const v = vals[idx(i + (n & 1), j + ((n >> 1) & 1), k + ((n >> 2) & 1))];
        cv[n] = v; if (v < 0) mask |= 1 << n;
      }
      if (mask === 0 || mask === 255) continue;
      let px = 0, py = 0, pz = 0, cnt = 0;
      for (let e = 0; e < 12; e++) {
        const e0 = EDGES[e][0], e1 = EDGES[e][1];
        const v0 = cv[e0], v1 = cv[e1];
        if ((v0 < 0) === (v1 < 0)) continue;
        const t = v0 / (v0 - v1);
        px += (e0 & 1) + ((e1 & 1) - (e0 & 1)) * t;
        py += ((e0 >> 1) & 1) + (((e1 >> 1) & 1) - ((e0 >> 1) & 1)) * t;
        pz += ((e0 >> 2) & 1) + (((e1 >> 2) & 1) - ((e0 >> 2) & 1)) * t;
        cnt++;
      }
      cellVert[cidx(i, j, k)] = pos.length / 3;
      pos.push(X(i) + (px / cnt) * h, Y(j) + (py / cnt) * h, Z(k) + (pz / cnt) * h);
      cells.push(i, j, k);
    }
  }
  // quads
  const tris = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // choose shorter diagonal
    const d1 = dist2(pos, a, c), d2 = dist2(pos, b, d);
    if (d1 <= d2) { if (flip) tris.push(a, c, b, a, d, c); else tris.push(a, b, c, a, c, d); }
    else { if (flip) tris.push(a, d, b, b, d, c); else tris.push(a, b, d, b, c, d); }
  };
  for (let n = 0; n < cells.length; n += 3) {
    const i = cells[n], j = cells[n + 1], k = cells[n + 2];
    const v0 = vals[idx(i, j, k)];
    const s0 = v0 < 0;
    if (j > 0 && k > 0) { // x edge
      const v1 = vals[idx(i + 1, j, k)];
      if (s0 !== (v1 < 0)) quad(cellVert[cidx(i, j, k)], cellVert[cidx(i, j - 1, k)], cellVert[cidx(i, j - 1, k - 1)], cellVert[cidx(i, j, k - 1)], !s0);
    }
    if (i > 0 && k > 0) { // y edge
      const v1 = vals[idx(i, j + 1, k)];
      if (s0 !== (v1 < 0)) quad(cellVert[cidx(i, j, k)], cellVert[cidx(i, j, k - 1)], cellVert[cidx(i - 1, j, k - 1)], cellVert[cidx(i - 1, j, k)], !s0);
    }
    if (i > 0 && j > 0) { // z edge
      const v1 = vals[idx(i, j, k + 1)];
      if (s0 !== (v1 < 0)) quad(cellVert[cidx(i, j, k)], cellVert[cidx(i - 1, j, k)], cellVert[cidx(i - 1, j - 1, k)], cellVert[cidx(i, j - 1, k)], !s0);
    }
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(tris), evals, nActive };
}
function dist2(p, a, b) {
  const dx = p[a * 3] - p[b * 3], dy = p[a * 3 + 1] - p[b * 3 + 1], dz = p[a * 3 + 2] - p[b * 3 + 2];
  return dx * dx + dy * dy + dz * dz;
}

// Newton-project vertices on the zero set and compute gradient normals.
export function refine(sdf, pos, eps, iters = 2) {
  const n = pos.length / 3;
  const nrm = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    let gx = 0, gy = 0, gz = 1;
    for (let it = 0; it <= iters; it++) {
      gx = sdf(x + eps, y, z) - sdf(x - eps, y, z);
      gy = sdf(x, y + eps, z) - sdf(x, y - eps, z);
      gz = sdf(x, y, z + eps) - sdf(x, y, z - eps);
      const gl = Math.hypot(gx, gy, gz) || 1;
      const g = gl / (2 * eps); // gradient magnitude
      gx /= gl; gy /= gl; gz /= gl;
      if (it === iters) break;
      let d = sdf(x, y, z) / Math.max(g, 0.5);
      const lim = eps * 4; if (d > lim) d = lim; else if (d < -lim) d = -lim;
      x -= gx * d; y -= gy * d; z -= gz * d;
    }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    nrm[v * 3] = gx; nrm[v * 3 + 1] = gy; nrm[v * 3 + 2] = gz;
  }
  return nrm;
}

// SDF ambient occlusion along the normal. Returns Float32Array 0..1 (1 = open)
export function bakeAO(sdf, pos, nrm, dists, strength = 1) {
  const n = pos.length / 3;
  const ao = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
    let occ = 0, wsum = 0, w = 1;
    for (const d of dists) {
      const s = sdf(x + nx * d, y + ny * d, z + nz * d);
      occ += w * Math.max(0, d - s) / d; wsum += w; w *= 0.7;
    }
    ao[v] = Math.max(0, 1 - strength * occ / wsum);
  }
  return ao;
}

// keep triangles for which pred(cx,cy,cz) is true; compacts vertices. attrs: {name: {a: TypedArray, n: size}}
export function filterTris(mesh, pred) {
  const { pos, idx } = mesh;
  const keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3, cy = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3, cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
    if (pred(cx, cy, cz)) keep.push(a, b, c);
  }
  const remap = new Int32Array(pos.length / 3).fill(-1);
  const np = [];
  const ni = new Uint32Array(keep.length);
  for (let t = 0; t < keep.length; t++) {
    const v = keep[t];
    if (remap[v] < 0) { remap[v] = np.length / 3; np.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); }
    ni[t] = remap[v];
  }
  return { pos: new Float32Array(np), idx: ni };
}

export function mergeMeshes(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.pos.length / 3; ni += m.idx.length; }
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const m of list) {
    pos.set(m.pos, vo * 3);
    for (let i = 0; i < m.idx.length; i++) idx[io + i] = m.idx[i] + vo;
    vo += m.pos.length / 3; io += m.idx.length;
  }
  return { pos, idx };
}

// octahedral-encode unit normals into Int16 pairs
export function octEncode(nrm) {
  const n = nrm.length / 3; const out = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) {
    let x = nrm[i * 3], y = nrm[i * 3 + 1], z = nrm[i * 3 + 2];
    const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= s; y /= s; z /= s;
    if (z < 0) { const ox = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1), oy = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = ox; y = oy; }
    out[i * 2] = Math.round(Math.max(-1, Math.min(1, x)) * 32767); out[i * 2 + 1] = Math.round(Math.max(-1, Math.min(1, y)) * 32767);
  }
  return out;
}

// --- container ---------------------------------------------------------------------------
// writeBin(path, { sectionName: { attrs: { name: {data: TypedArray, size, norm?} }, index: Uint32Array|null, meta:{} } })
const TYPES = new Map([[Float32Array, 'f32'], [Uint32Array, 'u32'], [Int16Array, 'i16'], [Uint16Array, 'u16'], [Uint8Array, 'u8'], [Int8Array, 'i8']]);
export function writeBin(file, sections, meta = {}) {
  const header = { meta, sections: {} };
  const chunks = []; let off = 0;
  const put = (ta) => {
    const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; }
    const o = off; const buf = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength); chunks.push(buf); off += buf.length; return o;
  };
  for (const [name, s] of Object.entries(sections)) {
    const hs = { attrs: {}, meta: s.meta || {} };
    for (const [an, a] of Object.entries(s.attrs)) {
      hs.attrs[an] = { type: TYPES.get(a.data.constructor), size: a.size, norm: !!a.norm, count: a.data.length, offset: put(a.data) };
    }
    if (s.index) hs.index = { type: 'u32', count: s.index.length, offset: put(s.index) };
    header.sections[name] = hs;
  }
  const hjson = Buffer.from(JSON.stringify(header), 'utf8');
  const hpad = (4 - (hjson.length % 4)) % 4;
  const head = Buffer.alloc(8);
  head.writeUInt32LE(0x35305250, 0); // 'PR05'
  head.writeUInt32LE(hjson.length + hpad, 4);
  fs.writeFileSync(file, Buffer.concat([head, hjson, Buffer.alloc(hpad, 0x20), ...chunks]));
  return 8 + hjson.length + hpad + off;
}

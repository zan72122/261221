// Surface-nets mesher on a non-uniform tensor grid with narrow-band block culling.
// sdf(x,y,z) -> signed pseudo-distance (negative inside).

// Build a 1D axis with variable spacing. segs = [[pos, spacing], ...] control points (linear interp of spacing).
export function makeAxis(lo, hi, spacingAt) {
  const out = [lo];
  let x = lo;
  while (x < hi) { const h = spacingAt(x); x += h; out.push(x); }
  return Float64Array.from(out);
}

export function surfaceNets(sdf, xs, ys, zs, opts = {}) {
  const nx = xs.length, ny = ys.length, nz = zs.length;
  const L = opts.lipschitz ?? 1.6;      // safety factor for block culling
  const B = opts.block ?? 6;
  const N = nx * ny * nz;
  const vals = new Float32Array(N).fill(NaN);
  const idx = (i, j, k) => i + nx * (j + ny * k);
  let evals = 0;
  for (let k0 = 0; k0 < nz - 1; k0 += B) {
    const k1 = Math.min(k0 + B, nz - 1);
    for (let j0 = 0; j0 < ny - 1; j0 += B) {
      const j1 = Math.min(j0 + B, ny - 1);
      for (let i0 = 0; i0 < nx - 1; i0 += B) {
        const i1 = Math.min(i0 + B, nx - 1);
        const cx = 0.5 * (xs[i0] + xs[i1]), cy = 0.5 * (ys[j0] + ys[j1]), cz = 0.5 * (zs[k0] + zs[k1]);
        const hr = 0.5 * Math.hypot(xs[i1] - xs[i0], ys[j1] - ys[j0], zs[k1] - zs[k0]);
        const d = sdf(cx, cy, cz); evals++;
        if (Math.abs(d) > hr * L) {
          const s = d > 0 ? 1e3 : -1e3;
          for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) { let o = idx(i0, j, k); for (let i = i0; i <= i1; i++, o++) if (vals[o] !== vals[o]) vals[o] = s; }
        } else {
          for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) { let o = idx(i0, j, k); for (let i = i0; i <= i1; i++, o++) { const v = vals[o]; if (v !== v || Math.abs(v) > 999) { vals[o] = sdf(xs[i], ys[j], zs[k]); evals++; } } }
        }
      }
    }
  }
  // vertices
  const cellVert = new Map();
  const pos = [];
  const cellIdx = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const corner = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const o = idx(i, j, k);
      corner[0] = vals[o]; corner[1] = vals[o + 1]; corner[2] = vals[o + nx]; corner[3] = vals[o + nx + 1];
      const o2 = o + nx * ny;
      corner[4] = vals[o2]; corner[5] = vals[o2 + 1]; corner[6] = vals[o2 + nx]; corner[7] = vals[o2 + nx + 1];
      let mask = 0;
      for (let c = 0; c < 8; c++) if (corner[c] < 0) mask |= 1 << c;
      if (mask === 0 || mask === 255) continue;
      // average of edge crossings
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      const x0 = xs[i], x1 = xs[i + 1], y0 = ys[j], y1 = ys[j + 1], z0 = zs[k], z1 = zs[k + 1];
      const E = (a, b, ax, ay, az, bx, by, bz) => {
        const va = corner[a], vb = corner[b];
        if ((va < 0) !== (vb < 0)) { const t = va / (va - vb); sx += ax + (bx - ax) * t; sy += ay + (by - ay) * t; sz += az + (bz - az) * t; cnt++; }
      };
      E(0, 1, x0, y0, z0, x1, y0, z0); E(2, 3, x0, y1, z0, x1, y1, z0); E(4, 5, x0, y0, z1, x1, y0, z1); E(6, 7, x0, y1, z1, x1, y1, z1);
      E(0, 2, x0, y0, z0, x0, y1, z0); E(1, 3, x1, y0, z0, x1, y1, z0); E(4, 6, x0, y0, z1, x0, y1, z1); E(5, 7, x1, y0, z1, x1, y1, z1);
      E(0, 4, x0, y0, z0, x0, y0, z1); E(1, 5, x1, y0, z0, x1, y0, z1); E(2, 6, x0, y1, z0, x0, y1, z1); E(3, 7, x1, y1, z0, x1, y1, z1);
      cellVert.set(cellIdx(i, j, k), pos.length / 3);
      pos.push(sx / cnt, sy / cnt, sz / cnt);
    }
  }
  // quads
  const tris = [];
  const quad = (a, b, c, d, flip) => {
    if (a === undefined || b === undefined || c === undefined || d === undefined) return;
    // split along shorter diagonal
    const dAC = Math.hypot(pos[a * 3] - pos[c * 3], pos[a * 3 + 1] - pos[c * 3 + 1], pos[a * 3 + 2] - pos[c * 3 + 2]);
    const dBD = Math.hypot(pos[b * 3] - pos[d * 3], pos[b * 3 + 1] - pos[d * 3 + 1], pos[b * 3 + 2] - pos[d * 3 + 2]);
    if (dAC <= dBD) { if (flip) tris.push(a, c, b, a, d, c); else tris.push(a, b, c, a, c, d); }
    else { if (flip) tris.push(a, d, b, b, d, c); else tris.push(a, b, d, b, c, d); }
  };
  const cv = (i, j, k) => cellVert.get(cellIdx(i, j, k));
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = idx(i, j, k), v0 = vals[o];
    const s0 = v0 < 0;
    // x edge
    if (s0 !== (vals[o + 1] < 0)) quad(cv(i, j - 1, k - 1), cv(i, j, k - 1), cv(i, j, k), cv(i, j - 1, k), !s0);
    if (s0 !== (vals[o + nx] < 0)) quad(cv(i - 1, j, k - 1), cv(i - 1, j, k), cv(i, j, k), cv(i, j, k - 1), !s0);
    if (s0 !== (vals[o + nx * ny] < 0)) quad(cv(i - 1, j - 1, k), cv(i, j - 1, k), cv(i, j, k), cv(i - 1, j, k), !s0);
  }
  const P = Float32Array.from(pos);
  const nv = P.length / 3;
  // project to iso-surface & compute normals
  const Nrm = new Float32Array(nv * 3);
  const h = opts.gradEps ?? 0.0025;
  const maxMove = opts.maxMove ?? 0.004;
  const grad = (x, y, z, out) => {
    out[0] = sdf(x + h, y, z) - sdf(x - h, y, z);
    out[1] = sdf(x, y + h, z) - sdf(x, y - h, z);
    out[2] = sdf(x, y, z + h) - sdf(x, y, z - h);
  };
  const g = [0, 0, 0];
  const iters = opts.projectIters ?? 2;
  for (let v = 0; v < nv; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    for (let it = 0; it < iters; it++) {
      const d = sdf(x, y, z);
      grad(x, y, z, g);
      const gl = Math.hypot(g[0], g[1], g[2]) / (2 * h);
      if (gl < 1e-6) break;
      let step = d / gl;
      step = clamp1(step, maxMove);
      const il = 1 / (gl * 2 * h);
      x -= g[0] * il * step; y -= g[1] * il * step; z -= g[2] * il * step;
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    grad(x, y, z, g);
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    Nrm[v * 3] = g[0] / l; Nrm[v * 3 + 1] = g[1] / l; Nrm[v * 3 + 2] = g[2] / l;
  }
  return { position: P, normal: Nrm, index: Uint32Array.from(tris), evals };
}
function clamp1(x, m) { return x > m ? m : x < -m ? -m : x; }

// keep triangles for which keep(cx,cy,cz, i0,i1,i2) is true; compacts vertices. attrs: {name: {array, itemSize}}
export function filterMesh(mesh, keepTri) {
  const P = mesh.position, I = mesh.index;
  const used = new Int32Array(P.length / 3).fill(-1);
  const newI = [];
  let nv = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const cx = (P[a * 3] + P[b * 3] + P[c * 3]) / 3, cy = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3, cz = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3;
    if (!keepTri(cx, cy, cz, a, b, c)) continue;
    for (const v of [a, b, c]) { if (used[v] < 0) used[v] = nv++; newI.push(used[v]); }
  }
  const remap = (arr, size) => {
    const out = new arr.constructor(nv * size);
    for (let v = 0; v < used.length; v++) if (used[v] >= 0) for (let s = 0; s < size; s++) out[used[v] * size + s] = arr[v * size + s];
    return out;
  };
  const out = { index: Uint32Array.from(newI) };
  for (const key of Object.keys(mesh)) {
    if (key === 'index' || key === 'evals') continue;
    const arr = mesh[key];
    out[key] = remap(arr, arr.length / (P.length / 3));
  }
  return out;
}

// remove small disconnected components (keeps components with >= minTris triangles)
export function removeSmallComponents(mesh, minTris) {
  const I = mesh.index, nv = mesh.position.length / 3;
  const parent = new Int32Array(nv); for (let i = 0; i < nv; i++) parent[i] = i;
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  for (let t = 0; t < I.length; t += 3) { const a = find(I[t]), b = find(I[t + 1]), c = find(I[t + 2]); parent[b] = a; parent[c] = a; }
  const count = new Map();
  for (let t = 0; t < I.length; t += 3) { const r = find(I[t]); count.set(r, (count.get(r) || 0) + 1); }
  return filterMesh(mesh, (cx, cy, cz, a) => count.get(find(a)) >= minTris);
}

// binary pack: header JSON + raw buffers (optionally re-encoded)
// enc[name]: 'q16' (float -> uint16 over [min,max]), 'n8' (unit float -> int8), 'u8' (0..1 float -> uint8), 'vd' (uint32 -> zigzag delta varint), 'q16d' (signed float deltas -> int16 with scale)
function encode(arr, how) {
  if (how === 'q16') {
    let mn = Infinity, mx = -Infinity; for (let i = 0; i < arr.length; i++) { if (arr[i] < mn) mn = arr[i]; if (arr[i] > mx) mx = arr[i]; }
    const o = new Uint16Array(arr.length), sc = 65535 / Math.max(mx - mn, 1e-9);
    for (let i = 0; i < arr.length; i++) o[i] = Math.round((arr[i] - mn) * sc);
    return { data: o, info: { enc: 'q16', min: mn, max: mx } };
  }
  if (how === 'q16d') {
    let m = 0; for (let i = 0; i < arr.length; i++) m = Math.max(m, Math.abs(arr[i]));
    const o = new Int16Array(arr.length), sc = 32767 / Math.max(m, 1e-9);
    for (let i = 0; i < arr.length; i++) o[i] = Math.round(arr[i] * sc);
    return { data: o, info: { enc: 'q16d', max: m } };
  }
  if (how === 'n8') { const o = new Int8Array(arr.length); for (let i = 0; i < arr.length; i++) o[i] = Math.max(-127, Math.min(127, Math.round(arr[i] * 127))); return { data: o, info: { enc: 'n8' } }; }
  if (how === 'u8') { const o = new Uint8Array(arr.length); for (let i = 0; i < arr.length; i++) o[i] = Math.max(0, Math.min(255, Math.round(arr[i] * 255))); return { data: o, info: { enc: 'u8' } }; }
  if (how === 'vd') {
    const bytes = []; let prev = 0;
    for (let i = 0; i < arr.length; i++) { const d = arr[i] - prev; prev = arr[i]; let z = d >= 0 ? d * 2 : -d * 2 - 1; while (z >= 128) { bytes.push((z & 127) | 128); z = Math.floor(z / 128); } bytes.push(z); }
    return { data: Uint8Array.from(bytes), info: { enc: 'vd', count: arr.length } };
  }
  return { data: arr, info: {} };
}
export function packBin(obj) {
  const header = { meta: obj.meta || {}, buffers: {} };
  let off = 0;
  const parts = [];
  for (const [name, arr0] of Object.entries(obj.buffers)) {
    const { data: arr, info } = encode(arr0, (obj.enc || {})[name]);
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (off % 4)) % 4;
    if (pad) { parts.push(new Uint8Array(pad)); off += pad; }
    header.buffers[name] = { type: arr.constructor.name, offset: off, length: arr.length, ...info };
    parts.push(bytes); off += bytes.length;
  }
  let hs = JSON.stringify(header);
  while ((hs.length + 8) % 4) hs += ' ';
  const hb = Buffer.from(hs, 'utf8');
  const pre = Buffer.alloc(8);
  pre.writeUInt32LE(0x31303050, 0); // 'P001'
  pre.writeUInt32LE(hb.length, 4);
  return Buffer.concat([pre, hb, ...parts.map(p => Buffer.from(p.buffer, p.byteOffset, p.byteLength))]);
}

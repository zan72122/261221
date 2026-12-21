// Naive surface nets on a dense grid with a coarse pre-pass (sparse evaluation).
// sdf(x,y,z) -> signed distance (negative inside), any units.
// Returns { pos: Float32Array, nrm: Float32Array, idx: Uint32Array }
export function surfaceNets(sdf, min, max, cell, opts = {}) {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1, ny = Math.ceil((max[1] - min[1]) / cell) + 1, nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const N = nx * ny * nz;
  const val = new Float32Array(N);
  const B = opts.block || 4;
  // coarse pass: evaluate block centres; skip blocks certainly far from the surface
  const bx = Math.ceil(nx / B), by = Math.ceil(ny / B), bz = Math.ceil(nz / B);
  const diag = Math.sqrt(3) * B * cell * 0.5 * (opts.lip || 1.6) + cell;
  let evals = 0;
  for (let k = 0; k < bz; k++) for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
    const cx = min[0] + (i * B + B * 0.5) * cell, cy = min[1] + (j * B + B * 0.5) * cell, cz = min[2] + (k * B + B * 0.5) * cell;
    const d = sdf(cx, cy, cz); evals++;
    const far = Math.abs(d) > diag;
    for (let kk = k * B; kk < Math.min((k + 1) * B, nz); kk++) for (let jj = j * B; jj < Math.min((j + 1) * B, ny); jj++) for (let ii = i * B; ii < Math.min((i + 1) * B, nx); ii++) {
      const id = (kk * ny + jj) * nx + ii;
      if (far) val[id] = d; else { val[id] = sdf(min[0] + ii * cell, min[1] + jj * cell, min[2] + kk * cell); evals++; }
    }
  }
  // vertices
  const vid = new Int32Array(N).fill(-1);
  const P = [];
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { const v = val[((k + corner[c][2]) * ny + (j + corner[c][1])) * nx + (i + corner[c][0])]; cv[c] = v; if (v < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      const va = cv[a], vb = cv[b];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      sx += corner[a][0] + (corner[b][0] - corner[a][0]) * t; sy += corner[a][1] + (corner[b][1] - corner[a][1]) * t; sz += corner[a][2] + (corner[b][2] - corner[a][2]) * t; n++;
    }
    vid[(k * ny + j) * nx + i] = P.length / 3;
    P.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell);
  }
  // quads
  const I = [];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) I.push(a, c, b, a, d, c); else I.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const id = (k * ny + j) * nx + i; const v0 = val[id] < 0;
    // x edge
    if (i < nx - 1) { const v1 = val[id + 1] < 0; if (v0 !== v1) quad(vid[id], vid[id - nx], vid[id - nx - nx * ny], vid[id - nx * ny], v0); }
    if (j < ny - 1) { const v1 = val[id + nx] < 0; if (v0 !== v1) quad(vid[id], vid[id - nx * ny], vid[id - nx * ny - 1], vid[id - 1], v0); }
    if (k < nz - 1) { const v1 = val[id + nx * ny] < 0; if (v0 !== v1) quad(vid[id], vid[id - 1], vid[id - 1 - nx], vid[id - nx], v0); }
  }
  const pos = new Float32Array(P), nv = pos.length / 3;
  // optional: pull vertices onto the surface + analytic gradient normals
  const nrm = new Float32Array(pos.length);
  const e = cell * 0.5;
  for (let v = 0; v < nv; v++) {
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    let gx = 0, gy = 0, gz = 0;
    for (let it = 0; it < (opts.project === false ? 1 : 2); it++) {
      const d = sdf(x, y, z);
      gx = sdf(x + e, y, z) - sdf(x - e, y, z); gy = sdf(x, y + e, z) - sdf(x, y - e, z); gz = sdf(x, y, z + e) - sdf(x, y, z - e);
      const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      if (opts.project !== false && it === 0) { const s = Math.max(-cell, Math.min(cell, d)) * 0.9; x -= gx * s; y -= gy * s; z -= gz * s; }
    }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    nrm[v * 3] = gx; nrm[v * 3 + 1] = gy; nrm[v * 3 + 2] = gz;
  }
  // fix winding so that triangle normals agree with the gradient
  const idx = new Uint32Array(I);
  let flipCount = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    if (fx * nrm[a * 3] + fy * nrm[a * 3 + 1] + fz * nrm[a * 3 + 2] < 0) { idx[t + 1] = c; idx[t + 2] = b; flipCount++; }
  }
  return { pos, nrm, idx, stats: { grid: [nx, ny, nz], evals, verts: nv, tris: idx.length / 3, flipCount } };
}

// distance helpers (all return approximate signed distances)
export const sdSphere = (x, y, z, cx, cy, cz, r) => Math.hypot(x - cx, y - cy, z - cz) - r;
export function sdEllipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const ex = (x - cx) / rx, ey = (y - cy) / ry, ez = (z - cz) / rz;
  const k0 = Math.sqrt(ex * ex + ey * ey + ez * ez);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const k1 = Math.sqrt(ex * ex / (rx * rx) + ey * ey / (ry * ry) + ez * ez / (rz * rz));
  return k0 * (k0 - 1) / k1;
}
// capsule with different radii at both ends (round cone, approximate)
export function sdCone(x, y, z, ax, ay, az, bx, by, bz, ra, rb) {
  const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az;
  const h = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(px - dx * h, py - dy * h, pz - dz * h) - (ra + (rb - ra) * h);
}
// returns [distance, h] for skinning weights
export function capsuleH(x, y, z, ax, ay, az, bx, by, bz) {
  const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az;
  return (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz);
}

// Surface Nets による等値面抽出 + ニュートン射影。疎なブロック評価で高速化。
// sdf(x,y,z)->距離。region: {min:[3], max:[3], h}, keep(x,y,z)->bool（セル中心がこの領域のものだけ面を出す）
export function mesh(sdf, region, keep = null, opts = {}) {
  const h = region.h, o = region.min;
  const nx = Math.ceil((region.max[0] - o[0]) / h) + 1, ny = Math.ceil((region.max[1] - o[1]) / h) + 1, nz = Math.ceil((region.max[2] - o[2]) / h) + 1;
  const N = nx * ny * nz;
  const val = new Float32Array(N);
  const B = 8, lip = opts.lip || 2.2;   // ブロック幅と安全係数
  const t0 = Date.now(); let evals = 0;
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const ei = Math.min(bi + B, nx), ej = Math.min(bj + B, ny), ek = Math.min(bk + B, nz);
    const cx = o[0] + (bi + ei - 1) * 0.5 * h, cy = o[1] + (bj + ej - 1) * 0.5 * h, cz = o[2] + (bk + ek - 1) * 0.5 * h;
    const dc = sdf(cx, cy, cz); evals++;
    const rad = Math.hypot(ei - bi, ej - bj, ek - bk) * 0.5 * h + h;
    if (Math.abs(dc) > rad * lip) {
      const v = dc > 0 ? 1e3 : -1e3;
      for (let k = bk; k < ek; k++) for (let j = bj; j < ej; j++) { const base = (k * ny + j) * nx; for (let i = bi; i < ei; i++) val[base + i] = v; }
    } else {
      for (let k = bk; k < ek; k++) for (let j = bj; j < ej; j++) { const base = (k * ny + j) * nx; const y = o[1] + j * h, z = o[2] + k * h; for (let i = bi; i < ei; i++) { val[base + i] = sdf(o[0] + i * h, y, z); evals++; } }
    }
  }
  // セル頂点
  const cellV = new Int32Array(N).fill(-1);
  const P = [];
  const idx = (i, j, k) => (k * ny + j) * nx + i;
  const cornerOff = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { const co = cornerOff[c]; const v = val[idx(i + co[0], j + co[1], k + co[2])]; cv[c] = v; if (v < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let e = 0; e < 12; e++) {
      const a = edges[e][0], b = edges[e][1];
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const t = cv[a] / (cv[a] - cv[b]); const ca = cornerOff[a], cb = cornerOff[b];
      sx += ca[0] + (cb[0] - ca[0]) * t; sy += ca[1] + (cb[1] - ca[1]) * t; sz += ca[2] + (cb[2] - ca[2]) * t; n++;
    }
    cellV[idx(i, j, k)] = P.length / 3;
    P.push(o[0] + (i + sx / n) * h, o[1] + (j + sy / n) * h, o[2] + (k + sz / n) * h);
  }
  // 面（符号が変わる格子辺ごとに四角形）
  const I = [];
  const inKeep = (i, j, k) => !keep || keep(o[0] + (i + 0.5) * h, o[1] + (j + 0.5) * h, o[2] + (k + 0.5) * h);
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) I.push(a, c, b, a, d, c); else I.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v0 = val[idx(i, j, k)];
    const s0 = v0 < 0;
    if (!inKeep(i, j, k)) continue;
    if (s0 !== (val[idx(i + 1, j, k)] < 0)) quad(cellV[idx(i, j - 1, k - 1)], cellV[idx(i, j, k - 1)], cellV[idx(i, j, k)], cellV[idx(i, j - 1, k)], !s0);
    if (s0 !== (val[idx(i, j + 1, k)] < 0)) quad(cellV[idx(i - 1, j, k - 1)], cellV[idx(i - 1, j, k)], cellV[idx(i, j, k)], cellV[idx(i, j, k - 1)], !s0);
    if (s0 !== (val[idx(i, j, k + 1)] < 0)) quad(cellV[idx(i - 1, j - 1, k)], cellV[idx(i, j - 1, k)], cellV[idx(i, j, k)], cellV[idx(i - 1, j, k)], !s0);
  }
  // 使われた頂点だけに詰め直す
  const remap = new Int32Array(P.length / 3).fill(-1); let nv = 0;
  for (let t = 0; t < I.length; t++) { if (remap[I[t]] < 0) remap[I[t]] = nv++; I[t] = remap[I[t]]; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3);
  for (let v = 0; v < remap.length; v++) { const r = remap[v]; if (r >= 0) { pos[r * 3] = P[v * 3]; pos[r * 3 + 1] = P[v * 3 + 1]; pos[r * 3 + 2] = P[v * 3 + 2]; } }
  // ニュートン射影と勾配法線
  const e = h * 0.35, g = [0, 0, 0];
  const grad = (x, y, z) => { g[0] = sdf(x + e, y, z) - sdf(x - e, y, z); g[1] = sdf(x, y + e, z) - sdf(x, y - e, z); g[2] = sdf(x, y, z + e) - sdf(x, y, z - e); const l = Math.hypot(g[0], g[1], g[2]) || 1; g[0] /= l; g[1] /= l; g[2] /= l; return l / (2 * e); };
  for (let v = 0; v < nv; v++) {
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    for (let it = 0; it < 2; it++) { const gl = grad(x, y, z); const d = sdf(x, y, z); const st = clamp(d / Math.max(gl, 0.3), -h, h); x -= g[0] * st; y -= g[1] * st; z -= g[2] * st; }
    grad(x, y, z);
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nrm[v * 3] = g[0]; nrm[v * 3 + 1] = g[1]; nrm[v * 3 + 2] = g[2];
  }
  // 面の向きを勾配に合わせる
  let flips = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    if (fx * (nrm[a] + nrm[b] + nrm[c]) + fy * (nrm[a + 1] + nrm[b + 1] + nrm[c + 1]) + fz * (nrm[a + 2] + nrm[b + 2] + nrm[c + 2]) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; flips++; }
  }
  if (opts.log !== false) console.log(`  mesh ${nx}x${ny}x${nz} h=${h}: ${nv} verts, ${I.length / 3} tris, ${evals} evals, ${Date.now() - t0}ms`);
  return { pos, nrm, idx: new Uint32Array(I), nv };
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// 距離関数 → 高密度メッシュ（Surface Nets）。表面の近くだけ評価する。
// sdf(x,y,z) → 距離。opts: {min:[x,y,z], max:[x,y,z], h, block, band, keep(x,y,z)→bool}
export function meshSDF(sdf, opts) {
  const h = opts.h, B = opts.block || 8, band = opts.band || 2.2;
  const [x0, y0, z0] = opts.min;
  const nx = Math.ceil((opts.max[0] - x0) / h), ny = Math.ceil((opts.max[1] - y0) / h), nz = Math.ceil((opts.max[2] - z0) / h);
  const sx = nx + 1, sy = ny + 1, sz = nz + 1;
  const val = new Float32Array(sx * sy * sz).fill(NaN);
  const SI = (i, j, k) => i + sx * (j + sy * k);
  const halfDiag = B * h * 0.5 * Math.sqrt(3);
  const active = [];
  let evals = 0;
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const cx = x0 + (bi + B * 0.5) * h, cy = y0 + (bj + B * 0.5) * h, cz = z0 + (bk + B * 0.5) * h;
    const d = sdf(cx, cy, cz); evals++;
    if (Math.abs(d) > halfDiag * band + h) continue;
    active.push(bi, bj, bk);
    const i1 = Math.min(bi + B, nx), j1 = Math.min(bj + B, ny), k1 = Math.min(bk + B, nz);
    for (let k = bk; k <= k1; k++) for (let j = bj; j <= j1; j++) for (let i = bi; i <= i1; i++) {
      const id = SI(i, j, k);
      if (val[id] !== val[id]) { val[id] = sdf(x0 + i * h, y0 + j * h, z0 + k * h); evals++; }
    }
  }
  // 頂点
  const cellV = new Int32Array(nx * ny * nz).fill(-1);
  const CI = (i, j, k) => i + nx * (j + ny * k);
  const pos = [];
  const c = new Float64Array(8);
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const CO = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  for (let a = 0; a < active.length; a += 3) {
    const bi = active[a], bj = active[a + 1], bk = active[a + 2];
    const i1 = Math.min(bi + B, nx), j1 = Math.min(bj + B, ny), k1 = Math.min(bk + B, nz);
    for (let k = bk; k < k1; k++) for (let j = bj; j < j1; j++) for (let i = bi; i < i1; i++) {
      let mask = 0, bad = false;
      for (let q = 0; q < 8; q++) { const v = val[SI(i + CO[q][0], j + CO[q][1], k + CO[q][2])]; if (v !== v) { bad = true; break; } c[q] = v; if (v < 0) mask |= 1 << q; }
      if (bad || mask === 0 || mask === 255) continue;
      let px = 0, py = 0, pz = 0, n = 0;
      for (let e = 0; e < 12; e++) {
        const a0 = EDGES[e][0], a1 = EDGES[e][1];
        const v0 = c[a0], v1 = c[a1];
        if ((v0 < 0) === (v1 < 0)) continue;
        const t = v0 / (v0 - v1);
        px += CO[a0][0] + (CO[a1][0] - CO[a0][0]) * t; py += CO[a0][1] + (CO[a1][1] - CO[a0][1]) * t; pz += CO[a0][2] + (CO[a1][2] - CO[a0][2]) * t; n++;
      }
      cellV[CI(i, j, k)] = pos.length / 3;
      pos.push(x0 + (i + px / n) * h, y0 + (j + py / n) * h, z0 + (k + pz / n) * h);
    }
  }
  // 面（符号が変わる格子の辺ごとに四角形）
  const idx = [];
  const keep = opts.keep;
  const quad = (a, b, cc, d, flip) => {
    if (a < 0 || b < 0 || cc < 0 || d < 0) return;
    if (keep) {
      const mx = (pos[a * 3] + pos[b * 3] + pos[cc * 3] + pos[d * 3]) * 0.25, my = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[cc * 3 + 1] + pos[d * 3 + 1]) * 0.25, mz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[cc * 3 + 2] + pos[d * 3 + 2]) * 0.25;
      if (!keep(mx, my, mz)) return;
    }
    // 短い対角線で割る
    const d1 = dist2(pos, a, cc), d2 = dist2(pos, b, d);
    if (d1 <= d2) { if (flip) idx.push(a, cc, b, a, d, cc); else idx.push(a, b, cc, a, cc, d); }
    else { if (flip) idx.push(b, a, d, b, d, cc); else idx.push(a, b, d, b, cc, d); }
  };
  for (let a = 0; a < active.length; a += 3) {
    const bi = active[a], bj = active[a + 1], bk = active[a + 2];
    const i1 = Math.min(bi + B, nx), j1 = Math.min(bj + B, ny), k1 = Math.min(bk + B, nz);
    for (let k = bk; k < k1; k++) for (let j = bj; j < j1; j++) for (let i = bi; i < i1; i++) {
      const v0 = val[SI(i, j, k)]; if (v0 !== v0) continue;
      // x 方向の辺
      if (j > 0 && k > 0 && i < nx) { const v1 = val[SI(i + 1, j, k)]; if (v1 === v1 && (v0 < 0) !== (v1 < 0)) quad(cellV[CI(i, j - 1, k - 1)], cellV[CI(i, j, k - 1)], cellV[CI(i, j, k)], cellV[CI(i, j - 1, k)], v0 >= 0); }
      if (i > 0 && k > 0 && j < ny) { const v1 = val[SI(i, j + 1, k)]; if (v1 === v1 && (v0 < 0) !== (v1 < 0)) quad(cellV[CI(i - 1, j, k - 1)], cellV[CI(i - 1, j, k)], cellV[CI(i, j, k)], cellV[CI(i, j, k - 1)], v0 >= 0); }
      if (i > 0 && j > 0 && k < nz) { const v1 = val[SI(i, j, k + 1)]; if (v1 === v1 && (v0 < 0) !== (v1 < 0)) quad(cellV[CI(i - 1, j - 1, k)], cellV[CI(i, j - 1, k)], cellV[CI(i, j, k)], cellV[CI(i - 1, j, k)], v0 >= 0); }
    }
  }
  // 使っていない頂点を捨てる
  const used = new Int32Array(pos.length / 3).fill(-1);
  let nv = 0;
  for (let i = 0; i < idx.length; i++) { if (used[idx[i]] < 0) used[idx[i]] = nv++; }
  const P = new Float32Array(nv * 3);
  for (let i = 0; i < used.length; i++) { const u = used[i]; if (u >= 0) { P[u * 3] = pos[i * 3]; P[u * 3 + 1] = pos[i * 3 + 1]; P[u * 3 + 2] = pos[i * 3 + 2]; } }
  const I = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) I[i] = used[idx[i]];
  // 表面へ寄せる（ニュートン法）＋法線
  const N = new Float32Array(nv * 3);
  const e = h * 0.35;
  for (let v = 0; v < nv; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    let gx = 0, gy = 0, gz = 0;
    for (let it = 0; it < 3; it++) {
      const d = sdf(x, y, z);
      gx = sdf(x + e, y, z) - sdf(x - e, y, z); gy = sdf(x, y + e, z) - sdf(x, y - e, z); gz = sdf(x, y, z + e) - sdf(x, y, z - e);
      const g2 = (gx * gx + gy * gy + gz * gz) / (4 * e * e);
      if (g2 < 1e-8) break;
      let s = d / g2; const lim = h * 0.6; // 動かしすぎない
      const sl = Math.abs(s) * Math.sqrt(g2); if (sl > lim) s *= lim / sl;
      if (it < 2) { x -= s * gx / (2 * e); y -= s * gy / (2 * e); z -= s * gz / (2 * e); }
    }
    const gl = Math.hypot(gx, gy, gz) || 1;
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    N[v * 3] = gx / gl; N[v * 3 + 1] = gy / gl; N[v * 3 + 2] = gz / gl;
  }
  return { position: P, normal: N, index: I, evals };
}
function dist2(p, a, b) { const dx = p[a * 3] - p[b * 3], dy = p[a * 3 + 1] - p[b * 3 + 1], dz = p[a * 3 + 2] - p[b * 3 + 2]; return dx * dx + dy * dy + dz * dz; }

// 動かした距離関数の表面へ、もとの頂点を寄せる（モーフ用の差分）
export function projectDelta(sdf, P, N, h, iters = 6) {
  const nv = P.length / 3, D = new Float32Array(nv * 3), e = h * 0.35;
  for (let v = 0; v < nv; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const d0 = sdf(x, y, z);
    if (Math.abs(d0) < 2e-6) continue;
    for (let it = 0; it < iters; it++) {
      const d = sdf(x, y, z);
      if (Math.abs(d) < 1e-6) break;
      const gx = (sdf(x + e, y, z) - sdf(x - e, y, z)) / (2 * e), gy = (sdf(x, y + e, z) - sdf(x, y - e, z)) / (2 * e), gz = (sdf(x, y, z + e) - sdf(x, y, z - e)) / (2 * e);
      const g2 = gx * gx + gy * gy + gz * gz; if (g2 < 1e-8) break;
      let s = d / g2; const sl = Math.abs(s) * Math.sqrt(g2), lim = 0.004; if (sl > lim) s *= lim / sl;
      x -= s * gx; y -= s * gy; z -= s * gz;
    }
    D[v * 3] = x - P[v * 3]; D[v * 3 + 1] = y - P[v * 3 + 1]; D[v * 3 + 2] = z - P[v * 3 + 2];
  }
  return D;
}

// 距離関数から法線
export function sdfNormal(sdf, x, y, z, e, out) {
  const gx = sdf(x + e, y, z) - sdf(x - e, y, z), gy = sdf(x, y + e, z) - sdf(x, y - e, z), gz = sdf(x, y, z + e) - sdf(x, y, z - e);
  const gl = Math.hypot(gx, gy, gz) || 1; out[0] = gx / gl; out[1] = gy / gl; out[2] = gz / gl; return out;
}

// 距離関数（SDF）で粘土のように造形し、Surface Nets で高密度メッシュ化する
const { abs, min, max, sqrt, hypot } = Math;

export const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return max(a, b) + h * h * k * 0.25; };
export const sph = (x, y, z, r) => sqrt(x * x + y * y + z * z) - r;
export function ell(x, y, z, rx, ry, rz) {
  const ax = x / rx, ay = y / ry, az = z / rz;
  const k0 = sqrt(ax * ax + ay * ay + az * az);
  const bx = ax / rx, by = ay / ry, bz = az / rz;
  const k1 = sqrt(bx * bx + by * by + bz * bz);
  return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -min(rx, min(ry, rz));
}
// 両端で半径の違うカプセル
export function cap(px, py, pz, ax, ay, az, bx, by, bz, ra, rb) {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const pax = px - ax, pay = py - ay, paz = pz - az;
  let h = (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz);
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * h);
}
export function torus(x, y, z, R, r) { const q = hypot(x, z) - R; return hypot(q, y) - r; }
export function rbox(x, y, z, bx, by, bz, r) {
  const qx = abs(x) - bx, qy = abs(y) - by, qz = abs(z) - bz;
  const ox = max(qx, 0), oy = max(qy, 0), oz = max(qz, 0);
  return sqrt(ox * ox + oy * oy + oz * oz) + min(max(qx, max(qy, qz)), 0) - r;
}

/**
 * f(x,y,z) → 距離。bounds=[x0,y0,z0,x1,y1,z1]、h=格子幅。
 * 表面近くのブロックだけを評価する narrow-band Surface Nets。
 * 返り値: { position:Float32Array, normal:Float32Array, index:Uint32Array }
 */
export function meshSDF(f, bounds, h, opt = {}) {
  const B = 4, safety = opt.safety || 1.9;
  const [x0, y0, z0, x1, y1, z1] = bounds;
  const nx = Math.ceil((x1 - x0) / h / B) * B, ny = Math.ceil((y1 - y0) / h / B) * B, nz = Math.ceil((z1 - z0) / h / B) * B;
  const sx = nx + 1, sy = ny + 1, sz = nz + 1;
  const val = new Float32Array(sx * sy * sz).fill(NaN);
  const cid = (i, j, k) => i + sx * (j + sy * k);
  const blocks = [];
  const half = B * h * 0.5, reach = half * 1.7320508 * safety;
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const d = f(x0 + bi * h + half, y0 + bj * h + half, z0 + bk * h + half);
    if (abs(d) > reach) continue;
    blocks.push(bi, bj, bk);
    for (let k = bk; k <= bk + B; k++) for (let j = bj; j <= bj + B; j++) for (let i = bi; i <= bi + B; i++) {
      const c = cid(i, j, k);
      if (val[c] !== val[c]) val[c] = f(x0 + i * h, y0 + j * h, z0 + k * h);
    }
  }
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const cell = (i, j, k) => i + nx * (j + ny * k);
  const pos = [];
  const CO = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1];
  const ED = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  const v = new Float64Array(8);
  for (let b = 0; b < blocks.length; b += 3) {
    const bi = blocks[b], bj = blocks[b + 1], bk = blocks[b + 2];
    for (let k = bk; k < bk + B; k++) for (let j = bj; j < bj + B; j++) for (let i = bi; i < bi + B; i++) {
      let m = 0;
      for (let c = 0; c < 8; c++) { const d = val[cid(i + CO[c * 3], j + CO[c * 3 + 1], k + CO[c * 3 + 2])]; v[c] = d; if (d < 0) m |= 1 << c; }
      if (m === 0 || m === 255) continue;
      let px = 0, py = 0, pz = 0, n = 0;
      for (let e = 0; e < 24; e += 2) {
        const a = ED[e], c = ED[e + 1];
        if ((v[a] < 0) === (v[c] < 0)) continue;
        const t = v[a] / (v[a] - v[c]);
        px += CO[a * 3] + (CO[c * 3] - CO[a * 3]) * t;
        py += CO[a * 3 + 1] + (CO[c * 3 + 1] - CO[a * 3 + 1]) * t;
        pz += CO[a * 3 + 2] + (CO[c * 3 + 2] - CO[a * 3 + 2]) * t;
        n++;
      }
      cellVert[cell(i, j, k)] = pos.length / 3;
      pos.push(x0 + (i + px / n) * h, y0 + (j + py / n) * h, z0 + (k + pz / n) * h);
    }
  }
  const idx = [];
  for (let b = 0; b < blocks.length; b += 3) {
    const bi = blocks[b], bj = blocks[b + 1], bk = blocks[b + 2];
    for (let k = bk; k < bk + B; k++) for (let j = bj; j < bj + B; j++) for (let i = bi; i < bi + B; i++) {
      const c0 = cellVert[cell(i, j, k)];
      if (c0 < 0) continue;
      const d0 = val[cid(i, j, k)];
      // x軸の辺
      if (j > 0 && k > 0) {
        const d1 = val[cid(i + 1, j, k)];
        if ((d0 < 0) !== (d1 < 0)) {
          const a = cellVert[cell(i, j - 1, k)], bq = cellVert[cell(i, j - 1, k - 1)], c = cellVert[cell(i, j, k - 1)];
          if (a >= 0 && bq >= 0 && c >= 0) { if (d0 < 0) idx.push(c0, a, bq, c0, bq, c); else idx.push(c0, bq, a, c0, c, bq); }
        }
      }
      // y軸の辺
      if (i > 0 && k > 0) {
        const d1 = val[cid(i, j + 1, k)];
        if ((d0 < 0) !== (d1 < 0)) {
          const a = cellVert[cell(i, j, k - 1)], bq = cellVert[cell(i - 1, j, k - 1)], c = cellVert[cell(i - 1, j, k)];
          if (a >= 0 && bq >= 0 && c >= 0) { if (d0 < 0) idx.push(c0, a, bq, c0, bq, c); else idx.push(c0, bq, a, c0, c, bq); }
        }
      }
      // z軸の辺
      if (i > 0 && j > 0) {
        const d1 = val[cid(i, j, k + 1)];
        if ((d0 < 0) !== (d1 < 0)) {
          const a = cellVert[cell(i - 1, j, k)], bq = cellVert[cell(i - 1, j - 1, k)], c = cellVert[cell(i, j - 1, k)];
          if (a >= 0 && bq >= 0 && c >= 0) { if (d0 < 0) idx.push(c0, a, bq, c0, bq, c); else idx.push(c0, bq, a, c0, c, bq); }
        }
      }
    }
  }
  // 表面へ射影し、勾配から法線を得る
  const P = new Float32Array(pos), N = new Float32Array(pos.length);
  const e = h * (opt.normalEps || 0.75);
  for (let i = 0; i < P.length; i += 3) {
    let x = P[i], y = P[i + 1], z = P[i + 2];
    for (let it = 0; it < 2; it++) {
      const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
      let gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
      const gl = hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      if (it === 0) {
        const dist = (a + b + c + d) * 0.25;
        const s = max(-h, min(h, dist));
        x -= gx * s; y -= gy * s; z -= gz * s;
      } else { N[i] = gx; N[i + 1] = gy; N[i + 2] = gz; }
    }
    P[i] = x; P[i + 1] = y; P[i + 2] = z;
  }
  return { position: P, normal: N, index: new Uint32Array(idx) };
}

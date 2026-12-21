// 距離関数の部品（数値だけで計算する。配列を作らない）
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const DEG = Math.PI / 180;

// なめらかな合成（k は混ざる幅）
export function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
export function smax(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; }
// a から b をなめらかに削る
export const ssub = (a, b, k) => smax(a, -b, k);

export function sdSphere(x, y, z, cx, cy, cz, r) { const dx = x - cx, dy = y - cy, dz = z - cz; return Math.sqrt(dx * dx + dy * dy + dz * dz) - r; }

// 楕円体（近似）
export function sdEllipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const ax = px / rx, ay = py / ry, az = pz / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const bx = px / (rx * rx), by = py / (ry * ry), bz = pz / (rz * rz);
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  return k0 * (k0 - 1.0) / k1;
}

// カプセル（両端の半径が違ってよい・線形補間の近似）
export function sdCapsule(x, y, z, ax, ay, az, bx, by, bz, ra, rb) {
  const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * h);
}
// カプセル上の位置 h も欲しいとき
export function capsuleH(x, y, z, ax, ay, az, bx, by, bz) {
  const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  return clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
}

// 2次ベジェ曲線までの距離（数値的に: 分割して最近点をさがす）。戻り値 [距離, t] を out に入れる
export function bezierDist(x, y, z, p0, p1, p2, out, N = 12) {
  let best = 1e9, bt = 0;
  let px = p0[0], py = p0[1], pz = p0[2];
  for (let i = 1; i <= N; i++) {
    const t = i / N, u = 1 - t;
    const qx = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0];
    const qy = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1];
    const qz = u * u * p0[2] + 2 * u * t * p1[2] + t * t * p2[2];
    const bax = qx - px, bay = qy - py, baz = qz - pz;
    const pax = x - px, pay = y - py, paz = z - pz;
    const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz + 1e-12), 0, 1);
    const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < best) { best = d; bt = (i - 1 + h) / N; }
    px = qx; py = qy; pz = qz;
  }
  out[0] = Math.sqrt(best); out[1] = bt;
  return out;
}

// 値ノイズ（なめらか）
function hash3(i, j, k) { let n = (i * 374761393 + j * 668265263 + k * 1274126177) | 0; n = (n ^ (n >>> 13)) * 1274126177 | 0; return ((n ^ (n >>> 16)) >>> 0) / 4294967295; }
export function vnoise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const fx = x - i, fy = y - j, fz = z - k;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const a = mix(mix(hash3(i, j, k), hash3(i + 1, j, k), ux), mix(hash3(i, j + 1, k), hash3(i + 1, j + 1, k), ux), uy);
  const b = mix(mix(hash3(i, j, k + 1), hash3(i + 1, j, k + 1), ux), mix(hash3(i, j + 1, k + 1), hash3(i + 1, j + 1, k + 1), ux), uy);
  return mix(a, b, uz);
}

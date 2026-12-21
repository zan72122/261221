// SDF の基本部品（単位 cm）
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const gauss = (x, s) => Math.exp(-(x * x) / (s * s));
export function sphere(x, y, z, cx, cy, cz, r) { return Math.hypot(x - cx, y - cy, z - cz) - r; }
export function ellipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const k0 = Math.hypot(px / rx, py / ry, pz / rz);
  const k1 = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
}
// 丸コーン（両端の半径が違うカプセル）
export function rcone(x, y, z, ax, ay, az, bx, by, bz, ra, rb) {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const pax = x - ax, pay = y - ay, paz = z - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  const h = sat((pax * bax + pay * bay + paz * baz) / l2);
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - (ra + (rb - ra) * h);
}
export function capsule(x, y, z, ax, ay, az, bx, by, bz, r) { return rcone(x, y, z, ax, ay, az, bx, by, bz, r, r); }
// 回転（Y→X の順, 度）をかけた局所座標へ。out=[x,y,z]
export function toLocal(x, y, z, cx, cy, cz, m, out) {
  const px = x - cx, py = y - cy, pz = z - cz;
  out[0] = m[0] * px + m[1] * py + m[2] * pz; out[1] = m[3] * px + m[4] * py + m[5] * pz; out[2] = m[6] * px + m[7] * py + m[8] * pz;
  return out;
}
// 行ベクトル = 局所軸（世界座標）
export function basis(ex, ey, ez) { const n = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); }; ex = n(ex); ey = n(ey); ez = n(ez); return [...ex, ...ey, ...ez]; }
export function rotYX(yawDeg, pitchDeg, rollDeg = 0) {
  const a = yawDeg * Math.PI / 180, b = pitchDeg * Math.PI / 180, c = rollDeg * Math.PI / 180;
  const cy = Math.cos(a), sy = Math.sin(a), cx = Math.cos(b), sx = Math.sin(b), cz = Math.cos(c), sz = Math.sin(c);
  // R = Ry * Rx * Rz ; 局所軸 = R の列。行列 m は世界→局所なので R^T を返す
  const R = [
    cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx,
    cx * sz, cx * cz, -sx,
    -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx,
  ];
  return [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
}

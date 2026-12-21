// Small scalar SDF toolkit (units are whatever the caller uses; the princess sculpt uses millimetres).
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const gauss = (x, s) => Math.exp(-(x * x) / (2 * s * s));

export function smin(a, b, k) {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return (a < b ? a : b) - h * h * k * 0.25;
}
export function smax(a, b, k) { return -smin(-a, -b, k); }

export function sdSphere(x, y, z, cx, cy, cz, r) {
  const dx = x - cx, dy = y - cy, dz = z - cz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}
export function sdEllipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const ax = px / rx, ay = py / ry, az = pz / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  const bx = px / (rx * rx), by = py / (ry * ry), bz = pz / (rz * rz);
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  if (k1 < 1e-9) return -Math.min(rx, ry, rz);
  return k0 * (k0 - 1) / k1;
}
// rotation matrix (row-major 9 array) from euler XYZ in degrees; rows are the local axes in world space
export function rot(rxDeg, ryDeg, rzDeg) {
  const a = rxDeg * Math.PI / 180, b = ryDeg * Math.PI / 180, c = rzDeg * Math.PI / 180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  // R = Rz * Ry * Rx ; columns are rotated axes. We return R^T rows = local axes.
  const m00 = cc * cb, m01 = cc * sb * sa - sc * ca, m02 = cc * sb * ca + sc * sa;
  const m10 = sc * cb, m11 = sc * sb * sa + cc * ca, m12 = sc * sb * ca - cc * sa;
  const m20 = -sb, m21 = cb * sa, m22 = cb * ca;
  return [m00, m10, m20, m01, m11, m21, m02, m12, m22];
}
export function sdEllipsoidR(x, y, z, cx, cy, cz, rx, ry, rz, M) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const lx = M[0] * px + M[1] * py + M[2] * pz;
  const ly = M[3] * px + M[4] * py + M[5] * pz;
  const lz = M[6] * px + M[7] * py + M[8] * pz;
  return sdEllipsoid(lx, ly, lz, 0, 0, 0, rx, ry, rz);
}
// capsule with linearly varying radius (approximate round cone)
export function sdCone(x, y, z, ax, ay, az, bx, by, bz, ra, rb) {
  const pax = x - ax, pay = y - ay, paz = z - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  let t = l2 > 0 ? (pax * bax + pay * bay + paz * baz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = pax - bax * t, dy = pay - bay * t, dz = paz - baz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t);
}
export function sdCapsule(x, y, z, ax, ay, az, bx, by, bz, r) { return sdCone(x, y, z, ax, ay, az, bx, by, bz, r, r); }
export function sdBox(x, y, z, cx, cy, cz, hx, hy, hz, r = 0) {
  const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r, qz = Math.abs(z - cz) - hz + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, Math.max(qy, qz)), 0) - r;
}
// torus around axis Y in local frame
export function sdTorusY(x, y, z, cx, cy, cz, R, r) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const q = Math.sqrt(px * px + pz * pz) - R;
  return Math.sqrt(q * q + py * py) - r;
}

// Catmull-Rom sampled polyline helper: pts = [[x,y,z],...] -> dense array of points
export function catmull(pts, n) {
  const out = [];
  const P = (i) => pts[clamp(i, 0, pts.length - 1)];
  const segs = pts.length - 1;
  for (let s = 0; s < segs; s++) {
    const p0 = P(s - 1), p1 = P(s), p2 = P(s + 1), p3 = P(s + 2);
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      const o = [];
      for (let k = 0; k < p1.length; k++) {
        o.push(0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3));
      }
      out.push(o);
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}
// piecewise-smooth 1D curve through (x,y) knots (monotone x), cubic Catmull-Rom on y
export function curve1(knots) {
  const xs = knots.map((k) => k[0]), ys = knots.map((k) => k[1]);
  return (x) => {
    if (x <= xs[0]) return ys[0];
    const n = xs.length;
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
    const t = (x - xs[i]) / (xs[i + 1] - xs[i]);
    const y0 = ys[Math.max(i - 1, 0)], y1 = ys[i], y2 = ys[i + 1], y3 = ys[Math.min(i + 2, n - 1)];
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * y1) + (-y0 + y2) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 + (-y0 + 3 * y1 - 3 * y2 + y3) * t3);
  };
}

// deterministic hash noise
export function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
export function hash3(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
export function vnoise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const h = (a, b, c) => hash3(ix + a, iy + b, iz + c);
  const x00 = mix(h(0, 0, 0), h(1, 0, 0), ux), x10 = mix(h(0, 1, 0), h(1, 1, 0), ux);
  const x01 = mix(h(0, 0, 1), h(1, 0, 1), ux), x11 = mix(h(0, 1, 1), h(1, 1, 1), ux);
  return mix(mix(x00, x10, uy), mix(x01, x11, uy), uz);
}

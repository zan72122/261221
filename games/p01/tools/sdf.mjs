// SDF primitives & helpers (scalar math, allocation-free in hot paths)
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// polynomial smooth min / max (k = blend width in distance units)
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };

export const sdSphere = (x, y, z, cx, cy, cz, r) => Math.hypot(x - cx, y - cy, z - cz) - r;

export function sdEllipsoid(x, y, z, rx, ry, rz) {
  const ax = x / rx, ay = y / ry, az = z / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  if (k0 < 1e-9) return -Math.min(rx, ry, rz);
  const bx = ax / rx, by = ay / ry, bz = az / rz;
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  return k0 * (k0 - 1) / k1;
}

export function sdCapsule(x, y, z, ax, ay, az, bx, by, bz, r) {
  const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}

// round cone between a (radius r1) and b (radius r2)  (iq)
export function sdRoundCone(x, y, z, ax, ay, az, bx, by, bz, r1, r2) {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = x - ax, pay = y - ay, paz = z - az;
  const yy = pax * bax + pay * bay + paz * baz;
  const zz = yy - l2;
  const qx = pax * l2 - bax * yy, qy = pay * l2 - bay * yy, qz = paz * l2 - baz * yy;
  const x2 = qx * qx + qy * qy + qz * qz;
  const y2 = yy * yy * l2, z2 = zz * zz * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
}

// Catmull-Rom style spline through (xs[i], vs[i]) sampled into a LUT. Returns fn(x).
export function makeSpline(pts, n = 1024) {
  const xs = pts.map(p => p[0]), vs = pts.map(p => p[1]);
  const x0 = xs[0], x1 = xs[xs.length - 1];
  const lut = new Float32Array(n + 1);
  // monotone-ish cubic Hermite with finite-difference tangents
  const m = xs.map((_, i) => {
    if (i === 0) return (vs[1] - vs[0]) / (xs[1] - xs[0]);
    if (i === xs.length - 1) return (vs[i] - vs[i - 1]) / (xs[i] - xs[i - 1]);
    return 0.5 * ((vs[i + 1] - vs[i]) / (xs[i + 1] - xs[i]) + (vs[i] - vs[i - 1]) / (xs[i] - xs[i - 1]));
  });
  let seg = 0;
  for (let i = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n;
    while (seg < xs.length - 2 && x > xs[seg + 1]) seg++;
    const h = xs[seg + 1] - xs[seg], t = (x - xs[seg]) / h;
    const t2 = t * t, t3 = t2 * t;
    lut[i] = (2 * t3 - 3 * t2 + 1) * vs[seg] + (t3 - 2 * t2 + t) * h * m[seg] + (-2 * t3 + 3 * t2) * vs[seg + 1] + (t3 - t2) * h * m[seg + 1];
  }
  const sc = n / (x1 - x0);
  return (x) => {
    let f = (x - x0) * sc;
    if (f <= 0) return lut[0];
    if (f >= n) return lut[n];
    const i = f | 0; f -= i;
    return lut[i] + (lut[i + 1] - lut[i]) * f;
  };
}

// polyline tube: pts = flat [x,y,z,r, x,y,z,r, ...]; returns min round-cone distance
export function sdPolyTube(x, y, z, pts) {
  let d = 1e9;
  for (let i = 0; i + 7 < pts.length; i += 4) {
    const ax = pts[i], ay = pts[i + 1], az = pts[i + 2], r1 = pts[i + 3];
    const bx = pts[i + 4], by = pts[i + 5], bz = pts[i + 6], r2 = pts[i + 7];
    const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
    const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
    const dd = Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - (r1 + (r2 - r1) * h);
    if (dd < d) d = dd;
  }
  return d;
}

export const v3 = {
  norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; },
  dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; },
  sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; },
  add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; },
  scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; },
};

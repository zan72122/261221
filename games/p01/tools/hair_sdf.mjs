// Hair: swept-back cap converging to a low bun, + braid over her right shoulder (-X).
import { sdBase, skinSDF, P } from './head_sdf.mjs';
import { smin, smax, smoothstep, clamp, mix, sdSphere, sdEllipsoid, v3 } from './sdf.mjs';

export const HC = [0, 0.05, -0.07];                 // hair parametrisation centre
export const BUN = [0.0, -0.50, -0.93];             // gather point (bun)
const AX = v3.norm([-(BUN[0] - HC[0]), -(BUN[1] - HC[1]), -(BUN[2] - HC[2])]);   // axis pointing to the front pole
const EX = [1, 0, 0];
const EY = v3.cross(AX, EX);                       // completes the frame (AX, EX, EY)

// >0 inside the hair-growing region (distance-like)
export function hairRegion(x, y, z) {
  const ax = Math.abs(x);
  // forehead-to-sideburn line in the (z, y) plane, lowered slightly at the temples
  const m1 = (z - 0.84) * (-0.674) + (y - 0.60) * 0.739 + 0.05 * smoothstep(0.25, 0.7, ax);
  // ear clearance (ellipse in z,y) – only matters near the side of the head
  const ez = (z + 0.125) / 0.235, ey = (y + 0.165) / 0.36;
  const mEar = (Math.hypot(ez, ey) - 1) * 0.24 + smoothstep(0.62, 0.35, ax) * 0.5;
  // nape line
  const m3 = y + 0.70 + 0.10 * smoothstep(0.2, 0.6, ax);
  return smin(smin(m1, mEar, 0.06), m3, 0.06);
}
export function hairThickness(x, y, z) {
  return 0.125 + 0.115 * smoothstep(0.1, 0.8, y) * smoothstep(-1.0, 0.2, z) + 0.06 * smoothstep(-0.1, -0.9, z);
}
export function capSDF(x, y, z) {
  const R = hairRegion(x, y, z);
  const taper = 0.20 + 0.80 * smoothstep(0.0, 0.16, R);
  let d = sdBase(Math.abs(x), y, z) - hairThickness(x, y, z) * taper;
  d = smax(d, -R, 0.03);
  // bun at the nape
  d = smin(d, sdEllipsoid(x - BUN[0], y - BUN[1], z - BUN[2], 0.30, 0.25, 0.22), 0.16);
  return d;
}
// true when a skin point is safely hidden under the cap
export function hairCull(x, y, z) {
  return hairRegion(x, y, z) > 0.10 && capSDF(x, y, z) < -0.03;
}

// meridian coordinates: lam = longitude about the bun axis, mu = angle from the front pole (0) to the bun (PI)
export function hairCoords(x, y, z) {
  const px = x - HC[0], py = y - HC[1], pz = z - HC[2];
  const l = Math.hypot(px, py, pz) || 1;
  const a = (px * AX[0] + py * AX[1] + pz * AX[2]) / l;
  const ex = px * EX[0] + py * EX[1] + pz * EX[2], ey = px * EY[0] + py * EY[1] + pz * EY[2];
  return { lam: Math.atan2(ex, ey), mu: Math.acos(clamp(a, -1, 1)), r: l };
}
export function hairDir(lam, mu) {
  const s = Math.sin(mu), c = Math.cos(mu);
  const ex = Math.sin(lam) * s, ey = Math.cos(lam) * s;
  return [AX[0] * c + EX[0] * ex + EY[0] * ey, AX[1] * c + EX[1] * ex + EY[1] * ey, AX[2] * c + EX[2] * ex + EY[2] * ey];
}
// radius of the cap surface along a direction from HC (bisection); returns -1 if no cap there
export function capRadius(dir) {
  let lo = 0.3, hi = 1.9;
  if (capSDF(HC[0] + dir[0] * lo, HC[1] + dir[1] * lo, HC[2] + dir[2] * lo) > 0) return -1;
  for (let i = 0; i < 28; i++) {
    const m = 0.5 * (lo + hi);
    if (capSDF(HC[0] + dir[0] * m, HC[1] + dir[1] * m, HC[2] + dir[2] * m) < 0) lo = m; else hi = m;
  }
  return lo;
}
// flow tangent at a point (unit, toward the bun along the meridian)
export function hairFlow(x, y, z, nx, ny, nz) {
  let tx = BUN[0] - x, ty = BUN[1] - y, tz = BUN[2] - z;
  const d = tx * nx + ty * ny + tz * nz;
  tx -= nx * d; ty -= ny * d; tz -= nz * d;
  const l = Math.hypot(tx, ty, tz);
  if (l < 1e-5) return [0, -1, 0];
  return [tx / l, ty / l, tz / l];
}

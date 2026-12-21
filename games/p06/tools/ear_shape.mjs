// Ear sculpt (mm, head space, for the +X side). Local frame: u = back, v = up, w = outward.
import { clamp, smin, smax, sstep } from './lib/util.mjs';
import { sdEllipsoid } from './lib/mesher.mjs';
const O = [77.5, -24, -11];
const W = (() => { const a = 24 * Math.PI / 180; return [Math.cos(a), 0, Math.sin(a)]; })();
const V = (() => { const a = 9 * Math.PI / 180; return [0, Math.cos(a), -Math.sin(a)]; })();
const U = [V[1] * W[2] - V[2] * W[1], V[2] * W[0] - V[0] * W[2], V[0] * W[1] - V[1] * W[0]];
export const EAR_BOUNDS = { min: [58, -58, -40], max: [98, 10, 8] };
function outline(u, v) { // approx signed distance to the ear outline in the plane
  const a = 14.2 * (v < -6 ? 1 - 0.36 * sstep(-6, -26, v) : 1), b = v > 0 ? 26.5 : 27.5;
  const du = Math.abs(u - 3.2) / a, dv = Math.abs(v) / b; const p = 2.25;
  const f = Math.pow(Math.pow(du, p) + Math.pow(dv, p), 1 / p);
  return (f - 1) * Math.min(a, b) * 0.9;
}
export function earDist(x, y, z) {
  const px = x - O[0], py = y - O[1], pz = z - O[2];
  const u = px * U[0] + py * U[1] + pz * U[2], v = px * V[0] + py * V[1] + pz * V[2], w = px * W[0] + py * W[1] + pz * W[2];
  const dOut = outline(u, v);
  // thin curved plate
  let d = Math.max(dOut, Math.abs(w - 1.6 - 0.05 * u) - 1.25);
  // helix rim (not along the front edge where the ear joins the head)
  const ang = Math.atan2(v, u - 3.2);                // 0 = back, pi/2 = top, pi = front
  const rimOn = 1 - sstep(2.2, 2.75, Math.abs(ang)) * (v > -8 ? 1 : 0.6);
  const helix = Math.hypot(dOut + 2.5, w - 3.7) - 2.45 - (1 - rimOn) * -2.4;
  d = smin(d, helix + (1 - rimOn) * 6, 2.2);
  // antihelix: inner ridge on the back/upper half
  const a2 = 8.2, b2 = 16.5; const f2 = Math.hypot((u - 4.0) / a2, (v - 1.5) / b2);
  const ahOn = sstep(-0.9, -0.2, ang) * (1 - sstep(1.9, 2.6, ang));
  const anti = Math.hypot((f2 - 1) * 8.0, w - 3.3) - 2.3;
  d = smin(d, anti + (1 - ahOn) * 5, 2.4);
  // lobe, tragus
  d = smin(d, sdEllipsoid(u, v, w, 1.2, -20.5, 2.1, 6.4, 7.6, 2.9), 3.0);
  d = smin(d, sdEllipsoid(u, v, w, -8.6, -5.0, 2.6, 3.4, 4.6, 2.7), 2.5);
  // root that fuses the front of the ear with the skull
  d = smin(d, sdEllipsoid(u, v, w, -7.5, -1, -3.5, 9.5, 23, 6.5), 4.0);
  // concha bowl
  d = smax(d, -sdEllipsoid(u, v, w, -0.5, -4.0, 5.6, 6.6, 9.2, 4.6), 2.2);
  return d;
}

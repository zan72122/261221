// Dress: bodice hugging the torso, off-the-collarbone neckline, puff sleeves.
import { sdBody } from './head_sdf.mjs';
import { smin, smax, smoothstep, clamp, mix, sdEllipsoid, sdSphere } from './sdf.mjs';

export const SLEEVE_C = [1.27, -2.28, -0.46];
// neckline height as a function of x and z (front lower, back higher)
export function necklineY(ax, z) {
  const front = -2.36 + 0.36 * Math.pow(clamp(ax / 0.98, 0, 1.3), 2.2) + 0.03 * Math.cos(clamp(ax / 0.34, 0, 1) * Math.PI) ;  // soft sweetheart dip
  const back = -2.12 + 0.10 * Math.pow(clamp(ax / 0.98, 0, 1.3), 2.0);
  return mix(back, front, smoothstep(-0.70, -0.30, z));
}
export function sleeveSDF(x, y, z) {
  const ax = Math.abs(x);
  const px = ax - SLEEVE_C[0], py = y - SLEEVE_C[1], pz = z - SLEEVE_C[2];
  // vertical pleats: modulate radius by angle around the arm axis (≈ y axis)
  const ang = Math.atan2(pz, px);
  const pleat = 0.016 * Math.cos(ang * 11.0) * smoothstep(0.42, 0.0, Math.abs(py + 0.02));
  let d = sdEllipsoid(px, py, pz, 0.47 + pleat, 0.43, 0.47 + pleat);
  // cuff band at the bottom of the puff
  const cuff = Math.hypot(Math.hypot(px - 0.06, pz) - 0.33, py + 0.40) - 0.045;
  d = smin(d, cuff, 0.05);
  return d;
}
export function dressSDF(x, y, z) {
  const ax = Math.abs(x);
  const yn = necklineY(ax, z);
  const edge = y - yn;                               // >0 above the neckline (no cloth)
  const trim = 0.030 * smoothstep(0.085, 0.02, -edge);         // raised lace trim along the neckline
  let d = sdBody(x, y, z) - (0.030 + trim);
  d = smax(d, edge, 0.012);
  d = smin(d, sleeveSDF(x, y, z), 0.035);
  return d;
}
// skin points that are safely hidden by the dress
export function dressCull(x, y, z) {
  return dressSDF(x, y, z) < -0.026 && (y < necklineY(Math.abs(x), z) - 0.05 || sleeveSDF(x, y, z) < -0.04);
}

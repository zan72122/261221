// Eyelash geometry (curved tapered tubes) + blink displacement.
import { P, eyeFrame, lidUpper, lidLower } from './head_sdf.mjs';
import { smoothstep, clamp } from './sdf.mjs';

function rnd(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function buildLashes() {
  const pos = [], nrm = [], idx = [], dp = [], side = [];
  const e = P.eye;
  const SIDES = 5, SEG = 6;
  for (const sd of [1, -1]) {
    const F = eyeFrame(sd);
    const R = rnd(sd > 0 ? 11 : 11); // symmetric
    const dir = (th, ph) => { const cp = Math.cos(ph), sp = Math.sin(ph), ct = Math.cos(th), st = Math.sin(th); return [cp * ct * F.f[0] + cp * st * F.r[0] + sp * F.u[0], cp * ct * F.f[1] + cp * st * F.r[1] + sp * F.u[1], cp * ct * F.f[2] + cp * st * F.r[2] + sp * F.u[2]]; };
    const addLash = (s, upper, L, r0, curl, splay, lift) => {
      const sc = clamp(s, -1, 1);
      const th = s * e.thW;
      const ph = upper ? lidUpper(sc) + 0.012 : lidLower(sc) - 0.012;
      const rho = e.R + e.lid + 0.002;
      const rhat = dir(th, ph);
      const eps = 0.01;
      const a = dir(th, ph + eps), b = dir(th + eps, ph);
      const uph = norm([a[0] - rhat[0], a[1] - rhat[1], a[2] - rhat[2]]);
      const uth = norm([b[0] - rhat[0], b[1] - rhat[1], b[2] - rhat[2]]);
      const root = [F.c[0] + rhat[0] * rho, F.c[1] + rhat[1] * rho, F.c[2] + rhat[2] * rho];
      // blink rotation for this lash (about the local lateral axis through the eye centre)
      const close = lidLower(sc) + 0.10 * (lidUpper(sc) - lidLower(sc));
      const lat = smoothstep(1.22, 0.9, Math.abs(s));
      const dphi = (upper ? (close - lidUpper(sc)) : (close - lidLower(sc))) * lat;
      const extraDown = upper ? -0.55 * lat : 0.0;   // lashes tip downward when closed
      const sgn = upper ? 1 : -1;
      const pts = [];
      for (let i = 0; i <= SEG; i++) {
        const t = i / SEG;
        const out = L * (t * 0.95 - 0.12 * t * t);
        const up = sgn * L * (lift * t + curl * t * t);
        const sp = L * splay * t * (0.6 + 0.4 * t);
        pts.push([root[0] + rhat[0] * out + uph[0] * up + uth[0] * sp, root[1] + rhat[1] * out + uph[1] * up + uth[1] * sp, root[2] + rhat[2] * out + uph[2] * up + uth[2] * sp]);
      }
      const base = pos.length / 3;
      for (let i = 0; i <= SEG; i++) {
        const t = i / SEG;
        const p = pts[i], pn = pts[Math.min(i + 1, SEG)], pp = pts[Math.max(i - 1, 0)];
        const tan = norm([pn[0] - pp[0], pn[1] - pp[1], pn[2] - pp[2]]);
        let n1 = norm(cross(tan, uth)); let n2 = norm(cross(tan, n1));
        const rr = r0 * Math.pow(1 - t, 0.85) + 0.0004;
        for (let k = 0; k < SIDES; k++) {
          const an = k / SIDES * Math.PI * 2;
          const cx = Math.cos(an), sy = Math.sin(an);
          const nx = n1[0] * cx + n2[0] * sy, ny = n1[1] * cx + n2[1] * sy, nz = n1[2] * cx + n2[2] * sy;
          const vx = p[0] + nx * rr * 1.5, vy = p[1] + ny * rr, vz = p[2] + nz * rr;   // slightly flattened
          pos.push(vx, vy, vz); nrm.push(nx, ny, nz); side.push(sd > 0 ? 0 : 1);
          // blink displacement: rotate about axis uth through eye centre by dphi (+ tip droop about root)
          const q = rotAbout([vx - F.c[0], vy - F.c[1], vz - F.c[2]], uth, -dphi);
          let w = [F.c[0] + q[0], F.c[1] + q[1], F.c[2] + q[2]];
          if (extraDown !== 0) {
            const rootR = rotAbout([root[0] - F.c[0], root[1] - F.c[1], root[2] - F.c[2]], uth, -dphi);
            const rr2 = [F.c[0] + rootR[0], F.c[1] + rootR[1], F.c[2] + rootR[2]];
            const q2 = rotAbout([w[0] - rr2[0], w[1] - rr2[1], w[2] - rr2[2]], uth, -extraDown);
            w = [rr2[0] + q2[0], rr2[1] + q2[1], rr2[2] + q2[2]];
          }
          dp.push(w[0] - vx, w[1] - vy, w[2] - vz);
        }
      }
      for (let i = 0; i < SEG; i++) for (let k = 0; k < SIDES; k++) {
        const a0 = base + i * SIDES + k, a1 = base + i * SIDES + (k + 1) % SIDES, b0 = a0 + SIDES, b1 = a1 + SIDES;
        idx.push(a0, b0, a1, a1, b0, b1);
      }
    };
    // upper lashes
    const NU = 44;
    for (let i = 0; i < NU; i++) {
      const u = i / (NU - 1);
      const s = -0.86 + 1.86 * Math.pow(u, 0.9) + (R() - 0.5) * 0.02;
      const outer = smoothstep(-0.3, 1.0, s);
      const L = (0.050 + 0.052 * outer) * (0.85 + 0.3 * R()) * smoothstep(-0.95, -0.6, s) * (1 - 0.25 * smoothstep(0.92, 1.0, s));
      addLash(s, true, L, 0.0052 + 0.002 * outer, 0.62 + 0.2 * R(), 0.15 + 0.75 * s + (R() - 0.5) * 0.2, 0.05);
    }
    // lower lashes (short, outer two thirds)
    const NL = 16;
    for (let i = 0; i < NL; i++) {
      const s = -0.25 + 1.15 * i / (NL - 1) + (R() - 0.5) * 0.03;
      const L = (0.020 + 0.016 * smoothstep(-0.2, 0.9, s)) * (0.8 + 0.4 * R());
      addLash(s, false, L, 0.0034, 0.35, 0.2 + 0.6 * s, 0.25);
    }
  }
  return { lash_position: Float32Array.from(pos), lash_normal: Float32Array.from(nrm), lash_index: Uint32Array.from(idx), lash_dp: Float32Array.from(dp), lash_side: Uint8Array.from(side) };
}
function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function rotAbout(v, k, ang) { // Rodrigues
  const c = Math.cos(ang), s = Math.sin(ang), d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  const cx = k[1] * v[2] - k[2] * v[1], cy = k[2] * v[0] - k[0] * v[2], cz = k[0] * v[1] - k[1] * v[0];
  return [v[0] * c + cx * s + k[0] * d * (1 - c), v[1] * c + cy * s + k[1] * d * (1 - c), v[2] * c + cz * s + k[2] * d * (1 - c)];
}

// Per-vertex masks, skin weights and morph targets for the skin mesh.
import { P, eyeFrame, lidUpper, lidLower, lipCurves } from './head_sdf.mjs';
import { smoothstep, clamp, mix } from './sdf.mjs';

const EFL = eyeFrame(1), EFR = eyeFrame(-1);

// ---- eyelid deformation (shared by skin, lashes) ---------------------------------------------
// returns new position in out; amount 0..1 (1 = closed)
export function blinkDeform(x, y, z, amount, out) {
  const side = x >= 0 ? 1 : -1;
  const F = side > 0 ? EFL : EFR;
  const e = P.eye;
  const qx = x - F.c[0], qy = y - F.c[1], qz = z - F.c[2];
  const rho = Math.hypot(qx, qy, qz);
  out[0] = x; out[1] = y; out[2] = z;
  if (rho > 0.62 || rho < 1e-6) return 0;
  const a = qx * F.f[0] + qy * F.f[1] + qz * F.f[2];
  const b = qx * F.r[0] + qy * F.r[1] + qz * F.r[2];
  const c = qx * F.u[0] + qy * F.u[1] + qz * F.u[2];
  if (a <= 0.02) return 0;
  const th = Math.atan2(b, a), ph = Math.asin(clamp(c / rho, -1, 1));
  const s = th / e.thW;
  const lat = smoothstep(1.22, 0.9, Math.abs(s));
  if (lat <= 0) return 0;
  const sc = clamp(s, -1, 1);
  const up = lidUpper(sc), lo = lidLower(sc);
  const mid = 0.5 * (up + lo);
  const close = lo + 0.10 * (up - lo);
  // only skin that hugs the eyeball takes part (radial falloff)
  const rad = smoothstep(e.R + 0.11, e.R + 0.045, rho);
  let dph = 0;
  if (ph >= mid) {
    const top = up + 0.42;
    const w = clamp((top - ph) / (top - up), 0, 1.25);
    const ww = w >= 1 ? 1 + (w - 1) * 0.25 : Math.pow(w, 1.35);
    dph = -(up - close) * ww;
  } else {
    const bot = lo - 0.30;
    const w = clamp((ph - bot) / (lo - bot), 0, 1.2);
    const ww = w >= 1 ? 1 : Math.pow(w, 1.5);
    dph = (close - lo) * ww;
  }
  dph *= lat * rad * amount;
  if (Math.abs(dph) < 1e-7) return 0;
  const ph2 = ph + dph;
  // keep lids hugging the eyeball
  let rho2 = rho;
  const cp = Math.cos(ph2), spn = Math.sin(ph2), ct = Math.cos(th), st = Math.sin(th);
  const da = rho2 * cp * ct, db = rho2 * cp * st, dc = rho2 * spn;
  out[0] = F.c[0] + da * F.f[0] + db * F.r[0] + dc * F.u[0];
  out[1] = F.c[1] + da * F.f[1] + db * F.r[1] + dc * F.u[1];
  out[2] = F.c[2] + da * F.f[2] + db * F.r[2] + dc * F.u[2];
  return 1;
}

const g3 = (x, y, z, cx, cy, cz, r) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / (r * r));

export function smileDeform(x, y, z, amt, out) {
  const ax = Math.abs(x), sx = x >= 0 ? 1 : -1;
  const m = P.mouth;
  // mouth corners up / out / back
  const wc = g3(ax, y, z, m.halfW + 0.01, m.y + 0.0, 0.84, 0.17);
  // cheeks lift
  const wk = g3(ax, y, z, 0.42, -0.50, 0.72, 0.30);
  // centre of lips stretches slightly (flatten)
  const wl = g3(ax, y, z, 0.0, m.y, 0.93, 0.16);
  // lower lids push up a bit
  const we = g3(ax, y, z, 0.36, -0.30, 0.86, 0.14);
  const front = smoothstep(0.1, 0.5, z);
  out[0] = x + sx * (0.050 * wc + 0.012 * wk) * amt * front;
  out[1] = y + (0.058 * wc + 0.034 * wk + 0.012 * we - 0.004 * wl) * amt * front;
  out[2] = z + (-0.034 * wc + 0.018 * wk - 0.010 * wl) * amt * front;
}

export function browDeform(x, y, z, amt, out) {
  const ax = Math.abs(x);
  const w = Math.exp(-((ax - 0.36) ** 2) / 0.09 - ((y - 0.20) ** 2) / 0.035) * smoothstep(0.3, 0.7, z);
  out[0] = x; out[1] = y + 0.055 * w * amt; out[2] = z + 0.006 * w * amt;
}

// breathing: chest rises & expands, shoulders lift (applied to skin + dress)
export function breathDeform(x, y, z, amt, out) {
  const chest = smoothstep(-1.55, -2.4, y);
  const sh = smoothstep(0.5, 1.4, Math.abs(x)) * smoothstep(-1.5, -2.0, y);
  out[0] = x * (1 + 0.012 * chest * amt);
  out[1] = y + (0.030 * chest + 0.022 * sh) * amt * smoothstep(-3.5, -2.2, y) + 0.012 * chest * amt;
  out[2] = z + 0.045 * chest * smoothstep(-0.6, 0.3, z) * amt;
}

// ---- brow curve (frontal projection) ------------------------------------------------------------
export function browMask(ax, y, z) {
  if (z < 0.35 || y < 0.02 || y > 0.42) return 0;
  const x0 = 0.118, x1 = 0.655;
  const t = (ax - x0) / (x1 - x0);
  if (t < -0.12 || t > 1.08) return 0;
  const tc = clamp(t, 0, 1);
  const yb = 0.090 + 0.098 * Math.pow(Math.sin(Math.PI * Math.pow(tc, 0.80)), 0.9) - 0.030 * tc + 0.012 * (1 - tc);
  const hh = 0.0075 + 0.031 * Math.pow(1 - tc, 0.55) * smoothstep(-0.02, 0.16, t + 0.02);
  const dy = Math.abs(y - yb) / hh;
  const ends = smoothstep(-0.07, 0.03, t) * smoothstep(1.06, 0.93, t);
  return smoothstep(1.15, 0.55, dy) * ends;
}

export function computeSkinAttributes(mesh, sdf) {
  const Pp = mesh.position, N = mesh.normal, nv = Pp.length / 3;
  const e = P.eye;
  const maskA = new Uint8Array(nv * 4);   // lip, brow, lashline, blush
  const maskB = new Uint8Array(nv * 4);   // ao, thin, lidShadow, innerMouth/dark
  const skinIndex = new Uint8Array(nv * 4);
  const skinWeight = new Float32Array(nv * 4);
  const tmp = [0, 0, 0], tmp2 = [0, 0, 0], tmp3 = [0, 0, 0];
  const morphDefs = {
    blinkL: (x, y, z, o) => { if (x < 0) { o[0] = x; o[1] = y; o[2] = z; return; } blinkDeform(x, y, z, 1, o); },
    blinkR: (x, y, z, o) => { if (x > 0) { o[0] = x; o[1] = y; o[2] = z; return; } blinkDeform(x, y, z, 1, o); },
    smile: (x, y, z, o) => smileDeform(x, y, z, 1, o),
    brow: (x, y, z, o) => browDeform(x, y, z, 1, o),
  };
  const morphs = {};
  for (const k of Object.keys(morphDefs)) morphs[k] = { idx: [], dp: [], dn: [] };

  for (let v = 0; v < nv; v++) {
    const x = Pp[v * 3], y = Pp[v * 3 + 1], z = Pp[v * 3 + 2];
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    const ax = Math.abs(x);
    // --- lips
    let lip = 0;
    if (ax < 0.3 && y < -0.64 && y > -0.96 && z > 0.6) {
      const lc = lipCurves(ax);
      const zs = P.mouth.z - 1.05 * ax * ax;
      const inY = smoothstep(lc.bottom - 0.012, lc.bottom + 0.006, y) * smoothstep(lc.top + 0.010, lc.top - 0.006, y);
      const inX = smoothstep(P.mouth.halfW + 0.012, P.mouth.halfW - 0.022, ax);
      const inZ = smoothstep(zs - 0.085, zs - 0.045, z);
      lip = inY * inX * inZ;
    }
    // --- brows
    const brow = browMask(ax, y, z);
    // --- lash line / lid shadow
    let lash = 0, lidSh = 0, inner = 0;
    {
      const F = EFL;
      const qx = ax - F.c[0], qy = y - F.c[1], qz = z - F.c[2];
      const rho = Math.hypot(qx, qy, qz);
      if (rho < 0.5) {
        const a = qx * F.f[0] + qy * F.f[1] + qz * F.f[2];
        const b = qx * F.r[0] + qy * F.r[1] + qz * F.r[2];
        const c = qx * F.u[0] + qy * F.u[1] + qz * F.u[2];
        if (a > 0) {
          const th = Math.atan2(b, a), ph = Math.asin(clamp(c / rho, -1, 1));
          const s = th / e.thW, sc = clamp(s, -1, 1);
          const up = lidUpper(sc), lo = lidLower(sc);
          const nearR = smoothstep(e.R + 0.075, e.R + 0.035, rho);
          const within = smoothstep(1.12, 0.98, Math.abs(s));
          // upper lash line: band just above the upper margin (thicker toward the outer corner)
          const wU = 0.030 + 0.030 * smoothstep(-0.2, 1.0, s);
          lash = smoothstep(up + wU, up + wU * 0.35, ph) * smoothstep(up - 0.10, up - 0.03, ph) * nearR * within;
          // thin lower lash line on outer half
          const lowL = smoothstep(lo - 0.035, lo - 0.008, ph) * smoothstep(lo + 0.08, lo + 0.02, ph) * nearR * within * smoothstep(-0.6, 0.5, s) * 0.45;
          lash = Math.max(lash, lowL);
          // lid shadow: between margin and above crease
          lidSh = smoothstep(up + 0.40, up + 0.10, ph) * smoothstep(up - 0.02, up + 0.04, ph) * smoothstep(e.R + 0.13, e.R + 0.05, rho) * smoothstep(1.3, 0.9, Math.abs(s));
          // inner surfaces of the socket (darken)
          if (rho < e.R + e.gap + 0.004) inner = 1;
        }
      }
    }
    // --- blush
    let blush = 0.95 * g3(ax, y, z, 0.43, -0.44, 0.74, 0.20) + 0.55 * g3(ax, y, z, 0, -0.52, 1.10, 0.09) + 0.35 * g3(ax, y, z, 0, -1.06, 0.80, 0.13)
      + 0.55 * g3(ax, y, z, 0.80, -0.22, -0.2, 0.26) + 0.25 * g3(ax, y, z, 0.25, 0.02, 0.9, 0.12) + 0.22 * smoothstep(-1.7, -2.2, y) * smoothstep(0.6, 1.5, ax);
    blush = clamp(blush, 0, 1);
    // --- AO & thinness from the field
    let ao = 0, thin = 0;
    const hs = [0.025, 0.06, 0.13];
    for (const h of hs) {
      ao += clamp(sdf(x + nx * h, y + ny * h, z + nz * h) / h, 0, 1);
      thin += clamp((sdf(x - nx * h, y - ny * h, z - nz * h) + h) / h, 0, 1);
    }
    ao /= hs.length; thin /= hs.length;
    if (inner) ao *= 0.35;
    maskA[v * 4] = Math.round(lip * 255); maskA[v * 4 + 1] = Math.round(brow * 255); maskA[v * 4 + 2] = Math.round(clamp(lash, 0, 1) * 255); maskA[v * 4 + 3] = Math.round(blush * 255);
    maskB[v * 4] = Math.round(ao * 255); maskB[v * 4 + 1] = Math.round(thin * 255); maskB[v * 4 + 2] = Math.round(lidSh * 255); maskB[v * 4 + 3] = inner * 255;

    // --- skin weights (root, neckA, neckB, head)
    const h = y + 0.62 * Math.max(z + 0.28, 0) - 0.85 * Math.max(ax - 0.42, 0) * smoothstep(-1.1, -1.6, y);
    const c3 = smoothstep(-1.16, -0.72, h), c2 = Math.max(smoothstep(-1.50, -1.0, h), c3), c1 = Math.max(smoothstep(-1.86, -1.38, h), c2);
    skinIndex[v * 4] = 0; skinIndex[v * 4 + 1] = 1; skinIndex[v * 4 + 2] = 2; skinIndex[v * 4 + 3] = 3;
    skinWeight[v * 4] = 1 - c1; skinWeight[v * 4 + 1] = c1 - c2; skinWeight[v * 4 + 2] = c2 - c3; skinWeight[v * 4 + 3] = c3;

    // --- morphs (sparse)
    // tangent frame for normal deltas
    let tx = ny, ty = -nx, tz = 0; let tl = Math.hypot(tx, ty, tz);
    if (tl < 0.1) { tx = 0; ty = nz; tz = -ny; tl = Math.hypot(tx, ty, tz); }
    tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    const eps = 0.004;
    for (const k of Object.keys(morphDefs)) {
      const fn = morphDefs[k];
      fn(x, y, z, tmp);
      const dx = tmp[0] - x, dy = tmp[1] - y, dz = tmp[2] - z;
      if (dx * dx + dy * dy + dz * dz < 2.5e-7) continue;
      fn(x + tx * eps, y + ty * eps, z + tz * eps, tmp2);
      fn(x + bx * eps, y + by * eps, z + bz * eps, tmp3);
      const ux = tmp2[0] - tmp[0], uy = tmp2[1] - tmp[1], uz = tmp2[2] - tmp[2];
      const wx = tmp3[0] - tmp[0], wy = tmp3[1] - tmp[1], wz = tmp3[2] - tmp[2];
      let mx = uy * wz - uz * wy, my = uz * wx - ux * wz, mz = ux * wy - uy * wx;
      const ml = Math.hypot(mx, my, mz) || 1; mx /= ml; my /= ml; mz /= ml;
      const M = morphs[k];
      M.idx.push(v); M.dp.push(dx, dy, dz); M.dn.push(mx - nx, my - ny, mz - nz);
    }
  }
  const buffers = { maskA, maskB, skinWeight };
  const meta = { morphs: Object.keys(morphDefs) };
  for (const k of Object.keys(morphs)) {
    buffers['m_' + k + '_idx'] = Uint32Array.from(morphs[k].idx);
    buffers['m_' + k + '_dp'] = Float32Array.from(morphs[k].dp);
    buffers['m_' + k + '_dn'] = Float32Array.from(morphs[k].dn);
  }
  return { buffers, meta };
}

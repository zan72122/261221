// Position-based cloth: radial skirts (layered, with cloth-on-cloth contact) and flags.
import * as THREE from '../lib/three.module.min.js';

const _w = [0, 0, 0];

class ClothBase {
  init(n) {
    this.n = n;
    this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3);
    this.nrm = new Float32Array(n * 3); this.w = new Float32Array(n).fill(1);
    this.ci = []; this.cr = []; this.cs = [];
  }
  link(i, j, s, rest) {
    this.ci.push(i, j); this.cr.push(rest); this.cs.push(s);
  }
  finalize(restPos) {
    // rest lengths from a rest embedding unless given explicitly
    const m = this.cr.length;
    this.CI = new Int32Array(this.ci); this.CR = new Float32Array(m); this.CS = new Float32Array(this.cs);
    for (let k = 0; k < m; k++) {
      if (this.cr[k] >= 0) { this.CR[k] = this.cr[k]; continue; }
      const i = this.CI[k * 2] * 3, j = this.CI[k * 2 + 1] * 3;
      this.CR[k] = Math.hypot(restPos[i] - restPos[j], restPos[i + 1] - restPos[j + 1], restPos[i + 2] - restPos[j + 2]);
    }
    this.ci = this.cr = this.cs = null;
  }
  // verlet step with anisotropic air drag against the local air velocity
  integrate(h, env) {
    const p = this.p, q = this.q, nr = this.nrm, w = this.w, n = this.n;
    const g = env.gravity * h * h, kn = this.dragN * h, kt = this.dragT * h, damp = this.damp;
    const wind = env.wind, ax = env.axisX || 0, az = env.axisZ || 0, om = env.omega || 0;
    const kUp = this.spinUp * h, kDown = this.spinDown * h, windK = this.windK;
    for (let i = 0; i < n; i++) {
      if (w[i] === 0) continue;
      const a = i * 3;
      let vx = (p[a] - q[a]) * damp, vy = (p[a + 1] - q[a + 1]) * damp, vz = (p[a + 2] - q[a + 2]) * damp;
      // air velocity (per step units)
      wind.sample(p[a], p[a + 1], p[a + 2], _w);
      const wx = _w[0] * h * windK, wy = _w[1] * h * windK, wz = _w[2] * h * windK;
      let rx = vx - wx, ry = vy - wy, rz = vz - wz;
      const nx = nr[a], ny = nr[a + 1], nz = nr[a + 2];
      const vn = rx * nx + ry * ny + rz * nz;
      // normal drag (sail) + tangential drag
      vx -= kn * vn * nx + kt * (rx - vn * nx);
      vy -= kn * vn * ny + kt * (ry - vn * ny);
      vz -= kn * vn * nz + kt * (rz - vn * nz);
      // co-rotation with the wearer (air and under-layers carry the cloth around)
      if (kUp > 0) {
        const dx = p[a] - ax, dz = p[a + 2] - az;
        // tangential velocity of a body-fixed point: omega x r  (yaw about +y)
        const tx = om * dz * h, tz = -om * dx * h;
        const r2 = dx * dx + dz * dz + 1e-6;
        const vt = (vx * dz - vz * dx), bt = (tx * dz - tz * dx);
        const k = Math.abs(bt) > Math.abs(vt) ? kUp : kDown;
        const dv = (bt - vt) / r2 * k;
        vx += dv * dz; vz -= dv * dx;
      }
      q[a] = p[a]; q[a + 1] = p[a + 1]; q[a + 2] = p[a + 2];
      p[a] += vx; p[a + 1] += vy - g; p[a + 2] += vz;
    }
  }
  solveLinks() {
    const p = this.p, w = this.w, CI = this.CI, CR = this.CR, CS = this.CS, m = CR.length;
    for (let k = 0; k < m; k++) {
      const i = CI[k * 2], j = CI[k * 2 + 1];
      const wi = w[i], wj = w[j], ws = wi + wj;
      if (ws === 0) continue;
      const a = i * 3, b = j * 3;
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
      const f = ((d - CR[k]) / d) * CS[k] / ws;
      const fi = f * wi, fj = f * wj;
      p[a] += dx * fi; p[a + 1] += dy * fi; p[a + 2] += dz * fi;
      p[b] -= dx * fj; p[b + 1] -= dy * fj; p[b + 2] -= dz * fj;
    }
  }
}

// ------------------------------------------------------------------ radial skirt
// opts: cols, rows, length (m), lenFn(u)->scale, flare (sin of rest cone half-angle),
//       waist {rx, rz}, dragN, dragT, spinUp, spinDown, bend, gap, inner (Skirt), bell(h)->r
export class Skirt extends ClothBase {
  constructor(o) {
    super();
    const cols = (this.cols = o.cols), rows = (this.rows = o.rows);
    this.init(cols * rows);
    this.o = o;
    this.dragN = o.dragN ?? 3; this.dragT = o.dragT ?? 0.4; this.damp = o.damp ?? 0.995;
    this.spinUp = o.spinUp ?? 4; this.spinDown = o.spinDown ?? 1.2; this.windK = o.windK ?? 1;
    this.gap = o.gap ?? 0.012; this.inner = o.inner || null; this.bell = o.bell || null;
    this.iterations = o.iterations ?? 8;
    this.seg = new Float32Array(cols);
    const F = o.flare, wr = (o.waist.rx + o.waist.rz) * 0.5;
    const rest = new Float32Array(this.n * 3);
    for (let c = 0; c < cols; c++) {
      const u = c / cols, th = u * Math.PI * 2;
      const L = o.length * (o.lenFn ? o.lenFn(u) : 1);
      this.seg[c] = L / (rows - 1);
      for (let r = 0; r < rows; r++) {
        const rho = wr / F + r * this.seg[c];
        const i = (r * cols + c) * 3;
        rest[i] = rho * F * Math.sin(th); rest[i + 1] = -rho * Math.sqrt(1 - F * F); rest[i + 2] = rho * F * Math.cos(th);
      }
    }
    for (let c = 0; c < cols; c++) this.w[c] = 0;
    const id = (r, c) => r * cols + ((c + cols) % cols);
    const bend = o.bend ?? 0.25, shear = o.shear ?? 0.6;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (r + 1 < rows) this.link(id(r, c), id(r + 1, c), 1, -1);
      if (r > 0) this.link(id(r, c), id(r, c + 1), 1, -1);
      if (r + 1 < rows) { this.link(id(r, c), id(r + 1, c + 1), shear, -1); this.link(id(r, c + 1), id(r + 1, c), shear, -1); }
      if (r + 2 < rows) this.link(id(r, c), id(r + 2, c), bend, -1);
      if (r > 0) this.link(id(r, c), id(r, c + 2), bend * (o.bendH ?? 1), -1);
    }
    this.finalize(rest);
    this.ring = new Float32Array(cols * 3);   // pinned waist ring (world)
    this.axis = new THREE.Vector3();
    this.flareNow = 0;                        // measured: mean hem radius / length
    this._geo = null;
  }
  // place the waist ring from a transform (ring is an ellipse in the local XZ plane at local y)
  setWaist(mat, y, cz, k = 1) {
    const e = mat.elements, cols = this.cols, o = this.o;
    for (let c = 0; c < cols; c++) {
      const th = (c / cols) * Math.PI * 2;
      const lx = o.waist.rx * k * Math.sin(th), lz = o.waist.rz * k * Math.cos(th) + cz;
      this.ring[c * 3] = e[0] * lx + e[4] * y + e[8] * lz + e[12];
      this.ring[c * 3 + 1] = e[1] * lx + e[5] * y + e[9] * lz + e[13];
      this.ring[c * 3 + 2] = e[2] * lx + e[6] * y + e[10] * lz + e[14];
    }
    this.axis.set(e[4] * y + e[8] * cz + e[12], e[5] * y + e[9] * cz + e[13], e[6] * y + e[10] * cz + e[14]);
  }
  // initial hanging shape with regular folds
  reset(floorY, folds = 12) {
    const cols = this.cols, rows = this.rows, p = this.p;
    for (let c = 0; c < cols; c++) {
      const th = (c / cols) * Math.PI * 2;
      const wx = this.ring[c * 3], wy = this.ring[c * 3 + 1], wz = this.ring[c * 3 + 2];
      const ox = wx - this.axis.x, oz = wz - this.axis.z;
      const ol = Math.hypot(ox, oz) || 1;
      for (let r = 0; r < rows; r++) {
        const d = r * this.seg[c];
        const t = r / (rows - 1);
        const rad = ol + d * (0.32 + 0.1 * t) * (1 + 0.1 * Math.sin(th * folds) * t);
        const i = (r * cols + c) * 3;
        p[i] = this.axis.x + (ox / ol) * rad; p[i + 2] = this.axis.z + (oz / ol) * rad;
        p[i + 1] = Math.max(floorY + 0.02, wy - d * 0.93);
      }
    }
    this.q.set(p);
    this.computeNormals();
  }
  step(dt, env, substeps = 1) {
    const h = dt / substeps;
    const cols = this.cols, rows = this.rows, p = this.p, q = this.q;
    env.axisX = this.axis.x; env.axisZ = this.axis.z;
    for (let s = 0; s < substeps; s++) {
      this.integrate(h, env);
      for (let c = 0; c < cols; c++) { p[c * 3] = this.ring[c * 3]; p[c * 3 + 1] = this.ring[c * 3 + 1]; p[c * 3 + 2] = this.ring[c * 3 + 2]; }
      for (let it = 0; it < this.iterations; it++) {
        this.solveLinks();
        // long-range attachment: never further from the waist than the cloth is long
        for (let c = 0; c < cols; c++) {
          const ax = p[c * 3], ay = p[c * 3 + 1], az = p[c * 3 + 2], sg = this.seg[c] * 1.02;
          for (let r = 2; r < rows; r++) {
            const i = (r * cols + c) * 3;
            const dx = p[i] - ax, dy = p[i + 1] - ay, dz = p[i + 2] - az;
            const d2 = dx * dx + dy * dy + dz * dz, mx = r * sg;
            if (d2 > mx * mx) { const f = mx / Math.sqrt(d2); p[i] = ax + dx * f; p[i + 1] = ay + dy * f; p[i + 2] = az + dz * f; }
          }
        }
        if (it === (this.iterations >> 1) - 1 || it === this.iterations - 1) this.collide(env);
      }
    }
    this.computeNormals();
    // measure flare
    let s = 0;
    const r = rows - 1;
    for (let c = 0; c < cols; c += 2) { const i = (r * cols + c) * 3; s += Math.hypot(p[i] - this.axis.x, p[i + 2] - this.axis.z); }
    this.flareNow = s / (cols / 2) / this.o.length;
  }
  collide(env) {
    const cols = this.cols, rows = this.rows, p = this.p, q = this.q;
    const ax = this.axis.x, az = this.axis.z, floor = env.floorY + 0.012;
    const inner = this.inner, bell = this.bell, gap = this.gap;
    for (let r = 1; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = (r * cols + c) * 3;
        if (inner) {
          // parametric contact with the layer underneath (same angle, same distance from the waist)
          const ci = Math.round((c * inner.cols) / cols) % inner.cols;
          const ri = Math.min(inner.rows - 1, Math.round((r * this.seg[c]) / inner.seg[ci]));
          const j = (ri * inner.cols + ci) * 3;
          const nx = inner.nrm[j], ny = inner.nrm[j + 1], nz = inner.nrm[j + 2];
          const d = (p[i] - inner.p[j]) * nx + (p[i + 1] - inner.p[j + 1]) * ny + (p[i + 2] - inner.p[j + 2]) * nz;
          if (d < gap) { const f = gap - d; p[i] += nx * f; p[i + 1] += ny * f; p[i + 2] += nz * f; }
        }
        if (bell) {
          const dx = p[i] - ax, dz = p[i + 2] - az;
          const rr = Math.hypot(dx, dz), rm = bell(p[i + 1] - env.floorY);
          if (rr < rm) { const f = rm / (rr + 1e-6); p[i] = ax + dx * f; p[i + 2] = az + dz * f; }
        }
        if (p[i + 1] < floor) {
          p[i + 1] = floor;
          // ground friction
          q[i] += (p[i] - q[i]) * 0.5; q[i + 2] += (p[i + 2] - q[i + 2]) * 0.5;
        }
      }
    }
  }
  computeNormals() {
    const cols = this.cols, rows = this.rows, p = this.p, n = this.nrm;
    for (let r = 0; r < rows; r++) {
      const ra = Math.max(0, r - 1), rb = Math.min(rows - 1, r + 1);
      for (let c = 0; c < cols; c++) {
        const cl = (c + cols - 1) % cols, cr = (c + 1) % cols;
        const a = (r * cols + cl) * 3, b = (r * cols + cr) * 3, u = (ra * cols + c) * 3, d = (rb * cols + c) * 3;
        const tx = p[b] - p[a], ty = p[b + 1] - p[a + 1], tz = p[b + 2] - p[a + 2];
        const sx = p[d] - p[u], sy = p[d + 1] - p[u + 1], sz = p[d + 2] - p[u + 2];
        let nx = sy * tz - sz * ty, ny = sz * tx - sx * tz, nz = sx * ty - sy * tx;
        const l = Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-9;
        const i = (r * cols + c) * 3;
        n[i] = nx / l; n[i + 1] = ny / l; n[i + 2] = nz / l;
      }
    }
  }
  // render geometry (Catmull-Rom upsampled `sub` times in each direction)
  makeGeometry(sub = 2) {
    const cols = this.cols, rows = this.rows;
    const C = cols * sub, R = (rows - 1) * sub + 1;
    const g = new THREE.BufferGeometry();
    const nv = (C + 1) * R;
    const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
    const idx = new (nv > 65535 ? Uint32Array : Uint16Array)(C * (R - 1) * 6);
    let k = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c <= C; c++) {
      const i = r * (C + 1) + c;
      uv[i * 2] = c / C; uv[i * 2 + 1] = r / (R - 1);
      if (r < R - 1 && c < C) { idx[k++] = i; idx[k++] = i + C + 1; idx[k++] = i + 1; idx[k++] = i + 1; idx[k++] = i + C + 1; idx[k++] = i + C + 2; }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this._geo = g; this._sub = sub; this._C = C; this._R = R;
    // column-interpolated intermediate buffer
    this._tmp = new Float32Array(rows * (C + 1) * 3);
    this._tmpN = new Float32Array(rows * (C + 1) * 3);
    this.updateGeometry();
    return g;
  }
  updateGeometry() {
    const g = this._geo; if (!g) return;
    const cols = this.cols, rows = this.rows, sub = this._sub, C = this._C, R = this._R;
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    const tmp = this._tmp, tmpN = this._tmpN;
    upsample(this.p, tmp, rows, cols, sub, true); upsample(this.nrm, tmpN, rows, cols, sub, true);
    // now along rows
    const W = C + 1;
    for (let c = 0; c < W; c++) {
      for (let r = 0; r < rows - 1; r++) {
        const r0 = Math.max(0, r - 1), r3 = Math.min(rows - 1, r + 2);
        for (let s = 0; s < sub; s++) {
          const t = s / sub;
          const o = ((r * sub + s) * W + c) * 3;
          for (let k = 0; k < 3; k++) {
            P[o + k] = cr(tmp[(r0 * W + c) * 3 + k], tmp[(r * W + c) * 3 + k], tmp[((r + 1) * W + c) * 3 + k], tmp[(r3 * W + c) * 3 + k], t);
            N[o + k] = tmpN[(r * W + c) * 3 + k] * (1 - t) + tmpN[((r + 1) * W + c) * 3 + k] * t;
          }
        }
      }
      const o = ((R - 1) * W + c) * 3, i = ((rows - 1) * W + c) * 3;
      P[o] = tmp[i]; P[o + 1] = tmp[i + 1]; P[o + 2] = tmp[i + 2]; N[o] = tmpN[i]; N[o + 1] = tmpN[i + 1]; N[o + 2] = tmpN[i + 2];
    }
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
  }
}
function cr(a, b, c, d, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - 3 * c + d - a) * t3);
}
// upsample each row around the ring: src rows x cols -> dst rows x (cols*sub+1)
function upsample(src, dst, rows, cols, sub, wrap) {
  const W = cols * sub + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const c0 = (c + cols - 1) % cols, c2 = (c + 1) % cols, c3 = (c + 2) % cols;
      const a = (r * cols + c0) * 3, b = (r * cols + c) * 3, d = (r * cols + c2) * 3, e = (r * cols + c3) * 3;
      for (let s = 0; s < sub; s++) {
        const t = s / sub, o = (r * W + c * sub + s) * 3;
        dst[o] = cr(src[a], src[b], src[d], src[e], t); dst[o + 1] = cr(src[a + 1], src[b + 1], src[d + 1], src[e + 1], t); dst[o + 2] = cr(src[a + 2], src[b + 2], src[d + 2], src[e + 2], t);
      }
    }
    const o = (r * W + cols * sub) * 3, i = r * W * 3;
    dst[o] = dst[i]; dst[o + 1] = dst[i + 1]; dst[o + 2] = dst[i + 2];
  }
}

// ------------------------------------------------------------------ flag (rectangular, pinned along the hoist)
export class Flag extends ClothBase {
  constructor(o) {
    super();
    const nx = (this.nx = o.nx), ny = (this.ny = o.ny);
    this.init(nx * ny);
    this.o = o;
    this.dragN = o.dragN ?? 5; this.dragT = o.dragT ?? 0.3; this.damp = o.damp ?? 0.995;
    this.spinUp = 0; this.spinDown = 0; this.windK = o.windK ?? 1;
    this.iterations = o.iterations ?? 5;
    const rest = new Float32Array(this.n * 3);
    const taper = o.taper ?? 0;   // pennant: height shrinks toward the fly end
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const u = i / (nx - 1), v = j / (ny - 1);
      const k = (j * nx + i) * 3;
      rest[k] = u * o.w; rest[k + 1] = (0.5 - v) * o.h * (1 - taper * u); rest[k + 2] = 0;
    }
    this.rest = rest;
    const id = (i, j) => j * nx + i;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (i === 0) this.w[id(i, j)] = 0;
      if (i + 1 < nx) this.link(id(i, j), id(i + 1, j), 1, -1);
      if (j + 1 < ny) this.link(id(i, j), id(i, j + 1), 1, -1);
      if (i + 1 < nx && j + 1 < ny) { this.link(id(i, j), id(i + 1, j + 1), 0.5, -1); this.link(id(i + 1, j), id(i, j + 1), 0.5, -1); }
      if (i + 2 < nx) this.link(id(i, j), id(i + 2, j), 0.15, -1);
      if (j + 2 < ny) this.link(id(i, j), id(i, j + 2), 0.15, -1);
    }
    this.finalize(rest);
    this.mat = new THREE.Matrix4();
  }
  // world transform of the hoist; rest shape lies in local XY, fly along +x
  place(mat) {
    this.mat.copy(mat);
    const e = mat.elements, p = this.p, r = this.rest;
    for (let i = 0; i < this.n; i++) {
      const x = r[i * 3], y = r[i * 3 + 1], z = r[i * 3 + 2];
      p[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; p[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; p[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    this.q.set(p);
    this.computeNormals();
  }
  step(dt, env) {
    this.integrate(dt, env);
    for (let it = 0; it < this.iterations; it++) this.solveLinks();
    this.computeNormals();
  }
  computeNormals() {
    const nx = this.nx, ny = this.ny, p = this.p, n = this.nrm;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = (j * nx + Math.max(0, i - 1)) * 3, b = (j * nx + Math.min(nx - 1, i + 1)) * 3;
      const u = (Math.max(0, j - 1) * nx + i) * 3, d = (Math.min(ny - 1, j + 1) * nx + i) * 3;
      const tx = p[b] - p[a], ty = p[b + 1] - p[a + 1], tz = p[b + 2] - p[a + 2];
      const sx = p[d] - p[u], sy = p[d + 1] - p[u + 1], sz = p[d + 2] - p[u + 2];
      const x = sy * tz - sz * ty, y = sz * tx - sx * tz, z = sx * ty - sy * tx;
      const l = Math.sqrt(x * x + y * y + z * z) + 1e-9, k = (j * nx + i) * 3;
      n[k] = x / l; n[k + 1] = y / l; n[k + 2] = z / l;
    }
  }
}

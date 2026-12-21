// Long golden hair: ~190 strand clumps, each a verlet chain. The first points of every chain
// are combed over the scalp (pinned, following the head); the rest hangs free and reacts to
// gravity, the shared wind, the spin, and body / skirt colliders. Rendered as flattened tubes.
import * as THREE from '../lib/three.module.min.js';

const NP = 22;           // points per strand
const SIDES = 6;
const SKULL_C = [0, 2.5, -1.4], SKULL_R = [7.95, 8.45, 9.3];
const PART_X = 1.7;

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// closest point on the (offset) skull ellipsoid along the radial direction + its normal
function onSkull(p, off, out, nrm) {
  const dx = (p[0] - SKULL_C[0]) / (SKULL_R[0] + off), dy = (p[1] - SKULL_C[1]) / (SKULL_R[1] + off), dz = (p[2] - SKULL_C[2]) / (SKULL_R[2] + off);
  const l = Math.hypot(dx, dy, dz) || 1;
  out[0] = SKULL_C[0] + (dx / l) * (SKULL_R[0] + off); out[1] = SKULL_C[1] + (dy / l) * (SKULL_R[1] + off); out[2] = SKULL_C[2] + (dz / l) * (SKULL_R[2] + off);
  let nx = dx / l / (SKULL_R[0] + off), ny = dy / l / (SKULL_R[1] + off), nz = dz / l / (SKULL_R[2] + off);
  const nl = Math.hypot(nx, ny, nz); nrm[0] = nx / nl; nrm[1] = ny / nl; nrm[2] = nz / nl;
}

// Comb a strand over the scalp starting at `start` (head space, cm). Returns {pts:[[x,y,z]...], pinned}
function combStrand(start, side, off, opts, rnd) {
  const pts = [], p = [0, 0, 0], n = [0, 0, 0];
  onSkull(start, off, p, n);
  pts.push(p.slice());
  const step = opts.step || 1.5;
  let dirPrev = null;
  for (let k = 0; k < 14; k++) {
    const z = p[2], y = p[1];
    const front = THREE.MathUtils.smoothstep(z, 1.0, 5.5);
    const back = THREE.MathUtils.smoothstep(-z, 1.0, 6.0);
    // combing direction: away from the part, down, and back
    let dx = side * (0.55 + 1.25 * front) * (opts.sweep ?? 1), dy = -1.0 - 0.6 * back, dz = -0.25 - 0.75 * back + 0.1 * front;
    if (!opts.kind) { dz -= 0.85 * (1 - back); dy += 0.25 * front; }
    // once past the temple, fall
    const tmp = THREE.MathUtils.smoothstep(Math.abs(p[0]), 5.0, 7.5);
    dx *= 1 - 0.8 * tmp; dy -= tmp * 0.8; dz += opts.fwd ? tmp * opts.fwd : 0;
    const dn = dx * n[0] + dy * n[1] + dz * n[2];
    dx -= n[0] * dn; dy -= n[1] * dn; dz -= n[2] * dn;
    let dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    if (dirPrev) { dx = dx * 0.7 + dirPrev[0] * 0.3; dy = dy * 0.7 + dirPrev[1] * 0.3; dz = dz * 0.7 + dirPrev[2] * 0.3; }
    dirPrev = [dx, dy, dz];
    const q = [p[0] + dx * step, p[1] + dy * step, p[2] + dz * step];
    onSkull(q, off, p, n);
    pts.push(p.slice());
    // release line: temples for the front, ear level at the sides, lower at the back
    const yRel = opts.yRel ?? (opts.kind ? 1.4 : p[2] > -0.5 ? -30 : p[2] > -4 ? -1.5 : -4.5);
    if (p[1] < yRel + (rnd() - 0.5) * 1.2 || pts.length >= NP - 8 || p[1] < -5.5) break;
  }
  return pts;
}

export class Hair {
  constructor(headGroup, wind, opts = {}) {
    this.head = headGroup; this.wind = wind;
    this.S = opts.scale || 0.01;
    const rnd = rng(4242);
    const strands = [];
    const add = (start, side, off, o) => {
      const pin = combStrand(start, side, off, o, rnd);
      strands.push({ pin, free: o.free, width: o.width ?? 1.15, lift: o.lift ?? 0, shade: 0.86 + rnd() * 0.3, curl: (rnd() - 0.5) * 2, kind: o.kind || 0 });
    };
    // (a) top layer from the side part, both sides
    const NA = 36;
    for (let i = 0; i < NA; i++) {
      const t = (i + 0.5) / NA;
      const phi = (58 - t * 86) * Math.PI / 180;      // from the front hairline back to the crown
      const x = PART_X - t * 0.9;
      for (const side of [1, -1]) {
        const jp = (rnd() - 0.5) * 0.03;
        const front = (i === 0 || i === 3);
        add([SKULL_C[0] + x + side * 0.3, SKULL_C[1] + Math.cos(phi + jp) * 10, SKULL_C[2] + Math.sin(phi + jp) * 10], side, 1.15 + rnd() * 0.3, {
          free: front ? 22 + rnd() * 8 : 62 + rnd() * 12 + t * 8, lift: 1, sweep: (side < 0 ? 1.25 : 0.95) * (front ? 1.25 : 1),
          fwd: front ? 0.2 : 0, kind: front ? 1 : 0, width: front ? 2.6 : 3.7,
        });
      }
    }
    // (b) crown fan toward the back
    for (let i = 0; i < 18; i++) {
      const a = ((i + 0.5) / 18 - 0.5) * Math.PI * 1.25;
      add([PART_X - 0.9 + Math.sin(a) * 3.4, 12, -4.6 - Math.cos(a) * 2.4], Math.sin(a) >= 0 ? 1 : -1, 1.2 + rnd() * 0.3, { free: 72 + rnd() * 10, lift: 0.9, sweep: Math.abs(Math.sin(a)) * 0.9, yRel: -4.5, width: 3.8 });
    }
    // (c) under layer: ring of roots half way down
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2 + 0.07;
      const sx = Math.sin(a), cz = Math.cos(a);
      if (cz > 0.55) continue;      // not on the forehead
      add([sx * 7.2, 6.2 + rnd() * 1.2, -1.4 + cz * 8.5], sx >= 0 ? 1 : -1, 0.75 + rnd() * 0.25, { free: 66 + rnd() * 14, lift: 0.45, sweep: 0.35, width: 3.6, yRel: cz > 0 ? -0.5 : -4.0 });
    }
    // (d) nape layer
    for (let i = 0; i < 26; i++) {
      const a = ((i + 0.5) / 26 - 0.5) * Math.PI * 1.15 + Math.PI;
      add([Math.sin(a) * 7.0, -0.5 + rnd() * 1.5, -1.4 + Math.cos(a) * 8.6], Math.sin(a) >= 0 ? 1 : -1, 0.45 + rnd() * 0.2, { free: 60 + rnd() * 16, lift: 0.1, sweep: 0.2, width: 3.4, yRel: -6.0, step: 1.3 });
    }
    this.strands = strands;
    const NS = (this.NS = strands.length);
    const N = NS * NP;
    this.p = new Float32Array(N * 3); this.q = new Float32Array(N * 3);
    this.local = new Float32Array(N * 3);      // head-space rest (pinned points + rest pose of free ones)
    this.pinN = new Uint8Array(NS); this.seg = new Float32Array(N);
    for (let s = 0; s < NS; s++) {
      const st = strands[s], np = st.pin.length;
      this.pinN[s] = np;
      const nf = NP - np, segF = st.free / nf;
      const last = st.pin[np - 1], prev = st.pin[np - 2];
      let dx = last[0] - prev[0], dy = last[1] - prev[1], dz = last[2] - prev[2];
      const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
      for (let k = 0; k < NP; k++) {
        const i = (s * NP + k) * 3;
        if (k < np) { this.local[i] = st.pin[k][0]; this.local[i + 1] = st.pin[k][1]; this.local[i + 2] = st.pin[k][2]; }
        else {
          // rest pose continues the combed direction, bending to vertical
          const j = k - np + 1, b = Math.min(1, j / 4);
          // strands that leave the head at the sides are tucked back behind the shoulders
          const back = st.kind ? 0 : Math.max(0, Math.min(1, (last[2] + 7.5) / 6)) * Math.max(0, 1 - (j - 1) / 7);
          const inw = st.kind ? 0 : -Math.sign(last[0]) * 0.22 * back;
          const ex = dx * (1 - b) + inw, ey = dy * (1 - b) - b, ez = dz * (1 - b) - 0.38 * back;
          const el = Math.hypot(ex, ey, ez);
          this.local[i] = this.local[i - 3] + (ex / el) * segF; this.local[i + 1] = this.local[i - 2] + (ey / el) * segF; this.local[i + 2] = this.local[i - 1] + (ez / el) * segF;
        }
        if (k > 0) this.seg[s * NP + k] = Math.hypot(this.local[i] - this.local[i - 3], this.local[i + 1] - this.local[i - 2], this.local[i + 2] - this.local[i - 1]);
      }
    }
    this.colliders = [];     // world-space spheres [x,y,z,r] filled each frame by the princess
    this.capsules = [];      // world-space capsules [ax,ay,az,bx,by,bz,r]
    this.cone = null;        // skirt cone {x,z,topY,topR,botY,botR}
    this.wall = null;        // {ax, az, fx, fz, y0}: body axis + facing direction
    this._buildMesh();
    this.first = true;
  }

  _buildMesh() {
    const NS = this.NS, nv = NS * NP * SIDES;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(nv * 3); this.nrm = new Float32Array(nv * 3); this.tan = new Float32Array(nv * 4);
    const uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3);
    const idx = new Uint32Array(NS * (NP - 1) * SIDES * 6);
    let ii = 0;
    const base = new THREE.Color(0.78, 0.5, 0.15).convertSRGBToLinear();   // golden blonde
    const light = new THREE.Color(1.0, 0.83, 0.44).convertSRGBToLinear();
    for (let s = 0; s < NS; s++) {
      const st = this.strands[s];
      for (let k = 0; k < NP; k++) for (let a = 0; a < SIDES; a++) {
        const v = (s * NP + k) * SIDES + a;
        uv[v * 2] = a / SIDES + st.curl * 0.1; uv[v * 2 + 1] = k / (NP - 1);
        const t = k / (NP - 1);
        const m = THREE.MathUtils.clamp((st.shade - 0.86) / 0.3 * 0.75 + t * 0.35, 0, 1);
        const rootDark = (0.74 + 0.26 * THREE.MathUtils.smoothstep(t, 0.0, 0.2)) * (0.6 + 0.4 * Math.min(1, st.lift + 0.15));
        col[v * 3] = THREE.MathUtils.lerp(base.r, light.r, m) * rootDark; col[v * 3 + 1] = THREE.MathUtils.lerp(base.g, light.g, m) * rootDark; col[v * 3 + 2] = THREE.MathUtils.lerp(base.b, light.b, m) * rootDark;
        if (k < NP - 1) {
          const b = (s * NP + k) * SIDES + ((a + 1) % SIDES), c = v + SIDES, d = b + SIDES;
          idx[ii++] = v; idx[ii++] = c; idx[ii++] = b; idx[ii++] = b; idx[ii++] = c; idx[ii++] = d;
        }
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('tangent', new THREE.BufferAttribute(this.tan, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.42, metalness: 0.0,
      anisotropy: 0.8, sheen: 0.5, sheenRoughness: 0.5, sheenColor: new THREE.Color(1.0, 0.8, 0.45),
      specularIntensity: 0.9, specularColor: new THREE.Color(1.0, 0.92, 0.75), envMapIntensity: 0.75,
    });
    mat.onBeforeCompile = (sh) => {
      // fibre detail: many fine hairs across each clump + soft translucency when back-lit
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vUv0;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvUv0 = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vUv0;')
        .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
          {
            float fu = vUv0.x * 6.2831853;
            float fib = sin(fu * 9.0 + vUv0.y * 3.0) * 0.5 + sin(fu * 23.0 + vUv0.y * 11.0) * 0.3 + sin(fu * 41.0) * 0.2;
            #ifdef USE_TANGENT
              normal = normalize(normal + normalize(vTangent) * fib * 0.42);
            #endif
            diffuseColor.rgb *= 0.8 + 0.3 * fib;
          }`)
        .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
          {
            // golden transmission: light passing through the hair mass toward the camera
            #if NUM_DIR_LIGHTS > 0
              vec3 Lh = directionalLights[0].direction;
              float tr = pow(saturate(dot(geometryViewDir, -Lh) * 0.5 + 0.5), 3.0);
              float rim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.5);
              reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * (tr * 0.28 + rim * 0.2 * (0.4 + tr));
            #endif
          }`);
    };
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  // dt seconds; env: {gravity}
  step(dt, env) {
    const S = this.S, NS = this.NS, p = this.p, q = this.q, L = this.local, seg = this.seg;
    this.head.updateWorldMatrix(true, false);
    const e = this.head.matrixWorld.elements;
    const W = [0, 0, 0];
    const g = (env.gravity ?? 9.8) * dt * dt;
    const damp = Math.pow(0.02, dt);            // strong air damping (hair is light)
    const dragK = Math.min(1, 2.2 * dt);
    const sph = this.colliders, caps = this.capsules, cone = this.cone, wall = this.wall;
    const first = this.first; this.first = false;
    for (let s = 0; s < NS; s++) {
      const np = this.pinN[s], st = this.strands[s];
      const lift = st.lift * 0.014;
      for (let k = 0; k < NP; k++) {
        const i = (s * NP + k) * 3;
        // head-space rest -> world
        const lx = L[i], ly = L[i + 1], lz = L[i + 2];
        const wx = e[0] * lx + e[4] * ly + e[8] * lz + e[12], wy = e[1] * lx + e[5] * ly + e[9] * lz + e[13], wz = e[2] * lx + e[6] * ly + e[10] * lz + e[14];
        if (k < np || first) { p[i] = wx; p[i + 1] = wy; p[i + 2] = wz; if (first) { q[i] = wx; q[i + 1] = wy; q[i + 2] = wz; } continue; }
        let vx = (p[i] - q[i]) * damp, vy = (p[i + 1] - q[i + 1]) * damp, vz = (p[i + 2] - q[i + 2]) * damp;
        this.wind.sample(p[i], p[i + 1], p[i + 2], W);
        vx += (W[0] * dt - vx) * dragK; vy += (W[1] * dt - vy) * dragK; vz += (W[2] * dt - vz) * dragK;
        q[i] = p[i]; q[i + 1] = p[i + 1]; q[i + 2] = p[i + 2];
        p[i] += vx; p[i + 1] += vy - g; p[i + 2] += vz;
        // shape memory near the root keeps the volume / the combed direction
        const j = k - np;
        if (j < 9) {
          const m = 0.3 * (1 - j / 9) * (1 - j / 9);
          p[i] += (wx - p[i]) * m; p[i + 1] += (wy - p[i + 1]) * m; p[i + 2] += (wz - p[i + 2]) * m;
        }
      }
      // constraints
      for (let it = 0; it < 3; it++) {
        for (let k = Math.max(1, np); k < NP; k++) {
          const i = (s * NP + k) * 3, a = i - 3;
          const dx = p[i] - p[a], dy = p[i + 1] - p[a + 1], dz = p[i + 2] - p[a + 2];
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
          const r = seg[s * NP + k] * S;
          const f = (d - r) / d;
          if (k - 1 < np) { p[i] -= dx * f; p[i + 1] -= dy * f; p[i + 2] -= dz * f; }
          else { const h = f * 0.5; p[a] += dx * h; p[a + 1] += dy * h; p[a + 2] += dz * h; p[i] -= dx * h; p[i + 1] -= dy * h; p[i + 2] -= dz * h; }
        }
        if (it === 1 || it === 2) {
          for (let k = np; k < NP; k++) {
            const i = (s * NP + k) * 3;
            let x = p[i], y = p[i + 1], z = p[i + 2];
            for (let c = 0; c < sph.length; c++) {
              const sp = sph[c];
              const dx = x - sp[0], dy = y - sp[1], dz = z - sp[2], rr = sp[3] + lift;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < rr * rr) { const f = rr / (Math.sqrt(d2) + 1e-9); x = sp[0] + dx * f; y = sp[1] + dy * f; z = sp[2] + dz * f; }
            }
            for (let c = 0; c < caps.length; c++) {
              const cp = caps[c];
              const bax = cp[3] - cp[0], bay = cp[4] - cp[1], baz = cp[5] - cp[2];
              const pax = x - cp[0], pay = y - cp[1], paz = z - cp[2];
              let h = (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz); h = h < 0 ? 0 : h > 1 ? 1 : h;
              const cx = cp[0] + bax * h, cy = cp[1] + bay * h, cz = cp[2] + baz * h;
              const dx = x - cx, dy = y - cy, dz = z - cz, rr = cp[6] + lift * 0.5;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < rr * rr) { const f = rr / (Math.sqrt(d2) + 1e-9); x = cx + dx * f; y = cy + dy * f; z = cz + dz * f; }
            }
            if (cone && y < cone.topY) {
              const t = Math.min(1, (cone.topY - y) / Math.max(0.05, cone.topY - cone.botY));
              const rm = cone.topR + (cone.botR - cone.topR) * Math.pow(t, 0.8) + lift;
              const dx = x - cone.x, dz = z - cone.z, rr = Math.hypot(dx, dz);
              if (rr < rm && y > cone.botY - 0.05) { const f = rm / (rr + 1e-6); x = cone.x + dx * f; z = cone.z + dz * f; }
            }
            // long hair stays behind the shoulders: a soft wall that turns with the body (front locks are exempt)
            if (wall && !st.kind) {
              const yy = y - wall.y0;
              if (yy < 1.32) {
                const lim = yy > 1.2 ? -0.045 + ((yy - 1.2) / 0.12) * 0.15 : -0.045;
                const f = (x - wall.ax) * wall.fx + (z - wall.az) * wall.fz;
                if (f > lim) { const d = (f - lim) * 0.7; x -= wall.fx * d; z -= wall.fz * d; }
              }
            }
            if (y < 0.02) y = 0.02;
            p[i] = x; p[i + 1] = y; p[i + 2] = z;
          }
        }
      }
    }
  }

  // rebuild the tube mesh from the chains
  updateMesh() {
    const NS = this.NS, p = this.p, S = this.S, pos = this.pos, nrm = this.nrm, tan = this.tan;
    this.head.updateWorldMatrix(true, false);
    const e = this.head.matrixWorld.elements;
    // body axis (through the head centre) used to orient the ribbons outward
    const axx = e[12] + e[4] * 2 * 1, axz = e[14] + e[6] * 2 * 1;
    const hcx = e[0] * 0 + e[4] * 2.5 + e[8] * -1.4 + e[12], hcy = e[1] * 0 + e[5] * 2.5 + e[9] * -1.4 + e[13], hcz = e[2] * 0 + e[6] * 2.5 + e[10] * -1.4 + e[14];
    for (let s = 0; s < NS; s++) {
      const st = this.strands[s], W = st.width * S, T = W * 0.26;
      for (let k = 0; k < NP; k++) {
        const i = (s * NP + k) * 3;
        const a = (s * NP + Math.max(0, k - 1)) * 3, b = (s * NP + Math.min(NP - 1, k + 1)) * 3;
        let tx = p[b] - p[a], ty = p[b + 1] - p[a + 1], tz = p[b + 2] - p[a + 2];
        const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) + 1e-9; tx /= tl; ty /= tl; tz /= tl;
        // outward reference: from the head centre near the scalp, from the body axis lower down
        let ox, oy, oz;
        const hy = p[i + 1] - hcy;
        if (hy > -0.07) { ox = p[i] - hcx; oy = hy; oz = p[i + 2] - hcz; }
        else { ox = p[i] - axx; oy = 0.0; oz = p[i + 2] - axz; }
        // width axis = t x o ; thickness axis = b x t
        let bx = ty * oz - tz * oy, by = tz * ox - tx * oz, bz = tx * oy - ty * ox;
        const bl = Math.sqrt(bx * bx + by * by + bz * bz) + 1e-9; bx /= bl; by /= bl; bz /= bl;
        const nx = by * tz - bz * ty, ny = bz * tx - bx * tz, nz = bx * ty - by * tx;
        const v = k / (NP - 1);
        const tp = Math.min(1, 0.35 + v * 6) * (1 - 0.8 * Math.max(0, (v - 0.7) / 0.3) ** 1.5);
        const w = W * tp, th = T * tp * (k < this.pinN[s] ? 0.55 : 1);
        for (let sd = 0; sd < SIDES; sd++) {
          const ph = (sd / SIDES) * Math.PI * 2, cs = Math.cos(ph), sn = Math.sin(ph);
          const o = ((s * NP + k) * SIDES + sd) * 3;
          pos[o] = p[i] + bx * cs * w + nx * sn * th; pos[o + 1] = p[i + 1] + by * cs * w + ny * sn * th; pos[o + 2] = p[i + 2] + bz * cs * w + nz * sn * th;
          // ellipse normal
          let ex = bx * cs * 0.3 + nx * sn, ey = by * cs * 0.3 + ny * sn, ez = bz * cs * 0.3 + nz * sn;
          const el = Math.sqrt(ex * ex + ey * ey + ez * ez) + 1e-9;
          nrm[o] = ex / el; nrm[o + 1] = ey / el; nrm[o + 2] = ez / el;
          const o4 = ((s * NP + k) * SIDES + sd) * 4;
          let ux = -bx * sn + nx * cs * 0.3, uy = -by * sn + ny * cs * 0.3, uz = -bz * sn + nz * cs * 0.3;
          const ul = Math.sqrt(ux * ux + uy * uy + uz * uz) + 1e-9;
          tan[o4] = ux / ul; tan[o4 + 1] = uy / ul; tan[o4 + 2] = uz / ul; tan[o4 + 3] = 1;
        }
      }
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true; g.attributes.tangent.needsUpdate = true;
  }
}

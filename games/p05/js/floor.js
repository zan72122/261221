// The plank floor.  A coarse CPU field (root lift, life) is uploaded as a texture; every plank is a rigid
// instanced board that the vertex shader props up on whatever has grown beneath it.
import * as THREE from 'three';
import { U, FLOOR, floorBytes, flushFloor, GLSL_NOISE, GLSL_FLOOR, bindShared, clockData, PULSE_SPEED, PULSE_ANISO, PULSE_RMAX } from './shared.js';
import { injectWoodFragment, woodUniforms } from './wood.js';
import { makeRng, smoothstep, clamp, vnoise } from './util.js';
import { HALL } from './hall.js';

export const PLANK_T = 0.036;

function plankGeometry() {
  // unit box without a bottom: x across, y thickness (top at 0), z along
  const g = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1).toNonIndexed();
  const p = g.attributes.position, n = g.attributes.normal;
  const keepP = [], keepN = [];
  for (let i = 0; i < p.count; i += 3) {
    if (n.getY(i) < -0.5) continue;
    for (let k = 0; k < 3; k++) { keepP.push(p.getX(i + k), p.getY(i + k) - 0.5, p.getZ(i + k)); keepN.push(n.getX(i + k), n.getY(i + k), n.getZ(i + k)); }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(keepP, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(keepN, 3));
  return out;
}

const PLANK_PARS = /* glsl */`
attribute vec4 iPl; attribute float iSeed;
varying vec3 vWP; varying vec3 vGrain; varying vec3 vWood; varying float vLife; varying float vSpec; varying vec3 vWN; varying vec3 vPE;
${GLSL_NOISE}
${GLSL_FLOOR}
`;
const PLANK_NORMAL = /* glsl */`
vec2 pc = iPl.xy; float hl = iPl.z * 0.5; float hw = iPl.w * 0.5;
float hA = floorLift(pc + vec2(0.0, -hl)), hB = floorLift(pc + vec2(0.0, hl)), hM = floorLift(pc);
float h1 = floorLift(pc + vec2(0.0, -hl * 0.5)), h2 = floorLift(pc + vec2(0.0, hl * 0.5));
float over = max(0.0, max(hM - 0.5 * (hA + hB), max(h1 - mix(hA, hB, 0.25), h2 - mix(hA, hB, 0.75))));
float gx = (floorLift(pc + vec2(hw * 2.4, 0.0)) - floorLift(pc - vec2(hw * 2.4, 0.0))) / (4.8 * hw);
float disturbed = clamp(max(max(hA, hB), max(hM, max(h1, h2))) * 9.0, 0.0, 1.0);
float rnd = fract(iSeed * 7.31), rnd2 = fract(iSeed * 3.17);
float roll = clamp(gx * 1.3, -0.9, 0.9) + (rnd - 0.5) * 0.45 * disturbed;
float yaw = (rnd2 - 0.5) * 0.14 * disturbed;
float pitch = (hB - hA) / iPl.z;
vec3 objectNormal = normalize(normal + vec3(-roll, 0.0, -pitch) * normal.y);
`;
const PLANK_BEGIN = /* glsl */`
vec3 lp = vec3(position.x * iPl.w, position.y * ${PLANK_T.toFixed(3)}, position.z * iPl.z);
float yy = mix(hA, hB, position.z + 0.5) + over + lp.x * roll + (rnd - 0.5) * 0.0025;
vec3 transformed = vec3(pc.x + lp.x + lp.z * yaw, yy + lp.y, pc.y + lp.z);
`;

export function buildFloor(scene, flora) {
  const { x0, z0, w, d, nx, nz } = FLOOR;
  const N = nx * nz;
  const life = new Float32Array(N), lift = new Float32Array(N), liftT = new Float32Array(N);
  const cx = (x) => ((x - x0) / w) * nx - 0.5, cz = (z) => ((z - z0) / d) * nz - 0.5;
  const csx = w / nx, csz = d / nz;

  // ---- planks
  const rng = makeRng(4242);
  const pl = [], seeds = [];
  let x = HALL.x0 + 0.02;
  while (x < HALL.x1 - 0.05) {
    const pw = 0.15 + rng() * 0.05;
    let z = HALL.z0 - rng() * 1.5;
    while (z < HALL.z1) {
      const len = 1.1 + rng() * 1.5;
      pl.push(x + pw / 2, z + len / 2, len - 0.004, pw - 0.004); seeds.push(rng() * 100);
      z += len;
    }
    x += pw;
  }
  const count = seeds.length;
  const pg = plankGeometry();
  const ig = new THREE.InstancedBufferGeometry();
  ig.setAttribute('position', pg.getAttribute('position')); ig.setAttribute('normal', pg.getAttribute('normal'));
  ig.setAttribute('iPl', new THREE.InstancedBufferAttribute(new Float32Array(pl), 4)); ig.setAttribute('iSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
  ig.instanceCount = count;
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1 });
  mat.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uPulse', 'uFloorTex', 'uFloorRect']);
    Object.assign(sh.uniforms, woodUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + PLANK_PARS)
      .replace('#include <beginnormal_vertex>', PLANK_NORMAL)
      .replace('#include <begin_vertex>', PLANK_BEGIN + /* glsl */`
        vWP = transformed; vGrain = vec3(0.0, 0.0, 1.0);
        vWood = vec3(transformed.z + iSeed * 37.0, lp.x + 0.12 + fract(iSeed * 5.3) * 0.35, lp.y + (fract(iSeed * 9.7) - 0.5) * 0.25);
        vLife = fract(iSeed * 1.7) * 0.12; vSpec = 8.0; vWN = objectNormal; vPE = vec3(position.x, position.z, fract(iSeed * 2.3));`);
    injectWoodFragment(sh, /* glsl */`
      float ed = smoothstep(0.455, 0.5, abs(vPE.x)) + smoothstep(0.4965, 0.5, abs(vPE.y));
      diffuseColor.rgb *= (1.0 - 0.5 * min(ed, 1.0)) * (0.88 + 0.24 * vPE.z);`);
    // life for the floor comes from the field texture, per pixel
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPE;\n' + GLSL_FLOOR.replace('uniform sampler2D uFloorTex;', 'uniform sampler2D uFloorTex;'))
      .replace('woodSurface(vWP, normalize(vGrain), vWood, vLife, vSpec,', 'woodSurface(vWP, normalize(vGrain), vWood, vLife + floorLife(vWP.xz), vSpec,');
  };
  const planks = new THREE.Mesh(ig, mat); planks.frustumCulled = false; planks.receiveShadow = true; planks.castShadow = false;
  scene.add(planks);

  // ---- earth under the boards
  const earthMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  earthMat.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uFloorTex', 'uFloorRect']);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEP;\n' + GLSL_FLOOR)
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position); vEP = (modelMatrix * vec4(position, 1.0)).xyz; transformed.z += floorLift(vEP.xz) * 0.55;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vEP;\n' + GLSL_NOISE + GLSL_FLOOR)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        { float lf = floorLife(vEP.xz); float n = n3(vEP * 14.0) * 0.6 + n3(vEP * 47.0) * 0.4;
          vec3 soil = vec3(0.085, 0.055, 0.035) * (0.6 + 0.8 * n);
          vec3 moss = mix(vec3(0.05, 0.13, 0.02), vec3(0.16, 0.30, 0.06), n);
          diffuseColor.rgb = mix(soil, moss, smoothstep(1.2, 2.4, lf + n * 0.6)); }`);
  };
  const earth = new THREE.Mesh(new THREE.PlaneGeometry(HALL.x1 - HALL.x0 + 1, HALL.z1 - HALL.z0 + 1, 70, 180), earthMat);
  earth.rotation.x = -Math.PI / 2; earth.position.set(0, -PLANK_T - 0.012, (HALL.z0 + HALL.z1) / 2); earth.receiveShadow = true; earth.frustumCulled = false;
  scene.add(earth);

  // ---- things that sprout between the boards (driven by the life field)
  {
    const r2 = makeRng(99);
    const place = (n, kind, lo, hi, zNear) => {
      for (let i = 0; i < n; i++) {
        const xx = r2.range(HALL.x0 + 0.3, HALL.x1 - 0.3), zz = zNear ? r2.range(-12, 5.2) : r2.range(HALL.z0 + 0.5, HALL.z1 - 0.8);
        flora.floorPlant(kind, Math.round(xx / 0.17) * 0.17 + r2.range(-0.012, 0.012), zz, r2.range(lo, hi), r2);
      }
    };
    place(620, 'grass', 1.25, 2.6, true); place(420, 'grass', 1.4, 2.9, false);
    place(170, 'clover', 1.5, 2.6, true); place(110, 'clover', 1.6, 2.8, false);
    place(260, 'bloom', 1.9, 3.0, true); place(170, 'bloom', 2.1, 3.1, false);
  }

  const floor = {
    life, lift, planks, count,
    heightAt(x, z) {
      const fx = clamp(cx(x), 0, nx - 1.001), fz = clamp(cz(z), 0, nz - 1.001); const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz; const i = iz * nx + ix;
      return (lift[i] * (1 - tx) + lift[i + 1] * tx) * (1 - tz) + (lift[i + nx] * (1 - tx) + lift[i + nx + 1] * tx) * tz;
    },
    lifeAt(x, z) { const ix = clamp(Math.round(cx(x)), 0, nx - 1), iz = clamp(Math.round(cz(z)), 0, nz - 1); return life[iz * nx + ix]; },
    raycast(ray, out) {
      if (ray.direction.y >= -1e-4) return null;
      const t = -ray.origin.y / ray.direction.y; if (t < 0) return null;
      const x = ray.origin.x + ray.direction.x * t, z = ray.origin.z + ray.direction.z * t;
      if (x < HALL.x0 || x > HALL.x1 || z < HALL.z0 || z > HALL.z1) return null;
      out.t = t; out.point.set(x, 0, z); out.normal.set(0, 1, 0); out.obj = floor; return out;
    },
    kind: 'floor',
    applyPulse(p, t) {
      if (p.y > 1.3) return;
      const age1 = t - p.t0, age0 = p.tPrev - p.t0; if (age1 <= 0) return;
      const R0 = Math.max(0, age0) * PULSE_SPEED, R1 = age1 * PULSE_SPEED; if (R0 > PULSE_RMAX) return;
      const hy = p.y * p.y;                          // height above the floor weakens it
      const rz = PULSE_RMAX / PULSE_ANISO, a2 = PULSE_ANISO * PULSE_ANISO;
      const ix0 = Math.max(0, Math.floor(cx(p.x - PULSE_RMAX))), ix1 = Math.min(nx - 1, Math.ceil(cx(p.x + PULSE_RMAX)));
      const iz0 = Math.max(0, Math.floor(cz(p.z - rz))), iz1 = Math.min(nz - 1, Math.ceil(cz(p.z + rz)));
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
        const dx = x0 + (ix + 0.5) * csx - p.x, dz = z0 + (iz + 0.5) * csz - p.z;
        const d2 = dz * dz * a2 + dx * dx + hy; if (d2 >= R1 * R1 || d2 < R0 * R0) continue;
        const wgt = 1 - smoothstep(PULSE_RMAX * 0.2, PULSE_RMAX, Math.sqrt(d2)); if (wgt <= 0) continue;
        const i = iz * nx + ix; const lf = life[i];
        life[i] = Math.min(3.3, lf + (p.gain * wgt) / (1 + 2.6 * Math.max(0, lf - 1)));
      }
    },
    // roots push the boards up as their growth front passes
    stamp(x, z, r, lifeK = 1) {
      const R = r * 2.4 + 0.1, h = Math.min(0.42, r * 1.5 + 0.012);
      const ix0 = Math.max(0, Math.floor(cx(x - R * 1.8))), ix1 = Math.min(nx - 1, Math.ceil(cx(x + R * 1.8)));
      const iz0 = Math.max(0, Math.floor(cz(z - R * 1.8))), iz1 = Math.min(nz - 1, Math.ceil(cz(z + R * 1.8)));
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
        const dx = x0 + (ix + 0.5) * csx - x, dz = z0 + (iz + 0.5) * csz - z; const dd = (dx * dx + dz * dz) / (R * R);
        const i = iz * nx + ix; const g = Math.exp(-dd * 1.6);
        if (h * g > liftT[i]) liftT[i] = h * g;
        const lf = (1.7 + 1.3 * lifeK) * Math.exp(-dd * 0.45); if (lf > life[i]) life[i] = Math.min(3.3, lf);
      }
    },
    // the forest spreads outward over the floor
    wave(wx, wz, radius, level) {
      const r2 = radius * radius;
      const ix0 = Math.max(0, Math.floor(cx(wx - radius))), ix1 = Math.min(nx - 1, Math.ceil(cx(wx + radius)));
      const iz0 = Math.max(0, Math.floor(cz(wz - radius))), iz1 = Math.min(nz - 1, Math.ceil(cz(wz + radius)));
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
        const xx = x0 + (ix + 0.5) * csx, zz = z0 + (iz + 0.5) * csz; const dx = xx - wx, dz = zz - wz; const dd = dx * dx + dz * dz; if (dd > r2) continue;
        const k = 1 - Math.sqrt(dd) / radius; const i = iz * nx + ix;
        const tgt = level * Math.min(1, k * 2.2) * (0.6 + 0.8 * vnoise(xx * 0.9, 3.3, zz * 0.9));
        if (tgt > life[i]) life[i] = Math.min(3.2, tgt);
      }
    },
    _f: 0,
    update(dt, t) {
      // advance root stamps
      for (const r of flora.roots) {
        if (r.next >= r.pts.length) continue;
        const c = clockData[r.clk]; if (c < 0) continue;
        while (r.next < r.pts.length && r.pts[r.next].birth <= c - 0.4) { const s = r.pts[r.next++]; floor.stamp(s.x, s.z, s.r, r.lifeK ?? 1); }
      }
      const k = 1 - Math.exp(-dt * 0.9);
      for (let i = 0; i < N; i++) {
        const d2 = liftT[i] - lift[i]; if (d2 > 1e-5) lift[i] += d2 * k;
        const lf = life[i]; if (lf > 1.0 && lf < 2.7) life[i] = lf + dt * 0.006;
        floorBytes[i * 4] = Math.min(255, lift[i] * 510); floorBytes[i * 4 + 1] = Math.min(255, life[i] * 63.75);
      }
      flushFloor();
    },
    setLife(v) { life.fill(v); },
  };
  return floor;
}

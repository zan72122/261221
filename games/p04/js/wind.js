// One shared wind field for everything that moves (hair, skirts, flags, leaves, petals, flowers).
// Ambient gust fronts sweep across the plaza, so everything answers the same gust with a
// position-dependent delay; the princess adds a vortex and each "soft wind" ring adds an
// outward radial pulse. CPU (sample) and GPU (WIND_GLSL) versions use the same formula.
import * as THREE from '../lib/three.module.min.js';

export const MAX_RINGS = 4;

export class Wind {
  constructor() {
    this.time = 0;
    this.dir = new THREE.Vector2(0.86, 0.5).normalize();
    this.base = 0.35;      // m/s steady breeze
    this.gust = 1.1;       // m/s gust amplitude
    this.px = 0; this.pz = 0; this.omega = 0;   // princess vortex
    this.rings = [];       // {r, a, w}
    this.life = 1;         // global multiplier (0 = dead calm)
    this.uniforms = {
      uWTime: { value: 0 },
      uWDir: { value: new THREE.Vector4(this.dir.x, this.dir.y, this.base, this.gust) },
      uWPrin: { value: new THREE.Vector4(0, 0, 0, 1) },
      uWRings: { value: Array.from({ length: MAX_RINGS }, () => new THREE.Vector3(0, 0, 1)) },
    };
  }
  update(dt) {
    this.time += dt;
    const u = this.uniforms;
    u.uWTime.value = this.time;
    u.uWDir.value.set(this.dir.x, this.dir.y, this.base * this.life, this.gust * this.life);
    u.uWPrin.value.set(this.px, this.pz, this.omega, this.life);
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (r) u.uWRings.value[i].set(r.r, r.a, r.w); else u.uWRings.value[i].set(0, 0, 1);
    }
  }
  gustAt(x, z) {
    const t = this.time, d = this.dir;
    const a = x * d.x + z * d.y, b = -x * d.y + z * d.x;
    const g = 0.55 * Math.sin(0.33 * a - 1.05 * t) + 0.35 * Math.sin(0.83 * a - 2.2 * t + 1.7 + 0.3 * b) + 0.3 * Math.sin(0.47 * b + 0.55 * t + 0.6);
    return Math.max(0, 0.25 + g);
  }
  // world position -> wind velocity (m/s) written into out[0..2]
  sample(x, y, z, out) {
    const d = this.dir;
    const g = this.gustAt(x, z);
    const s = (this.base + this.gust * g) * this.life;
    let vx = d.x * s, vz = d.y * s;
    let vy = 0.12 * s * Math.sin(0.7 * x + 0.9 * z + this.time * 1.3);
    // princess vortex (solid core, 1/r outside), fades with height
    const rx = x - this.px, rz = z - this.pz;
    const r = Math.hypot(rx, rz) + 1e-4;
    const R0 = 0.9;
    const hf = Math.max(0, 1 - Math.max(0, y - 1.2) / 2.5);
    const vt = this.omega * (r < R0 ? r : (R0 * R0) / r) * 0.75 * hf;
    // yaw rotates +z toward +x: tangent = (cos, -sin) = (rz, -rx)/r
    vx += (rz / r) * vt; vz += (-rx / r) * vt;
    vy += Math.abs(vt) * 0.12;
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      const e = (r - ring.r) / ring.w;
      if (e > -3 && e < 3) {
        const p = ring.a * Math.exp(-e * e);
        vx += (rx / r) * p; vz += (rz / r) * p; vy += p * 0.35;
      }
    }
    out[0] = vx; out[1] = vy; out[2] = vz;
    return out;
  }
}

export const WIND_GLSL = /* glsl */ `
uniform float uWTime;
uniform vec4 uWDir;     // dir.xz, base, gust
uniform vec4 uWPrin;    // x, z, omega, life
uniform vec3 uWRings[${MAX_RINGS}];
float windGust(vec2 p){
  float a = dot(p, uWDir.xy), b = dot(p, vec2(-uWDir.y, uWDir.x));
  float g = 0.55 * sin(0.33 * a - 1.05 * uWTime) + 0.35 * sin(0.83 * a - 2.2 * uWTime + 1.7 + 0.3 * b) + 0.3 * sin(0.47 * b + 0.55 * uWTime + 0.6);
  return max(0.0, 0.25 + g);
}
vec3 windAt(vec3 p){
  float s = uWDir.z + uWDir.w * windGust(p.xz);
  vec3 v = vec3(uWDir.x * s, 0.12 * s * sin(0.7 * p.x + 0.9 * p.z + uWTime * 1.3), uWDir.y * s);
  vec2 rv = p.xz - uWPrin.xy;
  float r = length(rv) + 1e-4;
  float hf = max(0.0, 1.0 - max(0.0, p.y - 1.2) / 2.5);
  float vt = uWPrin.z * (r < 0.9 ? r : 0.81 / r) * 0.75 * hf;
  v.xz += vec2(rv.y, -rv.x) / r * vt;
  v.y += abs(vt) * 0.12;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    float e = (r - uWRings[i].x) / uWRings[i].z;
    float pz = uWRings[i].y * exp(-e * e);
    v.xz += rv / r * pz; v.y += pz * 0.35;
  }
  return v;
}`;

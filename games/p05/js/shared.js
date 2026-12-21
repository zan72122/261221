// Uniforms and GLSL chunks shared by every "living" material in the hall.
import * as THREE from 'three';
import { makeRng } from './util.js';

export const NPULSE = 12;      // gold light pulses alive at once
export const CLOCK_W = 1024;   // growth-clock texture width
export const CLOCK_H = 4;

// Floor field covers the whole hall floor: R = root lift (0..0.5 m), G = life (0..4), B = spare
export const FLOOR = { x0: -7.2, z0: -30.2, w: 14.4, d: 36.4, nx: 128, nz: 320 };

// ---- tiling 3D noise (RGBA = four independent smooth fields) --------------------------------------
const noiseF = new Float32Array(64 * 64 * 64 * 4);
function makeNoise3(size = 64) {
  const n = size * size * size;
  const rng = makeRng(20261221);
  const data = new Uint8Array(n * 4);
  const tmp = new Float32Array(n), out = new Float32Array(n);
  const idx = (x, y, z) => ((z & (size - 1)) * size + (y & (size - 1))) * size + (x & (size - 1));
  for (let c = 0; c < 4; c++) {
    for (let i = 0; i < n; i++) tmp[i] = rng();
    // one wrap-around tent blur pass per axis: softens the lattice look of raw value noise
    let lo = 1e9, hi = -1e9;
    for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let s = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const w = (dx ? 0.2 : 0.6) * (dy ? 0.2 : 0.6) * (dz ? 0.2 : 0.6);
        s += w * tmp[idx(x + dx, y + dy, z + dz)];
      }
      out[idx(x, y, z)] = s; if (s < lo) lo = s; if (s > hi) hi = s;
    }
    const k = 255 / (hi - lo);
    for (let i = 0; i < n; i++) { data[i * 4 + c] = Math.round((out[i] - lo) * k); noiseF[i * 4 + c] = (out[i] - lo) / (hi - lo); }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true; tex.unpackAlignment = 1; tex.needsUpdate = true;
  return tex;
}

// Where half-float textures can be mip-mapped, use a 16-bit copy: contour lines drawn from the stretched noise
// (bark furrows, cracks) show stair-steps when the lookups are filtered at 8 bits.
export function upgradeNoise(renderer) {
  const gl = renderer.getContext();
  if (!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'))) return false;
  const h = new Uint16Array(noiseF.length);
  for (let i = 0; i < h.length; i++) h[i] = THREE.DataUtils.toHalfFloat(noiseF[i]);
  const tex = new THREE.Data3DTexture(h, 64, 64, 64);
  tex.format = THREE.RGBAFormat; tex.type = THREE.HalfFloatType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true; tex.unpackAlignment = 1; tex.needsUpdate = true;
  while (gl.getError() !== gl.NO_ERROR) { /* clear */ }
  renderer.initTexture(tex);
  if (gl.getError() !== gl.NO_ERROR) { tex.dispose(); return false; }     // keep the 8-bit one
  U.uNoise3.value.dispose(); U.uNoise3.value = tex;
  return true;
}

// ---- growth clocks: one float per "bud" (twig, root, limb...) ---------------------------------------
export const clockData = new Float32Array(CLOCK_W * CLOCK_H).fill(-1);
const clockTex = new THREE.DataTexture(clockData, CLOCK_W, CLOCK_H, THREE.RedFormat, THREE.FloatType);
clockTex.minFilter = clockTex.magFilter = THREE.NearestFilter; clockTex.needsUpdate = true;
let clockNext = 0;
export function allocClock() { if (clockNext >= clockData.length) throw new Error('out of growth clocks'); clockData[clockNext] = -1; return clockNext++; }
export function clockCount() { return clockNext; }
export function flushClocks() { clockTex.needsUpdate = true; }

// ---- floor field ------------------------------------------------------------------------------------
export const floorBytes = new Uint8Array(FLOOR.nx * FLOOR.nz * 4);
const floorTex = new THREE.DataTexture(floorBytes, FLOOR.nx, FLOOR.nz, THREE.RGBAFormat, THREE.UnsignedByteType);
floorTex.minFilter = floorTex.magFilter = THREE.LinearFilter; floorTex.wrapS = floorTex.wrapT = THREE.ClampToEdgeWrapping; floorTex.needsUpdate = true;
export function flushFloor() { floorTex.needsUpdate = true; }

const pulses = []; for (let i = 0; i < NPULSE; i++) pulses.push(new THREE.Vector4(0, -100, 0, -100));

export const U = {
  uTime: { value: 0 },
  uNoise3: { value: makeNoise3(64) },
  uPulse: { value: pulses },
  uClockTex: { value: clockTex },
  uFloorTex: { value: floorTex },
  uFloorRect: { value: new THREE.Vector4(FLOOR.x0, FLOOR.z0, 1 / FLOOR.w, 1 / FLOOR.d) },
  uWind: { value: new THREE.Vector3(0.6, 0, 0.25) },   // direction * strength
  uForest: { value: 0 },                                 // 0 = banquet hall, 1 = forest (drives ambient tints)
  uSunDir: { value: new THREE.Vector3(0.6, 0.7, 0.3).normalize() },  // towards the sun
};
export function bindShared(shader, names) {
  for (const n of names) shader.uniforms[n] = U[n];
}

export const GLSL_NOISE = /* glsl */`
uniform highp sampler3D uNoise3;
uniform float uTime;
float n3(vec3 p){ return texture(uNoise3, p * 0.015625).r; }
vec4 n3v(vec3 p){ return texture(uNoise3, p * 0.015625); }
`;

export const GLSL_CLOCK = /* glsl */`
uniform highp sampler2D uClockTex;
float growClock(float idx){ int i = int(idx + 0.5); return texelFetch(uClockTex, ivec2(i & ${CLOCK_W - 1}, i >> ${Math.log2(CLOCK_W)}), 0).r; }
`;

export const GLSL_FLOOR = /* glsl */`
uniform sampler2D uFloorTex;
uniform vec4 uFloorRect;
vec4 floorField(vec2 xz){ return texture(uFloorTex, (xz - uFloorRect.xy) * uFloorRect.zw); }   // r: lift*2 (m), g: life/4
float floorLift(vec2 xz){ return floorField(xz).r * 0.5; }
float floorLife(vec2 xz){ return floorField(xz).g * 4.0; }
`;

// Wind sway shared by twigs, leaves and blossoms: displacement (world) of a point whose "flex" is given in metres.
export const GLSL_WIND = /* glsl */`
uniform vec3 uWind;
vec3 windSway(vec3 c, float flex){
  float t = uTime;
  float g1 = n3(vec3(c.x * 0.21 - t * 0.17, c.y * 0.15, c.z * 0.21 - t * 0.11)) - 0.5;
  float g2 = n3(vec3(c.z * 0.9 + t * 0.6, c.x * 0.9, c.y * 0.9 - t * 0.45)) - 0.5;
  vec3 w = uWind * (0.55 + 1.9 * g1) + vec3(g2, 0.3 * g2, -g2) * 0.45 * length(uWind);
  return w * flex;
}
`;

// Gold light pulses that run through wood.  dist is an anisotropic metric: along-grain counts 0.4x.
export const GLSL_PULSE = /* glsl */`
uniform vec4 uPulse[${NPULSE}];
float goldPulse(vec3 P, vec3 G){
  float gold = 0.0;
  for (int i = 0; i < ${NPULSE}; i++){
    vec4 pu = uPulse[i];
    float age = uTime - pu.w;
    if (age < 0.0 || age > 3.2) continue;
    vec3 d = P - pu.xyz;
    float al = dot(d, G);
    float ac2 = max(dot(d, d) - al * al, 0.0);
    float dist = sqrt(al * al * 0.16 + ac2);
    float R = age * 0.5;
    float x = (dist - R) * 13.0;
    float front = exp(-x * x);
    float trail = smoothstep(R, R - 0.22, dist);
    float fade = exp(-age * 1.25) * smoothstep(0.85, 0.25, dist) * step(0.0, age) * step(age, 3.2);
    gold += (front * 1.5 + trail * 0.07) * fade;
  }
  return gold;
}
`;
export const PULSE_SPEED = 0.5, PULSE_ANISO = 0.4, PULSE_RMAX = 0.85, PULSE_LIFE = 3.2;

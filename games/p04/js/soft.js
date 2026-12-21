// "Kachi-kochi" (frozen, cheap plastic toy) <-> "yawaraka" (soft, alive) look shared by the world.
// One monotonic uniform uSoftR (radius reached by the soft wind) drives everything.
import * as THREE from '../lib/three.module.min.js';
import { patchMaterial } from './materials.js';

export const softU = {
  uSoftR: { value: 0 },                               // softened radius (m)
  uRingR: { value: -10 }, uRingA: { value: 0 },       // active ring front + strength
  uMood: { value: 0 },                                // 0 frozen world .. 1 whole plaza alive
  uDusk: { value: 0 },                                // evening glow for windows / lanterns
};

export const SOFT_GLSL = /* glsl */ `
uniform float uSoftR, uRingR, uRingA, uMood, uDusk;
float softHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float softNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(softHash(i), softHash(i + vec2(1, 0)), f.x), mix(softHash(i + vec2(0, 1)), softHash(i + vec2(1, 1)), f.x), f.y); }
// organic boundary: the soft region creeps outward like a stain
float softEdge(vec2 xz){ return length(xz) + (softNoise(xz * 0.4) - 0.5) * 1.5 + (softNoise(xz * 1.7) - 0.5) * 0.4 - uSoftR; }
float softAt(vec2 xz){ return smoothstep(0.3, -0.3, softEdge(xz)); }
// plastic toy version of a colour
vec3 frozenTone(vec3 c){ float l = dot(c, vec3(0.3, 0.55, 0.15)); vec3 g = mix(vec3(l), c, 0.22); return g * vec3(0.64, 0.73, 0.9) * 0.86 + vec3(0.06, 0.07, 0.1); }
`;

// Patch a standard/physical material so it shows the frozen look outside the soft radius.
// mode: 'world' (per-fragment by world position) or 'object' (uniform uSoftObj supplied in opts.uniforms)
export function softMaterial(mat, opts = {}) {
  const obj = opts.mode === 'object';
  const baseRough = mat.roughness;
  return patchMaterial(mat, {
    key: (opts.key || 'soft') + (obj ? 'O' : 'W') + baseRough.toFixed(2),
    ao: opts.ao,
    uniforms: { ...softU, ...(opts.uniforms || {}) },
    vertPars: opts.vertPars, vert: opts.vert,
    fragPars: SOFT_GLSL + (obj ? '\nuniform float uSoftObj;' : '') + (opts.fragPars || ''),
    color: `
      float sf = ${obj ? 'uSoftObj' : 'softAt(vWorldPos.xz)'};
      ${opts.color || ''}
      diffuseColor.rgb = mix(frozenTone(diffuseColor.rgb), diffuseColor.rgb, sf);
      if (pmRough < 0.0) pmRough = ${baseRough.toFixed(3)};
      pmRough = mix(0.2, pmRough, sf);
      if (pmMetal < 0.0) pmMetal = 0.0;
      pmMetal *= sf;
      pmEmissive *= sf;
    `,
    normal: `
      { // frozen things are faceted: posterise the normal in world space
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        vec3 qn = normalize(floor(wn * 2.2 + 0.5) + wn * 0.35);
        normal = normalize(mix(transformDirection(qn, viewMatrix), normal, sf));
      }
      ${opts.normal || ''}`,
  });
}

// CPU mirror of softEdge() for objects that switch as a whole
function hash(x, y) { let px = (x * 123.34) % 1, py = (y * 456.21) % 1; if (px < 0) px += 1; if (py < 0) py += 1; const d = px * (px + 45.32) + py * (py + 45.32); px += d; py += d; const r = (px * py) % 1; return r < 0 ? r + 1 : r; }
export function isSoft(x, z, softR, margin = 0) { return Math.hypot(x, z) + margin < softR; }

// p06 core: shared uniforms, GLSL library, material factory, custom shadow system.
// All lighting is done by our own shaders (world space). three.js is used for scene graph,
// skinning, instancing and GL state only.
import * as THREE from '../lib/three.module.min.js';
export { THREE };

export const NUM_ORB = 3;      // the draggable light can split into up to 3 sub-lights
export const NC = 6;           // candle / fill point lights (no shadows)

// sRGB hex -> linear THREE.Vector3 (for shader uniforms)
export function lin(hex, mul = 1) {
  const c = new THREE.Color(hex); // three converts sRGB hex to linear working space
  return new THREE.Vector3(c.r * mul, c.g * mul, c.b * mul);
}
export function linArr(hex, mul = 1) { const v = lin(hex, mul); return [v.x, v.y, v.z]; }

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------------------------------------
// Global uniforms (shared by reference by every material)
// ---------------------------------------------------------------------------------------------
export const G = {
  uTime: { value: 0 },
  uOrbPos: { value: [v3(0, 1.2, 2), v3(), v3()] },
  uOrbCol: { value: [v3(1, 0.9, 0.7), v3(), v3()] },
  uOrbVP: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] },
  uOrbA: { value: [new THREE.Vector4(0.1, 30, 0.006, 1 / 2048), new THREE.Vector4(0.1, 30, 0.006, 1 / 2048), new THREE.Vector4(0.1, 30, 0.006, 1 / 2048)] },
  uOrbB: { value: [new THREE.Vector4(0.3, 0.3, 0, 0), new THREE.Vector4(0.3, 0.3, 0, 0), new THREE.Vector4(0.3, 0.3, 0, 0)] },
  uOrbDepth0: { value: null }, uOrbDepth1: { value: null }, uOrbDepth2: { value: null },
  uOrbTrans0: { value: null }, uOrbTrans1: { value: null }, uOrbTrans2: { value: null },
  uOrbCount: { value: 1 },
  uShadowDark: { value: 1.0 },
  uOrbFall: { value: 0.15 },          // orb radiance = colour / (d^2 + uOrbFall): larger = flatter falloff
  uMoonDir: { value: v3(-0.5, 0.75, 0.2).normalize() },   // direction TOWARDS the moon
  uMoonCol: { value: lin(0x8fb4ff, 0.0) },
  uMoonVP: { value: new THREE.Matrix4() },
  uMoonDepth: { value: null },
  uMoonWinC: { value: v3(-5, 4, -2) },   // window centre (world)
  uMoonWinU: { value: v3(0, 0, 1) },     // window plane horizontal axis (unit)
  uMoonWinN: { value: v3(1, 0, 0) },     // window plane normal (unit, pointing into the room)
  uMoonWinS: { value: new THREE.Vector4(0.8, 1.6, 0.0, 0.0) }, // half width, half height of rectangular part (arch on top)
  uCandlePos: { value: Array.from({ length: NC }, () => v3(0, -50, 0)) },
  uCandleCol: { value: Array.from({ length: NC }, () => v3(0, 0, 0)) },
  uAmbSky: { value: lin(0x232a4d, 0.55) },
  uAmbGround: { value: lin(0x3a2418, 0.35) },
  uFogCol: { value: lin(0x0b0d1e, 1) },
  uFogDen: { value: 0.012 },
  uCurNF: { value: new THREE.Vector4(0.1, 30, 0, 0) },  // near/far of the shadow camera currently being rendered
  uShadowPass: { value: 0 },             // 1 while rendering an orb shadow map (materials may react)
};

// ---------------------------------------------------------------------------------------------
// GLSL library
// ---------------------------------------------------------------------------------------------
export const GLSL_NOISE = /* glsl */`
float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash31(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec3 hash33(vec3 p3){ p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
float vnoise2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y); }
float vnoise3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm2(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * vnoise2(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float fbm3(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * vnoise3(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float ign(vec2 fc){ return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715)))); }
`;

const GLSL_LIGHT_PARS = /* glsl */`
uniform float uTime;
uniform vec3 uOrbPos[${NUM_ORB}];
uniform vec3 uOrbCol[${NUM_ORB}];
uniform mat4 uOrbVP[${NUM_ORB}];
uniform vec4 uOrbA[${NUM_ORB}];
uniform vec4 uOrbB[${NUM_ORB}];
uniform sampler2D uOrbDepth0; uniform sampler2D uOrbDepth1; uniform sampler2D uOrbDepth2;
uniform sampler2D uOrbTrans0; uniform sampler2D uOrbTrans1; uniform sampler2D uOrbTrans2;
uniform int uOrbCount;
uniform float uShadowDark; uniform float uOrbFall;
uniform vec3 uMoonDir; uniform vec3 uMoonCol; uniform mat4 uMoonVP; uniform sampler2D uMoonDepth;
uniform vec3 uMoonWinC; uniform vec3 uMoonWinU; uniform vec3 uMoonWinN; uniform vec4 uMoonWinS;
uniform vec3 uCandlePos[${NC}];
uniform vec3 uCandleCol[${NC}];
uniform vec3 uAmbSky; uniform vec3 uAmbGround;
uniform vec3 uFogCol; uniform float uFogDen;

struct Surf {
  vec3 albedo;    // linear base colour
  vec3 N;         // shading normal (world)
  vec3 Ng;        // geometric normal (world) used for shadow offset
  vec3 T;         // tangent (world) for anisotropic materials
  float rough;    // 0..1
  float metal;    // 0..1
  float spec;     // specular scale
  vec3 emissive;  // added as is
  float ao;       // ambient occlusion 0..1
  float alpha;    // output alpha (alpha-to-coverage / blending)
  vec3 sheen;     // grazing-angle sheen colour (velvet, tulle, peach fuzz)
  float wrap;     // diffuse wrap 0..1 (soft cloth / skin)
  vec3 trans;     // thin-surface back-light transmission colour
  vec4 x;         // material specific
};
`;

const GLSL_SHADOW = /* glsl */`
float linZ(float d, float n, float f){ return n * f / (f - d * (f - n)); }
vec2 vogel(int k, float n, float phi){ float r = sqrt((float(k) + 0.5) / n); float th = float(k) * 2.39996323 + phi * 6.2831853; return vec2(cos(th), sin(th)) * r; }
${[0, 1, 2].map((i) => /* glsl */`
vec3 orbShadow${i}(vec3 wp, vec3 N, float rnd){
  vec4 A = uOrbA[${i}]; vec2 S = uOrbB[${i}].xy;
  vec4 c = uOrbVP[${i}] * vec4(wp + N * 0.010, 1.0);
  if (c.w < A.x) return vec3(1.0);
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  vec2 e = min(uv, 1.0 - uv);
  float em = min(e.x, e.y);
  if (em <= 0.0) return vec3(1.0);
  float zr = c.w;
  float bias = 0.010 + zr * 0.0012;
  float vis = 1.0;
  vec2 pr = vec2(A.w * 1.2);
#if SHQ >= 2
  float sr = A.z * max(zr - 0.4, 0.0) / (zr * 0.4);
  vec2 rs = clamp(sr * S, vec2(A.w * 2.5), vec2(0.03));
  float zsum = 0.0; float nb = 0.0;
  for (int k = 0; k < 8; k++) {
    float zb = linZ(texture2D(uOrbDepth${i}, uv + vogel(k, 8.0, rnd) * rs).r, A.x, A.y);
    if (zb < zr - bias) { zsum += zb; nb += 1.0; }
  }
  if (nb > 0.5) {
    float za = zsum / nb;
    float pen = A.z * (zr - za) / (zr * za);
    pr = clamp(pen * S, vec2(A.w * 1.2), vec2(0.02));
    float s = 0.0;
    for (int k = 0; k < 12; k++) {
      float zb = linZ(texture2D(uOrbDepth${i}, uv + vogel(k, 12.0, rnd + 0.37) * pr).r, A.x, A.y);
      s += step(zr - bias, zb);
    }
    vis = s / 12.0;
  }
#else
  float s = 0.0;
  for (int k = 0; k < 8; k++) {
    float zb = linZ(texture2D(uOrbDepth${i}, uv + vogel(k, 8.0, rnd) * A.w * 3.2).r, A.x, A.y);
    s += step(zr - bias - 0.012, zb);
  }
  vis = s / 8.0;
#endif
  // coloured transmittance of thin translucent casters (tulle, gems, glass)
  vec3 tr = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    vec4 t = texture2D(uOrbTrans${i}, uv + vogel(k, 4.0, rnd + 0.11) * pr);
    tr += (zr > t.a * A.y + 0.035) ? t.rgb : vec3(1.0);
  }
  tr *= 0.25;
  vec3 res = vis * tr;
  res = mix(vec3(1.0), res, uShadowDark * smoothstep(0.0, 0.03, em));
  return res;
}`).join('\n')}

float moonShadow(vec3 wp, vec3 N, float rnd){
  vec4 c = uMoonVP * vec4(wp + N * 0.012, 1.0);
  vec3 q = c.xyz * 0.5 + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  float s = 0.0;
  for (int k = 0; k < 6; k++) {
    float zb = texture2D(uMoonDepth, q.xy + vogel(k, 6.0, rnd) * 0.004).r;
    s += step(q.z - 0.004, zb);
  }
  return s / 6.0;
}
// arched, mullioned window "gobo": how much moonlight reaches wp through the window
float moonGobo(vec3 wp){
  float dn = dot(uMoonDir, uMoonWinN);
  // uMoonDir points to the moon which is outside, behind the window: dn < 0
  if (dn > -0.05) return 0.0;
  float t = dot(uMoonWinC - wp, uMoonWinN) / dn;
  if (t < 0.0) return 0.0;
  vec3 h = wp + uMoonDir * t - uMoonWinC;
  float u = dot(h, uMoonWinU);
  float v = h.y;
  float hw = uMoonWinS.x, hh = uMoonWinS.y;
  float soft = 0.02 + t * 0.012;
  // rectangle + semicircular arch
  float dRect = max(abs(u) - hw, abs(v) - hh);
  float dArch = length(vec2(u, max(v - hh, 0.0))) - hw;
  float d = (v > hh) ? dArch : max(abs(u) - hw, -v - hh);
  float inside = 1.0 - smoothstep(-soft, soft, d);
  // mullions: one vertical, three horizontal bars, plus radial bars in the arch
  float bw = 0.035;
  float bars = smoothstep(bw - soft, bw + soft, abs(u));
  float vv = (v + hh) / (2.0 * hh) * 4.0;
  float fb = abs(fract(vv + 0.5) - 0.5) * (2.0 * hh) / 4.0;
  if (v < hh) bars *= smoothstep(bw - soft, bw + soft, fb);
  else { float ang = atan(v - hh, u); float fa = abs(fract(ang / 3.14159265 * 4.0 + 0.5) - 0.5) * 3.14159265 / 4.0 * length(vec2(u, v - hh)); bars *= smoothstep(bw - soft, bw + soft, fa); bars *= smoothstep(bw - soft, bw + soft, abs(length(vec2(u, v - hh)) - hw * 0.45)); }
  return inside * bars;
}
`;

// Procedural environment for reflections: a dark hall with warm candle glow low and at the sides, cool window light from the left
const GLSL_ENV = /* glsl */`
vec3 envRefl(vec3 R, float rough){
  float up = R.y;
  vec3 c = mix(uAmbGround * 1.2, uAmbSky * 1.1, smoothstep(-0.6, 0.7, up));
  float sharp = mix(26.0, 3.0, rough);
  // warm candle clusters left & right, low
  vec3 d1 = normalize(vec3(0.82, 0.12, -0.55)); vec3 d2 = normalize(vec3(-0.82, 0.12, -0.55));
  vec3 warm = vec3(1.0, 0.62, 0.28);
  c += warm * (pow(max(dot(R, d1), 0.0), sharp) + pow(max(dot(R, d2), 0.0), sharp)) * mix(1.6, 0.35, rough);
  // audience side: soft warm-rose footlight band
  c += vec3(0.9, 0.55, 0.5) * pow(max(dot(R, normalize(vec3(0.0, -0.25, 1.0))), 0.0), mix(8.0, 2.0, rough)) * 0.35;
  // cool moon window, upper left
  c += vec3(0.45, 0.6, 1.0) * pow(max(dot(R, normalize(vec3(-0.75, 0.6, -0.1))), 0.0), mix(40.0, 4.0, rough)) * mix(1.4, 0.3, rough);
  // horizontal banding so polished metal reads as metal
  c *= 0.75 + 0.5 * smoothstep(-0.2, 0.2, sin(up * 9.0 + R.x * 2.0)) * (1.0 - rough);
  return c;
}
`;

// Default BRDF: GGX specular + (wrapped) Lambert + sheen + thin transmission. Scaled by PI (rad=1 -> white card = 1).
export const GLSL_BRDF_STD = /* glsl */`
vec3 evalLight(Surf s, vec3 L, vec3 V, vec3 rad){
  float nlr = dot(s.N, L);
  float nl = clamp((nlr + s.wrap) / (1.0 + s.wrap), 0.0, 1.0);
  vec3 outc = vec3(0.0);
  vec3 diff = s.albedo * (1.0 - s.metal);
  outc += diff * nl;
  // thin back-light transmission (cloth, tulle)
  outc += s.trans * clamp(-nlr * 0.7 + 0.3, 0.0, 1.0) * (1.0 - nl);
  if (nlr > 0.0) {
    vec3 H = normalize(L + V);
    float nh = max(dot(s.N, H), 0.0), nv = max(dot(s.N, V), 1e-3), vh = max(dot(V, H), 0.0);
    float a = max(s.rough * s.rough, 0.004); float a2 = a * a;
    float d = nh * nh * (a2 - 1.0) + 1.0;
    float D = a2 / (d * d);
    float k = (s.rough + 1.0); k = k * k * 0.125;
    float Vis = 0.25 / ((nv * (1.0 - k) + k) * (nlr * (1.0 - k) + k));
    vec3 F0 = mix(vec3(0.04), s.albedo, s.metal);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - vh, 5.0);
    outc += D * Vis * F * nlr * s.spec;
    outc += s.sheen * pow(1.0 - nv, 3.0) * nlr;
  }
  return outc * rad;
}
vec3 evalLightCheap(Surf s, vec3 L, vec3 V, vec3 rad){
  float nlr = dot(s.N, L);
  float nl = clamp((nlr + s.wrap) / (1.0 + s.wrap), 0.0, 1.0);
  vec3 outc = s.albedo * (1.0 - s.metal) * nl + s.trans * clamp(-nlr, 0.0, 1.0) * 0.5;
  if (nlr > 0.0) {
    vec3 H = normalize(L + V);
    float nh = max(dot(s.N, H), 0.0);
    float a = max(s.rough * s.rough, 0.02);
    float p = 2.0 / (a * a) - 2.0;
    vec3 F0 = mix(vec3(0.04), s.albedo, s.metal);
    outc += F0 * pow(nh, p) * (p + 2.0) * 0.125 * nlr * s.spec;
  }
  return outc * rad;
}
vec3 evalAmbient(Surf s, vec3 V){
  vec3 amb = mix(uAmbGround, uAmbSky, s.N.y * 0.5 + 0.5);
  vec3 c = s.albedo * (1.0 - s.metal) * amb * s.ao;
  vec3 R = reflect(-V, s.N);
  float nv = max(dot(s.N, V), 0.0);
  vec3 F0 = mix(vec3(0.04), s.albedo, s.metal);
  vec3 F = F0 + (max(vec3(1.0 - s.rough), F0) - F0) * pow(1.0 - nv, 5.0);
  c += envRefl(R, s.rough) * F * s.ao * s.spec;
  c += s.sheen * pow(1.0 - nv, 3.0) * amb * 1.5;
  return c;
}
`;

const GLSL_LIGHT_LOOP = /* glsl */`
vec3 lightAll(Surf s, vec3 wp, vec3 V){
  vec3 acc = vec3(0.0);
  float rnd = ign(gl_FragCoord.xy);
${[0, 1, 2].map((i) => /* glsl */`
  if (uOrbCount > ${i}) {
    vec3 Lv = uOrbPos[${i}] - wp; float d2 = dot(Lv, Lv); vec3 L = Lv * inversesqrt(d2);
    vec3 rad = uOrbCol[${i}] / (d2 + uOrbFall);
#if SHQ > 0
    rad *= max(orbShadow${i}(wp, s.Ng * (dot(s.Ng, L) < 0.0 ? -1.0 : 1.0), rnd), vec3(SH_FLOOR));
#endif
    acc += evalLight(s, L, V, rad);
  }`).join('\n')}
  {
    float g = moonGobo(wp);
    if (g > 0.001) {
      vec3 rad = uMoonCol * g;
#if SHQ > 0
      rad *= moonShadow(wp, s.Ng * (dot(s.Ng, uMoonDir) < 0.0 ? -1.0 : 1.0), rnd);
#endif
      acc += evalLight(s, uMoonDir, V, rad);
    }
  }
  for (int i = 0; i < ${NC}; i++) {
    vec3 Lv = uCandlePos[i] - wp; float d2 = dot(Lv, Lv);
    vec3 rad = uCandleCol[i] / (d2 + 0.3);
    acc += evalLightCheap(s, Lv * inversesqrt(d2), V, rad);
  }
  acc += evalAmbient(s, V);
  acc += s.emissive;
  return acc;
}
`;

const VERT_TEMPLATE = (o) => /* glsl */`
#include <common>
#include <skinning_pars_vertex>
uniform float uTime;
varying vec3 vWP; varying vec3 vWN; varying vec3 vOP; varying vec2 vUv;
${o.vertPars || ''}
void main(){
  vec3 objectNormal = normal;
  vec3 transformed = position;
  vUv = uv;
  ${o.vertMain || ''}
  vOP = transformed;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  ${o.vertPost || ''}
  vec4 wp4 = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wp4 = instanceMatrix * wp4;
    objectNormal = mat3(instanceMatrix) * objectNormal;
  #endif
  wp4 = modelMatrix * wp4;
  ${o.vertWorld || ''}
  vWP = wp4.xyz;
  vWN = normalize(mat3(modelMatrix) * objectNormal);
  gl_Position = projectionMatrix * viewMatrix * wp4;
}
`;

const FRAG_TEMPLATE = (o) => /* glsl */`
#include <common>
#define SHQ ${o.shq}
#define SH_FLOOR ${(o.shFloor || 0).toFixed(3)}
${GLSL_LIGHT_PARS}
varying vec3 vWP; varying vec3 vWN; varying vec3 vOP; varying vec2 vUv;
${GLSL_NOISE}
${GLSL_SHADOW}
${GLSL_ENV}
${o.fragPars || ''}
${o.brdf || GLSL_BRDF_STD}
${GLSL_LIGHT_LOOP}
void main(){
  Surf s;
  s.albedo = vec3(0.6); s.N = normalize(vWN); s.T = vec3(1.0, 0.0, 0.0);
  s.rough = 0.6; s.metal = 0.0; s.spec = 1.0; s.emissive = vec3(0.0); s.ao = 1.0; s.alpha = 1.0;
  s.sheen = vec3(0.0); s.wrap = 0.0; s.trans = vec3(0.0); s.x = vec4(0.0);
  #ifdef DOUBLE_SIDED
    if (!gl_FrontFacing) s.N = -s.N;
  #endif
  s.Ng = s.N;
  vec3 V = normalize(cameraPosition - vWP);
  { ${o.surface || ''} }
  vec3 col = lightAll(s, vWP, V);
  float fogD = length(cameraPosition - vWP);
  col = mix(col, uFogCol, 1.0 - exp(-fogD * uFogDen));
  ${o.fragPost || ''}
  gl_FragColor = vec4(col, s.alpha);
}
`;

// depth-only fragment for opaque shadow casters (optional alpha test snippet may 'discard')
const DEPTH_FRAG = (o) => /* glsl */`
#include <common>
uniform float uTime;
varying vec3 vWP; varying vec3 vWN; varying vec3 vOP; varying vec2 vUv;
${GLSL_NOISE}
${o.fragPars || ''}
void main(){
  ${o.depthTest || ''}
  gl_FragColor = vec4(1.0);
}
`;
// translucent shadow caster: rgb = transmittance (multiplied), a = linear depth / far (min-blended)
const TRANS_FRAG = (o) => /* glsl */`
#include <common>
uniform float uTime;
uniform vec4 uCurNF;
varying vec3 vWP; varying vec3 vWN; varying vec3 vOP; varying vec2 vUv;
${GLSL_NOISE}
${o.fragPars || ''}
void main(){
  vec3 T = vec3(0.7);
  ${o.transmit || ''}
  float z = uCurNF.x * uCurNF.y / (uCurNF.y - gl_FragCoord.z * (uCurNF.y - uCurNF.x));
  gl_FragColor = vec4(T, z / uCurNF.y);
}
`;

const SHARED_KEYS = Object.keys(G);

/**
 * makeMat(opts) -> THREE.ShaderMaterial with .userData.depthMat / .userData.transMat
 * opts:
 *  surface   GLSL statements filling `Surf s` (may read vWP,vWN,vOP,vUv,V,uTime; may discard)
 *  fragPars  GLSL declarations (uniforms / functions) for fragment stage
 *  vertPars, vertMain (object space, before skinning; edit `transformed`, `objectNormal`), vertPost (after skinning), vertWorld (edit wp4)
 *  uniforms  { name: {value} }
 *  brdf      GLSL defining evalLight / evalLightCheap / evalAmbient (defaults to standard)
 *  shq       shadow receive quality: 2 = soft PCSS (environment), 1 = cheap (characters), 0 = none
 *  cast      'opaque' (default) | 'trans' | 'none'
 *  depthTest GLSL statements for the depth pass (alpha test -> discard)
 *  transmit  GLSL statements for the transmittance pass (set vec3 T)
 *  side, transparent, alphaToCoverage, depthWrite, blending, defines, extra THREE material params via `params`
 */
export function makeMat(o = {}) {
  const uniforms = {};
  for (const k of SHARED_KEYS) uniforms[k] = G[k];
  Object.assign(uniforms, o.uniforms || {});
  const shq = o.shq === undefined ? 2 : o.shq;
  const vert = VERT_TEMPLATE(o);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vert,
    fragmentShader: FRAG_TEMPLATE({ ...o, shq }),
    side: o.side === undefined ? THREE.FrontSide : o.side,
    transparent: !!o.transparent,
    defines: { ...(o.defines || {}) },
    ...(o.params || {}),
  });
  if (o.alphaToCoverage) mat.alphaToCoverage = true;
  if (o.depthWrite !== undefined) mat.depthWrite = o.depthWrite;
  if (o.blending !== undefined) mat.blending = o.blending;
  mat.name = o.name || 'p06mat';
  const cast = o.cast || 'opaque';
  mat.userData.cast = cast;
  if (cast === 'opaque') {
    mat.userData.depthMat = new THREE.ShaderMaterial({
      uniforms, vertexShader: vert, fragmentShader: DEPTH_FRAG(o), side: THREE.DoubleSide, defines: { ...(o.defines || {}), SHADOW_PASS: 1 },
    });
    mat.userData.depthMat.colorWrite = false;
  } else if (cast === 'trans') {
    const tm = new THREE.ShaderMaterial({
      uniforms, vertexShader: vert, fragmentShader: TRANS_FRAG(o), side: THREE.DoubleSide, defines: { ...(o.defines || {}), SHADOW_PASS: 1 },
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      blendEquationAlpha: THREE.MinEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    });
    mat.userData.transMat = tm;
  }
  return mat;
}

// Simple unlit / emissive material (orb core, flames, sparkles). `surface` may set vec3 col, float alpha.
export function makeGlow(o = {}) {
  const uniforms = { uTime: G.uTime, ...(o.uniforms || {}) };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT_TEMPLATE(o),
    fragmentShader: /* glsl */`
#include <common>
uniform float uTime;
varying vec3 vWP; varying vec3 vWN; varying vec3 vOP; varying vec2 vUv;
${GLSL_NOISE}
${o.fragPars || ''}
void main(){
  vec3 col = vec3(1.0); float alpha = 1.0;
  vec3 V = normalize(cameraPosition - vWP); vec3 N = normalize(vWN);
  ${o.surface || ''}
  gl_FragColor = vec4(col, alpha);
}`,
    side: o.side === undefined ? THREE.FrontSide : o.side,
    transparent: !!o.transparent,
    depthWrite: o.depthWrite === undefined ? true : o.depthWrite,
    blending: o.blending === undefined ? THREE.NormalBlending : o.blending,
    defines: { ...(o.defines || {}) },
  });
  mat.userData.cast = 'none';
  mat.name = o.name || 'p06glow';
  return mat;
}

// ---------------------------------------------------------------------------------------------
// Shadow casting registry. Layers: 0 = main view, 1 = orb opaque casters, 2 = orb translucent casters, 3 = moon casters
// ---------------------------------------------------------------------------------------------
export const L_MAIN = 0, L_ORB = 1, L_ORBT = 2, L_MOON = 3;
const casters = new Set();

/** Register a mesh (with a makeMat material) as shadow caster. opts: {orb=true, moon=false, main=true} */
export function setCast(mesh, opts = {}) {
  const m = mesh.material;
  const cast = (m && m.userData && m.userData.cast) || 'none';
  const orb = opts.orb !== false, moon = !!opts.moon, main = opts.main !== false;
  mesh.layers.disableAll();
  if (main) mesh.layers.enable(L_MAIN);
  if (cast === 'opaque') { if (orb) mesh.layers.enable(L_ORB); if (moon) mesh.layers.enable(L_MOON); }
  if (cast === 'trans') { if (orb) mesh.layers.enable(L_ORBT); }
  if (cast !== 'none') casters.add(mesh);
  return mesh;
}
export function unCast(mesh) { casters.delete(mesh); mesh.layers.set(L_MAIN); }
/** Convenience: assign material and register (default: casts orb shadows). */
export function mk(geo, mat, opts) {
  let mesh;
  if (opts && opts.skinned) mesh = new THREE.SkinnedMesh(geo, mat); else mesh = new THREE.Mesh(geo, mat);
  setCast(mesh, opts || {});
  return mesh;
}

function swapIn(kind) {
  for (const m of casters) {
    const main = m.userData._mainMat || (m.userData._mainMat = m.material);
    const alt = kind === 'depth' ? main.userData.depthMat : main.userData.transMat;
    if (alt) m.material = alt;
  }
}
function swapOut() { for (const m of casters) if (m.userData._mainMat) m.material = m.userData._mainMat; }
/** If a registered mesh changes its material at runtime call this. */
export function refreshCast(mesh) { mesh.userData._mainMat = mesh.material; }

const _v = new THREE.Vector3(), _m = new THREE.Matrix4();

export class Shadows {
  constructor(renderer, scene, opts = {}) {
    this.renderer = renderer; this.scene = scene;
    const gl = renderer.getContext();
    const hf = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    this.halfFloat = hf;
    this.size0 = opts.size0 || 4096;   // main (merged) orb map
    this.sizeN = opts.sizeN || 2048;   // split sub-light maps
    this.orb = [];
    for (let i = 0; i < NUM_ORB; i++) {
      const size = i === 0 ? this.size0 : this.sizeN;
      const rt = new THREE.WebGLRenderTarget(size, size, {
        type: hf ? THREE.HalfFloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false, generateMipmaps: false,
      });
      rt.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      rt.depthTexture.minFilter = THREE.NearestFilter; rt.depthTexture.magFilter = THREE.NearestFilter;
      const cam = new THREE.PerspectiveCamera(90, 1, 0.12, 30);
      cam.matrixAutoUpdate = false;
      this.orb.push({ rt, cam, size });
      G['uOrbDepth' + i].value = rt.depthTexture;
      G['uOrbTrans' + i].value = rt.texture;
    }
    const ms = opts.moonSize || 1024;
    this.moonRT = new THREE.WebGLRenderTarget(ms, ms, { depthBuffer: true, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.moonRT.depthTexture = new THREE.DepthTexture(ms, ms, THREE.UnsignedIntType);
    this.moonCam = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.5, 30);
    G.uMoonDepth.value = this.moonRT.depthTexture;
    // receiver volume the orb shadow frustum tries to cover (back half of the stage)
    this.recvMin = new THREE.Vector3(-6.2, 0.0, -6.2);
    this.recvMax = new THREE.Vector3(6.2, 8.5, 0.6);
    this.maxTan = 1.9;
    this.lightRadius = 0.006;
    this.moonCenter = new THREE.Vector3(0, 0.8, 0);
    this.moonExtent = 3.2;
  }

  // Off-axis perspective fitted to the receiver volume as seen from light position p.
  fitOrb(i, p) {
    const o = this.orb[i]; const cam = o.cam;
    const tgt = _v.set(p.x * 0.35, 2.6, this.recvMin.z);
    cam.position.copy(p);
    cam.up.set(0, 1, 0);
    cam.lookAt(tgt);
    cam.updateMatrix(); cam.matrixWorld.copy(cam.matrix); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    let l = 1e9, r = -1e9, b = 1e9, t = -1e9;
    const mn = this.recvMin, mx = this.recvMax;
    const zmax = Math.min(mx.z, p.z - 0.7);
    for (let k = 0; k < 8; k++) {
      const x = (k & 1) ? mx.x : mn.x, y = (k & 2) ? mx.y : mn.y, z = (k & 4) ? zmax : mn.z;
      const q = new THREE.Vector3(x, y, z).applyMatrix4(cam.matrixWorldInverse);
      const d = Math.max(-q.z, 0.05);
      const px = q.x / d, py = q.y / d;
      l = Math.min(l, px); r = Math.max(r, px); b = Math.min(b, py); t = Math.max(t, py);
    }
    const mt = this.maxTan;
    l = Math.max(l, -mt); r = Math.min(r, mt); b = Math.max(b, -mt); t = Math.min(t, mt);
    const n = cam.near, f = cam.far;
    cam.projectionMatrix.makePerspective(l * n, r * n, t * n, b * n, n, f);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    G.uOrbVP.value[i].multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    G.uOrbA.value[i].set(n, f, this.lightRadius * (i === 0 && G.uOrbCount.value === 1 ? 1 : 1.6), 1 / o.size);
    G.uOrbB.value[i].set(1 / (r - l), 1 / (t - b), 0, 0);
  }

  renderOrb(i) {
    const r = this.renderer, o = this.orb[i];
    const prevRT = r.getRenderTarget();
    const prevAuto = r.autoClear;
    G.uCurNF.value.set(o.cam.near, o.cam.far, 0, 0);
    G.uShadowPass.value = 1;
    r.setRenderTarget(o.rt);
    r.setClearColor(0xffffff, 1);
    r.autoClear = true;
    swapIn('depth');
    o.cam.layers.set(L_ORB);
    r.render(this.scene, o.cam);
    swapOut();
    r.autoClear = false;
    swapIn('trans');
    o.cam.layers.set(L_ORBT);
    r.render(this.scene, o.cam);
    swapOut();
    r.autoClear = prevAuto;
    G.uShadowPass.value = 0;
    r.setRenderTarget(prevRT);
  }

  renderMoon() {
    const r = this.renderer, cam = this.moonCam;
    const d = G.uMoonDir.value;
    cam.position.copy(this.moonCenter).addScaledVector(d, 12);
    cam.up.set(0, 1, 0); cam.lookAt(this.moonCenter);
    const e = this.moonExtent;
    cam.left = -e; cam.right = e; cam.top = e; cam.bottom = -e; cam.near = 1; cam.far = 24;
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    G.uMoonVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const prevRT = r.getRenderTarget();
    r.setRenderTarget(this.moonRT);
    r.setClearColor(0xffffff, 1);
    const prevAuto = r.autoClear; r.autoClear = true;
    swapIn('depth');
    cam.layers.set(L_MOON);
    r.render(this.scene, cam);
    swapOut();
    r.autoClear = prevAuto;
    r.setRenderTarget(prevRT);
  }
}

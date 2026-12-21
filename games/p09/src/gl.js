// 描画の共通部品: three.js の読みこみ、全体で共有する uniform、GLSL の共通関数
import * as THREE from '../lib/three.module.js';
export { THREE };

// 全マテリアルが同じ参照を持つ（値を書きかえれば全部に効く）
export const G = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.2, 0.62, -0.76).normalize() },   // 面から太陽へ
  uSunCol: { value: new THREE.Color(3.3, 2.75, 2.0) },
  uKeyDir: { value: new THREE.Vector3(-0.35, 0.45, 0.82).normalize() },  // 顔を照らすやわらかい光
  uKeyCol: { value: new THREE.Color(0.95, 0.88, 0.82) },
  uAmbSky: { value: new THREE.Color(0.36, 0.42, 0.55) },
  uAmbGnd: { value: new THREE.Color(0.30, 0.22, 0.16) },
  uAmbWin: { value: new THREE.Color(0.30, 0.34, 0.42) },                 // 窓の方向（-Z）からの空の光
  uBouncePos: { value: new THREE.Vector3(0.0, 0.15, -0.2) },
  uBounceCol: { value: new THREE.Color(0.9, 0.62, 0.34) },
  uShadowMap: { value: null },
  uShadowMat: { value: new THREE.Matrix4() },
  uShadowOn: { value: 0 },
  uShadowTexel: { value: 1 / 2048 },
  uShadowRange: { value: 12 },   // 影の深さの範囲（m）: 深さの差を距離に直す
  uGloss: { value: 0 },          // とかした量の蓄積（0..1）
  uWind: { value: new THREE.Vector4(0, 0, 0, 0) }, // xyz: 風の向きと強さ, w: 突風の量
};

export const GLSL_COMMON = /* glsl */`
#define PI 3.14159265
#define saturate(x) clamp(x, 0.0, 1.0)
uniform float uTime;
uniform vec3 uSunDir, uSunCol, uKeyDir, uKeyCol, uAmbSky, uAmbGnd, uAmbWin, uBouncePos, uBounceCol;
uniform sampler2D uShadowMap; uniform mat4 uShadowMat; uniform float uShadowOn, uShadowTexel, uShadowRange, uGloss;
uniform vec4 uWind;
float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float hash31(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y); }
float vnoise3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm2(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * vnoise2(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// 環境光（半球＋窓の方向）
vec3 ambientLight(vec3 n){
  float up = n.y * 0.5 + 0.5;
  vec3 a = mix(uAmbGnd, uAmbSky, up * up * (3.0 - 2.0 * up));
  a += uAmbWin * pow(saturate(-n.z * 0.6 + 0.4), 2.0);
  return a;
}
#ifdef FRAG
// 影（やわらかい）。戻り値 1 = 光が当たる
float shadowDepthAt(vec2 uv){ return texture2D(uShadowMap, uv).r; }
float sunShadow(vec3 wp, vec3 n, float soft){
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMat * vec4(wp + n * 0.012, 1.0);
  vec3 p = sc.xyz / sc.w;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = 0.0016;
  float s = 0.0;
  float rot = hash21(gl_FragCoord.xy) * 6.2831;
  for (int i = 0; i < 9; i++){
    float a = rot + float(i) * 2.399963; float r = sqrt((float(i) + 0.5) / 9.0) * soft;
    vec2 o = vec2(cos(a), sin(a)) * r * uShadowTexel;
    s += step(p.z - bias, shadowDepthAt(p.xy + o));
  }
  return s / 9.0;
}
// 髪のための影: 光から見た手前の面からの「もぐった深さ」（m）の平均
float sunDepthIn(vec3 wp, float soft){
  if (uShadowOn < 0.5) return 0.0;
  vec4 sc = uShadowMat * vec4(wp, 1.0);
  vec3 p = sc.xyz / sc.w;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 0.0;
  float d = 0.0;
  float rot = hash21(gl_FragCoord.xy) * 6.2831;
  for (int i = 0; i < 8; i++){
    float a = rot + float(i) * 2.399963; float r = sqrt((float(i) + 0.5) / 8.0) * soft;
    vec2 o = vec2(cos(a), sin(a)) * r * uShadowTexel;
    d += max(p.z - shadowDepthAt(p.xy + o), 0.0);
  }
  return d / 8.0 * uShadowRange;
}
#endif
`;

// 共有 uniform つきの ShaderMaterial
export function makeMat(opts) {
  const { uniforms = {}, vertexShader, fragmentShader, ...rest } = opts;
  return new THREE.ShaderMaterial({ uniforms: { ...G, ...uniforms }, vertexShader, fragmentShader: '#define FRAG\n' + fragmentShader, ...rest });
}

export const smooth01 = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
export const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
export const lerp = (a, b, t) => a + (b - a) * t;
// 乱数（種つき）
export function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

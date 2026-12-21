// p07 灯台ひめと あらしの夜 — 共有の定数・ユニフォーム・GLSL 断片
// 座標系: Y 上、単位 m。灯室（東屋）の床の上面が y=0、レンズの軸が原点の真上。海は -Z 方向に広がる。
import * as THREE from '../lib/three.module.js';

export const L = {
  SEA_Y: -14.0,                              // 平均海面
  CLOUD_Y: 46.0,                             // 雲の底
  LENS: new THREE.Vector3(0, 2.55, 0),       // レンズ中心（光源）
  LENS_R: 0.50,                              // レンズ胴の半径
  LENS_H: 1.10,                              // レンズ胴の高さ (y 2.0 .. 3.1)
  PED_R: 0.13,                               // 台座の柱の半径（床 y=0 から y=2.0 まで）
  PED_BASE_R: 0.34,                          // 台座の足もとの半径（y=0..0.12）
  SPINDLE_R: 0.045,                          // レンズの芯（髪を巻く軸）の半径 (y 2.02..3.08)
  FLOOR_R: 3.3,                              // 床の半径
  PILLAR_R: 3.0,                             // 柱の中心の半径
  PRINCESS: new THREE.Vector3(-1.87, 0, -0.20), // 姫の立ち位置（足もと）
  PRINCESS_YAW: 0.337,                       // 姫の体の向き（+Z を 0 として +X 側へ回す。カメラの方を向く）
  PRINCESS_H: 1.52,                          // 姫の身長（頭のてっぺん）
  CAM: new THREE.Vector3(-1.25, 1.60, 1.55), // 海を探す時のカメラ位置（-Z を見る）
};

// すべてのマテリアルが「同じオブジェクト」を参照する共有ユニフォーム
export const U = {
  uTime: { value: 0 },
  // レンズ（髪の芯）の暖かい光。姫の顔の主光源。1.0 で姫の位置の照度がほぼ 1。
  uLensPos: { value: L.LENS.clone() },
  uLensGlow: { value: 0.22 },
  // 髪そのものの発光（昼にためた日光）。0.3〜1.0
  uHairGlow: { value: 0.45 },
  // 長押しでたまる量 0..1、点灯済みかどうか 0..1（なめらかに上がる）
  uCharge: { value: 0 },
  uLit: { value: 0 },
  // 月
  uMoonDir: { value: new THREE.Vector3(0.0853, 0.2079, -0.9744).normalize() }, // 月へ向かう方向（仰角 12°、正面やや右。沖の雲の裂け目から見える高さ）
  uMoonCol: { value: new THREE.Color(0.50, 0.66, 1.0) },
  uMoonLocal: { value: 0 },                  // 姫の位置に月光が届いている割合 0..1（CPU で計算）
  // 嵐の空の環境光
  uAmbSky: { value: new THREE.Color(0.050, 0.075, 0.115) },
  uAmbGround: { value: new THREE.Color(0.020, 0.028, 0.040) },
  // 遠い稲光（やわらかい）
  uFlash: { value: 0 },
  uFlashDir: { value: new THREE.Vector3(0.3, 0.6, -0.74).normalize() },
  // 風（世界座標の速度 m/s）と突風の強さ 0..1
  uWind: { value: new THREE.Vector3(5.5, 0, 1.6) },
  uGust: { value: 0.5 },
  // 全体の嵐の強さ 1→0
  uStorm: { value: 1 },
  // 光柱
  uBeamPos: { value: L.LENS.clone() },
  uBeamDir: { value: new THREE.Vector3(0, -0.2, -1).normalize() },
  uBeamCos: { value: Math.cos(3.4 * Math.PI / 180) },
  uBeamOn: { value: 0 },
  // 静まりマップ（光が通った跡）。世界 XZ → uv
  uCalm: { value: null },
  uCalmRect: { value: new THREE.Vector4(-260, -420, 1 / 520, 1 / 440) }, // x0, z0, 1/w, 1/h
  // 霧
  uFogCol: { value: new THREE.Color(0.030, 0.045, 0.070) },
  uFogDen: { value: 0.0046 },
};

// 姫まわり（近景）のライティングで使う宣言。姫側のシェーダはこれを先頭に入れて使う。
export const GLSL_LIGHT_DECL = /* glsl */`
uniform float uTime;
uniform vec3 uLensPos; uniform float uLensGlow; uniform float uHairGlow;
uniform float uCharge; uniform float uLit;
uniform vec3 uMoonDir; uniform vec3 uMoonCol; uniform float uMoonLocal;
uniform vec3 uAmbSky; uniform vec3 uAmbGround;
uniform float uFlash; uniform vec3 uFlashDir;
uniform vec3 uWind; uniform float uGust;
uniform float uStorm;
const vec3 LENS_COL = vec3(1.0, 0.74, 0.42);
// レンズ光の放射照度（p から見た方向 Lk も返す）
vec3 lensIrr(vec3 p, out vec3 Lk){
  vec3 d = uLensPos - p; float d2 = dot(d, d);
  Lk = d * inversesqrt(max(d2, 1e-4));
  return LENS_COL * uLensGlow * (5.8 / (1.0 + d2));
}
vec3 ambientIrr(vec3 n){
  return mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5);
}
`;

export function sharedUniforms(names) {
  const o = {};
  for (const n of names) { if (!U[n]) throw new Error('unknown shared uniform ' + n); o[n] = U[n]; }
  return o;
}
export const LIGHT_UNIFORM_NAMES = ['uTime', 'uLensPos', 'uLensGlow', 'uHairGlow', 'uCharge', 'uLit', 'uMoonDir', 'uMoonCol', 'uMoonLocal',
  'uAmbSky', 'uAmbGround', 'uFlash', 'uFlashDir', 'uWind', 'uGust', 'uStorm'];

export { THREE };

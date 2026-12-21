// p10 ふうっと灯る、シャボン玉のあかり便 — 共有の定数・ユニフォーム・GLSL 断片
// 座標系: Y 上、単位 m。塔のバルコニーの床の上面が y=0。カメラは塔の扉の前から -Z（王国の方）を見る。
// 太陽はカメラの右（+X 側、やや奥）の低い所にあり、姫の顔を正面右から照らす。
import * as THREE from '../lib/three.module.js';

export const L = {
  GROUND_Y: -16.0,                               // 王国の地面（塔の足もと）
  BAL_C: new THREE.Vector3(0.30, 0, 0.60),       // 手すりの円の中心
  BAL_R: 2.75,                                   // 手すりの中心線の半径
  TOWER_C: new THREE.Vector3(-4.05, 0, -2.54),   // 塔の中心（姫の背中側）
  TOWER_R: 3.0,
  PRINCESS: new THREE.Vector3(-0.85, 0, -1.00),  // 姫の立ち位置（足もと）
  PRINCESS_YAW: 1.12,                            // 姫の体の向き（+Z を 0 として +X 側へ）。右前（カメラの右）を向く
  CAM: new THREE.Vector3(0.45, 1.42, 0.60),      // ふだんのカメラ
  CAM_T: new THREE.Vector3(-0.65, 1.10, -1.50),  // ふだんの注視点
  SUN_AZ: 1.28,                                  // 太陽の方位（-Z から +X 側へ）
};

// すべてのマテリアルが同じオブジェクトを参照する共有ユニフォーム
export const U = {
  uTime: { value: 0 },
  // 旧名の互換（姫のシェーダの式をそのまま使うため）
  uLensPos: { value: new THREE.Vector3() },
  uLensGlow: { value: 0.0 },
  uHairGlow: { value: 0.0 },     // 髪の自発光（ほぼ使わない）
  uCharge: { value: 0 },
  uLit: { value: 0 },
  // 第二の平行光（夕方は空の寒色の回り込み、夜は月）
  uMoonDir: { value: new THREE.Vector3(-0.3, 0.6, 0.7).normalize() },
  uMoonCol: { value: new THREE.Color(0.35, 0.40, 0.62) },
  uMoonLocal: { value: 1 },
  // 環境光（上半球・下半球）
  uAmbSky: { value: new THREE.Color(0.10, 0.09, 0.13) },
  uAmbGround: { value: new THREE.Color(0.09, 0.06, 0.05) },
  // 割れた瞬間の閃き
  uFlash: { value: 0 },
  uFlashDir: { value: new THREE.Vector3(1, 0, 0) },
  uFlashCol: { value: new THREE.Color(1.0, 0.85, 0.55) },
  // 風（世界座標の速度 m/s）と突風 0..1
  uWind: { value: new THREE.Vector3(0.35, 0.0, -1.1) },
  uGust: { value: 0.3 },
  uStorm: { value: 0 },
  // 太陽（向きは太陽へ向かう単位ベクトル、色は強さこみ）
  uSunDir: { value: new THREE.Vector3(0.95, 0.10, -0.28).normalize() },
  uSunCol: { value: new THREE.Color(2.6, 1.55, 0.85) },
  // バルコニーのランタン（夜の顔の主光）
  uLampPos: { value: new THREE.Vector3(0.95, 2.05, 0.55) },
  uLampCol: { value: new THREE.Color(0, 0, 0) },
  // 近くの光る玉（点光源 4 つ: xyz + 半径の目安 / 色こみの強さ）
  uPL: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -100, 0, 0)) },
  uPLC: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 0, 0)) },
  // 夜の進み 0（夕日）→ 1（夜）
  uNight: { value: 0 },
};

export const GLSL_LIGHT_DECL = /* glsl */`
uniform float uTime;
uniform vec3 uLensPos; uniform float uLensGlow; uniform float uHairGlow;
uniform float uCharge; uniform float uLit;
uniform vec3 uMoonDir; uniform vec3 uMoonCol; uniform float uMoonLocal;
uniform vec3 uAmbSky; uniform vec3 uAmbGround;
uniform float uFlash; uniform vec3 uFlashDir; uniform vec3 uFlashCol;
uniform vec3 uWind; uniform float uGust;
uniform float uStorm;
uniform vec3 uSunDir; uniform vec3 uSunCol;
uniform vec3 uLampPos; uniform vec3 uLampCol;
uniform vec4 uPL[4]; uniform vec3 uPLC[4];
uniform float uNight;
// 主光（太陽＋ランタン）を 1 つの向きにまとめた放射照度。Lk は光の来る向き
vec3 lensIrr(vec3 p, out vec3 Lk){
  vec3 d = uLampPos - p; float d2 = dot(d, d);
  vec3 ld = d * inversesqrt(max(d2, 1e-4));
  vec3 lamp = uLampCol * (1.0 / (1.0 + d2 * 0.9));
  float ws = dot(uSunCol, vec3(0.3, 0.55, 0.15)) + 1e-4, wl = dot(lamp, vec3(0.3, 0.55, 0.15));
  Lk = normalize(uSunDir * ws + ld * wl);
  return uSunCol + lamp;
}
vec3 ambientIrr(vec3 n){
  return mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5);
}
// 近くの光る玉の照らし（回り込みつき）
vec3 bubbleIrr(vec3 p, vec3 n){
  vec3 s = vec3(0.0);
  for (int i = 0; i < 4; i++){
    vec3 d = uPL[i].xyz - p; float d2 = dot(d, d);
    float nl = clamp((dot(n, d * inversesqrt(d2 + 1e-5)) + 0.35) / 1.35, 0.0, 1.0);
    s += uPLC[i] * nl / (1.0 + d2 * 6.0);
  }
  return s;
}
`;

export function sharedUniforms(names) {
  const o = {};
  for (const n of names) { if (!U[n]) throw new Error('unknown shared uniform ' + n); o[n] = U[n]; }
  return o;
}
export const LIGHT_UNIFORM_NAMES = ['uTime', 'uLensPos', 'uLensGlow', 'uHairGlow', 'uCharge', 'uLit', 'uMoonDir', 'uMoonCol', 'uMoonLocal',
  'uAmbSky', 'uAmbGround', 'uFlash', 'uFlashDir', 'uFlashCol', 'uWind', 'uGust', 'uStorm', 'uSunDir', 'uSunCol', 'uLampPos', 'uLampCol', 'uPL', 'uPLC', 'uNight'];

export { THREE };

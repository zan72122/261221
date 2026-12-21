// 世界側（海・空・灯室・舟・雨）の共通 GLSL とユニフォーム
import * as THREE from '../lib/three.module.js';
import { U, L, GLSL_LIGHT_DECL, LIGHT_UNIFORM_NAMES } from './shared.js';

// 世界専用の追加ユニフォーム
export const W = {
  uNoise: { value: null },       // 2D ノイズ（R fbm, G 泡の網目, B 細かい fbm, A 乱数）
  uNoiseG: { value: null },      // さざ波の勾配（RG）
  uCalmB: { value: null },       // ぼかした静まりマップ（雲の裂け目・月光用）
  uMoonRay: { value: new THREE.Vector3(0.0462, 0.8480, -0.5279).normalize() }, // 裂け目から月光が降りてくる向き（絵としての光の筋。仰角 58°）
  uBeamBack: { value: 0.42 / Math.tan(3.4 * Math.PI / 180) }, // 円錐の頂点をレンズの後ろへ下げる量
  uBeamPow: { value: 15.0 },
  uRainAmt: { value: 1 },
  uWet: { value: 0 },            // 石の濡れの進み 0..1
  uLights: { value: [] },        // 点光源（舟のランタン・港）xyz + 強さ
  uLightCol: { value: [] },
};
export const NLIGHT = 8;
for (let i = 0; i < NLIGHT; i++) { W.uLights.value.push(new THREE.Vector4(0, -1000, 0, 0)); W.uLightCol.value.push(new THREE.Vector3(1, 0.7, 0.4)); }

export const WORLD_UNIFORM_NAMES = [...LIGHT_UNIFORM_NAMES, 'uBeamPos', 'uBeamDir', 'uBeamCos', 'uBeamOn', 'uCalm', 'uCalmRect', 'uFogCol', 'uFogDen'];
export function worldUniforms(extra = {}) {
  const o = {};
  for (const n of WORLD_UNIFORM_NAMES) o[n] = U[n];
  for (const k in W) o[k] = W[k];
  return Object.assign(o, extra);
}

export const GLSL_WORLD = GLSL_LIGHT_DECL + /* glsl */`
uniform vec3 uBeamPos; uniform vec3 uBeamDir; uniform float uBeamCos; uniform float uBeamOn;
uniform float uBeamBack; uniform float uBeamPow;
uniform sampler2D uCalm; uniform sampler2D uCalmB; uniform vec4 uCalmRect; uniform vec3 uMoonRay;
uniform vec3 uFogCol; uniform float uFogDen;
uniform sampler2D uNoise; uniform sampler2D uNoiseG;
uniform float uRainAmt; uniform float uWet;
uniform vec4 uLights[${NLIGHT}]; uniform vec3 uLightCol[${NLIGHT}];
const float SEA_Y = ${L.SEA_Y.toFixed(1)};
const float CLOUD_Y = ${L.CLOUD_Y.toFixed(1)};
const vec3 BEAM_COL = vec3(1.0, 0.86, 0.60);

float sat(float x){ return clamp(x, 0.0, 1.0); }
vec4 calmTex(vec2 xz){
  vec2 uv = (xz - uCalmRect.xy) * uCalmRect.zw;
  vec2 e = smoothstep(vec2(0.0), vec2(0.02), uv) * smoothstep(vec2(0.0), vec2(0.02), 1.0 - uv);
  return texture(uCalm, uv) * (e.x * e.y);
}
// 静まり 0..1（光が通った跡＋全体の晴れ）
float calmOf(vec4 c){ return sat(c.r + (1.0 - uStorm)); }
float calmAt(vec2 xz){ return calmOf(calmTex(xz)); }
float calmBlur(vec2 xz){
  vec2 uv = (xz - uCalmRect.xy) * uCalmRect.zw;
  vec2 e = smoothstep(vec2(0.0), vec2(0.03), uv) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - uv);
  return sat(texture(uCalmB, uv).r * (e.x * e.y) + (1.0 - uStorm));
}
float stormOf(float calm){ return 1.0 - smoothstep(0.05, 0.9, calm); }
// 月の光線に沿って海面まで下ろした点の静まり = その点に月光が届く割合
float moonVis(vec3 p){
  vec2 s = p.xz - uMoonRay.xz * ((p.y - SEA_Y) / uMoonRay.y);
  return smoothstep(0.15, 0.7, calmBlur(s));
}
// 雲の面の点 c が裂けている割合
float cloudOpenRaw(vec2 cxz){
  vec2 s = cxz - uMoonRay.xz * ((CLOUD_Y - SEA_Y) / uMoonRay.y);
  return calmBlur(s);
}
// 光柱の円錐。戻り値: 断面の明るさ 0..1、dist: レンズからの距離
float beamCone(vec3 p, out float dist){
  vec3 v0 = p - uBeamPos; dist = length(v0);
  float ax = dot(v0, uBeamDir);
  vec3 v = v0 + uBeamDir * uBeamBack;
  float c = dot(v, uBeamDir) * inversesqrt(max(dot(v, v), 1e-6));
  float t = (c - uBeamCos) / (1.0 - uBeamCos);
  return smoothstep(0.0, 0.42, t) * (0.50 + 0.50 * sat(t)) * step(0.0, ax);
}
float beamAtt(float d){ return uBeamPow / (1.0 + d * d * (1.0 / (48.0 * 48.0))); }
vec3 beamIrr(vec3 p){
  float d; float c = beamCone(p, d);
  return BEAM_COL * (c * beamAtt(d) * uBeamOn);
}
// 霧
vec3 fogColor(vec3 dir){
  vec3 c = uFogCol * (1.0 + uFlash * 2.2 * (0.5 + 0.5 * dot(dir, uFlashDir)));
  // 晴れるほど青みがかる
  c = mix(vec3(0.012, 0.026, 0.052), c, mix(0.35, 1.0, uStorm));
  return c;
}
float fogTrans(float d){ return exp(-d * uFogDen * mix(0.30, 1.0, uStorm)); }
vec3 applyFog(vec3 col, vec3 wpos){
  vec3 v = wpos - cameraPosition; float d = length(v);
  return mix(fogColor(v / max(d, 1e-3)), col, fogTrans(d));
}
// 空（反射・環境用の軽い版）。dir.y > 0
vec3 skyLow(vec3 dir, vec3 from){
  float t = (CLOUD_Y - from.y) / max(dir.y, 0.04);
  vec2 c = from.xz + dir.xz * t;
  float open = smoothstep(0.3, 0.85, cloudOpenRaw(c));
  float far = exp(-t * 0.0022);
  vec3 cloudC = uAmbSky * (1.15 + 0.5 * dir.y) + vec3(0.5, 0.62, 0.9) * uFlash * 0.5;
  float md = max(dot(dir, uMoonDir), 0.0);
  vec3 clearC = vec3(0.012, 0.030, 0.070) + uMoonCol * (pow(md, 60.0) * 0.9 + pow(md, 900.0) * 30.0);
  vec3 s = mix(cloudC, clearC, open);
  return mix(fogColor(dir), s, far);
}
// 遠い点光源（舟のランタン・港の灯り）の拡散的な寄与
vec3 pointLights(vec3 p, vec3 n){
  vec3 s = vec3(0.0);
  for(int i = 0; i < ${NLIGHT}; i++){
    vec3 d = uLights[i].xyz - p; float d2 = dot(d, d);
    float nl = max(dot(n, d * inversesqrt(d2 + 1e-4)), 0.0) * 0.7 + 0.3;
    s += uLightCol[i] * (uLights[i].w * nl / (1.0 + d2 * 0.02));
  }
  return s;
}
`;

export { THREE, U, L };

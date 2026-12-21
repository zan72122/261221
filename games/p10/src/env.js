// 空と時刻: 夕日 → 夕焼け → 宵 → 夜。空の式（GLSL_SKY）はドーム・玉の映りこみ・川の反射で共有する。
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';

const C = (r, g, b) => new THREE.Color(r, g, b);
// 空の追加ユニフォーム
export const SKY = {
  uSkyZen: { value: C(0.2, 0.3, 0.6) },
  uSkyHorS: { value: C(1, 0.7, 0.4) },
  uSkyHorA: { value: C(0.8, 0.6, 0.6) },
  uSkyBelt: { value: C(0.2, 0.1, 0.1) },
  uSkyGlow: { value: C(1, 0.6, 0.3) },
  uCloudLit: { value: C(1, 0.7, 0.5) },
  uCloudDark: { value: C(0.4, 0.3, 0.4) },
  uStars: { value: 0 },
  uSunTrue: { value: new THREE.Vector3(1, 0.1, -0.3).normalize() },  // 地平線の下も含む本当の太陽の向き
  uSunDisc: { value: 1 },
  uMoonSky: { value: new THREE.Vector3(0.62, 0.44, -0.65).normalize() },
  uMoonAmt: { value: 0 },
  uTownGlow: { value: 0 },                                          // 灯った窓の数による地平の明るみ
};
export const SKY_NAMES = Object.keys(SKY);

export const GLSL_SKY = /* glsl */`
uniform vec3 uSkyZen; uniform vec3 uSkyHorS; uniform vec3 uSkyHorA; uniform vec3 uSkyBelt; uniform vec3 uSkyGlow;
uniform vec3 uCloudLit; uniform vec3 uCloudDark; uniform float uStars; uniform vec3 uSunTrue; uniform float uSunDisc;
uniform vec3 uMoonSky; uniform float uMoonAmt; uniform float uTownGlow;
float skH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float skN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(skH(i), skH(i + vec2(1.0, 0.0)), f.x), mix(skH(i + vec2(0.0, 1.0)), skH(i + vec2(1.0, 1.0)), f.x), f.y); }
float skF(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * skN(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
float h31(vec3 p){ p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
// 雲の濃さ（空の高さ 1 の平面に投影した座標）
float cloudDen(vec2 q){
  vec2 w = q * vec2(0.55, 1.25) + vec2(uTime * 0.004, 0.0);
  float n = skF(w * 1.3 + 0.35 * vec2(skF(w * 0.7 + 3.0), skF(w * 0.6 + 7.0)));
  return smoothstep(0.50, 0.78, n);
}
// 空の色。sun=1 で太陽の円盤も描く。clouds=1 で雲
vec3 skyColor(vec3 d, float sun, float clouds){
  float el = d.y;
  vec2 sh = normalize(uSunTrue.xz + 1e-5), dh = normalize(d.xz + 1e-5);
  float az = dot(dh, sh) * 0.5 + 0.5;
  vec3 hor = mix(uSkyHorA, uSkyHorS, pow(az, 2.2));
  float e = clamp(el, 0.0, 1.0);
  vec3 col = mix(hor, uSkyZen, smoothstep(0.0, 1.0, pow(e, 0.42)));
  // 太陽の反対側のうす紅の帯（ビーナスの帯）と、その下の青い地球の影
  col += uSkyBelt * exp(-pow((el - 0.10) / 0.07, 2.0)) * pow(1.0 - az, 1.5);
  // 太陽のまわりの光
  float cs = dot(d, uSunTrue);
  col += uSkyGlow * (pow(max(cs, 0.0), 6.0) * 0.35 + pow(max(cs, 0.0), 48.0) * 0.9 + pow(max(cs, 0.0), 400.0) * 2.0) * smoothstep(-0.25, 0.02, el);
  // 町の灯りで地平が少し明るむ
  col += vec3(0.30, 0.17, 0.07) * uTownGlow * exp(-max(el, 0.0) * 18.0) * smoothstep(-0.06, 0.0, el) * (1.0 - 0.5 * az);
  // 星
  if (uStars > 0.001 && el > 0.0){
    vec3 sp = d * 260.0; vec3 id = floor(sp); float h = h31(id);
    if (h > 0.972){
      vec3 o = vec3(h31(id + 3.1), h31(id + 7.7), h31(id + 1.3)) - 0.5;
      float r = length(fract(sp) - 0.5 - o * 0.5);
      float tw = 0.65 + 0.35 * sin(uTime * (1.5 + 3.0 * h31(id + 9.0)) + h * 60.0);
      float b = (h - 0.972) / 0.028;
      col += vec3(0.85, 0.9, 1.0) * smoothstep(0.16, 0.0, r) * uStars * (0.6 + 2.4 * b * b) * tw * smoothstep(0.0, 0.12, el);
    }
  }
  // 三日月
  if (uMoonAmt > 0.001){
    float m = dot(d, uMoonSky);
    if (m > 0.99){
      vec3 off = normalize(uMoonSky + normalize(cross(uMoonSky, vec3(0.0, 1.0, 0.0))) * 0.012 + vec3(0.0, 0.006, 0.0));
      float disc = smoothstep(0.99990, 0.99994, m);
      float cut = smoothstep(0.99990, 0.99994, dot(d, off));
      col += vec3(1.0, 0.92, 0.75) * 9.0 * disc * (1.0 - cut) * uMoonAmt;
      col += vec3(0.6, 0.6, 0.8) * pow(max(m, 0.0), 3000.0) * 0.5 * uMoonAmt;
    }
  }
  // 雲
  if (clouds > 0.5 && el > 0.004){
    vec2 q = d.xz / (el + 0.035);
    float c = cloudDen(q);
    if (c > 0.002){
      vec2 sq = normalize(uSunTrue.xz) * 0.06;
      float c2 = cloudDen(q + sq);
      float lit = clamp(0.55 + (c - c2) * 2.6, 0.0, 1.0);
      vec3 cc = mix(uCloudDark, uCloudLit, lit * (0.35 + 0.65 * pow(az, 1.3)));
      cc += uSkyGlow * pow(max(cs, 0.0), 10.0) * 0.6 * (1.0 - c);
      float fade = smoothstep(0.004, 0.06, el) * (1.0 - smoothstep(0.35, 0.8, el));
      col = mix(col, cc, c * 0.92 * fade);
    }
  }
  // 太陽の円盤
  if (sun > 0.5){
    col += uSkyGlow * 60.0 * smoothstep(0.99965, 0.99985, cs) * uSunDisc;
  }
  // 地平の下（遠い霞）
  if (el < 0.0) col = mix(col, hor * 0.55, smoothstep(0.0, -0.12, el));
  return col;
}
`;

// ---- 時刻の鍵（s: 0 夕日 → 1 夜）
const KEYS = [
  { s: 0.00, sunEl: 6.5, sun: [3.0, 1.85, 1.00], zen: [0.16, 0.25, 0.52], horS: [1.55, 0.95, 0.55], horA: [0.95, 0.70, 0.72], belt: [0.10, 0.04, 0.05], glow: [1.6, 0.85, 0.35],
    cl: [1.7, 1.05, 0.70], cd: [0.55, 0.42, 0.55], amS: [0.22, 0.20, 0.28], amG: [0.20, 0.13, 0.09], fill: [0.30, 0.30, 0.46], stars: 0, moon: 0.0, lamp: 0 },
  { s: 0.30, sunEl: 2.0, sun: [2.6, 1.15, 0.50], zen: [0.12, 0.17, 0.42], horS: [1.60, 0.70, 0.32], horA: [0.80, 0.50, 0.62], belt: [0.28, 0.10, 0.16], glow: [1.8, 0.65, 0.22],
    cl: [1.9, 0.80, 0.50], cd: [0.45, 0.30, 0.48], amS: [0.18, 0.15, 0.25], amG: [0.16, 0.09, 0.07], fill: [0.28, 0.25, 0.45], stars: 0, moon: 0.1, lamp: 0 },
  { s: 0.46, sunEl: -0.6, sun: [0.9, 0.30, 0.12], zen: [0.075, 0.10, 0.30], horS: [1.25, 0.42, 0.20], horA: [0.48, 0.30, 0.50], belt: [0.30, 0.10, 0.20], glow: [1.3, 0.38, 0.14],
    cl: [1.5, 0.48, 0.34], cd: [0.30, 0.20, 0.36], amS: [0.13, 0.11, 0.22], amG: [0.09, 0.06, 0.06], fill: [0.24, 0.20, 0.40], stars: 0.15, moon: 0.4, lamp: 0.7 },
  { s: 0.70, sunEl: -4.5, sun: [0.0, 0.0, 0.0], zen: [0.030, 0.042, 0.140], horS: [0.55, 0.20, 0.13], horA: [0.14, 0.11, 0.24], belt: [0.06, 0.03, 0.06], glow: [0.55, 0.16, 0.07],
    cl: [0.50, 0.20, 0.18], cd: [0.10, 0.08, 0.16], amS: [0.065, 0.065, 0.14], amG: [0.05, 0.04, 0.045], fill: [0.15, 0.15, 0.30], stars: 0.6, moon: 0.85, lamp: 1 },
  { s: 1.00, sunEl: -9.0, sun: [0.0, 0.0, 0.0], zen: [0.010, 0.015, 0.050], horS: [0.12, 0.06, 0.07], horA: [0.04, 0.045, 0.10], belt: [0.0, 0.0, 0.0], glow: [0.10, 0.04, 0.03],
    cl: [0.07, 0.06, 0.10], cd: [0.025, 0.028, 0.055], amS: [0.040, 0.045, 0.10], amG: [0.035, 0.030, 0.035], fill: [0.10, 0.12, 0.26], stars: 1.0, moon: 1.0, lamp: 1 },
];
function lerpKey(s) {
  s = Math.min(Math.max(s, 0), 1);
  let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1].s < s) i++;
  const a = KEYS[i], b = KEYS[i + 1], t0 = (s - a.s) / (b.s - a.s), t = t0 * t0 * (3 - 2 * t0);
  const o = {};
  for (const k in a) { if (k === 's') continue; const x = a[k], y = b[k]; o[k] = Array.isArray(x) ? x.map((v, j) => v + (y[j] - v) * t) : x + (y - x) * t; }
  return o;
}

const tmp = new THREE.Vector3();
export function setTimeOfDay(s, extra = {}) {
  const k = lerpKey(s);
  const el = k.sunEl * Math.PI / 180, az = L.SUN_AZ;
  SKY.uSunTrue.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  // 照らしに使う向きは地平より少し上で止める（地面の下から照らさない）
  const el2 = Math.max(el, 0.03);
  U.uSunDir.value.set(Math.sin(az) * Math.cos(el2), Math.sin(el2), -Math.cos(az) * Math.cos(el2));
  const sunVis = Math.min(Math.max((k.sunEl + 1.2) / 2.4, 0), 1);
  U.uSunCol.value.setRGB(k.sun[0] * sunVis, k.sun[1] * sunVis, k.sun[2] * sunVis);
  SKY.uSunDisc.value = sunVis;
  SKY.uSkyZen.value.setRGB(...k.zen); SKY.uSkyHorS.value.setRGB(...k.horS); SKY.uSkyHorA.value.setRGB(...k.horA);
  SKY.uSkyBelt.value.setRGB(...k.belt); SKY.uSkyGlow.value.setRGB(...k.glow);
  SKY.uCloudLit.value.setRGB(...k.cl); SKY.uCloudDark.value.setRGB(...k.cd);
  SKY.uStars.value = k.stars; SKY.uMoonAmt.value = k.moon;
  U.uAmbSky.value.setRGB(...k.amS); U.uAmbGround.value.setRGB(...k.amG);
  // 第二の光: カメラ側の上空からの寒色の回り込み（夜は月明かり）
  U.uMoonDir.value.set(-0.25, 0.55, 0.80).normalize();
  U.uMoonCol.value.setRGB(...k.fill); U.uMoonLocal.value = 1;
  const lamp = k.lamp * (extra.lampBoost ?? 1);
  U.uLampCol.value.setRGB(2.4 * lamp, 1.45 * lamp, 0.62 * lamp);
  U.uNight.value = s;
  return k;
}

export function createSkyDome() {
  const g = new THREE.SphereGeometry(1500, 64, 32);
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uSunDir: U.uSunDir, ...SKY },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = position; vec4 w = modelMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = gl_Position.w * 0.99999; }`,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float uTime; uniform vec3 uSunDir;
      ${GLSL_SKY}
      varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); gl_FragColor = vec4(skyColor(d, 1.0, 1.0), 1.0); }`,
    side: THREE.BackSide, depthWrite: false,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  mesh.onBeforeRender = (r, s, cam) => { mesh.position.copy(cam.position); mesh.updateMatrixWorld(); };
  return mesh;
}

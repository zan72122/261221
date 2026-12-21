// core.js — 共有コンテキスト・数学・大気(時刻)・描画面Σ・マテリアルパッチ
import * as THREE from '../lib/three.min.js';
export { THREE };

export const V3 = THREE.Vector3;

// ---------------------------------------------------------------- 共有コンテキスト
export const G = {
  renderer: null, scene: null, camera: null, canvas: null,
  time: 0, dt: 0, frame: 0,
  w: 1366, h: 1024, pr: 1,
  quality: 1.0,           // 0.4..1.0 髪の本数などの密度係数（自動調整）
  tod: 0.03,              // 時刻 0..1（0=金色の朝, .2=昼, .54=夕焼け, .78=夜）
  dayLength: 300,         // 1周の秒数
  wind: new THREE.Vector3(1.2, 0.0, -0.5),   // 世界の風（m/s 相当）
  mods: {},               // 各モジュールのインスタンス
  debug: {},
};

// ---------------------------------------------------------------- 数学
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const remap = (x, a, b, c, d) => c + (d - c) * sat((x - a) / (b - a));
// 指数減衰の追従（フレームレート非依存）
export const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// 1D/3D 値ノイズ（CPU側）
function h1(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }
export function noise1(x) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(h1(i), h1(i + 1), u) * 2 - 1; }
function h3(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
export function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const a = lerp(lerp(h3(ix, iy, iz), h3(ix + 1, iy, iz), ux), lerp(h3(ix, iy + 1, iz), h3(ix + 1, iy + 1, iz), ux), uy);
  const b = lerp(lerp(h3(ix, iy, iz + 1), h3(ix + 1, iy, iz + 1), ux), lerp(h3(ix, iy + 1, iz + 1), h3(ix + 1, iy + 1, iz + 1), ux), uy);
  return lerp(a, b, uz) * 2 - 1;
}

// ---------------------------------------------------------------- 配置（メートル, y上）
// 姫は原点(塔頂テラス床 y=0)に立つ。組み立て視点のカメラは +z 側から -z を見る。
export const LAYOUT = {
  cloudTop: -7.0,                                   // 雲海の天面の基準高さ
  terraceCenter: new V3(0.35, 0, -0.9), terraceRadius: 3.3,
  ramp: new V3(1.4, 0.55, -1.6),                    // コース起点（そりの発進台の先端）
  rampDir: new V3(0.36, -0.52, -0.775).normalize(), // 発進方向
  buildCam: { pos: new V3(0.2, 1.17, 1.85), target: new V3(0.35, 1.285, -0.15), fov: 40 },   // 姫の目の高さから、少し見上げる
  princessYaw: 0.42,                                // 立ち姿の体の向き(rad, +で姫の左=画面右へ向く)
  lightsHome: { u: 19, y: 8.6 },                    // 光の群れの初期位置(Σ座標)
  branches: [[2.6, 1.3], [7.5, 4.6], [12.5, 1.7], [17.5, 6.2], [22.6, 2.7]],   // 花の枝の先（からみ先）の Σ座標
};

// ---------------------------------------------------------------- 描画面 Σ
// 画面をなぞった指のレイが当たる「縦の帯」。右へ行くほど少し奥へ遠ざかる(β=50°)。正面に近いので、なぞった形がほぼそのままコースの形になる。
// X(u,y) = Q + d*u + n*w(u) + (0,y,0)
const BETA = 50 * DEG;
const SQ = new V3(-0.9, 0, -14.1);
const SD = new V3(Math.sin(BETA), 0, -Math.cos(BETA));
const SN = new V3(Math.cos(BETA), 0, Math.sin(BETA));
export const surf = {
  Q: SQ, d: SD, n: SN,
  uMin: -3, uMax: 26, yMin: LAYOUT.cloudTop - 2.6, yMax: 12.5,
  w(u) { const k = smoothstep(-6, 6, u); return k * (1.0 * Math.sin(u * 0.26 + 0.6) + 0.6 * Math.sin(u * 0.11 + 2.0)); },   // ゆるいうねり（画面→Σ の対応が折り返さない範囲）
  dw(u) { const e = 0.05; return (this.w(u + e) - this.w(u - e)) / (2 * e); },
  point(u, y, out = new V3()) {
    const w = this.w(u);
    return out.set(SQ.x + SD.x * u + SN.x * w, y, SQ.z + SD.z * u + SN.z * w);
  },
  // レイ(ro, rd) と Σ の交点。{u,y} を返す（範囲に丸める）。hit=false は丸めが効いた時。
  fromRay(ro, rd, out = { u: 0, y: 0, hit: true }) {
    const ox = ro.x - SQ.x, oz = ro.z - SQ.z;
    const an = ox * SN.x + oz * SN.z, bn = rd.x * SN.x + rd.z * SN.z;   // n成分
    const ad = ox * SD.x + oz * SD.z, bd = rd.x * SD.x + rd.z * SD.z;   // d成分
    let t = Math.abs(bn) > 1e-5 ? -an / bn : 1e4;
    let ok = t > 0 && t < 400;
    if (!ok) t = 80;
    for (let i = 0; i < 5; i++) {
      const u = ad + bd * t;
      const g = an + bn * t - this.w(u);
      const dg = bn - this.dw(u) * bd;
      if (Math.abs(dg) < 1e-6) break;
      t -= g / dg;
    }
    if (!(t > 0 && t < 400)) { ok = false; t = 80; }
    let u = ad + bd * t, y = ro.y + rd.y * t;
    if (u < this.uMin || u > this.uMax || y < this.yMin || y > this.yMax) ok = false;
    out.u = clamp(u, this.uMin, this.uMax); out.y = clamp(y, this.yMin, this.yMax); out.hit = ok;
    return out;
  },
};

// ---------------------------------------------------------------- 大気・時刻
const C = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
// key=主光(昼は太陽, 夜は月)。色は線形HDR。
const TOD_KEYS = [
  { t: 0.00, key: C('#ffd9a8', 3.2), zen: C('#3f7fd6'), hor: C('#ffc9a3'), fog: C('#ffdcc8'), fogSun: C('#ffe6b8', 1.5), ambS: C('#9db8e8', 0.9), ambG: C('#ffd8c0', 0.55), exp: 1.0, stars: 0.0, fill: 0.22 },
  { t: 0.20, key: C('#fff4e0', 3.6), zen: C('#2a6fd6'), hor: C('#bfe0ff'), fog: C('#e2eeff'), fogSun: C('#fff6e0', 1.4), ambS: C('#a9c8ff', 1.0), ambG: C('#f2f6ff', 0.6), exp: 0.95, stars: 0.0, fill: 0.18 },
  { t: 0.42, key: C('#ffd08a', 3.3), zen: C('#3a6cc8'), hor: C('#ffd0a0'), fog: C('#ffe0c4'), fogSun: C('#ffdf9a', 1.6), ambS: C('#a8b8e8', 0.9), ambG: C('#ffd8b8', 0.55), exp: 1.0, stars: 0.0, fill: 0.24 },
  { t: 0.54, key: C('#ff9a5a', 2.6), zen: C('#4a4aa0'), hor: C('#ff9a70'), fog: C('#ffb4a4'), fogSun: C('#ffb070', 1.9), ambS: C('#a090d8', 0.85), ambG: C('#ffb0a8', 0.55), exp: 1.1, stars: 0.12, fill: 0.5 },
  { t: 0.585, key: C('#ff7a5a', 0.05), zen: C('#33337a'), hor: C('#e0708a'), fog: C('#b888a8'), fogSun: C('#ff9080', 1.2), ambS: C('#7a70c0', 0.75), ambG: C('#c08aa8', 0.5), exp: 1.3, stars: 0.4, fill: 0.6 },
  { t: 0.64, key: C('#9fb8ff', 0.9), zen: C('#1a1c50'), hor: C('#7a5a9a'), fog: C('#5a5a90'), fogSun: C('#8a90d0', 1.0), ambS: C('#5a60b0', 0.6), ambG: C('#504a80', 0.4), exp: 1.5, stars: 0.75, fill: 0.5 },
  { t: 0.78, key: C('#a8c0ff', 1.1), zen: C('#070b24'), hor: C('#1c2a5a'), fog: C('#1e2a55'), fogSun: C('#5a70c0', 1.0), ambS: C('#3a4a90', 0.55), ambG: C('#2a3260', 0.4), exp: 1.9, stars: 1.0, fill: 0.5 },
  { t: 0.90, key: C('#b0b8f0', 0.6), zen: C('#141a48'), hor: C('#8a5a90'), fog: C('#6a5a88'), fogSun: C('#c08090', 1.0), ambS: C('#5a5aa8', 0.6), ambG: C('#6a5080', 0.42), exp: 1.6, stars: 0.6, fill: 0.5 },
  { t: 0.94, key: C('#ffb0a0', 0.6), zen: C('#2a3a80'), hor: C('#ff9aa0'), fog: C('#d49ab0'), fogSun: C('#ffb090', 1.6), ambS: C('#8a80c8', 0.75), ambG: C('#e0a0b0', 0.5), exp: 1.3, stars: 0.25, fill: 0.45 },
  { t: 1.00, key: C('#ffd9a8', 3.2), zen: C('#3f7fd6'), hor: C('#ffc9a3'), fog: C('#ffdcc8'), fogSun: C('#ffe6b8', 1.5), ambS: C('#9db8e8', 0.9), ambG: C('#ffd8c0', 0.55), exp: 1.0, stars: 0.0, fill: 0.22 },
];
const SUN_EL = [[0, 14], [0.2, 46], [0.42, 20], [0.54, 4], [0.585, -4], [0.62, -14], [0.90, -14], [0.94, 1], [1, 14]];
const SUN_AZ = [[0, 38], [0.2, 22], [0.42, 70], [0.54, 138], [0.585, 150], [0.62, 150], [0.90, 50], [0.94, 44], [1, 38]];
const MOON_EL = [[0, -15], [0.585, -10], [0.64, 25], [0.78, 42], [0.90, 30], [0.94, -6], [1, -15]];
const MOON_AZ = [[0, 30], [0.585, 30], [0.64, 30], [0.78, 15], [0.90, 5], [0.94, 2], [1, 30]];
function pw(tab, x) { let i = 0; while (i < tab.length - 2 && x >= tab[i + 1][0]) i++; const a = tab[i], b = tab[i + 1]; let f = sat((x - a[0]) / (b[0] - a[0])); f = f * f * (3 - 2 * f); return a[1] + (b[1] - a[1]) * f; }
const v3u = () => ({ value: new THREE.Vector3() });
const colu = () => ({ value: new THREE.Color() });
export const atmo = {
  // すべてのマテリアルが同じ {value} を共有する
  u: {
    uTime: { value: 0 },
    uSunDir: v3u(),          // 主光の向き（表面→光, 世界空間）
    uSunCol: colu(),         // 主光の色(線形HDR)
    uAmbSky: colu(), uAmbGround: colu(),
    uFogCol: colu(), uFogSunCol: colu(),
    uFogParams: { value: new THREE.Vector4(0.0022, 0.05, 0.6, 0.0) }, // x=遠景霞, y=雲層の濃さ, z=高さ減衰, w=霧(カメラが雲の中)
    uCloudTop: { value: LAYOUT.cloudTop },
    uSkyZenith: colu(), uSkyHorizon: colu(),
    uSkySunDir: v3u(), uSkyMoonDir: v3u(),  // 空に描く太陽/月の位置
    uNight: { value: 0 },    // 0=昼 1=夜（星の見え方）
    uWind: v3u(),
    uMagic: { value: 0 },    // 姫の髪の魔法の輝き 0..1（なぞっている間に上がる）
  },
  exposure: 1, fill: 0.2, isMoon: false,
  _tmp: {},
  update(tod, time) {
    const u = this.u; u.uTime.value = time;
    let i = 0; while (i < TOD_KEYS.length - 2 && tod >= TOD_KEYS[i + 1].t) i++;
    const a = TOD_KEYS[i], b = TOD_KEYS[i + 1];
    let f = sat((tod - a.t) / (b.t - a.t)); f = f * f * (3 - 2 * f);
    const mix3 = (p, q, tgt) => tgt.setRGB(lerp(p[0], q[0], f), lerp(p[1], q[1], f), lerp(p[2], q[2], f));
    mix3(a.key, b.key, u.uSunCol.value); mix3(a.zen, b.zen, u.uSkyZenith.value); mix3(a.hor, b.hor, u.uSkyHorizon.value);
    mix3(a.fog, b.fog, u.uFogCol.value); mix3(a.fogSun, b.fogSun, u.uFogSunCol.value);
    mix3(a.ambS, b.ambS, u.uAmbSky.value); mix3(a.ambG, b.ambG, u.uAmbGround.value);
    this.exposure = lerp(a.exp, b.exp, f); this.fill = lerp(a.fill, b.fill, f);
    u.uNight.value = lerp(a.stars, b.stars, f);
    // 主光: 昼は太陽, 夜は月。入れ替えの瞬間は強さ0を通る。
    const sEl = pw(SUN_EL, tod), sAz = pw(SUN_AZ, tod), mEl = pw(MOON_EL, tod), mAz = pw(MOON_AZ, tod);
    this.isMoon = tod >= 0.6125 && tod < 0.92;
    const sc = Math.min(1, Math.abs(tod - 0.6125) / 0.03, Math.abs(tod - 0.92) / 0.02);
    u.uSunCol.value.multiplyScalar(sc);
    const setDir = (v, elDeg, azDeg) => { const e = elDeg * DEG, z = azDeg * DEG; v.set(-Math.sin(z) * Math.cos(e), Math.sin(e), Math.cos(z) * Math.cos(e)).normalize(); };
    setDir(u.uSunDir.value, Math.max(this.isMoon ? mEl : sEl, 3), this.isMoon ? mAz : sAz);
    setDir(u.uSkySunDir.value, sEl, sAz); setDir(u.uSkyMoonDir.value, mEl, mAz);
    u.uWind.value.copy(G.wind);
  },
};

// ---------------------------------------------------------------- GLSL 断片
export const GLSL = {
  noise: /* glsl */`
float hash11(float p){ p = fract(p*0.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash31(vec3 p3){ p3 = fract(p3*0.1031); p3 += dot(p3, p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
vec3 hash33(vec3 p3){ p3 = fract(p3*vec3(0.1031,0.1030,0.0973)); p3 += dot(p3, p3.yxz+33.33); return fract((p3.xxy+p3.yxx)*p3.zyx); }
float vnoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash31(i), hash31(i+vec3(1,0,0)), f.x), mix(hash31(i+vec3(0,1,0)), hash31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i+vec3(0,0,1)), hash31(i+vec3(1,0,1)), f.x), mix(hash31(i+vec3(0,1,1)), hash31(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fbm3(vec3 p){ float a = 0.5, s = 0.0; for(int i=0;i<4;i++){ s += a*vnoise(p); p = p*2.02+vec3(13.1,7.7,3.3); a *= 0.5; } return s; }
`,
  // 大気: uniform 宣言 + applyAtmo(col, worldPos)
  atmo: /* glsl */`
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmbSky; uniform vec3 uAmbGround;
uniform vec3 uFogCol; uniform vec3 uFogSunCol; uniform vec4 uFogParams; uniform float uCloudTop; uniform float uTime;
vec3 atmoFogColor(vec3 rd){ float s = max(dot(rd, uSunDir), 0.0); return mix(uFogCol, uFogSunCol, pow(s, 5.0)*0.85); }
float atmoFogAmount(vec3 ro, vec3 rd, float dist){
  float tau = dist*(uFogParams.x + uFogParams.w);
  float b = uFogParams.z;
  float h0 = clamp((ro.y-uCloudTop)*b, -6.0, 40.0);
  float k = clamp(rd.y*b*dist, -12.0, 40.0);
  float integ = abs(k) < 1e-3 ? 1.0 : (1.0-exp(-k))/k;
  tau += uFogParams.y*exp(-h0)*integ*dist;
  return 1.0-exp(-tau);
}
vec3 applyAtmo(vec3 col, vec3 wp){
  vec3 rd = wp-cameraPosition; float dist = length(rd); rd /= max(dist, 1e-4);
  return mix(col, atmoFogColor(rd), atmoFogAmount(cameraPosition, rd, dist));
}
`,
};

// ---------------------------------------------------------------- 組み込みマテリアルのパッチ
// 大気(霞・雲層の霧)を入れ、任意のGLSLを差し込む。
// opts: { uniforms, vertPars, vertPos(変数 transformed / objectNormal を編集), fragPars, fragDiffuse(diffuseColor 編集),
//         fragNormal(normal 編集), fragEmissive(totalEmissiveRadiance 編集), fragFinal(gl_FragColor 編集), noAtmo }
function strHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
export function patchStd(mat, opts = {}) {
  const key = 'p02:' + strHash([opts.vertPars, opts.vertPos, opts.vertNormal, opts.fragPars, opts.fragDiffuse, opts.fragNormal, opts.fragEmissive, opts.fragRough, opts.fragFinal, opts.noAtmo].join('|'));
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, atmo.u, opts.uniforms || {});
    mat.userData.shader = sh;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAtmoWP;\nuniform float uTime;\nuniform vec3 uWind;\n' + (opts.vertPars || ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (opts.vertPos || ''))
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 awp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n awp = instanceMatrix*awp;\n#endif\n vAtmoWP = (modelMatrix*awp).xyz; }');
    if (opts.vertNormal) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + opts.vertNormal);
    let fs = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAtmoWP;\n' + GLSL.atmo + (opts.fragPars || ''));
    if (opts.fragDiffuse) fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\n' + opts.fragDiffuse);
    if (opts.fragNormal) fs = fs.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + opts.fragNormal);
    if (opts.fragRough) fs = fs.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + opts.fragRough);
    if (opts.fragEmissive) fs = fs.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + opts.fragEmissive);
    fs = fs.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + (opts.fragFinal || '') + (opts.noAtmo ? '' : '\ngl_FragColor.rgb = applyAtmo(gl_FragColor.rgb, vAtmoWP);'));
    sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// 便利: sRGB hex → 線形 Color
export const col = (hex) => new THREE.Color(hex);

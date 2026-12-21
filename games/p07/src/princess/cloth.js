// ドレス・リボン・金具のマテリアル（スカートとリボンの尾は頂点シェーダで風になびく）
import * as THREE from '../../lib/three.module.js';
import { GLSL_LIGHT_DECL, sharedUniforms, LIGHT_UNIFORM_NAMES } from '../shared.js';
import { GLSL_LIGHT_FN } from './skin.js';

export const COL = {
  pearl: [0.86, 0.80, 0.74], rose: [0.84, 0.52, 0.53], roseDeep: [0.72, 0.36, 0.40], gold: [0.95, 0.64, 0.20], gem: [0.10, 0.55, 0.38],
};
export function makeBodyUniforms() {
  return {
    uTwist: { value: 0 },                                   // 上半身のひねり [rad]
    uPWind: { value: new THREE.Vector4(1, 0, 0, 0.6) },      // 姫ローカルの風向き (xyz) と強さ
    uBreath: { value: 0 },
    uSkirt: { value: new THREE.Vector4(0.08, 0.065, 0.96, 0.95) },   // 腰の半径 x, z / 腰の高さ / 丈
    uSkirt2: { value: new THREE.Vector4(-0.012, 0.385, 0, 1) },      // 軸の z / 裾の半径
    uRibA: { value: new THREE.Vector3() },                   // リボンの尾の付け根
  };
}

export const GLSL_CLOTH_SHADE = /* glsl */`
vec3 clothShade(vec3 P, vec3 N, vec3 V, vec3 alb, float rough, float specW, float metal, float ao, float sheen){
  vec3 Lk; vec3 key = lensIrr(P, Lk);
  float ndl = dot(N, Lk);
  float dif = clamp((ndl + 0.38) / 1.38, 0.0, 1.0);
  vec3 light = key * dif * mix(0.6, 1.0, ao);
  light += hairFill(P, N) * ao;
  light += ambientIrr(N) * ao * 1.5;
  float nm = dot(N, uMoonDir); vec3 moon = uMoonCol * uMoonLocal;
  light += moon * clamp((nm + 0.25) / 1.25, 0.0, 1.0) * 0.9;
  light += vec3(0.75, 0.85, 1.0) * uFlash * clamp((dot(N, uFlashDir) + 0.4) / 1.4, 0.0, 1.0) * 1.6;
  vec3 col = alb * light * (1.0 - metal * 0.55);
  vec3 H = normalize(Lk + V); float nh = max(dot(N, H), 0.0);
  float nv = max(dot(N, V), 0.0);
  float fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  vec3 sc = mix(vec3(1.0), alb * 1.15, metal);
  col += key * sc * ggx(nh, rough*rough) * specW * max(ndl, 0.0) * (0.5 + fres * 3.0);
  vec3 Hm = normalize(uMoonDir + V);
  col += moon * sc * ggx(max(dot(N, Hm), 0.0), rough*rough) * specW * max(nm, 0.0);
  float rim = pow(1.0 - nv, 3.0);
  col += alb * (key * 0.22 * clamp(ndl + 0.6, 0.0, 1.0) + uAmbSky * 2.0 + moon * 0.3 + HAIR_GLOW_COL * uHairGlow * 0.10) * rim * sheen * ao;
  col += metal * alb * (uAmbSky * 1.5 + HAIR_GLOW_COL * uHairGlow * 0.40 * (0.5 + 0.5 * N.y) + key * 0.12) * (0.4 + fres);
  return col;
}`;

const FRAG = /* glsl */`
precision highp float;
${GLSL_LIGHT_DECL}
${GLSL_LIGHT_FN}
${GLSL_CLOTH_SHADE}
uniform vec3 uColA; uniform vec3 uColB; uniform vec3 uGold; uniform float uRough; uniform float uSpec; uniform float uSheen; uniform float uTrim;
varying vec3 vWPos; varying vec3 vWNor; varying vec4 vC;   // vC = (色の勾配, 金の縁, 模様用の座標, AO)
void main(){
  vec3 N = normalize(vWNor); if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWPos);
  vec3 alb = mix(uColA, uColB, clamp(vC.x, 0.0, 1.0));
  float gold = clamp(vC.y, 0.0, 1.0) * uTrim + (1.0 - uTrim) * step(1.5, vC.y);
  alb = mix(alb, uGold, gold);
  vec3 col = clothShade(vWPos, N, V, alb, mix(uRough, 0.30, gold), mix(uSpec, 0.9, gold), gold, vC.w, uSheen * (1.0 - gold));
  gl_FragColor = vec4(col, 1.0);
}`;

const SKIRT_FN = /* glsl */`
uniform vec4 uSkirt; uniform vec4 uSkirt2; uniform vec4 uLayer;   // uLayer = (外への浮き, 丈の割合, 裾の波の深さ, 模様)
uniform float uTwist; uniform vec4 uPWind;
vec3 skirtP(float phi, float v){
  float vv = v * (uLayer.y + uLayer.z * abs(sin(phi * 4.0)));
  float sp = sin(phi), cp = cos(phi);
  float wr = uSkirt.x * uSkirt.y / sqrt(uSkirt.y * uSkirt.y * sp * sp + uSkirt.x * uSkirt.x * cp * cp);
  vv = max(vv, 0.0);
  float r = wr + (uSkirt2.y - wr) * pow(vv, 0.75) + uLayer.x * (0.25 + 0.75 * smoothstep(0.0, 0.2, vv));
  float fold = sin(phi * 11.0 + 1.2 * sin(phi * 3.0) + uLayer.x * 40.0) * 0.6 + sin(phi * 17.0 + 2.0) * 0.4;
  r += 0.046 * pow(vv, 1.35) * fold;
  vec2 wd = uPWind.xz; float ws = uPWind.w;
  float lee = sp * wd.x + cp * wd.y;
  float fl = sin(phi * 7.0 - uTime * 4.6 + vv * 8.0) * 0.6 + sin(phi * 13.0 + uTime * 6.3 - vv * 11.0 + uLayer.x * 30.0) * 0.4;
  r += pow(vv, 1.6) * (0.018 + 0.030 * uGust) * ws * fl * (0.65 + 0.35 * lee);
  r *= 1.0 - 0.10 * ws * vv * max(-lee, 0.0);
  vec3 p = vec3(sp * r, uSkirt.z - vv * uSkirt.w, uSkirt2.x + cp * r);
  float push = pow(vv, 1.8) * (0.085 + 0.075 * uGust * (0.6 + 0.4 * sin(uTime * 1.7))) * ws;
  p.xz += wd * push;
  p.y += pow(vv, 2.0) * 0.035 * ws * max(lee, 0.0) * (0.5 + 0.5 * uGust) * (0.7 + 0.3 * sin(uTime * 2.9 + phi * 3.0));
  float a = uTwist * pow(1.0 - vv, 1.5); float ca = cos(a), sa = sin(a);
  p.xz = vec2(p.x * ca + p.z * sa, -p.x * sa + p.z * ca);
  return p;
}`;
const RIBBON_FN = /* glsl */`
uniform vec3 uRibA; uniform vec4 uPWind; uniform vec2 uRib;   // 長さ, 半幅
vec3 ribP(float u, float s, float k){
  vec2 wd = uPWind.xz; float ws = uPWind.w;
  float blow = (0.50 + 0.40 * uGust) * ws;
  vec3 dir0 = normalize(vec3(k * 0.22, -1.0, -0.30));
  vec3 dirW = normalize(vec3(wd.x, -0.30 + 0.22 * sin(uTime * 1.3 + k), wd.y));
  vec3 c = uRibA + uRib.x * (dir0 * (u - 0.5 * blow * u * u) + dirW * (0.80 * blow * u * u));
  vec3 sd = normalize(cross(dirW, vec3(0.0, 1.0, 0.0)));
  float wv = sin(u * 10.0 - uTime * 7.5 + k * 1.7) * 0.6 + sin(u * 17.0 - uTime * 11.0 + k) * 0.4;
  c += vec3(0.0, 1.0, 0.0) * wv * 0.032 * u * ws + sd * sin(u * 8.0 - uTime * 6.0 + k * 2.3) * 0.030 * u * ws;
  vec3 t = normalize(mix(dir0, dirW, clamp(blow * u * 1.6, 0.0, 1.0)));
  vec3 wdir = normalize(cross(t, vec3(0.35 * sin(u * 6.0 - uTime * 5.0 + k), 1.0, 0.25)));
  return c + wdir * s * uRib.y * (1.0 - 0.2 * u + 0.25 * smoothstep(0.85, 1.0, u));
}`;

// mode: 'plain'（position/normal/aC）, 'bodice'（焼いたメッシュ: aMask）, 'skirt'（position=(phi, v, 0)）, 'ribbon'（position=(u, s, k)）
export function makeClothMaterial(bodyU, { mode = 'plain', colA = COL.rose, colB = null, gold = COL.gold, rough = 0.55, spec = 0.10, sheen = 1.0, trim = 1, layer = [0, 1, 0, 0], rib = [0.5, 0.022], side = THREE.FrontSide } = {}) {
  const uniforms = {
    ...sharedUniforms(LIGHT_UNIFORM_NAMES), uHeadCenter: bodyU.uHeadCenter,
    uColA: { value: new THREE.Vector3(...colA) }, uColB: { value: new THREE.Vector3(...(colB || colA)) }, uGold: { value: new THREE.Vector3(...gold) },
    uRough: { value: rough }, uSpec: { value: spec }, uSheen: { value: sheen }, uTrim: { value: trim },
  };
  let vs;
  if (mode === 'skirt') {
    Object.assign(uniforms, { uSkirt: bodyU.uSkirt, uSkirt2: bodyU.uSkirt2, uTwist: bodyU.uTwist, uPWind: bodyU.uPWind, uLayer: { value: new THREE.Vector4(...layer) } });
    vs = /* glsl */`
      uniform float uTime; uniform float uGust;
      ${SKIRT_FN}
      varying vec3 vWPos; varying vec3 vWNor; varying vec4 vC;
      void main(){
        float phi = position.x, v = position.y;
        vec3 p = skirtP(phi, v);
        vec3 dv = skirtP(phi, v + 0.012) - skirtP(phi, v - 0.012), dp = skirtP(phi + 0.012, v) - skirtP(phi - 0.012, v);
        vec3 n = cross(dv, dp); n *= inversesqrt(max(dot(n, n), 1e-12));
        float vv = v * uLayer.y;
        float band = uLayer.w > 0.5 ? smoothstep(0.955, 0.975, v) : smoothstep(0.900, 0.912, v) * (1.0 - smoothstep(0.948, 0.960, v));
        vC = vec4(pow(vv, 1.2), band, phi, mix(0.55, 1.0, smoothstep(0.0, 0.25, v)) * (uLayer.w > 0.5 ? 1.0 : mix(0.75, 1.0, smoothstep(0.5, 0.9, vv))));
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWPos = w.xyz; vWNor = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`;
  } else if (mode === 'ribbon') {
    Object.assign(uniforms, { uRibA: bodyU.uRibA, uPWind: bodyU.uPWind, uRib: { value: new THREE.Vector2(...rib) } });
    vs = /* glsl */`
      uniform float uTime; uniform float uGust;
      ${RIBBON_FN}
      varying vec3 vWPos; varying vec3 vWNor; varying vec4 vC;
      void main(){
        float u = position.x, s = position.y, k = position.z;
        vec3 p = ribP(u, s, k);
        vec3 du = ribP(u + 0.02, s, k) - ribP(max(u - 0.02, 0.0), s, k), ds = ribP(u, s + 0.2, k) - ribP(u, s - 0.2, k);
        vec3 n = cross(du, ds); n *= inversesqrt(max(dot(n, n), 1e-12));
        vC = vec4(u * 0.6, smoothstep(0.80, 0.90, abs(s)), u, 1.0);
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWPos = w.xyz; vWNor = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`;
  } else if (mode === 'bodice') {
    uniforms.uBreath = bodyU.uBreath;
    vs = /* glsl */`
      attribute vec4 aMask; uniform float uBreath;
      varying vec3 vWPos; varying vec3 vWNor; varying vec4 vC;
      void main(){
        vec3 p = position;
        float by = (position.y + 0.295) / 0.075; p += vec3(0.0, 0.35, 1.0) * (uBreath * 0.0035 * exp(-by*by) * smoothstep(-0.05, 0.03, position.z));
        vC = vec4(smoothstep(-0.26, -0.43, position.y) * 0.35, 0.0, 0.0, aMask.y);
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWPos = w.xyz; vWNor = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`;
  } else {
    vs = /* glsl */`
      attribute vec4 aC;
      varying vec3 vWPos; varying vec3 vWNor; varying vec4 vC;
      void main(){
        vC = aC;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWPos = w.xyz; vWNor = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`;
  }
  return new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: FRAG, side });
}

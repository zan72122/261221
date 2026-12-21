// 布の質感：サテン・ベルベット・オーガンジー・レース
import * as THREE from '../lib/three.module.js';
import { GLSL_NOISE } from './util.js';

// レース模様（uv.x: 縁に沿って繰り返し, uv.y: 0=内側 … 1=外側のスカラップ）→ (不透明度, 糸の盛り上がり)
export const GLSL_LACE = /* glsl */`
vec2 laceHex(vec2 p){
  const vec2 s = vec2(1., 1.7320508);
  vec4 hc = floor(vec4(p, p - vec2(.5, 1.)) / s.xyxy) + .5;
  vec4 h = vec4(p - hc.xy * s, p - (hc.zw + .5) * s);
  return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw;
}
vec2 lacePattern(vec2 uv){
  float x = fract(uv.x) - .5, y = uv.y;
  // 外側のスカラップ（半円の連なり）
  float edge = .7 + .3 * sqrt(max(0., 1. - 4. * x * x));
  float outside = smoothstep(edge - .015, edge + .015, y);
  // ふちの太い糸
  float rim = 1. - smoothstep(.025, .05, abs(y - (edge - .045)));
  float rim2 = 1. - smoothstep(.02, .04, abs(y - .05));
  // 花のモチーフ
  vec2 fp = vec2(x, y - .47) * vec2(1.9, 1.9);
  float fr = length(fp), fa = atan(fp.y, fp.x);
  float petal = .3 + .11 * cos(fa * 6.);
  float flower = (1. - smoothstep(petal - .02, petal + .02, fr)) * smoothstep(.07, .1, fr);
  float petalLine = 1. - smoothstep(.02, .045, abs(fr - petal));
  float eye = 1. - smoothstep(.035, .06, abs(fr - .12));
  // 花の間の小さな輪
  vec2 dp = vec2(abs(x) - .5, y - .3);
  float dot1 = 1. - smoothstep(.02, .04, abs(length(dp) - .07));
  // 六角のチュール地
  vec2 hx = laceHex(vec2(uv.x * 9., y * 7.));
  float hd = max(abs(hx.x), abs(hx.y) * .57735 + abs(hx.x) * .5);
  float net = smoothstep(.36, .45, hd);
  float solid = max(max(rim, rim2), max(petalLine, max(eye, dot1)));
  float a = max(solid, max(net * .95, flower * (.35 + .65 * net)));
  a = max(a, flower * step(.5, fract(fa * 6. / 6.2832 + .5)) * .0);
  a *= 1. - outside;
  return vec2(a, max(solid, flower * .5));
}`;

// サテン：強い帯状のハイライト（異方性）、角度で白く光る
export function satin(color, o = {}) {
  const c = new THREE.Color(color);
  const m = new THREE.MeshPhysicalMaterial({
    color: c, roughness: o.roughness ?? 0.34, metalness: 0,
    sheen: 0.55, sheenRoughness: 0.28, sheenColor: c.clone().lerp(new THREE.Color(1, 1, 1), 0.65),
    anisotropy: o.anisotropy ?? 0.6, anisotropyRotation: o.rotation ?? 0,
    side: THREE.DoubleSide, envMapIntensity: o.env ?? 1.0,
  });
  return m;
}

// ベルベット：正面は深く沈み、輪郭が白っぽく光る
export function velvet(color, o = {}) {
  const c = new THREE.Color(color);
  const m = new THREE.MeshPhysicalMaterial({
    color: c, roughness: 1, metalness: 0,
    sheen: 1, sheenRoughness: 0.3, sheenColor: c.clone().lerp(new THREE.Color(1, 0.85, 1), 0.55).multiplyScalar(1.3),
    side: o.side ?? THREE.FrontSide, envMapIntensity: 0.25,
  });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObjP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObjP;\n${GLSL_NOISE}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        {
          float nv = abs(dot(normal, normalize(vViewPosition)));
          float nap = vnoise3(vObjP * ${(o.napScale ?? 14).toFixed(1)}) * .6 + vnoise3(vObjP * ${((o.napScale ?? 14) * 3.1).toFixed(1)}) * .4;
          material.diffuseColor *= mix(1.25, .5, nv * nv) * (.82 + .36 * nap);
          material.sheenColor *= .7 + .6 * nap;
        }`);
    if (o.extend) o.extend(sh);
  };
  return m;
}

// オーガンジー：張りのある薄絹。正面は透け、斜めから見ると白く濃くなる。細かなきらめき
export function organza(color, o = {}) {
  const c = new THREE.Color(color);
  const U = { uTime: o.uTime || { value: 0 }, uOpacity: { value: o.opacity ?? 0.2 } };
  const m = new THREE.MeshPhysicalMaterial({
    color: c, roughness: 0.28, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    sheen: 0.9, sheenRoughness: 0.22, sheenColor: c.clone().lerp(new THREE.Color(1, 1, 1), 0.7),
    iridescence: 0.55, iridescenceIOR: 1.35, iridescenceThicknessRange: [180, 420],
    envMapIntensity: 1.1,
  });
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFuv; varying vec3 vObjP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFuv = uv; vObjP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vFuv; varying vec3 vObjP; uniform float uTime; uniform float uOpacity;\n${GLSL_NOISE}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        float oNV = abs(dot(normal, normalize(vViewPosition)));
        float oWeave = .5 + .5 * sin(vFuv.x * ${(o.weave ?? 900).toFixed(1)}) * sin(vFuv.y * ${(o.weave ?? 900).toFixed(1)});
        float oA = uOpacity + (1. - uOpacity) * pow(1. - oNV, 2.2) * .85 + oWeave * .05;
        // きらめく粒
        vec2 gq = vFuv * ${(o.glint ?? 260).toFixed(1)}; vec2 gi = floor(gq);
        float gr = hash21(gi);
        float glint = step(.965, gr) * smoothstep(.35, .0, length(fract(gq) - .5)) * (.5 + .5 * sin(uTime * (2. + gr * 5.) + gr * 40. + oNV * 30.));
        totalEmissiveRadiance += vec3(1., .9, .95) * glint * 2.2;
        diffuseColor.a = clamp(oA + glint, 0., .95);`)
      .replace('#include <opaque_fragment>', `
        diffuseColor.a = clamp(diffuseColor.a + dot(totalSpecular + sheenSpecularDirect, vec3(.4)) * 1.2, 0., 1.);
        #include <opaque_fragment>`);
    if (o.extend) o.extend(sh);
  };
  return m;
}

// レース：糸の模様を切り抜く（穴の向こうが見える）
export function lace(color, o = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, alphaToCoverage: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFuv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFuv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vFuv;\n${GLSL_LACE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 lp = lacePattern(vFuv * vec2(${(o.repeat ?? 1).toFixed(2)}, 1.));
        if (lp.x < .5) discard;
        diffuseColor.rgb *= .78 + .3 * lp.y;`);
  };
  return m;
}

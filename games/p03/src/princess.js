// プリンセス本体：顔（最重要）・目・髪・体・ドレス
import * as THREE from '../lib/three.module.js';
import { meshSDF } from './sdf.js';
import { headSDF, skinMasks, lidWeights, smileDelta, EYE, lidUp, lidLow, MW } from './headsdf.js';
import { clamp, lerp, damp, smoothstep, noise1, rng, GLSL_NOISE } from './util.js';
import { TubeBatch, spline } from './strands.js';
import { buildHair } from './hair.js';
import { buildBody, buildSkeleton, bustWeights, buildTiara, JOINT, FLOOR_Y, WAIST_Y } from './body.js';

export const HU = 0.27;                 // 頭単位 → ワールド
const srgb = (hex) => new THREE.Color(hex);   // THREE.Color は sRGB→リニア変換済み

// ---------- 肌 ----------
function makeSkinMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.52, metalness: 0,
    sheen: 0.45, sheenRoughness: 0.55, sheenColor: srgb(0xffc9b0),
    specularIntensity: 0.55, envMapIntensity: 0.4,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aSkin; attribute vec3 aLid; attribute vec3 aSmile;
        uniform vec2 uBlink; uniform float uSquint; uniform float uSmile;
        varying vec4 vSkin; varying vec3 vRest;
        float lidA = 0.; vec3 lidC = vec3(0.);`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        if (aLid.y != 0.) {
          lidC = vec3(aLid.y * ${EYE.x.toFixed(4)}, ${EYE.y.toFixed(4)}, ${EYE.z.toFixed(4)});
          lidA = aLid.x * (aLid.y < 0. ? uBlink.x : uBlink.y) - aLid.z * uSquint;
          float lc = cos(lidA), ls = sin(lidA);
          objectNormal.yz = vec2(objectNormal.y * lc - objectNormal.z * ls, objectNormal.y * ls + objectNormal.z * lc);
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (aLid.y != 0.) {
          vec3 lq = transformed - lidC; float lc = cos(lidA), ls = sin(lidA);
          lq.yz = vec2(lq.y * lc - lq.z * ls, lq.y * ls + lq.z * lc);
          transformed = lidC + lq;
        }
        transformed += aSmile * uSmile;
        vSkin = aSkin; vRest = position;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vSkin; varying vec3 vRest;
        uniform vec3 uSkinCol, uBlushCol, uLipCol, uLidCol, uCavCol; uniform float uBlushAmt;
        float vLipOut = 0.;
        ${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 sk = uSkinCol;
          float tone = vnoise3(vRest * 9.) * .5 + vnoise3(vRest * 31.) * .5;
          sk *= .97 + .06 * tone;
          sk = mix(sk, uBlushCol, clamp(vSkin.y * uBlushAmt, 0., 1.));
          // そばかす（鼻〜ほおにうっすら）
          vec2 fq = vRest.xy * 74.; vec2 fi = floor(fq); vec2 ff = fract(fq) - .5;
          vec2 fo = hash22(fi) - .5; float fr = hash21(fi + 7.3);
          float fdot = smoothstep(.2, .07, length(ff - fo * .55)) * step(.58, fr);
          float fmask = smoothstep(.27, .12, abs(vRest.x)) * smoothstep(-.215, -.15, vRest.y) * smoothstep(-.02, -.09, vRest.y) * step(.25, vRest.z);
          sk = mix(sk, sk * vec3(.80, .60, .50), fdot * fmask * .45);
          sk = mix(sk, uLidCol, vSkin.z * .3);
          {
            float lax = abs(vRest.x), q = clamp(lax / ${MW.toFixed(4)}, 0., 1.);
            float seamY = -0.2885 + lax * lax * 1.5;
            float bow = smoothstep(0., .03, lax);
            float yU = seamY + .0225 * pow(1. - q * q, .8) * (.74 + .26 * bow);
            float yL = seamY - .036 * pow(1. - pow(q, 2.2), .75);
            float e = .0022;
            float lipM = smoothstep(yL - e, yL + e, vRest.y) * (1. - smoothstep(yU - e, yU + e, vRest.y)) * step(lax, ${MW.toFixed(4)}) * step(.3, vRest.z);
            lipM *= smoothstep(1., .86, q);
            vec3 lc = mix(uLipCol, uLipCol * vec3(1.12, .82, .86), smoothstep(seamY - .004, seamY + .016, vRest.y));
            sk = mix(sk, lc, lipM * .85);
            vLipOut = lipM;
          }
          sk = mix(sk, uCavCol, vSkin.w * .85);
          diffuseColor.rgb = sk;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, .2, vLipOut);
        roughnessFactor = mix(roughnessFactor, .8, vSkin.w);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          // 皮下散乱もどき：陰の境目へ赤い光を回り込ませる
          for (int li = 0; li < NUM_DIR_LIGHTS; li++) {
            float ndl = dot(normal, directionalLights[li].direction);
            float wrap = clamp((ndl + .55) / 1.55, 0., 1.);
            float sss = wrap * wrap - clamp(ndl, 0., 1.) * clamp(ndl, 0., 1.) * .0;
            sss = max(0., wrap * wrap * (1. - smoothstep(0., .7, ndl)));
            reflectedLight.directDiffuse += directionalLights[li].color * material.diffuseColor * vec3(1., .32, .22) * sss * .32;
          }
        }
        #endif`);
  };
  return m;
}


// まぶたと一緒に回る部品（まつ毛など）用の頂点変形
function injectLid(sh, U) {
  sh.uniforms.uBlink = U.uBlink;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
      attribute vec4 aStrand; uniform vec2 uBlink; float lidA = 0.; vec3 lidC = vec3(0.);`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      lidC = vec3(aStrand.y * ${EYE.x.toFixed(4)}, ${EYE.y.toFixed(4)}, ${EYE.z.toFixed(4)});
      lidA = aStrand.x * (aStrand.y < 0. ? uBlink.x : uBlink.y);
      { float lc = cos(lidA), ls = sin(lidA);
        objectNormal.yz = vec2(objectNormal.y * lc - objectNormal.z * ls, objectNormal.y * ls + objectNormal.z * lc); }`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 lq = transformed - lidC; float lc = cos(lidA), ls = sin(lidA);
        lq.yz = vec2(lq.y * lc - lq.z * ls, lq.y * ls + lq.z * lc); transformed = lidC + lq; }`);
}

const eyeDir = (al, ph) => [Math.sin(al) * Math.cos(ph), Math.sin(ph), Math.cos(al) * Math.cos(ph)];
function eyePoint(side, s, ph, R) {
  const d = eyeDir(EYE.a0 + s * EYE.amax, ph);
  return [side * (EYE.x + R * d[0]), EYE.y + R * d[1], EYE.z + R * d[2]];
}

function buildLashes(U) {
  const tb = new TubeBatch();
  const R = EYE.r + EYE.lid * 0.9;
  const sm = (a, b, x) => smoothstep(a, b, x);
  // まぶたの実際の表面までの半径を探す
  const surfR = (s, ph) => {
    const d = eyeDir(EYE.a0 + s * EYE.amax, ph);
    let a = EYE.r + 0.003, b = EYE.r + 0.08;
    for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (headSDF(EYE.x + m * d[0], EYE.y + m * d[1], EYE.z + m * d[2]) < 0) a = m; else b = m; }
    return (a + b) / 2;
  };
  const lineP = (side, s, lift = 0.018) => {
    const sc = Math.min(1, s);
    const ph = lidUp(sc) + lift + Math.max(0, s - 1) * 0.42;
    return eyePoint(side, s, ph, surfR(s, ph) + 0.0008);
  };
  const gapAt = (s) => { const sc = Math.min(1, Math.max(-1, s)); return Math.max(0, lidUp(sc) - lidLow(sc)) + 0.012; };
  for (const side of [-1, 1]) {
    // アイライン（上まぶたの縁を太く、目尻で跳ね上げる）
    const M = 56, pts = [], ss = [];
    for (let i = 0; i <= M; i++) { const s = -0.97 + (i / M) * 2.3; pts.push(lineP(side, s)); ss.push(s); }
    tb.add(pts, (u) => {
      const w = 0.003 + 0.0115 * sm(0.0, 0.6, u) * (1 - sm(0.8, 1, u));
      return [w, 0.0035 + 0.003 * sm(0, 0.4, u) * (1 - sm(0.85, 1, u))];
    }, 8, { attrFn: (t, i) => [gapAt(ss[i]), side, 0, 0], hint: (t, i) => { const p = pts[i]; return [(p[0] - side * EYE.x), p[1] - EYE.y, p[2] - EYE.z]; } });
    // 下まぶたの縁（細く、やわらかい色は頂点属性 w=1 で区別）
    {
      const lp = [], ls = [];
      for (let i = 0; i <= 40; i++) {
        const s2 = -0.9 + (i / 40) * 1.9, ph = lidLow(s2) - 0.012;
        const d = eyeDir(EYE.a0 + s2 * EYE.amax, ph);
        let a = EYE.r + 0.002, b = EYE.r + 0.06;
        for (let k = 0; k < 18; k++) { const m = (a + b) / 2; if (headSDF(EYE.x + m * d[0], EYE.y + m * d[1], EYE.z + m * d[2]) < 0) a = m; else b = m; }
        lp.push(eyePoint(side, s2, ph, (a + b) / 2 + 0.0004)); ls.push(s2);
      }
      tb.add(lp, (u) => { const w = 0.0012 + 0.0028 * sm(0.25, 0.85, u) * (1 - sm(0.9, 1, u)); return [w, 0.002]; }, 6,
        { attr: [0, side, 0, 1], hint: (t, i) => { const p = lp[i]; return [(p[0] - side * EYE.x), p[1] - EYE.y, p[2] - EYE.z]; } });
    }
    // まつ毛：目尻側に太い束、中央〜目頭側は短く
    const N = 12;
    for (let i = 0; i < N; i++) {
      const s = -0.45 + (i / (N - 1)) * 1.72, sc = Math.min(1, s);
      const root = lineP(side, s, 0.03), nx = lineP(side, s + 0.02, 0.03);
      let T = [nx[0] - root[0], nx[1] - root[1], nx[2] - root[2]];
      const tl = Math.hypot(T[0], T[1], T[2]); T = T.map(v => v / tl);
      const n = [(root[0] - side * EYE.x) / R, (root[1] - EYE.y) / R, (root[2] - EYE.z) / R];
      const up = [n[1] * T[2] - n[2] * T[1], n[2] * T[0] - n[0] * T[2], n[0] * T[1] - n[1] * T[0]].map(v => v * side);
      const out = sm(0.1, 1.0, s);
      const L = 0.02 + 0.036 * out + (i % 2) * 0.005;
      const a = 0.1 + 0.85 * out, b = 0.75 - 0.25 * out, c = 0.5 - 0.15 * out;
      const pts2 = [];
      for (let j = 0; j <= 5; j++) {
        const t = j / 5;
        const o = [0, 0, 0];
        for (let q = 0; q < 3; q++) o[q] = root[q] + L * (T[q] * a * t + up[q] * (b * t + 0.55 * t * t) + n[q] * c * t * (1.2 - 0.6 * t));
        pts2.push(o);
      }
      const gap = Math.max(0, lidUp(sc) - lidLow(sc)) + 0.012;
      const r0 = 0.0032 + 0.0034 * out;
      tb.add(pts2, (t) => { const r = r0 * (1 - t * 0.94); return [r, r]; }, 6, { attr: [gap, side, 0, 0] });
    }
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0x1c0e0a, roughness: 0.5, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    injectLid(sh, U);
    sh.vertexShader = sh.vertexShader.replace('float lidA = 0.;', 'float lidA = 0.; varying float vSoft;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoft = aStrand.w;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSoft;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .2, .17), vSoft);');
  };
  const mesh = new THREE.Mesh(tb.build(), mat);
  return mesh;
}

function buildBrows() {
  const tb = new TubeBatch();
  const R = rng(77);
  const surfZ = (x, y) => { let a = 0.2, b = 0.6; for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (headSDF(x, y, m) < 0) a = m; else b = m; } return (a + b) / 2; };
  const ctrl = [[0.066, 0.136], [0.125, 0.164], [0.2, 0.18], [0.258, 0.166], [0.302, 0.136]];
  const curve = spline(ctrl.map(c => [c[0], c[1], 0]), 40);
  const at = (t) => { const f = t * 39, i = Math.min(38, Math.floor(f)), k = f - i; return [curve[i][0] + (curve[i + 1][0] - curve[i][0]) * k, curve[i][1] + (curve[i + 1][1] - curve[i][1]) * k, curve[i + 1][0] - curve[i][0], curve[i + 1][1] - curve[i][1]]; };
  for (const side of [-1, 1]) {
    for (let i = 0; i < 340; i++) {
      const t = Math.pow(R(), 0.85) * 0.98;
      const [bx, by, tx, ty] = at(t);
      const tl = Math.hypot(tx, ty) || 1, ux = tx / tl, uy = ty / tl;
      const width = 0.0175 * (1 - 0.72 * smoothstep(0.3, 1, t)) * (0.62 + 0.38 * smoothstep(0, 0.12, t));
      const off = (R() * 2 - 1) * width;
      // 眉頭は上向き、眉尻へ向かって寝る
      const upMix = 0.6 * (1 - smoothstep(0.0, 0.25, t)) + 0.16;
      let dx = ux * (1 - upMix) + (-uy) * 0.0, dy = uy * (1 - upMix) + upMix;
      dx += 0.25 * (1 - upMix); const dl = Math.hypot(dx, dy); dx /= dl; dy /= dl;
      const L = 0.03 + R() * 0.018;
      const rx = bx - uy * off, ry = by + ux * off - (off > 0 ? 0 : 0);
      const pts = [];
      for (let j = 0; j <= 3; j++) {
        const k = j / 3, x = rx + dx * L * k, y = ry + dy * L * k - 0.01 * k * k * (off / (width + 1e-4));
        pts.push([side * x, y, surfZ(x, y) + 0.0015 + 0.004 * Math.sin(k * Math.PI)]);
      }
      const r0 = 0.003 + R() * 0.0012;
      tb.add(pts, (k) => { const r = r0 * (1 - k * 0.8); return [r, r]; }, 4, { attr: [R(), side, 0, 0] });
    }
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xb47c3c, roughness: 0.7, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aStrand; varying float vR;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = aStrand.x;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vR;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= .82 + .36 * vR;');
  };
  return new THREE.Mesh(tb.build(), mat);
}

// ---------- 目 ----------
const EYE_FRAG = /* glsl */`
uniform vec3 uKeyDir, uKeyCol, uFillDir, uFillCol, uAmb;
uniform float uPupil; uniform float uLidDrop; uniform vec3 uIrisA, uIrisB, uIrisC; uniform float uSide;
varying vec3 vLocal; varying vec3 vHeadN; varying vec3 vWorldN; varying vec3 vWorldPos; varying vec3 vViewLocal;
${GLSL_NOISE}
void main(){
  vec3 n = normalize(vLocal);
  vec3 N = normalize(vWorldN);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 vl = normalize(vViewLocal);
  const float IR = ${Math.sin(EYE.iris).toFixed(4)};
  vec2 uv = n.xy / IR;
  float rho0 = length(uv);
  // 角膜の奥にある虹彩の視差
  uv -= vl.xy * .13 * smoothstep(1.15, .2, rho0);
  float rho = length(uv);
  float ang = atan(uv.y, uv.x);
  // 白目
  vec3 sclera = vec3(.92, .9, .89);
  sclera = mix(sclera, vec3(.86, .74, .74), smoothstep(.55, 1., 1. - n.z) * .9);
  { vec3 hn = normalize(vHeadN); float sc = (atan(hn.x * uSide, hn.z) - ${EYE.a0.toFixed(3)}) / ${EYE.amax.toFixed(3)};
    sclera = mix(sclera, vec3(.93, .6, .58), smoothstep(.72, 1., abs(sc)) * .85); }
  // 虹彩
  float fib = vnoise(vec2(ang * 9., rho * 2.2)) * .55 + vnoise(vec2(ang * 23., rho * 5.)) * .45;
  vec3 iris = mix(uIrisB, uIrisA, smoothstep(.42, .98, rho));
  iris = mix(iris, uIrisC, smoothstep(.62, .34, rho) * .85);
  iris *= .72 + .6 * fib;
  iris *= 1. - smoothstep(.8, 1.02, rho) * .78;          // リムの暗い輪
  float pupil = smoothstep(uPupil + .035, uPupil - .02, rho);
  iris *= 1. - pupil;
  float irisMask = smoothstep(1.05, .97, rho);
  vec3 base = mix(sclera, iris, irisMask);
  // 光：拡散 + 虹彩の中で反対側が明るくなる集光
  float kd = clamp(dot(N, uKeyDir) * .6 + .4, 0., 1.);
  float fd = clamp(dot(N, uFillDir) * .5 + .5, 0., 1.);
  vec3 light = uAmb + uKeyCol * kd + uFillCol * fd;
  vec2 lk = normalize(uKeyDir.xy + 1e-4);
  float caust = pow(clamp(dot(normalize(uv + 1e-4), -lk) * .5 + .5, 0., 1.), 1.6) * smoothstep(.3, .75, rho) * irisMask * (1. - pupil);
  vec3 col = base * light * (1. + caust * 1.25);
  // 上まぶたの落とす影
  float ph = asin(clamp(normalize(vHeadN).y, -1., 1.));
  float lidSh = smoothstep(uLidDrop - .38, uLidDrop + .02, ph);
  col *= mix(1., .38, lidSh);
  col *= mix(1., .7, smoothstep(.75, 1., 1. - normalize(vHeadN).z));
  // 角膜のハイライト（キャッチライト）
  vec3 H = normalize(uKeyDir + V);
  float sp = pow(max(dot(N, H), 0.), 520.) * 14. + pow(max(dot(N, H), 0.), 60.) * .22;
  vec3 H2 = normalize(uFillDir + V);
  float sp2 = pow(max(dot(N, H2), 0.), 260.) * 3.2;
  float fres = pow(1. - max(dot(N, V), 0.), 3.);
  col += uKeyCol * sp * (1. - lidSh * .8) + uFillCol * sp2 + fres * uAmb * .8;
  gl_FragColor = vec4(col, 1.);
}`;
const EYE_VERT = /* glsl */`
uniform mat4 uHeadInv;
varying vec3 vLocal; varying vec3 vHeadN; varying vec3 vWorldN; varying vec3 vWorldPos; varying vec3 vViewLocal;
void main(){
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.);
  vWorldPos = wp.xyz;
  vWorldN = normalize(mat3(modelMatrix) * normal);
  vHeadN = mat3(uHeadInv) * vWorldN;
  vViewLocal = transpose(mat3(modelMatrix)) * (cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export function createPrincess(G) {
  const root = new THREE.Group();          // 足もと原点・ワールド単位
  const hu = new THREE.Group();            // 頭単位の空間（頭の中心が原点）
  hu.scale.setScalar(HU);
  hu.position.y = 1.47;
  root.add(hu);

  const U = {
    uBlink: { value: new THREE.Vector2(0.13, 0.13) }, uSquint: { value: 0 }, uSmile: { value: 0.3 },
    uSkinCol: { value: srgb(0xffd9c4) }, uBlushCol: { value: srgb(0xff8f95) }, uLipCol: { value: srgb(0xe66f88) },
    uLidCol: { value: srgb(0xc98a9a) }, uCavCol: { value: srgb(0x5e2a2c) }, uBlushAmt: { value: 0.78 },
  };

  // --- 頭〜胸元 ---
  const t0 = performance.now();
  const h = G.headRes || 0.0062;
  const m = meshSDF(headSDF, [-0.62, -1.66, -0.56, 0.62, 0.56, 0.56], h);
  const nV = m.position.length / 3;
  const aSkin = new Float32Array(nV * 4), aLid = new Float32Array(nV * 3), aSmile = new Float32Array(nV * 3);
  const o4 = [0, 0, 0, 0], o3 = [0, 0, 0];
  for (let i = 0; i < nV; i++) {
    const x = m.position[i * 3], y = m.position[i * 3 + 1], z = m.position[i * 3 + 2];
    skinMasks(x, y, z, o4); aSkin.set(o4, i * 4);
    lidWeights(x, y, z, o3); aLid.set(o3, i * 3);
    smileDelta(x, y, z, o3); aSmile.set(o3, i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
  geo.setAttribute('aSkin', new THREE.BufferAttribute(aSkin, 4));
  geo.setAttribute('aLid', new THREE.BufferAttribute(aLid, 3));
  geo.setAttribute('aSmile', new THREE.BufferAttribute(aSmile, 3));
  geo.setIndex(new THREE.BufferAttribute(m.index, 1));
  geo.computeBoundingSphere();
  const skinMat = makeSkinMaterial(U);
  {
    const si = new Uint16Array(nV * 4), sw = new Float32Array(nV * 4), o = [];
    for (let i = 0; i < nV; i++) {
      o.length = 0; bustWeights(m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2], o);
      for (let k = 0; k < 3; k++) { si[i * 4 + k] = o[k * 2]; sw[i * 4 + k] = o[k * 2 + 1]; }
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  }
  const bust = new THREE.SkinnedMesh(geo, skinMat);
  bust.frustumCulled = false;
  const { B, list: boneList } = buildSkeleton();
  hu.add(B.hips);
  const head = new THREE.Group();          // 頭の骨に乗る部品（座標は頭単位のまま）
  head.position.set(-JOINT.head[0], -JOINT.head[1], -JOINT.head[2]);
  B.head.add(head);
  {
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    dm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uBlink: U.uBlink, uSquint: U.uSquint, uSmile: U.uSmile });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 aLid; attribute vec3 aSmile; uniform vec2 uBlink; uniform float uSquint; uniform float uSmile;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          if (aLid.y != 0.) {
            vec3 lidC = vec3(aLid.y * ${EYE.x.toFixed(4)}, ${EYE.y.toFixed(4)}, ${EYE.z.toFixed(4)});
            float lidA = aLid.x * (aLid.y < 0. ? uBlink.x : uBlink.y) - aLid.z * uSquint;
            vec3 lq = transformed - lidC; float lc = cos(lidA), ls = sin(lidA);
            lq.yz = vec2(lq.y * lc - lq.z * ls, lq.y * ls + lq.z * lc);
            transformed = lidC + lq;
          }
          transformed += aSmile * uSmile;`);
    };
    bust.customDepthMaterial = dm;
  }
  bust.castShadow = true; bust.receiveShadow = true;
  hu.add(bust);
  console.log(`head mesh: ${nV} verts, ${m.index.length / 3} tris, ${(performance.now() - t0) | 0}ms`);

  // --- 目 ---
  const eyeU = {
    uKeyDir: { value: new THREE.Vector3(0.4, 0.6, 0.7).normalize() }, uKeyCol: { value: new THREE.Color(0.75, 0.66, 0.58) },
    uFillDir: { value: new THREE.Vector3(-0.7, 0.3, 0.5).normalize() }, uFillCol: { value: new THREE.Color(0.14, 0.16, 0.24) },
    uAmb: { value: new THREE.Color(0.3, 0.29, 0.34) }, uPupil: { value: 0.38 }, uLidDrop: { value: 0.5 },
    uIrisA: { value: srgb(0x1f5a3a) }, uIrisB: { value: srgb(0x4a9a58) }, uIrisC: { value: srgb(0xb9a94e) },
    uHeadInv: { value: new THREE.Matrix4() },
  };
  const eyeGeo = new THREE.SphereGeometry(EYE.r - 0.003, 56, 40);
  eyeGeo.rotateZ(Math.PI / 2);
  const eyes = [-1, 1].map(s => {
    const eyeMat = new THREE.ShaderMaterial({ vertexShader: EYE_VERT, fragmentShader: EYE_FRAG, uniforms: { ...eyeU, uSide: { value: s } } });
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    e.position.set(s * EYE.x, EYE.y, EYE.z);
    head.add(e);
    return e;
  });

  const lashes = buildLashes(U); head.add(lashes);
  const brows = buildBrows(); head.add(brows);

  const hair = buildHair({ uTime: G.uTime }); head.add(hair.group);
  console.log('hair locks', hair.locks, 'verts', hair.mesh.geometry.attributes.position.count);

  // --- 体・ドレス ---
  const shellFn = (d, lift) => { let a = 0.2, b = 0.7; for (let i = 0; i < 24; i++) { const mm = (a + b) / 2; if (headSDF(d[0] * mm, d[1] * mm + 0.05, d[2] * mm) < 0) a = mm; else b = mm; } const r = (a + b) / 2 + lift; return [d[0] * r, d[1] * r + 0.05, d[2] * r]; };
  const body = buildBody({ makeSkinMaterial, U, uTime: G.uTime });
  for (const mesh of body.meshes) { mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; hu.add(mesh); }
  const tiara = buildTiara(shellFn, body.gold); head.add(tiara);
  for (const s of [1, -1]) {
    const bone = s > 0 ? B.armL : B.armR;
    const sl = new THREE.Mesh(body.sleeveGeo, body.sleeveMat); sl.position.set(s * 0.035, 0, 0); sl.renderOrder = 3; bone.add(sl);
    const cf = new THREE.Mesh(body.cuffGeo, body.cuffMat); cf.position.set(s * 0.012, -0.285, 0.002); bone.add(cf);
  }
  hu.add(body.skirt);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);
  bust.bind(skeleton);
  for (const mesh of body.meshes) mesh.bind(skeleton);

  const P = { root, hu, head, U, eyeU, eyes, bust, skinMat, lashes, brows, hair, body, B, tiara };

  // ---------- うごき ----------
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const POSES = {      // 左手（+X）の目標と ひじの向き。右は鏡写し
    down: { t: [0.74, -2.55, 0.12], p: [1, -0.2, -0.7] },
    clasp: { t: [0.06, -1.74, 0.37], p: [1, -0.5, -0.5] },
    chest: { t: [0.07, -1.32, 0.36], p: [1, -0.9, -0.2] },
    cheek: { t: [0.25, -0.58, 0.36], p: [0.9, -1, 0.1] },
    cheer: { t: [0.95, 0.12, 0.12], p: [1, -0.6, -0.5] },
    open: { t: [1.42, -1.32, 0.22], p: [0.2, -1, -0.6] },
    wave: { t: [0.86, -0.42, 0.3], p: [1, -0.8, -0.2] },
    hold: { t: [0.62, -1.5, 0.52], p: [1, -0.7, -0.3] },
  };
  const arms = [1, -1].map(s => ({
    s, pose: 'clasp', t: new V3(), p: new V3(), tv: new V3(),
    bones: s > 0 ? [B.armL, B.foreL, B.handL] : [B.armR, B.foreR, B.handR],
    S: new V3(...JOINT[s > 0 ? 'armL' : 'armR']).sub(new V3(...JOINT.chest)),
    a0: new V3(...JOINT[s > 0 ? 'foreL' : 'foreR']).sub(new V3(...JOINT[s > 0 ? 'armL' : 'armR'])),
    b0: new V3(...JOINT[s > 0 ? 'handL' : 'handR']).sub(new V3(...JOINT[s > 0 ? 'foreL' : 'foreR'])),
    init: false,
  }));
  const tmp = { a: new V3(), b: new V3(), c: new V3(), d: new V3(), q: new Q(), q2: new Q(), e: new THREE.Euler() };
  function solveArm(A, dt, t) {
    const ps = POSES[A.pose] || POSES.clasp;
    const tx = ps.t[0] * A.s, px = ps.p[0] * A.s;
    const tgt = tmp.a.set(tx, ps.t[1], ps.t[2]);
    if (A.pose === 'wave') { tgt.x += Math.sin(t * 7.5) * 0.2 * A.s; tgt.y += Math.cos(t * 7.5) * 0.05; }
    if (A.pose === 'cheer') { tgt.x += Math.sin(t * 5 + A.s) * 0.08; tgt.y += Math.sin(t * 9 + A.s * 2) * 0.05; }
    if (A.pose === 'open') { tgt.y += Math.sin(t * 1.3 + A.s) * 0.04; }
    if (!A.init) { A.t.copy(tgt); A.p.set(px, ps.p[1], ps.p[2]); A.init = true; }
    // ばねで追う
    const k = 38, c = 11;
    tmp.b.copy(tgt).sub(A.t).multiplyScalar(k).addScaledVector(A.tv, -c);
    A.tv.addScaledVector(tmp.b, dt); A.t.addScaledVector(A.tv, dt);
    A.p.lerp(tmp.b.set(px, ps.p[1], ps.p[2]), 1 - Math.exp(-dt * 5));
    const L1 = A.a0.length(), L2 = A.b0.length();
    const cj = JOINT.chest;
    const T = tmp.b.copy(A.t).sub(tmp.c.set(cj[0], cj[1], cj[2])).sub(A.S);   // 肩からの目標
    let d = T.length(); const dm = (L1 + L2) * 0.985;
    if (d > dm) { T.multiplyScalar(dm / d); d = dm; }
    if (d < 0.25) { T.multiplyScalar(0.25 / d); d = 0.25; }
    const ca = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
    const dir = tmp.c.copy(T).multiplyScalar(1 / d);
    const pole = tmp.d.copy(A.p).addScaledVector(dir, -A.p.dot(dir)).normalize();
    const E = pole.multiplyScalar(L1 * sa).addScaledVector(dir, L1 * ca);    // ひじ
    const q1 = tmp.q.setFromUnitVectors(tmp.a.copy(A.a0).normalize(), tmp.c.copy(E).normalize());
    A.bones[0].quaternion.copy(q1);
    const fd = tmp.c.copy(T).sub(E).normalize().applyQuaternion(tmp.q2.copy(q1).invert());
    A.bones[1].quaternion.setFromUnitVectors(tmp.a.copy(A.b0).normalize(), fd);
  }

  const st = P.state = {
    blinkT: 1.5, blink: 0, blinkPhase: 0, smile: 0.3, smileT: 0.3, wide: 0, wideT: 0,
    look: new V3(0, 1.5, 3), lookW: 1, gaze: new THREE.Vector2(), headYaw: 0, headPitch: 0, headRoll: 0,
    spin: 0, spinV: 0, prevHeadYawW: 0, swing: new V3(), swingV: new V3(), bounce: 0, bounceV: 0, nod: 0,
    saccT: 1, sacc: new THREE.Vector2(),
  };
  const R = rng(4242);
  P.setPose = (l, r) => { arms[0].pose = l; arms[1].pose = r === undefined ? l : r; };
  P.joy = (amt = 1) => { st.smileT = Math.min(1.1, 0.5 + amt * 0.6); st.bounceV += 1.6 * amt; };
  P.surprise = (amt = 1) => { st.wideT = amt; };

  const lp = new V3(), hq = new Q(), eu = new THREE.Euler();
  P.update = (dt, t) => {
    dt = Math.min(dt, 0.05);
    // 呼吸
    const br = Math.sin(t * 1.55), br2 = Math.sin(t * 1.55 - 0.9);
    B.chest.scale.set(1 + 0.012 * br, 1 + 0.006 * br, 1 + 0.03 * br);
    B.chest.rotation.x = -0.012 * br2 + st.bounce * -0.03;
    B.chest.position.y = (JOINT.chest[1] - JOINT.hips[1]) + 0.006 * br;
    // はずみ
    st.bounceV += (-st.bounce * 90 - st.bounceV * 9) * dt; st.bounce += st.bounceV * dt;
    B.hips.position.y = JOINT.hips[1] + st.bounce * 0.06;
    B.hips.rotation.z = Math.sin(t * 0.63) * 0.012;
    B.hips.rotation.y = Math.sin(t * 0.41) * 0.03;
    // まばたき
    st.blinkT -= dt;
    if (st.blinkT <= 0 && st.blinkPhase === 0) { st.blinkPhase = 1; st.blinkT = 2.2 + R() * 3.4; if (R() < 0.18) st.blinkT = 0.32; }
    if (st.blinkPhase === 1) { st.blink += dt / 0.065; if (st.blink >= 1) { st.blink = 1; st.blinkPhase = 2; } }
    else if (st.blinkPhase === 2) { st.blink -= dt / 0.15; if (st.blink <= 0) { st.blink = 0; st.blinkPhase = 0; } }
    st.smile = damp(st.smile, st.smileT, 5, dt); st.smileT = damp(st.smileT, 0.3, 0.35, dt);
    st.wide = damp(st.wide, st.wideT, 8, dt); st.wideT = damp(st.wideT, 0, 0.9, dt);
    const sm = clamp(st.smile, 0, 1.1);
    const baseLid = 0.19 + 0.1 * smoothstep(0.5, 1.1, sm) - 0.2 * st.wide;
    const lid = baseLid + (1 - baseLid) * st.blink * st.blink * (3 - 2 * st.blink);
    U.uBlink.value.set(lid, lid);
    U.uSmile.value = sm;
    U.uSquint.value = 0.14 + 0.5 * smoothstep(0.45, 1.1, sm) + 0.4 * st.blink;
    brows.position.y = 0.012 * st.wide + 0.004 * sm;
    // 視線と頭
    hu.updateWorldMatrix(true, false);
    lp.copy(st.look); B.neck.parent.worldToLocal(lp);            // 胸の空間
    lp.sub(tmp.a.set(JOINT.head[0] - JOINT.chest[0], JOINT.head[1] - JOINT.chest[1] + 0.33, JOINT.head[2] - JOINT.chest[2] + 0.2));
    let yaw = Math.atan2(lp.x, lp.z), pitch = -Math.atan2(lp.y, Math.hypot(lp.x, lp.z));
    yaw = clamp(yaw, -1.0, 1.0) * st.lookW; pitch = clamp(pitch, -0.6, 0.7) * st.lookW;
    const swy = (noise1(t * 0.23 + 3) - 0.5) * 0.16, swp = (noise1(t * 0.19 + 9) - 0.5) * 0.08, swr = (noise1(t * 0.17 + 5) - 0.5) * 0.1;
    st.headYaw = damp(st.headYaw, yaw * 0.55 + swy, 3.2, dt);
    st.headPitch = damp(st.headPitch, pitch * 0.5 + swp + 0.03, 3.2, dt);
    st.headRoll = damp(st.headRoll, swr + yaw * -0.08 + sm * 0.02 * Math.sin(t * 0.8), 2.5, dt);
    B.neck.rotation.set(st.headPitch * 0.35, st.headYaw * 0.4, st.headRoll * 0.4);
    B.head.rotation.set(st.headPitch * 0.65 + st.bounce * 0.04, st.headYaw * 0.6, st.headRoll * 0.6);
    // 目（頭の残りを目で追う＋小さな跳び）
    st.saccT -= dt; if (st.saccT <= 0) { st.saccT = 0.5 + R() * 1.8; st.sacc.set((R() - 0.5) * 0.07, (R() - 0.5) * 0.045); }
    const gy = clamp(yaw - st.headYaw, -0.5, 0.5) + st.sacc.x, gp = clamp(pitch - st.headPitch, -0.3, 0.35) + st.sacc.y;
    st.gaze.x = damp(st.gaze.x, gy, 22, dt); st.gaze.y = damp(st.gaze.y, gp, 22, dt);
    for (const e of eyes) e.rotation.set(st.gaze.y * 0.9, st.gaze.x * 0.9 + (e.position.x > 0 ? -0.02 : 0.02), 0);
    eyeU.uPupil.value = 0.37 + 0.05 * st.wide + 0.02 * Math.sin(t * 0.7);
    // 腕
    for (const A of arms) solveArm(A, dt, t);
    // からだの回転と髪・スカートの遅れ
    const wYaw = root.rotation.y + st.headYaw;
    let dv = (wYaw - st.prevHeadYawW) / Math.max(dt, 1e-3); st.prevHeadYawW = wYaw;
    dv = clamp(dv, -8, 8);
    const pitchTot = st.headPitch + B.chest.rotation.x, rollTot = st.headRoll;
    const tgtX = pitchTot * 0.9 - Math.abs(dv) * 0.05, tgtY = -rollTot * 0.9 + dv * 0.035, tgtZ = Math.min(0.5, Math.abs(dv) * 0.09);
    st.swingV.x += ((tgtX - st.swing.x) * 26 - st.swingV.x * 4.2) * dt; st.swing.x += st.swingV.x * dt;
    st.swingV.y += ((tgtY - st.swing.y) * 26 - st.swingV.y * 4.2) * dt; st.swing.y += st.swingV.y * dt;
    st.swingV.z += ((tgtZ - st.swing.z) * 20 - st.swingV.z * 5) * dt; st.swing.z += st.swingV.z * dt;
    hair.uniforms.uSwing.value.copy(st.swing);
    const su = body.skirtU;
    su.uSkirtTwist.value = damp(su.uSkirtTwist.value, clamp(-dv * 0.16, -1.2, 1.2), 3.5, dt);
    su.uSkirtSway.value.set(Math.sin(t * 0.7) * 0.03, 0, Math.sin(t * 0.53 + 1) * 0.03 + st.bounce * 0.08);
    // 目シェーダ用
    root.updateMatrixWorld(true);
    eyeU.uHeadInv.value.copy(head.matrixWorld).invert();
    eyeU.uLidDrop.value = lidUp(0) - lid * (lidUp(0) - lidLow(0));
  };
  return P;
}

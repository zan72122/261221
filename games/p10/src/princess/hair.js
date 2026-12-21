// 姫の髪: 共有のシェーダ（異方性ハイライト・自発光・光の脈）と、頭の髪・肩から垂れる房の組み立て
//
// 親（世界側）が床〜台座〜レンズ芯の髪を作るときも hairMaterial() を使う。必要な頂点属性:
//   position, normal … 束の表面の位置と法線
//   aTan (vec3)       … 毛の流れる向き（単位ベクトル。根元→毛先）
//   aHU  (vec4)       … x: 束を横切る座標（「毛の本数」の単位。1 進むと隣の毛。筒なら 角度[rad]×60 くらい）
//                        y: 通し座標 g（頭の根元 0 → コイルの末端 1。光の脈がこの向きに流れる。頭と房は 0〜0.12 を使用）
//                        z: 風ゆれの重み（0 で固定。負の値は生え際のぼかし用で頭の下地だけが使う）   w: 明るさ（谷や内側を 0 に近づける AO。ふつう 1）
// 色の式（fragment の hairShade）の要点:
//   拡散   = key * mix(sqrt(1-(T·L)^2), 1, 0.3) * wrap(N·L)          （Kajiya-Kay ＋ 回り込み）
//   反射   = key * [ pow(sin(T1,H), 170)*0.11*淡い金 + pow(sin(T2,H), 34)*0.42*髪色 ]   T1,T2 = T を法線方向へずらしたもの（毛ごとにばらつく）
//   自発光 = HAIR_EMIT(1.0,0.60,0.22) * uHairGlow * (0.15 + 0.36*脈) * 毛ごとの明るさ ＋ uLit * opts.lit（コイル用。8〜20 を想定）
import * as THREE from '../../lib/three.module.js';
import { GLSL_LIGHT_DECL, sharedUniforms, LIGHT_UNIFORM_NAMES } from '../shared.js';
import { GLSL_LIGHT_FN } from './skin.js';
import { decodePos } from './binload.js';
import { FD } from './facedef.js';

export const HAIR = { base: [0.36, 0.185, 0.038], tip: [0.60, 0.34, 0.085] };   // リニア色（根元・影側／毛先・明るい毛）
// 髪だけで共有するユニフォーム（脈の位相は姫の update が進める）
export const HAIR_U = {
  uHairPhase: { value: 0 },
  uHairLag: { value: new THREE.Vector3() },      // 頭の動きに遅れる分（世界座標のずれ）
};
const v3 = (a) => `vec3(${a.map((x) => x.toFixed(4)).join(', ')})`;

export const GLSL_HAIR = /* glsl */`
uniform float uHairPhase;
const vec3 HAIR_BASE = ${v3(HAIR.base)};
const vec3 HAIR_TIP = ${v3(HAIR.tip)};
const vec3 HAIR_EMIT = vec3(1.0, 0.60, 0.22);
vec3 hnrm(vec3 v){ return v * inversesqrt(max(dot(v, v), 1e-10)); }
float hh1(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
float hn1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.0 - 2.0*f); return mix(hh1(i), hh1(i + 1.0), f); }
// 光の脈（根元 g=0 から末端 g=1 へ流れる）。uCharge が上がるほど細かく多く、位相は CPU 側で速くなる
float hairPulse(float g){
  float a = fract((g - uHairPhase) * 4.0), b = fract((g - uHairPhase * 1.6) * 13.0 + 0.37);
  float xa = (a - 0.5) / 0.17, xb = (b - 0.5) / 0.20; float pa = exp(-xa*xa), pb = exp(-xb*xb);
  return mix(pa * 0.45, pa * 0.7 + pb * 1.25, uCharge) + uLit * (0.20 + 0.30 * pb);
}
// T: 毛の向き, N: 面の法線, hu: aHU。litBoost: uLit のときの追加発光（コイル用）
vec3 hairShade(vec3 P, vec3 T, vec3 N, vec3 V, vec4 hu, float litBoost, float glowMul){
  float fw = fwidth(hu.x);
  float fine = hn1(hu.x) * clamp(1.4 - fw * 1.2, 0.0, 1.0) + 0.5 * (1.0 - clamp(1.4 - fw * 1.2, 0.0, 1.0));
  float clump = hn1(hu.x * 0.17 + 31.0), mid = hn1(hu.x * 0.45 + 7.0);
  float shade = hu.w;
  vec3 alb = mix(HAIR_BASE, HAIR_TIP, clamp(0.15 + 0.55 * clump + 0.45 * (fine - 0.5), 0.0, 1.0));
  alb *= 0.82 + 0.36 * mid;
  // 毛ごとに法線を少し振る（束の中の凹凸）
  T = hnrm(T + N * 1e-4);
  vec3 Bt = hnrm(cross(N, T));
  N = hnrm(N + Bt * ((fine - 0.5) * 0.55 + (mid - 0.5) * 0.35));
  vec3 T1 = hnrm(T + N * (-0.10 + 0.28 * (clump - 0.5) + 0.16 * (fine - 0.5)));
  vec3 T2 = hnrm(T + N * (0.20 + 0.30 * (mid - 0.5)));
  vec3 Lk; vec3 key = lensIrr(P, Lk);
  float ndl = dot(N, Lk);
  float wrap = clamp((ndl + 0.60) / 1.60, 0.0, 1.0);
  float tl = dot(T, Lk);
  vec3 light = key * mix(sqrt(max(1.0 - tl*tl, 0.0)), 1.0, 0.3) * wrap * mix(0.45, 1.0, shade);
  light *= 0.85;
  light += ambientIrr(N) * 1.5 * shade;
  light += bubbleIrr(P, N) * mix(0.5, 1.0, shade);
  float nm = dot(N, uMoonDir); vec3 moon = uMoonCol * uMoonLocal;
  float tm = dot(T, uMoonDir);
  light += moon * sqrt(max(1.0 - tm*tm, 0.0)) * clamp((nm + 0.5) / 1.5, 0.0, 1.0) * 0.8;
  light += uFlashCol * uFlash * clamp((dot(N, uFlashDir) + 0.5) / 1.5, 0.0, 1.0) * 1.5;
  vec3 col = alb * light;
  // 二段のハイライト
  vec3 H = hnrm(Lk + V);
  float d1 = dot(T1, H), d2 = dot(T2, H);
  float s1 = sqrt(max(1.0 - d1*d1, 0.0)), s2 = sqrt(max(1.0 - d2*d2, 0.0));
  float gate = smoothstep(-0.35, 0.35, ndl) * mix(0.35, 1.0, shade);
  col += key * (pow(s1, 170.0) * 0.11 * vec3(1.0, 0.88, 0.66) + pow(s2, 34.0) * 0.42 * alb) * gate * (0.55 + 0.9 * fine);
  vec3 Hm = hnrm(uMoonDir + V);
  float dm = dot(T1, Hm); float sm = sqrt(max(1.0 - dm*dm, 0.0));
  col += moon * pow(sm, 90.0) * 0.35 * smoothstep(-0.3, 0.4, nm) * shade;
  // 輪郭を透ける光（うしろからの月・稲光・空）
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.5);
  col += alb * (moon * 0.9 * clamp(0.6 - dot(V, uMoonDir), 0.0, 1.2) + uAmbSky * 2.5 + uFlashCol * uFlash) * rim * 0.55 * shade;
  // 自発光（昼にためた日光）と光の脈
  float pulse = hairPulse(hu.y);
  float lum = 0.55 + 0.9 * clump * fine + 0.25 * mid;
  vec3 glow = HAIR_EMIT * uHairGlow * (0.15 + 0.36 * pulse) * lum * mix(0.25, 1.0, shade) * glowMul;
  glow += vec3(1.0, 0.82, 0.50) * uLit * litBoost * (0.55 + 0.9 * fine * clump + 0.5 * pulse);
  return col + glow;
}
`;

// opts: { head: 顔のユニフォーム（頭と一緒に回す髪。省略で世界に置く髪）, lit: uLit 時の発光倍率（コイルは 8〜20）, glow: 自発光の倍率, sway: 風ゆれの幅[m], side }
export function hairMaterial(opts = {}) {
  const head = opts.head || null;
  return new THREE.ShaderMaterial({
    uniforms: {
      ...sharedUniforms(LIGHT_UNIFORM_NAMES), ...HAIR_U,
      uHeadCenter: head ? head.uHeadCenter : { value: new THREE.Vector3(0, 1.4, 0) },
      ...(head ? { uHeadQ: head.uHeadQ, uHeadPivot: head.uHeadPivot } : {}),
      uLitBoost: { value: opts.lit ?? 0 }, uGlowMul: { value: opts.glow ?? 1 }, uSway: { value: opts.sway ?? 0.03 },
    },
    side: opts.side ?? THREE.FrontSide,
    vertexShader: /* glsl */`
      uniform float uTime; uniform vec3 uWind; uniform float uGust; uniform float uSway; uniform vec3 uHairLag;
      ${head ? 'uniform vec4 uHeadQ; uniform vec3 uHeadPivot; vec3 qrot(vec4 q, vec3 v){ return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }' : ''}
      attribute vec3 aTan; attribute vec4 aHU;
      varying vec3 vWPos; varying vec3 vWNor; varying vec3 vWTan; varying vec4 vHU;
      void main(){
        vec3 p = position, n = normal, t = aTan;
        ${head ? `p = uHeadPivot + qrot(uHeadQ, (p - uHeadPivot) * ${FD.headScale.toFixed(4)}); n = qrot(uHeadQ, n); t = qrot(uHeadQ, t);` : ''}
        vec4 w = modelMatrix * vec4(p, 1.0);
        float sw = aHU.z;
        if (sw > 0.0) {
          float ph = dot(w.xyz, vec3(7.1, 5.3, 6.7)) + aHU.x * 0.13;
          vec3 wd = uWind / max(length(uWind), 1e-3);
          float g = 0.45 + 0.75 * uGust;
          w.xyz += (wd * (0.55 + 0.45 * sin(uTime * 2.7 + ph)) + vec3(0.0, 0.25, 0.0) * sin(uTime * 3.9 + ph * 1.3)
                    + cross(wd, vec3(0.0, 1.0, 0.0)) * 0.35 * sin(uTime * 5.3 + ph * 2.1)) * (uSway * g * sw);
          w.xyz += uHairLag * sw;
        }
        vWPos = w.xyz; vWNor = mat3(modelMatrix) * n; vWTan = mat3(modelMatrix) * t; vHU = aHU;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      ${GLSL_LIGHT_DECL}
      ${GLSL_LIGHT_FN}
      ${GLSL_HAIR}
      uniform float uLitBoost; uniform float uGlowMul;
      varying vec3 vWPos; varying vec3 vWNor; varying vec3 vWTan; varying vec4 vHU;
      void main(){
        // 生え際: 毛がまばらに始まるように、下地のふちを毛の単位で抜く（aHU.z が負＝生え際からの近さ）
        if (vHU.z < 0.0 && 1.0 + vHU.z < 0.10 + 0.90 * (0.38 * hn1(vHU.x * 1.1) + 0.34 * hn1(vHU.x * 3.3 + 3.0) + 0.28 * hn1(vHU.x * 9.1 + 7.0))) discard;
        vec3 N = hnrm(vWNor); if (!gl_FrontFacing) N = -N;
        vec3 col = hairShade(vWPos, vWTan, N, normalize(cameraPosition - vWPos), vHU, uLitBoost, uGlowMul);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

const normAttr = (arr, n) => new THREE.BufferAttribute(arr, n, true);
function hairGeometry(t) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(decodePos(t.pos, t.min, t.max), 3));
  g.setAttribute('normal', normAttr(t.nor, 3));
  g.setAttribute('aTan', normAttr(t.tan, 3));
  g.setAttribute('aHU', new THREE.BufferAttribute(t.hu, 4));
  g.setIndex(new THREE.BufferAttribute(t.idx, 1));
  return g;
}

// 頭の髪（頭ローカル座標のメッシュ。頭の回転はシェーダで）
export function buildHeadHair(bin, faceU) {
  const mat = hairMaterial({ head: faceU, sway: 0.016, glow: 0.8 });
  const matLock = hairMaterial({ head: faceU, sway: 0.030, glow: 0.8, side: THREE.DoubleSide });
  const cap = new THREE.Mesh(hairGeometry(bin.cap), mat);
  const locks = new THREE.Mesh(hairGeometry(bin.locks), matLock);
  const fly = new THREE.Mesh(hairGeometry(bin.fly), matLock);
  cap.frustumCulled = locks.frustumCulled = fly.frustumCulled = false;
  return { cap, locks, fly, vertexCount: bin.cap.n + bin.locks.n + bin.fly.n };
}

// 肩から垂れる房（太い束）。芯の束のまわりに細い毛束がゆるく巻く。節の列をなめらかに結んで毎フレーム作り直す（CPU、約 4500 頂点）
export function buildRope({ rings = 56, g0 = 0.05, g1 = 0.12 } = {}) {
  const parts = [{ off: 0, a0: 0, tw: 0, rr: 0.80, sides: 26, lob: 1, shade: 0.80 }];
  for (let k = 0; k < 7; k++) parts.push({ off: 0.60 + 0.06 * ((k * 3) % 4) / 4, a0: k * 0.898 + 0.35 * Math.sin(k * 7.1), tw: 1.9 + 0.5 * (k % 3), rr: 0.36 + 0.07 * ((k * 5) % 4) / 4, sides: 8, lob: 0, shade: 1 });
  let nv = 0; for (const p of parts) { p.base = nv; nv += (rings + 1) * p.sides; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), tan = new Float32Array(nv * 3), hu = new Float32Array(nv * 4);
  const idx = [];
  parts.forEach((p, pi) => {
    for (let i = 0; i <= rings; i++) for (let s = 0; s < p.sides; s++) {
      const o = (p.base + i * p.sides + s) * 4, u = i / rings;
      hu[o] = s / p.sides * Math.PI * 2 * (p.lob ? 60 : 26) + u * 9 + pi * 47; hu[o + 1] = g0 + (g1 - g0) * u; hu[o + 2] = 0; hu[o + 3] = p.shade;
    }
    for (let i = 0; i < rings; i++) for (let s = 0; s < p.sides; s++) {
      const a = p.base + i * p.sides + s, b = p.base + i * p.sides + (s + 1) % p.sides, c = a + p.sides, d = b + p.sides;
      idx.push(a, b, d, a, d, c);
    }
  });
  const g = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3), aNor = new THREE.BufferAttribute(nor, 3), aTan = new THREE.BufferAttribute(tan, 3);
  aPos.setUsage(THREE.DynamicDrawUsage); aNor.setUsage(THREE.DynamicDrawUsage); aTan.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', aPos); g.setAttribute('normal', aNor); g.setAttribute('aTan', aTan);
  g.setAttribute('aHU', new THREE.BufferAttribute(hu, 4));
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, hairMaterial({ sway: 0 }));
  mesh.frustumCulled = false;
  const lobe = (a, u) => 1 + 0.085 * Math.sin(5 * a + u * 5.0) + 0.06 * Math.sin(8 * a - u * 3.4 + 1.3);
  const dlobe = (a, u) => 0.085 * 5 * Math.cos(5 * a + u * 5.0) + 0.06 * 8 * Math.cos(8 * a - u * 3.4 + 1.3);
  const endPos = new THREE.Vector3(), endDir = new THREE.Vector3(0, -1, 0);
  // nodes: [x,y,z,r] の配列。Catmull-Rom で結ぶ
  function update(nodes) {
    const m = nodes.length - 1;
    let ux = 1, uy = 0, uz = 0;   // 断面の基準（平行移動で運ぶ）
    for (let i = 0; i <= rings; i++) {
      const f = i / rings * m, k = Math.min(Math.floor(f), m - 1), u = f - k;
      const p0 = nodes[Math.max(k - 1, 0)], p1 = nodes[k], p2 = nodes[k + 1], p3 = nodes[Math.min(k + 2, m)];
      const u2 = u * u, u3 = u2 * u;
      const b0 = -0.5 * u3 + u2 - 0.5 * u, b1 = 1.5 * u3 - 2.5 * u2 + 1, b2 = -1.5 * u3 + 2 * u2 + 0.5 * u, b3 = 0.5 * u3 - 0.5 * u2;
      const d0 = -1.5 * u2 + 2 * u - 0.5, d1 = 4.5 * u2 - 5 * u, d2 = -4.5 * u2 + 4 * u + 0.5, d3 = 1.5 * u2 - u;
      const x = p0[0] * b0 + p1[0] * b1 + p2[0] * b2 + p3[0] * b3, y = p0[1] * b0 + p1[1] * b1 + p2[1] * b2 + p3[1] * b3, z = p0[2] * b0 + p1[2] * b1 + p2[2] * b2 + p3[2] * b3;
      const R = p1[3] + (p2[3] - p1[3]) * u;
      let tx = p0[0] * d0 + p1[0] * d1 + p2[0] * d2 + p3[0] * d3, ty = p0[1] * d0 + p1[1] * d1 + p2[1] * d2 + p3[1] * d3, tz = p0[2] * d0 + p1[2] * d1 + p2[2] * d2 + p3[2] * d3;
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const dd = ux * tx + uy * ty + uz * tz; ux -= dd * tx; uy -= dd * ty; uz -= dd * tz;
      const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      const uu = i / rings;
      for (let pi = 0; pi < parts.length; pi++) {
        const p = parts[pi], ca = p.a0 + p.tw * uu, cc = Math.cos(ca), sc = Math.sin(ca);
        const cx = x + (ux * cc + vx * sc) * p.off * R, cy = y + (uy * cc + vy * sc) * p.off * R, cz = z + (uz * cc + vz * sc) * p.off * R;
        const r = p.rr * R;
        for (let s = 0; s < p.sides; s++) {
          const a = s / p.sides * Math.PI * 2 + (p.lob ? 0 : ca), cs = Math.cos(a), sn = Math.sin(a);
          const rx = ux * cs + vx * sn, ry = uy * cs + vy * sn, rz = uz * cs + vz * sn;
          const o = (p.base + i * p.sides + s) * 3;
          if (p.lob) {
            const lb = lobe(a, uu), dl = dlobe(a, uu) / lb;
            const qx = -ux * sn + vx * cs, qy = -uy * sn + vy * cs, qz = -uz * sn + vz * cs;
            pos[o] = cx + rx * r * lb; pos[o + 1] = cy + ry * r * lb; pos[o + 2] = cz + rz * r * lb;
            const nx = rx - qx * dl, ny = ry - qy * dl, nz = rz - qz * dl, nl = Math.hypot(nx, ny, nz);
            nor[o] = nx / nl; nor[o + 1] = ny / nl; nor[o + 2] = nz / nl;
          } else {
            pos[o] = cx + rx * r; pos[o + 1] = cy + ry * r; pos[o + 2] = cz + rz * r;
            nor[o] = rx; nor[o + 1] = ry; nor[o + 2] = rz;
          }
          tan[o] = tx; tan[o + 1] = ty; tan[o + 2] = tz;
        }
      }
      if (i === rings) { endPos.set(x, y, z); endDir.set(tx, ty, tz); }
    }
    aPos.needsUpdate = true; aNor.needsUpdate = true; aTan.needsUpdate = true;
  }
  return { mesh, update, endPos, endDir, vertexCount: nv };
}

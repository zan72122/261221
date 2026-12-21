// 金色の長い髪：厚みのある房（立体チューブ）を分け目から流して重ねる
import * as THREE from '../lib/three.module.js';
import { TubeBatch, spline } from './strands.js';
import { rng, GLSL_NOISE } from './util.js';
import { headSDF } from './headsdf.js';

const C = [0, 0.135, -0.05], RAD = [0.382, 0.388, 0.43];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function shell(d, lift, exact) {
  let rho = 1 / Math.hypot(d[0] / RAD[0], d[1] / RAD[1], d[2] / RAD[2]);
  if (exact) {
    // 実際の頭の表面（額・耳のふくらみ込み）まで外から探す
    let r = rho + 0.14;
    while (r > rho - 0.02 && headSDF(C[0] + d[0] * r, C[1] + d[1] * r, C[2] + d[2] * r) > 0) r -= 0.006;
    rho = Math.max(rho, r + 0.003);
  }
  const r = rho + lift;
  return [C[0] + d[0] * r, C[1] + d[1] * r, C[2] + d[2] * r];
}
const sstep = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

export const HAIR_PIVOT = [0, -0.3, -0.12];

export function buildHair(U) {
  const R = rng(2026);
  const tb = new TubeBatch();
  const PX = 0.06;   // 分け目（姫の左寄り）
  const partDir = (u, sgn) => { const b = (-50 + 105 * u) * Math.PI / 180; return norm([PX * 2.2 + sgn * 0.035, Math.cos(b), -Math.sin(b)]); };

  // 頭の上の弧（d0→d1→d2 の球面ベジェ）＋ 垂れる部分（絶対座標の制御点）
  function lock(d0, d1, d2, hang, o) {
    const pts = [], hints = [];
    const N1 = o.n1 || 9;
    for (let i = 0; i < N1; i++) {
      const t = i / (N1 - 1);
      const d = norm(mix3(mix3(d0, d1, t), mix3(d1, d2, t), t));
      const lift = o.lift0 + (o.lift1 - o.lift0) * sstep(0, 1, t) + (o.bump || 0) * Math.sin(t * Math.PI);
      pts.push(shell(d, lift, true)); hints.push(d);
    }
    { // 耳などの段差をならす
      for (let it = 0; it < 2; it++) for (let i = 1; i < pts.length - 1; i++) for (let c = 0; c < 3; c++) pts[i][c] = pts[i][c] * 0.5 + (pts[i - 1][c] + pts[i + 1][c]) * 0.25;
    }
    const last = pts[pts.length - 1];
    const hp = [pts[pts.length - 2], last, ...hang];
    const hs = spline(hp, 2 + hang.length * 7).slice(8);
    const wav = o.wave || 0, ph = R() * 6.28, wl = 2.2 + R() * 1.2;
    hs.forEach((p, i) => {
      const k = (i + 1) / hs.length;
      p[0] += Math.sin(k * wl * 6.28 + ph) * wav * k; p[2] += Math.cos(k * wl * 6.28 + ph) * wav * 0.7 * k;
      pts.push(p); hints.push(o.hint);
    });
    const n = pts.length, t0 = (N1 - 1) / (n - 1);
    const W = o.w, T = o.th;
    tb.add(pts, (t) => {
      const root = sstep(0, 0.06, t), tip = 1 - sstep(0.82, 1, t);
      const k = (0.45 + 0.55 * root) * (0.12 + 0.88 * tip);
      return [W * k, T * (0.5 + 0.5 * root) * (0.2 + 0.8 * tip)];
    }, 8, {
      attr: [R(), t0, o.layer || 0, o.front ? 1 : 0],
      hint: (t, i) => { const a = hints[i]; if (i < N1) return a; const b = hints[N1 - 1], m = sstep(0, 1, (i - N1 + 1) / 8); return norm(mix3(b, a, m)); },
    });
  }

  // --- 頭頂から左右へ流れて背中へ落ちる房 ---
  for (let layer = 0; layer < 2; layer++) {
    for (const sgn of [-1, 1]) {
      const M = 22;
      for (let i = 0; i < M; i++) {
        const u = (i + 0.5 + (R() - 0.5) * 0.7) / M;
        const d0 = partDir(u * 0.95 + 0.03, sgn);
        const g = (8 + 86 * Math.pow(u, 0.9) + (R() - 0.5) * 8) * Math.PI / 180;
        const d2 = norm([sgn * Math.cos(g) * 0.92, -0.42 - 0.1 * R(), -Math.sin(g) * 0.92]);
        const d1 = norm([(d0[0] + d2[0]) / 2 + sgn * 0.55, (d0[1] + d2[1]) / 2 + 0.22, (d0[2] + d2[2]) / 2 - 0.05 * (1 - u)]);
        const back = sstep(0.15, 0.95, u);
        const xs = (0.44 - 0.36 * back) * (0.85 + 0.3 * R());
        const zb = -0.3 - 0.07 * R() - 0.03 * layer;
        const p2 = shell(d2, 0.05);
        const len = 3.3 + R() * 1.3 + layer * 0.3;
        const hang = [
          [p2[0] * 0.55 + sgn * (xs + 0.04) * 0.45, -0.52, p2[2] * 0.6 + zb * 0.4 - 0.02],
          [sgn * (xs + 0.02), -0.98, zb],
          [sgn * xs * 1.06, -1.75, zb - 0.07],
          [sgn * xs * (1.0 + 0.2 * (R() - 0.5)), -2.6, zb - 0.1],
          [sgn * xs * (0.9 + 0.3 * (R() - 0.5)), -len, zb - 0.06],
        ];
        lock(d0, d1, d2, hang, { lift0: 0.032 + layer * 0.02, lift1: 0.075 + layer * 0.03 + R() * 0.015, bump: 0.055 + 0.03 * R(), w: 0.08 + R() * 0.03, th: 0.032 + R() * 0.01, wave: 0.035 + R() * 0.035, hint: [sgn * 0.25, 0, -1], layer: layer * 0.5 + R() * 0.3 });
      }
    }
  }
  // --- 後頭部のつむじから真下へ ---
  for (let i = 0; i < 26; i++) {
    const a = (R() - 0.5) * 2.0, sgn = a < 0 ? -1 : 1;
    const d0 = norm([Math.sin(a) * 0.35 + PX, 0.72 + R() * 0.2, -0.62 - R() * 0.2]);
    const d2 = norm([Math.sin(a) * 0.8, -0.5, -Math.cos(a) * 0.85]);
    const d1 = norm([(d0[0] + d2[0]) / 2, 0.1, -1]);
    const xs = Math.sin(a) * 0.36, zb = -0.34 - R() * 0.08;
    const len = 3.5 + R() * 1.4;
    const hang = [[xs * 0.9, -0.6, zb + 0.02], [xs, -1.05, zb], [xs * 1.05, -1.8, zb - 0.06], [xs * 1.05, -2.7, zb - 0.09], [xs * 0.95, -len, zb - 0.05]];
    lock(d0, d1, d2, hang, { lift0: 0.03, lift1: 0.08 + R() * 0.02, bump: 0.03, w: 0.08 + R() * 0.03, th: 0.03, wave: 0.035 + R() * 0.03, hint: [sgn * 0.1, 0, -1], layer: 0.6 + R() * 0.4 });
  }
  // --- 顔まわり：左右の前へ落ちる房 ---
  for (const sgn of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const u = 0.03 + i * 0.06 + R() * 0.02;
      const d0 = partDir(u, sgn);
      const d2 = norm([sgn * 0.9, -0.3 - 0.06 * i, 0.3 - 0.07 * i]);
      const d1 = norm([sgn * 0.62, 0.62, 0.42 - 0.06 * i]);
      const xo = 0.405 + 0.012 * i, zo = 0.1 - 0.035 * i;
      const len = 1.45 + R() * 0.35 + i * 0.15;
      const hang = [[sgn * (xo + 0.005), -0.42, zo], [sgn * (xo - 0.015), -0.78, zo + 0.02], [sgn * (xo - 0.07), -1.12, zo + 0.1], [sgn * (xo - 0.12 + 0.05 * (R() - 0.5)), -len, zo + 0.15]];
      lock(d0, d1, d2, hang, { lift0: 0.02, lift1: 0.04 + 0.01 * i, bump: 0.04, w: 0.06 + R() * 0.015, th: 0.028, wave: 0.045 + R() * 0.02, hint: [sgn * 0.9, 0, 0.35], layer: 0.2 + R() * 0.3, front: 1 });
    }
  }
  // --- 流し前髪：分け目から姫の右（-X）へ額の上を大きく流れ、こめかみで耳の前へ ---
  const toDir = (p) => norm([p[0] - C[0], p[1] - C[1], p[2] - C[2]]);
  for (let i = 0; i < 12; i++) {
    const k = i / 11;
    const d0 = partDir(0.0 + 0.17 * k + R() * 0.015, -1);
    const d2 = toDir([-0.37, 0.03 - 0.1 * k, 0.13 - 0.1 * k]);
    const M = toDir([-0.16 - 0.08 * k, 0.228 + 0.115 * k, 0.37 - 0.07 * k]);
    const d1 = norm([2 * M[0] - 0.5 * (d0[0] + d2[0]), 2 * M[1] - 0.5 * (d0[1] + d2[1]), 2 * M[2] - 0.5 * (d0[2] + d2[2])]);
    const xo = 0.405 + 0.008 * i, zo = 0.12 - 0.05 * k;
    const len = 0.9 + R() * 0.45 + 0.5 * k;
    const hang = [[-(xo + 0.005), -0.3, zo], [-(xo - 0.005), -0.58, zo - 0.01], [-(xo - 0.05), -len, zo + 0.03]];
    lock(d0, d1, d2, hang, { lift0: 0.03, lift1: 0.034, bump: 0.062 - 0.02 * k, w: 0.074 + R() * 0.015, th: 0.034, wave: 0.02, hint: [-0.9, 0, 0.4], layer: R() * 0.2, front: 1, n1: 13 });
  }
  // --- 左（+X）の短い流れ（額の端を少しだけ覆う）---
  for (let i = 0; i < 6; i++) {
    const k = i / 5;
    const d0 = partDir(0.0 + 0.15 * k, 1);
    const d2 = toDir([0.37, 0.03 - 0.1 * k, 0.13 - 0.1 * k]);
    const M = toDir([0.24 + 0.04 * k, 0.3 + 0.07 * k, 0.31 - 0.07 * k]);
    const d1 = norm([2 * M[0] - 0.5 * (d0[0] + d2[0]), 2 * M[1] - 0.5 * (d0[1] + d2[1]), 2 * M[2] - 0.5 * (d0[2] + d2[2])]);
    const xo = 0.405 + 0.008 * i, zo = 0.12 - 0.05 * k;
    const len = 0.9 + R() * 0.45 + 0.4 * k;
    const hang = [[xo + 0.005, -0.3, zo], [xo - 0.005, -0.58, zo - 0.01], [xo - 0.05, -len, zo + 0.03]];
    lock(d0, d1, d2, hang, { lift0: 0.03, lift1: 0.034, bump: 0.05, w: 0.07 + R() * 0.014, th: 0.032, wave: 0.02, hint: [0.9, 0, 0.4], layer: R() * 0.2, front: 1, n1: 12 });
  }

  const geo = tb.build();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, envMapIntensity: 0.22 });
  const HU = {
    uSwing: { value: new THREE.Vector3(0, 0, 0) },   // x: 後ろへ振れる角, y: 横へ振れる角, z: 広がり
    uWind: { value: 1 },
    uHairA: { value: new THREE.Color(0xdb9a22) }, uHairB: { value: new THREE.Color(0xffc640) }, uHairC: { value: new THREE.Color(0xffe79a) },
  };
  const vertPars = `
    attribute vec4 aStrand; attribute vec3 aTan;
    uniform vec3 uSwing; uniform float uWind; uniform float uTime;
    varying vec4 vStrand; varying vec3 vTanV; varying vec2 vHuv; varying float vDepth;
    vec3 hairBend(vec3 p, out mat3 rm) {
      float free = smoothstep(aStrand.y, aStrand.y + .12, uv.y);
      float h = clamp((${HAIR_PIVOT[1].toFixed(2)} - p.y) / 3.6, 0., 1.);
      float amp = free * pow(h, 1.25) * mix(1., .35, aStrand.w);
      float ph = aStrand.x * 6.283;
      float w1 = sin(uTime * .9 + ph + h * 3.) * .035 + sin(uTime * 1.7 + ph * 1.7 + h * 5.) * .018;
      float w2 = sin(uTime * .75 + ph * 1.3 + h * 2.5) * .04 + sin(uTime * 2.1 + ph + h * 6.) * .014;
      float ax = (uSwing.x + w1 * uWind) * amp;
      float az = (uSwing.y + w2 * uWind) * amp;
      vec3 q = p - vec3(${HAIR_PIVOT[0].toFixed(2)}, ${HAIR_PIVOT[1].toFixed(2)}, ${HAIR_PIVOT[2].toFixed(2)});
      q.xz *= 1. + uSwing.z * amp;
      float cx = cos(ax), sx = sin(ax), cz = cos(az), sz = sin(az);
      mat3 rx = mat3(1., 0., 0., 0., cx, -sx, 0., sx, cx);
      mat3 rz = mat3(cz, sz, 0., -sz, cz, 0., 0., 0., 1.);
      rm = rz * rx;
      return rm * q + vec3(${HAIR_PIVOT[0].toFixed(2)}, ${HAIR_PIVOT[1].toFixed(2)}, ${HAIR_PIVOT[2].toFixed(2)});
    }`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, HU, { uTime: U.uTime });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + vertPars + '\nmat3 hRot;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 hBent = hairBend(position, hRot);
        objectNormal = hRot * objectNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = hBent;
        vStrand = aStrand; vHuv = uv; vDepth = position.y;
        vTanV = normalize(normalMatrix * (hRot * aTan));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vStrand; varying vec3 vTanV; varying vec2 vHuv; varying float vDepth;
        uniform vec3 uHairA, uHairB, uHairC;
        ${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float hStreak = vnoise(vec2(vHuv.x * 7. + vStrand.x * 91., vHuv.y * 1.2)) * .75 + vnoise(vec2(vHuv.x * 30. + vStrand.x * 37., vHuv.y * 3.)) * .25;
        vec3 hCol = mix(uHairA, uHairB, smoothstep(.0, .22, vHuv.y) * (.55 + .45 * vStrand.x));
        hCol = mix(hCol, uHairC, clamp(smoothstep(.35, 1., vHuv.y) * .4 + (hStreak - .5) * .35, 0., 1.));
        hCol *= .86 + .28 * hStreak;
        hCol *= mix(.78, 1., smoothstep(.0, .5, vStrand.z + .35));
        float hEdge = sin(vHuv.x * 6.2832);            // 房の外側面(>0)と内側面(<0)
        hCol *= mix(.7, 1., smoothstep(-.6, .3, hEdge));
        diffuseColor.rgb = hCol;
        totalEmissiveRadiance += hCol * vec3(1., .86, .62) * .2;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          // 毛流れに沿った異方性ハイライト（2本）
          vec3 T = normalize(vTanV);
          vec3 Vv = normalize(vViewPosition);
          float sh1 = (hStreak - .5) * .35;
          for (int li = 0; li < NUM_DIR_LIGHTS; li++) {
            vec3 L = directionalLights[li].direction;
            vec3 lc = mix(directionalLights[li].color, dot(directionalLights[li].color, vec3(.3333)) * vec3(1.15, .95, .7), .75);
            vec3 H = normalize(L + Vv);
            vec3 T1 = normalize(T + normal * (-.12 + sh1));
            vec3 T2 = normalize(T + normal * (.22 + sh1));
            float d1 = dot(T1, H), d2 = dot(T2, H);
            float s1 = pow(sqrt(max(0., 1. - d1 * d1)), 90.);
            float s2 = pow(sqrt(max(0., 1. - d2 * d2)), 22.);
            float nl = smoothstep(-.25, .5, dot(normal, L));
            reflectedLight.directSpecular += lc * nl * (s1 * .32 * vec3(1., .96, .86) + s2 * .26 * diffuseColor.rgb * (.6 + .8 * hStreak));
            // 逆光で縁が透ける
            float back = pow(clamp(dot(-L, Vv) * .5 + .5, 0., 1.), 2.) * pow(1. - abs(dot(normal, Vv)), 2.);
            reflectedLight.directDiffuse += lc * diffuseColor.rgb * back * .6;
          }
        }
        #endif`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;

  // 地肌を隠すキャップ（頭の殻を少しふくらませ、生え際より上だけ残す）
  const sg = new THREE.SphereGeometry(1, 56, 40);
  const sp = sg.attributes.position, keep = new Uint8Array(sp.count);
  for (let i = 0; i < sp.count; i++) {
    const d = norm([sp.getX(i), sp.getY(i), sp.getZ(i)]);
    const p = shell(d, 0.008);
    sp.setXYZ(i, p[0], p[1], p[2]);
    const ax = Math.abs(p[0]);
    let hl;                                   // 生え際の高さ
    if (p[2] > 0.08) hl = 0.07 + (p[2] - 0.08) * 1.55 - ax * 0.1;
    else if (p[2] > -0.08) hl = 0.07 - (0.08 - p[2]) * 0.6;
    else hl = -0.03 - (-0.08 - p[2]) * 1.0;
    keep[i] = p[1] > hl ? 1 : 0;
  }
  const idx = sg.index.array, nidx = [];
  for (let i = 0; i < idx.length; i += 3) if (keep[idx[i]] && keep[idx[i + 1]] && keep[idx[i + 2]]) nidx.push(idx[i], idx[i + 1], idx[i + 2]);
  sg.setIndex(nidx); sg.computeVertexNormals();
  const cap = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: 0xb8842e, roughness: 0.8 }));
  cap.castShadow = true;

  const group = new THREE.Group();
  group.add(cap, mesh);
  return { group, mesh, cap, uniforms: HU, locks: tb.count };
}

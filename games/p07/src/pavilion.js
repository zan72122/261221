// 灯室（石の東屋）: 床の敷石・ふちの石・柱・梁と丸天井、レンズと真鍮の台座。
// 石は「濡れて黒ずむ」: 雨の当たる側から染みが進み、乾いた所には雨粒の跡が増え、柱には水の筋が走り、床には水たまりと波紋ができる。
import * as THREE from '../lib/three.module.js';
import { L } from './shared.js';
import { GLSL_WORLD, worldUniforms } from './world.js';
import { Builder, lin, edged, weldNormals } from './geo.js';

const PILLAR_A = [-75, 15, 105, 195].map((d) => d * Math.PI / 180);
export const PILLARS = PILLAR_A.map((a) => [Math.sin(a) * L.PILLAR_R, -Math.cos(a) * L.PILLAR_R]);
const WINDFROM = [-0.96, -0.28];

function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function sstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

function floorAO(x, z) {
  let ao = 1; const r = Math.hypot(x, z);
  for (const [px, pz] of PILLARS) { const d = Math.hypot(x - px, z - pz); ao *= 1 - 0.5 * sstep(0.85, 0.36, d); }
  ao *= 1 - 0.32 * sstep(2.75, 3.04, r);
  ao *= 1 - 0.5 * sstep(0.75, 0.30, r);
  return ao;
}
function floorExpo(x, z) {
  const r = Math.hypot(x, z) + 1e-5; const wx = (x * WINDFROM[0] + z * WINDFROM[1]) / r; const sz = -z / r;
  return sstep(1.15, 3.0, r + 0.75 * Math.max(0, wx) + 0.3 * Math.max(0, sz));
}
function sideExpo(nx, nz, y) {
  const f = nx * WINDFROM[0] + nz * WINDFROM[1];
  return Math.min(1, Math.max(0, 0.34 + 0.66 * f) * (1 - 0.42 * Math.min(1, y / 3.3)) + 0.35 * sstep(0.5, 0.0, y));
}

function buildStone() {
  const B = new Builder();
  // ---- 床の敷石（同心円の輪。1 枚ずつ面取りした立体）
  const rings = [[0.36, 1.08, 8], [1.08, 1.82, 12], [1.82, 2.52, 17], [2.52, 3.04, 23]];
  const BEV = 0.017, GAP = 0.006, DEPTH = 0.020;
  let sid = 0;
  for (const [ri0, ro0, n] of rings) {
    for (let k = 0; k < n; k++) {
      sid++;
      const off = hash(sid * 3.3) * 0.5; // 輪ごとにずらす
      const a0 = (k + off * 0.0 + (rings.indexOf(rings.find((q) => q[0] === ri0)) % 2) * 0.5) / n * Math.PI * 2, a1 = a0 + Math.PI * 2 / n;
      const ri = ri0 + GAP, ro = ro0 - GAP; const rm = (ri + ro) / 2;
      const arc = (a1 - a0) * rm - 2 * GAP; const da = GAP / rm;
      const tilt = [(hash(sid * 1.7) - 0.5) * 0.006, (hash(sid * 2.9) - 0.5) * 0.006]; const lift = (hash(sid * 5.1) - 0.5) * 0.005;
      const tint = hash(sid * 7.7), rnd = hash(sid * 9.1);
      const us = edged(7, BEV / arc, 3), vs = edged(5, BEV / (ro - ri), 3);
      B.grid(us, vs, (u, v) => {
        const a = a0 + da + (a1 - a0 - 2 * da) * u, r = ri + (ro - ri) * v;
        const d = Math.min(Math.min(u, 1 - u) * arc, Math.min(v, 1 - v) * (ro - ri));
        const e = Math.min(1, d / BEV);
        let h = -DEPTH + DEPTH * Math.sin(e * Math.PI / 2);
        h += lift * e + ((u - 0.5) * tilt[0] + (v - 0.5) * tilt[1]) * e - 0.0025 * e * (1 - 4 * Math.max((u - 0.5) ** 2, (v - 0.5) ** 2));
        const x = Math.sin(a) * r, z = -Math.cos(a) * r;
        return { p: [x, h, z], c: [tint, floorAO(x, z) * (0.55 + 0.45 * e), floorExpo(x, z), rnd], st: [x, z] };
      }, true);
    }
  }
  // 目地の底
  B.grid(lin(49), lin(8), (u, v) => {
    const a = u * Math.PI * 2, r = 0.02 + 3.06 * v; const x = Math.sin(a) * r, z = -Math.cos(a) * r;
    return { p: [x, -DEPTH - 0.001, z], c: [0.3, 0.35 * floorAO(x, z), floorExpo(x, z), 0.5], st: [x, z] };
  }, true);
  // ---- ふちの石（低い縁石）。断面を角度方向に押し出す
  const NB = 27; const prof = [[3.045, -0.03], [3.045, 0.255], [3.052, 0.278], [3.075, 0.29], [3.27, 0.29], [3.293, 0.278], [3.30, 0.255], [3.30, -1.4]];
  const plen = [0]; for (let i = 1; i < prof.length; i++) plen.push(plen[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  const vsC = prof.map((_, i) => plen[i] / plen[plen.length - 1]);
  for (let k = 0; k < NB; k++) {
    const a0 = (k + 0.3) / NB * Math.PI * 2, a1 = a0 + Math.PI * 2 / NB; const da = 0.0022;
    const tint = hash(k * 12.7 + 4), rnd = hash(k * 3.1 + 9); const lift = (hash(k * 8.3) - 0.5) * 0.008;
    const us = edged(5, 0.02, 2);
    B.grid(us, vsC, (u, v) => {
      const a = a0 + da + (a1 - a0 - 2 * da) * u; const i = vsC.indexOf(v); const [r0, y0] = prof[i];
      const e = Math.min(1, Math.min(u, 1 - u) / 0.02);
      const inset = (1 - Math.sin(e * Math.PI / 2)) * 0.012;
      const top = y0 > 0.2 ? 1 : 0;
      const r = r0 + (r0 < 3.17 ? inset : -inset) * (i > 0 && i < prof.length - 1 ? 1 : 0.4), y = y0 - inset * top + lift * top;
      const x = Math.sin(a) * r, z = -Math.cos(a) * r;
      const nx = i < 2 ? -Math.sin(a) : Math.sin(a), nz = i < 2 ? Math.cos(a) : -Math.cos(a);
      const ex = top ? Math.max(0.8, floorExpo(x, z)) : Math.max(sideExpo(nx, nz, y), i >= 5 ? 1 : 0.55);
      return { p: [x, y, z], c: [tint, (0.6 + 0.4 * e) * (i === 0 ? 0.55 : 1), ex, rnd], st: [a * 3.17, r + y] };
    }, true);
  }
  // 縁石の目地の奥
  B.grid(lin(65), [0, 1], (u, v) => { const a = u * Math.PI * 2, r = 3.06; return { p: [Math.sin(a) * r, -0.03 + 0.30 * v, -Math.cos(a) * r], c: [0.2, 0.3, 0.8, 0.5], st: [a * 3, v] }; }, true);
  // ---- 柱（回転体: 礎盤・胴の継ぎ目・柱頭）
  const pp = [[0.0, 0.0], [0.40, 0.0], [0.40, 0.095], [0.388, 0.115], [0.335, 0.118], [0.345, 0.135], [0.362, 0.165], [0.345, 0.198], [0.305, 0.212], [0.288, 0.238], [0.302, 0.258], [0.288, 0.278], [0.258, 0.30]];
  const yS0 = 0.30, yS1 = 2.94; const drums = 5;
  for (let d = 0; d < drums; d++) {
    const ya = yS0 + (yS1 - yS0) * d / drums, yb = yS0 + (yS1 - yS0) * (d + 1) / drums;
    const rr = (y) => 0.258 - 0.034 * Math.pow((y - yS0) / (yS1 - yS0), 1.6);
    if (d > 0) { pp.push([rr(ya) - 0.009, ya - 0.006], [rr(ya) - 0.009, ya + 0.006], [rr(ya) - 0.002, ya + 0.016], [rr(ya), ya + 0.03]); }
    for (let s = 1; s <= 5; s++) { const y = ya + (yb - ya) * (0.06 + 0.88 * s / 5); pp.push([rr(y), y]); }
    if (d < drums - 1) pp.push([rr(yb) - 0.002, yb - 0.016]);
  }
  pp.push([0.224, 2.94], [0.243, 2.955], [0.243, 2.975], [0.226, 2.99], [0.232, 3.02], [0.27, 3.07], [0.335, 3.105], [0.36, 3.12], [0.398, 3.125], [0.405, 3.14], [0.405, 3.27], [0.395, 3.30], [0.0, 3.30]);
  const pl = [0]; for (let i = 1; i < pp.length; i++) pl.push(pl[i - 1] + Math.hypot(pp[i][0] - pp[i - 1][0], pp[i][1] - pp[i - 1][1]));
  const vsP = pp.map((_, i) => pl[i] / pl[pl.length - 1]);
  PILLARS.forEach(([px, pz], pi) => {
    const tint = hash(pi * 5.5 + 1);
    B.grid(lin(41), vsP, (u, v) => {
      const a = u * Math.PI * 2; const i = vsP.indexOf(v); const [r, y] = pp[i];
      const nx = Math.sin(a), nz = -Math.cos(a);
      const drum = Math.floor((y - yS0) / ((yS1 - yS0) / drums));
      const groove = (i > 12 && r < 0.2) ? 0.5 : 1;
      const ao = (y < 0.3 ? 0.75 + 0.25 * sstep(0.0, 0.3, y) : 1) * (y > 2.95 ? 0.85 : 1) * groove * (Math.abs(r - (0.258 - 0.034 * Math.pow(Math.max(0, (y - yS0) / (yS1 - yS0)), 1.6)) + 0.009) < 0.001 ? 0.45 : 1);
      return { p: [px + nx * r, y, pz + nz * r], c: [(tint + hash(drum * 3.3 + pi)) % 1, ao, sideExpo(nx, nz, y), hash(drum * 7.1 + pi * 2.3)], st: [a * 0.26 + pi * 3.7, y + pi * 1.3] };
    }, false);
  });
  // ---- 梁（下面と内側）と丸天井の内側
  const rp = [[3.46, 3.42], [3.44, 3.33], [3.36, 3.30], [2.74, 3.30], [2.72, 3.32], [2.72, 3.60], [2.70, 3.63]];
  for (let s = 1; s <= 14; s++) { const t = s / 14 * Math.PI / 2; rp.push([2.70 * Math.cos(t), 3.63 + 1.55 * Math.sin(t)]); }
  const rl = [0]; for (let i = 1; i < rp.length; i++) rl.push(rl[i - 1] + Math.hypot(rp[i][0] - rp[i - 1][0], rp[i][1] - rp[i - 1][1]));
  const vsR = rp.map((_, i) => rl[i] / rl[rl.length - 1]);
  B.grid(lin(97), vsR, (u, v) => {
    const a = u * Math.PI * 2; const i = vsR.indexOf(v); let [r, y] = rp[i];
    if (i > 6) { const rib = Math.pow(Math.abs(Math.cos(a * 4)), 24); r -= rib * 0.05; y -= rib * 0.03; }
    const blk = Math.floor(u * 20);
    return { p: [Math.sin(a) * r, y, -Math.cos(a) * r], c: [hash(blk * 2.2 + (i > 6 ? 7 : 0)), i < 2 ? 0.8 : 0.9, i < 2 ? 0.7 : 0.03, hash(blk * 4.1)], st: [a * 2.8, y + r] };
  }, true);
  return B.build();
}

function lathe(B, prof, seg, colorFn, flip = false, a0 = 0, a1 = Math.PI * 2) {
  const pl = [0]; for (let i = 1; i < prof.length; i++) pl.push(pl[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  const vs = prof.map((_, i) => pl[i] / pl[pl.length - 1]);
  B.grid(lin(seg + 1), vs, (u, v) => {
    const a = a0 + (a1 - a0) * u; const i = vs.indexOf(v); const [r, y] = prof[i];
    return { p: [Math.sin(a) * r, y, -Math.cos(a) * r], c: colorFn ? colorFn(i, a) : [1, 1, 1, 1], st: [a, y] };
  }, flip);
}

function buildBrass() {
  const B = new Builder();
  const y0 = L.LENS.y - L.LENS_H / 2, y1 = L.LENS.y + L.LENS_H / 2; // 2.0 .. 3.1
  // 台座
  const ped = [[0, 0.0], [L.PED_BASE_R, 0.0], [L.PED_BASE_R, 0.05], [L.PED_BASE_R - 0.02, 0.075], [0.27, 0.085], [0.25, 0.12], [0.20, 0.16], [0.165, 0.22], [0.15, 0.30], [0.145, 0.34], [0.158, 0.36], [0.158, 0.39], [0.142, 0.41],
    [L.PED_R + 0.004, 0.55], [L.PED_R, 0.9], [L.PED_R, 1.02], [L.PED_R + 0.02, 1.04], [L.PED_R + 0.02, 1.08], [L.PED_R, 1.10], [L.PED_R - 0.004, 1.5], [L.PED_R, 1.72], [0.15, 1.76], [0.17, 1.80], [0.24, 1.86], [0.40, 1.905], [0.52, 1.92], [0.555, 1.935], [0.555, y0 - 0.012], [0.535, y0], [0.0, y0]];
  lathe(B, ped, 48, () => [0.5, 1, 0, 0]);
  // 歯車の輪（台座の上、回す仕掛け）
  for (let k = 0; k < 36; k++) {
    const a = k / 36 * Math.PI * 2; const m = new THREE.Matrix4().makeRotationY(-a).multiply(new THREE.Matrix4().makeTranslation(0, 1.955, -0.565));
    B.add(new THREE.BoxGeometry(0.022, 0.026, 0.02), m, [0.2, 1, 0, 0]);
  }
  // 上下の輪と 8 本の縦桟
  const ring = (y, r, h, w) => lathe(B, [[r - w, y], [r + w * 0.3, y], [r + w, y + h * 0.25], [r + w, y + h * 0.75], [r + w * 0.3, y + h], [r - w, y + h], [r - w, y]], 64, () => [0.6, 1, 0, 0]);
  ring(y0, L.LENS_R + 0.012, 0.05, 0.022); ring(y1 - 0.05, L.LENS_R + 0.012, 0.05, 0.022); ring(L.LENS.y - 0.012, L.LENS_R + 0.016, 0.024, 0.012);
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) / 8 * Math.PI * 2; const m = new THREE.Matrix4().makeRotationY(-a).multiply(new THREE.Matrix4().makeTranslation(0, L.LENS.y, -(L.LENS_R + 0.014)));
    B.add(new THREE.CylinderGeometry(0.011, 0.011, L.LENS_H - 0.06, 8, 1), m, [0.6, 1, 0, 0]);
  }
  // ふたと頂の飾り
  const cap = [[L.LENS_R + 0.034, y1], [L.LENS_R + 0.034, y1 + 0.02], [0.44, y1 + 0.06], [0.30, y1 + 0.13], [0.16, y1 + 0.18], [0.07, y1 + 0.20], [0.05, y1 + 0.24], [0.075, y1 + 0.28], [0.06, y1 + 0.32], [0.0, y1 + 0.36]];
  lathe(B, cap, 48, () => [0.55, 1, 0, 0]);
  // 下ぶた（レンズの底。芯の受け）
  lathe(B, [[L.LENS_R, y0 + 0.012], [0.14, y0 + 0.012], [0.11, y0 + 0.022], [0.0, y0 + 0.022]], 48, () => [0.45, 1, 0, 0]);
  lathe(B, [[0.0, y1 - 0.03], [0.09, y1 - 0.03], [0.12, y1 - 0.012], [L.LENS_R, y1 - 0.012]], 48, () => [0.45, 1, 0, 0]);
  // 芯（髪を巻く軸）
  lathe(B, [[0.0, y0 + 0.02], [L.SPINDLE_R + 0.02, y0 + 0.02], [L.SPINDLE_R + 0.02, y0 + 0.035], [L.SPINDLE_R, y0 + 0.05], [L.SPINDLE_R, y1 - 0.05], [L.SPINDLE_R + 0.02, y1 - 0.035], [L.SPINDLE_R + 0.02, y1 - 0.02], [0, y1 - 0.02]], 20, () => [0.7, 1, 0, 0]);
  return B.build();
}

function buildGlass() {
  const B = new Builder();
  const y0 = L.LENS.y - L.LENS_H / 2 + 0.05, y1 = L.LENS.y + L.LENS_H / 2 - 0.05, R = L.LENS_R;
  // フレネルレンズ: 中央の凸レンズ帯の上下に、鋸歯のプリズムの輪が並ぶ
  const prof = []; const mid = L.LENS.y; const belt = 0.16;
  const NP = 9;
  for (let k = 0; k < NP; k++) { // 下のプリズム（下から上へ）
    const ya = y0 + (mid - belt - y0) * k / NP, yb = y0 + (mid - belt - y0) * (k + 1) / NP;
    prof.push([R - 0.012, ya + 0.002], [R + 0.022, ya + (yb - ya) * 0.25], [R - 0.012, yb - 0.002]);
  }
  for (let s = 0; s <= 10; s++) { const t = s / 10; const y = mid - belt + 2 * belt * t; prof.push([R - 0.012 + 0.052 * Math.sin(t * Math.PI), y]); }
  for (let k = 0; k < NP; k++) {
    const ya = mid + belt + (y1 - mid - belt) * k / NP, yb = mid + belt + (y1 - mid - belt) * (k + 1) / NP;
    prof.push([R - 0.012, ya + 0.002], [R + 0.022, ya + (yb - ya) * 0.75], [R - 0.012, yb - 0.002]);
  }
  lathe(B, prof, 96, (i) => [i / prof.length, 1, 0, 0]);
  return B.build();
}

export function createPavilion() {
  const group = new THREE.Group();
  const capA = new THREE.Vector4(L.PRINCESS.x, 0.2, L.PRINCESS.z, 0.26), capB = new THREE.Vector4(L.PRINCESS.x, 1.3, L.PRINCESS.z, 0);
  const rope = []; for (let i = 0; i < 4; i++) rope.push(new THREE.Vector4(0, -100, 0, 0));
  const stoneMat = new THREE.ShaderMaterial({
    uniforms: worldUniforms({ uCapA: { value: capA }, uCapB: { value: capB }, uRope: { value: rope } }),
    vertexShader: /* glsl */`
      in vec4 aC; in vec2 aST;
      out vec3 vW; out vec3 vN; out vec4 vC; out vec2 vST;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vC = aC; vST = aST; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_WORLD + /* glsl */`
      in vec3 vW; in vec3 vN; in vec4 vC; in vec2 vST;
      uniform vec4 uCapA; uniform vec4 uCapB; uniform vec4 uRope[4];
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float segSeg(vec3 p1, vec3 q1, vec3 p2, vec3 q2){
        vec3 d1 = q1 - p1, d2 = q2 - p2, r = p1 - p2;
        float a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2);
        float den = a * e - b * b;
        float s = den > 1e-6 ? clamp((b * f - c * e) / den, 0.0, 1.0) : 0.0;
        float t = (b * s + f) / e;
        if(t < 0.0){ t = 0.0; s = clamp(-c / a, 0.0, 1.0); } else if(t > 1.0){ t = 1.0; s = clamp((b - c) / a, 0.0, 1.0); }
        return length((p1 + d1 * s) - (p2 + d2 * t));
      }
      // 雨粒の輪（水たまりの波紋）
      vec2 ripples(vec2 p, float t){
        vec2 acc = vec2(0.0);
        for(int l = 0; l < 3; l++){
          vec2 q = p * (l == 0 ? 3.1 : (l == 1 ? 5.3 : 8.9)) + float(l) * 13.7;
          vec2 id = floor(q); vec2 f = fract(q) - 0.5;
          float h = h21(id + float(l) * 3.3);
          float ph = fract(t * (0.75 + 0.5 * h) + h * 7.0);
          vec2 c = (vec2(h21(id + 1.3), h21(id + 2.9)) - 0.5) * 0.5; vec2 d = f - c; float r = length(d) + 1e-4;
          float rr = ph * 0.48;
          float ring = sin((r - rr) * 55.0) * smoothstep(0.07, 0.0, abs(r - rr)) * (1.0 - ph) * (1.0 - ph);
          acc += d / r * ring;
        }
        return acc;
      }
      // 乾いた石に落ちた雨粒の跡（時間とともに増える）
      float dropMarks(vec2 p, float amt){
        float s = 0.0;
        for(int l = 0; l < 3; l++){
          vec2 q = p * (l == 0 ? 7.0 : (l == 1 ? 13.0 : 23.0)) + float(l) * 5.1;
          vec2 id = floor(q); vec2 f = fract(q) - 0.5;
          float h = h21(id + float(l) * 9.1);
          vec2 c = (vec2(h21(id + 4.2), h21(id + 7.7)) - 0.5) * 0.66; float r = length(f - c);
          float rad = 0.09 + 0.24 * h21(id + 9.1);
          s = max(s, smoothstep(rad, rad * 0.5, r) * smoothstep(h, h + 0.04, amt) * (0.6 + 0.4 * h21(id + 2.2)));
        }
        return s;
      }
      void main(){
        vec3 Ng = normalize(vN); vec3 V = normalize(cameraPosition - vW);
        float up = smoothstep(0.75, 0.97, Ng.y); float side = 1.0 - smoothstep(0.2, 0.6, abs(Ng.y));
        // ---- 石の地肌
        float n1 = texture(uNoise, vST * 0.31).r; float n2 = texture(uNoise, vST * 1.7 + 0.3).b; float n3 = texture(uNoise, vST * 6.3 + 0.7).b;
        float cell = texture(uNoise, vST * 2.4 + 0.15).g;
        vec3 base = mix(vec3(0.46, 0.44, 0.41), vec3(0.70, 0.66, 0.59), n1 * 0.7 + vC.r * 0.3);
        base *= 0.80 + 0.30 * n2; base *= 0.90 + 0.20 * n3;
        base *= 1.0 - 0.22 * smoothstep(0.80, 0.98, cell);              // 細いひび・気孔
        base = mix(base, base * vec3(0.80, 0.88, 0.70), smoothstep(0.62, 0.9, n2) * 0.35 * vC.b); // 雨の当たる側の苔じみ
        // 凹凸
        vec2 gb = (texture(uNoiseG, vST * 1.25).rg * 2.0 - 1.0) * 0.5 + (texture(uNoiseG, vST * 4.7 + 0.4).rg * 2.0 - 1.0) * 0.35;
        vec3 T = normalize(cross(vec3(0.0, 1.0, 0.001), Ng) + vec3(1e-4, 0.0, 0.0)); vec3 Bt = cross(Ng, T);
        vec3 N = normalize(Ng + (T * gb.x + Bt * gb.y) * 0.16);
        // ---- 濡れ: 当たりの強い所から染みが進む
        float expo = vC.b;
        float arr = 1.0 - expo * (0.50 + 0.50 * n1) - 0.10 * (n2 - 0.5);
        float front = uWet * 1.22;
        float wet = smoothstep(arr - 0.11, arr + 0.05, front);
        // 染みの先端のにじみ（濃い縁）
        float rim = smoothstep(arr - 0.11, arr - 0.02, front) * (1.0 - smoothstep(arr - 0.02, arr + 0.10, front));
        // 乾いた所の雨粒の跡
        float marks = dropMarks(vST, sat(uWet * 1.9 * (0.25 + expo * 1.4))) * up * (1.0 - wet);
        // 柱を伝う水の筋
        float colN = texture(uNoise, vec2(vST.x * 2.9, 0.37 + floor(vST.y * 0.0))).b;
        float colM = smoothstep(0.60, 0.70, colN) * (1.0 - smoothstep(0.74, 0.84, colN));
        float flow = texture(uNoise, vec2(vST.x * 1.3, vST.y * 0.42 + uTime * 0.50)).r;
        float riv = colM * side * smoothstep(0.25, 0.7, expo) * sat(uWet * 2.2 - 0.3);
        float rivWet = riv * (0.55 + 0.45 * smoothstep(0.42, 0.6, flow) * uRainAmt);
        float w = max(max(wet, marks * 0.85), rivWet);
        // 水たまり（平らな所の低い部分に水がたまる）
        float low = smoothstep(0.56, 0.36, n1 * 0.62 + n2 * 0.38) + smoothstep(0.55, 0.2, vC.g) * 0.6;
        float puddle = up * wet * sat(low) * smoothstep(0.25, 0.7, uWet * (0.4 + expo));
        vec2 rp = ripples(vST, uTime) * uRainAmt * expo;
        N = normalize(mix(N, Ng, puddle * 0.92) + vec3(rp.x, 0.0, rp.y) * 0.30 * max(puddle, wet * up * 0.35));
        N = normalize(N + T * (smoothstep(0.42, 0.6, flow) - 0.5) * riv * 0.5);
        vec3 alb = base * mix(1.0, 0.36, w) * mix(vec3(1.0), vec3(0.90, 0.97, 1.06), w);
        alb *= 1.0 - 0.22 * rim;
        float gloss = mix(0.10, 0.62, w); gloss = mix(gloss, 0.97, puddle); gloss = max(gloss, rivWet * 0.9);
        float ao = vC.g;
        // ---- 光
        vec3 Lk; vec3 key = lensIrr(vW, Lk);
        // レンズの下ぶたと台座が真下を隠す
        float rAx = length(vW.xz);
        key *= mix(1.0, smoothstep(0.45, 1.75, rAx), smoothstep(1.9, 1.2, vW.y));
        // 姫の影（レンズの点光源から）
        float sd = segSeg(vW + Ng * 0.03, uLensPos, uCapA.xyz, uCapB.xyz);
        key *= mix(0.10, 1.0, smoothstep(uCapA.w * 0.8, uCapA.w * 1.9, sd));
        float nl = max(dot(N, Lk), 0.0);
        vec3 moonE = uMoonCol * uMoonLocal * 0.9;
        float nm = max(dot(N, uMoonDir), 0.0);
        vec3 flashE = vec3(0.55, 0.66, 1.0) * uFlash * 0.9;
        float nf = max(dot(N, uFlashDir), 0.0) * 0.7 + 0.3;
        vec3 amb = ambientIrr(N) * 1.5;
        vec3 ropeE = vec3(0.0);
        for(int i = 0; i < 4; i++){ vec3 d = uRope[i].xyz - vW; float d2 = dot(d, d); ropeE += vec3(1.0, 0.72, 0.36) * (uRope[i].w * (0.35 + 0.65 * max(dot(N, d * inversesqrt(d2)), 0.0)) / (0.25 + d2 * 2.2)); }
        vec3 col = alb * (key * nl + moonE * nm + flashE * nf + (amb + ropeE) * ao);
        // 照り返し（濡れた石と水たまり）
        float shin = mix(8.0, 420.0, gloss * gloss);
        vec3 Hk = normalize(Lk + V); vec3 Hm = normalize(uMoonDir + V);
        float F0 = mix(0.02, 0.05, w);
        float F = F0 + (1.0 - F0) * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        float specN = (shin + 2.0) * 0.125;
        col += key * (pow(max(dot(N, Hk), 0.0), shin) * specN * nl * mix(0.02, 0.5, gloss) * ao);
        col += moonE * (pow(max(dot(N, Hm), 0.0), shin) * specN * nm * mix(0.02, 0.5, gloss));
        for(int i = 0; i < 4; i++){ vec3 d = normalize(uRope[i].xyz - vW); col += vec3(1.0, 0.72, 0.36) * uRope[i].w * pow(max(dot(reflect(-V, N), d), 0.0), mix(6.0, 90.0, gloss)) * gloss * 0.6 * up; }
        vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.03;
        col += skyLow(normalize(R), vW) * F * gloss * gloss * (0.4 + 0.6 * ao) * 1.6;
        // 筋を流れる水のきらめき
        col += key * rivWet * smoothstep(0.5, 0.62, flow) * 0.06 * nl;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const stone = new THREE.Mesh(buildStone(), stoneMat); stone.frustumCulled = false; group.add(stone);

  const brassMat = new THREE.ShaderMaterial({
    uniforms: worldUniforms({}),
    vertexShader: /* glsl */`
      in vec4 aC; out vec3 vW; out vec3 vN; out vec4 vC;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vC = aC; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_WORLD + /* glsl */`
      in vec3 vW; in vec3 vN; in vec4 vC;
      void main(){
        vec3 N = normalize(vN); vec3 V = normalize(cameraPosition - vW);
        float pat = texture(uNoise, vW.xz * 1.3 + vW.y * vec2(0.9, 1.7)).b;
        vec3 alb = mix(vec3(0.30, 0.19, 0.07), vec3(0.62, 0.43, 0.17), vC.r) * (0.65 + 0.6 * pat);
        alb = mix(alb, vec3(0.16, 0.28, 0.23), smoothstep(0.70, 0.92, pat) * 0.22); // 緑青
        vec3 Lk; vec3 key = lensIrr(vW, Lk);
        // 光源はレンズの胴全体なので、近くでは回り込む
        float nl = sat(dot(N, Lk) * 0.6 + 0.4);
        vec3 H = normalize(Lk + V);
        vec3 R = reflect(-V, N);
        vec3 env = skyLow(normalize(vec3(R.x, abs(R.y) + 0.05, R.z)), vW) * 2.0 + LENS_COL * uLensGlow * (0.04 + 0.10 * sat(R.y));
        float F = 0.55 + 0.45 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 col = alb * (key * nl * 0.22 + ambientIrr(N) * 1.2 + uMoonCol * uMoonLocal * max(dot(N, uMoonDir), 0.0) * 0.6);
        col += alb * F * (env + key * (pow(max(dot(N, H), 0.0), 50.0) * 1.6 + pow(max(dot(N, H), 0.0), 6.0) * 0.10));
        col += alb * vec3(0.55, 0.66, 1.0) * uFlash * 0.5;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const brass = new THREE.Mesh(buildBrass(), brassMat); brass.frustumCulled = false; group.add(brass);

  const glassMat = new THREE.ShaderMaterial({
    uniforms: worldUniforms({}), transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    vertexShader: /* glsl */`
      in vec4 aC; out vec3 vW; out vec3 vN; out vec4 vC;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vC = aC; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_WORLD + /* glsl */`
      in vec3 vW; in vec3 vN; in vec4 vC;
      void main(){
        vec3 N = normalize(vN); vec3 V = normalize(cameraPosition - vW);
        if(!gl_FrontFacing) N = -N;
        float nv = abs(dot(N, V));
        float fr = pow(1.0 - nv, 2.2);
        // プリズムの面が芯の光をつかまえて光る: 面の向きが視線と芯を結ぶ向きに近いほど明るい
        vec3 toAxis = normalize(vec3(-vW.x, 0.0, -vW.z));
        float catchL = pow(sat(dot(reflect(-V, N), toAxis) * 0.5 + 0.5), 3.0);
        float band = 0.5 + 0.5 * sin(vC.r * 190.0);
        vec3 glow = LENS_COL * uLensGlow * (0.03 + 0.30 * catchL + 0.16 * fr) * (0.6 + 0.4 * band);
        glow += vec3(1.0, 0.90, 0.70) * uLit * (0.9 * catchL * catchL * (0.5 + 0.5 * band) + 0.06);
        vec3 R = reflect(-V, N);
        vec3 refl = skyLow(normalize(vec3(R.x, abs(R.y) + 0.05, R.z)), vW) * (0.3 + fr * 2.0);
        refl += uMoonCol * uMoonLocal * pow(max(dot(N, normalize(uMoonDir + V)), 0.0), 120.0) * 3.0;
        float a = 0.06 + 0.30 * fr;
        gl_FragColor = vec4(vec3(0.55, 0.75, 0.72) * a * 0.08 + glow * 0.55 + refl * 0.5, a);
      }`,
  });
  const glass = new THREE.Mesh(buildGlass(), glassMat); glass.frustumCulled = false; glass.renderOrder = 20; group.add(glass);

  return {
    group, stoneMat, brassMat, glassMat, capA, capB, rope,
    setPrincess(x, z) { capA.x = capB.x = x; capA.z = capB.z = z; },
  };
}

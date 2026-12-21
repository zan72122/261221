// 姫の長い髪（世界側）: 腰の房の先 → スカートをつたって床へ → 濡れた石の上をゆるく這う →
// 真鍮の台座を巻きのぼる → レンズの芯に巻きつくコイル。三つ編みの立体メッシュ。
// 質感は姫の髪と同じ式（princess/hair.js の hairShade）を使い、光の脈が根元からレンズへ流れる。
import * as THREE from '../lib/three.module.js';
import { U, L, GLSL_LIGHT_DECL, sharedUniforms, LIGHT_UNIFORM_NAMES } from './shared.js';
import { GLSL_HAIR, HAIR_U } from './princess/hair.js';
import { GLSL_LIGHT_FN } from './princess/skin.js';
import { BD, skirtRadius } from './princess/bodydef.js';
import { FD } from './princess/facedef.js';
import { Builder } from './geo.js';

const TAU = Math.PI * 2;
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 三つ編みの寸法
const BR = { a: 0.0200, b: 0.0090, rB: 0.0168, rN: 0.0128, period: 0.118 };
const HALF_W = BR.a + BR.rB, HALF_T = BR.b + BR.rN;
const FLOOR_Y = HALF_T + 0.002;

// 台座の輪郭（pavilion.js の ped と同じ）から半径を引く
const PED = [[0.34, 0], [0.34, 0.05], [0.32, 0.075], [0.27, 0.085], [0.25, 0.12], [0.20, 0.16], [0.165, 0.22], [0.15, 0.30], [0.145, 0.34], [0.158, 0.36], [0.158, 0.39], [0.142, 0.41],
  [0.134, 0.55], [0.13, 0.9], [0.13, 1.02], [0.15, 1.04], [0.15, 1.08], [0.13, 1.10], [0.126, 1.5], [0.13, 1.72], [0.15, 1.76], [0.17, 1.80], [0.24, 1.86], [0.40, 1.905]];
function pedR0(y) { if (y <= 0) return PED[0][0]; for (let i = 1; i < PED.length; i++) if (y <= PED[i][1]) { const a = PED[i - 1], b = PED[i]; const k = (y - a[1]) / Math.max(1e-6, b[1] - a[1]); return a[0] + (b[0] - a[0]) * k; } return PED[PED.length - 1][0]; }
function pedR(y) { let r = 0; for (let k = -3; k <= 1; k++) r = Math.max(r, pedR0(y + k * 0.012)); return r; }

// ---- 経路（密な折れ線）: { p:[x,y,z], n:[x,y,z] } の列と通し長さ
function catmull(pts, per = 20) {
  const out = []; const m = pts.length - 1;
  for (let k = 0; k < m; k++) {
    const p0 = pts[Math.max(k - 1, 0)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(k + 2, m)];
    for (let i = 0; i < per; i++) {
      const u = i / per, u2 = u * u, u3 = u2 * u;
      const b0 = -0.5 * u3 + u2 - 0.5 * u, b1 = 1.5 * u3 - 2.5 * u2 + 1, b2 = -1.5 * u3 + 2 * u2 + 0.5 * u, b3 = 0.5 * u3 - 0.5 * u2;
      const q = { p: [0, 0, 0], n: [0, 0, 0] };
      for (let c = 0; c < 3; c++) { q.p[c] = p0.p[c] * b0 + p1.p[c] * b1 + p2.p[c] * b2 + p3.p[c] * b3; q.n[c] = p1.n[c] + (p2.n[c] - p1.n[c]) * u; }
      out.push(q);
    }
  }
  out.push(pts[m]);
  return out;
}
function makePath(dense) {
  const n = dense.length; const S = new Float32Array(n);
  for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(dense[i].p[0] - dense[i - 1].p[0], dense[i].p[1] - dense[i - 1].p[1], dense[i].p[2] - dense[i - 1].p[2]);
  const len = S[n - 1]; let hint = 0;
  const P = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3();
  function raw(s, out, on) {
    s = Math.min(len, Math.max(0, s));
    if (S[hint] > s) hint = 0;
    while (hint < n - 2 && S[hint + 1] < s) hint++;
    const a = dense[hint], b = dense[hint + 1]; const k = (s - S[hint]) / Math.max(1e-9, S[hint + 1] - S[hint]);
    out.set(a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k);
    if (on) on.set(a.n[0] + (b.n[0] - a.n[0]) * k, a.n[1] + (b.n[1] - a.n[1]) * k, a.n[2] + (b.n[2] - a.n[2]) * k);
  }
  const A = new THREE.Vector3(), C = new THREE.Vector3();
  // s での位置と枠（T: 進む向き, N: 薄い向き＝面の外向き, B: 幅の向き）
  function frame(s) {
    raw(s, P, N); const e = 0.012; raw(s - e, A); raw(s + e, C); T.copy(C).sub(A).normalize();
    N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-8) N.set(0, 1, 0); N.normalize(); B.crossVectors(T, N).normalize();
    return { P, T, N, B };
  }
  return { len, frame, pos(s, out) { raw(s, out); return out; } };
}

// ---- 三つ編みのメッシュ
function buildBraid(path, s0, s1, g0, g1, { per = 14, sides = 10, topLen = 0, phase0 = 0 } = {}) {
  const n = Math.max(8, Math.ceil((s1 - s0) / BR.period * per));
  const nv = 3 * (n + 1) * sides;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), tan = new Float32Array(nv * 3), hu = new Float32Array(nv * 4), top = new Float32Array(nv);
  const idx = new Uint32Array(3 * n * sides * 6);
  const c0 = new THREE.Vector3(), c1 = new THREE.Vector3(), c = new THREE.Vector3(), Ts = new THREE.Vector3(), Nn = new THREE.Vector3(), Bn = new THREE.Vector3(), d = new THREE.Vector3(), nn = new THREE.Vector3();
  const center = (k, s, out) => {
    const f = path.frame(s); const ph = TAU * (s - s0) / BR.period + phase0 + TAU * k / 3;
    return out.copy(f.P).addScaledVector(f.B, BR.a * Math.sin(ph)).addScaledVector(f.N, BR.b * Math.sin(2 * ph));
  };
  let vi = 0, ii = 0;
  for (let k = 0; k < 3; k++) {
    const base = vi;
    for (let i = 0; i <= n; i++) {
      const s = s0 + (s1 - s0) * i / n; const e = 0.004;
      center(k, s - e, c0); center(k, s + e, c1); Ts.copy(c1).sub(c0).normalize();
      const f = path.frame(s); center(k, s, c);
      Nn.copy(f.N).addScaledVector(Ts, -f.N.dot(Ts)).normalize(); Bn.crossVectors(Ts, Nn).normalize();
      const g = g0 + (g1 - g0) * i / n;
      const tw = topLen > 0 ? Math.pow(1 - Math.min(1, (s - s0) / topLen), 2) : 0;
      // 編み目のふくらみ: 表に出ている所で太く、くぐる所で細く
      const ph = TAU * (s - s0) / BR.period + phase0 + TAU * k / 3; const over = 0.5 + 0.5 * Math.sin(2 * ph);
      const fat = 0.90 + 0.16 * over;
      for (let j = 0; j < sides; j++) {
        const al = TAU * j / sides; const ca = Math.cos(al), sa = Math.sin(al);
        const lobe = 1 + 0.07 * Math.sin(4 * al + s * 31 + k * 2.1) + 0.045 * Math.sin(7 * al - s * 23 + k);
        const rb = BR.rB * fat * lobe, rn = BR.rN * fat * lobe;
        const o = vi * 3;
        const x = c.x + Bn.x * ca * rb + Nn.x * sa * rn, y = c.y + Bn.y * ca * rb + Nn.y * sa * rn, z = c.z + Bn.z * ca * rb + Nn.z * sa * rn;
        pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
        nn.set(Bn.x * ca / rb + Nn.x * sa / rn, Bn.y * ca / rb + Nn.y * sa / rn, Bn.z * ca / rb + Nn.z * sa / rn).normalize();
        nor[o] = nn.x; nor[o + 1] = nn.y; nor[o + 2] = nn.z; tan[o] = Ts.x; tan[o + 1] = Ts.y; tan[o + 2] = Ts.z;
        // 影: 編みの芯に近い面・内向きの面ほど暗く
        d.set(x - f.P.x, y - f.P.y, z - f.P.z); d.addScaledVector(f.T, -d.dot(f.T)); const dl = d.length();
        const ao = (0.22 + 0.78 * sst(0.006, HALF_W * 0.85, dl)) * (0.55 + 0.45 * Math.max(0, nn.dot(d) / Math.max(dl, 1e-5)));
        const h = vi * 4; hu[h] = al * 28 + k * 211 + s * 2.5; hu[h + 1] = g; hu[h + 2] = tw * 0.12; hu[h + 3] = Math.min(1, ao + 0.05);
        top[vi] = tw; vi++;
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < sides; j++) {
      const a = base + i * sides + j, b = base + i * sides + (j + 1) % sides, cc = a + sides, dd = b + sides;
      idx[ii++] = a; idx[ii++] = dd; idx[ii++] = b; idx[ii++] = a; idx[ii++] = cc; idx[ii++] = dd;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('aTan', new THREE.BufferAttribute(tan, 3)); geo.setAttribute('aHU', new THREE.BufferAttribute(hu, 4)); geo.setAttribute('aTop', new THREE.BufferAttribute(top, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}

// 髪のマテリアル（姫の髪と同じ色の式。上端だけ姫の動きについていく）
function ropeMaterial(opts = {}) {
  const uTopOff = { value: new THREE.Vector3() };
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms(LIGHT_UNIFORM_NAMES), ...HAIR_U, uHeadCenter: { value: new THREE.Vector3(0, 1.4, 0) },
      uLitBoost: { value: opts.lit ?? 0 }, uGlowMul: { value: opts.glow ?? 1 }, uTopOff },
    side: opts.side ?? THREE.FrontSide,
    vertexShader: /* glsl */`
      uniform float uTime; uniform vec3 uWind; uniform float uGust; uniform vec3 uTopOff;
      attribute vec3 aTan; attribute vec4 aHU; attribute float aTop;
      varying vec3 vWPos; varying vec3 vWNor; varying vec3 vWTan; varying vec4 vHU;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0);
        w.xyz += uTopOff * aTop;
        float sw = aHU.z;
        if (sw > 0.0) { float ph = dot(w.xyz, vec3(3.1, 2.3, 2.7)); w.xyz += (uWind / max(length(uWind), 1e-3)) * (sin(uTime * 2.1 + ph) * 0.5 + 0.5) * sw * (0.3 + 0.7 * uGust) * 0.25; }
        vWPos = w.xyz; vWNor = normalize(mat3(modelMatrix) * normal); vWTan = normalize(mat3(modelMatrix) * aTan); vHU = aHU;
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
        vec3 N = normalize(vWNor); if (!gl_FrontFacing) N = -N;
        vec3 col = hairShade(vWPos, normalize(vWTan), N, normalize(cameraPosition - vWPos), vHU, uLitBoost, uGlowMul);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  mat.userData.uTopOff = uTopOff;
  return mat;
}

// リボン（しゅす）の小さなマテリアル
function ribbonMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms(LIGHT_UNIFORM_NAMES) },
    vertexShader: /* glsl */`
      attribute vec4 aC; varying vec3 vW; varying vec3 vN; varying vec3 vCol;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vCol = aC.rgb; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      precision highp float;
      ${GLSL_LIGHT_DECL}
      varying vec3 vW; varying vec3 vN; varying vec3 vCol;
      void main(){
        vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N; vec3 V = normalize(cameraPosition - vW);
        vec3 Lk; vec3 key = lensIrr(vW, Lk);
        float nl = clamp((dot(N, Lk) + 0.35) / 1.35, 0.0, 1.0);
        vec3 col = vCol * (key * nl + ambientIrr(N) * 1.6 + uMoonCol * uMoonLocal * clamp((dot(N, uMoonDir) + 0.4) / 1.4, 0.0, 1.0) * 0.7 + vec3(1.0, 0.76, 0.40) * uHairGlow * 0.55);
        vec3 H = normalize(Lk + V); col += key * pow(max(dot(N, H), 0.0), 38.0) * 0.35 * mix(vCol, vec3(1.0), 0.5);
        col += vCol * uAmbSky * 2.0 * pow(1.0 - max(dot(N, V), 0.0), 3.0);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide,
  });
}

// path 上の s に、三つ編みをくるむリボンの帯（二重巻き）と蝶結びを置く
function addRibbon(B, path, s, col, bow = true, rw = HALF_W + 0.003, rt = HALF_T + 0.003) {
  const f = path.frame(s); const P = f.P.clone(), T = f.T.clone(), N = f.N.clone(), Bv = f.B.clone();
  const at = (b, t, n) => [P.x + Bv.x * b + T.x * t + N.x * n, P.y + Bv.y * b + T.y * t + N.y * n, P.z + Bv.z * b + T.z * t + N.z * n];
  const us = []; for (let i = 0; i <= 32; i++) us.push(i / 32);
  // 帯: だ円の輪を 2 本（少しふくらんだ断面）
  const wraps = bow ? [-0.011, 0.011] : [-0.008, 0.008];
  for (const t0 of wraps) {
    const vs = [0, 0.2, 0.5, 0.8, 1];
    B.grid(us, vs, (u, v) => { const a = u * TAU, bul = 1 + 0.07 * Math.sin(v * Math.PI); return { p: at(Math.cos(a) * rw * bul, t0 + (v - 0.5) * 0.019, Math.sin(a) * rt * bul), c: col }; });
  }
  if (!bow) { B.add(new THREE.SphereGeometry(0.008, 10, 8), new THREE.Matrix4().makeTranslation(...at(0, 0, rt + 0.004)), col); return; }
  // 蝶結び: 左右の羽（平たい輪）・結び目・たれ。表は N 側、たれは T（下）へ
  const z0 = rt + 0.009; const vs3 = [0, 0.5, 1];
  for (const sx of [-1, 1]) {
    B.grid(us, vs3, (u, v) => {
      const a = u * TAU, h = Math.sin(a / 2) ** 2; const w = 0.006 + 0.015 * h;
      return { p: at(sx * (0.004 + 0.058 * h), (v - 0.5) * 2 * w + 0.014 * h - 0.004, z0 + 0.015 * Math.sin(a) * (0.6 + 0.4 * h)), c: col };
    });
    B.grid(us.filter((_, i) => i % 2 === 0), vs3, (u, v) => {
      const w = 0.007 + 0.004 * u; const wav = Math.sin(u * 5.0 + sx) * 0.004;
      return { p: at(sx * (0.006 + 0.030 * u + (v - 0.5) * 2 * w * 0.9), 0.006 + 0.105 * u - Math.abs(v - 0.5) * 0.012 * (u > 0.93 ? -1 : 0) + (v - 0.5) * 2 * w * 0.3 * sx, z0 - 0.003 * u + wav), c: col };
    });
  }
  B.add(new THREE.SphereGeometry(0.0115, 12, 10), new THREE.Matrix4().makeTranslation(...at(0, 0.001, z0 + 0.004)).multiply(new THREE.Matrix4().makeScale(1, 0.9, 0.8)), col);
}

export function createHairRope({ princess, pav }) {
  const yaw = L.PRINCESS_YAW, cy = Math.cos(yaw), sy = Math.sin(yaw);
  const toWorld = (lx, y, lz) => [L.PRINCESS.x + lx * cy + lz * sy, y, L.PRINCESS.z - lx * sy + lz * cy];
  const toLocal = (wx, wz) => { const dx = wx - L.PRINCESS.x, dz = wz - L.PRINCESS.z; return [dx * cy - dz * sy, dx * sy + dz * cy]; };
  const skAx = BD.skirtAxis[0], skAz = BD.skirtAxis[1] + FD.HEAD_Z; const waistY = FD.HEAD_Y + BD.waistY;
  const skirtR = (y) => skirtRadius((waistY - y) / Math.max(0.1, waistY - 0.02), 0.105);

  // ---- 房の終端（姫が教えてくれる。なければ腰の左前の見当）
  const end0 = new THREE.Vector3(), dir0 = new THREE.Vector3(0, -1, 0), endNow = new THREE.Vector3(), dirNow = new THREE.Vector3();
  const hasEnd = typeof princess.hairEnd === 'function';
  if (hasEnd) princess.hairEnd(end0, dir0); else end0.fromArray(toWorld(0.150, 0.80, 0.115));
  const [lx0, lz0] = toLocal(end0.x, end0.z);
  const phi0 = Math.atan2(lz0 - skAz, lx0 - skAx), r0 = Math.hypot(lx0 - skAx, lz0 - skAz), y0 = end0.y;

  // ---- 1) スカートをつたって床へ
  const pts = []; const phiF = -22 * Math.PI / 180; const NH = 7;
  for (let i = 0; i <= NH; i++) {
    const u = i / NH; const y = y0 + (FLOOR_Y - y0) * Math.pow(u, 0.9);
    const phi = phi0 + (phiF - phi0) * sst(0.0, 0.85, u);
    const rs = Math.max(skirtR(Math.max(y, 0.02)) + HALF_T + 0.016, r0 * (1 - u));
    const r = (i === 0 ? r0 : rs) + 0.055 * sst(0.80, 1.0, u);
    const kUp = sst(0.72, 1.0, u);
    const w = toWorld(skAx + Math.cos(phi) * r, y, skAz + Math.sin(phi) * r);
    const rad = toWorld(Math.cos(phi), 0, Math.sin(phi)); const nx = rad[0] - L.PRINCESS.x, nz = rad[2] - L.PRINCESS.z;
    pts.push({ p: w, n: [nx * (1 - kUp), kUp + 0.25 * (1 - kUp), nz * (1 - kUp)] });
  }
  const topLen = Math.max(0.3, (y0 - FLOOR_Y) * 0.62);
  // ---- 2) 濡れた床の上をゆるく這う（探索の構図で手前の床に見える）
  const E = pts[pts.length - 1].p; const out = toWorld(Math.cos(phiF), 0, Math.sin(phiF)); const ox = out[0] - L.PRINCESS.x, oz = out[2] - L.PRINCESS.z;
  const floorPts = [[E[0] + ox * 0.30, E[2] + oz * 0.30], [-1.02, -1.18], [-0.74, -1.80], [-0.22, -2.26], [0.42, -2.34], [0.90, -1.96], [1.09, -1.30], [1.00, -0.62], [0.67, -0.14]];
  for (const q of floorPts) pts.push({ p: [q[0], FLOOR_Y, q[1]], n: [0, 1, 0] });
  // ---- 3) 台座を巻きのぼる
  const th0 = 43 * Math.PI / 180, th1 = (110 + 720) * Math.PI / 180;
  const dense = catmull(pts.concat([{ p: [Math.cos(th0) * (0.34 + HALF_W + 0.012), FLOOR_Y, Math.sin(th0) * (0.34 + HALF_W + 0.012)], n: [0, 1, 0] }]), 22);
  dense.pop();
  const NS = 520; let spiralStart = 0;
  for (let i = 0; i <= NS + 26; i++) {
    const u = i / NS; const th = th0 + (th1 - th0) * u;
    let y, r, k;
    if (u <= 1) {
      const uu = Math.max(0, (u - 0.05) / 0.95);
      y = FLOOR_Y + (1.80 - FLOOR_Y) * (uu < 0.08 ? uu * uu / 0.16 : uu - 0.04) / 0.96;
      k = sst(0.03, 0.26, y);
      r = pedR(y) + (HALF_W + 0.012) * (1 - k) + (HALF_T + 0.004) * k;
    } else { // 皿の下の輪をくぐって中へ（見えなくなる）
      const e = (u - 1) * NS / 26; y = 1.80 + 0.14 * e; k = 1; r = pedR(1.80) + HALF_T + 0.004 + 0.02 * e;
    }
    const cs = Math.cos(th), sn = Math.sin(th);
    dense.push({ p: [cs * r, y, sn * r], n: [cs * k, 1 - k, sn * k] });
    if (i === 0) spiralStart = dense.length - 1;
  }
  const path = makePath(dense);
  const G_END = 0.12, G_COIL = 0.80;
  const geo = buildBraid(path, 0.0, path.len, G_END, G_COIL, { topLen });
  const mat = ropeMaterial({ glow: 0.6 });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;

  // ---- 4) レンズの芯に巻きつくコイル（group ごと回す）
  const cd = []; const yA = L.LENS.y - L.LENS_H / 2 + 0.085, yB = L.LENS.y + L.LENS_H / 2 - 0.085; const rc = L.SPINDLE_R + HALF_T + 0.003;
  const pitch = HALF_W * 2 + 0.004; const turns = (yB - yA) / pitch; const NC = Math.ceil(turns * 48);
  for (let i = 0; i <= NC; i++) { const th = TAU * turns * i / NC, y = yA + (yB - yA) * i / NC; cd.push({ p: [Math.cos(th) * rc, y, Math.sin(th) * rc], n: [Math.cos(th), 0, Math.sin(th)] }); }
  const cpath = makePath(cd);
  const cgeo = buildBraid(cpath, 0.0, cpath.len, G_COIL, 1.0, { per: 12, sides: 8 });
  const cmat = ropeMaterial({ lit: 14, glow: 2.2 });
  const coilMesh = new THREE.Mesh(cgeo, cmat); coilMesh.frustumCulled = false;

  // ---- リボン（房との継ぎ目に蝶結び、床の途中に帯）と、皿の下の真鍮の輪
  const rb = new Builder(); const lav = [0.50, 0.30, 0.74, 0];
  addRibbon(rb, path, 0.022, lav, true, 0.041, 0.036);
  const ribbonTop = new THREE.Mesh(rb.build(), ribbonMaterial()); ribbonTop.frustumCulled = false;
  const rb2 = new Builder();
  let sFloor = 0; { const v = new THREE.Vector3(); for (let s = 0; s < path.len; s += 0.02) { path.pos(s, v); if (v.y <= FLOOR_Y + 0.004) { sFloor = s; break; } } }
  addRibbon(rb2, path, sFloor + 2.05, lav, false); addRibbon(rb2, path, sFloor + 4.4, lav, false);
  const ribbons = new THREE.Mesh(rb2.build(), ribbonTop.material); ribbons.frustumCulled = false;
  const gb = new Builder(); { const f = path.frame(path.len - 0.085);
    const m = new THREE.Matrix4().makeBasis(f.B.clone(), f.N.clone(), f.T.clone()).setPosition(f.P);
    gb.add(new THREE.TorusGeometry(0.058, 0.013, 10, 28), m.clone().multiply(new THREE.Matrix4().makeScale(1, 0.80, 1)), [0.6, 1, 0, 0]); }
  const grommet = new THREE.Mesh(gb.build(), pav.brassMat); grommet.frustumCulled = false;

  // 床の髪の明かり（敷石と水たまりに映す 4 点）
  const lights = []; const v = new THREE.Vector3();
  for (const ds of [0.55, 1.75, 3.0, 4.3]) { path.pos(Math.min(path.len, sFloor + ds), v); lights.push(v.clone().setY(0.07)); }

  const group = new THREE.Group(); group.add(mesh, ribbonTop, ribbons, grommet);
  const off = new THREE.Vector3();
  return {
    group, coilMesh, mesh, lights, path, length: path.len + cpath.len, vertexCount: geo.attributes.position.count + cgeo.attributes.position.count,
    update() {
      if (hasEnd) { princess.hairEnd(endNow, dirNow); off.copy(endNow).sub(end0); if (off.lengthSq() > 0.09) off.setLength(0.3); }
      mat.userData.uTopOff.value.copy(off); ribbonTop.position.copy(off);
    },
  };
}

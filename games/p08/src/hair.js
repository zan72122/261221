// 髪: 頭を覆う毛束（太さのある管）＋前髪＋背中へ流れる長い髪＋細い後れ毛。
// 1本の毛束は楕円断面の管。表面を細い毛の集まりに見せるのはシェーダ（接線に沿ったハイライトを毛ごとにずらす）。
import { THREE, makeMat } from './gl.js';
import { HP, insideHead, surfaceAt, surfaceNormal, hairlineY } from './head.js';
import { rng, lerp, smooth, clamp, sat, vnoise3 } from './util.js';

const DEG = Math.PI / 180;
export const HAIR_COL = new THREE.Color(0.87, 0.52, 0.155);

// 毛束の管を配列に追加。pts: 中心線, nrmAt(i): 平たい面の法線（頭皮の外向きなど）
export function lockInto(arr, pts, nrm, o) {
  const n = pts.length, K = o.K || 10, base = arr.pos.length / 3;
  const rnd = o.rnd ?? Math.random();
  let pn = null;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let N = nrm ? nrm[i] : pn || [0, 0, 1];
    // 接線に垂直に直す
    let d = N[0] * tx + N[1] * ty + N[2] * tz;
    let nx = N[0] - tx * d, ny = N[1] - ty * d, nz = N[2] - tz * d; let nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-4) { nx = 0; ny = 0; nz = 1; d = tz; nx -= tx * d; ny -= ty * d; nz -= tz * d; nl = Math.hypot(nx, ny, nz) || 1; }
    nx /= nl; ny /= nl; nz /= nl; pn = [nx, ny, nz];
    const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
    const t = i / (n - 1);
    const w = o.width(t) * 0.5, h = o.thick(t) * 0.5;
    for (let k = 0; k < K; k++) {
      const an = (k / K) * Math.PI * 2, c = Math.cos(an), s = Math.sin(an);
      arr.pos.push(pts[i][0] + bx * c * w + nx * s * h, pts[i][1] + by * c * w + ny * s * h, pts[i][2] + bz * c * w + nz * s * h);
      // 楕円の法線
      let qx = bx * c * h + nx * s * w, qy = by * c * h + ny * s * w, qz = bz * c * h + nz * s * w; const ql = Math.hypot(qx, qy, qz) || 1;
      arr.nrm.push(qx / ql, qy / ql, qz / ql);
      arr.tan.push(tx, ty, tz, t);
      arr.lock.push(k / K, rnd, o.sway ? o.sway(t) : 0, o.headW ? o.headW(t, pts[i]) : 1);
    }
    if (i < n - 1) for (let k = 0; k < K; k++) {
      const a0 = base + i * K + k, a1 = base + i * K + ((k + 1) % K), b0 = a0 + K, b1 = a1 + K;
      arr.idx.push(a0, a1, b1, a0, b1, b0);
    }
  }
}

// 中心線をなめらかに細分（Catmull-Rom）
export function resample(pts, n, nrm) {
  const out = [], outN = nrm ? [] : null, m = pts.length;
  const cr = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t; return p0.map((_, c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)); };
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * (m - 1), k = Math.min(m - 2, Math.floor(u)), t = u - k;
    const p0 = pts[Math.max(0, k - 1)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(m - 1, k + 2)];
    out.push(cr(p0, p1, p2, p3, t));
    if (nrm) { const a = nrm[k], b = nrm[k + 1]; const v = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; const l = Math.hypot(v[0], v[1], v[2]) || 1; outN.push([v[0] / l, v[1] / l, v[2] / l]); }
  }
  return { pts: out, nrm: outN };
}

// 頭の中心から dir 方向の頭皮までの距離
const CC = [0, 0.036, -0.012];
function scalpT(d) {
  let lo = 0.03, hi = 0.16;
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (insideHead(CC[0] + d[0] * m, CC[1] + d[1] * m, CC[2] + d[2] * m)) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
const onScalp = (d, lift) => { const t = scalpT(d) + lift; return [CC[0] + d[0] * t, CC[1] + d[1] * t, CC[2] + d[2] * t]; };
// 横へ下りる毛束の向き: theta = 頭頂から横への角度, psi = 前(+)後ろ(-)
const dirSide = (th, ps) => [Math.cos(ps) * Math.sin(th), Math.cos(ps) * Math.cos(th), Math.sin(ps)];
// 後ろへ下りる毛束の向き: beta = 頭頂から後ろへの角度, gam = 左右
const dirBack = (be, ga) => [Math.sin(ga), Math.cos(ga) * Math.cos(be), -Math.cos(ga) * Math.sin(be)];

export const HAIR_GLSL_FRAG = /* glsl */`
  // 毛束の表面を細い毛の集まりに見せる
  float around = vLock.x, lrnd = vLock.y;
  float under = 1.0;
  if (lrnd < -0.5) {
    under = 0.20;   // 毛束の下にかくれる分だけ暗い
    // 頭皮をおおう下地の髪: 毛の並びを位置から作る
    lrnd = 0.37;
    float backW = step(0.042 + 0.012 * sin(vOP.x * 180.0), -vOP.z) * step(abs(vOP.x), 0.062);
    around = mix(vOP.z, vOP.x, backW) / 0.036;
  }
  float nStr = uStrands;
  float sx = around * nStr + lrnd * 37.0;
  float sid = floor(sx), sf = fract(sx);
  float srnd = hash11(sid + lrnd * 91.0);
  float srnd2 = hash11(sid * 1.7 + lrnd * 13.0 + 5.0);
  vec3 T = normalize(vTan.xyz);
  vec3 Bn = normalize(cross(T, N));
  // 毛1本ぶんの丸み
  vec3 Nh = normalize(N + Bn * (sf - 0.5) * 0.9);
  // 長さ方向のゆるいうねり
  float along = vTan.w;
  float wav = sin(along * 38.0 + srnd * 6.283) * 0.05;
  vec3 Ts = normalize(T + Nh * (srnd - 0.5) * 0.36 + Bn * wav);
  vec3 base = uHairCol * (0.74 + 0.52 * srnd2) * mix(0.78, 1.06, smoothstep(0.0, 0.25, along));
  base = mix(base, base * vec3(1.12, 1.03, 0.80), srnd * 0.5);
  // すき間の暗さ（毛と毛のあいだ）
  float gap = 0.72 + 0.28 * smoothstep(0.0, 0.25, sf) * smoothstep(1.0, 0.75, sf);
  vec3 acc = vec3(0.0);
  // 窓の光
  {
    vec3 L = uWinDir; vec3 lc = winLight(vWP) * 3.14159;
    float tl = dot(Ts, L), tv = dot(Ts, V);
    float sTL = sqrt(max(1.0 - tl * tl, 0.0)), sTV = sqrt(max(1.0 - tv * tv, 0.0));
    float nl = dot(Nh, L);
    float dif = mix(sTL, 1.0, 0.25) * clamp(nl * 0.65 + 0.35, 0.0, 1.0);
    float c1 = tl * tv + sTL * sTV;           // cos(θi - θr) 相当
    float sp1 = pow(max(-tl * tv + sTL * sTV, 0.0), 90.0);
    // 2つ目のハイライトは毛先側にずらして髪の色をのせる
    vec3 T2 = normalize(Ts - Nh * 0.14);
    float tl2 = dot(T2, L), tv2 = dot(T2, V);
    float sp2 = pow(max(-tl2 * tv2 + sqrt(max(1.0 - tl2 * tl2, 0.0)) * sqrt(max(1.0 - tv2 * tv2, 0.0)), 0.0), 18.0);
    float vis = smoothstep(-0.25, 0.25, nl);
    acc += lc * (base * dif / 3.14159 + (vec3(0.085) * sp1 + base * 0.20 * sp2) * vis);
    // 逆光で透ける
    float back = pow(max(dot(-V, L), 0.0), 3.0) * (1.0 - abs(dot(Nh, V)));
    acc += lc * base * back * 0.55;
  }
  for (int i = 0; i < NPL; i++) {
    vec3 d = uPLPos[i] - vWP; float d2 = dot(d, d); float r = uPLCol[i].a; float att = 1.0 / (1.0 + d2 / (r * r)); att *= att;
    if (att < 0.0004) continue;
    vec3 L = d * inversesqrt(d2 + 1e-6); vec3 lc = uPLCol[i].rgb * att * 3.14159;
    float tl = dot(Ts, L), tv = dot(Ts, V);
    float sTL = sqrt(max(1.0 - tl * tl, 0.0)), sTV = sqrt(max(1.0 - tv * tv, 0.0));
    float nl = dot(Nh, L);
    float dif = mix(sTL, 1.0, 0.25) * clamp(nl * 0.65 + 0.35, 0.0, 1.0);
    float sp1 = pow(max(-tl * tv + sTL * sTV, 0.0), 90.0);
    acc += lc * (base * dif / 3.14159 + (vec3(0.085) * sp1) * smoothstep(-0.25, 0.25, nl));
  }
  {
    Surf s; s.P = vWP; s.N = Nh; s.V = V; s.albedo = base; s.rough = 0.5; s.metal = 0.0; s.wrap = vec3(0.3); s.ao = 1.0; s.specK = 0.0;
    acc += ambient(s) * base;
    vec3 R = reflect(-V, Nh);
    acc += textureCubeLodEXT_(uEnv, R, 4.5) * uEnvGain * 0.05 * (0.5 + srnd);
  }
  // 魔法の髪は、暗がりでもほのかに金色を帯びる
  acc += base * vec3(1.0, 0.84, 0.50) * 0.085;
  col = acc * gap * vShade * under;
  if (under < 0.99) col = mix(vec3(dot(col, vec3(0.3, 0.6, 0.1))), col, 0.5) * 0.85;   // 下地は影の中の髪: 彩度も落として、毛束のすき間で目立たせない
  // 魔法の光（毛先が金に光る）
  col += uHairCol * vec3(1.6, 1.25, 0.6) * vGlow * (0.6 + 0.6 * srnd);
`;

export const HAIR_VERT_HEAD = /* glsl */`
  attribute vec4 aTan, aLock;
  uniform mat4 uHeadM; uniform vec3 uHeadVel; uniform float uHairGlow;
  varying vec4 vTan, vLock; varying float vShade, vGlow;
`;
// 揺れ: 風と、頭の動きへの遅れ
export const HAIR_VERT = /* glsl */`
  float swayW = aLock.z, headW = aLock.w;
  vec3 Ph = (uHeadM * vec4(P, 1.0)).xyz, Nh = mat3(uHeadM) * N, Th = mat3(uHeadM) * aTan.xyz;
  P = mix(P, Ph, headW); N = normalize(mix(N, Nh, headW)); vec3 T = normalize(mix(aTan.xyz, Th, headW));
  float ph = aLock.y * 6.283;
  vec3 sw = vec3(sin(uTime * 0.9 + ph + P.y * 3.0), 0.0, cos(uTime * 0.7 + ph * 1.7 + P.y * 2.0)) * 0.006
          + vec3(sin(uTime * 2.3 + ph * 3.1), sin(uTime * 1.7 + ph), cos(uTime * 2.9 + ph * 2.3)) * 0.0012;
  P += (sw - uHeadVel * 0.045) * swayW;
  vTan = vec4(normalize(mat3(MM) * T), aTan.w); vLock = aLock;
  vShade = 1.0; vGlow = 0.0;
`;

export function hairMaterial(extra = {}) {
  return makeMat(Object.assign({
    name: 'hair',
    uniforms: Object.assign({ uHairCol: { value: HAIR_COL }, uStrands: { value: 26 }, uHeadVel: { value: new THREE.Vector3() }, uHairGlow: { value: 0 } }, extra.uniforms || {}),
    vertHead: HAIR_VERT_HEAD + (extra.vertHead || ''),
    vert: HAIR_VERT + (extra.vert || ''),
    fragHead: /* glsl */`uniform vec3 uHairCol; uniform float uStrands; varying vec4 vTan, vLock; varying float vShade, vGlow;`,
    frag: HAIR_GLSL_FRAG,
  }, extra.opt || {}));
}

export function geoFrom(arr) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(arr.nrm, 3));
  g.setAttribute('aTan', new THREE.Float32BufferAttribute(arr.tan, 4));
  g.setAttribute('aLock', new THREE.Float32BufferAttribute(arr.lock, 4));
  g.setIndex(arr.idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
  return g;
}
export const newArr = () => ({ pos: [], nrm: [], tan: [], lock: [], idx: [] });

// 頭の髪（頭の骨についていく）
export function buildHeadHair(FU) {
  const R = rng(777);
  const arr = newArr();
  const PART = 9 * DEG; // 分け目（本人の左寄り）
  const widthF = (W) => (t) => W * (0.42 + 0.58 * smooth(0, 0.09, t)) * Math.pow(1 - smooth(0.62, 1.0, t), 0.8) + 0.0008;
  const thickF = (H) => (t) => H * (0.5 + 0.5 * smooth(0, 0.10, t)) * Math.pow(1 - smooth(0.78, 1.0, t), 0.8) + 0.0006;
  // --- 横の毛束: 分け目から頭頂をこえて横へ下り、耳の後ろを通って背中へ
  function sideLock(side, psi0, layer, o = {}) {
    const pts = [], nrm = [];
    const th0 = PART + side * (0.5 + layer * 20 + R.range(0, 3)) * DEG;
    const thEnd = side * (o.thEnd || 118) * DEG;
    const NS = 13;
    for (let i = 0; i < NS; i++) {
      const u = i / (NS - 1);
      const th = lerp(th0, thEnd, Math.pow(u, 0.9));
      // 前のほうの毛は耳にかけるため後ろへ逃がす
      const drift = psi0 > -10 * DEG ? (psi0 + 30 * DEG) * smooth(0.10, 0.82, u) : 12 * DEG * u;
      const ps = psi0 - drift * (o.back ?? 1) + (o.wave || 0) * Math.sin(u * 5.0 + psi0 * 3.0);
      const d = dirSide(th, ps);
      const lift = i === 0 ? 0.0006 : (0.0034 + (side > 0 ? 0.0008 : 0) + (0.0150 - layer * 0.0045) * Math.sin(Math.PI * Math.min(1, u * 1.2)) * (o.vol || 1)) * (1 - 0.45 * u) + 0.0012 * layer;
      pts.push(onScalp(d, lift)); nrm.push(d);
    }
    // 頭を離れて、肩の後ろへ落ちる
    const last = pts[pts.length - 1];
    const fall = o.fall ?? 0.30;
    for (let k = 1; k <= 5; k++) {
      const u = k / 5;
      pts.push([last[0] * (1 - 0.18 * u) + side * 0.004 * Math.sin(u * 3), last[1] - fall * u, Math.min(last[2], -0.045) - 0.050 * u - 0.015 * u * u]);
      nrm.push([side * 0.55, 0.0, -0.83]);
    }
    const rs = resample(pts, 34, nrm);
    lockInto(arr, rs.pts, rs.nrm, { K: 10, rnd: R(), width: widthF(o.W || R.range(0.017, 0.026)), thick: thickF(o.H || 0.0075), sway: (t) => smooth(0.55, 1.0, t) * 0.8, headW: (t) => 1 - 0.75 * smooth(0.62, 1.0, t) });
  }
  for (const side of [1, -1]) {
    for (let layer = 0; layer < 3; layer++) {
      const n = layer === 0 ? 18 : 13;
      for (let i = 0; i < n; i++) {
        const psi0 = lerp(side > 0 ? 66 : 44, -78, (i + R.range(-0.2, 0.2)) / (n - 1)) * DEG;
        sideLock(side, psi0, layer, { back: 0.9 + 0.2 * R(), fall: R.range(0.22, 0.52), wave: 0.03 });
      }
    }
  }
  // --- 前髪: 分け目の前から本人の右へ、ひたいの上を斜めに流れてこめかみ → 耳の後ろへ
  const frontZ = (x, y) => { let lo = 0, hi = 0.13; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (insideHead(x, y, m)) lo = m; else hi = m; } return (lo + hi) / 2; };
  function bangLock(side, f, psi0, way, o = {}) {
    const pts = [], nrm = [];
    const push = (p, lift) => { const d = [p[0] - CC[0], p[1] - CC[1], p[2] - CC[2]]; const l = Math.hypot(d[0], d[1], d[2]); const n = [d[0] / l, d[1] / l, d[2] / l]; pts.push([p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift]); nrm.push(n); };
    // 根元（分け目の上）
    const d0 = dirSide(PART + side * 0.5 * DEG, psi0);
    pts.push(onScalp(d0, 0.0006)); nrm.push(d0);
    // ひたいの上を横切る（正面から見た x, y）
    for (const [x, y, lift] of way) push([x, y, frontZ(x, y)], lift * (1 - 0.25 * f));
    // こめかみから耳の上を回って後ろへ
    {
      const q = pts[pts.length - 1], d = [q[0] - CC[0], q[1] - CC[1], q[2] - CC[2]], l = Math.hypot(d[0], d[1], d[2]);
      const thA = Math.atan2(d[0] / l, d[1] / l), psA = Math.asin(d[2] / l);
      const thE = side * (o.thE || 112) * DEG, psE = -(o.psE || 32) * DEG;
      for (let k = 1; k <= 5; k++) {
        const u = k / 5;
        const dd = dirSide(lerp(thA, thE, u), lerp(psA, psE, Math.pow(u, 0.8)));
        pts.push(onScalp(dd, lerp(0.007, 0.005, u))); nrm.push(dd);
      }
    }
    const last = pts[pts.length - 1];
    const fall = o.fall || 0.26;
    for (let k = 1; k <= 4; k++) { const u = k / 4; pts.push([last[0] * (1 - 0.15 * u), last[1] - fall * u, last[2] - 0.05 * u]); nrm.push([side * 0.55, 0, -0.83]); }
    const rs = resample(pts, 40, nrm);
    lockInto(arr, rs.pts, rs.nrm, { K: 10, rnd: R(), width: widthF(o.W || R.range(0.013, 0.018)), thick: thickF(0.0080), sway: (t) => smooth(0.66, 1.0, t) * 0.8, headW: (t) => 1 - 0.75 * smooth(0.70, 1.0, t) });
  }
  // 本人の右へ流れる大きな前髪
  const NBANG = 14;
  for (let i = 0; i < NBANG; i++) {
    const f = i / (NBANG - 1);
    const up = 0.028 * Math.pow(f, 0.9) + R.range(-0.0012, 0.0012);
    bangLock(-1, f, lerp(64, 40, f) * DEG, [[0.004 - 0.004 * f, 0.0790 + up * 0.35, 0.0115], [-0.010, 0.0665 + up * 0.7, 0.0140], [-0.026, 0.0535 + up, 0.0130], [-0.043, 0.0440 + up, 0.0110], [-0.057, 0.0380 + up * 0.9, 0.0088], [-0.0685, 0.0285 + up * 0.7, 0.0070]],
      { thE: 110 + 8 * R(), psE: 28 + 10 * R(), fall: R.range(0.2, 0.34) });
  }
  // 本人の左の短い流れ（分け目のすぐ横）
  const NBL = 7;
  for (let i = 0; i < NBL; i++) {
    const f = i / (NBL - 1);
    const up = 0.020 * Math.pow(f, 0.9) + R.range(-0.0012, 0.0012);
    bangLock(1, f, lerp(63, 55, f) * DEG, [[0.024, 0.0760 + up * 0.5, 0.0105], [0.039, 0.0650 + up * 0.9, 0.0115], [0.053, 0.0520 + up, 0.0100], [0.0635, 0.0400 + up * 0.9, 0.0082], [0.0695, 0.0270 + up * 0.7, 0.0068]],
      { thE: 110 + 8 * R(), psE: 28 + 10 * R(), fall: R.range(0.2, 0.34), W: R.range(0.012, 0.016) });
  }
  // --- 後ろの毛束: つむじから後頭部を下りて背中へ
  for (let layer = 0; layer < 3; layer++) {
    const n = layer === 0 ? 15 : layer === 1 ? 14 : 16;
    for (let i = 0; i < n; i++) {
      const ga = lerp(-62 - layer * 13, 62 + layer * 13, (i + R.range(-0.25, 0.25)) / (n - 1)) * DEG;
      const pts = [], nrm = [];
      const NS = 11, be0 = (28 + layer * 27 + R.range(0, 8)) * DEG;
      for (let k = 0; k < NS; k++) {
        const u = k / (NS - 1);
        const be = lerp(be0, (138 + layer * 4) * DEG, u);
        const d = dirBack(be, ga * (1 - 0.18 * u));
        const lift = 0.0035 + (0.0140 - layer * 0.004) * Math.sin(Math.PI * Math.min(1, u * 1.1)) * (1 - 0.3 * u);
        pts.push(onScalp(d, lift)); nrm.push(d);
      }
      const last = pts[pts.length - 1];
      for (let k = 1; k <= 5; k++) { const u = k / 5; pts.push([last[0] * (1 + 0.10 * u), last[1] - 0.32 * u, last[2] + 0.004 * u - 0.03 * u * u]); nrm.push([0, 0.1, -1]); }
      const rs = resample(pts, 32, nrm);
      lockInto(arr, rs.pts, rs.nrm, { K: 10, rnd: R(), width: widthF(R.range(0.019, 0.028)), thick: thickF(0.0075), sway: (t) => smooth(0.5, 1.0, t) * 0.8, headW: (t) => 1 - 0.8 * smooth(0.55, 1.0, t) });
    }
  }
  // --- 細い後れ毛（輪郭をやわらげる）
  for (let i = 0; i < 150; i++) {
    const side = R.sign(), pts = [], nrm = [];
    const psi0 = R.range(-72, 22) * DEG, th0 = R.range(14, 70) * DEG;
    const NS = 8, len = R.range(0.5, 1.0);
    const lf = 0.0095 + R.range(0, 0.004);
    for (let k = 0; k < NS; k++) {
      const u = k / (NS - 1);
      const th = th0 + u * len * 55 * DEG, ps = psi0 - u * 0.35 * (psi0 > 0 ? psi0 + 0.3 : 0.2);
      const d = dirSide(th * side + PART, ps);
      pts.push(onScalp(d, lf * (0.6 + 0.4 * Math.sin(u * 3.14)))); nrm.push(d);
    }
    const rs = resample(pts, 14, nrm);
    lockInto(arr, rs.pts, rs.nrm, { K: 4, rnd: R(), width: () => 0.0011, thick: () => 0.0011, sway: (t) => t * 0.3, headW: () => 1 });
  }
  // --- 頭皮をおおう下地（毛束のすき間から地肌が見えないように）
  {
    const base = arr.pos.length / 3, NPH = 112, NVV = 30;
    const yC = HP.yTop - 0.0007;
    for (let j = 0; j <= NVV; j++) {
      const v = j / NVV;
      for (let i = 0; i <= NPH; i++) {
        const phi = -Math.PI + (i / NPH) * Math.PI * 2, aphi = Math.abs(phi);
        const yH = hairlineY(aphi) + 0.0012 * Math.sin(phi * 23.0) + 0.0008 * Math.sin(phi * 61.0);
        const y = lerp(yH, yC, Math.sin(v * Math.PI * 0.5));
        const p = surfaceAt(phi, y), n = surfaceNormal(phi, Math.min(y, yC - 0.002));
        const off = lerp(0.0004, 0.0024, smooth(0, 0.16, v));
        const x = p[0] + n[0] * off, yy = p[1] + n[1] * off, z = p[2] + n[2] * off;
        // 流れ: 分け目から横へ、下へ、少し後ろへ
        const sg = z > -0.035 ? (x > 0.0135 ? 1 : -1) : 0;
        let fx = 0.55 * sg, fy = -1, fz = -0.32;
        const dn = fx * n[0] + fy * n[1] + fz * n[2];
        fx -= n[0] * dn; fy -= n[1] * dn; fz -= n[2] * dn;
        const fl = Math.hypot(fx, fy, fz) || 1;
        arr.pos.push(x, yy, z); arr.nrm.push(n[0], n[1], n[2]);
        arr.tan.push(fx / fl, fy / fl, fz / fl, 0.45);
        arr.lock.push(0, -1, 0, 1);
      }
    }
    for (let j = 0; j < NVV; j++) for (let i = 0; i < NPH; i++) {
      const a0 = base + j * (NPH + 1) + i, a1 = a0 + 1, b0 = a0 + NPH + 1, b1 = b0 + 1;
      arr.idx.push(a0, a1, b1, a0, b1, b0);
    }
  }
  const mesh = new THREE.Mesh(geoFrom(arr), hairMaterial({ uniforms: FU, opt: { doubleSided: true } }));
  mesh.frustumCulled = false; mesh.name = 'headHair';
  return mesh;
}

// 開発ページ用: 顔に髪をのせる
export function buildHair(face, scene) {
  const m = buildHeadHair(face.FU);
  scene.add(m);
  return m;
}

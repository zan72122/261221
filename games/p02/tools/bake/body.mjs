// body.mjs — 首から下（身ごろ・袖・腕と手・ブルマ・脚と靴）の SDF、彩色、スキンの重み
// 座標は頭の座標系（原点=両目の中心, +y上, +z正面, +x=姫の左）, 単位 cm。左半身(+x)だけ作り、右は読み込み時に鏡映する。
import { smin, smax, sat, mix, sstep, gauss, sphere, ellipsoid, rcone } from './sdf.mjs';
import { skin as headSkin } from './head.mjs';

export const EYE_H = 122.0;                 // 立ち姿の目の高さ(cm)。床は y = -EYE_H
export const ROOT_OFF = [0, EYE_H, 2.0];    // 頭の座標 → 体の基準座標(骨盤の真下の床が原点) へ足す量
// 組み立て側(princess.js)が頭のメッシュ（首・肩・胸の上部を含む）に掛ける拡大と移動。体はこの大きさの肩と胸に合わせて作る
export const HEAD_S = 1.15, HEAD_T = [0, -0.8, 0.225];
// 襟ぐり（四角）: 前の下端 yF, 後ろの下端 yB, 半幅 xs
export const NECK = { yF: -27.4, yB: -23.8, xs: 6.9, z0: -5.6, z1: -1.6 };
const AA = 42 * Math.PI / 180;
export const dA = [Math.sin(AA), -Math.cos(AA), 0];      // 腕の向き（Aポーズ）
export const nA = [dA[1], -dA[0], 0];                    // 左手のひらの向き（体側を向く）= 肘の蝶番軸
const L_UP = 20.3, L_FO = 18.6;
export const J = {
  pelvis: [0, -50.5, -2.0], spine1: [0, -45.0, -2.2], spine2: [0, -37.0, -2.6], chest: [0, -30.0, -2.8],
  shoulder: [11.6, -22.6, -3.5],      // 拡大した頭メッシュの肩先に合わせる
  hip: [6.4, -54.0, -2.0], knee: [6.0, -86.5, -1.4], ankle: [5.6, -116.0, -2.6],
};
J.elbow = [J.shoulder[0] + dA[0] * L_UP, J.shoulder[1] + dA[1] * L_UP, J.shoulder[2]];
J.wrist = [J.elbow[0] + dA[0] * L_FO, J.elbow[1] + dA[1] * L_FO, J.elbow[2]];
const FLOOR = -EYE_H;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const rbox = (px, py, pz, bx, by, bz, r) => { const qx = Math.abs(px) - bx, qy = Math.abs(py) - by, qz = Math.abs(pz) - bz; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r; };

// ============================================================ 腕と手
// 腕の局所座標: [ta 腕に沿う, tt 親指側(+z), tn 手のひら側]
const S = J.shoulder;
export function armLocal(x, y, z) { const px = x - S[0], py = y - S[1], pz = z - S[2]; return [px * dA[0] + py * dA[1], pz, px * nA[0] + py * nA[1]]; }
export function armWorld(ta, tt, tn) { return [S[0] + dA[0] * ta + nA[0] * tn, S[1] + dA[1] * ta + nA[1] * tn, S[2] + tt]; }
const WR = L_UP + L_FO;        // 手首の ta
const HS = 0.93;               // 手の縮尺
// 指: 基部 b=[a,t,n], 向き d, 節の長さ L, 半径 r（手の局所座標, 縮尺前）
const fdir = (sp) => [Math.cos(sp * Math.PI / 180), Math.sin(sp * Math.PI / 180), 0];
export const FINGERS = [
  { name: 'thumb', b: [1.7, 2.45, 0.35], d: nrm([0.60, 0.74, 0.30]), L: [2.7, 2.2, 1.9], r: [0.98, 0.76, 0.66, 0.54] },
  { name: 'index', b: [7.25, 2.2, 0], d: fdir(9), L: [2.7, 1.75, 1.5], r: [0.66, 0.60, 0.54, 0.46] },
  { name: 'middle', b: [7.55, 0.75, 0], d: fdir(2), L: [3.0, 1.95, 1.6], r: [0.67, 0.61, 0.55, 0.47] },
  { name: 'ring', b: [7.25, -0.72, 0], d: fdir(-6), L: [2.75, 1.85, 1.55], r: [0.63, 0.58, 0.52, 0.45] },
  { name: 'pinky', b: [6.6, -2.1, 0], d: fdir(-15), L: [2.1, 1.4, 1.3], r: [0.56, 0.51, 0.46, 0.40] },
];
for (const f of FINGERS) {
  let c = f.name === 'thumb' ? [-0.1, -0.75, 0.65] : [0, 0, 1];
  const cd = dot(c, f.d); c = nrm([c[0] - f.d[0] * cd, c[1] - f.d[1] * cd, c[2] - f.d[2] * cd]);
  f.c = c; f.lat = cross(f.d, c);
}
for (const f of FINGERS) { f.j = [f.b]; for (let k = 0; k < 3; k++) f.j.push([f.j[k][0] + f.d[0] * f.L[k], f.j[k][1] + f.d[1] * f.L[k], f.j[k][2] + f.d[2] * f.L[k]]); }
// 指1本: 軸までの距離 − 半径、軸上の弧長 s（基部より手前は負）
function fingerEval(f, a, t, n, out) {
  let best = 1e9, bs = 0, s0 = 0;
  for (let k = 0; k < 3; k++) {
    const A = f.j[k], L = f.L[k];
    const pa = a - A[0], pt = t - A[1], pn = n - A[2];
    const hu = pa * f.d[0] + pt * f.d[1] + pn * f.d[2];
    const h = hu < 0 ? 0 : hu > L ? L : hu;
    const dd = Math.hypot(pa - f.d[0] * h, pt - f.d[1] * h, pn - f.d[2] * h) - (f.r[k] + (f.r[k + 1] - f.r[k]) * h / L);
    if (dd < best) { best = dd; bs = s0 + (k === 0 && hu < 0 ? hu : h); }
    s0 += L;
  }
  out[0] = best; out[1] = bs; return out;
}
const _fe = [0, 0];
function handSDF(a, t, n) {      // 手の局所座標（縮尺前）
  let palm = rbox(a - 4.0, t + 0.1, n, 2.85, 2.5, 0.26, 0.74);
  palm = smin(palm, ellipsoid(a, t, n, 2.7, 2.0, 0.5, 2.3, 1.5, 1.0), 0.8);       // 母指球
  palm = smin(palm, ellipsoid(a, t, n, 2.9, -2.25, 0.4, 2.5, 1.1, 0.95), 0.8);    // 小指球
  let fm = 1e9;
  for (let i = 1; i < 5; i++) { const d = fingerEval(FINGERS[i], a, t, n, _fe)[0]; if (d < fm) fm = d; }
  let d = smin(palm, fm, 0.55);
  d = smin(d, fingerEval(FINGERS[0], a, t, n, _fe)[0], 0.8);
  return d;
}
export function arm(x, y, z) {
  const [ta, tt, tn] = armLocal(x, y, z);
  let d = rcone(ta, tt, tn, 0, 0, 0, L_UP, 0, 0, 3.2, 2.5);
  d = smin(d, ellipsoid(ta, tt, tn, L_UP * 0.42, 0, 0.1, 6.5, 3.05, 3.0), 1.2);          // 上腕のやわらかな丸み
  let fo = rcone(ta, tt, tn, L_UP, 0, 0, WR - 1.5, 0, 0, 2.42, 1.76);
  fo = smin(fo, ellipsoid(ta, tt, tn, L_UP + 5.2, 0.2, 0.25, 5.6, 2.5, 2.4), 1.2);     // 前腕のふくらみ
  d = smin(d, fo, 1.0);
  d = smin(d, sphere(ta, tt, tn, L_UP, -0.55, -0.1, 2.38), 0.8);                       // 肘
  d = smin(d, ellipsoid(ta, tt, tn, WR - 0.3, 0, 0, 2.6, 2.02, 1.5), 0.9);             // 手首（平たい）
  d = smin(d, handSDF((ta - WR) / HS, tt / HS, tn / HS) * HS, 0.7);
  return d;
}
// 腕の重み
const push = (w, name, v) => { if (v > 1e-4) w.push([name, v]); };
export function armWeights(x, y, z) {
  const [ta, tt, tn] = armLocal(x, y, z);
  const w = [];
  const wh = Math.max(0, 1 - Math.abs(ta - L_UP) / 3.4);
  let up = ta < L_UP ? 1 - wh : 0, fo = ta >= L_UP ? 1 - wh : 0;
  const tau = sstep(L_UP + 2.5, WR - 1.0, ta);
  const wH = sstep(WR - 1.1, WR + 1.1, ta);
  if (wH <= 0) { push(w, 'upperArm', up); push(w, 'elbow', wh); push(w, 'foreArm', fo * (1 - tau)); push(w, 'foreTwist', fo * tau); return w; }
  // 手
  const a = (ta - WR) / HS, t = tt / HS, n = tn / HS;
  let bi = -1, bm = 1e9, bs = 0;
  for (let i = 0; i < 5; i++) { fingerEval(FINGERS[i], a, t, n, _fe); if (_fe[0] < bm) { bm = _fe[0]; bi = i; bs = _fe[1]; } }
  const f = FINGERS[bi];
  let wf = bi === 0 ? sstep(0.3, 1.7, bs) * sstep(0.9, 0.2, bm) : sstep(-0.5, 0.5, bs) * sstep(0.75, 0.15, bm);
  const w2 = sstep(f.L[0] - 0.32, f.L[0] + 0.32, bs), w3 = sstep(f.L[0] + f.L[1] - 0.3, f.L[0] + f.L[1] + 0.3, bs);
  const hand = wH * (1 - wf);
  push(w, 'foreTwist', 1 - wH); push(w, 'hand', hand);
  push(w, f.name + '1', wH * wf * (1 - w2)); push(w, f.name + '2', wH * wf * w2 * (1 - w3)); push(w, f.name + '3', wH * wf * w2 * w3);
  return w;
}
const SKINB = [0.955, 0.812, 0.728];
const mixc = (c, t, k) => { c[0] += (t[0] - c[0]) * k; c[1] += (t[1] - c[1]) * k; c[2] += (t[2] - c[2]) * k; };
export function armShade(x, y, z, nx, ny, nz) {
  const [ta, tt, tn] = armLocal(x, y, z);
  const c = [...SKINB]; let gloss = 0.3;
  mixc(c, [0.93, 0.70, 0.64], gauss(Math.hypot(ta - L_UP, tt + 1.6, tn), 2.4) * 0.32);     // 肘の赤み
  if (ta > WR - 1) {
    const a = (ta - WR) / HS, t = tt / HS, n = tn / HS;
    const nn = nx * nA[0] + ny * nA[1];                               // 法線の手のひら成分
    mixc(c, [0.955, 0.735, 0.69], sat(nn * 0.8 + 0.1) * 0.4 * sstep(-0.5, 1.5, a));   // 手のひらは血色がよい
    let bi = -1, bm = 1e9, bs = 0;
    for (let i = 0; i < 5; i++) { fingerEval(FINGERS[i], a, t, n, _fe); if (_fe[0] < bm) { bm = _fe[0]; bi = i; bs = _fe[1]; } }
    const f = FINGERS[bi], Lt = f.L[0] + f.L[1] + f.L[2];
    if (bm < 0.5) {
      // 関節の赤み（甲側）と指先
      const kn = Math.max(gauss(bs - 0, 0.55) * (bi === 0 ? 0 : 1), gauss(bs - f.L[0], 0.45), gauss(bs - f.L[0] - f.L[1], 0.4) * 0.8);
      mixc(c, [0.94, 0.68, 0.64], kn * sat(-nn * 0.9 + 0.2) * 0.3);
      mixc(c, [0.96, 0.70, 0.67], sstep(Lt - 1.1, Lt + 0.2, bs) * 0.35);
      // 爪
      const jb = f.j[2], s3 = bs - f.L[0] - f.L[1];
      const lat = Math.abs((a - jb[0]) * f.lat[0] + (t - jb[1]) * f.lat[1] + (n - jb[2]) * f.lat[2]);
      const nl = [nx * dA[0] + ny * dA[1], nz, nn];                                // 法線（手の局所）
      const back = -(nl[0] * f.c[0] + nl[1] * f.c[1] + nl[2] * f.c[2]);
      const nail = sstep(0.42 * f.L[2], 0.52 * f.L[2], s3) * sstep(f.L[2] + f.r[3] * 0.75, f.L[2] + f.r[3] * 0.45, s3) * sstep(f.r[2] * 0.86, f.r[2] * 0.7, lat) * sstep(0.45, 0.62, back);
      if (nail > 0) { mixc(c, [0.985, 0.80, 0.80], nail * 0.9); gloss = mix(gloss, 0.9, nail); }
    }
  }
  return { c, gloss };
}
// 手の局所ベクトル → 頭座標
const handVec = (v) => [dA[0] * v[0] + nA[0] * v[2], dA[1] * v[0] + nA[1] * v[2], v[1]];
const handPt = (v) => armWorld(WR + v[0] * HS, v[1] * HS, v[2] * HS);
export function fingerRig() {
  // 各指: 関節4点(付け根, 第2, 第1, 指先) と 曲げの軸（頭座標, 左手）
  return FINGERS.map((f, i) => {
    const joints = f.j.map(handPt);
    const dW = nrm(handVec(f.d));
    const cW = nrm(handVec(f.c));               // 曲げる向き（指先が向かう側）
    const axis = nrm(cross(dW, cW));
    return { name: f.name, joints, axis, dir: dW };
  });
}
export const PALM = handPt([4.6, 0.0, 0.95]);     // 手のひらの中心

// ============================================================ 袖（パフスリーブ）
export function sleeveParts(x, y, z) {
  const [ta, tt, tn] = armLocal(x, y, z);
  const tn2 = tn + 0.9, rho = Math.hypot(tt, tn2), phi = Math.atan2(tt, tn2);
  const env = 0.3 + 0.7 * sat(Math.abs(ta - 3.2) / 5.4);
  const rs = 1 + (0.05 * Math.cos(11 * phi + 0.8 * Math.sin(2 * phi + ta * 0.3)) - 0.014 * Math.cos(23 * phi + 1.0)) * env;
  const q = Math.hypot((ta - 3.2) / 5.6, rho / (5.75 * rs));
  const puff = (q - 1) * 5.4;
  const rhoA = Math.hypot(tt, tn);
  const cuff = Math.hypot(Math.max(Math.abs(ta - 9.3) - 0.62, 0), rhoA - 2.96) - 0.44;
  // 袖口の小さなフリル
  const fr = Math.hypot(ta - 10.55 - 0.12 * Math.cos(13 * Math.atan2(tt, tn)), rhoA - (3.05 + 0.22 * Math.cos(13 * Math.atan2(tt, tn)))) - 0.36;
  return [puff, cuff, fr];
}
export function sleeve(x, y, z) { const p = sleeveParts(x, y, z); return smin(smin(p[0], p[1], 0.6), p[2], 0.35); }
export function sleeveWeights(x, y, z) {
  const [ta, tt, tn] = armLocal(x, y, z);
  const wa = sstep(-1.8, 4.6, ta);
  const sw = 0.6 * gauss(ta - 3.6, 3.6) * sat(Math.hypot(tt, tn + 0.9) / 5) * wa;
  const w = []; push(w, 'chest', 1 - wa); push(w, 'upperArm', wa - sw); push(w, 'sleeve', sw); return w;
}
const C_VIOLET = [0.482, 0.373, 0.769], C_PANEL = [0.66, 0.56, 0.89], C_LILAC = [0.83, 0.75, 0.96], C_GOLD = [0.98, 0.76, 0.33], C_SATIN = [0.97, 0.80, 0.43], C_PEARL = [0.98, 0.96, 0.94], C_WHITE = [0.985, 0.975, 0.985];
export function sleeveShade(x, y, z) {
  const p = sleeveParts(x, y, z);
  if (p[1] < p[0] + 0.05 && p[1] < p[2] + 0.1) return { c: [...C_GOLD], gloss: 0.8, metal: 0.8, mat: 1 };
  if (p[2] < p[0]) return { c: [...C_WHITE], gloss: 0.3, metal: 0, mat: 0 };
  return { c: [...C_LILAC], gloss: 0.42, metal: 0, mat: 0 };
}

// ============================================================ 胴と身ごろ
export function torsoCore(x, y, z) {
  const ax = Math.abs(x);
  let d = HEAD_S * headSkin((x - HEAD_T[0]) / HEAD_S, (y - HEAD_T[1]) / HEAD_S, (z - HEAD_T[2]) / HEAD_S);
  d = smin(d, ellipsoid(ax, y, z, 0, -40.0, -2.3, 8.3, 10.5, 5.9), 3.0);
  d = smin(d, ellipsoid(ax, y, z, 0, -52.5, -2.0, 10.3, 8.8, 7.4), 3.5);
  return d;
}
const surfFront = (y, off) => { let lo = -2, hi = 14; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (torsoCore(0, y, m) - off > 0) hi = m; else lo = m; } return (lo + hi) / 2; };
const BTN_Y = [-31.0, -34.5, -38.0];
const BTN = BTN_Y.map((y) => [0, y, surfFront(y, 0.38) + 0.12]);
const BOW_Z = -9.0;
function bodiceParts(x, y, z) {
  const ax = Math.abs(x);
  const dT = torsoCore(x, y, z);
  let cloth = dT - 0.38;
  const xs = NECK.xs + 0.05 * (y - NECK.yF);
  const yN = mix(NECK.yB, NECK.yF, sstep(NECK.z0, NECK.z1, z));
  const dC = Math.max(ax - xs, yN - y);                           // <0: 襟ぐりの内側
  cloth = smax(cloth, -dC, 0.3);
  const pipe = Math.hypot(dC, dT - 0.44) - 0.3;                   // 襟ぐりの金の縁
  const sash = smax(dT - 0.92, Math.abs(y + 43.4) - 2.0, 0.4);    // 腰の帯
  // 背中の蝶結び
  const lx = ax - 4.1, ly = y + 42.8 - 0.32 * (ax - 4.1), lz = z - BOW_Z + 0.9;
  const pinch = 0.42 + 0.58 * sstep(0.6, 3.6, ax);
  let bow = ellipsoid(lx, ly / pinch, lz, 0, 0, 0, 3.9, 2.45, 1.3) * Math.min(1, pinch + 0.2);
  bow = smin(bow, ellipsoid(ax, y, z, 0, -43.1, BOW_Z - 1.0, 1.3, 1.5, 1.25), 0.35);
  let btn = 1e9; for (const b of BTN) btn = Math.min(btn, sphere(x, y, z, b[0], b[1], b[2], 0.62));
  return { dT, dC, cloth, pipe, sash, bow, btn };
}
export function bodice(x, y, z) {
  const p = bodiceParts(x, y, z);
  let d = Math.min(p.cloth, p.sash); d = smin(d, p.bow, 0.25);
  return smax(d, -47.8 - y, 0.3);
}
export function bodiceShade(x, y, z) {
  // 柄（飾り布・金の筋・帯）は実行時のシェーダーが基準位置から描く。ここは蝶結びの印だけ
  const p = bodiceParts(x, y, z);
  if (p.bow < Math.min(p.cloth, p.sash) + 0.12) return { c: [...C_SATIN], gloss: 0.72, metal: 0.45, mat: 1 };
  return { c: [...C_VIOLET], gloss: 0.4, metal: 0, mat: 0 };
}
export function bodiceWeights(x, y, z) {
  const w = [];
  const a = sstep(-39.0, -33.2, y), b = sstep(-45.6, -39.4, y), c = sstep(-50.5, -46.0, y);
  let ch = a, s2 = (1 - a) * b, s1 = (1 - a) * (1 - b) * c, pv = (1 - a) * (1 - b) * (1 - c);
  const br = z > 0 ? 0.8 * gauss(Math.hypot(x * 0.8, y + 30.0, (z - 4.0) * 0.6), 5.0) * ch : 0;
  push(w, 'chest', ch - br); push(w, 'breath', br); push(w, 'spine2', s2); push(w, 'spine1', s1); push(w, 'pelvis', pv);
  return w;
}
// スカートの付け根の輪（帯のすぐ下）: 角度ごとの半径
export const SKIRT_Y = -44.9, SKIRT_C = [0, SKIRT_Y, -2.2];
export function skirtRing(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const th = i / n * Math.PI * 2, sx = Math.sin(th), cz = Math.cos(th);
    let lo = 0, hi = 20; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (torsoCore(SKIRT_C[0] + sx * m, SKIRT_Y, SKIRT_C[2] + cz * m) - 0.7 > 0) hi = m; else lo = m; }
    out.push((lo + hi) / 2);
  }
  return out;
}

// ============================================================ ブルマ（ペチコートの下）
const dTh = nrm(sub(J.knee, J.hip)), dSh = nrm(sub(J.ankle, J.knee));
const L_TH = len(sub(J.knee, J.hip)), L_SH = len(sub(J.ankle, J.knee));
function thighLocal(ax, y, z) { const p = [ax - J.hip[0], y - J.hip[1], z - J.hip[2]]; const t = dot(p, dTh); const r = [p[0] - dTh[0] * t, p[1] - dTh[1] * t, p[2] - dTh[2] * t]; return [t, Math.hypot(r[0], r[1], r[2]), Math.atan2(r[0], r[2])]; }
export function bloomers(x, y, z) {
  const ax = Math.abs(x);
  let d = ellipsoid(ax, y, z, 0, -52.5, -2.0, 10.6, 9.0, 7.7);
  const e = [J.hip[0] + dTh[0] * 9.3, J.hip[1] + dTh[1] * 9.3, J.hip[2] + dTh[2] * 9.3];
  d = smin(d, rcone(ax, y, z, J.hip[0], J.hip[1], J.hip[2], e[0], e[1], e[2], 7.3, 7.0), 2.5);
  const [t, rho, phi] = thighLocal(ax, y, z);
  const ring = Math.hypot(t - 10.0 - 0.15 * Math.cos(12 * phi), rho - (6.55 + 0.38 * Math.cos(12 * phi))) - 0.62;
  d = smin(d, ring, 0.7);
  return smax(d, y + 46.3, 0.4);
}
export function bloomersWeights(x, y, z) {
  const ax = Math.abs(x); const [t] = thighLocal(ax, y, z);
  const wT = sstep(0.5, 7.0, t) * sstep(0.4, 2.4, ax);
  const w = []; push(w, 'pelvis', 1 - wT); push(w, x >= 0 ? 'thigh' : 'thigh@R', wT); return w;
}
export function bloomersShade(x, y, z) { const [t] = thighLocal(Math.abs(x), y, z); const c = [...C_WHITE]; mixc(c, [0.99, 0.90, 0.93], sstep(8.6, 10.4, t) * 0.6); return { c, gloss: 0.3, metal: 0, mat: 0 }; }

// ============================================================ 脚と靴（左）
const K = J.knee, AN = J.ankle, HP = J.hip;
function footCore(x, y, z) {
  let d = sphere(x, y, z, AN[0], AN[1] - 3.1, AN[2] - 1.4, 2.85);                                         // かかと
  d = smin(d, rcone(x, y, z, AN[0], AN[1] - 2.6, AN[2] + 0.1, AN[0] + 0.3, FLOOR + 2.05, 6.4, 2.7, 1.95), 1.4);   // 甲
  d = smin(d, ellipsoid(x, y, z, AN[0] + 0.4, FLOOR + 1.75, 8.5, 3.15, 1.6, 3.0), 1.0);                   // つま先
  return smax(d, FLOOR + 0.3 - y, 0.5);
}
function legCore(x, y, z) {
  let d = rcone(x, y, z, HP[0], HP[1], HP[2], K[0], K[1], K[2], 6.3, 4.25);
  d = smin(d, sphere(x, y, z, K[0], K[1] - 0.3, K[2] + 0.55, 4.15), 1.5);
  let sh = rcone(x, y, z, K[0], K[1], K[2], AN[0], AN[1], AN[2], 3.95, 2.55);
  sh = smin(sh, ellipsoid(x, y, z, K[0] - 0.05, K[1] - 9.5, K[2] - 1.9, 3.6, 8.5, 3.7), 1.6);            // ふくらはぎ
  d = smin(d, sh, 1.2);
  d = smin(d, sphere(x, y, z, AN[0], AN[1], AN[2], 2.6), 1.0);
  return smin(d, footCore(x, y, z), 1.1);
}
function shoeParts(x, y, z) {
  const fc = footCore(x, y, z);
  // 履き口: 甲は浅く、かかとは少し高い
  const yTop = mix(FLOOR + 5.0, FLOOR + 2.75, sstep(-4.6, -1.8, z)) + 3.2 * sstep(3.6, 6.2, z);
  let shell = smax(fc - 0.34, y - yTop, 0.35);
  // 靴底（少し張り出す）
  const sole = smax(fc - 0.52, y - (FLOOR + 0.62), 0.25);
  shell = smin(shell, sole, 0.2);
  shell = smax(shell, FLOOR - y, 0.12);
  // 甲のベルトと真珠
  const strap = smax(fc - 0.6, Math.abs(z - 0.9) - 0.55, 0.2);
  const strapK = smax(strap, FLOOR + 1.2 - y, 0.2);
  const pearl1 = sphere(x, y, z, AN[0] + 2.75, FLOOR + 3.3, 0.9, 0.66);                    // ベルトの留め
  const pearl2 = sphere(x, y, z, AN[0] + 0.45, FLOOR + 3.52, 7.6, 0.95);                   // つま先の飾り
  return { fc, shell, strap: strapK, pearl: Math.min(pearl1, pearl2) };
}
export function leg(x, y, z) {
  let d = legCore(x, y, z);
  if (y < FLOOR + 9) { const s = shoeParts(x, y, z); d = Math.min(d, s.shell); d = smin(d, s.strap, 0.1); d = Math.min(d, s.pearl); }
  return d;
}
export function legShade(x, y, z) {
  if (y < FLOOR + 9) {
    const s = shoeParts(x, y, z), lc = legCore(x, y, z);
    if (s.pearl < 0.06) return { c: [...C_PEARL], gloss: 0.95, metal: 0, mat: 2 };
    if (Math.min(s.shell, s.strap) < lc + 0.05) { const c = [...C_GOLD]; mixc(c, [0.80, 0.56, 0.24], sstep(FLOOR + 0.75, FLOOR + 0.45, y)); return { c, gloss: 0.82, metal: 0.85, mat: 1 }; }
  }
  const c = [...C_WHITE];
  mixc(c, [0.99, 0.90, 0.92], gauss(Math.hypot(x - K[0], y - K[1], z - K[2] - 3.5), 3.6) * 0.3);      // 膝がうっすら透ける
  return { c, gloss: 0.36, metal: 0, mat: 0 };
}
export function legWeights(x, y, z) {
  const w = [];
  const wF = sstep(AN[1] + 3.6, AN[1] - 1.6, y - sat((z - 1.0) / 5) * 6);     // 足（つま先側は高い所まで足）
  // 太もも〜すね: 膝の高さで分ける
  const t = (K[1] - y);                       // 膝より下が正
  const wh = Math.max(0, 1 - Math.abs(t) / 4.2);
  const th = t < 0 ? 1 - wh : 0, sh = t >= 0 ? 1 - wh : 0;
  push(w, 'thigh', th * (1 - wF)); push(w, 'knee', wh * (1 - wF)); push(w, 'shin', sh * (1 - wF)); push(w, 'foot', wF);
  return w;
}

export const LEN = { upper: L_UP, fore: L_FO, thigh: L_TH, shin: L_SH, hand: HS };

// ============================================================ 小物の位置（実行時に立体で足す）
export const BUTTONS = BTN;
// 襟ぐりの縁の線（閉じた折れ線, 頭座標）
export function necklinePath() {
  const off = 0.5, yF = NECK.yF, yB = NECK.yB, y0 = NECK.yF - 1.4, z0 = -3.2;
  const xsAt = (y) => NECK.xs + 0.05 * (y - NECK.yF);
  const bis = (f, lo, hi) => { for (let i = 0; i < 32; i++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; } return (lo + hi) / 2; };
  const zF = (x, y) => bis((z) => torsoCore(x, y, z) - off, z0, 16);
  const zB = (x, y) => -bis((z) => torsoCore(x, y, -z) - off, -z0, 18);
  const pts = [];
  const xf = xsAt(yF), xb = xsAt(yB), n = 14;
  for (let i = 0; i <= n; i++) { const x = -xf + 2 * xf * i / n; pts.push([x, yF, zF(x, yF)]); }
  const side = [];
  for (let a = 3; a <= 177; a += 3.5) {
    const ph = a * Math.PI / 180, sy = Math.sin(ph), cz = Math.cos(ph);
    let y = y0, x = xsAt(y), rho = 0;
    for (let it = 0; it < 3; it++) { rho = bis((r) => torsoCore(x, y0 + r * sy, z0 + r * cz) - off, 0, 16); y = y0 + rho * sy; x = xsAt(y); }
    const z = z0 + rho * cz;
    const yN = mix(yB, yF, sstep(NECK.z0, NECK.z1, z));
    if (y > yN + 0.35) side.push([x, y, z]);
  }
  for (const p of side) pts.push(p);
  for (let i = 0; i <= n; i++) { const x = xb - 2 * xb * i / n; pts.push([x, yB, zB(x, yB)]); }
  for (let i = side.length - 1; i >= 0; i--) pts.push([-side[i][0], side[i][1], side[i][2]]);
  return pts;
}

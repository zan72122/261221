// 姫の頭〜胴の SDF 彫刻（頭ローカル座標・m）。左右対称（|x| で評価）。
import { smin, smax, sphere, ellipsoid, capsule, roundCone, gauss, sstep, clamp } from './sdf.mjs';
import { FD, eyeAngles, lidOpen, lidS, lidUpper, lidLower, mouthY, mouthZ } from '../../src/princess/facedef.js';

const E = FD.eye, M = FD.mouth;

// ---- 唇（上・下）。戻り値 [d_up, d_lo]。口の線の奥行きは土台の表面から取る（表）
const lipOut = [0, 0];
let MZ = null; const MZ_H = 0.0005, MZ_N = 64;
function mouthZs(ax) {
  const f = Math.min(ax / MZ_H, MZ_N - 1.001), i = Math.floor(f), u = f - i;
  return MZ[i] + (MZ[i + 1] - MZ[i]) * u;
}
export function lips(ax, y, z) {
  const w = M.w;
  if (ax >= w) {
    const d = Math.hypot(ax - w, y - mouthY(w), z - mouthZs(w));
    lipOut[0] = d; lipOut[1] = d; return lipOut;
  }
  const t = ax / w, q = Math.max(1 - t * t, 0);
  const ym = mouthY(ax), zm = mouthZs(ax);
  const sl = (mouthZs(ax + 0.0006) - mouthZs(Math.max(ax - 0.0006, 0))) / (ax < 0.0006 ? ax + 0.0006 : 0.0012);
  const ca = 1 / Math.sqrt(1 + sl * sl); // 口の線が奥へ回り込む分の補正
  const ru = 0.00315 * Math.pow(q, 0.85) * (1 + 0.24 * Math.exp(-(((ax - 0.0050) / 0.0032) ** 2)) - 0.13 * Math.exp(-((ax / 0.0024) ** 2)));
  const rl = 0.00455 * Math.pow(q, 0.95) * (1 + 0.06 * Math.exp(-((ax / 0.008) ** 2)));
  lipOut[0] = Math.hypot(y - (ym + ru * 0.80), (z - (zm - ru * 0.42)) * ca) - ru;
  lipOut[1] = Math.hypot(y - (ym - rl * 0.84), (z - (zm - rl * 0.46)) * ca) - rl;
  return lipOut;
}

// ---- 耳（左耳のローカル枠で）
const earC = [0.0722, -0.0125, -0.0125];
const eu = (() => { const a = 12 * Math.PI / 180; return [0, Math.cos(a), -Math.sin(a)]; })();
const ew0 = (() => { const a = 21 * Math.PI / 180; return [Math.cos(a), 0, -Math.sin(a)]; })(); // 外向き＋やや後ろ（前から耳の内側が見える）
const ew = (() => { const d = ew0[0] * eu[0] + ew0[1] * eu[1] + ew0[2] * eu[2]; const v = [ew0[0] - d * eu[0], ew0[1] - d * eu[1], ew0[2] - d * eu[2]]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
const ev = [eu[1] * ew[2] - eu[2] * ew[1], eu[2] * ew[0] - eu[0] * ew[2], eu[0] * ew[1] - eu[1] * ew[0]]; // 後ろ向き
const EAR_S = 0.84;   // 耳全体の大きさ（頭を 1.10 倍にするので小さめに）
function ear(ax, y, z) { return ear1((ax - earC[0]) / EAR_S + earC[0], (y - earC[1]) / EAR_S + earC[1], (z - earC[2]) / EAR_S + earC[2]) * EAR_S; }
function ear1(ax, y, z) {
  const px = ax - earC[0], py = y - earC[1], pz = z - earC[2];
  if (px * px + py * py + pz * pz > 0.045 * 0.045) return 0.02;
  const a = px * eu[0] + py * eu[1] + pz * eu[2];
  let b = px * ev[0] + py * ev[1] + pz * ev[2];
  const c = px * ew[0] + py * ew[1] + pz * ew[2];
  if (b * ev[2] > 0) { /* noop */ }
  // ev が前向きになっていたら反転（後ろ側を b>0 に）
  const bb = ev[2] < 0 ? b : -b;
  const A = 0.0290, B = 0.0138 * (1 + 0.12 * clamp(a / A, -1, 1));
  // 耳介の板
  let d = ellipsoid(a, bb, c, 0.001, 0.0035, 0.0, A, B, 0.0030);
  // 耳輪（上〜後ろのふち）
  const ed = (Math.hypot(a / A, (bb - 0.0035) / B) - 1) * B;
  const rimW = sstep(-0.016, -0.004, a) * sstep(-0.012, 0.0, bb + a * 0.4);
  const rim = Math.hypot(ed + 0.0022, c - 0.0016) - 0.0023;
  d = smin(d, rim + (1 - rimW) * 0.004, 0.0025);
  // 対輪（内側の畝）
  const ah = Math.hypot((Math.hypot((a + 0.001) / 0.015, (bb - 0.0045) / 0.0062) - 1) * 0.0062, c - 0.0022) - 0.0017;
  d = smin(d, ah + (1 - sstep(-0.012, -0.002, a)) * 0.004, 0.0022);
  // 耳甲介のくぼみ
  d = smax(d, -ellipsoid(a, bb, c, -0.0035, 0.0005, 0.0048, 0.0082, 0.0052, 0.0050), 0.0025);
  // 耳たぶ
  d = smin(d, ellipsoid(a, bb, c, -0.0255, 0.0005, 0.0006, 0.0075, 0.0066, 0.0036), 0.004);
  // 耳珠
  d = smin(d, sphere(a, bb, c, -0.006, -0.0098, 0.0022, 0.0030), 0.003);
  return d;
}

// ---- 頭の土台（鼻・唇・目・耳の前）
function headBase(ax, y, z) {
  let d = ellipsoid(ax, y, z, 0, 0.034, -0.016, 0.0780, 0.0880, 0.0955);            // 頭蓋
  d = smin(d, ellipsoid(ax, y, z, 0, -0.0190, 0.0225, 0.0610, 0.0650, 0.0655), 0.034); // 顔の塊
  d = smin(d, ellipsoid(ax, y, z, 0, -0.0700, 0.0480, 0.0300, 0.0245, 0.0300), 0.024); // あごへのすぼまり
  d = smin(d, ellipsoid(ax, y, z, 0, -0.0655, 0.0600, 0.0225, 0.0190, 0.0255), 0.018); // 口もとの土台
  d = smin(d, sphere(ax, y, z, 0, -0.0880, 0.0735, 0.0140), 0.020);                   // あご先
  // ブラシ（押し出し＋／へこみ−）
  d += 0.0036 * gauss(ax, y, z, 0, -0.0080, 0.086, 0.016, 0.012, 0.02);       // 鼻根のくぼみ
  d += 0.0016 * gauss(ax, y, z, 0.068, 0.014, 0.040, 0.014, 0.022, 0.03);     // こめかみ
  d -= 0.0030 * gauss(ax, y, z, 0.058, -0.020, 0.032, 0.016, 0.018, 0.026);   // 頬骨（顔の最大幅を目の下あたりに）
  d -= 0.0038 * gauss(ax, y, z, 0.0360, -0.0470, 0.0620, 0.0200, 0.0190, 0.030); // 頬のふくらみ
  d -= 0.0034 * gauss(ax, y, z, 0.0430, -0.0600, 0.0430, 0.0190, 0.0170, 0.030); // 頬の下〜あごの線をなめらかに
  d -= 0.0012 * gauss(ax, y, z, 0.031, 0.020, 0.078, 0.022, 0.009, 0.02);     // 眉の土手
  d -= 0.0018 * gauss(ax, y, z, 0, 0.055, 0.070, 0.05, 0.035, 0.03);          // おでこの丸み
  d += 0.0010 * gauss(ax, y, z, 0, -0.0790, 0.082, 0.014, 0.0045, 0.012);     // 下唇の下の溝
  d += 0.0009 * gauss(ax, y, z, 0.0335, -0.0270, 0.0760, 0.0135, 0.0120, 0.020); // 目の下をなだらかに（下まぶたの段をなくす）
  return d;
}

function nose(ax, y, z) {
  let n = roundCone(ax, y, z, 0, -0.0060, 0.0770, 0, -0.0330, 0.0905, 0.0072, 0.0052); // 鼻すじ
  n = smin(n, sphere(ax, y, z, 0, -0.0385, 0.0955, 0.0060), 0.006);                     // 鼻先
  n = smin(n, ellipsoid(ax, y, z, 0.0072, -0.0420, 0.0868, 0.0036, 0.0034, 0.0050), 0.0075); // 小鼻
  n = smin(n, capsule(ax, y, z, 0, -0.0425, 0.0940, 0, -0.0452, 0.0870, 0.0022), 0.006);    // 鼻柱
  return n;
}

// ---- 首・肩・胴
function body(ax, y, z) {
  let d = roundCone(ax / 0.96, y, z, 0, -0.058, -0.0215, 0, -0.205, -0.0300, 0.0372, 0.0395); // 首
  let t = capsule(ax, y, z, 0, -0.2230, -0.030, 0.1040, -0.2265, -0.030, 0.0410);              // 肩
  t = smin(t, ellipsoid(ax, y, z, 0, -0.310, -0.022, 0.1040, 0.1150, 0.0770), 0.05);           // 胸
  t = smin(t, sphere(ax, y, z, 0.043, -0.312, 0.027, 0.037), 0.05);                            // 胸のふくらみ（控えめ）
  t = smin(t, ellipsoid(ax, y, z, 0, -0.405, -0.024, 0.0700, 0.0950, 0.0560), 0.034);          // ウエスト
  t = smin(t, ellipsoid(ax, y, z, 0, -0.545, -0.026, 0.1150, 0.1100, 0.0900), 0.045);          // 腰
  d = smin(d, t, 0.034);
  d = smin(d, capsule(ax, y, z, 0.018, -0.1965, 0.0265, 0.112, -0.1900, -0.010, 0.0050), 0.026); // 鎖骨（うっすら）
  d += 0.0030 * gauss(ax, y, z, 0, -0.190, 0.030, 0.012, 0.012, 0.014);                          // のどのくぼみ
  return d;
}

// 開口の輪郭（角度空間の折れ線）までの距離。外側でなめらか（lidOpen は目頭・目尻の縦線で折れる）
const LID_POLY = (() => {
  const n = 40, p = [];
  for (let i = 0; i <= n; i++) { const s = i / n; p.push(E.thIn + (E.thOut - E.thIn) * s, lidUpper(s)); }
  for (let i = n - 1; i >= 1; i--) { const s = i / n; p.push(E.thIn + (E.thOut - E.thIn) * s, lidLower(s)); }
  return new Float64Array(p);
})();
function lidDist(th, ph) {
  const P = LID_POLY, n = P.length / 2;
  let m = 1e9;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = P[i * 2], ay = P[i * 2 + 1], ex = P[j * 2] - ax, ey = P[j * 2 + 1] - ay;
    const px = th - ax, py = ph - ay;
    let t = (px * ex + py * ey) / (ex * ex + ey * ey); t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = px - ex * t, dy = py - ey * t, q = dx * dx + dy * dy;
    if (q < m) m = q;
  }
  return Math.sqrt(m);
}

// 目まわり（左目の枠で）: 眼窩まわりを眼球の殻まで沈め、まぶたの殻を足す
function eyeShell(d, ax, y, z) {
  const vx = ax - E.x, vy = y - E.y, vz = z - E.z;
  const r2 = vx * vx + vy * vy + vz * vz;
  if (r2 > 0.075 * 0.075 || vz < -0.006) return d;
  const r = Math.sqrt(r2);
  const an = eyeAngles(ax, y, z);
  const a0 = lidOpen(an.th, an.ph); // 開口の外側で正（rad）
  const a = a0 > 0 ? lidDist(an.th, an.ph) : 0;
  const cth = (an.th - (E.thIn + E.thOut) * 0.5), cph = an.ph - (-0.02);
  const psi = Math.atan2(cph, cth);
  const up = Math.max(Math.sin(psi), 0), dn = Math.max(-Math.sin(psi), 0), nasal = Math.max(-Math.cos(psi), 0), temp = Math.max(Math.cos(psi), 0);
  const K = 0.050 * up * up + 0.034 * dn * dn + 0.13 * nasal * nasal + 0.20 * temp * temp;
  const fade = Math.max(sstep(0.40, 0.62, a), 1 - sstep(0.002, 0.016, ax));   // 遠くと顔の中心線では何もしない（段差・折れ目を作らない）
  if (fade < 1) {
    const a3 = Math.max(a - 0.30, 0);
    const rs = E.R + E.lidT + 0.0005 + K * Math.pow(a, 1.5) + 0.25 * a3 * a3;
    const carved = smax(d, r - rs, 0.0060 + 0.0035 * dn);
    d = carved + (d - carved) * fade;
  }
  d = smin(d, r - (E.R + E.lidT), 0.0030);
  // 二重の折り目
  const s = lidS(an.th);
  if (s > 0.0 && s < 1.08 && a0 > 0) {
    const U = lidUpper(clamp(s, 0, 1));
    const dc = an.ph - U - 0.150;
    const win = sstep(0.02, 0.22, s) * sstep(1.08, 0.82, s) * Math.exp(-(((r - (E.R + E.lidT)) / 0.004) ** 2));
    d += 0.00085 * Math.exp(-((dc / 0.030) ** 2)) * win;
  }
  return d;
}
function eyeOpening(d, ax, y, z) {
  const vx = ax - E.x, vy = y - E.y, vz = z - E.z;
  const r2 = vx * vx + vy * vy + vz * vz;
  if (r2 > 0.045 * 0.045 || vz < 0) return d;
  const r = Math.sqrt(r2);
  const an = eyeAngles(ax, y, z);
  const a = lidOpen(an.th, an.ph);
  const reg = Math.max(a * (E.R + E.lidT), (E.R - 0.0013) - r, r - (E.R + E.lidT + 0.012));
  return smax(d, -reg, 0.00045);
}

// 髪の下地に使う頭の形（耳・鼻・目なし）
export function scalp(x, y, z) {
  const ax = Math.abs(x);
  let d = headBase(ax, y, z);
  if (y < -0.03) d = smin(d, body(ax, y, z), 0.022);
  return d;
}
// 唇なしの顔（口の線の奥行き表を作るのに使う）
function faceNoLips(ax, y, z) {
  let d = headBase(ax, y, z);
  if (y < -0.03) d = smin(d, body(ax, y, z), 0.022);
  if (z > 0.03 && y < 0.035 && y > -0.12) {
    d = eyeShell(d, ax, y, z);
    d = smin(d, nose(ax, y, z), 0.0065 + 0.0105 * sstep(-0.046, -0.030, y));
  }
  return d;
}
function buildMouthTable() {
  MZ = new Float64Array(MZ_N + 1);
  for (let i = 0; i <= MZ_N; i++) {
    const x = i * MZ_H, y = mouthY(x);
    let z = 0.12, d = faceNoLips(x, y, z);
    for (let k = 0; k < 300 && d > 0.00001; k++) { z -= Math.max(d * 0.5, 0.00001); d = faceNoLips(x, y, z); }
    MZ[i] = z;
  }
}
buildMouthTable();
export const mouthCorner = [M.w, mouthY(M.w), mouthZs(M.w)];
export const mouthCenterZ = mouthZs(0);

export function figure(x, y, z) {
  const ax = Math.abs(x);
  // 遠い所は粗い球で早期に返す
  const far = Math.hypot(ax, y + 0.20, z) - 0.42;
  if (far > 0.02) return far;
  let d = faceNoLips(ax, y, z);
  if (z > 0.03 && y < 0.035 && y > -0.12) {
    // 人中
    d = smax(d, -capsule(ax, y, z, 0, -0.0490, 0.0905, 0, -0.0595, mouthCenterZ + 0.0012, 0.0019), 0.0040);
    // 唇
    const lp = lips(ax, y, z);
    d = smin(d, smin(lp[0], lp[1], 0.0011), 0.0030);
    // 口角の小さなくぼみ
    d = smax(d, -sphere(ax, y, z, M.w + 0.0008, mouthCorner[1] + 0.0002, mouthCorner[2] + 0.0014, 0.0012), 0.0030);
    // 鼻の穴
    d = eyeOpening(d, ax, y, z);
  }
  if (ax > 0.045 && z < 0.03 && z > -0.06) d = smin(d, ear(ax, y, z), 0.0045);
  return d;
}

// 唇マスク用: 唇の表面からの距離（負=唇の内側）
export function lipDist(x, y, z) { const lp = lips(Math.abs(x), y, z); return Math.min(lp[0], lp[1]); }
export function upperLipDist(x, y, z) { return lips(Math.abs(x), y, z)[0]; }

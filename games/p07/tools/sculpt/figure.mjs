// 姫の頭〜胴の SDF 彫刻（頭ローカル座標・m）。左右対称（|x| で評価）。
import { smin, smax, sphere, ellipsoid, capsule, roundCone, gauss, sstep, clamp } from './sdf.mjs';
import { FD, eyeAngles, lidOpen, lidS, lidUpper, mouthY, mouthZ } from '../../src/princess/facedef.js';

const E = FD.eye, M = FD.mouth;

// ---- 唇（上・下）。戻り値 [d_up, d_lo]
const lipOut = [0, 0];
export function lips(ax, y, z) {
  const w = M.w;
  if (ax >= w) {
    const d = Math.hypot(ax - w, y - mouthY(w), z - mouthZ(w));
    lipOut[0] = d; lipOut[1] = d; return lipOut;
  }
  const t = ax / w, q = Math.max(1 - t * t, 0);
  const ym = mouthY(ax), zm = mouthZ(ax);
  const ca = 1 / Math.sqrt(1 + (2 * M.back * t / w) * (2 * M.back * t / w)); // 口の線が奥へ回り込む分の補正
  const ru = 0.00290 * Math.pow(q, 0.70) * (1 + 0.26 * Math.exp(-((ax - 0.0048) / 0.0030) ** 2) - 0.12 * Math.exp(-((ax / 0.0024) ** 2)));
  const rl = 0.00420 * Math.pow(q, 0.82) * (1 + 0.06 * Math.exp(-((ax / 0.008) ** 2)));
  lipOut[0] = Math.hypot(y - (ym + ru * 0.80), (z - (zm + 0.0017 * q)) * ca) - ru;
  lipOut[1] = Math.hypot(y - (ym - rl * 0.84), (z - (zm + 0.0006 * q)) * ca) - rl;
  return lipOut;
}

// ---- 耳（左耳のローカル枠で）
const earC = [0.0735, -0.0125, -0.0135];
const eu = (() => { const a = 12 * Math.PI / 180; return [0, Math.cos(a), -Math.sin(a)]; })();
const ew0 = (() => { const a = 30 * Math.PI / 180; return [Math.cos(a), 0, -Math.sin(a)]; })(); // 外向き＋やや後ろ（前から耳の内側が見える）
const ew = (() => { const d = ew0[0] * eu[0] + ew0[1] * eu[1] + ew0[2] * eu[2]; const v = [ew0[0] - d * eu[0], ew0[1] - d * eu[1], ew0[2] - d * eu[2]]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
const ev = [eu[1] * ew[2] - eu[2] * ew[1], eu[2] * ew[0] - eu[0] * ew[2], eu[0] * ew[1] - eu[1] * ew[0]]; // 後ろ向き
function ear(ax, y, z) {
  const px = ax - earC[0], py = y - earC[1], pz = z - earC[2];
  if (px * px + py * py + pz * pz > 0.045 * 0.045) return 0.02;
  const a = px * eu[0] + py * eu[1] + pz * eu[2];
  let b = px * ev[0] + py * ev[1] + pz * ev[2];
  const c = px * ew[0] + py * ew[1] + pz * ew[2];
  if (b * ev[2] > 0) { /* noop */ }
  // ev が前向きになっていたら反転（後ろ側を b>0 に）
  const bb = ev[2] < 0 ? b : -b;
  const A = 0.0265, B = 0.0125 * (1 + 0.28 * clamp(a / A, -1, 1));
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
  d = smin(d, ellipsoid(a, bb, c, -0.0225, 0.0005, 0.0006, 0.0072, 0.0064, 0.0036), 0.004);
  // 耳珠
  d = smin(d, sphere(a, bb, c, -0.006, -0.0098, 0.0022, 0.0030), 0.003);
  return d;
}

// ---- 頭の土台（鼻・唇・目・耳の前）
function headBase(ax, y, z) {
  let d = ellipsoid(ax, y, z, 0, 0.036, -0.016, 0.0780, 0.0920, 0.0960);            // 頭蓋
  d = smin(d, ellipsoid(ax, y, z, 0, -0.0200, 0.0220, 0.0655, 0.0650, 0.0640), 0.034); // 顔の塊
  d = smin(d, ellipsoid(ax, y, z, 0, -0.0780, 0.0500, 0.0230, 0.0210, 0.0270), 0.046); // あごへのすぼまり
  d = smin(d, sphere(ax, y, z, 0.0370, -0.0450, 0.0510, 0.0265), 0.030);              // 頬
  d = smin(d, ellipsoid(ax, y, z, 0, -0.0655, 0.0620, 0.0265, 0.0200, 0.0262), 0.020); // 口もとの土台
  d = smin(d, sphere(ax, y, z, 0, -0.0890, 0.0668, 0.0158), 0.020);                   // あご先
  // ブラシ（押し出し＋／へこみ−）
  d += 0.0042 * gauss(ax, y, z, 0, -0.0075, 0.086, 0.017, 0.012, 0.02);       // 鼻根のくぼみ
  d += 0.0020 * gauss(ax, y, z, 0.070, 0.012, 0.040, 0.014, 0.022, 0.03);     // こめかみ
  d -= 0.0018 * gauss(ax, y, z, 0.050, -0.030, 0.050, 0.02, 0.016, 0.02);     // 頬骨
  d -= 0.0014 * gauss(ax, y, z, 0.031, 0.022, 0.078, 0.022, 0.009, 0.02);     // 眉の土手
  d -= 0.0022 * gauss(ax, y, z, 0, 0.060, 0.070, 0.05, 0.035, 0.03);          // おでこの丸み
  d += 0.0016 * gauss(ax, y, z, 0.026, -0.0730, 0.074, 0.008, 0.008, 0.012);  // 口角の横のへこみ
  d += 0.0010 * gauss(ax, y, z, 0, -0.0805, 0.080, 0.014, 0.0045, 0.012);     // 下唇の下の溝
  return d;
}

function nose(ax, y, z) {
  let n = roundCone(ax, y, z, 0, -0.0020, 0.0770, 0, -0.0370, 0.0950, 0.0082, 0.0068); // 鼻すじ
  n = smin(n, sphere(ax, y, z, 0, -0.0418, 0.0985, 0.0074), 0.006);                     // 鼻先
  n = smin(n, ellipsoid(ax, y, z, 0.0100, -0.0458, 0.0888, 0.0054, 0.0050, 0.0066), 0.0055); // 小鼻
  n = smin(n, capsule(ax, y, z, 0, -0.0468, 0.0965, 0, -0.0490, 0.0885, 0.0030), 0.004);    // 鼻柱
  return n;
}

// ---- 首・肩・胴
function body(ax, y, z) {
  let d = roundCone(ax / 0.96, y, z, 0, -0.058, -0.0215, 0, -0.205, -0.0300, 0.0372, 0.0395); // 首
  let t = capsule(ax, y, z, 0, -0.2230, -0.030, 0.1040, -0.2265, -0.030, 0.0410);              // 肩
  t = smin(t, ellipsoid(ax, y, z, 0, -0.310, -0.022, 0.1160, 0.1150, 0.0800), 0.05);           // 胸
  t = smin(t, sphere(ax, y, z, 0.046, -0.312, 0.030, 0.040), 0.05);                            // 胸のふくらみ（控えめ）
  t = smin(t, ellipsoid(ax, y, z, 0, -0.405, -0.024, 0.0860, 0.0950, 0.0650), 0.06);           // ウエスト
  t = smin(t, ellipsoid(ax, y, z, 0, -0.540, -0.026, 0.1280, 0.1150, 0.0950), 0.07);           // 腰
  d = smin(d, t, 0.034);
  d = smin(d, capsule(ax, y, z, 0.016, -0.1955, 0.0300, 0.118, -0.1880, -0.006, 0.0052), 0.014); // 鎖骨
  d += 0.0030 * gauss(ax, y, z, 0, -0.190, 0.030, 0.012, 0.012, 0.014);                          // のどのくぼみ
  return d;
}

// 目まわりの処理（左目の枠で）。d を受け取り返す
function eyeRegion(d, ax, y, z) {
  const vx = ax - E.x, vy = y - E.y, vz = z - E.z;
  const r2 = vx * vx + vy * vy + vz * vz;
  if (r2 > 0.05 * 0.05) return d;
  const r = Math.sqrt(r2);
  const an = eyeAngles(ax, y, z);
  const a = lidOpen(an.th, an.ph); // 開口の外側で正（rad）
  // 漏斗: 開口のふちから離れるほど外へ開く面より外を削る（まぶた〜眉下・目頭・下まぶたの面）
  if (vz > -0.004) {
    const s = lidS(an.th);
    const cth = (an.th - (E.thIn + E.thOut) * 0.5), cph = an.ph - (-0.02);
    const psi = Math.atan2(cph, cth);
    const up = Math.max(Math.sin(psi), 0), dn = Math.max(-Math.sin(psi), 0), nasal = Math.max(-Math.cos(psi), 0), temp = Math.max(Math.cos(psi), 0);
    const K = 0.050 * up * up + 0.070 * dn * dn + 0.13 * nasal * nasal + 0.060 * temp * temp;
    const ap = Math.max(a, 0);
    const rs = E.R + E.lidT + 0.0006 + K * Math.pow(ap, 1.5) + 0.30 * ap * ap * ap;
    d = smax(d, r - rs, 0.0050);
  }
  // まぶたの殻
  d = smin(d, r - (E.R + E.lidT), 0.0038);
  // 開口（眼球の少し内側まで）
  const reg = Math.max(a * (E.R + E.lidT), (E.R - 0.0013) - r, r - (E.R + E.lidT + 0.012));
  d = smax(d, -reg, 0.00045);
  return d;
}

export function figure(x, y, z) {
  const ax = Math.abs(x);
  // 遠い所は粗い球で早期に返す
  const far = Math.hypot(ax, y + 0.20, z) - 0.42;
  if (far > 0.02) return far;
  let d = headBase(ax, y, z);
  if (y < -0.03) d = smin(d, body(ax, y, z), 0.022);
  if (z > 0.03 && y < 0.03 && y > -0.12) {
    // 鼻
    d = smin(d, nose(ax, y, z), 0.0085);
    // 人中
    d = smax(d, -capsule(ax, y, z, 0, -0.0520, 0.0940, 0, -0.0615, 0.0958, 0.0021), 0.0042);
    // 唇
    const lp = lips(ax, y, z);
    d = smin(d, smin(lp[0], lp[1], 0.0011), 0.0034);
    // 口角の小さなくぼみ
    d = smax(d, -sphere(ax, y, z, M.w + 0.0012, mouthY(M.w) + 0.0002, mouthZ(M.w) + 0.0022, 0.0022), 0.0034);
    // 鼻の穴
    d = smax(d, -ellipsoid(ax, y, z, 0.0056, -0.0495, 0.0925, 0.0029, 0.0020, 0.0040), 0.0014);
    d = eyeRegion(d, ax, y, z);
  }
  if (ax > 0.045 && z < 0.03 && z > -0.06) d = smin(d, ear(ax, y, z), 0.0045);
  return d;
}

// 唇マスク用: 唇の表面からの距離（負=唇の内側）
export function lipDist(x, y, z) { const lp = lips(Math.abs(x), y, z); return Math.min(lp[0], lp[1]); }
export function upperLipDist(x, y, z) { return lips(Math.abs(x), y, z)[0]; }

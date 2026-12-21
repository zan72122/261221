// 姫の頭・首・胸もとの距離関数（肌）。M = 表情の変化量 {smile, oh, brow, pout}
import { smin, smax, sdSphere, sdEllipsoid, sdCapsule, clamp, mix, sstep, DEG, bezierDist } from './sdf.mjs';
import { EYE, LID, lidUpper, lidLower, eyeLocal } from '../../src/princess/def.js';

const tmp = [0, 0, 0], tb = [0, 0];
export const M0 = { smile: 0, oh: 0, brow: 0, pout: 0 };

// ---------- 目のあな（角度での距離。内側が負） ----------
function lidSlope(fn, th) { const e = 0.01; return (fn(th + e) - fn(th - e)) / (2 * e); }
export function openingAng(th, ph) {
  const t = (th - LID.thIn) / (LID.thOut - LID.thIn);
  if (t <= 0.0) return Math.hypot((th - LID.thIn) * Math.cos(ph), ph - LID.phIn);
  if (t >= 1.0) return Math.hypot((th - LID.thOut) * Math.cos(ph), ph - LID.phOut);
  const pu = lidUpper(th), pl = lidLower(th);
  const su = clamp(lidSlope(lidUpper, th), -6, 6), sl = clamp(lidSlope(lidLower, th), -6, 6);
  const a = (pu - ph) / Math.sqrt(1 + su * su), b = (ph - pl) / Math.sqrt(1 + sl * sl);
  let d = -Math.min(a, b);
  // 目じり・目頭の近くは角の点までの距離で丸める
  if (d > 0) {
    const dc0 = Math.hypot((th - LID.thIn) * Math.cos(ph), ph - LID.phIn), dc1 = Math.hypot((th - LID.thOut) * Math.cos(ph), ph - LID.phOut);
    d = Math.min(d, dc0, dc1);
  }
  return d;
}

// ---------- 口のまわり ----------
const MOUTH = { y: -0.0505, z: 0.0815, w: 0.0182 };
function mouthParams(M) {
  const w = MOUTH.w * (1 + 0.16 * M.smile - 0.30 * M.oh - 0.12 * M.pout);
  return { w, lift: 0.0042 * M.smile - 0.0006 * M.pout, back: 0.002 * M.smile, open: 0.0052 * M.oh, fwd: 0.0022 * M.oh + 0.0022 * M.pout };
}
// 口の線の高さ（x ごと）
function mouthLineY(ax, mp) { const u = clamp(ax / mp.w, 0, 1.3); return MOUTH.y + (0.0012 + mp.lift) * u * u - 0.0004 * Math.exp(-(ax * ax) / (0.004 * 0.004)); }
// 歯ならびに沿った奥行き
function mouthZ(ax, mp) { return MOUTH.z + mp.fwd - 15.0 * ax * ax - mp.back * (ax / mp.w) * (ax / mp.w); }
function sdLips(x, y, z, M) {
  const mp = mouthParams(M);
  const ax = Math.abs(x);
  const u = clamp(ax / mp.w, 0, 1);
  const ly = mouthLineY(ax, mp), lz = mouthZ(Math.min(ax, mp.w), mp);
  const taper = Math.pow(Math.max(1 - u * u, 0), 0.62);
  // 上くちびる: 山が2つ（キューピッドの弓）
  const bow = 1.0 - 0.24 * Math.exp(-(ax * ax) / (0.0030 * 0.0030)) + 0.16 * Math.exp(-((ax - 0.0056) * (ax - 0.0056)) / (0.0045 * 0.0045));
  const hu = (0.0070 + 0.0006 * M.pout) * taper * bow + 0.0004;
  const hl = (0.0086 + 0.0012 * M.pout) * Math.pow(Math.max(1 - u * u, 0), 0.75) + 0.0004;
  const gap = mp.open * Math.pow(Math.max(1 - u * u, 0), 0.8);
  // 断面は楕円。上
  const ryU = hu * 0.5, rzU = 0.0062 * (0.40 + 0.60 * taper), cyU = ly + gap + ryU * 0.90, czU = lz - rzU * 0.42 + 0.0008 * (1 - u);
  const ryL = hl * 0.5, rzL = 0.0068 * (0.40 + 0.60 * taper), cyL = ly - gap - ryL * 0.90, czL = lz - rzL * 0.50 - 0.0006;
  const over = Math.max(ax - mp.w, 0);
  const dU = ellipse2(y - cyU, z - czU, ryU, rzU, over);
  const dL = ellipse2(y - cyL, z - czL, ryL, rzL, over);
  return smin(dU, dL, 0.0009 + 0.0010 * M.oh);
}
function ellipse2(py, pz, ry, rz, over) {
  const ay = py / ry, az = pz / rz;
  const k0 = Math.sqrt(ay * ay + az * az);
  let d;
  if (k0 < 1e-6) d = -Math.min(ry, rz);
  else { const by = py / (ry * ry), bz = pz / (rz * rz); d = k0 * (k0 - 1) / Math.sqrt(by * by + bz * bz); }
  if (over > 0) d = Math.sqrt(Math.max(d, 0) * Math.max(d, 0) + over * over) + Math.min(d, 0);
  return d;
}

// ---------- 耳 ----------
const EAR = { x: 0.0742, y: 0.004, z: -0.016 };
const earTilt = 13 * DEG, earFlare = 24 * DEG;
const ect = Math.cos(earTilt), est = Math.sin(earTilt), ecf = Math.cos(earFlare), esf = Math.sin(earFlare);
function sdEar(ax, y, z) {
  // 局所: u = 上（少し後ろへ倒す）, v = 後ろ, n = 外
  const px = ax - EAR.x, py = y - EAR.y, pz = z - EAR.z;
  const u = py * ect - pz * est;         // 上
  let v0 = -(py * est + pz * ect);        // 後ろ
  // 外開き: 前のふちを軸に後ろが外へ
  const vv = v0 + 0.012;
  const v = vv * ecf + px * esf - 0.012, n = px * ecf - vv * esf;
  // 耳たぶまでの板
  const shape = 1.0 - 0.22 * sstep(0.0, -0.026, u);
  let d = sdEllipsoid(u, v, n, 0.002, 0.0, 0.0, 0.0285, 0.0162 * shape, 0.0042);
  // 耳のふち（らせん）
  const er = Math.hypot(u - 0.002, (v) * (0.0285 / 0.0162)) ;
  const ang = Math.atan2(u - 0.002, v);
  const rimMask = sstep(-1.9, -1.1, ang) * (1 - sstep(2.4, 3.05, ang)) + sstep(2.6, 3.1, ang) * 0.0;
  const rim = Math.hypot((er - 0.0262) * 0.62, n - 0.0026) - 0.0030;
  d = smin(d, mix(0.02, rim, clamp(rimMask + (ang > 1.2 ? 1 : 0), 0, 1)), 0.0035);
  // くぼみ
  const bowl = sdEllipsoid(u, v, n, -0.0015, -0.0015, 0.0062, 0.0125, 0.0082, 0.0062);
  d = smax(d, -bowl, 0.004);
  const scapha = sdEllipsoid(u, v, n, 0.0135, 0.0015, 0.0058, 0.0085, 0.0085, 0.0034);
  d = smax(d, -scapha, 0.0035);
  // 対輪（内側の山）
  bezierDist(u, v, n, [-0.011, 0.0065, 0.0022], [0.006, 0.0105, 0.0032], [0.0155, -0.002, 0.0026], tb, 8);
  d = smin(d, tb[0] - 0.0024, 0.003);
  // 耳たぶ・耳珠
  d = smin(d, sdEllipsoid(u, v, n, -0.0245, -0.0005, 0.0005, 0.0072, 0.0064, 0.0036), 0.004);
  d = smin(d, sdEllipsoid(u, v, n, -0.0035, -0.0128, 0.0035, 0.0042, 0.0030, 0.0030), 0.003);
  return d;
}

// ---------- 鼻 ----------
function sdNose(x, y, z) {
  const ax = Math.abs(x);
  // 鼻すじ（ゆるく反った線。目の間ではほとんど消える）
  bezierDist(x, y, z, [0, 0.004, 0.0665], [0, -0.010, 0.0760], [0, -0.0205, 0.0890], tb, 10);
  const tt = tb[1];
  const rb = mix(0.0026, 0.0060, tt * tt);
  let d = tb[0] - rb;
  // 鼻先
  d = smin(d, sdEllipsoid(x, y, z, 0, -0.0214, 0.0902, 0.0068, 0.0066, 0.0071), 0.006);
  // 小鼻（左右をなめらかに）
  const al = (sx) => sdEllipsoid(x, y, z, sx * 0.0073, -0.0257, 0.0830, 0.0045, 0.0045, 0.0058);
  d = smin(d, smin(al(1), al(-1), 0.002), 0.0045);
  // 鼻柱
  d = smin(d, sdCapsule(x, y, z, 0, -0.0290, 0.0910, 0, -0.0312, 0.0815, 0.0032, 0.0036), 0.004);
  // 鼻のあな
  const ns = sdEllipsoid(ax, y, z, 0.0041, -0.0318, 0.0843, 0.0016, 0.0018, 0.0031);
  d = smax(d, -ns, 0.0018);
  return d;
}

// ---------- 顔のもとの形 ----------
export function sdFaceBase(x, y, z, M) {
  const ax = Math.abs(x);
  // 頭の鉢
  let d = sdEllipsoid(x, y, z, 0, 0.030, -0.012, 0.0775, 0.089, 0.0915);
  // 顔の面（下ほど細い）
  const narrow = 1.0 - 0.29 * sstep(0.0, -0.085, y);
  const face = sdEllipsoid(x / narrow, y, z, 0, -0.016, 0.010, 0.0660, 0.0700, 0.0720) * narrow;
  d = smin(d, face, 0.032);
  // 目の外側の骨〜ほお骨（顔の正面を広く平らに）
  const zy = (sx) => sdEllipsoid(x, y, z, sx * 0.0500, 0.0020, 0.0370, 0.0185, 0.0230, 0.0245);
  d = smin(d, smin(zy(1), zy(-1), 0.02), 0.022);
  // ほお
  const cheekUp = 0.0022 * M.smile;
  const ck = (sx) => sdEllipsoid(x, y, z, sx * 0.0340, -0.0200 + cheekUp, 0.0470 + 0.0012 * M.smile, 0.0240, 0.0240, 0.0250);
  d = smin(d, smin(ck(1), ck(-1), 0.02), 0.026);
  // あご
  d = smin(d, sdEllipsoid(x, y, z, 0, -0.0748 - 0.0025 * M.oh, 0.0560, 0.0195, 0.0135, 0.0145), 0.024);
  // 下のほおのやわらかいふくらみ（あごを丸く）
  const lc = (sx) => sdEllipsoid(x, y, z, sx * 0.0310, -0.0470, 0.0420, 0.0200, 0.0190, 0.0200);
  d = smin(d, smin(lc(1), lc(-1), 0.02), 0.022);
  // あごの線
  const jw = (sx) => sdCapsule(x, y, z, sx * 0.012, -0.0790, 0.0440, sx * 0.0405, -0.0340, -0.0140, 0.0100, 0.0125);
  d = smin(d, smin(jw(1), jw(-1), 0.02), 0.022);
  // 口もとのふくらみ
  d = smin(d, sdEllipsoid(x, y, z, 0, -0.0470, 0.0560, 0.0235, 0.0205, 0.0220), 0.024);
  // 目のくぼみ
  const so = sdEllipsoid(ax, y, z, 0.0345, 0.0020, 0.0840, 0.0290, 0.0225, 0.0190);
  d = smax(d, -so, 0.018);
  return d;
}

// ---------- 首・肩・胸 ----------
function sdBust(x, y0, z) {
  const y = y0 - 0.018;   // 首から下を少し上げる（首を短く）
  const ax = Math.abs(x);
  // 首
  let d = sdCapsule(x, y, z, 0, -0.078, -0.016, 0, -0.215, -0.034, 0.0290, 0.0340);
  // 僧帽筋〜肩
  const tr = (sx) => sdCapsule(x, y, z, sx * 0.026, -0.172, -0.036, sx * 0.117, -0.218, -0.030, 0.024, 0.028);
  d = smin(d, smin(tr(1), tr(-1), 0.03), 0.034);
  // 肩の丸み
  d = smin(d, sdSphere(ax, y, z, 0.124, -0.236, -0.028, 0.0330), 0.03);
  // 胸郭
  d = smin(d, sdEllipsoid(x, y, z, 0, -0.305, -0.018, 0.102, 0.105, 0.066), 0.045);
  // 胸
  const bu = (sx) => sdEllipsoid(x, y, z, sx * 0.045, -0.322, 0.034, 0.040, 0.037, 0.033);
  d = smin(d, smin(bu(1), bu(-1), 0.03), 0.03);
  // 鎖骨（ほのかに）
  const cl = (sx) => sdCapsule(x, y, z, sx * 0.014, -0.2135, 0.0245, sx * 0.108, -0.205, 0.000, 0.0054, 0.0058);
  d = smin(d, smin(cl(1), cl(-1), 0.006), 0.014);
  // のどのくぼみ
  d = smax(d, -sdSphere(x, y, z, 0, -0.213, 0.034, 0.0105), 0.014);
  // 胴（腰へ細く）
  d = smin(d, sdCapsule(x * 0.80, y, z, 0, -0.36, -0.016, 0, -0.50, -0.012, 0.070, 0.058) / 1.0, 0.04);
  d = smin(d, sdEllipsoid(x, y, z, 0, -0.585, -0.020, 0.105, 0.075, 0.085), 0.06);
  return d;
}

// ---------- 全体 ----------
// 部品は「その部品を包む球までの距離 < いまの距離 + 混ざる幅」のときだけ計算する（結果は変わらず、速い）
export function skinSDF(x, y, z, M = M0) {
  const ax = Math.abs(x);
  let d = sdFaceBase(x, y, z, M);
  // 首から下
  if (y + 0.008 < d + 0.021) d = smin(d, Math.max(sdBust(x, y, z), y + 0.008), 0.020);
  // 耳
  { const be = sdSphere(ax, y, z, 0.0760, 0.004, -0.018, 0.036); if (be < d + 0.006) d = smin(d, Math.max(sdEar(ax, y, z), be), 0.0055); }
  // 鼻
  const bn = sdSphere(x, y, z, 0, -0.012, 0.080, 0.030);
  if (bn < d + 0.0095) {
    d = smin(d, Math.max(sdNose(x, y, z), bn), 0.0090);
    // 人中
    const ph = sdCapsule(x, y, z, 0, -0.0345, 0.0860, 0, -0.0440, 0.0880, 0.0026, 0.0030);
    d = smax(d, -ph, 0.0040);
  }
  // 口
  const bm = sdSphere(x, y, z, 0, -0.052, 0.074, 0.032);
  if (bm < d + 0.006) {
    d = smin(d, Math.max(sdLips(x, y, z, M), bm), 0.0036);
    const mp = mouthParams(M);
    // 口角のくぼみ
    const cy = mouthLineY(mp.w, mp), cz = mouthZ(mp.w, mp);
    const cn = sdSphere(ax, y, z, mp.w + 0.0020, cy + 0.0004, cz + 0.0031, 0.0012 + 0.0003 * M.smile);
    d = smax(d, -cn, 0.0036);
    // 「お」の口のなか
    if (M.oh > 0) { const cav = sdEllipsoid(x, y, z, 0, MOUTH.y, mouthZ(0, mp) + 0.001, mp.w * 0.62, mp.open * 1.05 + 1e-4, 0.011); d = smax(d, -cav, 0.0016); }
  }
  // 目: まぶたの殻 → あな
  eyeLocal(ax, y, z, 1, tmp);
  const rl = EYE.r + EYE.lid;
  const rq = Math.hypot(tmp[0], tmp[1], tmp[2]);
  if (rq - rl < d + 0.0125) {
    const qx = tmp[0], qy = tmp[1], qz = tmp[2];
    d = smin(d, rq - rl, 0.0120);
    if (qz > 0.0 && rq > 0.004) {
      const th = Math.atan2(qx, qz), ph = Math.asin(clamp(qy / rq, -1, 1));
      const oa = openingAng(th, ph);
      const cut = oa * rq;                 // 内側が負
      const lim = rq - (rl + 0.016);       // 前へのびすぎないように
      d = smax(d, -smax(cut, lim, 0.002), 0.0010);
    }
  }
  return d;
}

// ---------- 肌の色わけ（0..1） ----------
export function skinFields(x, y, z, out) {
  const ax = Math.abs(x);
  // くちびる
  const dl = sdLips(x, y, z, M0);
  out.lips = 1 - sstep(0.0002, 0.0020, dl);
  // ほおの赤み
  const bx = (ax - 0.040) / 0.024, by = (y + 0.027) / 0.019, bz = (z - 0.058) / 0.03;
  out.blush = Math.exp(-(bx * bx + by * by + bz * bz) * 1.1);
  // 鼻先・耳のほんのりした赤み
  const nx = x / 0.011, ny = (y + 0.024) / 0.010, nz = (z - 0.094) / 0.012;
  const ear = (ax > 0.05 && z < 0.03) ? 1 - sstep(0.0, 0.0035, sdEar(ax, y, z)) : 0;
  out.warm = Math.max(Math.exp(-(nx * nx + ny * ny + nz * nz)) * 0.45, ear * 0.75);
  // 薄さ（光が透ける所）: 耳・小鼻
  out.thin = Math.max(ear, Math.exp(-(nx * nx * 0.6 + ny * ny + nz * nz) * 1.3) * 0.5);
  return out;
}

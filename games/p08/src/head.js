// 姫の頭〜首〜肩（1枚の連続メッシュ）を式から生成する。
// 方式: 水平な輪切り（極座標の半径関数）で頭・首・肩を作ってなめらかに合成し、
//       正面から見た (x, y) の関数として目鼻口を彫る。まぶたの縁・唇の輪郭・あごの線に
//       格子の行がぴったり沿うように標本位置を曲げてあるので、縁がギザギザにならない。
// 単位はメートル。原点は両目の高さ・頭の中心。+Y 上、+Z 顔の前、+X 本人の左（見る側の右）。
import { clamp, sat, lerp, smooth, smoother, gauss, gauss2, smax, curve } from './util.js';

const DEG = Math.PI / 180;

export const HP = {
  eye: {
    cx: 0.0360, cy: 0.0026, cz: 0.0565, rx: 0.0272, ry: 0.0262, rz: 0.0205, yaw: 11 * DEG,
    xi: 0.0150, xo: 0.0568, yi: -0.0030, yo: 0.0040,
    Hu: 0.0138, Hl: 0.0092, ku: 0.86, pu: 0.80, kl: 1.12, pl: 0.90,
    lidT: 0.0011, edge: 0.0013, irisR: 0.0153,
  },
  mouth: { y0: -0.0535, hw: 0.0158 },
  brow: { x0: 0.0105, x1: 0.0640 },
  yTop: 0.1280,
  neckPivot: [0, -0.140, -0.028],
  headPivot: [0, -0.070, -0.010],
};

function LUT(fn, a, b, n = 1024) {
  const t = new Float64Array(n + 1), k = n / (b - a);
  for (let i = 0; i <= n; i++) t[i] = fn(a + i / k);
  return (x) => {
    let u = (x - a) * k; if (u <= 0) return t[0]; if (u >= n) return t[n];
    const i = u | 0; u -= i; return t[i] + (t[i + 1] - t[i]) * u;
  };
}

// ---------- 輪切りの形（高さ y の関数） ----------
const Y_LO = -0.40, Y_HI = 0.13;
const za_ = (y) => {
  // 輪切りの中心線（首の傾きに沿う）
  if (y >= -0.045) return 0;
  const lin = y > -0.178 ? -0.010 + 0.28 * (y + 0.09) : -0.0346 + 0.07 * (y + 0.178);
  const neck = y < -0.178 ? lin : lerp(-0.0346 + 0.07 * (y + 0.178), lin, smooth(-0.203, -0.163, y));
  return lerp(neck, 0, smooth(-0.09, -0.040, y));
};
const ZA = LUT(za_, Y_LO, Y_HI, 2048);
// 頭（閉じる前の筒）
const WH = LUT(curve([[-0.110, 0.0380], [-0.092, 0.0404], [-0.083, 0.0438], [-0.073, 0.0482], [-0.062, 0.0536], [-0.050, 0.0598], [-0.035, 0.0664], [-0.020, 0.0714], [0.000, 0.0742], [0.025, 0.0786], [0.050, 0.0802], [0.13, 0.0802]]), Y_LO, Y_HI);
const ZFH = LUT(curve([[-0.110, 0.0745], [-0.092, 0.0766], [-0.082, 0.0794], [-0.070, 0.0808], [-0.052, 0.0835], [-0.028, 0.0836], [-0.002, 0.0790], [0.030, 0.0866], [0.060, 0.0880], [0.13, 0.0870]]), Y_LO, Y_HI);
const ZBH = LUT(curve([[-0.13, -0.058], [-0.08, -0.074], [-0.05, -0.090], [-0.02, -0.102], [0.02, -0.107], [0.06, -0.103], [0.13, -0.097]]), Y_LO, Y_HI);
const NFH = LUT(curve([[-0.10, 2.0], [-0.07, 2.05], [-0.040, 2.25], [-0.012, 2.70], [0.008, 2.80], [0.045, 2.40], [0.10, 2.1]]), Y_LO, Y_HI);
// 首
const RN = LUT(curve([[-0.24, 0.038], [-0.201, 0.0325], [-0.171, 0.0275], [-0.134, 0.0252], [-0.098, 0.0254], [-0.066, 0.0270], [-0.030, 0.0285]]), Y_LO, Y_HI);
// 肩・胸
const WT = LUT(curve([[-0.376, 0.128], [-0.316, 0.138], [-0.276, 0.148], [-0.238, 0.156], [-0.214, 0.153], [-0.194, 0.137], [-0.179, 0.106], [-0.166, 0.064], [-0.152, 0.026], [-0.141, 0.004]]), Y_LO, Y_HI);
const ZFT = LUT(curve([[-0.376, 0.074], [-0.321, 0.080], [-0.276, 0.066], [-0.231, 0.048], [-0.196, 0.034], [-0.171, 0.018], [-0.146, -0.010]]), Y_LO, Y_HI);
const ZBT = LUT(curve([[-0.376, -0.084], [-0.306, -0.092], [-0.246, -0.096], [-0.201, -0.088], [-0.171, -0.073], [-0.146, -0.052]]), Y_LO, Y_HI);

// あごの下端（方位 |phi| の関数）と、丸めの高さ
const YBOT_ = LUT(curve([[0, -0.0945], [17 * DEG, -0.0916], [29 * DEG, -0.0852], [49 * DEG, -0.0738], [79 * DEG, -0.0615], [100 * DEG, -0.0575], [140 * DEG, -0.0585], [180 * DEG, -0.0660]]), 0, Math.PI);
const HC_ = LUT(curve([[0, 0.0150], [30 * DEG, 0.0138], [60 * DEG, 0.0152], [85 * DEG, 0.0185], [110 * DEG, 0.030], [180 * DEG, 0.050]]), 0, Math.PI);
// 正面の中心線で折れ目にならないよう、方位をまるめてから引く
const roundPhi = (a) => Math.sqrt(a * a + 0.0256);
const YBOT = (a) => YBOT_(roundPhi(a)), HC = (a) => HC_(roundPhi(a));

function supR(sn, cs, w, d, n) {
  if (w <= 1e-5 || d <= 1e-5) return 0;
  if (n === 2) { const a = sn / w, b = cs / d; return 1 / Math.sqrt(a * a + b * b); }
  return Math.pow(Math.pow(sn / w, n) + Math.pow(cs / d, n), -1 / n);
}

const _b = { r: 0, headness: 0, za: 0 };
// 輪切りの半径。ex.open であごが少し下がる
function baseR(sn, cs, aphi, y, ex) {
  const za = ZA(y);
  const asn = Math.abs(sn), acs = Math.abs(cs), front = cs >= 0;
  let rH = 0;
  let ybot = YBOT(aphi), hc = HC(aphi);
  if (ex.open > 0) ybot -= ex.open * 0.0052 * smooth(1.15, 0.5, aphi);
  const t = (y - ybot) / hc;
  // 首。あごの下では少し広がって、あご裏へなだらかにつながる
  let rN = 0;
  if (y < -0.010 && y > -0.245) {
    rN = RN(y) * (front ? lerp(1, 0.94, acs) : 1);
    rN += 0.0050 * (y < ybot ? Math.exp(-(ybot - y) / 0.0075) : 1);
  }
  if (t > 0 && y < HP.yTop) {
    const w = WH(y), d = front ? ZFH(y) - za : za - ZBH(y), n = front ? NFH(y) : 2.1;
    let R = supR(asn, acs, w, d, n);
    if (y > 0.048) { const tt = (HP.yTop - y) / 0.0800; R *= Math.sqrt(Math.max(0, tt * (2 - tt))); }
    // あごの下の閉じ: 首の太さから始める（つなぎ目がちょうど行の上に来る）
    if (t < 1) { const g = Math.sqrt(t * (2 - t)); const e = R - rN; R = rN > 0 ? (e > 0 ? rN + e * g : R) : R * g; }
    rH = R;
  }
  let r = rH > 0 ? smax(rH, rN, 0.0065 * (t < 1 ? smooth(0.2, 1.0, t) : 1)) : rN;
  _b.headness = rH <= 0 ? 0 : sat(0.5 + (0.5 * (rH - rN)) / 0.0065) * (t < 0.4 ? smooth(0, 0.4, t) : 1);   // あご裏のつなぎ目で段にならないよう、0 から立ち上げる
  if (y < -0.136) {
    const w = WT(y), d = front ? ZFT(y) - za : za - ZBT(y);
    const rT = supR(asn, acs, w, d, 2.7);
    r = smax(r, rT, 0.011);
  }
  _b.r = r; _b.za = za;
  return r;
}

// ---------- まぶた ----------
const E = HP.eye;
function lidArch(s, k, p) { return s <= 0 || s >= 1 ? 0 : Math.pow(Math.sin(Math.PI * Math.pow(s, k)), p); }
const _lid = { up: 0, lo: 0, cr: 0, line: 0 };
// s: 目頭 0 → 目尻 1。blink 0..1, squint: 笑ったときの下まぶたの持ち上がり
export function lidCurves(s, blink, squint, out = _lid) {
  const sc = clamp(s, 0, 1);
  const line = E.yi + (E.yo - E.yi) * sc;
  let up = line + E.Hu * lidArch(sc, E.ku, E.pu);
  let lo = line - (E.Hl - 0.0017 * squint) * lidArch(sc, E.kl, E.pl);
  const closed = lo + 0.20 * (up - lo) - 0.0004 * Math.sin(Math.PI * sc);
  if (blink > 0) { up = lerp(up, closed, blink); lo = lerp(lo, closed, blink); }
  out.up = up; out.lo = lo; out.line = line;
  out.cr = up + (0.0012 + 0.0036 * Math.pow(Math.sin(Math.PI * Math.pow(sc, 0.9)), 0.55)) * (1 - 0.55 * blink) + 0.0105 * blink * Math.sin(Math.PI * sc) * 0.35;
  return out;
}
// 眼球（横に少し振った楕円体）の前面の z。ax = |x|。
// soft=true のときは、楕円体の外でも急に落ちないよう延長する（まぶたの面に使う）
export function eyeSurfZ(ax, y, soft) {
  const dx = ax - E.cx, dy = y - E.cy;
  const u = (dx * dx) / (E.rx * E.rx) + (dy * dy) / (E.ry * E.ry);
  let f;
  if (u < 0.6) f = Math.sqrt(1 - u);
  else if (!soft) f = u < 1 ? Math.sqrt(1 - u) : 0;
  else { f = 0.632456 - 0.790569 * (u - 0.6); f = smax(f, 0.26, 0.12); }
  return E.cz + E.rz * f - dx * Math.tan(E.yaw);
}

// ---------- 口 ----------
const M = HP.mouth;
const _m = { hw: 0, ym: 0, lo: 0, up: 0, ub: 0, lb: 0 };
export function mouthCurves(ax, ex, out = _m) {
  const sm = ex.smile, o = ex.open;
  const hw = M.hw + 0.0046 * sm - 0.0012 * o;
  const u = Math.min(ax, hw) / hw;
  const ym = M.y0 + 0.0004 * sm + (0.0009 + 0.0052 * sm) * Math.pow(u, 2.2) - 0.00055 * gauss(ax, 0.0036) - 0.0016 * o;
  const og = o * 0.0080 * Math.pow(Math.max(0, 1 - u * u), 0.7);
  const lo = ym - og * 0.86, up = ym + og * 0.14;
  const ub = up + (0.0069 - 0.0011 * sm) * Math.pow(Math.max(0, 1 - Math.pow(u, 2.0)), 0.62) * (1 - 0.18 * gauss(ax, 0.0031));
  const lb = lo - (0.0094 - 0.0010 * sm) * Math.pow(Math.max(0, 1 - Math.pow(u, 2.2)), 0.70);
  out.hw = hw; out.ym = ym; out.lo = lo; out.up = up; out.ub = ub; out.lb = lb;
  return out;
}

// 鼻の稜線
const NOSE_H = LUT(curve([[-0.047, 0], [-0.0418, 0.0004], [-0.0384, 0.0030], [-0.0350, 0.0078], [-0.0318, 0.0112], [-0.0286, 0.0121], [-0.0240, 0.0096], [-0.0165, 0.0052], [-0.0065, 0.0022], [0.0040, 0.0008], [0.0120, 0]]), -0.06, 0.02, 512);
const NOSE_W = LUT(curve([[-0.047, 0.0036], [-0.0395, 0.0042], [-0.0350, 0.0066], [-0.0292, 0.0071], [-0.0230, 0.0060], [-0.0120, 0.0050], [0.0, 0.0056], [0.012, 0.0076]]), -0.06, 0.02, 512);

// 眉の中心線と太さ（ax = |x|）
export function browCurve(ax) {
  const t = sat((ax - HP.brow.x0) / (HP.brow.x1 - HP.brow.x0));
  // ゆるい山形: 内側は低め、6割あたりが山、外へ下がる
  const y = 0.0240 + 0.0066 * Math.sin(Math.PI * 0.5 * Math.min(1, t / 0.62)) - 0.0062 * Math.pow(Math.max(0, (t - 0.62) / 0.38), 1.5);
  const th = lerp(0.0064, 0.0019, Math.pow(t, 1.15)) * smooth(-0.02, 0.08, t);
  return { y, th, t };
}

// 生えぎわ（方位 |phi| → 高さ）
const HAIRLINE = LUT(curve([[0, 0.0780], [25 * DEG, 0.0765], [48 * DEG, 0.0660], [62 * DEG, 0.0470], [72 * DEG, 0.0240], [80 * DEG, -0.0040], [92 * DEG, -0.0160], [105 * DEG, -0.0440], [125 * DEG, -0.0560], [180 * DEG, -0.0600]]), 0, Math.PI);
export const hairlineY = (aphi) => HAIRLINE(aphi);


// ---------- 耳 ----------
// 耳の局所座標: u = 後ろ, v = 上, w = 外。極座標 (a, r) の皿に起伏（耳輪・対輪・耳甲介・耳珠・耳たぶ）をつける
const EAR_R = (() => {
  const k = [[0, 0.0135], [45, 0.0196], [90, 0.0240], [130, 0.0187], [180, 0.0094], [225, 0.0135], [270, 0.0212], [315, 0.0155]];
  const pts = [];
  for (let w = -1; w <= 1; w++) for (const [a, r] of k) pts.push([(a + 360 * w) * DEG, r]);
  const c = curve(pts);
  return (a) => c(((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
})();
const angWin = (a, a0, a1, soft) => { // a0..a1（度）の窓。周期つき
  let d = ((a / DEG - a0) % 360 + 360) % 360; const span = ((a1 - a0) % 360 + 360) % 360;
  return smooth(0, soft, d) * smooth(span, span - soft, d);
};
function earLocal(a, r, back, out) {
  const R = EAR_R(a), ca = Math.cos(a), sa = Math.sin(a);
  const u = R * r * ca, v = R * r * sa;
  let w = 0.50 * (u + 0.0094) + 0.0030 * r * r;
  if (!back) {
    const hx = angWin(a, -42, 204, 26);
    w += 0.0025 * hx * Math.pow(Math.max(0, Math.sin(Math.PI * sat((r - 0.76) / 0.24))), 0.8);
    w -= 0.0009 * hx * gauss(r - 0.72, 0.055);
    w += 0.0019 * angWin(a, -78, 128, 30) * gauss(r - 0.54, 0.085);
    const cu = u + 0.0016, cv = v + 0.0030, rc = Math.hypot(cu / 0.0078, cv / 0.0098);
    w -= 0.0056 * (1 - smooth(0.0, 1.0, rc));
    w += 0.0030 * gauss2(u + 0.0074, v + 0.0015, 0.0028, 0.0034);
    w += 0.0009 * angWin(a, 228, 312, 24) * smooth(0.35, 0.8, r);
  } else {
    w -= 0.0034 * (1 - r * r * r) + 0.0006 * (1 - r);
  }
  out[0] = u; out[1] = v; out[2] = w; return out;
}
export function buildEars() {
  const NA = 80, NR = 24;
  const pos = [], nrm = [], paint = [], idx = [];
  const tmp = [0, 0, 0], ex = { blinkL: 0, blinkR: 0, smile: 0, open: 0 }, o = new Float64Array(NOUT);
  // 付け根（頭の横）
  const phi0 = 93 * DEG, y0 = -0.0050;
  pointAt(phi0, y0, ex, o);
  const base = [o[0] - 0.0050, y0, o[2] + 0.002];
  const th = 15 * DEG, tb = 9 * DEG;
  const U = [Math.sin(th), 0, -Math.cos(th)], V = [0, Math.cos(tb), -Math.sin(tb)];
  const W = [U[1] * V[2] - U[2] * V[1], U[2] * V[0] - U[0] * V[2], U[0] * V[1] - U[1] * V[0]];
  const toHead = (l, side) => [(base[0] + U[0] * l[0] + V[0] * l[1] + W[0] * l[2]) * side, base[1] + U[1] * l[0] + V[1] * l[1] + W[1] * l[2], base[2] + U[2] * l[0] + V[2] * l[1] + W[2] * l[2]];
  for (const side of [1, -1]) for (const back of [false, true]) {
    const b0 = pos.length / 3;
    for (let j = 0; j <= NR; j++) for (let i = 0; i < NA; i++) {
      const a = (i / NA) * 2 * Math.PI, r = Math.pow(j / NR, 0.85);
      const p = toHead(earLocal(a, r, back, tmp), side);
      const e = 1e-3;
      const pa = toHead(earLocal(a + e * 6, Math.max(r, 0.02), back, tmp), side), pb = toHead(earLocal(a - e * 6, Math.max(r, 0.02), back, tmp), side);
      const pc = toHead(earLocal(a, Math.min(1, r + 0.02), back, tmp), side), pd = toHead(earLocal(a, Math.max(0, r - 0.02), back, tmp), side);
      const ux = pa[0] - pb[0], uy = pa[1] - pb[1], uz = pa[2] - pb[2], vx = pc[0] - pd[0], vy = pc[1] - pd[1], vz = pc[2] - pd[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
      const sgn = (back ? -1 : 1) * side;
      pos.push(p[0], p[1], p[2]); nrm.push((nx / l) * sgn, (ny / l) * sgn, (nz / l) * sgn);
      const lu = EAR_R(a) * r * Math.cos(a), lv = EAR_R(a) * r * Math.sin(a);
      const conch = back ? 0.2 : (1 - smooth(0, 1, Math.hypot((lu + 0.0016) / 0.0078, (lv + 0.0030) / 0.0098))) * 0.62;
      // lip, blush, lidShade, ao, liner, brow, scalp, headness, pink
      paint.push(0, 0.30 + 0.25 * r, 0, conch, 0, 0, 0, 1, 0);
    }
    for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) {
      const i2 = (i + 1) % NA, a = b0 + j * NA + i, b = b0 + j * NA + i2, c = b0 + (j + 1) * NA + i2, d = b0 + (j + 1) * NA + i;
      if ((side > 0) !== back) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
    }
  }
  return { position: pos, normal: nrm, paint, index: idx };
}

// ---------- 表面の1点 ----------
// out: [x,y,z, lip, blush, lidShade, ao, liner, brow, scalp, headness, pink]
const NOUT = 12;
const _lc = { up: 0, lo: 0, cr: 0, line: 0 };
const _mc = { hw: 0, ym: 0, lo: 0, up: 0, ub: 0, lb: 0 };
export function pointAt(phi, y, ex, out, side0) {
  const sn = Math.sin(phi), cs = Math.cos(phi), aphi = Math.abs(phi);
  const r = baseR(sn, cs, aphi, y, ex);
  const x = r * sn; let z = _b.za + r * cs;
  const headness = _b.headness;
  const ax = Math.abs(x), side = side0 || (x >= 0 ? 1 : -1);
  let lip = 0, blush = 0, lidShade = 0, ao = 0, liner = 0, brow = 0, pink = 0;
  const fm = smooth(1.50, 1.05, aphi) * smooth(-0.118, -0.098, y) * headness;
  if (fm > 0) {
    const sm = ex.smile, o = ex.open;
    let dz = 0;
    // 額・眉の骨・こめかみ
    const axs = Math.sqrt(ax * ax + 0.000036);   // 中心線で折れないように、ゆるい起伏は |x| を丸めて使う
    dz += 0.0012 * gauss2(axs - 0.032, y - 0.0330, 0.026, 0.0090);
    dz -= 0.0010 * gauss2(ax - 0.066, y - 0.012, 0.012, 0.022);
    // ほお
    dz += (0.0026 + 0.0030 * sm) * gauss2(axs - 0.0400, y + 0.0275 - 0.0045 * sm, 0.0205, 0.0160);
    dz -= 0.0005 * gauss2(ax - 0.019, y + 0.020, 0.008, 0.009); // 目の下〜鼻わきのくぼみ
    // 鼻
    const nh = NOSE_H(y);
    if (nh > 0) { const nw = NOSE_W(y), q = ax / nw; dz += 1.22 * nh * Math.exp(-q * q); }   // 横顔で鼻先がきちんと前に出るように
    {
      const a1 = gauss2(ax - 0.0088, y + 0.0338, 0.0040, 0.0044);
      dz += 0.0050 * a1;
      dz -= 0.0008 * gauss2(ax - 0.0150, y + 0.0340, 0.0017, 0.0056);
      // 鼻の穴
      const px = ax - 0.0047, py = y + 0.0380, ca = Math.cos(0.42), sa = Math.sin(0.42);
      const u = px * ca + py * sa, v = -px * sa + py * ca;
      const nos = Math.exp(-(u * u) / (0.0021 * 0.0021) - (v * v) / (0.00105 * 0.00105));
      dz -= 0.0026 * nos; ao = Math.max(ao, nos * 0.92);
      // 人中
      const ph = smooth(-0.0478, -0.0440, y) * (1 - smooth(-0.0410, -0.0385, y));
      dz -= 0.0006 * gauss(ax, 0.0022) * ph;
      dz += 0.00025 * gauss(ax - 0.0038, 0.0015) * ph;
    }
    // 口まわり
    const mc = mouthCurves(ax, ex, _mc);
    const hw = mc.hw, u = Math.min(ax, hw) / hw, inMouth = ax < hw;
    dz += 0.0010 * gauss2(ax, y + 0.0540, 0.019, 0.0120);
    if (y <= mc.ub + 0.004 && y >= mc.lb - 0.004 && ax < hw + 0.008) {
      const env = Math.max(0, 1 - u * u);
      if (y >= mc.up && y <= mc.ub && inMouth && mc.ub > mc.up) {
        const t = (y - mc.up) / (mc.ub - mc.up);
        const A = (0.0025 + 0.0007 * gauss(ax, 0.0040) - 0.0004 * sm) * Math.pow(env, 0.6);
        dz += A * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.9);
      } else if (y <= mc.lo && y >= mc.lb && inMouth && mc.lo > mc.lb) {
        const t = (mc.lo - y) / (mc.lo - mc.lb);
        const A = (0.0034 - 0.0005 * sm) * Math.pow(env, 0.55) * (1 - 0.10 * gauss(ax, 0.0028));
        dz += A * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.74)), 0.95);
      }
      // 唇の色の範囲
      if (inMouth) {
        const cf = smooth(hw, hw - 0.0020, ax);
        const lu = sat((mc.ub - y) / 0.00045) * sat((y - mc.up) / 0.00025 + 0.5);
        const ll = sat((y - mc.lb) / 0.00045) * sat((mc.lo - y) / 0.00025 + 0.5);
        lip = Math.max(lu, ll) * cf;
      }
      // 合わせ目・口の中
      if (inMouth && y > mc.lo && y < mc.up) {
        const dm = Math.min(mc.up - y, y - mc.lo);
        dz -= 0.0012 + 0.011 * smooth(0, 0.0022, dm);
        ao = Math.max(ao, 0.85 + 0.15 * smooth(0, 0.001, dm)); pink = Math.max(pink, 0.6);
      } else {
        const dl = y > mc.up ? y - mc.up : mc.lo - y;
        const cre = Math.exp(-(dl * dl) / (0.00080 * 0.00080)) * (inMouth ? 1 : gauss(ax - hw, 0.0015));
        dz -= 0.0012 * cre; ao = Math.max(ao, 0.7 * cre);
      }
    }
    // 口角のくぼみ
    {
      const yc = M.y0 + 0.0004 * sm + (0.0009 + 0.0052 * sm) - 0.0016 * o;
      const dmp = gauss2(ax - (hw + 0.0013), y - yc, 0.0028, 0.0030);
      dz -= (0.0004 + 0.0009 * sm) * dmp; ao = Math.max(ao, 0.10 * dmp);
      // 笑ったときの法令線（ごく浅く）
      if (sm > 0) {
        const fx = 0.0150 + (y + 0.034) * -0.28;
        dz -= 0.0005 * sm * gauss(ax - fx, 0.0030) * smooth(-0.066, -0.055, y) * (1 - smooth(-0.039, -0.032, y));
      }
    }
    const yj = -0.0052 * o; // あごが下がる
    dz -= 0.0012 * gauss2(ax, y + 0.0705 - yj, 0.0125, 0.0040);
    dz += 0.0042 * gauss2(ax, y + 0.0815 - yj, 0.0105, 0.0080);
    z += dz * fm;

    // 目
    const s = (ax - E.xi) / (E.xo - E.xi);
    if (s > -0.6 && s < 1.6 && y > -0.040 && y < 0.052) {
      const bl = side > 0 ? ex.blinkL : ex.blinkR;
      const lc = lidCurves(s, bl, sm, _lc);
      const ddx = s < 0 ? E.xi - ax : s > 1 ? ax - E.xo : 0;
      const ddyS = y > lc.up ? y - lc.up : y < lc.lo ? y - lc.lo : 0, ddy = Math.abs(ddyS);
      const above = y > lc.up;
      const dd = Math.hypot(ddx, ddy);
      // 目頭の側は顔の中心線まで届かせない（額〜鼻すじに折れ目を作らない）
      const inner = s < 0 && dd > 1e-9 ? ddx / dd : 0;
      const wl = 1 - smoother(0.0020, lerp(lerp(0.0175, 0.0170, smooth(-1, 1, dd > 1e-9 ? ddyS / dd : 0)), 0.0138, inner * inner), dd);
      if (wl > 0) {
        const ze = eyeSurfZ(ax, y, true);
        const inside = ddx === 0 && ddy === 0 && s > 0 && s < 1;
        if (!inside) {
          // まぶたの外側。下と左右では眼球の丸みに沿わせすぎない（目の下・目頭にみぞを作らない）
          const oyC = ddyS < 0 ? -0.0026 * (1 - Math.exp(ddyS / 0.0026)) : ddyS;
          const oxS = s < 0 ? -ddx : s > 1 ? ddx : 0;
          const oxC = Math.sign(oxS) * 0.0030 * (1 - Math.exp(-Math.abs(oxS) / 0.0030));
          const zeO = eyeSurfZ(clamp(ax, E.xi, E.xo) + oxC, clamp(y, lc.lo, lc.up) + oyC, true);
          let zl = zeO + E.lidT;
          // 二重のみぞ
          if (above && s > -0.05 && s < 1.05) {
            const dcr = y - lc.cr;
            const g = Math.exp(-(dcr * dcr) / (0.0011 * 0.0011)) * smooth(-0.05, 0.12, s) * smooth(1.05, 0.9, s);
            zl -= 0.00085 * g * (1 - 0.7 * bl); ao = Math.max(ao, 0.30 * g * (1 - 0.6 * bl));
            // 上まぶたのふくらみ（みぞの上）
            zl += 0.0007 * gauss(dcr - 0.0040, 0.0034) * smooth(0.0, 0.2, s) * smooth(1.0, 0.8, s);
            // きわの線
            const dmg = y - lc.up;
            liner = Math.max(liner, Math.exp(-(dmg * dmg) / (0.00105 * 0.00105)) * smooth(-0.02, 0.10, s) * smooth(1.06, 0.98, s));
            lidShade = Math.max(lidShade, (1 - smooth(0.0, 0.0100 + 0.016 * bl, dmg)) * smooth(-0.05, 0.2, s));
          } else if (!above && s > 0 && s < 1) {
            const dlo = lc.lo - y;
            zl += 0.00022 * gauss(dlo - 0.0026, 0.0022) * (1 + 2.2 * sm);
            liner = Math.max(liner, 0.35 * Math.exp(-(dlo * dlo) / (0.0006 * 0.0006)) * smooth(0.30, 0.75, s));
          }
          z = lerp(z, zl, wl);
        } else {
          // 目の開口: 縁の厚み → 眼球の裏へ
          const gap = lc.up - lc.lo, de = Math.min(0.00028, 0.4 * gap);
          const dmu = lc.up - y, dml = y - lc.lo, dm = Math.min(dmu, dml);
          let zl = ze + E.lidT;
          if (dm <= de) { zl -= E.edge * (de > 0 ? dm / de : 1) * (dmu < dml ? 1 : 0.78); pink = Math.max(pink, 0.85); }
          else { zl = ze - 0.0004 - 0.0052 * smooth(de, 0.0032, dm); ao = 1; pink = 0.4; }
          // 涙丘（目頭の小さなふくらみ）
          const car = smooth(0.115, 0.03, s);
          if (car > 0 && dm > de) { zl = lerp(zl, ze + 0.00035, car); pink = Math.max(pink, car); ao = Math.min(ao, 1 - car * 0.75); }
          z = lerp(z, zl, wl);
        }
        // 目のまわりの陰（目頭のくぼみ）
        ao = Math.max(ao, 0.13 * gauss2(ax - (E.xi - 0.0012), y - (E.yi + 0.004), 0.0045, 0.0095));
      }
    }
    // 眉の下塗り
    if (y > 0.016 && y < 0.046 && ax > HP.brow.x0 - 0.003 && ax < HP.brow.x1 + 0.003) {
      const b = browCurve(ax), d = (y - b.y) / (b.th * 0.5 + 1e-5);
      brow = Math.exp(-d * d * 0.9) * smooth(HP.brow.x0 - 0.002, HP.brow.x0 + 0.004, ax) * smooth(HP.brow.x1 + 0.002, HP.brow.x1 - 0.008, ax);
    }
    // ほおの赤み
    blush = (0.95 * gauss2(ax - 0.0440, y + 0.0270, 0.0185, 0.0140) + 0.45 * gauss2(ax, y + 0.0300, 0.0075, 0.0065) + 0.20 * gauss2(ax, y + 0.0820, 0.011, 0.0075)) * fm;
  }
  // 首・肩まわり
  if (y < -0.09) {
    const front = smooth(-0.2, 0.5, cs);
    // 鎖骨
    const cy = -0.1875 + 0.045 * ax - 0.10 * ax * ax * 4.0;
    const cl = gauss(y - cy, 0.0052) * smooth(0.012, 0.03, ax) * smooth(0.135, 0.085, ax) * front;
    z += 0.0034 * cl;
    // 鎖骨の間のくぼみ
    z -= 0.0042 * gauss2(ax, y + 0.1835, 0.012, 0.011) * front;
    // のどの筋のかすかな影
    ao = Math.max(ao, 0.25 * gauss2(ax, y + 0.1835, 0.012, 0.011) * front);
  }
  // あごの下の陰（あごの線からの距離でなめらかに。高さで切らない）
  if (y < -0.04 && headness < 0.34) { const yb = YBOT(aphi); ao = Math.max(ao, 0.50 * smooth(yb - 0.058, yb - 0.006, y) * smooth(-0.3, 0.6, cs) * (1 - sat(headness * 3))); }
  const scalp = smooth(-0.0035, 0.0035, y - HAIRLINE(aphi));
  out[0] = x; out[1] = y; out[2] = z;
  out[3] = lip; out[4] = blush; out[5] = lidShade; out[6] = sat(ao); out[7] = liner; out[8] = brow; out[9] = scalp; out[10] = headness; out[11] = pink;
  return out;
}

// ---------- 格子（行・列） ----------
// 行のアンカー（基準の高さ）。目・口・あごの線がここに乗る
const KB = { bottom: -0.338, j0: -0.0945, j1: -0.0820, lb: -0.0625, m0: -0.0538, m1: -0.0532, ub: -0.0470, lo0: -0.0098, lo1: -0.0092, up1: 0.0147, up0: 0.0153, cr: 0.0200, top: 0.052, crown: HP.yTop - 0.0006 };
const KNAMES = ['bottom', 'j0', 'j1', 'lb', 'm0', 'm1', 'ub', 'lo0', 'lo1', 'up1', 'up0', 'cr', 'top', 'crown'];
const KBASE = KNAMES.map((k) => KB[k]);
const NK = KBASE.length;
// 直前のアンカーとの最小すき間（基準の何割か）
const GAPF = [0, 0, 0, 0.22, 0, 0, 0, 0.22, 0, 0, 0, 0, 0.22, 0];

function buildRows(q) {
  // 区間ごとの分割数
  const n = (x) => Math.max(2, Math.round(x * q));
  const seg = [n(62), n(34), n(38), n(22), 6, n(20), n(104), 1, n(34), 1, n(26), n(60), n(40)];
  // bottom→j0 は首・肩。上のほうが細かい
  const rows = [];
  for (let k = 0; k < NK - 1; k++) {
    const c = seg[k];
    for (let i = 0; i < c; i++) {
      let f = i / c;
      if (k === 0) { f = 1 - Math.pow(1 - f, 1.35); }
      if (k === 1) f = f * f * 0.75 + f * 0.25;        // あごの丸め: 下端に寄せる
      if (k === 12) f = 1 - Math.pow(1 - f, 0.8);
      rows.push({ k, f });
    }
  }
  rows.push({ k: NK - 2, f: 1 });
  return rows;
}

function buildCols(q) {
  // phi ∈ [0, π] の標本。正面（目・鼻）を細かく
  const dens = (p) => {
    const d = p / DEG;
    let v = 232 * Math.max(0.55, Math.cos(p * 0.9));
    if (d > 46) v = lerp(v, 64, smooth(46, 82, d));
    if (d > 82) v = lerp(64, 34, smooth(82, 125, d));
    return v;
  };
  // 総数: 密度の積分
  let tot = 0; const N = 2000;
  for (let i = 0; i < N; i++) tot += dens(((i + 0.5) / N) * Math.PI) * (Math.PI / N);
  const n = Math.round(tot * q) + 1;
  const half = new Float64Array(n);
  // 累積分布の逆関数
  const cdf = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) cdf[i + 1] = cdf[i] + dens(((i + 0.5) / N) * Math.PI);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * cdf[N];
    while (k < N - 1 && cdf[k + 1] < t) k++;
    const f = cdf[k + 1] > cdf[k] ? (t - cdf[k]) / (cdf[k + 1] - cdf[k]) : 0;
    half[i] = ((k + f) / N) * Math.PI;
  }
  half[0] = 0; half[n - 1] = Math.PI;
  // 全周: -π < phi <= π（phi=0 と π を1回ずつ）
  const cols = [];
  for (let i = n - 2; i >= 1; i--) cols.push(-half[i]);
  for (let i = 0; i < n; i++) cols.push(half[i]);
  return cols; // 長さ 2n-2
}

// 列ごとに、アンカーの行き先（実際の高さ）を求める
const _T = new Float64Array(NK);
function knotTargets(ax, aphi, ex, side, T = _T) {
  for (let k = 0; k < NK; k++) T[k] = KBASE[k];
  // あご
  let ybot = YBOT(aphi); const hc = HC(aphi);
  if (ex.open > 0) ybot -= ex.open * 0.0052 * smooth(1.15, 0.5, aphi);
  T[1] = ybot; T[2] = ybot + Math.min(hc, 0.021);
  const fr = smooth(1.45, 1.1, aphi);
  // 口
  {
    const mc = mouthCurves(ax, ex, _mc);
    const qm = fr * (1 - smooth(mc.hw, mc.hw + 0.0075, ax));
    if (qm > 0) {
      const e = 0.0012 * smooth(mc.hw - 0.003, mc.hw + 0.001, ax);
      T[3] = lerp(T[3], mc.lb - e, qm); T[4] = lerp(T[4], mc.lo, qm); T[5] = lerp(T[5], mc.up, qm); T[6] = lerp(T[6], mc.ub + e, qm);
    }
  }
  // 目
  {
    const s = (ax - E.xi) / (E.xo - E.xi);
    const qe = fr * (1 - smooth(0, 0.0065, E.xi - ax)) * (1 - smooth(0, 0.0065, ax - E.xo));
    if (qe > 0) {
      const lc = lidCurves(s, side > 0 ? ex.blinkL : ex.blinkR, ex.smile, _lc);
      const gap = lc.up - lc.lo, de = Math.min(0.00028, 0.4 * gap);
      T[7] = lerp(T[7], lc.lo, qe); T[8] = lerp(T[8], lc.lo + de, qe);
      T[9] = lerp(T[9], lc.up - de, qe); T[10] = lerp(T[10], lc.up, qe);
      T[11] = lerp(T[11], Math.max(lc.cr, lc.up + 0.0008), qe);
    }
  }
  // 順序を保つ（下から押し上げる）。目・口の中はつぶれてよい
  for (let k = 3; k < NK - 1; k++) {
    const mn = T[k - 1] + GAPF[k] * (KBASE[k] - KBASE[k - 1]);
    if (T[k] < mn) T[k] = mn;
  }
  return T;
}

const NEUTRAL = { blinkL: 0, blinkR: 0, smile: 0, open: 0 };

// 頭のメッシュを作る。q: 細かさ（1 = 標準）
export function buildHead(q = 1) {
  const rows = buildRows(q), cols = buildCols(q);
  const NV = rows.length, NU = cols.length, NVERT = NU * NV;
  const P = new Float32Array(NVERT * 3), paint = new Float32Array(NVERT * 9);
  const o = new Float64Array(NOUT);
  const sinC = cols.map(Math.sin), cosC = cols.map(Math.cos);

  // 1 頂点を評価（行き先の高さを反復で決める）
  function evalVert(i, j, ex, out) {
    const phi = cols[i], aphi = Math.abs(phi), side = phi >= 0 ? 1 : -1;
    const row = rows[j];
    let y = lerp(KBASE[row.k], KBASE[row.k + 1], row.f);
    for (let it = 0; it < 3; it++) {
      const r = baseR(sinC[i], cosC[i], aphi, y, ex);
      const ax = Math.abs(r * sinC[i]);
      const T = knotTargets(ax, aphi, ex, side);
      y = lerp(T[row.k], T[row.k + 1], row.f);
    }
    return pointAt(phi, y, ex, out, side);
  }

  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    evalVert(i, j, NEUTRAL, o);
    const v = j * NU + i;
    P[v * 3] = o[0]; P[v * 3 + 1] = o[1]; P[v * 3 + 2] = o[2];
    for (let c = 0; c < 9; c++) paint[v * 9 + c] = o[3 + c];
  }

  // 格子から法線
  function gridNormals(pos, j0 = 0, j1 = NV - 1, dst = null) {
    const Nn = dst || new Float32Array(NVERT * 3);
    for (let j = j0; j <= j1; j++) {
      const ja = Math.max(0, j - 1), jb = Math.min(NV - 1, j + 1);
      for (let i = 0; i < NU; i++) {
        const ia = (i + NU - 1) % NU, ib = (i + 1) % NU, v = j * NU + i;
        let a = (j * NU + ia) * 3, b = (j * NU + ib) * 3, c = (ja * NU + i) * 3, d = (jb * NU + i) * 3;
        let ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
        let vx = pos[d] - pos[c], vy = pos[d + 1] - pos[c + 1], vz = pos[d + 2] - pos[c + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        let l = Math.hypot(nx, ny, nz);
        if (l < 1e-12) {
          // つぶれた所（目頭・目尻・口角）は幅を広げて取り直す
          const ia2 = (i + NU - 3) % NU, ib2 = (i + 3) % NU, ja2 = Math.max(0, j - 3), jb2 = Math.min(NV - 1, j + 3);
          a = (j * NU + ia2) * 3; b = (j * NU + ib2) * 3; c = (ja2 * NU + i) * 3; d = (jb2 * NU + i) * 3;
          ux = pos[b] - pos[a]; uy = pos[b + 1] - pos[a + 1]; uz = pos[b + 2] - pos[a + 2];
          vx = pos[d] - pos[c]; vy = pos[d + 1] - pos[c + 1]; vz = pos[d + 2] - pos[c + 2];
          nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx; l = Math.hypot(nx, ny, nz) || 1;
        }
        Nn[v * 3] = nx / l; Nn[v * 3 + 1] = ny / l; Nn[v * 3 + 2] = nz / l;
      }
    }
    return Nn;
  }
  const Nrm = gridNormals(P);

  // 変形ターゲット（差分）
  function morph(ex, test, mid) {
    const Q = new Float32Array(P), dP = new Float32Array(NVERT * 3), dN = new Float32Array(NVERT * 3);
    let jmin = NV, jmax = -1;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const v = j * NU + i;
      if (!test(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], cols[i])) continue;
      evalVert(i, j, ex, o);
      Q[v * 3] = o[0]; Q[v * 3 + 1] = o[1]; Q[v * 3 + 2] = o[2];
      if (j < jmin) jmin = j; if (j > jmax) jmax = j;
    }
    const Nq = new Float32Array(Nrm);
    if (jmax >= 0) gridNormals(Q, Math.max(0, jmin - 1), Math.min(NV - 1, jmax + 1), Nq);
    for (let k = 0; k < NVERT * 3; k++) { dP[k] = Q[k] - P[k]; dN[k] = Nq[k] - Nrm[k]; }
    let midZ = null;
    if (mid) {
      // 半分閉じたときに眼球の丸みに沿うよう、中間のずれ（z のみ）を持つ
      midZ = new Float32Array(NVERT);
      for (let j = jmin; j <= jmax; j++) for (let i = 0; i < NU; i++) {
        const v = j * NU + i;
        if (!test(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], cols[i])) continue;
        evalVert(i, j, mid, o);
        midZ[v] = 4 * (o[2] - (P[v * 3 + 2] + 0.5 * dP[v * 3 + 2]));
      }
    }
    return { dP, dN, midZ };
  }
  const frontTest = (x, y, z, phi) => Math.abs(phi) < 1.6;
  const mBlink = morph({ blinkL: 1, blinkR: 1, smile: 0, open: 0 }, (x, y, z, phi) => Math.abs(phi) < 1.3 && y > -0.047 && y < 0.053 && Math.abs(x) > 0.004, { blinkL: 0.5, blinkR: 0.5, smile: 0, open: 0 });
  const mSmile = morph({ blinkL: 0, blinkR: 0, smile: 1, open: 0 }, (x, y, z, phi) => frontTest(x, y, z, phi) && y < 0.03 && y > -0.11);
  const mOpen = morph({ blinkL: 0, blinkR: 0, smile: 0, open: 1 }, (x, y, z, phi) => frontTest(x, y, z, phi) && y < -0.025 && y > -0.17);

  // 三角形
  const idx = new Uint32Array((NV - 1) * NU * 6);
  let t = 0;
  for (let j = 0; j < NV - 1; j++) for (let i = 0; i < NU; i++) {
    const i2 = (i + 1) % NU, a = j * NU + i, b = j * NU + i2, c = (j + 1) * NU + i2, d = (j + 1) * NU + i;
    idx[t++] = a; idx[t++] = b; idx[t++] = c; idx[t++] = a; idx[t++] = c; idx[t++] = d;
  }
  return { NU, NV, NVERT, position: P, normal: Nrm, paint, index: idx, mBlink, mSmile, mOpen, rows, cols };
}

// 任意の表情での表面の点（まつ毛・髪の根元などを置くのに使う）。x は符号つき
const _q = new Float64Array(NOUT);
export function surfaceAt(phi, y, ex = NEUTRAL) { pointAt(phi, y, ex, _q); return [_q[0], _q[1], _q[2]]; }
// 正面の (x, y) から表面の点を探す（phi を二分法で解く）
export function surfaceXY(x, y, ex = NEUTRAL) {
  let lo = -1.5, hi = 1.5;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2; pointAt(mid, y, ex, _q, x >= 0 ? 1 : -1);
    if (_q[0] < x) lo = mid; else hi = mid;
  }
  const phi = (lo + hi) / 2; pointAt(phi, y, ex, _q, x >= 0 ? 1 : -1);
  return { p: [_q[0], _q[1], _q[2]], phi };
}
export function surfaceNormal(phi, y, ex = NEUTRAL) {
  const e = 0.0006;
  const a = surfaceAt(phi - 0.006, y, ex), b = surfaceAt(phi + 0.006, y, ex), c = surfaceAt(phi, y - e, ex), d = surfaceAt(phi, y + e, ex);
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l];
}
// 頭の中かどうか（髪を頭皮に沿わせるのに使う。目鼻の起伏は含まない）
export function insideHead(x, y, z) {
  if (y >= HP.yTop || y < -0.3) return false;
  const za = ZA(y), dz = z - za, rr = Math.hypot(x, dz);
  if (rr < 1e-6) return true;
  const r = baseR(x / rr, dz / rr, Math.atan2(Math.abs(x), dz), y, NEUTRAL);
  return rr < r;
}
export { NEUTRAL };

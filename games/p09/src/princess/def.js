// 姫の形の決めごと（焼きツールと実行時の両方で使う）。単位はメートル。
// 肌の座標: 原点は両目の高さの正中、+Y 上、+Z 顔の前、+X 姫の左（見る人の右）。
export const DEG = Math.PI / 180;

export const EYE = {
  x: 0.0322, y: 0.0, z: 0.0525,   // 眼球の中心
  r: 0.0253,                      // 眼球の半径
  lid: 0.0020,                    // まぶたの厚み
  irisR: 0.0138, pupilR: 0.0054,
  toe: 5 * DEG,                   // 目の軸の外向き
};

// まぶたのふち（目の軸まわりの角度 θ: 外側が＋、φ: 上が＋）
export const LID = {
  thIn: -43 * DEG, thOut: 45 * DEG,
  phIn: -7.5 * DEG, phOut: 4.5 * DEG,
  upA: 27 * DEG, upP: 0.80, upQ: 0.56,
  loA: 22.5 * DEG, loP: 1.12, loQ: 0.74,
  closeA: 10 * DEG,
};
const lidT = (th) => (th - LID.thIn) / (LID.thOut - LID.thIn);
const arch = (t, p, q) => Math.pow(Math.max(Math.sin(Math.PI * Math.pow(Math.min(Math.max(t, 0), 1), p)), 0), q);
export function lidUpper(th) { const t = lidT(th); return LID.phIn + (LID.phOut - LID.phIn) * t + LID.upA * arch(t, LID.upP, LID.upQ); }
export function lidLower(th) { const t = lidT(th); return LID.phIn + (LID.phOut - LID.phIn) * t - LID.loA * arch(t, LID.loP, LID.loQ); }
export function lidClose(th) { const t = lidT(th); return LID.phIn + (LID.phOut - LID.phIn) * t - LID.closeA * arch(t, 1.0, 0.9); }

// 目の局所座標（side = +1: 姫の左目 / -1: 右目）。out = [qx, qy, qz]（qz が目の軸）
export function eyeLocal(x, y, z, side, out) {
  const px = side * (x - side * EYE.x), py = y - EYE.y, pz = z - EYE.z;
  const c = Math.cos(EYE.toe), s = Math.sin(EYE.toe);
  out[0] = px * c - pz * s; out[1] = py; out[2] = px * s + pz * c;
  return out;
}
// 目の局所の方向（θ, φ）→ 肌の座標の点（半径 r）
export function eyePoint(th, ph, r, side, out) {
  const qx = Math.sin(th) * Math.cos(ph) * r, qy = Math.sin(ph) * r, qz = Math.cos(th) * Math.cos(ph) * r;
  const c = Math.cos(EYE.toe), s = Math.sin(EYE.toe);
  const px = qx * c + qz * s, pz = -qx * s + qz * c;
  out[0] = side * px + side * EYE.x; out[1] = qy + EYE.y; out[2] = pz + EYE.z;
  return out;
}
// まぶたの回転の角度（x 軸まわり）: ふちの点が閉じた線まで動くのに必要な角度
export function lidPsi(th, ph) { return Math.atan2(Math.sin(ph), Math.cos(th) * Math.cos(ph)); }

// 首と頭の回転の中心
export const PIVOT = {
  head: [0, -0.052, -0.018],     // 頭の付け根
  neck: [0, -0.165, -0.030],     // 首の付け根
  chest: [0, -0.60, -0.02],      // 腰（上半身のひねりの中心）
};
// 頭の重み（1 = 頭、0 = 胴）
export function headWeight(x, y, z) { const t = (y + 0.35 * (z + 0.03) + 0.178) / (0.178 - 0.082); const c = t < 0 ? 0 : t > 1 ? 1 : t; return c * c * (3 - 2 * c); }

// 体の主な位置（座面から目の高さまで）
export const BODY = {
  seatToEye: 0.62,
  shoulder: [0.132, -0.232, -0.028],   // 肩の関節（左）。右は x を反転
  upperArm: 0.215, foreArm: 0.20,
};

// 眉（左側。正面から見た x, y の折れ線と、その場所の太さの半分）
export const BROW = {
  pts: [[0.0125, 0.0245], [0.0205, 0.0288], [0.0320, 0.0318], [0.0435, 0.0322], [0.0535, 0.0292], [0.0605, 0.0245]],
  half: [0.0023, 0.0027, 0.0026, 0.0022, 0.0016, 0.0008],
};
export function browAt(u, out) {
  const n = BROW.pts.length - 1, f = Math.min(Math.max(u, 0), 1) * n, i = Math.min(Math.floor(f), n - 1), t = f - i;
  // なめらかに（Catmull-Rom）
  const P = BROW.pts, p0 = P[Math.max(i - 1, 0)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(i + 2, n)];
  for (let k = 0; k < 2; k++) out[k] = 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t * t * t);
  out[2] = BROW.half[i] + (BROW.half[i + 1] - BROW.half[i]) * t;
  return out;
}

// 髪の生えぎわ: 頭の中心から見た仰角が、方位ごとのしきい値より上なら髪（戻り値: 度。正が髪の中）
export const HEADC = [0, 0.020, -0.012];
const HL = [[0, 32], [30, 27], [45, 17], [56, -10], [65, -12], [72, 16], [100, 18], [118, -30], [140, -58], [180, -62]];
export function hairRegion(x, y, z) {
  const dx = x - HEADC[0], dy = y - HEADC[1], dz = z - HEADC[2];
  const el = Math.atan2(dy, Math.hypot(dx, dz)) / DEG;
  const az = Math.abs(Math.atan2(dx, dz)) / DEG;
  let th = HL[HL.length - 1][1];
  for (let i = 0; i < HL.length - 1; i++) if (az <= HL[i + 1][0]) { const t = (az - HL[i][0]) / (HL[i + 1][0] - HL[i][0]); th = HL[i][1] + (HL[i + 1][1] - HL[i][1]) * t; break; }
  return el - th;
}
// 分け目（姫の左寄り）
export const PART = { a: [0.017, 0.084, 0.066], b: [0.009, 0.112, -0.030] };
// 地肌の上での髪の流れの向き（法線 n に直交させる前の向き）
export function hairFlow(x, y, z, out) {
  const a = PART.a, b = PART.b;
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  let t = ((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / (bx * bx + by * by + bz * bz);
  t = Math.min(Math.max(t, 0), 1);
  let vx = x - (a[0] + bx * t), vy = y - (a[1] + by * t), vz = z - (a[2] + bz * t);
  const l = Math.hypot(vx, vy, vz) || 1; vx /= l; vy /= l; vz /= l;
  const front = Math.min(Math.max((z - 0.0) / 0.06, 0), 1);
  vx *= 1.0; vy = vy * 0.6 - 0.55; vz = vz * 0.5 - 0.95 * front - 0.15;
  const m = Math.hypot(vx, vy, vz) || 1; out[0] = vx / m; out[1] = vy / m; out[2] = vz / m;
  return out;
}

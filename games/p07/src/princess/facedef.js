// 顔の寸法と曲線の定義（Node の焼き込みツールと実行時の両方から読む。THREE に依存しない）
// 頭ローカル座標: 原点=頭蓋の中心付近、+Y 上、+Z 顔の正面、+X 姫の左。単位 m。
export const D2R = Math.PI / 180;

export const FD = {
  HEAD_Y: 1.360,          // 姫ローカル（足もと y=0）での頭原点の高さ
  headScale: 1.10,        // 頭だけ少し大きく（6 頭身弱）。回転の中心まわりに実行時に拡大
  HEAD_Z: 0.012,          // 同じく前後位置
  eye: {
    x: 0.0310, y: -0.0090, z: 0.0550, R: 0.0235,   // 眼球の中心（左目）と半径
    toe: 7.0 * D2R,       // 外向きの開き
    lidT: 0.0016,         // まぶたの厚み（眼球表面からの浮き）
    thIn: -41.0 * D2R, thOut: 41.5 * D2R,           // 目頭・目尻の水平角
    phIn: -6.5 * D2R, phOut: 5.0 * D2R,             // 目頭・目尻の高さ角（目尻が上がる）
    Hu: 20.0 * D2R, Hl: 21.0 * D2R,                 // 上まぶた・下まぶたのふくらみ
    irisAng: 30.0 * D2R, pupilAng: 11.5 * D2R,
    cornea: 0.0009,       // 角膜のふくらみ
  },
  headPivot: [0, -0.052, -0.018], // 頭の回転の中心（頭ローカル）
  neckW0: -0.165, neckW1: -0.088, // 首のねじれの重み 0→1 の高さ
  cutY: -0.166,                   // 頭メッシュと胸メッシュの境目
  mouth: { w: 0.0188, y0: -0.0665, z0: 0.0868, lift: 0.0026, back: 0.0125 },
  brow: { // 眉の中心線 (x, y) と太さ
    pts: [[0.0125, 0.0150], [0.0265, 0.0208], [0.0420, 0.0228], [0.0590, 0.0165]],
    th: [0.0064, 0.0060, 0.0046, 0.0015],
  },
  gather: [0.060, -0.098, -0.022], // 髪を束ねる位置（左の首すじ）
};

const E = FD.eye;
export function lidS(th) { return (th - E.thIn) / (E.thOut - E.thIn); }
function bumpU(s) { const x = Math.abs(2 * Math.pow(Math.min(Math.max(s, 0), 1), 0.90) - 1); return Math.pow(Math.max(1 - Math.pow(x, 2.3), 0), 0.80); }
function bumpL(s) { const x = Math.abs(2 * Math.pow(Math.min(Math.max(s, 0), 1), 1.12) - 1); return Math.pow(Math.max(1 - Math.pow(x, 2.0), 0), 0.90); }
export function lidBase(s) { return E.phIn + (E.phOut - E.phIn) * s; }
export function lidUpper(s) { return lidBase(s) + E.Hu * bumpU(s); }
export function lidLower(s) { return lidBase(s) - E.Hl * bumpL(s); }
// 目のローカル角（左目基準。右目は x を反転して渡す）
export function eyeAngles(px, py, pz) {
  const vx = px - E.x, vy = py - E.y, vz = pz - E.z;
  const ct = Math.cos(E.toe), st = Math.sin(E.toe);
  const lx = vx * ct - vz * st, lz = vx * st + vz * ct;
  const r = Math.hypot(lx, vy, lz);
  return { th: Math.atan2(lx, lz), ph: Math.asin(Math.max(-1, Math.min(1, vy / (r || 1)))), r };
}
// 開口の符号付き角距離（負=開いている所）
export function lidOpen(th, ph) {
  const s = lidS(th);
  if (s <= 0) return Math.hypot(th - E.thIn, ph - E.phIn);
  if (s >= 1) return Math.hypot(th - E.thOut, ph - E.phOut);
  return Math.max(ph - lidUpper(s), lidLower(s) - ph);
}
// 眼球ローカル（左目）の角から頭ローカルの点へ
export function eyePoint(th, ph, r) {
  const lx = Math.sin(th) * Math.cos(ph) * r, ly = Math.sin(ph) * r, lz = Math.cos(th) * Math.cos(ph) * r;
  const ct = Math.cos(E.toe), st = Math.sin(E.toe);
  return [E.x + lx * ct + lz * st, E.y + ly, E.z - lx * st + lz * ct];
}

// 口の線
const M = FD.mouth;
export function mouthY(x) { const t = Math.min(Math.abs(x) / M.w, 1.3); return M.y0 + M.lift * Math.pow(t, 2.0) - 0.0005 * Math.exp(-(x * x) / (0.004 * 0.004)); }
export function mouthZ(x) { const t = Math.abs(x) / M.w; return M.z0 - M.back * t * t; }

// 眉の中心線（折れ線を Catmull-Rom で）: t 0..1 → [x, y, 太さ]
export function browAt(t) {
  const P = FD.brow.pts, T = FD.brow.th, n = P.length - 1;
  const f = Math.min(Math.max(t, 0), 1) * n, i = Math.min(Math.floor(f), n - 1), u = f - i;
  const p0 = P[Math.max(i - 1, 0)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(i + 2, n)];
  const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
  return [cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1]), T[i] + (T[i + 1] - T[i]) * u];
}

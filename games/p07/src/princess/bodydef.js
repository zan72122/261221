// 体・ドレスの寸法（Node の焼き込みツールと実行時の両方から読む。THREE に依存しない）
// 頭ローカル座標（原点=頭蓋の中心付近、+Y 上、+Z 正面、+X 姫の左）。姫ローカルへは y += FD.HEAD_Y, z += FD.HEAD_Z。
const sstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
export const BD = {
  shoulder: [0.128, -0.2190, -0.0300],   // 左肩の関節
  upperArm: 0.248, foreArm: 0.222, hand: 0.150,
  rArm: [0.0335, 0.0285, 0.0215],        // 腕の半径（肩・ひじ・手首）
  waistY: -0.4050,                       // スカートの付け根
  bodiceBottom: -0.4400,
  skirtAxis: [0, -0.0240],               // スカートの中心 (x, z)
  hemR: 0.385,                           // 裾の半径
  cloth: 0.0030,                         // 身頃の浮き
};
// 身頃の上端（えりぐり）の高さ
export function necklineY(ax, z) {
  const front = -0.2500 + 0.0400 * sstep(0.012, 0.098, ax);
  const back = -0.2320 + 0.0180 * sstep(0.02, 0.095, ax);
  return back + (front - back) * sstep(-0.060, -0.005, z);
}
// スカートの半径（v: 腰 0 → 裾 1、wr: その向きの腰の半径）
export function skirtRadius(v, wr) { return wr + (BD.hemR - wr) * Math.pow(Math.min(Math.max(v, 0), 1), 0.75); }

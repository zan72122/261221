// 生え際の定義（頭ローカル）。hairH > 0 が髪の生えている側。
import { sstep, mix } from './sdf.mjs';
export function hairlineY(x, z) {
  const ax = Math.abs(x);
  const front = 0.0745 - 6.0 * ax * ax + 0.0020 * Math.cos(ax * 95);            // おでこ〜こめかみ
  const side = 0.0130;                                                           // 耳の上
  const nape = -0.082 + 0.012 * Math.exp(-((ax / 0.03) ** 2));                   // えりあし
  let Y = mix(nape, side, sstep(-0.045, -0.024, z));
  Y = mix(Y, front, sstep(0.012, 0.047, z));
  Y -= 0.015 * Math.exp(-(((z - 0.021) / 0.0075) ** 2));                         // もみあげ
  return Y;
}
export function hairH(x, y, z) { return y - hairlineY(x, z); }
// 生え際からのおよその距離（生え際が縦に走る所でも幅が同じになるように、傾きで割る）
export function hairDist(x, y, z) {
  const e = 0.002, gx = (hairlineY(x + e, z) - hairlineY(x - e, z)) / (2 * e), gz = (hairlineY(x, z + e) - hairlineY(x, z - e)) / (2 * e);
  return (y - hairlineY(x, z)) / Math.sqrt(1 + gx * gx + gz * gz);
}

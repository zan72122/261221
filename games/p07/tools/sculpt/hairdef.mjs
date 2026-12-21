// 生え際の定義（頭ローカル）。hairH > 0 が髪の生えている側。
import { sstep, mix } from './sdf.mjs';
export function hairlineY(x, z) {
  const ax = Math.abs(x);
  const front = 0.0800 - 7.0 * ax * ax + 0.0020 * Math.cos(ax * 95);            // おでこ〜こめかみ
  const side = 0.0185;                                                           // 耳の上
  const nape = -0.082 + 0.012 * Math.exp(-((ax / 0.03) ** 2));                   // えりあし
  let Y = mix(nape, side, sstep(-0.052, -0.028, z));
  Y = mix(Y, front, sstep(0.012, 0.047, z));
  Y -= 0.015 * Math.exp(-(((z - 0.021) / 0.0075) ** 2));                         // もみあげ
  return Y;
}
export function hairH(x, y, z) { return y - hairlineY(x, z); }

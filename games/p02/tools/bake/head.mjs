// 姫の頭部〜胸元の肌 SDF（単位 cm, 原点=両目の高さの頭の中心, +z=顔の正面, +y=上）と彩色
import { smin, smax, sat, mix, sstep, gauss, sphere, ellipsoid, rcone, capsule, toLocal, rotYX } from './sdf.mjs';

export const EYE = { x: 3.42, y: 0.0, z: 4.78, R: 2.85, skinR: 2.985, tilt: 6 };
const MS = 0.88;   // 口の幅の縮尺（小さめの口）
export const MOUTH = { z0: 4.8, rm: 3.95, y0: -5.12, half: 2.0 * MS, scale: MS };
export const BUST_DY = 5.0;
export const JAW_HINGE = { y: -1.0, z: -0.4 };

// ---- 目の開口（アーモンド形, 2D）。a=こめかみ向き, b=上向き（目の中心基準）
const TILT = EYE.tilt * Math.PI / 180, CT = Math.cos(TILT), ST = Math.sin(TILT);
const AL = { c: 2.0, hu: 1.4, hl: 1.3, ua: -0.1, la: 0.12 };
AL.ru = (AL.c * AL.c + AL.hu * AL.hu) / (2 * AL.hu); AL.ub = AL.hu - AL.ru;
AL.rl = (AL.c * AL.c + AL.hl * AL.hl) / (2 * AL.hl); AL.lb = -AL.hl + AL.rl;
export function eyeLocal(ax, y) { const a = ax - EYE.x, b = y - EYE.y; return [a * CT + b * ST, -a * ST + b * CT]; }
export function almond(a, b) {
  const du = Math.hypot(a - AL.ua, b - AL.ub) - AL.ru, dl = Math.hypot(a - AL.la, b - AL.lb) - AL.rl;
  return smax(du, dl, 0.22);
}
export const ALMOND = AL;
const CAR = (() => { const a = -(AL.c - 0.25), b = -0.12; return [EYE.x + a * CT - b * ST, EYE.y + a * ST + b * CT, EYE.z + Math.sqrt(EYE.R * EYE.R - a * a - b * b) - 0.08]; })();

// ---- 口（曲げ空間: s=口に沿う弧長, y, r=口の円筒軸からの半径）
function bent(ax, z) { const dz = z - MOUTH.z0; const r = Math.hypot(ax, dz); return [MOUTH.rm * Math.atan2(ax, dz) / MS, r]; }
const mouthLine = (s) => MOUTH.y0 + 0.078 * s * s;                       // 口角が少し上がる
const mouthGap = (s) => 0.17 * Math.max(0, 1 - (s / 1.86) * (s / 1.86));   // わずかに開いた唇
const lipTaper = (s) => Math.sqrt(Math.max(0, 1 - (s / 2.1) * (s / 2.1)));
const upperH = (s) => 0.62 * Math.pow(lipTaper(s), 0.8) * (1 - 0.36 * gauss(s, 0.27) + 0.2 * gauss(Math.abs(s) - 0.55, 0.4)) + 0.015;
const lowerH = (s) => 0.86 * Math.pow(lipTaper(s), 0.72) * (1 - 0.06 * gauss(s, 0.5)) + 0.015;
const lipR = (s) => MOUTH.rm - 0.10 - 0.072 * s * s;
export const mouthFns = { bent, mouthLine, mouthGap, upperH, lowerH, lipR };

// ---- 耳の局所座標（右耳= +x 側。左右対称）
const EAR_C = [7.3, -1.35, -0.9];
const EAR_M = rotYX(-17, -9, -4);   // 後ろ側が外へ開く / 上が少し後ろへ
const _l = [0, 0, 0];
function ear(ax, y, z) {
  toLocal(ax, y, z, EAR_C[0], EAR_C[1], EAR_C[2], EAR_M, _l);
  const ox = _l[0], oy = _l[1], oz = _l[2];           // ox=外向き, oy=上, oz=前
  if (ox * ox + oy * oy + oz * oz > 16) return 2.0;
  const narrow = 0.70 + 0.30 * sstep(-2.6, 0.8, oy);  // 下(耳たぶ)は細い
  let d = ellipsoid(ox, oy, oz / narrow, 0.15, 0.0, -0.25, 0.44, 2.5, 1.4);
  d = smin(d, sphere(ox, oy, oz, 0.05, -2.15, 0.25, 0.58), 0.5);                        // 耳たぶ
  d = smax(d, -ellipsoid(ox, oy, oz, 0.6, 0.15, -0.05, 0.42, 1.7, 0.82), 0.28);        // 耳甲介のくぼみ
  d = smin(d, rcone(ox, oy, oz, 0.22, 1.05, -0.32, 0.26, -0.65, -0.05, 0.19, 0.22), 0.22);  // 対耳輪
  d = smax(d, -sphere(ox, oy, oz, 0.5, -0.55, 0.55, 0.5), 0.22);                         // 耳の穴のくぼみ
  d = smin(d, sphere(ox, oy, oz, 0.18, -0.7, 0.98, 0.28), 0.3);                          // 耳珠
  return d;
}

// ---- 肌の SDF
export function skin(x, y, z) {
  const ax = Math.abs(x);
  if (y < -12.6) return bust(ax, y, z);
  // 頭蓋と顔の土台
  let d = ellipsoid(ax, y, z, 0, 2.7, -0.9, 7.65, 8.15, 9.1);
  d = smin(d, rcone(ax, y, z, 0, -1.4, 1.6, 0, -4.9, 4.6, 6.3, 3.82), 1.5);
  d = smin(d, sphere(ax, y, z, 2.85, -5.3, 4.8, 1.5), 2.0);                         // 下頬のやわらかさ       // 顔の下半分（短く丸い）
  d = smin(d, ellipsoid(ax, y, z, 0, 4.4, 3.5, 6.2, 5.2, 4.65), 2.2);               // 額
  d = smin(d, ellipsoid(ax, y, z, 3.0, 2.5, 5.7, 3.0, 1.3, 1.9), 1.7);             // 眉の骨（なだらか）
  d = smin(d, ellipsoid(ax, y, z, 3.8, -2.85, 5.2, 2.6, 2.5, 2.65), 1.7);          // 頬のふくらみ
  d = smin(d, ellipsoid(ax, y, z, 5.6, -1.0, 3.4, 1.6, 1.4, 2.4), 1.6);            // 頬骨
  d = smin(d, sphere(ax, y, z, 0, -6.98, 6.7, 1.5), 1.6);                        // あご先
  d = smin(d, ellipsoid(ax, y, z, 0, -5.1, 5.7, 3.05, 2.2, 2.95), 1.3);           // 口元の土台
  d = smax(d, -ellipsoid(ax, y, z, 0, -6.55, 8.95, 1.5, 0.42, 0.7), 0.7);           // 下唇の下のくぼみ
  // 目のまわり: 目尻側の骨を前へ出して顔の正面を平らに → まぶたの丸み → 二重の浅い溝
  d = smin(d, ellipsoid(ax, y, z, 5.5, 0.3, 4.4, 2.0, 2.6, 2.4), 1.5);
  d = smin(d, sphere(ax, y, z, EYE.x, EYE.y, EYE.z, EYE.skinR), 0.5);
  if (z > EYE.z + 1 && ax > 0.8 && ax < 6.5 && y > 0 && y < 2.95) {
    const [a, b] = eyeLocal(ax, y);
    const du = Math.hypot(a - AL.ua, b - AL.ub) - AL.ru;
    d += 0.045 * gauss(du - 0.46, 0.075) * sstep(0.0, 0.5, b) * sstep(AL.c + 0.2, AL.c - 0.55, Math.abs(a));
  }
  // 鼻
  if (y < 3 && y > -5.6 && ax < 3 && z > 5) {
    let n = rcone(ax, y, z, 0, 0.4, 6.6, 0, -1.95, 8.5, 0.56, 0.58);
    n = smin(n, sphere(ax, y, z, 0, -2.48, 9.2, 0.72), 0.7);                       // 鼻先（小さく、少し上向き）
    n = smin(n, sphere(ax, y, z, 0.78, -2.95, 8.4, 0.5), 0.5);                     // 小鼻
    n = smin(n, capsule(ax, y, z, 0, -3.02, 8.95, 0, -3.45, 8.2, 0.29), 0.4);      // 鼻柱
    d = smin(d, n, 0.85);
    d = smax(d, -ellipsoid(ax, y, z, 0.45, -3.55, 8.5, 0.21, 0.16, 0.38), 0.12);   // 鼻の穴（下向き）
    d = smax(d, -capsule(ax, y, z, 0, -3.75, 9.05, 0, -4.4, 9.22, 0.18), 0.35);    // 人中
  }
  // 唇・口
  if (y < -3.4 && y > -8 && z > 4) {
    const [s, r] = bent(ax, z);
    if (s < 3.2) {
      const ym = mouthLine(s), gp = mouthGap(s) * 0.5;
      const hu = upperH(s), hl = lowerH(s), lr = lipR(s), tp = lipTaper(s);
      // 上唇 / 下唇（(y,r) 断面が楕円のふくらみ）
      const au = hu * 0.5 + 0.02, tu = 0.40 * tp + 0.05;
      const dU = (Math.hypot((y - (ym + gp + au)) / au, (r - (lr - 0.03)) / tu) - 1) * Math.min(au, tu);
      const al = hl * 0.5 + 0.02, tl = 0.50 * tp + 0.05;
      const dL = (Math.hypot((y - (ym - gp - al)) / al, (r - (lr - 0.10)) / tl) - 1) * Math.min(al, tl);
      const sm = 0.16 + 0.14 * (1 - tp);
      d = smin(d, dU, sm); d = smin(d, dL, sm + 0.04);
      // すき間と口の中
      const slit = Math.max(Math.abs(y - ym) - gp, (MOUTH.rm - 1.5) - r, s - 1.9);
      d = smax(d, -slit, 0.05);
      const cav = (Math.hypot(s / 1.85, (y - (ym - 0.35)) / 1.05, (r - (MOUTH.rm - 1.42)) / 1.0) - 1) * 0.95;
      d = smax(d, -cav, 0.12);
    }
  }
  // 目の開口
  if (z > EYE.z + 0.9 && ax > 0.55 && ax < 6.9 && y > -2.7 && y < 2.95) {
    const [a, b] = eyeLocal(ax, y);
    const op = Math.max(almond(a, b), (EYE.z + 0.9) - z);
    d = smax(d, -op, 0.07);
  }
  // 目頭の涙丘
  if (ax < 2.9 && ax > 0.8 && y > -1.3 && y < 0.9 && z > 5.0) d = smin(d, sphere(ax, y, z, CAR[0], CAR[1], CAR[2], 0.27), 0.14);
  // 耳
  if (ax > 5.2 && z < 2.5 && z > -4.5) d = smin(d, ear(ax, y, z), 0.32);
  // 首〜胸元
  if (y < -4.5) d = smin(d, bust(ax, y, z), 1.7);
  return d;
}
// 肩〜胸元（ドレスの上に見える肌）
function bust(ax, y0, z) {
  const y = y0 - BUST_DY;
  let d = rcone(ax, y, z, 0, -10.6, -1.5, 0, -21, -3.0, 2.85, 3.1);
  d = smin(d, ellipsoid(ax, y, z, 0, -25.4, -3.4, 10.4, 5.0, 4.8), 3.2);          // 僧帽筋〜肩
  d = smin(d, sphere(ax, y, z, 10.2, -24.2, -3.3, 3.1), 2.2);                    // 肩先
  d = smin(d, ellipsoid(ax, y, z, 0, -31.5, -2.4, 10.0, 9.5, 6.0), 2.6);          // 胸郭
  d = smin(d, capsule(ax, y, z, 1.3, -21.1, 0.5, 9.2, -21.4, -2.5, 0.48), 0.9);  // 鎖骨
  d = smax(d, -sphere(ax, y, z, 0, -20.7, 1.7, 0.95), 0.9);                       // 鎖骨の間のくぼみ
  return d;
}

// ---- 彩色（sRGB 0..1）と属性
const SKIN = [0.965, 0.827, 0.745];
const hash2 = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
const mixc = (c, t, k) => { c[0] += (t[0] - c[0]) * k; c[1] += (t[1] - c[1]) * k; c[2] += (t[2] - c[2]) * k; };
// 返り値: { c:[r,g,b], gloss, jaw, flag }  flag: 0=肌 1=唇 2=口の中 3=目の縁
export function shade(x, y, z, nx, ny, nz) {
  const ax = Math.abs(x);
  const c = [SKIN[0], SKIN[1], SKIN[2]];
  let gloss = 0.35, flag = 0, jaw = 0;
  // 首から下はわずかに落ち着いた色
  mixc(c, [0.955, 0.812, 0.728], sstep(-8, -15, y) * 0.6);
  // 頬紅・鼻先・あご・耳・ひたいの血色
  const blush = gauss(Math.hypot(ax - 4.1, y + 2.75, (z - 6.3) * 0.7), 1.75);
  mixc(c, [0.975, 0.60, 0.585], blush * 0.42);
  mixc(c, [0.97, 0.66, 0.62], gauss(Math.hypot(ax, y + 2.5, z - 9.25), 0.85) * 0.22);
  mixc(c, [0.97, 0.70, 0.66], gauss(Math.hypot(ax, y + 7.4, z - 6.8), 1.5) * 0.12);
  if (ax > 5.6 && z < 2.5) mixc(c, [0.965, 0.68, 0.64], sstep(6.2, 8.2, ax) * 0.2);
  // そばかす（鼻筋〜頬の上）
  const fw = Math.max(gauss(Math.hypot(ax - 2.8, y + 1.9), 1.8), gauss(Math.hypot(ax * 0.9, y + 1.5), 1.2)) * sstep(5.5, 7.2, z);
  if (fw > 0.05) {
    const cs = 0.46, gi = Math.floor(x / cs), gj = Math.floor(y / cs);
    let f = 0;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const i = gi + di, j = gj + dj; if (hash2(i, j) < 0.42) continue;
      const px = (i + 0.2 + 0.6 * hash2(i + 9.1, j)) * cs, py = (j + 0.2 + 0.6 * hash2(i, j + 4.7)) * cs, rr = 0.055 + 0.05 * hash2(i + 3.3, j + 8.8);
      f = Math.max(f, 1 - sstep(rr * 0.5, rr * 1.35, Math.hypot(x - px, y - py)));
    }
    mixc(c, [0.80, 0.58, 0.45], f * fw * 0.42);
  }
  // 目のまわり
  if (ax > 0.55 && ax < 7.0 && y > -3.1 && y < 3.4 && z > 4.1) {
    const [a, b] = eyeLocal(ax, y);
    const al = almond(a, b);
    const wall = z < EYE.z + Math.sqrt(Math.max(0, EYE.skinR * EYE.skinR - a * a - b * b)) - 0.05;   // 開口の壁(まぶたの縁)
    if (al < 0.06 && wall) {
      flag = 3;
      const upper = b > (AL.ub + AL.lb) * 0.5 - 0.2 + 0.15 * a;
      if (upper) { c[0] = 0.19; c[1] = 0.105; c[2] = 0.08; } else { c[0] = 0.945; c[1] = 0.76; c[2] = 0.71; }
      gloss = 0.5;
    } else {
      // 上まぶたの陰影(淡い茶〜薔薇) と アイライン
      const du = Math.hypot(a - AL.ua, b - AL.ub) - AL.ru;
      const above = sat(b * 2 + 0.6);
      mixc(c, [0.86, 0.62, 0.58], gauss(Math.max(al, 0), 0.75) * above * 0.36);
      mixc(c, [0.24, 0.13, 0.10], (1 - sstep(0.02, 0.15, al)) * above * 0.85 * sstep(-AL.c, -AL.c + 0.55, a));
      { const dc = Math.hypot(ax - CAR[0], y - CAR[1], z - CAR[2]); if (dc < 0.42) { mixc(c, [0.92, 0.60, 0.60], sstep(0.42, 0.26, dc)); gloss = 0.7; } }
      
      // 二重の線
      mixc(c, [0.76, 0.52, 0.48], gauss(du - 0.46, 0.08) * sstep(-0.1, 0.5, b) * 0.4 * sstep(AL.c + 0.2, AL.c - 0.55, Math.abs(a)));
      // 下まぶたの涙袋のほのかな明るさと目尻の影
      mixc(c, [0.985, 0.86, 0.80], gauss(al - 0.22, 0.14) * (1 - above) * 0.3);
      mixc(c, [0.80, 0.58, 0.55], gauss(al, 0.3) * sstep(AL.c - 0.55, AL.c + 0.15, a) * 0.28);
    }
  }
  // 唇・口の中・あごの重み
  if (y < -2.8 && y > -12 && z > -1.5) {
    const [s, r] = bent(ax, z);
    const sc = Math.min(s, 2.2), ym = mouthLine(sc), u = y - ym;
    const w = 0.045 + Math.max(0, s - 1.15) * 0.85;
    jaw = (1 - sstep(-w, w, u)) * sstep(-11.6, -8.9, y) * sstep(-1.2, 2.6, z);
    jaw *= 1 - sstep(4.5, 9.5, s) * 0.55;
    jaw *= 1 - 0.45 * sstep(0.8, 2.3, s) * sstep(-2.6, -0.3, u);     // 口角に近い下唇は半分だけ下がる（開けた口が丸くなる）
    if (s < 2.5 && y < -3.6 && y > -7.6) {
      const hu = upperH(s), hl = lowerH(s), gp = mouthGap(s) * 0.5;
      const front = r > lipR(s) - 0.62;
      if (front) {
        const inU = u > -0.02 && u < gp + hu + 0.04, inL = u < 0.02 && u > -(gp + hl + 0.05);
        let m = 0;
        if (u >= 0) m = 1 - sstep(gp + hu - 0.03, gp + hu + 0.07, u); else m = 1 - sstep(gp + hl - 0.03, gp + hl + 0.08, -u);
        m *= 1 - sstep(1.98, 2.1, s);
        if (m > 0.001 && (inU || inL)) {
          const lipc = u >= 0 ? [0.865, 0.475, 0.505] : [0.915, 0.545, 0.565];
          // 中央ほど明るく瑞々しい
          const hi = gauss(s, 1.2) * (u < 0 ? gauss(u + gp + hl * 0.45, 0.3) : 0.3);
          mixc(c, lipc, m * 0.93); mixc(c, [0.96, 0.60, 0.62], m * hi * 0.35);
          gloss = mix(gloss, 0.86, m); if (m > 0.5) flag = 1;
        }
      }
      if (r < lipR(s) - 0.55 && Math.abs(u + 0.3) < 1.6) {
        const k = sstep(lipR(s) - 0.5, lipR(s) - 0.85, r);
        mixc(c, [0.36, 0.10, 0.12], k); if (k > 0.5) flag = 2; gloss = mix(gloss, 0.7, k);
      }
    }
  }
  // 鼻の穴の奥は暗い薔薇色
  const nd = Math.hypot((ax - 0.45) / 0.21, (y + 3.55) / 0.16, (z - 8.5) / 0.38);
  if (nd < 1.25) mixc(c, [0.55, 0.30, 0.28], sstep(1.2, 0.75, nd) * 0.8);
  return { c, gloss, jaw, flag };
}

// ---- 環境遮蔽と薄さ（透け）
export function aoAndThin(sdf, x, y, z, nx, ny, nz) {
  const e = 0.04;
  const g0 = Math.max(0.35, Math.hypot(sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)) / (2 * e));
  let occ = 0, wsum = 0;
  const hs = [0.3, 0.7, 1.4, 2.4];
  for (let i = 0; i < hs.length; i++) { const h = hs[i], w = 1 / (1 + i * 0.7); const d = sdf(x + nx * h, y + ny * h, z + nz * h) / g0; occ += w * sat((h * 0.92 - d) / h); wsum += w; }
  const ao = 1 - sat(occ / wsum * 1.5);
  const t1 = sdf(x - nx * 0.45, y - ny * 0.45, z - nz * 0.45) / g0, t2 = sdf(x - nx * 1.0, y - ny * 1.0, z - nz * 1.0) / g0;
  const thin = sat(Math.max(1 + t1 / 0.45, 1 + t2 / 1.0) * 1.15 - 0.1);
  return [ao, thin];
}

// ---- 眉（毛の根元と向き）。返り値 Float32Array [x,y,z, dx,dy,dz, len, rand] * n（左右とも）
export function brows(sdf, n = 300) {
  const out = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const cx = (t) => mix(1.2, 6.3, t), cy = (t) => 2.62 + 0.95 * Math.sin(Math.min(t, 1) * Math.PI * 0.6) - 0.78 * t * t;
  const th = (t) => 0.62 * (0.6 + 0.4 * sstep(0, 0.15, t)) * (1 - 0.8 * sstep(0.4, 1.0, t));
  const surfZ = (x, y) => { let z = 11; while (z > 0 && sdf(x, y, z) > 0) z -= 0.05; let lo = z, hi = z + 0.05; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (sdf(x, y, m) > 0) hi = m; else lo = m; } return (lo + hi) / 2; };
  for (const side of [1, -1]) for (let i = 0; i < n; i++) {
    const t = Math.pow(rnd(), 0.85), v = (rnd() - 0.5);
    const x = cx(t), y = cy(t) + v * th(t);
    const z = surfZ(x, y);
    // 流れ: 眉頭は上向き、眉尻へ向かって寝る。上下の縁は中心線へ寄る
    const e = 0.02, tx = cx(t + e) - cx(t), ty = cy(t + e) - cy(t), tl = Math.hypot(tx, ty);
    const up = (1 - sstep(0.0, 0.32, t)) * 1.25 - v * 0.9;
    let dx = tx / tl, dy = ty / tl + up; const dl = Math.hypot(dx, dy); dx /= dl; dy /= dl;
    // 面に沿わせる
    const g = 0.04, nx0 = sdf(x + g, y, z) - sdf(x - g, y, z), ny0 = sdf(x, y + g, z) - sdf(x, y - g, z), nz0 = sdf(x, y, z + g) - sdf(x, y, z - g);
    const nl = Math.hypot(nx0, ny0, nz0), nx = nx0 / nl, ny = ny0 / nl, nz = nz0 / nl;
    let dz = -(dx * nx + dy * ny) / Math.max(nz, 0.2);
    const l3 = Math.hypot(dx, dy, dz);
    out.push(side * x, y, z, side * dx / l3 + side * nx * 0.22, dy / l3 + ny * 0.22, dz / l3 + nz * 0.22, 0.52 + 0.3 * rnd() - 0.12 * t, rnd());
  }
  return new Float32Array(out);
}

// ---- 髪の土台（耳や鼻を除いた頭の丸み）
export function scalp(x, y, z) {
  const ax = Math.abs(x);
  let d = ellipsoid(ax, y, z, 0, 2.7, -0.9, 7.65, 8.15, 9.1);
  d = smin(d, rcone(ax, y, z, 0, -1.4, 1.6, 0, -4.9, 4.6, 6.3, 3.95), 1.5);
  d = smin(d, ellipsoid(ax, y, z, 0, 4.4, 3.5, 6.2, 5.2, 4.65), 2.2);
  d = smin(d, rcone(ax, y, z, 0, -5.6, -1.5, 0, -16, -3.0, 2.85, 3.1), 1.7);
  return d;
}

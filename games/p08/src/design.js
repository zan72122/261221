// ステンドグラスの絵柄: 三日月と星の夜空。色ガラスの色（透過色）と、鉛線・乳白ガラスのマスクを Canvas2D で描く。
// 座標は窓の中心を原点、半径 1 の円。
import { THREE } from './gl.js';
import { rng, lerp } from './util.js';

const S = 1024;

function hsl(h, s, l) { return `hsl(${((h % 360) + 360) % 360},${(s * 100).toFixed(1)}%,${(l * 100).toFixed(1)}%)`; }

export function buildDesign(seed = 7) {
  const R = rng(seed);
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const mk = document.createElement('canvas'); mk.width = mk.height = S;
  const c = cv.getContext('2d'), m = mk.getContext('2d');
  const X = (x) => (x * 0.5 + 0.5) * S, Y = (y) => (0.5 - y * 0.5) * S, L = (l) => l * 0.5 * S;
  c.fillStyle = '#000'; c.fillRect(0, 0, S, S);
  m.fillStyle = '#000'; m.fillRect(0, 0, S, S);
  const LEADW = 0.012;
  // 1枚のガラス片: pts は [[x,y]...]。色、乳白度(0..1)、鉛線の太さ
  function pane(pts, color, opal = 0, lead = LEADW) {
    const path = (g) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.closePath(); };
    path(c); c.fillStyle = color; c.fill();
    path(m); m.fillStyle = `rgb(0,${Math.round(opal * 255)},0)`; m.fill();
    if (lead > 0) {
      path(c); c.lineJoin = 'round'; c.lineWidth = L(lead); c.strokeStyle = '#0b0a0c'; c.stroke();
      path(m); m.lineJoin = 'round'; m.lineWidth = L(lead); m.strokeStyle = 'rgb(255,0,0)'; m.stroke();
    }
  }
  const arcPts = (cx, cy, r, a0, a1, n) => { const o = []; for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); o.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return o; };

  // --- 夜空: 月を中心にした放射と輪で区切った青いガラス
  const MC = [-0.10, 0.06];            // 月の外円の中心
  const RIN = 0.80;                    // 絵の部分の半径
  const NRAY = 16, rings = [0, 0.30, 0.56, 0.86, 1.25, 1.9];
  const rayA = []; for (let i = 0; i < NRAY; i++) rayA.push((i + 0.5 + R.range(-0.22, 0.22)) / NRAY * Math.PI * 2);
  const clipIn = (p) => { const l = Math.hypot(p[0], p[1]); return l > RIN ? [p[0] / l * RIN, p[1] / l * RIN] : p; };
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < NRAY; i++) {
    const a0 = rayA[i], a1 = i + 1 < NRAY ? rayA[i + 1] : rayA[0] + Math.PI * 2;
    const r0 = rings[k], r1 = rings[k + 1];
    const pts = [];
    const tw = 0.10 * (k % 2 ? 1 : -1);      // 輪ごとに少しねじって、流れるような区切りにする
    for (const p of arcPts(MC[0], MC[1], r0, a0 + tw * k, a1 + tw * k, 6)) pts.push(clipIn(p));
    for (const p of arcPts(MC[0], MC[1], r1, a1 + tw * (k + 1), a0 + tw * (k + 1), 8)) pts.push(clipIn(p));
    const cx = MC[0] + (r0 + r1) * 0.5 * Math.cos((a0 + a1) / 2), cy = MC[1] + (r0 + r1) * 0.5 * Math.sin((a0 + a1) / 2);
    if (Math.hypot(cx, cy) > RIN + 0.25) continue;
    // 上は深い青、下はすみれ色。月のそばは明るい
    const up = cy * 0.5 + 0.5;
    const h = lerp(262, 218, up) + R.range(-9, 9);
    const li = lerp(0.36, 0.24, Math.min(1, (r0 + r1) * 0.5 / 1.1)) + R.range(-0.035, 0.05);
    pane(pts, hsl(h, 0.78, li), 0.0);
  }
  // --- 下のほうの雲（うすい桃色とすみれ色のうろこ）
  for (let row = 0; row < 3; row++) {
    const n = 5 + row, y0 = -0.50 - row * 0.115;
    for (let i = 0; i < n; i++) {
      const cx = lerp(-0.72, 0.72, (i + 0.5 + (row % 2) * 0.5) / n) + R.range(-0.03, 0.03), rr = 0.80 / n + 0.075;
      const pts = arcPts(cx, y0, rr, 0, Math.PI, 12).map(clipIn);
      pts.push(clipIn([cx - rr, y0 - 0.5]), clipIn([cx + rr, y0 - 0.5]));
      pane(pts.reverse(), hsl(lerp(318, 268, row / 2) + R.range(-10, 10), 0.55, lerp(0.74, 0.60, row / 2) + R.range(-0.03, 0.03)), 0.55);
    }
  }
  // --- 三日月
  {
    const c1 = MC, r1 = 0.43, c2 = [MC[0] + 0.185, MC[1] + 0.105], r2 = 0.355;
    const out = [], inn = [];
    for (let i = 0; i < 240; i++) { const a = i / 240 * Math.PI * 2; const p = [c1[0] + r1 * Math.cos(a), c1[1] + r1 * Math.sin(a)]; out.push({ p, ok: Math.hypot(p[0] - c2[0], p[1] - c2[1]) > r2 }); }
    for (let i = 0; i < 240; i++) { const a = i / 240 * Math.PI * 2; const p = [c2[0] + r2 * Math.cos(a), c2[1] + r2 * Math.sin(a)]; inn.push({ p, ok: Math.hypot(p[0] - c1[0], p[1] - c1[1]) < r1 }); }
    const run = (arr) => { const n = arr.length; let s = 0; for (let i = 0; i < n; i++) if (arr[i].ok && !arr[(i + n - 1) % n].ok) s = i; const o = []; for (let i = 0; i < n && arr[(s + i) % n].ok; i++) o.push(arr[(s + i) % n].p); return o; };
    const A = run(out), B = run(inn);
    // 三日月を5枚に分ける（外の弧に沿って）
    const NP = 5;
    for (let k = 0; k < NP; k++) {
      const a0 = Math.floor(k / NP * (A.length - 1)), a1 = Math.floor((k + 1) / NP * (A.length - 1));
      const b0 = Math.floor(k / NP * (B.length - 1)), b1 = Math.floor((k + 1) / NP * (B.length - 1));
      const pts = A.slice(a0, a1 + 1).concat(B.slice(b0, b1 + 1).reverse());
      pane(pts, hsl(46 + R.range(-5, 5), 0.86, 0.80 + R.range(-0.04, 0.04)), 0.85);
    }
  }
  // --- 星
  const star = (cx, cy, r, rot, col) => { const pts = []; for (let i = 0; i < 8; i++) { const a = rot + i * Math.PI / 4, rr = i % 2 ? r * 0.36 : r; pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]); } pane(pts, col, 0.9, LEADW * 0.8); };
  const stars = [[0.40, 0.42, 0.105], [0.57, 0.02, 0.07], [0.20, 0.64, 0.06], [-0.52, 0.50, 0.075], [-0.62, -0.12, 0.055], [0.30, -0.30, 0.085], [0.62, -0.34, 0.05], [-0.28, -0.34, 0.05], [0.08, 0.18, 0.06]];
  for (const [x, y, r] of stars) star(x, y, r, Math.PI / 2 + R.range(-0.2, 0.2), hsl(R.pick([48, 44, 52, 190, 330]), 0.75, 0.86));
  // --- ふちの輪: 小さな金色の帯 → 宝石色の花びら
  {
    const n1 = 40;
    for (let i = 0; i < n1; i++) {
      const a0 = i / n1 * Math.PI * 2, a1 = (i + 1) / n1 * Math.PI * 2;
      const pts = arcPts(0, 0, RIN, a0, a1, 3).concat(arcPts(0, 0, RIN + 0.045, a1, a0, 3));
      pane(pts, hsl(i % 2 ? 42 : 30, 0.85, i % 2 ? 0.70 : 0.58), 0.3, LEADW * 0.7);
    }
    const n2 = 20, cols = [[345, 0.80, 0.52], [36, 0.90, 0.58], [168, 0.70, 0.42], [278, 0.62, 0.56], [200, 0.78, 0.52]];
    for (let i = 0; i < n2; i++) {
      const a0 = i / n2 * Math.PI * 2, a1 = (i + 1) / n2 * Math.PI * 2, am = (a0 + a1) / 2;
      const col = cols[i % cols.length];
      const pts = arcPts(0, 0, RIN + 0.045, a0, a1, 6).concat(arcPts(0, 0, 1.02, a1, a0, 6));
      pane(pts, hsl(col[0] + R.range(-6, 6), col[1], col[2] + R.range(-0.04, 0.04)), 0.0);
      // 花びら形の明るいガラス
      const pet = [];
      for (let k = 0; k <= 16; k++) { const t = k / 16, a = lerp(a0 + 0.035, a1 - 0.035, t), rr = RIN + 0.055 + 0.085 * Math.sin(Math.PI * t); pet.push([rr * Math.cos(a), rr * Math.sin(a)]); }
      pane(pet, hsl(col[0] + 14, col[1] * 0.8, Math.min(0.86, col[2] + 0.24)), 0.25, LEADW * 0.7);
      void am;
    }
  }
  // ガラスの色むら（1枚ごとの流し模様）をうっすら重ねる
  c.globalCompositeOperation = 'soft-light';
  for (let i = 0; i < 260; i++) {
    const x = R.range(0, S), y = R.range(0, S), w = R.range(30, 150), a = R.range(0, Math.PI);
    const g = c.createLinearGradient(x, y, x + Math.cos(a) * w, y + Math.sin(a) * w);
    const lite = R() > 0.5; g.addColorStop(0, lite ? 'rgba(255,255,255,0.0)' : 'rgba(0,0,0,0)'); g.addColorStop(0.5, lite ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.14)'); g.addColorStop(1, lite ? 'rgba(255,255,255,0)' : 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - w, y - w, w * 2, w * 2);
  }
  c.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  const mask = new THREE.CanvasTexture(mk); mask.colorSpace = THREE.NoColorSpace; mask.anisotropy = 8; mask.generateMipmaps = true; mask.minFilter = THREE.LinearMipmapLinearFilter;
  return { tex, mask, canvas: cv, maskCanvas: mk };
}

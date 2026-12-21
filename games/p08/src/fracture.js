// ひび割れの生成: 当たった点から放射状にのびる割れと、区画ごとにずれた同心円の割れ。
// 出力は「ガラス片（多角形）」と「ひびの網（節と辺）」。辺は金でなぞって埋めていく。
import { rng, lerp, smooth, clamp, vnoise2 } from './util.js';

// R: 窓の半径（m）。impact: 当たった点（窓の中心が原点）。seed: 形の種
export function fracture(R, impact, seed) {
  const rnd = rng(seed);
  const c0 = [impact[0], impact[1]];
  // --- 放射状の割れ: 少しうねりながら縁まで
  const NC = rnd.int(9, 11);
  const a0 = rnd.range(0, Math.PI * 2);
  const ang = [];
  for (let i = 0; i < NC; i++) ang.push(a0 + ((i + rnd.range(-0.27, 0.27)) / NC) * Math.PI * 2);
  const wig = ang.map(() => ({ amp: rnd.range(0.05, 0.13), f: rnd.range(2.5, 5), ph: rnd.range(0, 50), bend: rnd.range(-0.10, 0.10) }));
  const angAt = (i, r) => { const w = wig[i]; return ang[i] + smooth(0.03, 0.30, r) * (w.amp * (vnoise2(r * w.f + w.ph, i * 7.7) - 0.5) * 2 + w.bend * r / R); };
  const P = (i, r) => { const a = angAt(i, r); return [c0[0] + r * Math.cos(a), c0[1] + r * Math.sin(a)]; };
  const inside = (p) => p[0] * p[0] + p[1] * p[1] < R * R;
  const rMax = [];
  for (let i = 0; i < NC; i++) { let lo = 0, hi = 2.2 * R; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (inside(P(i, m))) lo = m; else hi = m; } rMax.push(lo); }
  // --- 真ん中の小さなかけら（当たった所）。角は割れごとに違う半径
  const hubR = []; for (let i = 0; i < NC; i++) hubR.push(Math.min(rnd.range(0.058, 0.086), rMax[i] * 0.4));
  // --- 同心円の割れ: 区画（となり合う放射の間）ごとに半径がずれる
  const sectorR = [];   // [i] = [ρ1, ρ2, ...]（区画 i は 割れ i と i+1 の間）
  for (let i = 0; i < NC; i++) {
    const j = (i + 1) % NC, lim = Math.min(rMax[i], rMax[j]);
    const list = []; let r = rnd.range(0.215, 0.265);
    while (r < lim - 0.085) { list.push(r); r = r * rnd.range(1.55, 1.85) + rnd.range(0.0, 0.03); if (list.length >= 2 && rnd() < 0.22) r *= 1.35; }
    sectorR.push(list);
  }
  // となりの区画の半径と近すぎるものはそろえる（細かすぎる段差をなくす）
  for (let i = 0; i < NC; i++) { const prev = sectorR[(i + NC - 1) % NC]; sectorR[i] = sectorR[i].map((r) => { for (const q of prev) if (Math.abs(q - r) < 0.028) return q; return r; }); }

  // --- 節と辺
  const nodes = [], edges = [];
  const nodeKey = new Map();
  const node = (i, r, rim = false) => { const k = i + ':' + r.toFixed(5); if (nodeKey.has(k)) return nodeKey.get(k); const p = P(i, r); const id = nodes.length; nodes.push({ id, x: p[0], y: p[1], crack: i, r, rim, edges: [] }); nodeKey.set(k, id); return id; };
  const addEdge = (a, b, pts, kind) => { let len = 0; const cum = [0]; for (let k = 1; k < pts.length; k++) { len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); cum.push(len); } const id = edges.length; edges.push({ id, a, b, pts, cum, len, kind }); nodes[a].edges.push(id); nodes[b].edges.push(id); return id; };
  const radialPts = (i, r0, r1) => { const n = Math.max(2, Math.ceil(Math.abs(r1 - r0) / 0.022)); const o = []; for (let k = 0; k <= n; k++) o.push(P(i, lerp(r0, r1, k / n))); return o; };
  // 区画 i の中の弧: 割れ i の半径 rL から 割れ i+1 の半径 rR へ。まん中は少しふくらむ/へこむ
  const arcBulge = new Map();
  const arcPts = (i, rL, rR, key) => {
    const j = (i + 1) % NC;
    if (!arcBulge.has(key)) arcBulge.set(key, { b: rnd.range(-0.045, 0.07), w: rnd.range(-0.02, 0.02) });
    const { b, w } = arcBulge.get(key);
    const n = 7, o = [];
    for (let k = 0; k <= n; k++) {
      const s = k / n, r = lerp(rL, rR, s) * (1 + b * Math.sin(Math.PI * s) + w * Math.sin(2 * Math.PI * s));
      const pa = P(i, r), pb = P(j, r);
      // 2本の割れの間を角度で補間する
      let aA = Math.atan2(pa[1] - c0[1], pa[0] - c0[0]), aB = Math.atan2(pb[1] - c0[1], pb[0] - c0[0]);
      while (aB < aA) aB += Math.PI * 2;
      const a = lerp(aA, aB, s);
      let p = [c0[0] + r * Math.cos(a), c0[1] + r * Math.sin(a)];
      if (k === 0) p = P(i, rL); if (k === n) p = P(j, rR);
      const l = Math.hypot(p[0], p[1]); if (l > R * 0.995) p = [p[0] / l * R * 0.995, p[1] / l * R * 0.995];
      o.push(p);
    }
    return o;
  };
  // 放射の割れを、両側の区画の同心円の半径で区切る
  const crackR = [];
  for (let i = 0; i < NC; i++) {
    const set = new Set([hubR[i], rMax[i]]);
    for (const r of sectorR[i]) set.add(r);
    for (const r of sectorR[(i + NC - 1) % NC]) set.add(r);
    const list = [...set].filter((r) => r <= rMax[i] + 1e-9).sort((a, b) => a - b);
    crackR.push(list);
    for (let k = 0; k < list.length - 1; k++) addEdge(node(i, list[k]), node(i, list[k + 1], k + 1 === list.length - 1), radialPts(i, list[k], list[k + 1]), 'radial');
  }
  // 弧の辺
  for (let i = 0; i < NC; i++) {
    const j = (i + 1) % NC;
    addEdge(node(i, hubR[i]), node(j, hubR[j]), arcPts(i, hubR[i], hubR[j], 'h' + i), 'hub');
    sectorR[i].forEach((r, k) => addEdge(node(i, r), node(j, r), arcPts(i, r, r, i + ':' + k), 'ring'));
  }

  // --- ガラス片
  const cells = [];
  const rimArc = (pA, pB) => { let aA = Math.atan2(pA[1], pA[0]), aB = Math.atan2(pB[1], pB[0]); while (aB < aA) aB += Math.PI * 2; const n = Math.max(2, Math.ceil((aB - aA) / 0.09)); const o = []; for (let k = 1; k < n; k++) { const a = lerp(aA, aB, k / n); o.push([R * Math.cos(a), R * Math.sin(a)]); } return o; };
  const mkCell = (poly, info) => {
    // 重なった点を除く
    const pts = []; for (const p of poly) { const q = pts[pts.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4) pts.push(p); }
    if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-4) pts.pop();
    let A = 0, cx = 0, cy = 0;
    for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length], cr = p[0] * q[1] - q[0] * p[1]; A += cr; cx += (p[0] + q[0]) * cr; cy += (p[1] + q[1]) * cr; }
    A *= 0.5; if (Math.abs(A) < 1e-6) return;
    cx /= 6 * A; cy /= 6 * A;
    if (A < 0) pts.reverse();
    cells.push(Object.assign({ id: cells.length, poly: pts, cx, cy, area: Math.abs(A), dist: Math.hypot(cx - c0[0], cy - c0[1]), seed: rnd() }, info));
  };
  { // まん中
    const poly = []; for (let i = 0; i < NC; i++) { const pts = arcPts(i, hubR[i], hubR[(i + 1) % NC], 'h' + i); for (let k = 0; k < pts.length - 1; k++) poly.push(pts[k]); }
    mkCell(poly, { hub: true, sector: -1, ring: 0 });
  }
  for (let i = 0; i < NC; i++) {
    const j = (i + 1) % NC, list = sectorR[i];
    for (let k = 0; k <= list.length; k++) {
      const rin = k === 0 ? null : list[k - 1], rout = k < list.length ? list[k] : null;
      const poly = [];
      const rInI = rin ?? hubR[i], rInJ = rin ?? hubR[j];
      const rOutI = rout ?? rMax[i], rOutJ = rout ?? rMax[j];
      // 割れ i を外へ
      for (const p of radialPts(i, rInI, rOutI)) poly.push(p);
      // 外側の弧（または窓のふち）
      if (rout != null) { const a = arcPts(i, rout, rout, i + ':' + k); for (let q = 1; q < a.length - 1; q++) poly.push(a[q]); }
      else for (const p of rimArc(P(i, rMax[i]), P(j, rMax[j]))) poly.push(p);
      // 割れ i+1 を内へ
      for (const p of radialPts(j, rOutJ, rInJ)) poly.push(p);
      // 内側の弧
      { const a = rin != null ? arcPts(i, rin, rin, i + ':' + (k - 1)) : arcPts(i, hubR[i], hubR[j], 'h' + i); for (let q = a.length - 2; q >= 1; q--) poly.push(a[q]); }
      mkCell(poly, { hub: false, sector: i, ring: k + 1, rimCell: rout == null });
    }
  }

  // --- 細いひび（割れきっていない筋）: 大きめのかけらの中に、辺から途中まで
  const pip = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const hair = [];
  for (const cell of cells) {
    if (cell.hub || cell.area < 0.02) continue;
    const n = cell.area > 0.05 ? 2 : rnd() < 0.7 ? 1 : 0;
    for (let q = 0; q < n; q++) {
      // 区画の内側の割れ（どちらか）の途中から、同心円ぎみに途中まで
      const i = rnd() < 0.5 ? cell.sector : (cell.sector + 1) % NC, dirS = i === cell.sector ? 1 : -1;
      const list = crackR[i]; let lo = null, hi = null;
      const rc = Math.hypot(cell.cx - c0[0], cell.cy - c0[1]);
      for (let k = 0; k < list.length - 1; k++) if (list[k] < rc && list[k + 1] > rc) { lo = list[k]; hi = list[k + 1]; }
      if (lo == null || hi - lo < 0.07) continue;
      const r0 = lerp(lo, hi, rnd.range(0.35, 0.65));
      const start = P(i, r0), aS = Math.atan2(start[1] - c0[1], start[0] - c0[0]);
      const span = rnd.range(0.35, 0.7) * (2 * Math.PI / NC), nS = 6, pts = [start];
      let ok = true;
      for (let k = 1; k <= nS; k++) { const s = k / nS, a = aS + dirS * span * s, r = r0 * (1 + rnd.range(-0.012, 0.012) + 0.05 * s * (q ? 1 : -1)); const p = [c0[0] + r * Math.cos(a), c0[1] + r * Math.sin(a)]; if (!pip(p, cell.poly)) { ok = false; break; } pts.push(p); }
      if (!ok || pts.length < 3) continue;
      hair.push({ i, r0, pts, cell: cell.id });
    }
  }
  // 細いひびを網に加える（始点の放射辺を切って節を作る）
  for (const h of hair) {
    // h.r0 を含む放射辺を探して2つに分ける
    const eidx = edges.findIndex((e) => e.kind === 'radial' && nodes[e.a].crack === h.i && Math.min(nodes[e.a].r, nodes[e.b].r) < h.r0 - 0.02 && Math.max(nodes[e.a].r, nodes[e.b].r) > h.r0 + 0.02);
    if (eidx < 0) continue;
    const e = edges[eidx], na = nodes[e.a], nb = nodes[e.b];
    const mid = node(h.i, h.r0);
    // 既存の辺を a–mid に縮め、mid–b を新しく作る
    nb.edges = nb.edges.filter((x) => x !== e.id);
    const ptsA = radialPts(h.i, na.r, h.r0), ptsB = radialPts(h.i, h.r0, nb.r);
    let len = 0; const cum = [0]; for (let k = 1; k < ptsA.length; k++) { len += Math.hypot(ptsA[k][0] - ptsA[k - 1][0], ptsA[k][1] - ptsA[k - 1][1]); cum.push(len); }
    e.b = mid; e.pts = ptsA; e.cum = cum; e.len = len; nodes[mid].edges.push(e.id);
    addEdge(mid, nb.id, ptsB, 'radial');
    const end = nodes.length; const pe = h.pts[h.pts.length - 1];
    nodes.push({ id: end, x: pe[0], y: pe[1], crack: -1, r: 0, rim: false, edges: [], tip: true });
    const id = addEdge(mid, end, h.pts, 'hair'); edges[id].cell = h.cell;
  }
  return { R, c0, NC, cells, nodes, edges, seed };
}

// 落ちるかけらを選ぶ: まん中と、そのまわりの輪から何枚か（となり合うものを中心に）
export function chooseFallen(fr, count, seed) {
  const rnd = rng(seed * 31 + 5);
  const hub = fr.cells.find((c) => c.hub);
  const ring1 = fr.cells.filter((c) => c.ring === 1 && !c.rimCell && c.area > 0.006);
  const start = rnd.int(0, Math.max(0, ring1.length - 1));
  const out = [hub.id];
  for (let k = 0; k < ring1.length && out.length < count; k++) {
    const c = ring1[(start + k) % ring1.length];
    if (k > 1 && rnd() < 0.22) continue;
    out.push(c.id);
  }
  return out;
}

// 辺の上で、点にいちばん近い位置を返す { d, s }（s は辺に沿った長さ）
export function nearestOnEdge(e, x, y) {
  let best = 1e9, bs = 0;
  for (let k = 0; k < e.pts.length - 1; k++) {
    const a = e.pts[k], b = e.pts[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1e-12;
    const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1);
    const d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
    if (d < best) { best = d; bs = lerp(e.cum[k], e.cum[k + 1], t); }
  }
  return { d: best, s: bs };
}
export function pointOnEdge(e, s, out = [0, 0]) {
  s = clamp(s, 0, e.len);
  let k = 0; while (k < e.cum.length - 2 && e.cum[k + 1] < s) k++;
  const t = (s - e.cum[k]) / Math.max(1e-9, e.cum[k + 1] - e.cum[k]);
  out[0] = lerp(e.pts[k][0], e.pts[k + 1][0], t); out[1] = lerp(e.pts[k][1], e.pts[k + 1][1], t);
  return out;
}

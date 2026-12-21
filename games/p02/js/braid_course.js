// braid_course.js — なぞった線が「巨大な三つ編みのコース」になる: 経路づくり / 伸びる・編まれる / 張り・たるみ・波 / リボン
import { THREE, LAYOUT, surf, patchStd, clamp, lerp, smoothstep, mulberry32, noise1 } from './core.js';
import { createBraidStrand } from './braid_strand.js';

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
const H = 0.12;              // 節の間隔(m)
const MAXN = 960;            // 節の最大数（約115m）
const DS = 0.25;             // なぞり線の取り直し間隔(m)
const SMOOTH_PASSES = 5;     // なぞり線の平滑化（角を丸める。半径およそ0.8m）
const SMAX = 420;            // なぞり点の上限
const TAIL_LEN = 3.5;        // 尾（ジャンプ台）の長さ
const MIN_STROKE = 2.0;      // これより短いなぞりはタップ扱い
const RAMP_STRAIGHT = 2.4;   // 発進台から塔の切り欠きを抜けるまではまっすぐ
const RIDE_WIN = 5.0;         // 巻き付きの輪の長さを、そりの進みで吸収する範囲(前後 m)
const RIBBON_MAX = 8;
const RIBBON_COLORS = ['#ff6fa5', '#6fc3ff', '#b59bff', '#7fe3c0', '#ffd86b', '#ff9a7a', '#ff9fe0', '#7fd6ff'];

export function createCourse(G, opts = {}) {
  const R = opts.radius || 0.20;                   // 三つ編みの半径(m)
  const WRAP_PITCH = R * 2.0;                      // 枝に巻く時、軸方向へずれる量（帯が並ぶ）
  const rnd = mulberry32(20261218);
  const group = new THREE.Group(); group.name = 'course'; G.scene.add(group);
  const strand = createBraidStrand(G, { maxNodes: MAXN, spacing: H, radius: R, hairs: opts.hairs || 120, flyaways: opts.flyaways != null ? opts.flyaways : 1700, seed: 11 });
  group.add(strand.group);
  const env = () => G.mods.env || null, fx = () => G.mods.fx || null;
  const sparkles = () => { const f = fx(); return f && f.sparkles ? f.sparkles : null; };

  // 物理の調整値（弾性床の上の減衰弦）
  const tune = {
    rho: 5.5,         // 三つ編みの重さ(kg/m)
    c: 16,            // 波の速さ(m/s)。そりより十分速く（荷重の前へ波が先行する）
    w0: 2.5,          // 床ばねの固有角振動数(rad/s)
    g: 5.6,           // 自重(m/s^2)。長い区間の自然なたるみ = g/w0^2 ≒ 0.9m
    zeta: 0.11,       // 減衰比
    visc: 0.5,        // 細かい波をならす粘性(m^2/s)
    tailK: 0.15,      // 尾の床ばねの弱さ
    tailW: 0.14,      // 尾の自重の軽さ（跳ね板は垂れすぎない）
    loadSigma: 0.45,  // 荷重の広がり(m)
    wind: 0.5,        // 風でゆれる強さ
    braidTime: [2.5, 3.5],
    // 発進の谷（雲海の下まで急降下して駆け上がる）
    valleyDepth: 1.6, // 谷底は雲海の天面からこれだけ下
    valleyAt: 0.43,   // 谷底の位置（発進台→なぞり始点の水平距離に対する割合）
    valleyLift: 0.0,  // 自重で下がるぶんの持ち上げ
    valleyK: 0.6,     // 谷の床ばねの弱さ（荷重で深く沈んで跳ね返る）
    valleyW: 0.4,     // 谷の自重の軽さ（形を保つ）
    valleyRb: 3.2,    // 谷底の円弧の半径(m)
    valleyR1: 2.0,    // 急降下へ乗り出す所の丸みの半径(m)
    valleyMinAngle: 50, // 急降下の角度の下限(度)。遠くからなぞり始めても「急降下」にする
    valleyRt: 2.2,    // なぞり始点へつなぐ所の曲率半径の目安(m)
    valleyLoad: 1.55, // 谷でのそりの重さの倍率（谷底で体が押し付けられる分）
    speedComp: 1.0,   // 速いそりほど沈みが増える分を打ち消す度合い(0..1)
  };

  // ---------------------------------------------------------------- なぞり線（Σ上の u,y を DS 間隔で取り直す）
  const su = new Float32Array(SMAX), sy = new Float32Array(SMAX); let sn = 0;
  let tipU = 0, tipY = 0, strokeLen = 0, full = false, dirty = false;
  let anchors = [], track = [], wraps = [];

  // ---------------------------------------------------------------- 経路（折れ線 → 等間隔の節）
  const CAP = 2600;
  const SP = new Float32Array(CAP * 3), SH = new Float32Array(CAP * 3), SF = new Int16Array(CAP), SL = new Float32Array(CAP), SV = new Float32Array(CAP); let nsrc = 0;
  const WP = new Float32Array((SMAX + 2) * 3), WH = new Float32Array((SMAX + 2) * 3), tu = new Float32Array(SMAX + 2), ty = new Float32Array(SMAX + 2), tt = new Float32Array(SMAX + 2);
  const X = new Float32Array(MAXN * 3);            // 節の「なぞった形」
  const flag = new Int16Array(MAXN);               // 0=自由 1=根元 2+k=巻き付きk
  const q = new Float32Array(MAXN * 3), v = new Float32Array(MAXN * 3), acc = new Float32Array(MAXN * 3);
  const Tn = new Float32Array(MAXN * 3), gdir = new Float32Array(MAXN * 3), sup = new Float32Array(MAXN * 3);
  const pinned = new Uint8Array(MAXN), pinOff = new Float32Array(MAXN * 3);
  const kf = new Float32Array(MAXN), wfac = new Float32Array(MAXN), wgt = new Float32Array(MAXN), sagS = new Float32Array(MAXN), val = new Float32Array(MAXN);
  let count = 0, leadLen = 0, swoopLen = 0, tailBegin = 0, hasTail = false;
  let state = 'none', growM = 0, weaveN = 0, braidT = 0, braidDur = 3, dissolveT = 0, dissolveDur = 1.1, stateTime = 0;
  const load = { on: false, s: 0, W: 0, v: 0 };
  const strokeTip = new V3();
  const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3(), _f = new V3(), _g = new V3();
  const UP = new V3(0, 1, 0);

  const sigmaN = (u, out) => { const dw = surf.dw(u); return out.copy(surf.n).addScaledVector(surf.d, -dw).normalize(); };
  function addSrc(p, h, f, vw = 0) {
    if (nsrc >= CAP) return;
    const o = nsrc * 3;
    if (nsrc > 0) { const dx = p.x - SP[o - 3], dy = p.y - SP[o - 2], dz = p.z - SP[o - 1], dl = Math.hypot(dx, dy, dz); if (dl < 1e-4) return; SL[nsrc] = SL[nsrc - 1] + dl; } else SL[0] = 0;
    SP[o] = p.x; SP[o + 1] = p.y; SP[o + 2] = p.z; SH[o] = h.x; SH[o + 1] = h.y; SH[o + 2] = h.z; SF[nsrc] = f; SV[nsrc] = vw; nsrc++;
  }
  const hermite = (p0, m0, p1, m1, t, out) => {
    const t2 = t * t, t3 = t2 * t;
    return out.set(0, 0, 0).addScaledVector(p0, 2 * t3 - 3 * t2 + 1).addScaledVector(m0, t3 - 2 * t2 + t).addScaledVector(p1, -2 * t3 + 3 * t2).addScaledVector(m1, t3 - t2);
  };
  const hermiteD = (p0, m0, p1, m1, t, out) => {
    const t2 = t * t;
    return out.set(0, 0, 0).addScaledVector(p0, 6 * t2 - 6 * t).addScaledVector(m0, 3 * t2 - 4 * t + 1).addScaledVector(p1, -6 * t2 + 6 * t).addScaledVector(m1, 3 * t2 - 2 * t);
  };
  const P0 = new V3(), P1 = new V3(), S0 = new V3(), tau0 = new V3(), M0 = new V3(), M1 = new V3();
  const RH = new V3(), DT = new V3(), E1 = new V3(), HD = new V3(), BV = new V3(), PA = new V3(), PB = new V3(), MA = new V3(), MB = new V3(), FH = new V3(), _h = new V3();
  const NPL = 48, plan = new Float32Array(NPL + 1), FMAX = 260, FPv = new Float32Array(FMAX * 3), FTv = new Float32Array(FMAX * 3);
  const valley = { pos: new V3(), s: 0 };

  // 経路を組み立てて節に取り直す。final=true で尾を付ける。nUse=使うなぞり点の数
  function buildPath(final, nUse) {
    nsrc = 0;
    // ---- なぞり線: 平滑化してワールドへ
    let n = Math.min(sn, nUse);
    for (let j = 0; j < n; j++) { tu[j] = su[j]; ty[j] = sy[j]; }
    if (n === sn && n < SMAX && Math.hypot(tipU - su[sn - 1], tipY - sy[sn - 1]) > 0.06) { tu[n] = tipU; ty[n] = tipY; n++; }
    for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
      for (let j = 1; j < n - 1; j++) tt[j] = (tu[j - 1] + 2 * tu[j] + tu[j + 1]) * 0.25;
      for (let j = 1; j < n - 1; j++) tu[j] = tt[j];
      for (let j = 1; j < n - 1; j++) tt[j] = (ty[j - 1] + 2 * ty[j] + ty[j + 1]) * 0.25;
      for (let j = 1; j < n - 1; j++) ty[j] = tt[j];
    }
    for (let j = 0; j < n; j++) {
      surf.point(tu[j], ty[j], _a); WP[j * 3] = _a.x; WP[j * 3 + 1] = _a.y; WP[j * 3 + 2] = _a.z;
      sigmaN(tu[j], _b); WH[j * 3] = _b.x; WH[j * 3 + 1] = _b.y; WH[j * 3 + 2] = _b.z;
    }
    // ---- 枝や星への巻き付き: 近くを通る線を引き寄せ、1周の輪を足す
    for (const w of wraps) {
      w.use = w.j < n; if (!w.use) continue;
      const j = w.j, A = w.a.pos, ax = w.axis;
      const ja = Math.max(j - 1, 0), jb = Math.min(j + 1, n - 1);
      _a.set(WP[jb * 3] - WP[ja * 3], WP[jb * 3 + 1] - WP[ja * 3 + 1], WP[jb * 3 + 2] - WP[ja * 3 + 2]);
      if (_a.lengthSq() < 1e-8) _a.copy(surf.d);
      _a.normalize();                                                         // 接線
      // 接点は「進む向きに直角で上側」。そりは枝の反対側（上）を通り、輪への入り口で折れない
      w.t.copy(_a).addScaledVector(ax, -_a.dot(ax));
      if (w.t.lengthSq() < 1e-4) { w.t.copy(surf.d).addScaledVector(ax, -surf.d.dot(ax)); }
      w.t.normalize();
      w.e.crossVectors(ax, w.t).normalize();
      if (Math.abs(w.e.y) > 0.08) { if (w.e.y < 0) w.e.negate(); }
      else { _b.set(WP[j * 3] - A.x, WP[j * 3 + 1] - A.y, WP[j * 3 + 2] - A.z); if (_b.dot(w.e) < 0) w.e.negate(); }   // ほぼ真上/真下へ進む時は、なぞった側
      const rw = w.rw;
      _c.copy(A).addScaledVector(w.e, rw).addScaledVector(ax, -WRAP_PITCH * 0.5);   // 入口
      _d.copy(A).addScaledVector(w.e, rw).addScaledVector(ax, WRAP_PITCH * 0.5);    // 出口
      const dix = _c.x - WP[j * 3], diy = _c.y - WP[j * 3 + 1], diz = _c.z - WP[j * 3 + 2];
      const dox = _d.x - WP[j * 3], doy = _d.y - WP[j * 3 + 1], doz = _d.z - WP[j * 3 + 2];
      const Lw = clamp(1.0 + 1.2 * Math.hypot(dix, diy, diz), 1.2, 3.2), nW = Math.ceil(Lw / DS);
      for (let m = 1; m <= nW; m++) {
        const cg = Math.cos(Math.PI * 0.5 * m / nW), g = cg * cg, g2 = g * g;
        const ia = j - m, ib = j + m;
        if (ia >= 0) { WP[ia * 3] += dix * g; WP[ia * 3 + 1] += diy * g; WP[ia * 3 + 2] += diz * g; WH[ia * 3] += (w.e.x - WH[ia * 3]) * g2; WH[ia * 3 + 1] += (w.e.y - WH[ia * 3 + 1]) * g2; WH[ia * 3 + 2] += (w.e.z - WH[ia * 3 + 2]) * g2; }
        if (ib < n) { WP[ib * 3] += dox * g; WP[ib * 3 + 1] += doy * g; WP[ib * 3 + 2] += doz * g; WH[ib * 3] += (w.e.x - WH[ib * 3]) * g2; WH[ib * 3 + 1] += (w.e.y - WH[ib * 3 + 1]) * g2; WH[ib * 3 + 2] += (w.e.z - WH[ib * 3 + 2]) * g2; }
      }
    }
    // ---- 根元: フック柱に巻いて結び、発進台へ
    const e = env(), hook = e && e.hookPos ? e.hookPos : null;
    P0.copy(LAYOUT.ramp); P0.y += R * 0.64;
    const rd = LAYOUT.rampDir;
    if (hook) {
      const rp = 0.05 + R * 0.25, turns = 1.0, NL = 20;
      const dx = P0.x - hook.x, dz = P0.z - hook.z, dl = Math.hypot(dx, dz) || 1;
      const thE = Math.atan2(-dx / dl, dz / dl);
      for (let k = 0; k <= NL; k++) {
        const f = k / NL, th = thE - turns * TAU * (1 - f);
        _b.set(Math.cos(th), 0, Math.sin(th));
        _a.set(hook.x + _b.x * rp, hook.y + 0.06 - 0.12 * f, hook.z + _b.z * rp);
        addSrc(_a, _b, 1);
      }
      _c.copy(_a); _d.copy(_b);                                               // 輪の出口と外向き
      _e.set(dx / dl, 0, dz / dl).multiplyScalar(dl * 1.0); _f.copy(rd).multiplyScalar(dl * 0.9);
      for (let k = 1; k <= 7; k++) { const t = k / 8; hermite(_c, _e, P0, _f, t, _a); _b.copy(_d).lerp(UP, smoothstep(0.1, 0.9, t)).normalize(); addSrc(_a, _b, 1); }
    } else {
      for (let k = 3; k >= 1; k--) { _a.copy(P0).addScaledVector(rd, -0.12 * k); addSrc(_a, UP, 1); }
    }
    const iP0 = nsrc; addSrc(P0, UP, 1);
    // ---- スウープ: まっすぐ発進 → 最初のなぞり点へ
    S0.set(WP[0], WP[1], WP[2]);
    if (n >= 3) { const k = Math.min(n - 1, 2); tau0.set(WP[k * 3] - WP[0], WP[k * 3 + 1] - WP[1], WP[k * 3 + 2] - WP[2]); }
    else tau0.copy(surf.d).multiplyScalar(0.95).addScaledVector(UP, -0.3);
    if (tau0.lengthSq() < 1e-6) tau0.copy(surf.d);
    tau0.normalize();
    const nSt = Math.ceil(RAMP_STRAIGHT / DS);
    for (let k = 1; k <= nSt; k++) { _a.copy(P0).addScaledVector(rd, RAMP_STRAIGHT * k / nSt); addSrc(_a, UP, k * RAMP_STRAIGHT / nSt < 1.0 ? 1 : 0); }
    P1.copy(P0).addScaledVector(rd, RAMP_STRAIGHT);
    // 平面図: P1 → なぞり始点へなめらかに回り込む曲線（谷はこの曲線に沿った「縦のカーテン」の上に描く）
    const rh = Math.hypot(rd.x, rd.z) || 1; RH.set(rd.x / rh, 0, rd.z / rh);
    DT.set(S0.x - P1.x, 0, S0.z - P1.z); const Lh = DT.length() || 1; DT.multiplyScalar(1 / Lh);
    E1.set(tau0.x, 0, tau0.z).multiplyScalar(0.6).add(DT); if (E1.dot(DT) < 0.25 * E1.length()) E1.copy(DT); E1.normalize();
    PA.set(P1.x, 0, P1.z); PB.set(S0.x, 0, S0.z); MA.copy(RH).multiplyScalar(Lh * 0.9); MB.copy(E1).multiplyScalar(Lh * 0.6);
    let Lc = 0; _c.copy(PA); plan[0] = 0;
    for (let k = 1; k <= NPL; k++) { hermite(PA, MA, PB, MB, k / NPL, _d); Lc += _d.distanceTo(_c); plan[k] = Lc; _c.copy(_d); }
    const planAt = (sig, pos, dir) => {
      let k = 1; while (k < NPL && plan[k] < sig) k++;
      const t = (k - 1 + clamp((sig - plan[k - 1]) / Math.max(plan[k] - plan[k - 1], 1e-5), 0, 1)) / NPL;
      hermite(PA, MA, PB, MB, t, pos); hermiteD(PA, MA, PB, MB, t, dir); dir.y = 0; if (dir.lengthSq() < 1e-8) dir.copy(DT); dir.normalize();
    };
    // 縦の形: 丸く乗り出す(r1) → 急降下の直線 → 谷底の円弧(Rv) → 駆け上がり
    const th0 = Math.atan2(-rd.y, rh), y1 = P1.y, yB = Math.min(LAYOUT.cloudTop - tune.valleyDepth, S0.y - 1.0) + tune.valleyLift, drop = y1 - yB;
    const r1 = tune.valleyR1, Rv = tune.valleyRb, hS = RAMP_STRAIGHT * rh;
    const runOf = (th) => r1 * (Math.sin(th) - Math.sin(th0)) + Math.max(0, drop - r1 * (Math.cos(th0) - Math.cos(th)) - Rv * (1 - Math.cos(th))) / Math.tan(th) + Rv * Math.sin(th);
    const thMax = 84 * Math.PI / 180, thMin = Math.max(th0 + 0.05, tune.valleyMinAngle * Math.PI / 180);
    const want = Math.min(tune.valleyAt * (Lc + hS) - hS, 0.7 * Lc);
    let thd = thMax;
    if (want >= runOf(thMin)) thd = thMin;
    else if (want > runOf(thMax)) { let lo = thMin, hi = thMax; for (let it = 0; it < 22; it++) { const m = (lo + hi) * 0.5; if (runOf(m) > want) lo = m; else hi = m; } thd = (lo + hi) * 0.5; }
    const sigB = runOf(thd);
    const put = (sig, y, phi, vw) => {                                         // phi=進む向きの仰角
      planAt(sig, _a, FH); _a.y = y;
      _b.copy(UP).multiplyScalar(Math.cos(phi)).addScaledVector(FH, -Math.sin(phi));   // U字の内側（そりが乗る面）
      addSrc(_a, _b, 0, vw);
    };
    {
      const c1s = -r1 * Math.sin(th0), c1y = y1 - r1 * Math.cos(th0);
      const nA = Math.max(2, Math.ceil(r1 * (thd - th0) / DS));
      for (let k = 1; k <= nA; k++) { const th = lerp(th0, thd, k / nA); put(c1s + r1 * Math.sin(th), c1y + r1 * Math.cos(th), -th, smoothstep(0, 1, k / nA) * 0.6); }
      const t1s = c1s + r1 * Math.sin(thd), t1y = c1y + r1 * Math.cos(thd), t2s = sigB - Rv * Math.sin(thd), t2y = yB + Rv * (1 - Math.cos(thd));
      const nL = Math.ceil(Math.hypot(t2s - t1s, t2y - t1y) / DS);
      for (let k = 1; k < nL; k++) { const f = k / nL; put(lerp(t1s, t2s, f), lerp(t1y, t2y, f), -thd, 0.6 + 0.4 * f); }
      // 谷底の円弧は、接線がなぞり始点を指す角度まで回す
      const rise = S0.y - yB; let thc;
      { let lo = 0.02, hi = 80 * Math.PI / 180;
        for (let it = 0; it < 22; it++) { const m = (lo + hi) * 0.5; if (Math.atan2(rise - Rv * (1 - Math.cos(m)), Lc - sigB - Rv * Math.sin(m)) > m) lo = m; else hi = m; }
        thc = (lo + hi) * 0.5; }
      const nB = Math.max(3, Math.ceil(Rv * (thd + thc) / DS));
      for (let k = 0; k <= nB; k++) { const al = lerp(-thd, thc, k / nB); put(sigB + Rv * Math.sin(al), yB + Rv * (1 - Math.cos(al)), al, 1); }
      planAt(sigB, BV, FH); BV.y = yB;
      // 円弧の終わり K → なぞり始点。最後は半径 rho の円弧で「なぞりの向き」へ回り込む（逆向きでも折れない）
      const sK = sigB + Rv * Math.sin(thc); planAt(sK, _h, HD); _h.y = yB + Rv * (1 - Math.cos(thc));
      const K = _h; PA.copy(HD);                                               // PA=K での水平の進行方向
      HD.multiplyScalar(Math.cos(thc)).addScaledVector(UP, Math.sin(thc));     // K での接線
      _e.copy(K).sub(S0); const dK = _e.length(), kt = _e.dot(tau0);
      MB.copy(_e).addScaledVector(tau0, -kt); let km = MB.length();
      if (km < 1e-3) { km = 0; MB.copy(UP).addScaledVector(tau0, -tau0.y); if (MB.lengthSq() < 1e-4) MB.copy(PA).negate(); }
      MB.normalize();                                                          // 円弧の中心の向き（K の側）
      const rho = Math.min(tune.valleyRt, 0.3 * dK), A = rho - km, B = -kt, hyp = Math.hypot(A, B) || 1, b0 = Math.atan2(B, A), dph = Math.acos(clamp(rho / hyp, -1, 1));
      let pha = -1;
      for (const sg of [1, -1]) {
        let ph = (b0 + sg * dph) % TAU; if (ph < -1e-6) ph += TAU; ph = Math.max(ph, 0);
        const px = rho * (1 - Math.cos(ph)) - km, py = -rho * Math.sin(ph) - kt;
        if (px * -Math.sin(ph) + py * Math.cos(ph) > 0 && (pha < 0 || ph < pha)) pha = ph;
      }
      if (pha < 0) pha = 0;
      let nf = 0;
      const pushF = (pp, tt) => { if (nf >= FMAX) return; FPv[nf * 3] = pp.x; FPv[nf * 3 + 1] = pp.y; FPv[nf * 3 + 2] = pp.z; FTv[nf * 3] = tt.x; FTv[nf * 3 + 1] = tt.y; FTv[nf * 3 + 2] = tt.z; nf++; };
      // K → 円弧の入口
      _f.copy(S0).addScaledVector(MB, rho * (1 - Math.cos(pha))).addScaledVector(tau0, -rho * Math.sin(pha));     // 入口
      _d.copy(tau0).multiplyScalar(Math.cos(pha)).addScaledVector(MB, -Math.sin(pha));                             // 入口での向き
      const L2 = _f.distanceTo(K);
      M0.copy(HD).multiplyScalar(L2); M1.copy(_d).multiplyScalar(L2);
      const n2 = clamp(Math.ceil(L2 * 1.2 / DS), 2, 150);
      for (let k = 1; k <= n2; k++) { const t = k / n2; hermite(K, M0, _f, M1, t, _a); hermiteD(K, M0, _f, M1, t, _c).normalize(); pushF(_a, _c); }
      const nR = Math.ceil(rho * pha / DS);
      for (let k = 1; k < nR; k++) {
        const ph = pha * (1 - k / nR);
        _a.copy(S0).addScaledVector(MB, rho * (1 - Math.cos(ph))).addScaledVector(tau0, -rho * Math.sin(ph));
        _c.copy(tau0).multiplyScalar(Math.cos(ph)).addScaledVector(MB, -Math.sin(ph)); pushF(_a, _c);
      }
      // 枠の向き: U字の内側 → 「広い面をカメラへ」へ、接線まわりに少しずつ回す
      E1.set(S0.x - K.x, 0, S0.z - K.z); if (E1.lengthSq() < 1e-6) E1.copy(PA); E1.normalize();
      _g.set(WH[0], WH[1], WH[2]);
      let angPrev = 0;
      for (let k = 0; k < nf; k++) {
        const fr = (k + 1) / (nf + 1);
        _a.set(FPv[k * 3], FPv[k * 3 + 1], FPv[k * 3 + 2]); _c.set(FTv[k * 3], FTv[k * 3 + 1], FTv[k * 3 + 2]);
        FH.copy(PA).lerp(E1, fr).normalize(); _d.crossVectors(UP, FH); _b.crossVectors(_c, _d);
        if (_b.lengthSq() < 1e-4) _b.copy(UP).addScaledVector(_c, -_c.y);
        if (_b.lengthSq() < 1e-4) _b.copy(FH);
        _b.normalize();
        _f.copy(_g).addScaledVector(_c, -_g.dot(_c));                          // 目標（接線に直交させる）
        let ang = 0;
        if (_f.lengthSq() > 1e-4) { _f.normalize(); _e.crossVectors(_b, _f); ang = Math.atan2(_e.dot(_c), _b.dot(_f)); }
        while (ang - angPrev > Math.PI) ang -= TAU; while (ang - angPrev < -Math.PI) ang += TAU;
        if (k === 0) { if (ang > Math.PI) ang -= TAU; if (ang < -Math.PI) ang += TAU; }
        angPrev = ang;
        _b.applyAxisAngle(_c, ang * smoothstep(0.35, 0.98, fr));
        addSrc(_a, _b, 0, 1 - smoothstep(0.0, 0.6, fr));
      }
    }
    const sB = (() => { let best = 1e9, bi = 0; for (let k = 0; k < nsrc; k++) { const d = (SP[k * 3] - BV.x) ** 2 + (SP[k * 3 + 1] - BV.y) ** 2 + (SP[k * 3 + 2] - BV.z) ** 2; if (d < best) { best = d; bi = k; } } return SL[bi]; })();
    const iS0 = nsrc;
    // ---- なぞり線（輪を挟む）
    let wi = 0; const NLOOP = 18;
    for (let j = 0; j < n; j++) {
      while (wi < wraps.length && (!wraps[wi].use || wraps[wi].j < j)) wi++;
      if (wi < wraps.length && wraps[wi].j === j) {
        const w = wraps[wi], A = w.a.pos, rw = w.rw, k0 = wraps.indexOf(w);
        for (let k = 0; k <= NLOOP; k++) {
          const al = TAU * k / NLOOP, ca = Math.cos(al), sa = Math.sin(al);
          _b.copy(w.e).multiplyScalar(ca).addScaledVector(w.t, sa);
          _a.copy(A).addScaledVector(_b, rw).addScaledVector(w.axis, WRAP_PITCH * (k / NLOOP - 0.5));
          addSrc(_a, _b, 2 + k0);
        }
        continue;
      }
      _a.set(WP[j * 3], WP[j * 3 + 1], WP[j * 3 + 2]); _b.set(WH[j * 3], WH[j * 3 + 1], WH[j * 3 + 2]).normalize();
      addSrc(_a, _b, 0);
    }
    const lenNoTail = SL[nsrc - 1];
    // ---- 尾: 終端の向きを保ちつつ上へ反る（ジャンプ台）
    if (final) {
      const o = (nsrc - 1) * 3, o2 = Math.max(nsrc - 4, 0) * 3;
      _c.set(SP[o] - SP[o2], SP[o + 1] - SP[o2 + 1], SP[o + 2] - SP[o2 + 2]).normalize();
      _a.set(SP[o], SP[o + 1], SP[o + 2]); _b.set(SH[o], SH[o + 1], SH[o + 2]);
      const kap = 0.2 + 0.4 * Math.max(0, -_c.y), nT = Math.ceil(TAIL_LEN / DS);
      for (let k = 1; k <= nT; k++) {
        const f = k / nT;
        _c.addScaledVector(UP, kap * DS * (0.5 + 1.2 * f)).normalize();
        _a.addScaledVector(_c, TAIL_LEN / nT);
        _d.copy(_a); sigmaNAt(_d, _e); _b.lerp(_e, 0.2).normalize();
        addSrc(_a, _b, 0);
      }
    }
    // ---- 等間隔の節へ
    const total = SL[nsrc - 1], maxLen = (MAXN - 1) * H;
    const over = total > maxLen;
    const nn = Math.min(MAXN, Math.floor(Math.min(total, maxLen) / H) + 1);
    let k = 0;
    for (let i = 0; i < nn; i++) {
      const d = i * H;
      while (k < nsrc - 2 && SL[k + 1] < d) k++;
      const seg = SL[k + 1] - SL[k], f = seg > 1e-6 ? clamp((d - SL[k]) / seg, 0, 1) : 0, a = k * 3, b = a + 3, o = i * 3;
      X[o] = SP[a] + (SP[b] - SP[a]) * f; X[o + 1] = SP[a + 1] + (SP[b + 1] - SP[a + 1]) * f; X[o + 2] = SP[a + 2] + (SP[b + 2] - SP[a + 2]) * f;
      strand.ups[o] = SH[a] + (SH[b] - SH[a]) * f; strand.ups[o + 1] = SH[a + 1] + (SH[b + 1] - SH[a + 1]) * f; strand.ups[o + 2] = SH[a + 2] + (SH[b + 2] - SH[a + 2]) * f;
      flag[i] = f < 0.5 ? SF[k] : SF[k + 1]; val[i] = SV[k] + (SV[k + 1] - SV[k]) * f;
    }
    count = nn; leadLen = SL[iP0]; swoopLen = SL[iS0] - SL[iP0];
    valley.pos.copy(BV); valley.s = sB - SL[iP0];
    hasTail = final; tailBegin = (final ? Math.min(lenNoTail, (nn - 1) * H - 0.5) : (nn - 1) * H) - leadLen;
    return { over, total, lenNoTail };
  }
  // ワールド座標 → Σ の法線（その u での）
  function sigmaNAt(p, out) { const ox = p.x - surf.Q.x, oz = p.z - surf.Q.z; return sigmaN(clamp(ox * surf.d.x + oz * surf.d.z, surf.uMin - 8, surf.uMax + 12), out); }

  // ---------------------------------------------------------------- 確定: 物理の準備
  function finalizePhysics() {
    const n = count;
    for (let i = 0; i < n; i++) {
      const a = Math.max(i - 1, 0) * 3, b = Math.min(i + 1, n - 1) * 3, o = i * 3;
      let tx = X[b] - X[a], tyy = X[b + 1] - X[a + 1], tz = X[b + 2] - X[a + 2]; const tl = Math.hypot(tx, tyy, tz) || 1; tx /= tl; tyy /= tl; tz /= tl;
      Tn[o] = tx; Tn[o + 1] = tyy; Tn[o + 2] = tz;
      gdir[o] = tx * tyy; gdir[o + 1] = -1 + tyy * tyy; gdir[o + 2] = tz * tyy;         // 重力の横成分（接線方向は除く）
      q[o] = q[o + 1] = q[o + 2] = 0; v[o] = v[o + 1] = v[o + 2] = 0; pinOff[o] = pinOff[o + 1] = pinOff[o + 2] = 0;
      wgt[i] = 0;
      const tb = (tailBegin + leadLen) / H, k = smoothstep(tb - 10, tb + 8, i);
      kf[i] = lerp(1, tune.tailK, k) * lerp(1, tune.valleyK, val[i]); wfac[i] = lerp(1, tune.tailW, k) * lerp(1, tune.valleyW, val[i]);
      // そりが乗る側（世界の上側。垂直な所ではカメラ側へ回る）
      const ty6 = Math.pow(tyy * tyy, 3);
      sigmaNAt(_a.set(X[o], X[o + 1], X[o + 2]), _b);
      _c.set(-tx * tyy, 1 - tyy * tyy, -tz * tyy);
      const dn = _b.x * tx + _b.y * tyy + _b.z * tz; _b.x -= tx * dn; _b.y -= tyy * dn; _b.z -= tz * dn;
      _c.addScaledVector(_b, 0.9 * ty6);
      if (_c.lengthSq() < 1e-6 && i > 0) _c.set(sup[o - 3], sup[o - 2], sup[o - 1]);
      _c.normalize();
      if (val[i] > 0.001) {                                                    // 谷ではU字の内側が上
        _d.set(strand.ups[o], strand.ups[o + 1], strand.ups[o + 2]); const dh = _d.x * tx + _d.y * tyy + _d.z * tz; _d.x -= tx * dh; _d.y -= tyy * dh; _d.z -= tz * dh;
        if (_d.lengthSq() > 1e-6) _c.lerp(_d.normalize(), val[i]).normalize();
      }
      sup[o] = _c.x; sup[o + 1] = _c.y; sup[o + 2] = _c.z;
    }
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 1; i < n - 1; i++) { const o = i * 3; acc[o] = sup[o - 3] + 2 * sup[o] + sup[o + 3]; acc[o + 1] = sup[o - 2] + 2 * sup[o + 1] + sup[o + 4]; acc[o + 2] = sup[o - 1] + 2 * sup[o + 2] + sup[o + 5]; }
      for (let i = 1; i < n - 1; i++) {
        const o = i * 3; let x = acc[o], y = acc[o + 1], z = acc[o + 2];
        const d = x * Tn[o] + y * Tn[o + 1] + z * Tn[o + 2]; x -= Tn[o] * d; y -= Tn[o + 1] * d; z -= Tn[o + 2] * d;
        const l = Math.hypot(x, y, z); if (l > 1e-5) { sup[o] = x / l; sup[o + 1] = y / l; sup[o + 2] = z / l; }
      }
    }
    refreshPins(); buildRide();
  }
  const ribbons = [];
  const pins = [];
  let tailStart = 0;
  function refreshPins() {
    const n = count; pins.length = 0;
    for (let i = 0; i < n; i++) pinned[i] = flag[i] ? 1 : 0;
    pins.push({ s: 0, pos: P0.clone(), kind: 'hook', node: Math.round(leadLen / H) });
    wraps.forEach((w, k) => {
      let a = -1, b = -1; for (let i = 0; i < n; i++) if (flag[i] === 2 + k) { if (a < 0) a = i; b = i; }
      if (a < 0) { w.node = -1; return; }
      for (let i = Math.max(0, a - 2); i <= Math.min(n - 1, b + 2); i++) pinned[i] = 1;
      w.node = (a + b) >> 1;
      pins.push({ s: w.node * H - leadLen, pos: w.a.pos.clone(), kind: w.a.kind || 'branch', id: w.a.id, anchor: w.a, node: w.node });
    });
    for (const r of ribbons) { if (r.fixed) continue; pinned[r.node] = 2; pins.push({ s: r.s, pos: new V3(X[r.node * 3], X[r.node * 3 + 1], X[r.node * 3 + 2]), kind: 'ribbon', node: r.node, ribbon: r }); }
    pins.sort((a, b) => a.s - b.s);
    tailStart = pins.length ? pins[pins.length - 1].s : 0;
    solveStatic();
  }
  // 自重だけの静的なたるみ（3重対角を直接解く）。sample().sag に使う
  const tA = new Float32Array(MAXN), tB = new Float32Array(MAXN), tD = new Float32Array(MAXN);
  function solveStatic() {
    const n = count; if (n < 3) return;
    const Tq = tune.c * tune.c / (H * H), w2 = tune.w0 * tune.w0;
    for (let i = 0; i < n; i++) {
      if (pinned[i]) { tB[i] = 1; tA[i] = 0; tD[i] = 0; continue; }
      const m = Math.sqrt(Math.max(0, 1 - Tn[i * 3 + 1] * Tn[i * 3 + 1]));
      tB[i] = (i === n - 1 ? Tq : 2 * Tq) + w2 * kf[i]; tA[i] = -Tq; tD[i] = tune.g * wfac[i] * m;
    }
    // 前進消去（上下の係数はどちらも -Tq。ピン行は切り離す）
    const cp = sagS; let prevC = 0, prevD = 0;
    for (let i = 0; i < n; i++) {
      const sub = i > 0 && !pinned[i] ? tA[i] : 0, sup_ = i < n - 1 && !pinned[i] ? -Tq : 0;
      const den = tB[i] - sub * prevC;
      prevC = sup_ / den; prevD = (tD[i] - sub * prevD) / den;
      tA[i] = prevC; cp[i] = prevD;
    }
    for (let i = n - 2; i >= 0; i--) cp[i] -= tA[i] * cp[i + 1];
  }

  // ---------------------------------------------------------------- 物理（弾性床の上の減衰弦）
  function physics(dt) {
    const n = count; if (n < 3) return;
    dt = Math.min(dt, 0.06);
    const sub = clamp(Math.ceil(dt / 0.004), 1, 16), h = dt / sub;
    const c2 = tune.c * tune.c / (H * H), w2 = tune.w0 * tune.w0, dmp = 2 * tune.zeta * tune.w0, vis = tune.visc / (H * H);
    const wl = G.wind ? Math.hypot(G.wind.x, G.wind.y, G.wind.z) : 0, tNow = G.time;
    // 荷重（ガウス分布で数節に配る）
    let li = -1, lN = 0, lA = 0;
    if (load.on) {
      li = rideNode(clamp((load.s + leadLen) / H, 0, n - 1.0001)); const sg = tune.loadSigma / H; let sum = 0;
      const i0 = Math.max(0, Math.floor(li - sg * 3)), i1 = Math.min(n - 1, Math.ceil(li + sg * 3));
      for (let i = i0; i <= i1; i++) { const d = (i - li) / sg; sum += Math.exp(-0.5 * d * d); }
      const vr = Math.min(Math.abs(load.v) / tune.c, 0.98), comp = lerp(1, Math.sqrt(Math.max(0.12, 1 - vr * vr)), tune.speedComp);   // 速さによる沈みの増幅を打ち消す
      const vl = val[clamp(Math.round(li), 0, n - 1)];
      lN = sg; lA = sum > 1e-6 ? load.W * lerp(comp, tune.valleyLoad, vl) / (tune.rho * H * sum) : 0;
    }
    for (let st = 0; st < sub; st++) {
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        if (pinned[i]) { acc[o] = acc[o + 1] = acc[o + 2] = 0; continue; }
        const a = i > 0 ? o - 3 : o, b = i < n - 1 ? o + 3 : o;
        const w = wgt[i] * wfac[i] * tune.g, kk = w2 * kf[i];
        let ax = c2 * (q[a] + q[b] - 2 * q[o]) - kk * q[o] - dmp * v[o] + vis * (v[a] + v[b] - 2 * v[o]) + gdir[o] * w;
        let ay = c2 * (q[a + 1] + q[b + 1] - 2 * q[o + 1]) - kk * q[o + 1] - dmp * v[o + 1] + vis * (v[a + 1] + v[b + 1] - 2 * v[o + 1]) + gdir[o + 1] * w;
        let az = c2 * (q[a + 2] + q[b + 2] - 2 * q[o + 2]) - kk * q[o + 2] - dmp * v[o + 2] + vis * (v[a + 2] + v[b + 2] - 2 * v[o + 2]) + gdir[o + 2] * w;
        if (li >= 0) { const d = (i - li) / lN; if (d > -3.2 && d < 3.2) { const gq = Math.exp(-0.5 * d * d) * lA; ax += gdir[o] * gq; ay += gdir[o + 1] * gq; az += gdir[o + 2] * gq; } }
        // 風: 面の法線方向へゆっくり押す（区間ごとに位相が違う）
        const gust = (noise1(tNow * 0.45 + i * 0.021) * 0.7 + noise1(tNow * 1.3 - i * 0.07) * 0.3) * wl * tune.wind * wgt[i];
        ax += strand.ups[o] * gust; ay += strand.ups[o + 1] * gust * 0.4 + noise1(tNow * 0.8 + i * 0.05 + 9) * 0.25 * wl * tune.wind * wgt[i]; az += strand.ups[o + 2] * gust;
        acc[o] = ax; acc[o + 1] = ay; acc[o + 2] = az;
      }
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        if (pinned[i]) { q[o] = pinOff[o]; q[o + 1] = pinOff[o + 1]; q[o + 2] = pinOff[o + 2]; v[o] = v[o + 1] = v[o + 2] = 0; continue; }
        let vx = v[o] + acc[o] * h, vy = v[o + 1] + acc[o + 1] * h, vz = v[o + 2] + acc[o + 2] * h;
        const d = vx * Tn[o] + vy * Tn[o + 1] + vz * Tn[o + 2]; vx -= Tn[o] * d; vy -= Tn[o + 1] * d; vz -= Tn[o + 2] * d;   // 横波だけ
        if (!(vx * vx + vy * vy + vz * vz < 2500)) { vx = vy = vz = 0; }
        v[o] = vx; v[o + 1] = vy; v[o + 2] = vz;
        let qx = q[o] + vx * h, qy = q[o + 1] + vy * h, qz = q[o + 2] + vz * h;
        const ql = qx * qx + qy * qy + qz * qz;
        if (!(ql < 25)) { const s = ql > 0 ? 5 / Math.sqrt(ql) : 0; qx *= s; qy *= s; qz *= s; if (!(ql > 0)) { qx = qy = qz = 0; } }
        q[o] = qx; q[o + 1] = qy; q[o + 2] = qz;
      }
    }
  }

  // ---------------------------------------------------------------- リボン（立体の蝶結び）
  const ribbonMesh = makeRibbonMesh();
  group.add(ribbonMesh);
  function makeRibbonMesh() {
    const pos = [], tail = [], idx = [];
    const NS = 8;
    // 中心線に沿って薄い楕円断面を掃く。pts: [{p, n(厚み方向), b(幅方向), w, t(たれ 0..1)}]
    function sweep(pts, th, closed) {
      const base = pos.length / 3, m = pts.length;
      for (let i = 0; i < m; i++) {
        const P = pts[i];
        for (let k = 0; k < NS; k++) {
          const a = k / NS * TAU, cw = Math.cos(a) * P.w * 0.5, sn_ = Math.sin(a) * th * 0.5;
          pos.push(P.p.x + P.b.x * cw + P.n.x * sn_, P.p.y + P.b.y * cw + P.n.y * sn_, P.p.z + P.b.z * cw + P.n.z * sn_);
          tail.push(P.t || 0);
        }
      }
      const segs = closed ? m : m - 1;
      for (let i = 0; i < segs; i++) for (let k = 0; k < NS; k++) {
        const i2 = (i + 1) % m, a = base + i * NS + k, b = base + i * NS + (k + 1) % NS, c = base + i2 * NS + k, d = base + i2 * NS + (k + 1) % NS;
        idx.push(a, c, b, b, c, d);
      }
    }
    const R0 = 0.15, az = 0.64 * R0, ay = 1.0 * R0, zK = az + 0.03;   // 半径0.15mの形で作り、行列で拡大する
    // 輪っか（左右）
    for (const sx of [1, -1]) {
      const pts = [], NP = 28, L = 0.21, D = 0.046;
      for (let i = 0; i <= NP; i++) {
        const ph = TAU * i / NP, x = L * (1 - Math.cos(ph)) * 0.5, z = D * Math.sin(ph);
        const nx = (x - L * 0.5) / (L * L * 0.25), nz = z / (D * D);
        const nn = new V3(nx * sx, 0, nz).normalize();
        const flare = Math.pow(Math.max(0, Math.sin(ph * 0.5)), 0.8);
        pts.push({ p: new V3(sx * x, 0.035 * flare, zK + z + 0.02 * flare), n: nn, b: new V3(0.12 * sx * flare, 1, 0).normalize(), w: lerp(0.05, 0.135, flare) });
      }
      sweep(pts, 0.012, false);
    }
    // たれ（左右）
    for (const sx of [1, -1]) {
      const pts = [], NP = 13;
      for (let i = 0; i <= NP; i++) {
        const t = i / NP, x = sx * (0.012 + 0.06 * t + 0.07 * t * t), y = -0.02 - 0.31 * t, z = zK - 0.008 + 0.03 * Math.sin(t * 3.0) * (1 - t);
        const tx = sx * (0.06 + 0.14 * t), ty_ = -0.31, tl = Math.hypot(tx, ty_);
        const tw = 0.55 * t * sx, bx = -ty_ / tl, by = tx / tl;
        const b = new V3(bx * Math.cos(tw), by * Math.cos(tw), Math.sin(tw)), nn = new V3(-bx * Math.sin(tw), -by * Math.sin(tw), Math.cos(tw));
        pts.push({ p: new V3(x, y, z), n: nn, b, w: 0.08 * (1 - 0.12 * t) * (i === NP ? 0.55 : 1), t });
      }
      sweep(pts, 0.01, false);
    }
    // 三つ編みを締める帯
    const bandA = pos.length / 3; let bandB = bandA;
    {
      const pts = [], NP = 40;
      for (let i = 0; i < NP; i++) {
        const be = TAU * i / NP, y = ay * Math.cos(be), z = az * Math.sin(be);
        pts.push({ p: new V3(0, y, z), n: new V3(0, y / (ay * ay), z / (az * az)).normalize(), b: new V3(1, 0, 0), w: 0.066 });
      }
      sweep(pts, 0.012, true); bandB = pos.length / 3;
    }
    // 結び目
    {
      const base = pos.length / 3, NU = 12, NV = 8;
      for (let j = 0; j <= NV; j++) for (let i = 0; i < NU; i++) {
        const th = Math.PI * j / NV, ph = TAU * i / NU;
        pos.push(0.036 * Math.sin(th) * Math.cos(ph), 0.047 * Math.cos(th), zK + 0.006 + 0.032 * Math.sin(th) * Math.sin(ph)); tail.push(0);
      }
      for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = base + j * NU + i, b = base + j * NU + (i + 1) % NU, c = a + NU, d = b + NU; idx.push(a, b, c, b, d, c); }
    }
    // 蝶結び（輪・たれ・結び目）は帯より大きく: 遠くからでもリボンと分かるように
    { const BK = 1.75; for (let v = 0; v < pos.length / 3; v++) { if (v >= bandA && v < bandB) continue; pos[v * 3] *= BK; pos[v * 3 + 1] *= BK; pos[v * 3 + 2] = zK + (pos[v * 3 + 2] - zK) * BK; } }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aTail', new THREE.Float32BufferAttribute(tail, 1));
    geo.setIndex(idx); geo.computeVertexNormals();
    const mat = patchStd(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(0.85, 0.85, 0.85), side: THREE.DoubleSide }), {
      vertPars: 'attribute float aTail;',
      vertPos: /* glsl */`
        #ifdef USE_INSTANCING
        if (aTail > 0.0) {
          mat3 im = mat3(instanceMatrix); float isc = 1.0/(length(im[0]) + 1e-5);
          float ph = dot(instanceMatrix[3].xyz, vec3(1.3, 0.7, 2.1)); float t = aTail;
          vec3 down = (vec3(0.0, -1.0, 0.0)*im)*isc; vec3 wl = (uWind*im)*isc;
          transformed += (down - vec3(0.0, -1.0, 0.0))*0.2*t*t;
          transformed += wl*0.04*t*t*(0.7 + 0.5*sin(uTime*2.3 + ph));
          transformed.z += sin(uTime*7.0 + ph + t*6.0)*0.024*t;
          transformed.x += sin(uTime*5.1 + ph*1.7 + t*4.0)*0.017*t;
        }
        #endif`,
    });
    const m = new THREE.InstancedMesh(geo, mat, RIBBON_MAX + 2);
    m.count = 0; m.frustumCulled = false; m.name = 'course.ribbons'; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.userData.tris = idx.length / 3;
    return m;
  }
  const _mx = new THREE.Matrix4(), _col = new THREE.Color();
  // ---------------------------------------------------------------- そりの通り道
  // 枝に巻いた輪はそりでは回らず、結び目の上をなめらかに越える。輪の長さのぶんは前後 RIDE_WIN でゆっくり吸収する
  const junc = [], JB = 7, _ra = new V3(), _rb = new V3(), _rt = new V3();
  function buildRide() {
    junc.length = 0;
    wraps.forEach((w, k) => {
      let a = -1, b = -1; for (let i = 0; i < count; i++) if (flag[i] === 2 + k) { if (a < 0) a = i; b = i; }
      if (a < 4 || b - a < 3 || b > count - 5) return;
      junc.push({ a, b, L: b - a, c: (a + b) * 0.5, x0: 0, x1: 0, J: 0 });
    });
    junc.sort((p, q_) => p.a - q_.a);
    const Wn = RIDE_WIN / H, i0 = leadLen / H + 4, i1 = count - 4; let off = 0;
    for (const j of junc) {
      j.x0 = Math.max(j.c - Wn - j.L * 0.5, i0); j.x1 = Math.min(j.c + Wn + j.L * 0.5, i1);
      if (j.x1 - j.x0 < 2.6 * j.L) { j.x0 = Math.max(0, j.x1 - 2.6 * j.L); j.x1 = Math.min(count - 1, j.x0 + 2.6 * j.L); }
      j.J = j.a - off; off += j.L;
    }
  }
  const rideR = (x) => { let r = x; for (const j of junc) r -= j.L * smoothstep(j.x0, j.x1, x); return r; };
  // 通り道の座標 r での位置。戻り値は節の値（たるみ・速度など）を引く節番号
  function rideAt(r, P) {
    let off = 0, jn = null;
    for (const j of junc) { if (r > j.J + JB) off += j.L; else { if (r > j.J - JB) jn = j; break; } }
    if (!jn) { frameAtNode(r + off, P, _rt, null); return r + off; }
    const t = r - jn.J, w = smoothstep(-JB, JB, t), nd = strand.nodes;
    if (t <= 0) frameAtNode(jn.a + t, _ra, _rt, null);
    else { const a = jn.a * 3, a0 = (jn.a - 3) * 3; _rt.set(nd[a] - nd[a0], nd[a + 1] - nd[a0 + 1], nd[a + 2] - nd[a0 + 2]).normalize(); _ra.set(nd[a], nd[a + 1], nd[a + 2]).addScaledVector(_rt, t * H); }
    if (t >= 0) frameAtNode(jn.b + t, _rb, _rt, null);
    else { const b = jn.b * 3, b1 = (jn.b + 3) * 3; _rt.set(nd[b1] - nd[b], nd[b1 + 1] - nd[b + 1], nd[b1 + 2] - nd[b + 2]).normalize(); _rb.set(nd[b], nd[b + 1], nd[b + 2]).addScaledVector(_rt, t * H); }
    P.copy(_ra).lerp(_rb, w);
    return w < 0.5 ? Math.min(jn.a + t, jn.a) : Math.max(jn.b + t, jn.b);
  }
  const rideNode = (x) => (junc.length ? rideAt(rideR(x), _ra) : x);
  // 結び目の近くは通り道をならす（輪の出入りの横ずれを拾わず、結び目の真ん中を越える）
  const _rc = new V3(), _rd = new V3(), SM_TAP = 4, SM0 = 10, SM1 = 28;
  function nearJunc(r, d0, d1) { let g = 0; for (const j of junc) { const d = Math.abs(r - j.J); if (d < d1) g = Math.max(g, 1 - smoothstep(d0, d1, d)); } return g; }
  function ridePos(r, P) {
    const xi = rideAt(r, P), g = nearJunc(r, SM0, SM1);
    if (g > 0) {
      _rd.copy(P).multiplyScalar(6);
      rideAt(r - SM_TAP, _rc); _rd.addScaledVector(_rc, 4); rideAt(r + SM_TAP, _rc); _rd.addScaledVector(_rc, 4);
      rideAt(r - 2 * SM_TAP, _rc); _rd.add(_rc); rideAt(r + 2 * SM_TAP, _rc); _rd.add(_rc);
      P.lerp(_rd.multiplyScalar(1 / 16), g);
    }
    return xi;
  }
  // 節(小数)での位置と枠（変形後）
  function frameAtNode(x, P, T, N) {
    const n = count, nd = strand.nodes; x = clamp(x, 0, n - 1.0001); const i = Math.floor(x), f = x - i;
    const i0 = Math.max(i - 1, 0) * 3, i1 = i * 3, i2 = Math.min(i + 1, n - 1) * 3, i3 = Math.min(i + 2, n - 1) * 3, f2 = f * f, f3 = f2 * f;
    for (let k = 0; k < 3; k++) {
      const p0 = nd[i0 + k], p1 = nd[i1 + k], p2 = nd[i2 + k], p3 = nd[i3 + k];
      const b = p2 - p0, c = 2 * p0 - 5 * p1 + 4 * p2 - p3, d = -p0 + 3 * p1 - 3 * p2 + p3;
      P.setComponent(k, 0.5 * (2 * p1 + b * f + c * f2 + d * f3)); T.setComponent(k, 0.5 * (b + 2 * c * f + 3 * d * f2));
    }
    if (T.lengthSq() < 1e-10) T.set(1, 0, 0);
    T.normalize();
    if (N) { N.set(lerp(strand.ups[i1], strand.ups[i2], f), lerp(strand.ups[i1 + 1], strand.ups[i2 + 1], f), lerp(strand.ups[i1 + 2], strand.ups[i2 + 2], f)); N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-8) N.set(0, 1, 0).addScaledVector(T, -T.y); N.normalize(); }
    return i;
  }
  function updateRibbons(dt) {
    let k = 0; const vis = state === 'ready' || state === 'braiding' || state === 'dissolving';
    for (const r of ribbons) {
      r.age += dt;
      let sc = r.age < 0.3 ? (1 + 2.2 * Math.pow(r.age / 0.3 - 1, 3) + 1.2 * Math.pow(r.age / 0.3 - 1, 2)) : 1;   // ぽんと弾んで現れる
      const nodeX = (r.s + leadLen) / H;
      if (state === 'braiding' && nodeX > weaveN - 6) sc = 0;
      if (state === 'dissolving') sc *= clamp((nodeX - strand.start) / 6, 0, 1);
      if (!vis || sc <= 0.001) continue;
      frameAtNode(nodeX, _a, _b, _c);
      _d.crossVectors(_c, _b);                                   // 面内の横（=上か下）
      const sg = _d.y >= 0 ? 1 : -1;
      _d.multiplyScalar(sg); _e.copy(_b).multiplyScalar(sg);
      const s = sc * (r.fixed ? 0.82 : 1) * rsAt(nodeX) * (R / 0.15);
      _mx.set(_e.x * s, _d.x * s, _c.x * s, _a.x, _e.y * s, _d.y * s, _c.y * s, _a.y, _e.z * s, _d.z * s, _c.z * s, _a.z, 0, 0, 0, 1);
      ribbonMesh.setMatrixAt(k, _mx); ribbonMesh.setColorAt(k, r.color); k++;
      // 留めた直後の「きゅっ」: ピンの位置がなぞった線へ引き戻され、小さく震える
      if (!r.fixed && pinned[r.node] === 2) {
        const o = r.node * 3, e = Math.exp(-r.age * 9) * (Math.cos(r.age * 19) + 0.45 * Math.sin(r.age * 19));
        pinOff[o] = r.q0.x * e; pinOff[o + 1] = r.q0.y * e; pinOff[o + 2] = r.q0.z * e;
      }
    }
    ribbonMesh.count = k;
    if (k) { ribbonMesh.instanceMatrix.needsUpdate = true; if (ribbonMesh.instanceColor) ribbonMesh.instanceColor.needsUpdate = true; }
  }
  // シェーダーと同じ太さの倍率（リボンの大きさ合わせ）
  function rsAt(x) {
    const P = strand.params, n = count;
    let rs = lerp(P.rootScale, 1, smoothstep(0, P.rootLen / H + 1e-4, x));
    rs *= 1 - 0.7 * smoothstep(n - 1 - P.endTaper / H * 0.7, n - 1, x);
    return rs;
  }

  // ---------------------------------------------------------------- 状態の切り替え
  function reset() {
    state = 'none'; stateTime = 0; count = 0; sn = 0; growM = 0; weaveN = 0; strokeLen = 0; full = false; dirty = false;
    wraps = []; track = []; junc.length = 0; ribbons.length = 0; pins.length = 0; tailStart = 0; load.on = false; hasTail = false;
    strand.count = 0; strand.grow = 0; strand.weave = 0; strand.start = 0;
    ribbonMesh.count = 0;
    api.state = state; api.length = 0; api.tailStart = 0; api.tailBegin = 0; api.full = false;
  }
  function burstAlong(step, cnt, o) {
    const sp = sparkles(); if (!sp || count < 2) return;
    const a = Math.max(0, Math.floor(strand.start)), b = Math.min(count - 1, Math.floor(strand.grow));
    for (let i = a; i <= b; i += step) { _a.set(strand.nodes[i * 3], strand.nodes[i * 3 + 1], strand.nodes[i * 3 + 2]); sp.burst(_a, cnt, o); }
  }
  const GOLD = 0xffc94d, PINKS = 0xff9ac8;
  function collectAnchors() {
    const out = [], e = env(), f = fx();
    if (e && e.anchors) for (const a of e.anchors) out.push(a);
    if (f && f.stars && f.stars.anchors) { try { for (const a of f.stars.anchors()) out.push(a); } catch (err) { /* 無くても動く */ } }
    return out;
  }
  function lockWrap(t) {
    t.locked = true;
    const a = t.a, axis = new V3();
    if (a.dir && a.kind !== 'star') axis.copy(a.dir).normalize(); else sigmaNAt(a.pos, axis);
    if (axis.dot(surf.n) < 0) axis.negate();
    const rw = (a.r != null ? a.r : 0.1) + R * 0.64 + 0.03;
    wraps.push({ j: t.j, a, axis, rw, e: new V3(), t: new V3(), fired: false, node: -1, use: true });
    wraps.sort((p, q_) => p.j - q_.j);
    // 巻き付き同士が近すぎる時は後のものを捨てる
    for (let k = wraps.length - 1; k > 0; k--) if (wraps[k].j - wraps[k - 1].j < 14) wraps.splice(k, 1);
  }
  function trackPoint(j) {
    surf.point(su[j], sy[j], _a);
    for (const t of track) { if (t.locked) continue; const d = _a.distanceTo(t.a.pos); if (d < t.d) { t.d = d; t.j = j; } }
  }
  function checkLocks(final) {
    for (const t of track) {
      if (t.locked || t.j < 0 || t.d >= (t.a.radius || 1.8)) continue;
      if (final || (sn - 1 - t.j) * DS >= 1.5) lockWrap(t);
    }
  }
  function publish() {
    api.state = state; api.length = Math.max(0, (count - 1) * H - leadLen); api.tailStart = tailStart; api.tailBegin = tailBegin; api.full = full;
    api.leadLen = leadLen; api.swoopLen = swoopLen; api.count = count;
  }

  const api = {
    group, strand, tune, state: 'none',
    ribbons, pins, length: 0, tailStart: 0, tailBegin: 0, tailLen: TAIL_LEN, radius: R, full: false,
    leadLen: 0, swoopLen: 0, count: 0, strokeTip, valley,
    onWrap: null, onBraided: null,

    // ---- なぞり
    beginStroke(u, y) {
      if (!Number.isFinite(u) || !Number.isFinite(y)) return;
      if (state !== 'none') { burstAlong(9, 5, { color: GOLD, color2: PINKS, mixColors: true, speed: 1.6, life: 0.9, size: 0.035, gravity: 0.5, drag: 1.5, glow: 3 }); }
      reset();
      u = clamp(u, surf.uMin, surf.uMax); y = clamp(y, surf.yMin, surf.yMax);
      su[0] = u; sy[0] = y; sn = 1; tipU = u; tipY = y;
      anchors = collectAnchors(); track = anchors.map((a) => ({ a, d: 1e9, j: -1, locked: false }));
      trackPoint(0);
      state = 'drawing'; stateTime = 0; dirty = true;
      strand.params.rootLen = 1; strand.params.rootScale = 0.36;
      surf.point(u, y, strokeTip);
      buildPath(false, sn); for (let i = 0; i < count * 3; i++) strand.nodes[i] = X[i];
      strand.params.rootLen = leadLen;
      strand.count = count; strand.commit(0, true);
      publish();
    },
    addStrokePoint(u, y) {
      if (state !== 'drawing' || !Number.isFinite(u) || !Number.isFinite(y)) return;
      u = clamp(u, surf.uMin, surf.uMax); y = clamp(y, surf.yMin, surf.yMax);
      if (full) return;
      tipU = u; tipY = y; dirty = true;
      let lu = su[sn - 1], ly = sy[sn - 1], d = Math.hypot(u - lu, y - ly);
      while (d >= DS && sn < SMAX) {
        const f = DS / d; lu += (u - lu) * f; ly += (y - ly) * f;
        su[sn] = lu; sy[sn] = ly; sn++; strokeLen += DS; d -= DS;
        trackPoint(sn - 1);
      }
      if (sn >= SMAX) full = true;
      checkLocks(false);
    },
    // 離した。短すぎたら false（タップ扱い。伸びかけの髪は消える）
    endStroke() {
      if (state !== 'drawing') return false;
      const len = strokeLen + Math.hypot(tipU - su[sn - 1], tipY - sy[sn - 1]);
      if (len < MIN_STROKE) { reset(); publish(); return false; }
      if (sn < SMAX && Math.hypot(tipU - su[sn - 1], tipY - sy[sn - 1]) > 0.08) { su[sn] = tipU; sy[sn] = tipY; sn++; trackPoint(sn - 1); }
      // 逆向きに描かれたら、塔に近い端を始点にする
      let reversed = false;
      if (su[sn - 1] < su[0] - 1.0) {
        reversed = true;
        for (let a = 0, b = sn - 1; a < b; a++, b--) { let t = su[a]; su[a] = su[b]; su[b] = t; t = sy[a]; sy[a] = sy[b]; sy[b] = t; }
        for (const t of track) if (t.j >= 0) t.j = sn - 1 - t.j;
        for (const w of wraps) w.j = sn - 1 - w.j;
        wraps.sort((p, q_) => p.j - q_.j);
      }
      tipU = su[sn - 1]; tipY = sy[sn - 1];
      checkLocks(true);
      let nUse = sn, res = buildPath(true, nUse);
      while (res.over && nUse > 12) { nUse -= 6; res = buildPath(true, nUse); }
      finalizePhysics();
      for (let i = 0; i < count * 3; i++) strand.nodes[i] = X[i];
      strand.count = count;
      if (reversed) { burstAlong(9, 4, { color: GOLD, speed: 1.4, life: 0.7, size: 0.03, gravity: 0.3, drag: 2, glow: 3 }); growM = 0; }
      strand.params.rootLen = leadLen; strand.params.rootScale = 0.36;
      strand.params.gradLen = Math.max(18, (count - 1) * H);
      state = 'braiding'; stateTime = 0; braidT = 0;
      braidDur = clamp(((count - 1) * H) / 13, tune.braidTime[0], tune.braidTime[1]);
      weaveN = leadLen / H + strand.params.weaveLen / H + 1;
      // 終端の飾りリボン（留めはしない）
      ribbons.length = 0;
      ribbons.push({ s: (count - 1) * H - leadLen - strand.params.endTaper * 1.05, node: 0, color: new THREE.Color('#ff4f8f'), age: 0, fixed: true, q0: new V3() });
      strand.commit(0, true);
      publish();
      return true;
    },
    // キラキラにほどけて消える
    clear(immediate = false) {
      if (state === 'none') return;
      if (immediate || state === 'drawing') {
        burstAlong(8, 5, { color: GOLD, color2: PINKS, mixColors: true, speed: 1.8, life: 1.0, size: 0.035, gravity: 0.5, drag: 1.5, glow: 3 });
        reset(); publish(); return;
      }
      state = 'dissolving'; stateTime = 0; dissolveT = 0; load.on = false; publish();
    },

    // ---- タップ: レイに最も近い三つ編み上の点
    pick(ro, rd) {
      if (count < 2 || (state !== 'ready' && state !== 'braiding')) return null;
      const nd = strand.nodes, i0 = Math.ceil(leadLen / H), i1 = Math.min(count - 1, Math.floor(strand.grow));
      let best = null, bestK = 1e9;
      for (let i = i0; i <= i1; i++) {
        const o = i * 3, px = nd[o] - ro.x, py = nd[o + 1] - ro.y, pz = nd[o + 2] - ro.z;
        const t = px * rd.x + py * rd.y + pz * rd.z; if (t < 0.3) continue;
        const dx = px - rd.x * t, dy = py - rd.y * t, dz = pz - rd.z * t, d = Math.hypot(dx, dy, dz);
        const tol = Math.max(R * 1.8, t * 0.042), k = d / tol;                 // 指1本ぶんの角度
        if (k < 1 && k < bestK) { bestK = k; best = { s: i * H - leadLen, dist: d, pos: new V3(nd[o], nd[o + 1], nd[o + 2]), t }; }
      }
      return best;
    },
    // ---- リボンで留める（=ピン）
    addRibbon(s) {
      if (state !== 'ready' || count < 8) return null;
      const sMax = Math.max(1.2, tailBegin - 0.6);
      s = clamp(s, 1.2, sMax);
      let r = null;
      for (const c of ribbons) if (!c.fixed && Math.abs(c.s - s) < 1.2) { r = c; break; }
      const user = ribbons.filter((c) => !c.fixed);
      if (!r && user.length >= RIBBON_MAX) r = user.reduce((a, b) => (a.born < b.born ? a : b));
      let node = clamp(Math.round((s + leadLen) / H), 2, count - 3);
      // 枝の巻き付きや根元の上には重ねない
      if (pinned[node] === 1) { let a = node, b = node; while (a > 2 && pinned[a] === 1) a--; while (b < count - 3 && pinned[b] === 1) b++; node = (node - a <= b - node && a > 2) ? a : b; }
      if (r) { pinned[r.node] = 0; pinOff[r.node * 3] = pinOff[r.node * 3 + 1] = pinOff[r.node * 3 + 2] = 0; }
      else { r = { color: new THREE.Color(RIBBON_COLORS[api._ribbonSeq % RIBBON_COLORS.length]), fixed: false, q0: new V3() }; api._ribbonSeq++; ribbons.push(r); }
      r.s = node * H - leadLen; r.node = node; r.age = 0; r.born = G.time;
      r.q0.set(q[node * 3], q[node * 3 + 1], q[node * 3 + 2]);
      refreshPins();
      // きゅっと締まる: 両隣を小さくはじく
      api.pluck(r.s - 0.5, _a.set(0, 14, 0)); api.pluck(r.s + 0.5, _a.set(0, 14, 0));
      const sp = sparkles(); if (sp) { _a.set(X[node * 3], X[node * 3 + 1], X[node * 3 + 2]); sp.burst(_a, 22, { color: r.color.getHex(), color2: 0xffffff, mixColors: true, speed: 2.2, life: 0.8, size: 0.035, gravity: 0.6, drag: 2, glow: 3 }); }
      publish();
      return r;
    },
    _ribbonSeq: 0,

    // ---- そりのための問い合わせ。s=発進台からの弧長(m)
    sample(s, out = {}) {
      const pos = out.pos || (out.pos = new V3()), tan = out.tan || (out.tan = new V3()), up = out.up || (out.up = new V3()), vel = out.vel || (out.vel = new V3());
      if (count < 2) { pos.copy(LAYOUT.ramp); tan.copy(LAYOUT.rampDir); up.set(0, 1, 0); vel.set(0, 0, 0); out.sag = 0; out.dip = 0; out.top = R; return out; }
      const x = clamp((s + leadLen) / H, 0, count - 1.0001);
      let xi = x, gj = 0;
      if (junc.length) {
        const r = rideR(x); xi = clamp(ridePos(r, pos), 0, count - 1.0001);
        ridePos(r + 0.5, _a); ridePos(r - 0.5, _b); tan.copy(_a).sub(_b); if (tan.lengthSq() < 1e-10) tan.set(1, 0, 0); tan.normalize();
        gj = nearJunc(r, JB + 4, JB + 18);
        const i0 = Math.floor(xi), f0 = xi - i0, a0 = i0 * 3, b0 = Math.min(i0 + 1, count - 1) * 3, U = strand.ups;
        _g.set(lerp(U[a0], U[b0], f0), lerp(U[a0 + 1], U[b0 + 1], f0), lerp(U[a0 + 2], U[b0 + 2], f0)); _g.addScaledVector(tan, -_g.dot(tan));
        if (_g.lengthSq() < 1e-8) _g.set(0, 1, 0).addScaledVector(tan, -tan.y); _g.normalize();
      } else frameAtNode(x, pos, tan, _g);
      const i = Math.floor(xi), f = xi - i, a = i * 3, b = Math.min(i + 1, count - 1) * 3;
      up.set(lerp(sup[a], sup[b], f), lerp(sup[a + 1], sup[b + 1], f), lerp(sup[a + 2], sup[b + 2], f));
      up.addScaledVector(tan, -up.dot(tan)); if (up.lengthSq() < 1e-8) up.copy(_g); up.normalize();
      if (gj > 0) { _a.set(0, 1, 0).addScaledVector(tan, -tan.y); if (_a.lengthSq() > 0.02) up.lerp(_a.normalize(), gj).normalize(); }   // 結び目の上では素直に「上」
      vel.set(lerp(v[a], v[b], f), lerp(v[a + 1], v[b + 1], f), lerp(v[a + 2], v[b + 2], f));
      out.sag = clamp(lerp(sagS[i], sagS[Math.min(i + 1, count - 1)], f) / (tune.g / (tune.w0 * tune.w0)), 0, 1) * (1 - lerp(val[i], val[Math.min(i + 1, count - 1)], f));   // 自重だけのたるみ(0..1)
      out.dip = -lerp(q[a + 1], q[b + 1], f);                                                                       // いま沈んでいる量(m)
      const cn = Math.abs(up.dot(_g)); out.top = R * rsAt(xi) * Math.sqrt(cn * cn * 0.38 + (1 - cn * cn) * 0.97);      // 中心から上面までの距離
      return out;
    },
    // そりの荷重。s=null で解除
    setLoad(s, weightN = 400, vT = 0) {
      if (s == null || state === 'none') { load.on = false; return; }
      load.on = true; load.s = clamp(s, 0, Math.max(0, (count - 1) * H - leadLen)); load.W = weightN; load.v = vT;
    },
    // はじく（力積 N·s）
    pluck(s, impulse) {
      if (count < 3) return;
      const li = (s + leadLen) / H, sg = 0.4 / H; let sum = 0;
      const i0 = Math.max(0, Math.floor(li - sg * 3)), i1 = Math.min(count - 1, Math.ceil(li + sg * 3));
      for (let i = i0; i <= i1; i++) { const d = (i - li) / sg; sum += Math.exp(-0.5 * d * d); }
      if (sum < 1e-6) return;
      for (let i = i0; i <= i1; i++) {
        if (pinned[i]) continue;
        const d = (i - li) / sg, g = Math.exp(-0.5 * d * d) / (sum * tune.rho * H), o = i * 3;
        v[o] += impulse.x * g; v[o + 1] += impulse.y * g; v[o + 2] += impulse.z * g;
      }
    },

    update(dt) {
      stateTime += dt;
      if (state === 'none') { strand.update(dt, G.camera); return; }
      const sp = sparkles();
      let teleport = false;
      if (state === 'drawing') {
        if (dirty) {
          dirty = false;
          const res = buildPath(false, sn);
          if (res.total > (MAXN - 1) * H - TAIL_LEN - 4.5) full = true;        // 髪の長さの限界
          for (let i = 0; i < count * 3; i++) strand.nodes[i] = X[i];
          strand.count = count; teleport = true;
          surf.point(tipU, tipY, strokeTip);
        }
        const target = (count - 1) * H;
        growM = Math.min(target, growM + clamp((target - growM) * 7, 10, 60) * dt);
        strand.grow = growM / H; strand.weave = leadLen / H + strand.params.weaveLen / H + 1; strand.start = 0;
        if (sp && growM > leadLen) {
          const i = clamp(Math.floor(growM / H), 0, count - 1); _a.set(strand.nodes[i * 3], strand.nodes[i * 3 + 1], strand.nodes[i * 3 + 2]);
          if (rnd() < dt * 60 * 0.55) sp.burst(_a, 1, { color: GOLD, color2: 0xfff2c0, mixColors: true, speed: 0.9, life: 0.7, size: 0.028, gravity: 0.2, drag: 2.5, glow: 3.5, radius: 0.18 });
        }
      } else if (state === 'braiding' || state === 'ready' || state === 'dissolving') {
        const target = (count - 1) * H;
        if (growM < target) growM = Math.min(target, growM + Math.max(70, (target - growM) / 0.3) * dt);
        strand.grow = growM / H;
        if (state === 'braiding') {
          braidT += dt;
          const w0n = leadLen / H + strand.params.weaveLen / H + 1, span = count - 1 + strand.params.weaveLen / H - w0n;
          const k = clamp(braidT / braidDur, 0, 1), e = k * k * (3 - 2 * k) * 0.55 + k * 0.45;
          weaveN = Math.min(w0n + span * e, strand.grow + strand.params.weaveLen / H * 0.5);
          // 編み込みの先頭でキラキラ
          const wi = clamp(Math.floor(weaveN - strand.params.weaveLen / H * 0.5), 0, count - 1);
          if (sp && wi > leadLen / H) {
            _a.set(strand.nodes[wi * 3], strand.nodes[wi * 3 + 1], strand.nodes[wi * 3 + 2]);
            const nE = Math.floor(dt * 60 * 1.6 + rnd());
            if (nE > 0) sp.burst(_a, nE, { color: GOLD, color2: PINKS, mixColors: true, speed: 1.5, life: 0.75, size: 0.034, gravity: 0.5, drag: 2.2, glow: 3.5, radius: 0.22 });
          }
          strokeTip.set(strand.nodes[wi * 3], strand.nodes[wi * 3 + 1], strand.nodes[wi * 3 + 2]);
          // 枝や星に絡んだ瞬間
          for (const w of wraps) {
            if (w.fired || w.node < 0 || weaveN - strand.params.weaveLen / H * 0.5 < w.node) continue;
            w.fired = true;
            const e2 = env();
            if (w.a.kind !== 'star' && e2 && e2.shake) { try { e2.shake(w.a.id, 1.1); } catch (err) { /* 無くても動く */ } }
            if (sp) sp.burst(w.a.pos, 34, { color: GOLD, color2: PINKS, mixColors: true, speed: 3.0, life: 1.0, size: 0.04, gravity: 0.9, drag: 1.8, glow: 3.5, radius: 0.2 });
            api.pluck(w.node * H - leadLen - 1.4, _a.set(0, -30, 0)); api.pluck(w.node * H - leadLen + 1.4, _a.set(0, -30, 0));
            if (api.onWrap) api.onWrap(w.a);
          }
          if (braidT >= braidDur && growM >= target) { state = 'ready'; stateTime = 0; weaveN = count + strand.params.weaveLen / H + 4; publish(); if (api.onBraided) api.onBraided(); }
        }
        if (state === 'dissolving') {
          dissolveT += dt;
          const k = clamp(dissolveT / dissolveDur, 0, 1);
          strand.start = k * k * (count + 6);
          if (sp) {
            const i = clamp(Math.floor(strand.start), 0, count - 1); _a.set(strand.nodes[i * 3], strand.nodes[i * 3 + 1], strand.nodes[i * 3 + 2]);
            sp.burst(_a, Math.floor(dt * 60 * 2.2 + rnd()), { color: GOLD, color2: PINKS, mixColors: true, speed: 1.6, life: 1.1, size: 0.034, gravity: 0.25, drag: 1.6, glow: 3.5, radius: 0.3 });
          }
          if (k >= 1) { reset(); publish(); strand.update(dt, G.camera); return; }
        }
        strand.weave = weaveN;
        // 編めた所から重さが乗る → すとんとたるむ
        const wfront = weaveN - strand.params.weaveLen / H * 0.6, kk = Math.min(1, dt * 7);
        for (let i = 0; i < count; i++) wgt[i] += ((i < wfront ? 1 : 0) - wgt[i]) * kk;
        physics(dt);
        const nd = strand.nodes;
        for (let i = 0; i < count * 3; i++) nd[i] = X[i] + q[i];
      }
      updateRibbons(dt);
      strand.commit(dt, teleport);
      strand.update(dt, G.camera);
      publish();
    },
    // 開発用: 節ごとの値
    debug: { X, q, v, pinned, sagS, flag, sup, wgt, val, kf, get wraps() { return wraps; }, get leadLen() { return leadLen; }, get count() { return count; }, get growM() { return growM; }, get weaveN() { return weaveN; } },
    stats() { const s = strand.stats(); s.tris += ribbonMesh.count * ribbonMesh.userData.tris; s.calls += ribbonMesh.count ? 1 : 0; s.ribbons = ribbonMesh.count; return s; },
  };
  reset();
  return api;
}

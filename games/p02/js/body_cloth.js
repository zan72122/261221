// body_cloth.js — スカート（PBD の布）と、帯の蝶結びから垂れるリボン
// 計算は「体の原点に平行移動だけ追従する座標」(向きは世界と同じ) で行う。速い滑走でも1歩の移動量が小さく、発散しない。
import { THREE, GLSL, patchStd, clamp, lerp, sat, smoothstep, noise3 } from './core.js';

const NU = 56, NV = 26, N = NU * NV;          // 周方向 × 縦
const FU = NU * 2, FV = NV * 2 - 1;           // 描画用（2倍に細分）
const FR = 4, FF = FU * 2;                    // 裾のフリル: 段数, 周方向の分割
const THICK = 0.007, FLARE = 0.20, DROP = 0.53;

// ---------------------------------------------------------------- マテリアル
export function makeSkirtMaterial(inner) {
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.62, metalness: 0, side: inner ? THREE.BackSide : THREE.FrontSide, shadowSide: THREE.DoubleSide,
    sheen: inner ? 0.15 : 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(inner ? 0xf3d9ff : 0xf7b6e6), envMapIntensity: 0.5,
  });
  patchStd(mat, {
    vertPars: /* glsl */`attribute vec2 aUv; varying vec2 vUv2;`,
    vertNormal: /* glsl */`vUv2 = aUv;`,
    fragPars: /* glsl */`varying vec2 vUv2; float gGold = 0.0;
      float sdStar5(vec2 p, float r, float rf){
        const vec2 k1 = vec2(0.809016994375, -0.587785252292); const vec2 k2 = vec2(-k1.x, k1.y);
        p.x = abs(p.x); p -= 2.0*max(dot(k1,p),0.0)*k1; p -= 2.0*max(dot(k2,p),0.0)*k2; p.x = abs(p.x); p.y -= r;
        vec2 ba = rf*vec2(-k1.y,k1.x) - vec2(0.0,1.0); float h = clamp(dot(p,ba)/dot(ba,ba), 0.0, r);
        return length(p-ba*h)*sign(p.y*ba.x-p.x*ba.y); }`,
    fragDiffuse: inner ? '' : /* glsl */`{
      // 裾の金の星の刺繍（大小2列）と金の縁
      float hem = (1.0-vUv2.y)*6.6;                    // 裾からの距離（星のマス単位 ≒ 8.5cm）
      vec2 g1 = vec2(fract(vUv2.x*24.0)-0.5, hem-0.62);
      vec2 g2 = vec2(fract(vUv2.x*24.0+0.5)-0.5, hem-1.42);
      float aa = fwidth(hem)*1.2 + 0.004;
      float s = min(sdStar5(g1, 0.21, 0.45), sdStar5(g2*1.0, 0.115, 0.45));
      float m = 1.0 - smoothstep(-aa, aa, s);
      m = max(m, 1.0 - smoothstep(0.075-aa, 0.075+aa, hem));
      m = max(m, (1.0 - smoothstep(0.0, aa*1.5, abs(hem-0.2)-0.012))*0.9);
      gGold = m;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.63, 0.19), m);
    }`,
    fragNormal: /* glsl */`roughnessFactor = mix(roughnessFactor, 0.3, gGold); metalnessFactor = gGold*0.7;`,
  });
  return mat;
}

// ---------------------------------------------------------------- スカート
// P: body.bin の params, restXf(i,j) 用の輪郭をここで作る
export function createSkirt(P) {
  const ring = P.skirt.ring, c0 = P.skirt.c;
  const rest = new Float32Array(N * 3);          // 体の基準(rest)座標
  const ringR = (th) => { const f = ((th / (Math.PI * 2)) % 1 + 1) % 1 * ring.length; const i = Math.floor(f), t = f - i; return lerp(ring[i % ring.length], ring[(i + 1) % ring.length], t); };
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const th = i / NU * Math.PI * 2, v = j / (NV - 1);
    const rW = ringR(th);
    const flare = 1 - Math.pow(1 - v, 1.7);
    const A = 0.085 * Math.pow(v, 1.2);
    const pleat = 1 + A * (0.62 * Math.sin(9 * th + 0.7 * Math.sin(2 * th)) + 0.38 * Math.sin(17 * th + 1.3));
    const R = (rW * (1 + 0.2 * v) + FLARE * flare * (1 - 0.06 * Math.cos(th))) * pleat;
    const o = (j * NU + i) * 3;
    rest[o] = c0[0] + Math.sin(th) * R; rest[o + 1] = c0[1] - DROP * Math.pow(v, 1.08); rest[o + 2] = c0[2] + Math.cos(th) * R;
  }
  // 前側の下ほど太ももに押される（脚を上げたら、その部分の「形の記憶」を弱める）
  const wts = new Float32Array(N * 3);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const th = i / NU * Math.PI * 2, v = j / (NV - 1), o = (j * NU + i) * 3;
    const f = smoothstep(-0.35, 0.5, Math.cos(th)), g = smoothstep(0.03, 0.42, v), sL = smoothstep(-0.5, 0.5, Math.sin(th));
    wts[o + 1] = f * g * sL; wts[o + 2] = f * g * (1 - sL); wts[o] = 1 - wts[o + 1] - wts[o + 2];
  }
  // 拘束
  const cons = [];      // [a, b, 長さ, 固さ]
  const id = (i, j) => j * NU + ((i % NU) + NU) % NU;
  const dist = (a, b) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
  const add = (a, b, k) => cons.push(a, b, dist(a, b), k);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    if (j > 0) add(id(i, j), id(i + 1, j), 1.0);                       // 横
    if (j < NV - 1) add(id(i, j), id(i, j + 1), 1.0);                  // 縦
    if (j < NV - 1) { add(id(i, j), id(i + 1, j + 1), 0.55); add(id(i + 1, j), id(i, j + 1), 0.55); }   // せん断
    if (j > 0) add(id(i, j), id(i + 2, j), 0.16);                      // 曲げ（横）
    if (j < NV - 2) add(id(i, j), id(i, j + 2), 0.22);                 // 曲げ（縦）
  }
  const C = new Float32Array(cons), NC = C.length / 4;
  // 付け根からの最大距離（伸びすぎ防止）
  const tether = new Float32Array(N);
  for (let i = 0; i < NU; i++) { let s = 0; for (let j = 1; j < NV; j++) { s += dist(id(i, j - 1), id(i, j)); tether[id(i, j)] = s * 1.035; } }

  const X = new Float32Array(N * 3), V = new Float32Array(N * 3), Xp = new Float32Array(N * 3), T = new Float32Array(N * 3);
  const contact = new Uint8Array(N), dv = new Float32Array(N * 3), dn = new Uint8Array(N), gust = new Float32Array(N * 3);
  const cn = new Float32Array(N * 3), NEAR = 0.028, SLAB = 0.14;
  // leakP: 内側から吹く風の通りやすさ。前（ひざ側）は体にさえぎられて弱く、後ろ半分は体の後ろの渦に引かれてよくなびく
  const leakP = new Float32Array(N), guardW = new Float32Array(N), lapW = new Float32Array(N), pp = new Float32Array(N * 3), lapT = new Float32Array(NU);
  for (let i = 0; i < NU; i++) lapT[i] = smoothstep(0.5, 0.85, Math.cos(i / NU * Math.PI * 2));
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const v = j / (NV - 1), cth = Math.cos(i / NU * Math.PI * 2);
    leakP[j * NU + i] = lerp(0.2 + 0.3 * v * v, 0.12 + 0.78 * Math.pow(v, 1.6), smoothstep(0.35, -0.45, cth));     // 腰まわり(上の段)は弱く、裾ほど強く
    guardW[j * NU + i] = smoothstep(0.8, 0.9, v) * smoothstep(0.7, 0.9, cth);
    lapW[j * NU + i] = smoothstep(-0.25, 0.25, cth);
  }     // 体や座面のすぐ外にいる粒の「外向き」（そこでは内側からの風を受けない）
  let inited = false;

  // ---------------- 描画メッシュ
  const nCol = FU + 1, nVert = nCol * FV;
  const fine = new Float32Array(FU * FV * 3), fnrm = new Float32Array(FU * FV * 3), hc = new Float32Array(FU * NV * 3);
  const mkGeo = (rows, cols) => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(cols * rows * 3), nrm = new Float32Array(cols * rows * 3), col = new Float32Array(cols * rows * 3), uv = new Float32Array(cols * rows * 2), idx = [];
    for (let b = 0; b < rows - 1; b++) for (let a = 0; a < cols - 1; a++) { const p = b * cols + a; idx.push(p, p + cols, p + 1, p + 1, p + cols, p + cols + 1); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 3);
    return g;
  };
  const gOut = mkGeo(FV, nCol), gIn = mkGeo(FV, nCol), gFr = mkGeo(FR, FF + 1);
  const cTop = new THREE.Color('#a583ea'), cMid = new THREE.Color('#d894e2'), cHem = new THREE.Color('#ff9fb6'), cW = new THREE.Color('#fbf7fb'), cW2 = new THREE.Color('#ffe9ef'), cL1 = new THREE.Color('#bda3ee'), cL2 = new THREE.Color('#f2b4d4'), tc = new THREE.Color();
  for (let b = 0; b < FV; b++) for (let a = 0; a < nCol; a++) {
    const p = b * nCol + a, v = b / (FV - 1);
    if (v < 0.5) tc.copy(cTop).lerp(cMid, smoothstep(0, 1, v * 2)); else tc.copy(cMid).lerp(cHem, smoothstep(0, 1, v * 2 - 1));
    gOut.attributes.color.setXYZ(p, tc.r, tc.g, tc.b); gOut.attributes.aUv.setXY(p, a / FU, v);
    tc.copy(cL1).lerp(cL2, v); gIn.attributes.color.setXYZ(p, tc.r, tc.g, tc.b); gIn.attributes.aUv.setXY(p, a / FU, v);      // 裏地は表より少し淡い同系色（白いのは裾のフリルだけ）
  }
  for (let k = 0; k < FR; k++) for (let a = 0; a <= FF; a++) { const p = k * (FF + 1) + a; tc.copy(cW).lerp(cW2, k / (FR - 1)); gFr.attributes.color.setXYZ(p, tc.r, tc.g, tc.b); gFr.attributes.aUv.setXY(p, a / FF, 0.2); }
  const matOut = makeSkirtMaterial(false), matIn = makeSkirtMaterial(true);
  const group = new THREE.Group(); group.name = 'skirt';
  // 表（外向きの面）= ドレス地, 裏（内向きの面）= 白いペチコート。同じ位置の面を表裏で描き分けるので、折れても互いに突き抜けない
  const matFr = makeSkirtMaterial(true); matFr.side = THREE.DoubleSide;
  const mOut = new THREE.Mesh(gOut, matOut), mIn = new THREE.Mesh(gIn, matIn), mFr = new THREE.Mesh(gFr, matFr);
  for (const m of [mOut, mIn, mFr]) { m.frustumCulled = false; m.castShadow = m === mOut; m.receiveShadow = true; group.add(m); }

  const _v = new THREE.Vector3(), _m3 = new THREE.Matrix3();
  const api = {
    group, NU, NV, X, rest, tris: (FU * (FV - 1) * 2) * 2 + FF * (FR - 1) * 2,
    // xf(restIndex*3 → out[3]) は「基準座標 → 計算座標」の変換（骨ごと）。top=付け根の骨, body=骨盤
    reset(env) { targets(env); X.set(T); V.fill(0); inited = true; },
    // env: { xfTop, xfBody, gravity:[3], wind:[3], shape:0..1, colliders:[{t:0 capsule,a,b,r}|{t:1 plane,p,n}|{t:2 sphere,c,r}|{t:3 disc,c,n,r}], time }
    step(dt, env) {
      if (!inited) api.reset(env);
      dt = Math.min(dt, 0.05); if (dt <= 0) return;
      const ns = clamp(Math.ceil(dt / (1 / 150)), 1, 4), h = dt / ns;
      // 目標形（骨盤に付いた釣鐘形）と付け根
      targets(env);
      // 突風（粒ごと、1フレームに1回）
      const w = env.wind, ws = Math.hypot(w[0], w[1], w[2]), tt = env.time;
      for (let p = 0; p < N; p++) {
        const o = p * 3, x = X[o] * 1.4, y = X[o + 1] * 1.4, z = X[o + 2] * 1.4, sc = tt * (0.9 + ws * 0.25);
        const g1 = noise3(x + sc, y - sc * 0.6, z + sc * 0.3), g2 = noise3(x - sc * 0.5, y + 7.1 + sc, z - sc), g3 = noise3(x + 3.3, y - sc, z + 5.7 + sc * 0.7);
        const k = ws * 0.55 + 0.25;
        gust[o] = w[0] * (1 + 0.45 * g1) + g2 * k; gust[o + 1] = w[1] * (1 + 0.45 * g1) + g3 * k * 0.7; gust[o + 2] = w[2] * (1 + 0.45 * g1) + g1 * k;
      }
      const lapK = env.lap ? env.lap.w * (env.lap.k === undefined ? 0.012 : env.lap.k) : 0;
      const g = env.gravity, shape = env.shape, cols = env.colliders, mu = env.mu === undefined ? 0.85 : env.mu, cdamp = env.cdamp || 0.8;
      for (let s = 0; s < ns; s++) {
        // 重力
        for (let p = NU; p < N; p++) { const o = p * 3; V[o] += g[0] * h; V[o + 1] += g[1] * h; V[o + 2] += g[2] * h; }
        // 空気の力（三角形ごと。法線方向の相対風へ指数的に寄せる＝どんな速さでも安定）
        dv.fill(0); dn.fill(0);
        for (let j = 0; j < NV - 1; j++) for (let i = 0; i < NU; i++) {
          const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1);
          aero(a, c, b, h); aero(b, c, d, h);
        }
        for (let p = NU; p < N; p++) {
          if (!dn[p]) continue; const o = p * 3, k = 1 / dn[p];
          let ax = dv[o] * k, ay = dv[o + 1] * k, az = dv[o + 2] * k;
          const cl = Math.hypot(cn[o], cn[o + 1], cn[o + 2]);
          if (cl > 1e-6) { const nx = cn[o] / cl, ny = cn[o + 1] / cl, nz = cn[o + 2] / cl, d = ax * nx + ay * ny + az * nz; if (d > 0) { ax -= nx * d; ay -= ny * d; az -= nz * d; } }
          V[o] += ax; V[o + 1] += ay; V[o + 2] += az;
        }
        // 予測
        for (let p = 0; p < N; p++) {
          const o = p * 3;
          if (p < NU) { Xp[o] = T[o]; Xp[o + 1] = T[o + 1]; Xp[o + 2] = T[o + 2]; continue; }
          let vx = V[o], vy = V[o + 1], vz = V[o + 2]; const sp = Math.hypot(vx, vy, vz);
          if (sp > 14) { const k = 14 / sp; vx *= k; vy *= k; vz *= k; }
          Xp[o] = X[o] + vx * h; Xp[o + 1] = X[o + 1] + vy * h; Xp[o + 2] = X[o + 2] + vz * h;
        }
        contact.fill(0); cn.fill(0);
        for (let it = 0; it < 2; it++) {
          // 距離の拘束
          for (let q = 0; q < NC; q++) {
            const a = C[q * 4], b = C[q * 4 + 1], L = C[q * 4 + 2], k = C[q * 4 + 3];
            const oa = a * 3, ob = b * 3;
            const dx = Xp[ob] - Xp[oa], dy = Xp[ob + 1] - Xp[oa + 1], dz = Xp[ob + 2] - Xp[oa + 2];
            const d = Math.hypot(dx, dy, dz); if (d < 1e-7) continue;
            const wa = a < NU ? 0 : 1, wb = b < NU ? 0 : 1; if (wa + wb === 0) continue;
            const f = (d - L) / d * k / (wa + wb);
            Xp[oa] += dx * f * wa; Xp[oa + 1] += dy * f * wa; Xp[oa + 2] += dz * f * wa;
            Xp[ob] -= dx * f * wb; Xp[ob + 1] -= dy * f * wb; Xp[ob + 2] -= dz * f * wb;
          }
          // 形の記憶（ペチコートの張り）と付け根の整え
          for (let p = NU; p < N; p++) {
            const j = (p / NU) | 0, v = j / (NV - 1), o = p * 3;
            const k = j === 1 ? 0.6 : j === 2 ? 0.25 : shape * lerp(0.055, 0.004, Math.pow(v, 0.6)) * Math.max(0, 1 - wts[o + 1] * env.raiseL * 1.6 - wts[o + 2] * env.raiseR * 1.6) + lapK * lapT[p % NU];
            if (k <= 0) continue;
            Xp[o] += (T[o] - Xp[o]) * k; Xp[o + 1] += (T[o + 1] - Xp[o + 1]) * k; Xp[o + 2] += (T[o + 2] - Xp[o + 2]) * k;
          }
          // 伸びすぎ防止
          for (let p = NU; p < N; p++) {
            const o = p * 3, t = (p % NU) * 3;
            const dx = Xp[o] - Xp[t], dy = Xp[o + 1] - Xp[t + 1], dz = Xp[o + 2] - Xp[t + 2], d = Math.hypot(dx, dy, dz);
            if (d > tether[p]) { const k = tether[p] / d; Xp[o] = Xp[t] + dx * k; Xp[o + 1] = Xp[t + 1] + dy * k; Xp[o + 2] = Xp[t + 2] + dz * k; }
          }
          // 座っている時: 前の裾は、すねの前から後ろへ回らない（強い風でも膝から脱げない保険）
          const gd = env.guard;
          if (gd && gd.w > 0.01) for (let p = NU * 2; p < N; p++) {
            const gw = guardW[p]; if (gw <= 0) continue;
            const o = p * 3, d = (Xp[o] - gd.p[0]) * gd.n[0] + (Xp[o + 1] - gd.p[1]) * gd.n[1] + (Xp[o + 2] - gd.p[2]) * gd.n[2] - 0.05;
            if (d < 0) { const k = d * gw * gd.w; Xp[o] -= gd.n[0] * k; Xp[o + 1] -= gd.n[1] * k; Xp[o + 2] -= gd.n[2] * k; }
          }
          // 座っている時: 前側の布は、両ももを渡る「ひざの面」より必ず上（前）を通る。腰が前かがみでも膝を開いても、脚の下へ回り込まない
          const lp = env.lap;
          if (lp && lp.w > 0.01) for (let p = NU * 2; p < N; p++) {
            const lw = lapW[p]; if (lw <= 0) continue;
            const o = p * 3, dx = Xp[o] - lp.o[0], dy = Xp[o + 1] - lp.o[1], dz = Xp[o + 2] - lp.o[2];
            const sa = (dx * lp.a[0] + dy * lp.a[1] + dz * lp.a[2]) / lp.la; if (sa < -0.15 || sa > 1.02) continue;
            const lat = dx * lp.u[0] + dy * lp.u[1] + dz * lp.u[2], hw = lp.hw0 + (lp.hw1 - lp.hw0) * (sa < 0 ? 0 : sa > 1 ? 1 : sa); if (lat > hw || lat < -hw) continue;
            const need = lp.r * (sa < 0 ? 1 + sa / 0.15 : 1) - (dx * lp.n[0] + dy * lp.n[1] + dz * lp.n[2]);
            if (need > 0) { const k = need * lw * lp.w; Xp[o] += lp.n[0] * k; Xp[o + 1] += lp.n[1] * k; Xp[o + 2] += lp.n[2] * k; }
          }
          // 衝突（押し出した量 pp を粒ごとに合計しておき、あとで摩擦に使う）
          pp.fill(0);
          for (let ci = 0; ci < cols.length; ci++) {
            const c = cols[ci];
            if (c.t === 0 || c.t === 2) {
              const sph = c.t === 2, ax = sph ? c.c[0] : c.a[0], ay = sph ? c.c[1] : c.a[1], az = sph ? c.c[2] : c.a[2];
              const bx = sph ? 0 : c.b[0] - ax, by = sph ? 0 : c.b[1] - ay, bz = sph ? 0 : c.b[2] - az, l2 = bx * bx + by * by + bz * bz || 1e-9, r = c.r + THICK, rn2 = (r + NEAR) * (r + NEAR);
              for (let p = NU * 2; p < N; p++) {
                const o = p * 3, px = Xp[o] - ax, py = Xp[o + 1] - ay, pz = Xp[o + 2] - az;
                let t = sph ? 0 : (px * bx + py * by + pz * bz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
                const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t, d2 = dx * dx + dy * dy + dz * dz;
                if (d2 >= rn2 || d2 < 1e-12) continue;
                const d = Math.sqrt(d2); let ux = dx / d, uy = dy / d, uz = dz / d;
                if (d < r) {
                  let nx2 = Xp[o] + ux * (r - d), ny2 = Xp[o + 1] + uy * (r - d), nz2 = Xp[o + 2] + uz * (r - d);
                  if (d < r * 0.6) {
                    // 深くもぐった粒は「1歩前にいた側」へ押し戻す（軸を越えて反対側へ抜けるのを防ぐ）
                    const qx = X[o] - ax - bx * t, qy = X[o + 1] - ay - by * t, qz = X[o + 2] - az - bz * t, ql = Math.hypot(qx, qy, qz);
                    if (ql > 1e-6 && qx * dx + qy * dy + qz * dz < 0.35 * ql * d) { ux = qx / ql; uy = qy / ql; uz = qz / ql; nx2 = ax + bx * t + ux * r; ny2 = ay + by * t + uy * r; nz2 = az + bz * t + uz * r; }
                  }
                  pp[o] += nx2 - Xp[o]; pp[o + 1] += ny2 - Xp[o + 1]; pp[o + 2] += nz2 - Xp[o + 2];
                  Xp[o] = nx2; Xp[o + 1] = ny2; Xp[o + 2] = nz2; contact[p] = 1;
                }
                if (it) { cn[o] += ux; cn[o + 1] += uy; cn[o + 2] += uz; }
              }
            } else {
              const nx = c.n[0], ny = c.n[1], nz = c.n[2], px = c.t === 1 ? c.p[0] : c.c[0], py = c.t === 1 ? c.p[1] : c.c[1], pz = c.t === 1 ? c.p[2] : c.c[2];
              for (let p = NU * 2; p < N; p++) {
                const o = p * 3, rx = Xp[o] - px, ry = Xp[o + 1] - py, rz = Xp[o + 2] - pz, d = rx * nx + ry * ny + rz * nz - THICK;
                if (d >= NEAR) continue;
                if (c.t === 3) {
                  // 円盤 = 厚み SLAB の円柱。上から来た粒は上面へ、横から入った粒は側面へ押し出す
                  if (d < -SLAB) continue;
                  const ex = rx - nx * (d + THICK), ey = ry - ny * (d + THICK), ez = rz - nz * (d + THICK), e2 = ex * ex + ey * ey + ez * ez, rr = c.r + THICK;
                  if (e2 > rr * rr) continue;
                  if (d < 0) {
                    const prevAbove = (X[o] - px) * nx + (X[o + 1] - py) * ny + (X[o + 2] - pz) * nz - THICK > -0.012, el = Math.sqrt(e2);
                    if (!prevAbove && rr - el < -d && el > 1e-6) {
                      const k = (rr - el) / el; Xp[o] += ex * k; Xp[o + 1] += ey * k; Xp[o + 2] += ez * k; pp[o] += ex * k; pp[o + 1] += ey * k; pp[o + 2] += ez * k; contact[p] = 1;
                      if (it) { cn[o] += ex / el; cn[o + 1] += ey / el; cn[o + 2] += ez / el; }
                      continue;
                    }
                  }
                }
                if (it) { cn[o] += nx; cn[o + 1] += ny; cn[o + 2] += nz; }
                if (d >= 0) continue;
                Xp[o] -= nx * d; Xp[o + 1] -= ny * d; Xp[o + 2] -= nz * d; pp[o] -= nx * d; pp[o + 1] -= ny * d; pp[o + 2] -= nz * d; contact[p] = 1;
              }
            }
          }
          // 摩擦: 押し出しの向きを法線として、この1歩の「自分で動いた分」の横すべりを、押し出し量×mu まで打ち消す
          if (mu > 0) for (let p = NU * 2; p < N; p++) {
            if (!contact[p]) continue;
            const o = p * 3, pl = Math.hypot(pp[o], pp[o + 1], pp[o + 2]); if (pl < 1e-7) continue;
            const ux = pp[o] / pl, uy = pp[o + 1] / pl, uz = pp[o + 2] / pl;
            const fx = Xp[o] - X[o] - pp[o], fy = Xp[o + 1] - X[o + 1] - pp[o + 1], fz = Xp[o + 2] - X[o + 2] - pp[o + 2], fn = fx * ux + fy * uy + fz * uz;
            const tx = fx - ux * fn, ty = fy - uy * fn, tz = fz - uz * fn, lt = Math.hypot(tx, ty, tz); if (lt < 1e-9) continue;
            const f = Math.min(1, mu * pl / lt); Xp[o] -= tx * f; Xp[o + 1] -= ty * f; Xp[o + 2] -= tz * f;
          }
        }
        // 速度の更新
        const damp = Math.exp(-0.9 * h);
        for (let p = 0; p < N; p++) {
          const o = p * 3;
          let k = damp / h; if (contact[p]) k *= cdamp;
          V[o] = (Xp[o] - X[o]) * k; V[o + 1] = (Xp[o + 1] - X[o + 1]) * k; V[o + 2] = (Xp[o + 2] - X[o + 2]) * k;
          X[o] = Xp[o]; X[o + 1] = Xp[o + 1]; X[o + 2] = Xp[o + 2];
          if (!(X[o] === X[o])) { inited = false; }     // NaN の保険
        }
        if (!inited) { api.nanResets = (api.nanResets || 0) + 1; api.reset(env); return; }
      }
    },
    // 平行移動（瞬間移動など）
    shift(dx, dy, dz) { for (let p = 0; p < N; p++) { X[p * 3] += dx; X[p * 3 + 1] += dy; X[p * 3 + 2] += dz; } },
    // 計算座標 → 体の局所座標(回転 invRot: Matrix3) で頂点を書く
    write(invRot) {
      // 横方向の細分
      for (let j = 0; j < NV; j++) for (let a = 0; a < FU; a++) {
        const i = a >> 1, o = (j * FU + a) * 3;
        if ((a & 1) === 0) { const q = id(i, j) * 3; hc[o] = X[q]; hc[o + 1] = X[q + 1]; hc[o + 2] = X[q + 2]; }
        else { const p0 = id(i - 1, j) * 3, p1 = id(i, j) * 3, p2 = id(i + 1, j) * 3, p3 = id(i + 2, j) * 3; for (let k = 0; k < 3; k++) hc[o + k] = (-X[p0 + k] + 9 * X[p1 + k] + 9 * X[p2 + k] - X[p3 + k]) / 16; }
      }
      // 縦方向の細分
      for (let b = 0; b < FV; b++) for (let a = 0; a < FU; a++) {
        const j = b >> 1, o = (b * FU + a) * 3;
        if ((b & 1) === 0) { const q = (j * FU + a) * 3; fine[o] = hc[q]; fine[o + 1] = hc[q + 1]; fine[o + 2] = hc[q + 2]; }
        else {
          const p1 = (j * FU + a) * 3, p2 = ((j + 1) * FU + a) * 3, p0 = j > 0 ? ((j - 1) * FU + a) * 3 : -1, p3 = j < NV - 2 ? ((j + 2) * FU + a) * 3 : -1;
          for (let k = 0; k < 3; k++) { const v1 = hc[p1 + k], v2 = hc[p2 + k], v0 = p0 < 0 ? 2 * v1 - v2 : hc[p0 + k], v3 = p3 < 0 ? 2 * v2 - v1 : hc[p3 + k]; fine[o + k] = (-v0 + 9 * v1 + 9 * v2 - v3) / 16; }
        }
      }
      // 法線
      for (let b = 0; b < FV; b++) for (let a = 0; a < FU; a++) {
        const o = (b * FU + a) * 3, l = (b * FU + (a + FU - 1) % FU) * 3, r = (b * FU + (a + 1) % FU) * 3, u = (Math.max(b - 1, 0) * FU + a) * 3, d = (Math.min(b + 1, FV - 1) * FU + a) * 3;
        const ux = fine[r] - fine[l], uy = fine[r + 1] - fine[l + 1], uz = fine[r + 2] - fine[l + 2], vx = fine[d] - fine[u], vy = fine[d + 1] - fine[u + 1], vz = fine[d + 2] - fine[u + 2];
        let nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux; const il = 1 / (Math.hypot(nx, ny, nz) || 1);
        fnrm[o] = nx * il; fnrm[o + 1] = ny * il; fnrm[o + 2] = nz * il;
      }
      const e = invRot.elements;
      const po = gOut.attributes.position.array, no = gOut.attributes.normal.array, pi = gIn.attributes.position.array, ni = gIn.attributes.normal.array;
      for (let b = 0; b < FV; b++) for (let a = 0; a < nCol; a++) {
        const s = (b * FU + (a % FU)) * 3, t = (b * nCol + a) * 3;
        const x = fine[s], y = fine[s + 1], z = fine[s + 2], nx = fnrm[s], ny = fnrm[s + 1], nz = fnrm[s + 2];
        const lx = e[0] * x + e[3] * y + e[6] * z, ly = e[1] * x + e[4] * y + e[7] * z, lz = e[2] * x + e[5] * y + e[8] * z;
        const mx = e[0] * nx + e[3] * ny + e[6] * nz, my = e[1] * nx + e[4] * ny + e[7] * nz, mz = e[2] * nx + e[5] * ny + e[8] * nz;
        po[t] = lx; po[t + 1] = ly; po[t + 2] = lz; no[t] = mx; no[t + 1] = my; no[t + 2] = mz;
        const off = 0;
        pi[t] = lx - mx * off; pi[t + 1] = ly - my * off; pi[t + 2] = lz - mz * off; ni[t] = mx; ni[t + 1] = my; ni[t + 2] = mz;
      }
      // 裾のフリル（ペチコートの先。立体の波）
      const pf = gFr.attributes.position.array, last = (FV - 1) * nCol, prev = (FV - 3) * nCol;
      for (let a = 0; a <= FF; a++) {
        const a0 = (a >> 1) % FU, a1 = ((a + 1) >> 1) % FU;
        for (let k = 0; k < 3; k++) {
          _h[k] = (pi[(last + a0) * 3 + k] + pi[(last + a1) * 3 + k]) * 0.5;
          _d[k] = _h[k] - (pi[(prev + a0) * 3 + k] + pi[(prev + a1) * 3 + k]) * 0.5;
          _n[k] = (ni[(last + a0) * 3 + k] + ni[(last + a1) * 3 + k]) * 0.5;
        }
        const dl = 1 / (Math.hypot(_d[0], _d[1], _d[2]) || 1), ph = a / FF * Math.PI * 2 * 30;
        for (let r = 0; r < FR; r++) {
          const t = (r * (FF + 1) + a) * 3, f = r / (FR - 1), ruf = Math.sin(ph + f * 1.3) * 0.0065 * f + 0.004 * f;
          for (let k = 0; k < 3; k++) { pf[t + k] = _h[k] + _d[k] * dl * (0.03 * f - 0.004) + _n[k] * ruf; }
        }
      }
      gOut.attributes.position.needsUpdate = gOut.attributes.normal.needsUpdate = true;
      gIn.attributes.position.needsUpdate = gIn.attributes.normal.needsUpdate = true;
      gFr.attributes.position.needsUpdate = true; gFr.computeVertexNormals();
    },
    // (角度, 縦の割合) に近い粒の位置と外向き（リボンの当たり用）
    sample(p, out) {
      let best = 1e9, bi = 0;
      for (let q = NU; q < N; q += 3) { const dx = X[q * 3] - p[0], dy = X[q * 3 + 1] - p[1], dz = X[q * 3 + 2] - p[2], d = dx * dx + dy * dy + dz * dz; if (d < best) { best = d; bi = q; } }
      const i = bi % NU, j = (bi / NU) | 0, l = id(i - 1, j) * 3, r = id(i + 1, j) * 3, u = id(i, Math.max(j - 1, 0)) * 3, d = id(i, Math.min(j + 1, NV - 1)) * 3;
      const ux = X[r] - X[l], uy = X[r + 1] - X[l + 1], uz = X[r + 2] - X[l + 2], vx = X[d] - X[u], vy = X[d + 1] - X[u + 1], vz = X[d + 2] - X[u + 2];
      let nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux; const il = 1 / (Math.hypot(nx, ny, nz) || 1);
      out[0] = X[bi * 3]; out[1] = X[bi * 3 + 1]; out[2] = X[bi * 3 + 2]; out[3] = nx * il; out[4] = ny * il; out[5] = nz * il; return out;
    },
  };
  const _h = [0, 0, 0], _d = [0, 0, 0], _n = [0, 0, 0], _k1 = [0, 0, 0], _k2 = [0, 0, 0];
  // 目標形: 付け根3段は腰の骨、ほかは骨盤に付いた釣鐘形。座面や床より下には置かない
  function targets(env) {
    for (let p = 0; p < N; p++) {
      const o = p * 3;
      if (p < NU * 3) { env.xfTop(rest, o, T, o); continue; }
      env.xfBody(rest, o, T, o);
    }
    // 座っている時の前側の目標: 腰 → ももの上 → 膝がしら → すねの前へ垂れる（布の長さに沿って折れ線をたどる）
    const lp = env.lap, gd = env.guard;
    if (lp && lp.w > 0.01) {
      const O = lp.o, A = lp.a, U = lp.u, Nn = lp.n, SD = lp.sd, K1 = _k1, K2 = _k2;
      for (let k = 0; k < 3; k++) { K1[k] = O[k] + A[k] * (lp.la - 0.01) + Nn[k] * (lp.r + 0.03); K2[k] = gd.p[k] + gd.n[k] * 0.09 + SD[k] * 0.02; }
      const LB = Math.hypot(K2[0] - K1[0], K2[1] - K1[1], K2[2] - K1[2]) || 1e-6;
      const hwT = lp.hw1 + 0.015;
      for (let i = 0; i < NU; i++) {
        const lt = lapT[i] * lp.w; if (lt <= 0) continue;
        const w3 = i * 3, wl = (T[w3] - O[0]) * U[0] + (T[w3 + 1] - O[1]) * U[1] + (T[w3 + 2] - O[2]) * U[2];
        const wx = T[w3] - U[0] * wl, wy = T[w3 + 1] - U[1] * wl, wz = T[w3 + 2] - U[2] * wl;
        const LA = Math.hypot(K1[0] - wx, K1[1] - wy, K1[2] - wz) || 1e-6;
        for (let j = 1; j < NV; j++) {
          const p = j * NU + i, o = p * 3, len = tether[p] / 1.035;
          const lat0 = (T[o] - O[0]) * U[0] + (T[o + 1] - O[1]) * U[1] + (T[o + 2] - O[2]) * U[2], lat = hwT * Math.tanh(lat0 / hwT);     // 横幅は両膝の幅に収める
          let sx, sy, sz;
          if (len <= LA) { const t = len / LA; sx = wx + (K1[0] - wx) * t; sy = wy + (K1[1] - wy) * t; sz = wz + (K1[2] - wz) * t; }
          else if (len <= LA + LB) { const t = (len - LA) / LB; sx = K1[0] + (K2[0] - K1[0]) * t; sy = K1[1] + (K2[1] - K1[1]) * t; sz = K1[2] + (K2[2] - K1[2]) * t; }
          else { const t = len - LA - LB; sx = K2[0] + SD[0] * t; sy = K2[1] + SD[1] * t; sz = K2[2] + SD[2] * t; }
          const f = lt * (j < 3 ? j / 3 : 1);
          T[o] += (sx + U[0] * lat - T[o]) * f; T[o + 1] += (sy + U[1] * lat - T[o + 1]) * f; T[o + 2] += (sz + U[2] * lat - T[o + 2]) * f;
        }
      }
    }
    const cols = env.colliders;
    for (let ci = 0; ci < cols.length; ci++) {
      const c = cols[ci]; if (c.t !== 1 && c.t !== 3) continue;
      const nx = c.n[0], ny = c.n[1], nz = c.n[2], px = c.t === 1 ? c.p[0] : c.c[0], py = c.t === 1 ? c.p[1] : c.c[1], pz = c.t === 1 ? c.p[2] : c.c[2];
      for (let p = NU; p < N; p++) {
        const o = p * 3, rx = T[o] - px, ry = T[o + 1] - py, rz = T[o + 2] - pz, d = rx * nx + ry * ny + rz * nz - THICK;
        if (d >= 0) continue;
        if (c.t === 3) { const ex = rx - nx * (d + THICK), ey = ry - ny * (d + THICK), ez = rz - nz * (d + THICK); if (ex * ex + ey * ey + ez * ez > c.r * c.r) continue; }
        T[o] -= nx * d; T[o + 1] -= ny * d; T[o + 2] -= nz * d;
      }
    }
  }
  function aero(a, b, c, h) {
    const oa = a * 3, ob = b * 3, oc = c * 3;
    const e1x = X[ob] - X[oa], e1y = X[ob + 1] - X[oa + 1], e1z = X[ob + 2] - X[oa + 2], e2x = X[oc] - X[oa], e2y = X[oc + 1] - X[oa + 1], e2z = X[oc + 2] - X[oa + 2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x; const nl = Math.hypot(nx, ny, nz); if (nl < 1e-9) return;
    nx /= nl; ny /= nl; nz /= nl;
    const rx = gust[oa] - (V[oa] + V[ob] + V[oc]) / 3, ry = gust[oa + 1] - (V[oa + 1] + V[ob + 1] + V[oc + 1]) / 3, rz = gust[oa + 2] - (V[oa + 2] + V[ob + 2] + V[oc + 2]) / 3;
    let vn = rx * nx + ry * ny + rz * nz;
    // 外向きの法線に対して内側から吹く風（＝体や反対側の布にさえぎられている）は弱い。裾に近いほど少し入り込む
    if (vn > 0) vn *= leakP[a];
    const k = 1 - Math.exp(-(1.6 + 3.2 * Math.abs(vn)) * h);
    const fx = nx * vn * k + rx * 0.02 * h, fy = ny * vn * k + ry * 0.02 * h, fz = nz * vn * k + rz * 0.02 * h;
    dv[oa] += fx; dv[oa + 1] += fy; dv[oa + 2] += fz; dn[a]++;
    dv[ob] += fx; dv[ob + 1] += fy; dv[ob + 2] += fz; dn[b]++;
    dv[oc] += fx; dv[oc + 1] += fy; dv[oc + 2] += fz; dn[c]++;
  }
  return api;
}

// ---------------------------------------------------------------- 帯のリボン（蝶結びの垂れ）
export function createRibbons(mat) {
  const NR = 2, NN = 7, SEG = 0.03;
  const X = new Float32Array(NR * NN * 3), Xo = new Float32Array(NR * NN * 3);
  const g = new THREE.BufferGeometry();
  const nv = NR * NN * 4, pos = new Float32Array(nv * 3), col = new Float32Array(nv * 3), ext = new Float32Array(nv * 4), idx = [];
  const gold = new THREE.Color('#f6cc6e');
  for (let r = 0; r < NR; r++) for (let n = 0; n < NN; n++) for (let c = 0; c < 4; c++) {
    const v = (r * NN + n) * 4 + c; col[v * 3] = gold.r; col[v * 3 + 1] = gold.g; col[v * 3 + 2] = gold.b; ext[v * 4] = 1; ext[v * 4 + 1] = 0.45; ext[v * 4 + 2] = 0.5; ext[v * 4 + 3] = 0.72;
    if (n < NN - 1 && c < 4) { const a = (r * NN + n) * 4, b = a + 4, c0 = c, c1 = (c + 1) % 4; idx.push(a + c0, b + c0, a + c1, a + c1, b + c0, b + c1); }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aExt', new THREE.BufferAttribute(ext, 4));
  g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 3);
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = true;
  let inited = false; const smp = [0, 0, 0, 0, 0, 0];
  return {
    mesh, tris: idx.length / 3,
    // anchors: [[x,y,z],[x,y,z]] 計算座標, out: 外向き, skirt: createSkirt の戻り値
    step(dt, anchors, dirs, env, skirt) {
      dt = Math.min(dt, 0.05);
      for (let r = 0; r < NR; r++) {
        const A = anchors[r], D = dirs[r], o0 = r * NN * 3;
        if (!inited) for (let n = 0; n < NN; n++) { for (let k = 0; k < 3; k++) { X[o0 + n * 3 + k] = A[k] + D[k] * SEG * n * 0.5 + (k === 1 ? -SEG * n * 0.85 : 0); Xo[o0 + n * 3 + k] = X[o0 + n * 3 + k]; } }
        for (let n = 1; n < NN; n++) {
          const o = o0 + n * 3;
          for (let k = 0; k < 3; k++) {
            const v = (X[o + k] - Xo[o + k]) * 0.965; Xo[o + k] = X[o + k];
            const air = (env.wind[k] - v / dt) * 0.9 * dt * dt * (1 + 0.6 * Math.sin(env.time * 7 + n + r * 2 + k));
            X[o + k] += v + env.gravity[k] * dt * dt * 0.55 + air + (n === 1 ? D[k] * 0.0009 : 0);
          }
        }
        X[o0] = A[0]; X[o0 + 1] = A[1]; X[o0 + 2] = A[2];
        for (let it = 0; it < 3; it++) {
          for (let n = 1; n < NN; n++) {
            const a = o0 + (n - 1) * 3, b = o0 + n * 3, dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], dz = X[b + 2] - X[a + 2], d = Math.hypot(dx, dy, dz) || 1e-6, k = (d - SEG) / d;
            if (n === 1) { X[b] -= dx * k; X[b + 1] -= dy * k; X[b + 2] -= dz * k; } else { X[a] += dx * k * 0.5; X[a + 1] += dy * k * 0.5; X[a + 2] += dz * k * 0.5; X[b] -= dx * k * 0.5; X[b + 1] -= dy * k * 0.5; X[b + 2] -= dz * k * 0.5; }
          }
          // スカートの外側へ
          for (let n = 1; n < NN; n++) {
            const b = o0 + n * 3; skirt.sample([X[b], X[b + 1], X[b + 2]], smp);
            const d = (X[b] - smp[0]) * smp[3] + (X[b + 1] - smp[1]) * smp[4] + (X[b + 2] - smp[2]) * smp[5] - 0.008;
            if (d < 0) { X[b] -= smp[3] * d; X[b + 1] -= smp[4] * d; X[b + 2] -= smp[5] * d; }
          }
        }
      }
      inited = true;
    },
    write(invRot) {
      const e = invRot.elements;
      for (let r = 0; r < NR; r++) for (let n = 0; n < NN; n++) {
        const o = (r * NN + n) * 3, a = (r * NN + Math.max(n - 1, 0)) * 3, b = (r * NN + Math.min(n + 1, NN - 1)) * 3;
        let tx = X[b] - X[a], ty = X[b + 1] - X[a + 1], tz = X[b + 2] - X[a + 2]; const tl = 1 / (Math.hypot(tx, ty, tz) || 1); tx *= tl; ty *= tl; tz *= tl;
        // 幅方向 = 接線 × 外向き
        let sx = ty * _o[2] - tz * _o[1], sy = tz * _o[0] - tx * _o[2], sz = tx * _o[1] - ty * _o[0]; const sl = 1 / (Math.hypot(sx, sy, sz) || 1); sx *= sl; sy *= sl; sz *= sl;
        const nx = sy * tz - sz * ty, ny = sz * tx - sx * tz, nz = sx * ty - sy * tx;
        const f = n / (NN - 1), w = 0.012 * (1 - 0.25 * f) * (n === NN - 1 ? 0.55 : 1), th = 0.0011;
        const cs = [[w, th], [-w, th], [-w, -th], [w, -th]];
        for (let c = 0; c < 4; c++) {
          const x = X[o] + sx * cs[c][0] + nx * cs[c][1], y = X[o + 1] + sy * cs[c][0] + ny * cs[c][1], z = X[o + 2] + sz * cs[c][0] + nz * cs[c][1];
          const t = ((r * NN + n) * 4 + c) * 3;
          pos[t] = e[0] * x + e[3] * y + e[6] * z; pos[t + 1] = e[1] * x + e[4] * y + e[7] * z; pos[t + 2] = e[2] * x + e[5] * y + e[8] * z;
        }
      }
      g.attributes.position.needsUpdate = true; g.computeVertexNormals();
    },
    setOut(v) { _o[0] = v[0]; _o[1] = v[1]; _o[2] = v[2]; },
    shift(dx, dy, dz) { for (let i = 0; i < X.length; i += 3) { X[i] += dx; X[i + 1] += dy; X[i + 2] += dz; Xo[i] += dx; Xo[i + 1] += dy; Xo[i + 2] += dz; } },
    reset() { inited = false; },
  };
}
const _o = [0, 0, -1];

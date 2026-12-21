// 巨大な布：粒子の格子（周方向は輪）を位置ベースで解き、位置テクスチャから GPU でなめらかな面にする
import * as THREE from '../lib/three.module.js';
const { sin, cos, sqrt, min, max, abs, floor, hypot, atan2, PI, exp } = Math;
const TAU = PI * 2;

// 布どうし・地面の「積もり」を表す粗い高さ場
export class PileField {
  constructor(size = 30, n = 72) {
    this.n = n; this.size = size; this.inv = n / size;
    this.count = new Uint16Array(n * n); this.top = new Float32Array(n * n);
    this.countPrev = new Uint16Array(n * n); this.topPrev = new Float32Array(n * n);
  }
  begin() { const a = this.count; this.count = this.countPrev; this.countPrev = a; const b = this.top; this.top = this.topPrev; this.topPrev = b; this.count.fill(0); this.top.fill(0); }
  idx(x, z) { const n = this.n; let i = floor((x + this.size / 2) * this.inv), j = floor((z + this.size / 2) * this.inv); if (i < 0) i = 0; else if (i >= n) i = n - 1; if (j < 0) j = 0; else if (j >= n) j = n - 1; return j * n + i; }
  add(x, y, z) { const k = this.idx(x, z); this.count[k]++; if (y > this.top[k]) this.top[k] = y; }
  // なめらかに補間した「前フレームの上面」
  topAt(x, z) {
    const n = this.n, fx = (x + this.size / 2) * this.inv - 0.5, fz = (z + this.size / 2) * this.inv - 0.5;
    let i = floor(fx), j = floor(fz); const tx = fx - i, tz = fz - j;
    if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 0;
    const t = this.topPrev, k = j * n + i;
    return (t[k] * (1 - tx) + t[k + 1] * tx) * (1 - tz) + (t[k + n] * (1 - tx) + t[k + n + 1] * tx) * tz;
  }
  densAt(x, z) { return this.countPrev[this.idx(x, z)]; }
}

export class Cloth {
  constructor(NU, NV, o) {
    this.NU = NU; this.NV = NV; const N = this.N = NU * NV;
    this.o = o;
    this.pos = new Float32Array(N * 3); this.prev = new Float32Array(N * 3);
    this.tex = new Float32Array(N * 4);
    this.free = new Uint8Array(NV);              // 行ごとに 0=留めてある 1=自由
    this.loose = new Float32Array(NV);           // 行のゆるみ 0=壁 1=ほどけた 2=ドレス
    this.restU = new Float32Array(NV); this.restV = new Float32Array(NV);
    this.rU = [new Float32Array(NV), new Float32Array(NV), new Float32Array(NV)];
    this.rV = [new Float32Array(NV), new Float32Array(NV), new Float32Array(NV)];
    this.rTarget = new Float32Array(NV);         // 地面での目標半径
    this.phi = new Float32Array(NV);             // 行ごとのねじれ角（時間差で伝わる）
    this.phiV = new Float32Array(NV);
    this.rowData = new Float32Array(NV * 4);
    this.ring = { r: 1, y: 0, rot: 0, cx: 0, cz: 0 };
    this.spread = 0;                              // 0..1 地面で外へ広がる力
    this.gravity = o.gravity ?? 9.8; this.drag = o.drag ?? 0.6; this.windAmp = o.wind ?? 1;
    this.posTex = new THREE.DataTexture(this.tex, NU, NV, THREE.RGBAFormat, THREE.FloatType);
    this.posTex.minFilter = this.posTex.magFilter = THREE.NearestFilter; this.posTex.needsUpdate = true;
    this.rowTex = new THREE.DataTexture(this.rowData, NV, 1, THREE.RGBAFormat, THREE.FloatType);
    this.rowTex.minFilter = this.rowTex.magFilter = THREE.NearestFilter; this.rowTex.needsUpdate = true;
    this.time = 0; this.bumps = []; this.spheres = o.spheres || [];
    this.active = false;
  }
  // 壁（留めてある状態）の位置を入れる
  setWall(fn) {
    const { NU, NV, pos, prev } = this; const p = [0, 0, 0];
    this.wall = new Float32Array(this.N * 3);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      fn(i / NU, j / (NV - 1), p); const k = (j * NU + i) * 3;
      pos[k] = prev[k] = this.wall[k] = p[0]; pos[k + 1] = prev[k + 1] = this.wall[k + 1] = p[1]; pos[k + 2] = prev[k + 2] = this.wall[k + 2] = p[2];
    }
    for (let j = 0; j < NV; j++) {
      const a = j * NU * 3, b = a + 3; this.rU[0][j] = hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]);
      if (j < NV - 1) { const c = a + NU * 3; this.rV[0][j] = hypot(pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]); } else this.rV[0][j] = this.rV[0][j - 1];
    }
    this.updateRest(); this.upload();
  }
  updateRest() {
    const { NV, loose, rU, rV, restU, restV, rowData } = this;
    for (let j = 0; j < NV; j++) {
      const l = loose[j], a = l < 1 ? 0 : 1, t = l < 1 ? l : l - 1;
      const s = t * t * (3 - 2 * t);
      restU[j] = rU[a][j] + (rU[a + 1 > 2 ? 2 : a + 1][j] - rU[a][j]) * s;
      restV[j] = rV[a][j] + (rV[a + 1 > 2 ? 2 : a + 1][j] - rV[a][j]) * s;
      rowData[j * 4] = restU[j]; rowData[j * 4 + 1] = restV[j]; rowData[j * 4 + 2] = l; rowData[j * 4 + 3] = this.phiV[j];
    }
    this.rowTex.needsUpdate = true;
  }
  upload() {
    const { N, pos, tex } = this;
    for (let i = 0, k = 0, q = 0; i < N; i++, k += 3, q += 4) { tex[q] = pos[k]; tex[q + 1] = pos[k + 1]; tex[q + 2] = pos[k + 2]; }
    this.posTex.needsUpdate = true;
  }
  ringPos(i, out) { const a = TAU * (i / this.NU - 0.5) + this.ring.rot; out[0] = this.ring.cx + this.ring.r * sin(a); out[1] = this.ring.y; out[2] = this.ring.cz + this.ring.r * cos(a); }

  step(dt, env) {
    if (!this.active) return;
    const { NU, NV, pos, prev, free, restU, restV, o } = this;
    this.time += dt; const t = this.time;
    const g = this.gravity * dt * dt, damp = exp(-this.drag * dt);
    const coreR = o.coreR, pile = env.pile, floorFn = env.floor, wind = env.wind, tp = [0, 0, 0];
    // ねじれの伝播：上の行を時間差で追う
    {
      const ph = this.phi, pv = this.phiV; const rot = this.ring.rot;
      let up = rot;
      for (let j = 0; j < NV; j++) {
        const tau = o.twistTau(j / (NV - 1));
        const old = ph[j]; ph[j] += (up - ph[j]) * (1 - exp(-dt / tau));
        pv[j] += ((ph[j] - old) / dt - pv[j]) * (1 - exp(-dt * 6));
        up = ph[j];
      }
    }
    // 上端の輪
    for (let i = 0; i < NU; i++) { this.ringPos(i, tp); const k = i * 3; pos[k] = tp[0]; pos[k + 1] = tp[1]; pos[k + 2] = tp[2]; prev[k] = tp[0]; prev[k + 1] = tp[1]; prev[k + 2] = tp[2]; }
    const spread = this.spread, bumps = this.bumps;
    // 積分と外力
    for (let j = 1; j < NV; j++) {
      if (!free[j]) continue;
      const v = j / (NV - 1), rT = this.rTarget[j], phj = this.phi[j], pvj = this.phiV[j];
      const lightness = o.light ?? 0;
      for (let i = 0; i < NU; i++) {
        const k = (j * NU + i) * 3;
        let x = pos[k], y = pos[k + 1], z = pos[k + 2];
        let vx = (x - prev[k]) * damp, vy = (y - prev[k + 1]) * damp, vz = (z - prev[k + 2]) * damp;
        // 風（位置と時間でゆっくり変わる）
        const wph = x * 0.31 + z * 0.27 + t * 0.9, w2 = y * 0.4 - t * 1.3 + i * 0.05;
        const wa = wind * this.windAmp * dt * dt;
        vx += (sin(wph) * 1.4 + sin(w2) * 0.6 + 0.5) * wa; vz += (cos(wph * 0.8 + 1.7) * 1.2 + cos(w2 * 1.3) * 0.5) * wa; vy += sin(wph * 1.3 + w2) * 0.7 * wa;
        vy -= g * (1 - lightness * 0.6);
        // 落下の終端速度（布は空気をはらむ）
        const vt = (o.vTerm ?? 9) * dt; if (vy < -vt) vy = -vt;
        prev[k] = x; prev[k + 1] = y; prev[k + 2] = z;
        x += vx; y += vy; z += vz;
        // 地面近くで外へ流す／方位を保つ
        const r = hypot(x, z) + 1e-6;
        if (spread > 0 && y < 2.2) {
          const near = 1 - min(1, max(0, (y - 0.4) / 1.8));
          const want = rT - r;
          if (want > 0) { const m = min(want, (o.spreadSpeed ?? 4.5) * dt) * spread * near; x += x / r * m; z += z / r * m; }
          else if (want < -0.6 && rT > 0) { const m = max(want + 0.6, -2 * dt) * spread * near; x += x / r * m; z += z / r * m; }
          // 方位
          const aT = TAU * (i / NU - 0.5) + phj; let da = aT - atan2(x, z); da -= TAU * Math.round(da / TAU);
          const m2 = da * min(1, 2.2 * dt) * spread * near * 0.8;
          const cs = cos(m2), sn = sin(m2); const nx = x * cs + z * sn, nz = -x * sn + z * cs; x = nx; z = nz;
        }
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      }
    }
    // 拘束（上から下へ：引っぱりにだけ効く）
    const it = o.iterations ?? 3;
    for (let n = 0; n < it; n++) {
      for (let j = 1; j < NV; j++) {
        if (!free[j]) continue;
        const L = restV[j - 1], LU = restU[j], upFree = j > 1 && free[j - 1] ? 1 : 0, wUp = upFree ? 0.5 : 0;
        const row = j * NU * 3, rowUp = (j - 1) * NU * 3;
        for (let i = 0; i < NU; i++) {
          const k = row + i * 3, ku = rowUp + i * 3;
          let dx = pos[k] - pos[ku], dy = pos[k + 1] - pos[ku + 1], dz = pos[k + 2] - pos[ku + 2];
          const d = sqrt(dx * dx + dy * dy + dz * dz);
          if (d > L) { const s = (d - L) / d; pos[k] -= dx * s * (1 - wUp); pos[k + 1] -= dy * s * (1 - wUp); pos[k + 2] -= dz * s * (1 - wUp); pos[ku] += dx * s * wUp; pos[ku + 1] += dy * s * wUp; pos[ku + 2] += dz * s * wUp; }
        }
        for (let i = 0; i < NU; i++) {
          const k = row + i * 3, k2 = row + ((i + 1) % NU) * 3;
          let dx = pos[k2] - pos[k], dy = pos[k2 + 1] - pos[k + 1], dz = pos[k2 + 2] - pos[k + 2];
          const d = sqrt(dx * dx + dy * dy + dz * dz);
          if (d > LU) { const s = (d - LU) / d * 0.5; pos[k] += dx * s; pos[k + 1] += dy * s; pos[k + 2] += dz * s; pos[k2] -= dx * s; pos[k2 + 1] -= dy * s; pos[k2 + 2] -= dz * s; }
          else if (d < LU * 0.12 && d > 1e-5) { const s = (d - LU * 0.12) / d * 0.5; pos[k] += dx * s; pos[k + 2] += dz * s; pos[k2] -= dx * s; pos[k2 + 2] -= dz * s; }
        }
        // 下が留めてある行なら、下からも引く
        if (j < NV - 1 && !free[j + 1]) {
          const Ld = restV[j], rowD = (j + 1) * NU * 3;
          for (let i = 0; i < NU; i++) {
            const k = row + i * 3, kd = rowD + i * 3;
            let dx = pos[k] - pos[kd], dy = pos[k + 1] - pos[kd + 1], dz = pos[k + 2] - pos[kd + 2];
            const d = sqrt(dx * dx + dy * dy + dz * dz);
            if (d > Ld) { const s = (d - Ld) / d; pos[k] -= dx * s; pos[k + 1] -= dy * s; pos[k + 2] -= dz * s; }
          }
        }
      }
    }
    // 上の輪からの長さの上限（伸びきらないように）
    {
      let Ls = 0;
      for (let j = 1; j < NV; j++) {
        Ls += restV[j - 1];
        if (!free[j]) continue;
        const row = j * NU * 3, Lm = Ls * 1.02;
        for (let i = 0; i < NU; i++) {
          const k = row + i * 3, ku = i * 3;
          const dx = pos[k] - pos[ku], dy = pos[k + 1] - pos[ku + 1], dz = pos[k + 2] - pos[ku + 2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > Lm * Lm) { const s = Lm / sqrt(d2); pos[k] = pos[ku] + dx * s; pos[k + 1] = pos[ku + 1] + dy * s; pos[k + 2] = pos[ku + 2] + dz * s; }
        }
      }
    }
    // 衝突：芯（ドレスの型）・地面と積もり・街灯
    const off = o.surfaceOffset ?? 0, sph = this.spheres, ns = sph.length;
    for (let j = 1; j < NV; j++) {
      if (!free[j]) continue;
      const pvj = abs(this.phiV[j]), phj = this.phi[j];
      for (let i = 0; i < NU; i++) {
        const k = (j * NU + i) * 3;
        let x = pos[k], y = pos[k + 1], z = pos[k + 2];
        const r = hypot(x, z) + 1e-6;
        const cr = coreR(y) + off;
        if (r < cr) {
          const s = cr / r; x *= s; z *= s;
          // 芯との摩擦
          prev[k + 1] += (y - prev[k + 1]) * 0.12; prev[k] += (x - prev[k]) * 0.3; prev[k + 2] += (z - prev[k + 2]) * 0.3;
        }
        for (let q = 0; q < ns; q++) {
          const S = sph[q]; const dx = x - S[0], dy = y - S[1], dz = z - S[2]; const rr = S[3] + off;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < rr * rr) { const d = sqrt(d2) + 1e-6, s = rr / d; x = S[0] + dx * s; y = S[1] + dy * s; z = S[2] + dz * s; }
        }
        let fl = floorFn(x, z) + 0.03 + off;
        if (pile) {
          if (o.onTopOf) fl = max(fl, o.onTopOf.topAt(x, z) + 0.05);
          else { const c = pile.densAt(x, z); if (c > 3) fl += min(1.4, (c - 3) * 0.05); }
        }
        // 回ると起きる大波：行の角速度に比例して床が盛り上がる
        if (pvj > 0.02 && r > 2.6) {
          const a = atan2(x, z) - phj;
          let hump = 0;
          for (let b = 0; b < bumps.length; b++) { const B = bumps[b]; let da = a - B[0]; da -= TAU * Math.round(da / TAU); hump += B[1] * exp(-da * da / (B[2] * B[2])); }
          fl += (hump + 0.25) * min(1, pvj * 0.7) * min(1, (r - 2.6) / 2.5);
        }
        if (y < fl) {
          y = fl;
          // 地面の摩擦
          prev[k] += (x - prev[k]) * 0.35; prev[k + 2] += (z - prev[k + 2]) * 0.35; prev[k + 1] = y - (y - prev[k + 1]) * 0.2;
        }
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
        if (o.writePile && y < fl + 0.25 && r > cr + 0.15) o.writePile.add(x, y, z);
      }
    }
  }
}

// ひだの高さ（頂点でも画素でも同じ式を使う。画素側で面の向きを作るので、粗い格子でもなめらかに見える）
export const GLSL_PLEAT = /* glsl */`
uniform vec4 uPleat; uniform vec2 uPleat2; uniform float uTimeC;
float cHash(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
float cNoise(float x){ float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(cHash(i), cHash(i + 1.), f); }
float cNoiseP(float x, float per){ x *= per; float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(cHash(mod(i, per)), cHash(mod(i + 1., per)), f); }
float pleatH(vec2 uv, vec4 amp){
  float sx = sin(uv.x * 6.2832);
  float jit = cNoiseP(uv.x, 37.) * 2.4 + cNoise(uv.y * 9. + sx) * 1.2;
  float wob = (cNoise(uv.y * 13. + 3. * sx) - .5) * 5. + (cNoise(uv.y * 31. - 2. * sx) - .5) * 2.;
  float p1 = uv.x * uPleat.x * 6.2832 + jit + wob * .6, p2 = uv.x * uPleat.y * 6.2832 + jit * 2.3 + wob;
  float q1 = uv.y * uPleat2.x * 6.2832 + cNoiseP(uv.x, 23.) * 6. + cNoiseP(uv.x, 61.) * 4. * cNoise(uv.y * 4.);
  float hp = uv.x * uPleat2.y * 6.2832 + cNoiseP(uv.x, 51.) * 3. + uTimeC * .6;
  return amp.x * (1. + sin(p1)) + amp.y * (1. + sin(p2)) + amp.z * (1. + sin(q1)) + amp.w * (1. + sin(hp));
}`;
// 位置テクスチャ → なめらかな面（双3次 B スプライン）＋ひだの合成。頂点シェーダ用
export const GLSL_CLOTH_VERT = /* glsl */`
uniform sampler2D uPos; uniform sampler2D uRow; uniform vec2 uGrid; uniform float uHem;
varying vec2 vCuv; varying vec4 vAmp; varying vec3 vWp; varying float vLoose; varying float vEx;
${GLSL_PLEAT}
vec4 bsW(float t){ float t2 = t * t, t3 = t2 * t; return vec4(1. - 3. * t + 3. * t2 - t3, 4. - 6. * t2 + 3. * t3, 1. + 3. * t + 3. * t2 - 3. * t3, t3) / 6.; }
vec4 bsD(float t){ float t2 = t * t; return vec4(-(1. - t) * (1. - t), 3. * t2 - 4. * t, 1. + 2. * t - 3. * t2, t2) * .5; }
void clothEval(vec2 uv, out vec3 P, out vec3 N, out vec4 amp, out float loose, out float ex){
  float fu = uv.x * uGrid.x, fv = uv.y * (uGrid.y - 1.);
  float iu = floor(fu), iv = floor(fv), tu = fu - iu, tv = fv - iv;
  vec4 wu = bsW(tu), du = bsD(tu), wv = bsW(tv), dv = bsD(tv);
  vec3 Tu = vec3(0.), Tv = vec3(0.); P = vec3(0.);
  for (int b = 0; b < 4; b++) {
    int y = clamp(int(iv) + b - 1, 0, int(uGrid.y) - 1);
    vec3 rp = vec3(0.), rd = vec3(0.);
    for (int a = 0; a < 4; a++) {
      int x = int(mod(iu + float(a) - 1. + uGrid.x, uGrid.x));
      vec3 p = texelFetch(uPos, ivec2(x, y), 0).xyz; rp += p * wu[a]; rd += p * du[a];
    }
    P += rp * wv[b]; Tu += rd * wv[b]; Tv += rp * dv[b];
  }
  int r0 = int(clamp(iv, 0., uGrid.y - 1.)), r1 = int(clamp(iv + 1., 0., uGrid.y - 1.));
  vec4 row = mix(texelFetch(uRow, ivec2(r0, 0), 0), texelFetch(uRow, ivec2(r1, 0), 0), tv);
  loose = row.z;
  N = normalize(cross(Tv, Tu));
  float lu = length(Tu), lv = length(Tv);
  float lf = smoothstep(.05, .6, loose);
  // 余った布の量（周方向・たて方向）
  float exU = clamp(row.x / max(lu, row.x * .18) - 1., 0., 4.) * lf;
  float exV = clamp(row.y / max(lv, row.y * .18) - 1., 0., 3.) * lf;
  // ひだの細かさは、その行の布の周長で決める（塔のまわりは大きく、広場では細かく）
  float w = row.x * uGrid.x, sq = sqrt(exU);
  vec2 nn = uPleat.xy, lam = w / nn;
  vec2 lg = log(lam / uPleat.w); vec2 wt = exp(-lg * lg * 1.6); wt /= (wt.x + wt.y + 1e-4);
  vec2 aa = min(lam / 3.1416 * sq * .5, lam * .3) * wt;
  // 腰のように強く絞られた所では、じっさいの周長に入るぶんだけの深さにする（とがらせない）
  aa = min(aa, lu * uGrid.x / nn * .7);
  float lamV = row.y * (uGrid.y - 1.) / uPleat2.x;
  float b1 = min(lamV / 3.1416 * sqrt(exV) * .45, lamV * .28);
  b1 = min(b1, lu * uGrid.x * .02);     // 細く絞られた所（半径の 1/8 まで）では横じわも浅く
  float hm = smoothstep(1. - uHem, 1., uv.y) * step(1.5, loose);
  float ha = hm * hm * w / uPleat2.y * .3;
  amp = vec4(aa, b1, ha);
  ex = min(1., exU + exV);
  P += N * pleatH(uv, amp);
}`;

// 布の描画用の格子（uv だけ持つ。位置は頂点シェーダで決める）
export function clothGrid(NU, NV, mulU = 4, mulV = 4) {
  const nu = NU * mulU, nv = (NV - 1) * mulV;
  const g = new THREE.BufferGeometry();
  const uv = new Float32Array((nu + 1) * (nv + 1) * 2), posA = new Float32Array((nu + 1) * (nv + 1) * 3);
  let q = 0;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { uv[q++] = i / nu; uv[q++] = j / nv; }
  const idx = new Uint32Array(nu * nv * 6); q = 0;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
  }
  g.setAttribute('position', new THREE.BufferAttribute(posA, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5, 0), 40);
  return g;
}

// 画素側：ひだの高さから面の向きを作る
export const GLSL_CLOTH_FRAG = /* glsl */`
varying vec2 vCuv; varying vec4 vAmp; varying vec3 vWp; varying float vLoose; varying float vEx;
${GLSL_PLEAT}
vec3 bumpN(vec3 N, vec3 pos, float h){
  vec3 dpx = dFdx(pos), dpy = dFdy(pos); float hx = dFdx(h), hy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2);
  return normalize(abs(det) * N - g);
}
// x: ひだの中での高さ(-1 谷 … +1 山), y: 余りの量, z: ひだの高さ[m]
vec3 clothFold(){
  float a = vAmp.x + vAmp.y + vAmp.z + vAmp.w + 1e-4, h = pleatH(vCuv, vAmp);
  return vec3(h / a - 1., vEx, h);
}`;
// 標準マテリアルの頂点シェーダに布の評価を差し込む
export function injectCloth(sh, U) {
  Object.assign(sh.uniforms, U);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\n' + GLSL_CLOTH_VERT + '\nvec3 cP; vec3 cN;')
    .replace('#include <beginnormal_vertex>', `
      vec4 cAmp; float cLoose, cEx;
      clothEval(uv, cP, cN, cAmp, cLoose, cEx);
      vCuv = uv; vAmp = cAmp; vLoose = cLoose; vEx = cEx;
      vec3 objectNormal = cN;
      #ifdef USE_TANGENT
        vec3 objectTangent = vec3(1., 0., 0.);
      #endif`)
    .replace('#include <begin_vertex>', 'vec3 transformed = cP; vWp = (modelMatrix * vec4(cP, 1.)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL_CLOTH_FRAG);
}

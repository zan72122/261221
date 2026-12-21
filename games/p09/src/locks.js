// 部屋いっぱいの長い髪: 毛束（ロック）ごとに道すじを計算し、GPU のテクスチャへ書く。
// 1本の毛束 = 平たくならんだ数本の毛すじ。状態: 毛玉の中（もつれ）→ とかされて床の川 → 窓の外へ流れる
import { THREE, makeMat, GLSL_COMMON, G, rng } from './gl.js';
import { GLSL_HAIR } from './hairshade.js';
import { HAIR_COL } from './princess/hair.js';
import { Path, newPathOut } from './path.js';
import { ROOM } from './room.js';
import { headScale } from './princess/rig.js';

export const NL = 28, NP = 256, NSUB = 5, SIDES = 6;
export const LOCK_LEN = 10.0;
const sst = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

function lockMaterial(posTex, frmTex) {
  return makeMat({
    uniforms: { ...HAIR_COL, uPos: { value: posTex }, uFrm: { value: frmTex }, uTexSize: { value: new THREE.Vector2(NP, NL) }, uLockOrder: { value: 0.6 }, uMess: { value: 0 } },
    vertexShader: /* glsl */`
      ${GLSL_COMMON}
      uniform sampler2D uPos, uFrm; uniform vec2 uTexSize; uniform float uLockOrder, uMess;
      attribute vec4 aL;
      varying vec3 vT, vN, vM, vW; varying vec4 vH; varying float vAo, vOrder;
      vec4 tx(sampler2D t, float j, float i){ return texture2D(t, (vec2(clamp(j, 0.0, uTexSize.x - 1.0), i) + 0.5) / uTexSize); }
      void main(){
        float i = aL.x, j = aL.y, k = aL.z, an = aL.w * 6.2831853;
        vec4 P = tx(uPos, j, i);
        vec3 Pp = tx(uPos, j - 1.0, i).xyz, Pn = tx(uPos, j + 1.0, i).xyz;
        vec3 T = normalize(Pn - Pp + 1e-6);
        vec4 F = tx(uFrm, j, i);
        vec3 M = normalize(F.xyz - T * dot(F.xyz, T) + 1e-6);
        vec3 B = cross(T, M);
        float w = F.w;
        float wound = floor(P.w / 1000.0) / 100.0, ao = mod(P.w, 1000.0) / 100.0;
        float t = j / (uTexSize.x - 1.0);
        float mess = saturate(wound * 0.9 + uMess);
        float hk = hash21(vec2(i, k));
        float lat = (k - 2.0) / 2.0 * w * 0.80;
        lat *= 1.0 - 0.55 * smoothstep(0.86, 1.0, t);
        lat += sin(j * 0.21 + k * 2.1 + i) * w * (0.08 + 0.35 * mess);
        float up = (1.0 - abs(k - 2.0) / 2.0) * w * 0.20 + (hk - 0.5) * w * (0.15 + 0.5 * mess) + sin(j * 0.37 + k * 1.7) * w * 0.25 * mess;
        vec3 c = P.xyz + B * lat + M * up;
        float rs = w * 0.25 * (0.85 + 0.3 * hk) * (1.0 - 0.6 * smoothstep(0.9, 1.0, t));
        float fl = 0.5;
        vec3 off = B * cos(an) * rs + M * sin(an) * rs * fl;
        vec3 nrm = normalize(B * cos(an) * fl + M * sin(an));
        vec3 wp = c + off;
        vW = wp; vT = T; vN = nrm; vM = M;
        vH = vec4(aL.w, j * 0.04 * ${(LOCK_LEN / NP * 25).toFixed(4)}, i * 5.0 + k + 0.37, t);
        vAo = ao * mix(1.0, 0.75, abs(k - 2.0) / 2.0 * 0.0 + (1.0 - (up / max(w, 1e-4) + 0.3)) * 0.4);
        vOrder = mix(uLockOrder, 0.12, mess);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_HAIR}
      varying vec3 vT, vN, vM, vW; varying vec4 vH; varying float vAo, vOrder;
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        vec3 T = normalize(vT), N0 = normalize(vN), M = normalize(vM);
        vec3 N = normalize(mix(N0, M, mix(0.35, 0.65, vOrder)));
        N = normalize(N - T * dot(N, T));
        float side = dot(N0, M) * 0.5 + 0.5;
        float ao = saturate(vAo) * mix(0.55, 1.0, side);
        float dIn = sunDepthIn(vW, 1.4);
        vec3 col = hairShade(T, N, V, vW, vH.x, vH.y, vH.z, 0.15 + 0.6 * vH.w, dIn, ao, vOrder);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

export class Locks {
  constructor(princess) {
    this.P = princess;
    this.pos = new Float32Array(NP * NL * 4); this.frm = new Float32Array(NP * NL * 4);
    this.posTex = new THREE.DataTexture(this.pos, NP, NL, THREE.RGBAFormat, THREE.FloatType); this.posTex.needsUpdate = true;
    this.frmTex = new THREE.DataTexture(this.frm, NP, NL, THREE.RGBAFormat, THREE.FloatType); this.frmTex.needsUpdate = true;
    for (const t of [this.posTex, this.frmTex]) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; }
    this.mat = lockMaterial(this.posTex, this.frmTex);
    this.mesh = new THREE.Mesh(this.buildGeometry(), this.mat); this.mesh.frustumCulled = false;
    // 状態
    this.lam = new Float32Array(NL).fill(1); this.lamT = new Float32Array(NL).fill(1);
    this.flowT1 = 0; this.flowK = 0;                 // 窓へ流れた量（ロープの進んだ長さ m）
    this.wind = 0; this.swirl = 0;
    this.B = new THREE.Vector3(0.66, 0, 0.50);      // 毛玉の中心（床）
    this.Rmax = 0.30; this.R = 0;
    const R = rng(91);
    this.seed = Array.from({ length: NL }, () => R());
    this.layer = Array.from({ length: NL }, () => R());
    this.offs = Array.from({ length: NL }, (_, i) => (i / (NL - 1) - 0.5) + (R() - 0.5) * 0.03);
    this.buildPaths();
    this.o = newPathOut(); this.o2 = newPathOut(); this.o3 = newPathOut();
    this.v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.exitDir = new THREE.Vector3();
  }
  buildGeometry() {
    const nv = NL * NSUB * NP * SIDES;
    const aL = new Float32Array(nv * 4); const idx = new Uint32Array(NL * NSUB * (NP - 1) * SIDES * 6);
    let v = 0, q = 0;
    for (let i = 0; i < NL; i++) for (let k = 0; k < NSUB; k++) {
      const base = v;
      for (let j = 0; j < NP; j++) for (let s = 0; s < SIDES; s++) { aL[v * 4] = i; aL[v * 4 + 1] = j; aL[v * 4 + 2] = k; aL[v * 4 + 3] = s / SIDES; v++; }
      for (let j = 0; j < NP - 1; j++) for (let s = 0; s < SIDES; s++) {
        const s1 = (s + 1) % SIDES, a = base + j * SIDES, b = a + SIDES;
        idx[q++] = a + s; idx[q++] = a + s1; idx[q++] = b + s; idx[q++] = a + s1; idx[q++] = b + s1; idx[q++] = b + s;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    g.setAttribute('aL', new THREE.BufferAttribute(aL, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, idx.length);
    return g;
  }
  // 道すじ（世界の座標）
  buildPaths(meadowAng = 0) {
    this.meadowAng = meadowAng;
    const root = this.P.root; root.updateMatrixWorld();
    const M = root.matrixWorld;
    const W = (x, y, z) => headScale(new THREE.Vector3(x, y, z)).applyMatrix4(M).toArray();
    const Wd = (x, y, z) => new THREE.Vector3(x, y, z).transformDirection(M).toArray();
    const Wf = (x, z) => { const v = new THREE.Vector3(x, 0, z).applyMatrix4(M); return [v.x, 0.010, v.z]; };   // 姫のうしろの床
    const B = this.B;
    // 姫 → 毛玉（毛束ごとに少しずつ横へずらす）
    this.inPaths = [];
    for (let i = 0; i < NL; i++) {
      const o = this.offs[i];
      const pts = [W(o * 0.10, -0.045, -0.085), W(o * 0.13, -0.16, -0.112), W(o * 0.17, -0.34, -0.128), W(o * 0.22, -0.56, -0.20), W(o * 0.30 + 0.04, -0.86, -0.30), W(o * 0.34 + 0.10, -1.068, -0.40),
        Wf(0.245 + o * 0.30, -0.465 - o * 0.05), Wf(0.566 + o * 0.08, -0.126 + o * 0.12), [B.x + o * 0.10, 0.012, B.z - 0.28], [B.x + o * 0.04, 0.012, B.z]];
      const ups = [Wd(0, 0.2, -1), Wd(0, 0.15, -1), Wd(0, 0.1, -1), Wd(0, 0.3, -1), Wd(0, 0.6, -0.8), [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]];
      this.inPaths.push(new Path(pts, ups, 0.012));
    }
    this.backLen = this.inPaths[0].length * 0.42;
    // 毛玉 → 床の川（部屋をぐるりと）
    const c = ROOM.c, rr = 1.85;
    const riv = [[B.x, 0.012, B.z], [B.x - 0.12, 0.012, B.z + 0.32], [0.30, 0.012, 1.30]];
    const a0 = Math.atan2(0.30 - c.x, 1.30 - c.z);
    for (let k = 1; k <= 10; k++) { const a = a0 - k * 0.42; const r = rr - 0.10 * Math.sin(k * 1.3); riv.push([c.x + Math.sin(a) * r, 0.012, c.z + Math.cos(a) * r]); }
    this.river = new Path(riv, null, 0.02);
    // 毛玉 → 窓 → 塔の外の壁 → 草原
    const wc = ROOM.winCenter, sill = ROOM.sill, xi = c.x + ROOM.rIn, xo = c.x + ROOM.rOut;
    const g = ROOM.ground;
    const win = [[B.x, 0.012, B.z], [B.x + 0.10, 0.03, B.z - 0.25], [xi - 0.22, 0.02, wc.z + 0.05], [xi - 0.03, 0.12, wc.z], [xi - 0.03, sill - 0.12, wc.z], [xi + 0.05, sill + 0.03, wc.z], [xo - 0.05, sill + 0.03, wc.z], [xo + 0.06, sill - 0.10, wc.z],
      [xo + 0.05, sill - 1.5, wc.z], [xo + 0.05, g + 2.0, wc.z], [xo + 0.10, g + 0.10, wc.z]];
    // 草原: 塔の根もとから、周回ごとに少しずつちがう向きへ
    { const ca = Math.cos(meadowAng), sa = Math.sin(meadowAng); const M = (dx, dz) => [xo + 0.10 + dx * ca - dz * sa, g + 0.02, wc.z + dx * sa + dz * ca];
      win.push(M(0.8, 0.15), M(2.6, 0.55 + 0.4 * Math.sin(meadowAng * 3)), M(4.6, 0.9 - 0.5 * Math.sin(meadowAng * 2)), M(6.4, 1.2)); }
    const wup = [[0, 1, 0], [0, 1, 0], [0, 1, 0], [-1, 0.2, 0], [-1, 0, 0], [0, 1, 0], [0, 1, 0], [1, 0.4, 0], [1, 0, 0], [1, 0, 0], [1, 0.5, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]];
    this.winPath = new Path(win, wup, 0.03);
    this.groundS = 0; this.sillS = 0;
    { const o = newPathOut(); let sill = false; for (let s = 0; s < this.winPath.length; s += 0.01) { this.winPath.eval(s, o); if (!sill && o.p.y > ROOM.sill - 0.02 && o.p.x > xi - 0.08) { this.sillS = s; sill = true; } if (o.p.y < g + 0.3) { this.groundS = s; break; } } }
    this.flowLen = this.winPath.length;
    this.tipD = new Float32Array(NL);
    // ロープ全体が落ちつくまでの長さ（毛先がいちばん長い）
    this.flowRhoMax = 5.6 + this.flowLen - this.sillS;
  }
  // 床の点 P から窓の道すじの点（dd、窓台より先なら窓台）までの空中の長さ
  airLen(P, dd, tmp) { this.winPath.eval(Math.min(dd, this.sillS), this.o3); return P.distanceTo(this.o3.p) * 1.15 + 0.05; }
  // 毛玉の中の位置
  ballPoint(i, w, out) {
    const sd = this.seed[i] * 100;
    const rref = this.Rmax * 0.62;
    const th = w / rref + sd;
    const ax = Math.sin(w * 0.55 + sd * 1.7) + 0.6 * Math.sin(w * 1.31 + sd), ay = Math.cos(w * 0.47 + sd * 2.3), az = Math.sin(w * 0.71 + sd * 0.7 + 1.0);
    const al = Math.hypot(ax, ay, az) || 1;
    const nx = ax / al, ny = ay / al, nz = az / al;
    // 軸に直交する2本
    let e1x = ny * 0.3 - nz * 0.9, e1y = nz * 0.1 - nx * 0.3, e1z = nx * 0.9 - ny * 0.1; const el = Math.hypot(e1x, e1y, e1z) || 1; e1x /= el; e1y /= el; e1z /= el;
    const e2x = ny * e1z - nz * e1y, e2y = nz * e1x - nx * e1z, e2z = nx * e1y - ny * e1x;
    const c = Math.cos(th), s = Math.sin(th);
    const g = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(w * 0.9 + sd * 3.1)) * (0.8 + 0.2 * Math.sin(w * 3.3 + sd));
    const curl = 0.012 * Math.sin(w * 31 + sd) ;
    const r = this.R * g + curl;
    out.set(this.B.x + (e1x * c + e2x * s) * r, this.R * 0.92 + (e1y * c + e2y * s) * r * 0.88, this.B.z + (e1z * c + e2z * s) * r);
    if (out.y < 0.012) out.y = 0.012;
    return g;
  }
  setTangled(on, stagger = 1.5) { for (let i = 0; i < NL; i++) this.lamT[i] = on ? 0 : 1; this.stagger = stagger; }
  // 毛玉の残り（0..1）
  remaining() { let s = 0; for (let i = 0; i < NL; i++) s += 1 - this.lam[i]; return s / NL; }
  update(dt, t) {
    // 毛束ごとの解け具合を目標へ（ほどくときは毛先が流れる速さ）
    for (let i = 0; i < NL; i++) {
      const d = this.lamT[i] - this.lam[i];
      const sp = d > 0 ? 0.55 : 0.75 * (0.6 + 0.8 * this.seed[i]);
      this.lam[i] += Math.sign(d) * Math.min(Math.abs(d), sp * dt);
    }
    const rem = this.remaining();
    this.R = this.Rmax * Math.cbrt(Math.max(rem, 0));
    this.flowK = this.flowT1 > 0 ? 1 : 0;
    const P = this.pos, F = this.frm, o = this.o, o2 = this.o2, v = this.v[0], up = this.v[1], tmp = this.v[2];
    const rootM = this.P.root.matrixWorld;
    const chestM = this.P.RIG.uMChest.value;
    const invRoot = this._inv || (this._inv = new THREE.Matrix4()); invRoot.copy(rootM).invert();
    const L = LOCK_LEN;
    for (let i = 0; i < NL; i++) this.tipD[i] = L - this.inPaths[i].length;
    for (let i = 0; i < NL; i++) {
      const ip = this.inPaths[i], Lin = ip.length;
      const lam = this.lam[i];
      const sEnter = Math.max(Lin - this.R * 0.95, 0);
      const sExit = L - lam * (L - Lin);
      const Wn = Math.max(sExit - sEnter, 0);
      const off = this.offs[i], lay = this.layer[i];
      const tipLen = L - Lin;
      for (let j = 0; j < NP; j++) {
        const s = (j / (NP - 1)) * L;
        let ao = 0.9, wound = 0, width = 0.030;
        if (s <= sEnter || (s < Lin && Wn < 1e-3)) {
          ip.eval(Math.min(s, Lin), o);
          v.copy(o.p); up.copy(o.u);
          if (s < this.backLen) {        // 背中の上は胸の動きについていく
            const k = 1 - sst(this.backLen * 0.55, this.backLen, s);
            tmp.copy(v).applyMatrix4(invRoot).applyMatrix4(chestM).applyMatrix4(rootM);
            v.lerp(tmp, k);
          }
          v.addScaledVector(up, 0.004 + 0.006 * lay * sst(this.backLen * 0.8, this.backLen * 1.2, s));
          width *= 0.62 + 0.38 * sst(0, 0.35, s);
          ao = 0.75 + 0.2 * sst(this.backLen * 0.9, this.backLen * 1.3, s);
        } else if (s <= sExit) {         // 毛玉の中
          const w = s - sEnter;
          const g = this.ballPoint(i, w, v);
          up.copy(v).sub(tmp.set(this.B.x, this.R * 0.92, this.B.z)).normalize();
          wound = 1;
          ao = 0.25 + 0.75 * sst(0.55, 1.0, g);
          // 入り口と出口はなめらかにつなぐ
          if (w < 0.22) { ip.eval(Math.min(s, Lin), o); const k = sst(0, 0.22, w); v.lerp(tmp.copy(o.p).addScaledVector(o.u, 0.006), 1 - k); up.lerp(o.u, 1 - k).normalize(); wound = k; ao = ao * k + 0.85 * (1 - k); }
          if (w > Wn - 0.25) { this.river.eval(this.R * 0.9, o); const k = sst(Wn - 0.25, Wn, w); v.lerp(tmp.copy(o.p).addScaledVector(o.s, off * 0.34), k); up.lerp(o.u, k).normalize(); wound *= 1 - k; }
        } else {                         // とかされた毛（床の川 → 窓の外）
          const d = s - sExit + this.R * 0.9, d0 = s - sExit;
          this.river.eval(d, o);
          v.copy(o.p).addScaledVector(o.s, off * 0.34 + Math.sin(d * 2.2 + i) * 0.012).addScaledVector(o.u, 0.004 + 0.011 * lay);
          up.copy(o.u);
          // ゆるやかな波
          v.addScaledVector(o.s, Math.sin(d * 1.3 - t * 0.6) * 0.03 * sst(0.3, 1.5, d));
          ao = 0.92;
          if (this.flowK > 0) {
            // 窓の外へ: 床の点 → 空中を窓へ → 窓台を越えて壁を伝い草原へ（毛先から順に、1本のロープのように滑る）
            const D = this.tipD[i], kk = this.flowLen / D;
            const dd = d0 * kk;                                  // 最後に落ちつく場所（窓の道すじの上）
            const air = this.airLen(o.p, dd, tmp);              // 空中の長さ
            const rhoF = dd >= this.sillS ? air + dd - this.sillS : air;
            const rho = Math.min(rhoF, Math.max(0, this.flowT1 - (this.flowRhoMax - rhoF)));
            if (rho > 0) {
              const P0 = this.v[3].copy(v);
              if (rho < air) {
                // 空中: 2次ベジェ（持ち上がって窓へ）
                const u = rho / air, target = dd >= this.sillS ? this.sillS : dd;
                this.winPath.eval(target, o2);
                const cx = (P0.x + o2.p.x) * 0.5, cz = (P0.z + o2.p.z) * 0.5, cy = Math.max(P0.y, o2.p.y) + 0.35 + 0.25 * Math.sin(i * 1.7);
                const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u;
                v.set(a * P0.x + b * cx + c * o2.p.x, a * P0.y + b * cy + c * o2.p.y, a * P0.z + b * cz + c * o2.p.z);
                v.addScaledVector(o2.s, off * 0.40 * u);
                up.lerp(o2.u, u).normalize();
                v.y += Math.sin(t * 2.5 + s * 3 + i) * 0.03 * Math.sin(u * Math.PI);
              } else {
                const w = dd >= this.sillS ? this.sillS + (rho - air) : dd;
                this.winPath.eval(w, o2);
                const fan = 1 + 7 * sst(this.groundS, this.groundS + 4, w);
                v.copy(o2.p).addScaledVector(o2.s, off * 0.40 * fan).addScaledVector(o2.u, 0.006 + 0.012 * lay);
                // 草原では毛先がゆるく波うつ
                v.addScaledVector(o2.s, Math.sin(w * 1.1 - t * 0.7 + i) * 0.05 * sst(this.groundS, this.groundS + 2, w));
                up.copy(o2.u);
              }
              ao = 0.95;
            }
          }
        }
        // 風
        if (this.wind > 0) { const a = this.wind * (0.3 + 0.7 * sst(0, 3, s)); v.x += Math.sin(t * 3.1 + s * 2 + i) * 0.03 * a; v.y += (0.5 + 0.5 * Math.sin(t * 2.3 + s * 3.1 + i * 2)) * 0.05 * a; v.z += Math.cos(t * 2.7 + s * 1.7 + i) * 0.03 * a; }
        width *= 1 - 0.72 * sst(L - 0.9, L, s);
        const id = (i * NP + j) * 4;
        P[id] = v.x; P[id + 1] = v.y; P[id + 2] = v.z; P[id + 3] = Math.round(wound * 100) * 1000 + Math.round(Math.min(Math.max(ao, 0), 1) * 100);
        F[id] = up.x; F[id + 1] = up.y; F[id + 2] = up.z; F[id + 3] = width;
      }
    }
    this.posTex.needsUpdate = true; this.frmTex.needsUpdate = true;
  }
  // 毛玉の表面の点（毛玉の中心からの方向 d）
  ballSurface(d, out) { return out.set(this.B.x + d.x * this.R, this.R * 0.92 + d.y * this.R * 0.88, this.B.z + d.z * this.R); }
  ballCenter(out) { return out.set(this.B.x, this.R * 0.92, this.B.z); }
}

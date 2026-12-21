// hair.js — 姫の髪: 下地のキャップ / 頭皮から結び目へ流れる数千本の毛 / 前髪 / 揺れる後れ毛 / 鎖の物理
import { THREE, G, atmo, GLSL, clamp, lerp, sat, smoothstep, mulberry32, noise1, damp } from './core.js';

const CM = 0.01;
const lin = (hex) => new THREE.Color(hex);

// 髪の色（線形）。三つ編みコースと共有する。
export const hairU = {
  uHairRoot: { value: lin('#d0a450') }, uHairMid: { value: lin('#efcb72') }, uHairTip: { value: lin('#fbeab8') },
  uHairGlow: { value: new THREE.Color(1.0, 0.78, 0.36) }, uWet: { value: 0 },
};

// 髪のシェーディング（Kajiya-Kay 型の二重ハイライト＋体積の陰＋逆光の透過）
export const HAIR_GLSL = /* glsl */`
uniform vec3 uHairRoot; uniform vec3 uHairMid; uniform vec3 uHairTip; uniform vec3 uHairGlow; uniform float uMagic; uniform float uWet;
vec3 hairBase(float t, float seed){
  vec3 c = mix(uHairRoot, uHairMid, smoothstep(0.0, 0.3, t)); c = mix(c, uHairTip, smoothstep(0.5, 1.0, t));
  return c*(0.80 + 0.40*seed);
}
// T=毛の向き N=毛の表面の法線(細かい凹凸) Nv=髪のかたまりの法線(大きな陰) V=視線
vec3 hairShade(vec3 T, vec3 N, vec3 Nv, vec3 V, vec3 base, float ao, float seed, float along){
  vec3 L = uSunDir;
  float vol = 0.22 + 0.78*clamp((dot(Nv, L) + 0.45)/1.45, 0.0, 1.0);
  float fine = 0.7 + 0.3*clamp(dot(N, L)*0.5 + 0.5, 0.0, 1.0);
  float TL = dot(T, L); float kd = sqrt(max(0.0, 1.0 - TL*TL));
  float dif = vol*fine*mix(1.0, kd, 0.25);
  vec3 H = normalize(L + V);
  vec3 T1 = normalize(T + Nv*(-0.12 + (seed - 0.5)*0.16)), T2 = normalize(T + Nv*(0.20 + (seed - 0.5)*0.16));
  float d1 = dot(T1, H), d2 = dot(T2, H);
  float s1 = pow(max(0.0, 1.0 - d1*d1), 70.0), s2 = pow(max(0.0, 1.0 - d2*d2), 11.0);
  float vis = smoothstep(-0.25, 0.45, dot(Nv, L))*(0.35 + 0.65*clamp(dot(N, V)*0.5 + 0.6, 0.0, 1.0));
  vec3 amb = mix(uAmbGround, uAmbSky, Nv.y*0.5 + 0.5)*(0.8 + 0.3*fine)*1.25;
  vec3 col = (base*uSunCol*dif + mix(base, vec3(0.92, 0.80, 0.58), 0.3)*amb)*0.3183*ao;
  col += uSunCol*(s1*vec3(1.0, 0.95, 0.86)*(0.30 + 0.5*uWet) + s2*base*0.85)*vis*ao;
  // 逆光: 輪郭の毛が透けて光る
  float rim = pow(1.0 - abs(dot(Nv, V)), 2.5)*pow(clamp(dot(V, -L)*0.5 + 0.62, 0.0, 1.0), 3.0);
  col += base*uSunCol*rim*0.55*kd;
  // 魔法の輝き: 内側から金色に。光の波が毛先へ走る
  float wave = 0.65 + 0.35*sin(along*9.0 - uTime*5.0 + seed*6.283);
  col += base*uHairGlow*uMagic*wave*(0.55 + 0.45*ao);
  return col;
}`;

function hairMaterial(vs, fs, extraU = {}) {
  return new THREE.ShaderMaterial({ uniforms: { ...atmo.u, ...hairU, ...extraU }, vertexShader: vs, fragmentShader: fs });
}

// ------------------------------------------------------------ チューブ束のジオメトリ
// strands: [{ pts: Float32Array(n*3) or [[x,y,z]...], r: (t)=>radius, seed, kind }]  → 3角断面チューブを1つに束ねる
export function buildTubes(strands, sides = 3) {
  let nv = 0, ni = 0;
  for (const s of strands) { const n = s.pts.length / 3; nv += n * sides; ni += (n - 1) * sides * 6; }
  const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 4), tan = new Int8Array(nv * 4), dat = new Uint8Array(nv * 4);
  const idx = new Uint32Array(ni);
  let v = 0, ii = 0;
  const T = [0, 0, 0], A = [0, 0, 0], B = [0, 0, 0];
  for (const s of strands) {
    const p = s.pts, n = p.length / 3, v0 = v;
    let px = 0, py = 0, pz = 1;   // 前の A（ねじれを抑える）
    for (let j = 0; j < n; j++) {
      const a = Math.max(0, j - 1) * 3, b = Math.min(n - 1, j + 1) * 3;
      T[0] = p[b] - p[a]; T[1] = p[b + 1] - p[a + 1]; T[2] = p[b + 2] - p[a + 2];
      const tl = Math.hypot(T[0], T[1], T[2]) || 1; T[0] /= tl; T[1] /= tl; T[2] /= tl;
      if (j === 0) { const ux = s.up ? s.up[0] : 0, uy = s.up ? s.up[1] : 1, uz = s.up ? s.up[2] : 0; px = ux; py = uy; pz = uz; }
      // A = 前の A を T に直交化
      let d = px * T[0] + py * T[1] + pz * T[2]; A[0] = px - T[0] * d; A[1] = py - T[1] * d; A[2] = pz - T[2] * d;
      let al = Math.hypot(A[0], A[1], A[2]);
      if (al < 1e-4) { A[0] = T[1]; A[1] = -T[0]; A[2] = 0; al = Math.hypot(A[0], A[1], A[2]) || 1; }
      A[0] /= al; A[1] /= al; A[2] /= al; px = A[0]; py = A[1]; pz = A[2];
      B[0] = T[1] * A[2] - T[2] * A[1]; B[1] = T[2] * A[0] - T[0] * A[2]; B[2] = T[0] * A[1] - T[1] * A[0];
      const t = j / (n - 1), r = s.r(t);
      for (let k = 0; k < sides; k++) {
        const ang = k / sides * Math.PI * 2 + (s.seed || 0) * 6.28, c = Math.cos(ang), sn = Math.sin(ang);
        const nx = A[0] * c + B[0] * sn, ny = A[1] * c + B[1] * sn, nz = A[2] * c + B[2] * sn;
        pos[v * 3] = p[j * 3] + nx * r; pos[v * 3 + 1] = p[j * 3 + 1] + ny * r; pos[v * 3 + 2] = p[j * 3 + 2] + nz * r;
        nrm[v * 4] = nx * 127; nrm[v * 4 + 1] = ny * 127; nrm[v * 4 + 2] = nz * 127;
        tan[v * 4] = T[0] * 127; tan[v * 4 + 1] = T[1] * 127; tan[v * 4 + 2] = T[2] * 127;
        dat[v * 4] = t * 255; dat[v * 4 + 1] = (s.seed || 0) * 255; dat[v * 4 + 2] = (s.shade === undefined ? 1 : s.shade) * 255; dat[v * 4 + 3] = (s.t0 || 0) * 255;
        v++;
      }
    }
    for (let j = 0; j < n - 1; j++) for (let k = 0; k < sides; k++) {
      const a = v0 + j * sides + k, b = v0 + j * sides + (k + 1) % sides, c = a + sides, d2 = b + sides;
      idx[ii++] = a; idx[ii++] = b; idx[ii++] = c; idx[ii++] = b; idx[ii++] = d2; idx[ii++] = c;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
  g.setAttribute('aTan', new THREE.BufferAttribute(tan, 4, true));
  g.setAttribute('aData', new THREE.BufferAttribute(dat, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

const STRAND_VS = /* glsl */`
attribute vec4 aTan; attribute vec4 aData; uniform vec3 uHeadC;
varying vec3 vT; varying vec3 vN; varying vec3 vNv; varying vec3 vW; varying vec4 vD;
void main(){
  vec4 wp = modelMatrix*vec4(position, 1.0); vW = wp.xyz; mat3 m = mat3(modelMatrix);
  vT = m*aTan.xyz; vN = m*normal.xyz; vNv = m*(position - uHeadC); vD = aData;
  gl_Position = projectionMatrix*viewMatrix*wp;
}`;
const STRAND_FS = /* glsl */`
${GLSL.atmo}
${HAIR_GLSL}
varying vec3 vT; varying vec3 vN; varying vec3 vNv; varying vec3 vW; varying vec4 vD;
void main(){
  vec3 V = normalize(cameraPosition - vW);
  vec3 T = normalize(vT), N = normalize(vN), Nv = normalize(vNv);
  float t = vD.w + vD.x*(1.0 - vD.w);
  vec3 base = hairBase(t, vD.y);
  vec3 col = hairShade(T, N, normalize(mix(Nv, N, 0.25)), V, base, mix(0.55, 1.0, vD.z), vD.y, t*3.0);
  gl_FragColor = vec4(applyAtmo(col, vW), 1.0);
}`;

const CAP_VS = /* glsl */`
attribute vec4 aExt; varying vec3 vT; varying vec3 vN; varying vec3 vW; varying vec3 vP; varying float vAO;
void main(){
  vec4 wp = modelMatrix*vec4(position, 1.0); vW = wp.xyz; vP = position; mat3 m = mat3(modelMatrix);
  vT = m*color; vN = m*normal; vAO = aExt.x;
  gl_Position = projectionMatrix*viewMatrix*wp;
}`;
const CAP_FS = /* glsl */`
${GLSL.noise}
${GLSL.atmo}
${HAIR_GLSL}
varying vec3 vT; varying vec3 vN; varying vec3 vW; varying vec3 vP; varying float vAO;
void main(){
  vec3 V = normalize(cameraPosition - vW);
  vec3 T = normalize(vT), N = normalize(vN);
  // 下地は毛束のすき間から見える奥の髪。落ち着いた色で、毛流れのつやだけ持つ
  float n2 = vnoise(vP*140.0);
  vec3 base = hairBase(0.18, 0.35 + 0.2*n2)*0.62;
  vec3 col = hairShade(T, N, N, V, base, vAO, 0.5, dot(vP, T)*30.0);
  gl_FragColor = vec4(applyAtmo(col, vW), 1.0);
}`;

// ------------------------------------------------------------ 鎖（後れ毛・三つ編みの芯）
// 頭に付いた根元から垂れる Verlet の鎖。rest があれば形を保とうとする（くせ毛）。
export class Chain {
  constructor(n, segLen, opts = {}) {
    this.n = n; this.seg = segLen;
    this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3);     // 現在 / 前
    this.rest = opts.rest || null;        // 根元の座標系での静止形 Float32Array(n*3)
    this.stiff = opts.stiff || 0;         // 形を保つ強さ(根元側) 0..1
    this.stiffTip = opts.stiffTip === undefined ? this.stiff * 0.15 : opts.stiffTip;
    this.drag = opts.drag === undefined ? 2.2 : opts.drag;     // 空気抵抗（風に乗る強さ）
    this.gravity = opts.gravity === undefined ? 9.8 : opts.gravity;
    this.damping = opts.damping === undefined ? 0.985 : opts.damping;
    this.radius = opts.radius || 0.01;
    this.inited = false;
    this._m = new THREE.Matrix4(); this._v = new THREE.Vector3();
  }
  // rootM: 根元の座標系(Matrix4 ワールド)。rest が無い時は rootM の位置から -y へ垂らす
  reset(rootM) {
    const v = this._v;
    for (let i = 0; i < this.n; i++) {
      if (this.rest) v.set(this.rest[i * 3], this.rest[i * 3 + 1], this.rest[i * 3 + 2]); else v.set(0, -i * this.seg, 0);
      v.applyMatrix4(rootM);
      this.p[i * 3] = this.q[i * 3] = v.x; this.p[i * 3 + 1] = this.q[i * 3 + 1] = v.y; this.p[i * 3 + 2] = this.q[i * 3 + 2] = v.z;
    }
    this.inited = true;
  }
  // colliders: [{a:V3,b:V3,r}]（カプセル。a==b なら球）
  step(dt, rootM, wind, colliders) {
    if (!this.inited) this.reset(rootM);
    const p = this.p, q = this.q, n = this.n, v = this._v;
    const h = Math.min(dt, 1 / 30), damp_ = Math.pow(this.damping, h * 60);
    const kd = 1 - Math.exp(-this.drag * h);
    // 根元
    if (this.rest) v.set(this.rest[0], this.rest[1], this.rest[2]); else v.set(0, 0, 0);
    v.applyMatrix4(rootM);
    // 根元が瞬間移動したら全体を連れていく（カメラ切替やワープ）
    const jx = v.x - p[0], jy = v.y - p[1], jz = v.z - p[2];
    if (jx * jx + jy * jy + jz * jz > 0.25) { for (let i = 0; i < n * 3; i += 3) { p[i] += jx; p[i + 1] += jy; p[i + 2] += jz; q[i] += jx; q[i + 1] += jy; q[i + 2] += jz; } }
    p[0] = q[0] = v.x; p[1] = q[1] = v.y; p[2] = q[2] = v.z;
    for (let i = 1; i < n; i++) {
      const o = i * 3;
      let vx = (p[o] - q[o]) * damp_, vy = (p[o + 1] - q[o + 1]) * damp_, vz = (p[o + 2] - q[o + 2]) * damp_;
      // 風（相対速度に比例する抗力）＋毛先ほど乱れる
      const gust = 1 + 0.6 * noise1(G.time * 1.7 + i * 0.37 + this.radius * 900);
      const wx = wind.x * gust, wy = wind.y * gust + 0.25 * noise1(G.time * 2.3 + i * 0.5), wz = wind.z * gust;
      vx += (wx * h - vx) * kd; vy += (wy * h - vy) * kd; vz += (wz * h - vz) * kd;
      vy -= this.gravity * h * h;
      q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2];
      p[o] += vx; p[o + 1] += vy; p[o + 2] += vz;
    }
    for (let it = 0; it < 3; it++) {
      // 形を保つ
      if (this.rest && this.stiff > 0) {
        for (let i = 1; i < n; i++) {
          const o = i * 3; v.set(this.rest[o], this.rest[o + 1], this.rest[o + 2]).applyMatrix4(rootM);
          const k = lerp(this.stiff, this.stiffTip, i / (n - 1)) * 0.5;
          p[o] += (v.x - p[o]) * k; p[o + 1] += (v.y - p[o + 1]) * k; p[o + 2] += (v.z - p[o + 2]) * k;
        }
      }
      // 長さ
      for (let i = 1; i < n; i++) {
        const o = i * 3, a = o - 3;
        let dx = p[o] - p[a], dy = p[o + 1] - p[a + 1], dz = p[o + 2] - p[a + 2];
        const d = Math.hypot(dx, dy, dz) || 1e-6, L = this.rest ? this._restLen(i) : this.seg, k = (d - L) / d;
        p[o] -= dx * k; p[o + 1] -= dy * k; p[o + 2] -= dz * k;
      }
      // 当たり
      if (colliders) for (let i = 1; i < n; i++) {
        const o = i * 3;
        for (let c = 0; c < colliders.length; c++) {
          const C = colliders[c], ax = C.a.x, ay = C.a.y, az = C.a.z, bx = C.b.x - ax, by = C.b.y - ay, bz = C.b.z - az;
          const bl = bx * bx + by * by + bz * bz;
          let t = bl > 1e-9 ? ((p[o] - ax) * bx + (p[o + 1] - ay) * by + (p[o + 2] - az) * bz) / bl : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const cx = ax + bx * t, cy = ay + by * t, cz = az + bz * t;
          let dx = p[o] - cx, dy = p[o + 1] - cy, dz = p[o + 2] - cz; const d = Math.hypot(dx, dy, dz), R = C.r + this.radius;
          if (d < R && d > 1e-6) { const k = (R - d) / d; p[o] += dx * k; p[o + 1] += dy * k; p[o + 2] += dz * k; q[o] += (p[o] - q[o]) * 0.3; q[o + 1] += (p[o + 1] - q[o + 1]) * 0.3; q[o + 2] += (p[o + 2] - q[o + 2]) * 0.3; }
        }
      }
    }
  }
  _restLen(i) { const r = this.rest, o = i * 3; return Math.hypot(r[o] - r[o - 3], r[o + 1] - r[o - 2], r[o + 2] - r[o - 1]); }
}

// 鎖に沿う毛束（CPU で毎フレーム組む。本数が少ないので軽い）
class LockMesh {
  constructor(chains, mat) {
    // chains: [{ chain, count(本数), spread(m), r(m), curl, seed }]
    this.items = []; const rnd = mulberry32(4242);
    let nv = 0, ni = 0; this.NP = 16;
    for (const c of chains) for (let k = 0; k < c.count; k++) {
      this.items.push({ c, a: rnd() * 6.283, rad: Math.sqrt(rnd()) * c.spread, seed: rnd(), ph: rnd() * 6.283, len: 0.78 + 0.22 * rnd(), r: c.r * (0.7 + 0.6 * rnd()) });
      nv += this.NP * 3; ni += (this.NP - 1) * 18;
    }
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(nv * 3); this.nrm = new Float32Array(nv * 3); this.tan = new Float32Array(nv * 4); const dat = new Uint8Array(nv * 4), idx = new Uint32Array(ni);
    let v = 0, ii = 0;
    for (const it of this.items) {
      const v0 = v;
      for (let j = 0; j < this.NP; j++) for (let k = 0; k < 3; k++) { dat[v * 4] = j / (this.NP - 1) * 255; dat[v * 4 + 1] = it.seed * 255; dat[v * 4 + 2] = 255; dat[v * 4 + 3] = 0.25 * 255; v++; }
      for (let j = 0; j < this.NP - 1; j++) for (let k = 0; k < 3; k++) { const a = v0 + j * 3 + k, b = v0 + j * 3 + (k + 1) % 3, c = a + 3, d = b + 3; idx[ii++] = a; idx[ii++] = b; idx[ii++] = c; idx[ii++] = b; idx[ii++] = d; idx[ii++] = c; }
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aTan', new THREE.BufferAttribute(this.tan, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aData', new THREE.BufferAttribute(dat, 4, true));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false;
    this._c = new Float32Array(this.NP * 3);
  }
  update() {
    const NP = this.NP, pos = this.pos, nrm = this.nrm, tan = this.tan; let v = 0;
    for (const it of this.items) {
      const ch = it.c.chain, p = ch.p, n = ch.n;
      let pax = 0, pay = 0, paz = 1;
      for (let j = 0; j < NP; j++) {
        // 鎖を Catmull-Rom で補間
        const s = (j / (NP - 1)) * it.len * (n - 1), i1 = Math.min(n - 2, Math.floor(s)), f = s - i1;
        const i0 = Math.max(0, i1 - 1), i2 = i1 + 1, i3 = Math.min(n - 1, i1 + 2);
        const f2 = f * f, f3 = f2 * f;
        const w0 = -0.5 * f3 + f2 - 0.5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1, w2 = -1.5 * f3 + 2 * f2 + 0.5 * f, w3 = 0.5 * f3 - 0.5 * f2;
        const d0 = -1.5 * f2 + 2 * f - 0.5, d1 = 4.5 * f2 - 5 * f, d2 = -4.5 * f2 + 4 * f + 0.5, d3 = 1.5 * f2 - f;
        let cx = 0, cy = 0, cz = 0, tx = 0, ty = 0, tz = 0;
        const I = [i0, i1, i2, i3], W = [w0, w1, w2, w3], D = [d0, d1, d2, d3];
        for (let k = 0; k < 4; k++) { const o = I[k] * 3; cx += p[o] * W[k]; cy += p[o + 1] * W[k]; cz += p[o + 2] * W[k]; tx += p[o] * D[k]; ty += p[o + 1] * D[k]; tz += p[o + 2] * D[k]; }
        const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        let d = pax * tx + pay * ty + paz * tz, ax = pax - tx * d, ay = pay - ty * d, az = paz - tz * d; let al = Math.hypot(ax, ay, az);
        if (al < 1e-4) { ax = 1; ay = 0; az = 0; al = 1; } ax /= al; ay /= al; az /= al; pax = ax; pay = ay; paz = az;
        const bx = ty * az - tz * ay, by = tz * ax - tx * az, bz = tx * ay - ty * ax;
        // 束の中の位置（根元は細く集まり、途中でふくらみ、毛先でまた集まる）＋くせ
        const t = j / (NP - 1), prof = 0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.8;
        const ang = it.a + t * it.c.curl * 6.283 + it.ph * 0.2, rr = it.rad * prof;
        const ox = (ax * Math.cos(ang) + bx * Math.sin(ang)) * rr, oy = (ay * Math.cos(ang) + by * Math.sin(ang)) * rr, oz = (az * Math.cos(ang) + bz * Math.sin(ang)) * rr;
        const r = it.r * (0.5 + 0.5 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.9)));
        for (let k = 0; k < 3; k++) {
          const a2 = k * 2.0944 + it.ph, c = Math.cos(a2), sn = Math.sin(a2);
          const nx = ax * c + bx * sn, ny = ay * c + by * sn, nz = az * c + bz * sn;
          pos[v * 3] = cx + ox + nx * r; pos[v * 3 + 1] = cy + oy + ny * r; pos[v * 3 + 2] = cz + oz + nz * r;
          nrm[v * 3] = nx; nrm[v * 3 + 1] = ny; nrm[v * 3 + 2] = nz;
          tan[v * 4] = tx; tan[v * 4 + 1] = ty; tan[v * 4 + 2] = tz; v++;
        }
      }
    }
    const g = this.mesh.geometry; g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true; g.attributes.aTan.needsUpdate = true;
  }
}

// ------------------------------------------------------------ 頭の髪
function catmull(p, n, s, out) {   // p: Float32Array(n*3), s: 0..n-1
  const i1 = Math.min(n - 2, Math.max(0, Math.floor(s))), f = s - i1, i0 = Math.max(0, i1 - 1), i2 = i1 + 1, i3 = Math.min(n - 1, i1 + 2);
  const f2 = f * f, f3 = f2 * f, w0 = -0.5 * f3 + f2 - 0.5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1, w2 = -1.5 * f3 + 2 * f2 + 0.5 * f, w3 = 0.5 * f3 - 0.5 * f2;
  for (let c = 0; c < 3; c++) out[c] = p[i0 * 3 + c] * w0 + p[i1 * 3 + c] * w1 + p[i2 * 3 + c] * w2 + p[i3 * 3 + c] * w3;
  return out;
}
// 案内線(cm) から子の毛を作る
function expand(arr, opts) {
  const { children, pts, spread, lift, r0, seed, tipThin = 0.25, t0 = 0, shade } = opts;
  const NG = arr.count, NP = arr.stride / 3, d = arr.data, rnd = mulberry32(seed);
  const out = []; const c = [0, 0, 0], c2 = [0, 0, 0];
  const HC = [0, 2.2, -0.9];
  for (let g = 0; g < NG; g++) {
    const gp = d.subarray(g * NP * 3, (g + 1) * NP * 3);
    for (let k = 0; k < children; k++) {
      const a = rnd() * 6.283, rad = Math.sqrt(rnd()) * spread, lf = (rnd() - 0.3) * lift, sd = rnd(), cut = opts.cut ? 1 - rnd() * opts.cut : 1;
      const P = new Float32Array(pts * 3);
      for (let j = 0; j < pts; j++) {
        const t = j / (pts - 1), s = t * cut * (NP - 1);
        catmull(gp, NP, s, c); catmull(gp, NP, Math.min(NP - 1, s + 0.05), c2);
        let tx = c2[0] - c[0], ty = c2[1] - c[1], tz = c2[2] - c[2]; if (s + 0.05 > NP - 1) { catmull(gp, NP, s - 0.05, c2); tx = c[0] - c2[0]; ty = c[1] - c2[1]; tz = c[2] - c2[2]; }
        const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        // 外向き（頭の中心から）
        let nx = c[0] - HC[0], ny = c[1] - HC[1], nz = c[2] - HC[2]; const dn = nx * tx + ny * ty + nz * tz; nx -= tx * dn; ny -= ty * dn; nz -= tz * dn;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
        const w = opts.profile ? opts.profile(t) : 0.4 + 0.6 * Math.sin(Math.PI * t) ** 0.8;
        const la = Math.cos(a) * rad * w, up = Math.abs(Math.sin(a)) * rad * 0.35 * w + lf * Math.sin(Math.PI * Math.min(1, t * 1.4));
        P[j * 3] = (c[0] + bx * la + nx * up) * CM; P[j * 3 + 1] = (c[1] + by * la + ny * up) * CM; P[j * 3 + 2] = (c[2] + bz * la + nz * up) * CM;
      }
      const rr = r0 * (0.75 + 0.5 * rnd()) * CM;
      out.push({ pts: P, seed: sd, t0, shade: shade === undefined ? 0.75 + 0.25 * rnd() : shade, up: [0, 0, 1], r: (t) => rr * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 1.2))) * (t > 0.8 ? lerp(1, tipThin, (t - 0.8) / 0.2) : 1) });
    }
  }
  return out;
}
function shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

export function createHeadHair(bin, head, opts = {}) {
  const group = new THREE.Group(); group.name = 'hair'; head.hg.add(group);     // 頭と一緒に回る
  const uHeadC = { value: new THREE.Vector3(0, 0.022, -0.009) };
  const capMat = hairMaterial(CAP_VS, CAP_FS); capMat.vertexColors = true;
  const cap = new THREE.Mesh(bin.meshes.haircap, capMat); cap.castShadow = true; cap.frustumCulled = false; group.add(cap);
  const strandMat = hairMaterial(STRAND_VS, STRAND_FS, { uHeadC });
  const rnd = mulberry32(99);
  // 頭皮 → 結び目
  const scalp = shuffle(expand(bin.arrays.scalp, { children: opts.children || 2, pts: 10, spread: 0.42, lift: 0.22, r0: 0.062, seed: 5, t0: 0.0, profile: (t) => 0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.1)) ** 0.7 }), rnd);
  const gS = buildTubes(scalp, 3);
  const mS = new THREE.Mesh(gS, strandMat); mS.frustumCulled = false; group.add(mS);
  // 前髪
  let mF = null;
  if (bin.arrays.fringe) {
    const fr = shuffle(expand(bin.arrays.fringe, { children: 4, pts: 10, spread: 0.34, lift: 0.16, r0: 0.05, seed: 11, cut: 0.22, tipThin: 0.08, t0: 0.0, profile: (t) => 0.3 + 0.7 * Math.min(1, t * 2.2) - 0.35 * smoothstep(0.7, 1, t) }), rnd);
    mF = new THREE.Mesh(buildTubes(fr, 3), strandMat); mF.frustumCulled = false; mF.castShadow = false; group.add(mF);
  }
  const fullS = gS.index.count, fullF = mF ? mF.geometry.index.count : 0;

  // 後れ毛（こめかみの巻き毛 2本 ＋ うなじ・生え際の細い毛）: ワールド空間で揺れる
  const dyn = new THREE.Group(); dyn.name = 'hairDyn';
  const chains = [], defs = [];
  const mkRest = (root, n, seg, fn) => { const r = new Float32Array(n * 3); let x = root[0], y = root[1], z = root[2]; for (let i = 0; i < n; i++) { r[i * 3] = x; r[i * 3 + 1] = y; r[i * 3 + 2] = z; const d = fn(i / (n - 1)); const l = Math.hypot(d[0], d[1], d[2]) || 1; x += d[0] / l * seg; y += d[1] / l * seg; z += d[2] / l * seg; } return r; };
  for (const sd of [1, -1]) {
    // こめかみ: 耳の前を頬に沿って下り、毛先が内へ巻く
    const rest = mkRest([sd * 0.0625, 0.034, 0.030], 11, 0.0122, (t) => [sd * (0.45 - 1.35 * t), -1 + 1.7 * smoothstep(0.68, 1, t), 0.5 - 0.95 * t + 0.5 * Math.sin(t * 5.0) * t]);
    const ch = new Chain(11, 0.0122, { rest, stiff: 0.6, stiffTip: 0.09, drag: 2.6, radius: 0.006 });
    chains.push(ch); defs.push({ chain: ch, count: 26, spread: 0.0032, r: 0.00026, curl: 1.5 });
  }
  const dynMat = hairMaterial(/* glsl */`
    attribute vec4 aTan; attribute vec4 aData; uniform vec3 uHeadW;
    varying vec3 vT; varying vec3 vN; varying vec3 vNv; varying vec3 vW; varying vec4 vD;
    void main(){ vW = position; vT = aTan.xyz; vN = normal; vNv = position - uHeadW; vD = aData; gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.0); }`, STRAND_FS, { uHeadW: { value: new THREE.Vector3() } });
  const locks = new LockMesh(defs, dynMat); dyn.add(locks.mesh);

  const _hc = new THREE.Vector3(), _col = [];
  const HSC = opts.headScale || 1;
  const headSphere = { a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0.079 * HSC }, faceSphere = { a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0.058 * HSC }, neckCap = { a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0.032 * HSC };
  let q = -1;
  const api = {
    group, dyn, cap, chains, locks, strandMat, capMat,
    gather: new THREE.Vector3(bin.params.GATHER[0] * CM, bin.params.GATHER[1] * CM, bin.params.GATHER[2] * CM),   // 頭の座標系
    tris() { return (mS.geometry.drawRange.count + (mF ? mF.geometry.drawRange.count : 0)) / 3 + cap.geometry.index.count / 3; },
    // ctx: { wind:V3(世界), colliders:[カプセル] }
    update(dt, ctx = {}) {
      if (q !== G.quality) { q = G.quality; const k = clamp(0.35 + 0.65 * q, 0.35, 1); mS.geometry.setDrawRange(0, Math.floor(fullS * k / 54) * 54); if (mF) mF.geometry.setDrawRange(0, Math.floor(fullF * Math.min(1, k + 0.2) / 54) * 54); }
      head.hg.updateWorldMatrix(true, false);
      const M = head.hg.matrixWorld;
      _hc.set(0, 0.022, -0.009).applyMatrix4(M); dynMat.uniforms.uHeadW.value.copy(_hc);
      headSphere.a.set(0, 0.026, -0.012).applyMatrix4(M); headSphere.b.copy(headSphere.a);
      faceSphere.a.set(0, -0.030, 0.022).applyMatrix4(M); faceSphere.b.copy(faceSphere.a);
      neckCap.a.set(0, -0.07, -0.02).applyMatrix4(M); neckCap.b.set(0, -0.16, -0.03).applyMatrix4(M);
      _col.length = 0; _col.push(headSphere, faceSphere, neckCap); if (ctx.colliders) for (const c of ctx.colliders) _col.push(c);
      const wind = ctx.wind || G.wind;
      const sub = dt > 1 / 45 ? 2 : 1;
      for (let s = 0; s < sub; s++) for (const ch of chains) ch.step(dt / sub, M, wind, _col);
      locks.update();
    },
  };
  return api;
}

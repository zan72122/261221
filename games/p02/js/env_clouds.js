// env_clouds.js — 雲海（変位メッシュ）と立体の雲の塊、くぼみ(punch)、CPU側の高さ参照
import { THREE, atmo, LAYOUT, GLSL, surf, mulberry32, clamp, smoothstep } from './core.js';
import { icoSphere } from './env_geo.js';

const N0 = 256;
// 雲海の高さ場の定数（GLSL と CPU で共有）
const S1 = 1 / 46, S2 = 1 / 150, S3 = 1 / 13, SF = 1 / 1900;
const A1 = 1.9, A2 = 0.95, A3 = 0.13;
const F1 = [0.0031, 0.0012], F2 = [-0.0009, 0.0011], F3 = [0.0065, -0.004], O2 = [0.37, 0.61], OF = [0.13, 0.71];
const FAR_BIAS = 0.42;
// 層ごとに向きを変えてタイルの継ぎ目が揃わないようにする: uv = R(angle)*p*S
const rotCS = (deg) => [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)];
const R1 = rotCS(17), R2 = rotCS(-38), R3 = rotCS(64), RF = rotCS(29);

// ---- もこもこノイズ（タイル可能な Worley ベース）: R=高さ, GB=勾配(uv単位), A=低周波の値ノイズ
export function buildNoise() {
  const N = N0, h = new Float32Array(N * N), rnd = mulberry32(90417);
  const octs = [[6, 1.0], [13, 0.42], [29, 0.17]];
  for (const [K, amp] of octs) {
    const fx = new Float32Array(K * K), fy = new Float32Array(K * K);
    for (let i = 0; i < K * K; i++) { fx[i] = rnd(); fy[i] = rnd(); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const px = (x + 0.5) / N * K, py = (y + 0.5) / N * K, cx = Math.floor(px), cy = Math.floor(py);
      let f1 = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const gx = cx + i, gy = cy + j, wi = ((gx % K) + K) % K, wj = ((gy % K) + K) % K;
        const dx = gx + fx[wj * K + wi] - px, dy = gy + fy[wj * K + wi] - py, d = dx * dx + dy * dy;
        if (d < f1) f1 = d;
      }
      h[y * N + x] += amp * (1 - Math.min(f1, 1));   // 丸い頂・鋭い谷
    }
  }
  let mn = 1e9, mx = -1e9; for (let i = 0; i < h.length; i++) { if (h[i] < mn) mn = h[i]; if (h[i] > mx) mx = h[i]; }
  let mean = 0; for (let i = 0; i < h.length; i++) { h[i] = (h[i] - mn) / (mx - mn); mean += h[i]; } mean /= h.length;
  const gam = Math.log(0.5) / Math.log(mean);        // 平均が0.5になるよう整形（谷が広く頂が丸く）
  for (let i = 0; i < h.length; i++) h[i] = Math.pow(h[i], gam);
  // 低周波の値ノイズ（タイル）
  const K2 = 5, lat = new Float32Array(K2 * K2); for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  const aux = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = x / N * K2, py = y / N * K2, ix = Math.floor(px), iy = Math.floor(py);
    let fx2 = px - ix, fy2 = py - iy; fx2 = fx2 * fx2 * (3 - 2 * fx2); fy2 = fy2 * fy2 * (3 - 2 * fy2);
    const L = (a, b) => lat[(b % K2) * K2 + (a % K2)];
    aux[y * N + x] = (L(ix, iy) * (1 - fx2) + L(ix + 1, iy) * fx2) * (1 - fy2) + (L(ix, iy + 1) * (1 - fx2) + L(ix + 1, iy + 1) * fx2) * fy2;
  }
  // level0 RGBA
  let cur = new Float32Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, xm = y * N + ((x + N - 1) % N), xp = y * N + ((x + 1) % N), ym = ((y + N - 1) % N) * N + x, yp = ((y + 1) % N) * N + x;
    cur[i * 4] = h[i]; cur[i * 4 + 1] = (h[xp] - h[xm]) * N * 0.5; cur[i * 4 + 2] = (h[yp] - h[ym]) * N * 0.5; cur[i * 4 + 3] = aux[i];
  }
  const levels = [], hLevels = [];
  let n = N;
  for (;;) {
    levels.push({ data: cur, n });
    const hl = new Float32Array(n * n); for (let i = 0; i < n * n; i++) hl[i] = cur[i * 4]; hLevels.push(hl);
    if (n === 1) break;
    const m = n >> 1, nxt = new Float32Array(m * m * 4);
    for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) for (let c = 0; c < 4; c++)
      nxt[(y * m + x) * 4 + c] = 0.25 * (cur[((2 * y) * n + 2 * x) * 4 + c] + cur[((2 * y) * n + 2 * x + 1) * 4 + c] + cur[((2 * y + 1) * n + 2 * x) * 4 + c] + cur[((2 * y + 1) * n + 2 * x + 1) * 4 + c]);
    cur = nxt; n = m;
  }
  const toHalf = (f) => { const o = new Uint16Array(f.length); for (let i = 0; i < f.length; i++) o[i] = THREE.DataUtils.toHalfFloat(clamp(f[i], -60000, 60000)); return o; };
  const tex = new THREE.DataTexture(toHalf(levels[0].data), N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mipmaps = levels.map(l => ({ data: toHalf(l.data), width: l.n, height: l.n }));
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return { tex, hLevels };
}

const f2 = (a) => `vec2(${a[0].toFixed(5)}, ${a[1].toFixed(5)})`;
// 雲海の高さ場 GLSL（頂点用=明示LOD / フラグメント用=勾配つき）
export const SEA_GLSL = /* glsl */`
uniform sampler2D tCloud; uniform vec4 uPunch[8]; uniform vec2 uTowerXZ;
vec2 seaRot(vec2 p, vec2 cs){ return vec2(cs.x*p.x+cs.y*p.y, -cs.y*p.x+cs.x*p.y); }
vec2 seaRotT(vec2 g, vec2 cs){ return vec2(cs.x*g.x-cs.y*g.y, cs.y*g.x+cs.x*g.y); }
vec2 seaUV1(vec2 p){ return seaRot(p, ${f2(R1)})*${S1.toFixed(7)} + uTime*${f2(F1)}; }
vec2 seaUV2(vec2 p){ return seaRot(p, ${f2(R2)})*${S2.toFixed(7)} + uTime*${f2(F2)} + ${f2(O2)}; }
vec2 seaUV3(vec2 p){ return seaRot(p, ${f2(R3)})*${S3.toFixed(7)} + uTime*${f2(F3)}; }
vec2 seaUVF(vec2 p){ return seaRot(p, ${f2(RF)})*${SF.toFixed(7)} + ${f2(OF)}; }
float seaFarAmp(vec2 p){ return clamp((length(p-uTowerXZ)-110.0)*0.05, 0.0, 110.0); }
float seaPunch(vec2 p){ float s = 0.0; for(int i=0;i<8;i++){ vec4 q = uPunch[i]; vec2 d = p-q.xy; s += q.w*exp(-dot(d,d)/(q.z*q.z)); } return s; }
// sp = その場所のメッシュ間隔(m)。近景は sp<=1.6 で CPU の cloudY と一致する
float seaHeightLod(vec2 p, float sp){
  float l1 = max(2.5, log2(sp*${(N0 * S1).toFixed(4)})+0.02), l2 = max(1.0, log2(sp*${(N0 * S2).toFixed(4)})+0.2);
  float h = ${A1.toFixed(2)}*(textureLod(tCloud, seaUV1(p), l1).r-0.5) + ${A2.toFixed(2)}*(textureLod(tCloud, seaUV2(p), l2).r-0.5);
  float af = seaFarAmp(p);
  if (af > 0.0) h += af*(textureLod(tCloud, seaUVF(p), clamp(log2(sp*${(N0 * SF).toFixed(4)})+0.8, 1.0, 6.0)).r-${FAR_BIAS});
  return uCloudTop + h - seaPunch(p);
}
`;
export const SEA_FS_GLSL = /* glsl */`
// フラグメント用: xy=勾配(dh/dx, dh/dz), z=正規化した高さ(0..1), w=くぼみの深さ(m)
vec4 seaSurf(vec2 p){
  vec4 a = texture(tCloud, seaUV1(p), 0.7), b = texture(tCloud, seaUV2(p)), c = texture(tCloud, seaUV3(p), 0.6);
  vec2 g = ${(A1 * S1).toFixed(6)}*seaRotT(a.gb, ${f2(R1)}) + ${(A2 * S2).toFixed(6)}*seaRotT(b.gb, ${f2(R2)}) + ${(A3 * S3).toFixed(6)}*seaRotT(c.gb, ${f2(R3)});
  float hn = a.r*0.55 + b.r*0.35 + c.r*0.1;
  float af = seaFarAmp(p);
  if (af > 0.0){ vec4 f = texture(tCloud, seaUVF(p)); g += af*${SF.toFixed(7)}*seaRotT(f.gb, ${f2(RF)}); hn = mix(hn, f.r, clamp(af/50.0, 0.0, 0.8)); }
  float pd = 0.0;
  for(int i=0;i<8;i++){ vec4 q = uPunch[i]; vec2 d = p-q.xy; float r2 = q.z*q.z; float e = q.w*exp(-dot(d,d)/r2); g += e*2.0*d/r2; pd += e; }
  return vec4(g, hn, pd);
}
`;
// 雲の色づけ（雲海・雲塊で共通）。ao=谷/内側ほど0, sunVis=雲自身の影
export const CLOUD_LIGHT_GLSL = /* glsl */`
vec3 cloudShade(vec3 N, vec3 V, float ao, float sunVis){
  float ndl = dot(N, uSunDir);
  float w = smoothstep(-0.3, 0.8, ndl);
  float lum = dot(uAmbSky, vec3(0.3,0.5,0.2));
  vec3 shadeTint = mix(uAmbSky, vec3(0.55,0.52,1.0)*lum*1.3, 0.35);          // 陰は青〜菫
  vec3 sun = uSunCol*(w*sunVis)*0.31;
  float up = N.y*0.5+0.5;
  vec3 amb = (shadeTint*(0.28+0.5*up) + uAmbGround*0.32*(1.0-up))*mix(0.42, 1.0, ao);
  vec3 col = sun*mix(0.6, 1.0, ao) + amb;
  float vs = max(dot(-V, uSunDir), 0.0);
  float rim = pow(1.0-max(dot(N, V), 0.0), 3.0);
  col += uSunCol*(0.30*pow(vs, 6.0)*rim + 0.05*pow(vs, 3.0))*sunVis;            // 逆光の銀の縁
  col += uSunCol*0.04*ao;                                                        // 透過光
  return col;
}
// 雲そのもの用の霞（雲層の霧は掛けない。カメラが雲の下に潜った時だけ全部掛ける）
vec3 cloudAtmo(vec3 col, vec3 wp){
  vec3 rd = wp-cameraPosition; float dist = length(rd); rd /= max(dist, 1e-4);
  float aerial = 1.0-exp(-dist*(uFogParams.x*0.78 + uFogParams.w));
  float under = smoothstep(uCloudTop+2.2, uCloudTop+0.2, cameraPosition.y);
  float f = aerial;
  if (under > 0.0) f = mix(aerial, max(aerial, atmoFogAmount(cameraPosition, rd, dist)), under);
  return mix(col, atmoFogColor(rd), f);
}
`;
// 石・枝などが雲海に沈む所を白く溶かす（フラグメントの最後で使う）
export const CLOUD_SINK_GLSL = /* glsl */`
vec3 cloudSink(vec3 col, vec3 wp){
  float sy = uCloudTop + ${A1.toFixed(2)}*(texture(tCloud, seaUV1(wp.xz)).r-0.5) + ${A2.toFixed(2)}*(texture(tCloud, seaUV2(wp.xz)).r-0.5) - seaPunch(wp.xz);
  float k = smoothstep(sy+1.5, sy+0.15, wp.y);
  vec3 cc = uSunCol*0.2 + uAmbSky*0.34 + uAmbGround*0.1;
  return mix(col, cc, k);
}
`;

export function createClouds(G, group) {
  const { tex, hLevels } = buildNoise();
  const tc = LAYOUT.terraceCenter;
  const punches = [];
  const cu = {
    tCloud: { value: tex },
    uPunch: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 1, 0)) },
    uTowerXZ: { value: new THREE.Vector2(tc.x, tc.z) },
  };

  // ---- CPU 側の高さ（シェーダ近景と同じ式）
  function sampleH(level, u, v) {
    const n = N0 >> level, a = hLevels[level];
    let x = (u - Math.floor(u)) * n - 0.5, y = (v - Math.floor(v)) * n - 0.5;
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const x0 = (ix + n) % n, x1 = (ix + 1 + n) % n, y0 = (iy + n) % n, y1 = (iy + 1 + n) % n;
    return (a[y0 * n + x0] * (1 - fx) + a[y0 * n + x1] * fx) * (1 - fy) + (a[y1 * n + x0] * (1 - fx) + a[y1 * n + x1] * fx) * fy;
  }
  const rot = (x, z, cs) => [cs[0] * x + cs[1] * z, -cs[1] * x + cs[0] * z];
  function cloudY(x, z) {
    const t = G.time;
    const p1 = rot(x, z, R1), p2 = rot(x, z, R2);
    const u1 = p1[0] * S1 + t * F1[0], v1 = p1[1] * S1 + t * F1[1];
    let h = A1 * (0.5 * (sampleH(2, u1, v1) + sampleH(3, u1, v1)) - 0.5) + A2 * (sampleH(1, p2[0] * S2 + t * F2[0] + O2[0], p2[1] * S2 + t * F2[1] + O2[1]) - 0.5);
    const af = clamp((Math.hypot(x - tc.x, z - tc.z) - 110) * 0.05, 0, 110);
    if (af > 0) { const pf = rot(x, z, RF); h += af * (sampleH(1, pf[0] * SF + OF[0], pf[1] * SF + OF[1]) - FAR_BIAS); }
    for (const p of punches) { const dx = x - p.x, dz = z - p.z; h -= p.cur * Math.exp(-(dx * dx + dz * dz) / (p.rc * p.rc)); }
    return LAYOUT.cloudTop + h;
  }

  // ---- 雲海メッシュ（極座標の格子。近景1m間隔→遠景は等比で粗く）
  const SEA_C = new THREE.Vector3(9, 0, -24);
  const SEG = 180, radii = [0.02];
  for (let r = 1; r <= 52; r += 1) radii.push(r);
  while (radii[radii.length - 1] < 3400) radii.push(radii[radii.length - 1] * 1.075);
  const NR = radii.length, pos = new Float32Array(NR * SEG * 3), asp = new Float32Array(NR * SEG);
  for (let i = 0; i < NR; i++) {
    const r = radii[i], dr = i > 0 ? r - radii[i - 1] : 1, sp = Math.max(dr, r * Math.PI * 2 / SEG * 0.6);
    for (let j = 0; j < SEG; j++) {
      const a = (j + (i % 2) * 0.5) / SEG * Math.PI * 2, k = i * SEG + j;
      pos[k * 3] = SEA_C.x + Math.cos(a) * r; pos[k * 3 + 1] = 0; pos[k * 3 + 2] = SEA_C.z + Math.sin(a) * r; asp[k] = sp;
    }
  }
  const idx = new Uint32Array((NR - 1) * SEG * 6); let q = 0;
  for (let i = 0; i < NR - 1; i++) for (let j = 0; j < SEG; j++) {
    const a = i * SEG + j, b = i * SEG + (j + 1) % SEG, c = a + SEG, d = b + SEG;
    // +y が表になる向き（角度は x→z 回り）
    if (i % 2 === 0) { idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d; }
    else { idx[q++] = a; idx[q++] = d; idx[q++] = b; idx[q++] = a; idx[q++] = c; idx[q++] = d; }
  }
  const seaGeo = new THREE.BufferGeometry();
  seaGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  seaGeo.setAttribute('aSp', new THREE.BufferAttribute(asp, 1));
  seaGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { ...atmo.u, ...cu }, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform float uTime; uniform float uCloudTop;
      ${SEA_GLSL}
      attribute float aSp; varying vec3 vWP;
      void main(){ vec3 wp = position; wp.y = seaHeightLod(wp.xz, aSp); vWP = wp; gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0); }`,
    fragmentShader: /* glsl */`
      ${GLSL.atmo}
      ${SEA_GLSL}
      ${SEA_FS_GLSL}
      ${CLOUD_LIGHT_GLSL}
      varying vec3 vWP;
      void main(){
        vec4 s = seaSurf(vWP.xz);
        vec3 N = normalize(vec3(-s.x*1.5, 1.0, -s.y*1.5));
        vec3 V = normalize(cameraPosition-vWP);
        if (dot(N, V) < 0.0) N = reflect(N, V);   // 裏から/稜線越しでも破綻させない
        float ao = smoothstep(0.12, 0.72, s.z);
        float pd = clamp(s.w*0.4, 0.0, 1.0);
        ao *= 1.0-0.55*pd;
        // 頂の影が谷へ落ちる近似: 太陽に背を向けた谷ほど暗い
        float sunVis = mix(0.5+0.5*smoothstep(0.15, 0.6, s.z), 1.0, clamp(uSunDir.y*1.6, 0.0, 1.0));
        vec3 col = cloudShade(N, V, ao, sunVis*(1.0-0.5*pd));
        col = mix(col, col*vec3(0.74,0.8,1.08), pd*0.6);
        gl_FragColor = vec4(cloudAtmo(col, vWP), 1.0);
      }`,
  });
  const sea = new THREE.Mesh(seaGeo, seaMat); sea.frustumCulled = false; sea.renderOrder = -5;
  group.add(sea);

  // ---- 立体の雲の塊（球の集まり + ノイズ変位, 縁はアルファ→カバレッジで柔らかく）
  const rnd = mulberry32(5150);
  const blobsBig = [], blobsSmall = [];
  function cluster(cx, cz, R, n, big, drift, baseLift = 0.42, flat = 0.62) {
    const cy = LAYOUT.cloudTop + R * baseLift;
    const list = big ? blobsBig : blobsSmall;
    for (let k = 0; k < n; k++) {
      const a = rnd() * Math.PI * 2, rr = k === 0 ? 0 : Math.sqrt(rnd()) * R * 0.7;
      const up = k === 0 ? 0.1 : (rnd() * 1.1 - 0.2) * R * flat * (1 - rr / R * 0.75);
      const r = R * (k === 0 ? 0.62 : (0.3 + 0.28 * rnd()) * (1 - 0.35 * rr / R));
      list.push({ x: cx + Math.cos(a) * rr, y: cy + up, z: cz + Math.sin(a) * rr, r, sy: 0.78 + 0.2 * rnd(), clu: [cx, cy + R * 0.1, cz, R], drift, seed: rnd() * 100 });
    }
  }
  const nearSigma = (x, z, margin) => {
    const dx = x - surf.Q.x, dz = z - surf.Q.z, u = dx * surf.d.x + dz * surf.d.z, off = dx * surf.n.x + dz * surf.n.z - surf.w(clamp(u, -6, 44));
    return u > -10 - margin && u < 48 + margin && Math.abs(off) < margin;
  };
  // 遠景の入道雲（地平線ぎわ）
  const farSpec = [[-62, 900, 150, 3], [-30, 1500, 210, 3], [-8, 760, 70, 2], [14, 1250, 120, 3], [33, 640, 66, 2], [58, 1050, 170, 3], [100, 800, 130, 3], [150, 1100, 180, 3], [205, 900, 140, 3], [-110, 1150, 190, 3], [-160, 800, 120, 2]];
  for (const [deg, dist, R, n] of farSpec) { const a = deg * Math.PI / 180; cluster(tc.x + Math.sin(a) * dist, tc.z - Math.cos(a) * dist, R, n, true, 0.02, 0.3, 0.75); }
  // 中景の綿雲（Σの帯は避ける。正面は低め）
  const midSpec = [[-48, 150, 22, 6], [-24, 240, 30, 7], [-6, 170, 14, 5], [9, 300, 26, 6], [22, 130, 11, 5], [40, 210, 24, 6], [66, 150, 26, 7], [95, 120, 18, 5], [135, 170, 30, 6], [185, 130, 22, 6], [-95, 140, 24, 6], [-140, 190, 30, 6]];
  for (const [deg, dist, R, n] of midSpec) { const a = deg * Math.PI / 180; const x = tc.x + Math.sin(a) * dist, z = tc.z - Math.cos(a) * dist; if (!nearSigma(x, z, R + 8)) cluster(x, z, R, n, false, 0.012, 0.36, 0.66); }
  // 近景: 雲海から盛り上がる小さな雲
  for (let k = 0, tries = 0; k < 16 && tries < 400; tries++) {
    const a = rnd() * Math.PI * 2, dist = 13 + rnd() * 62, R = 2.6 + rnd() * 3.4;
    const x = tc.x + Math.sin(a) * dist, z = tc.z - Math.cos(a) * dist;
    if (nearSigma(x, z, R + 6.5)) continue;
    cluster(x, z, R, 2, false, 0.0, 0.12, 0.5); k++;
  }
  // 塔の根元を包む雲
  // 発進の通り道（発進台から飛び出す向き）には雲の塊を置かない: 滑走中のカメラと姫の間をふさがないように
  const nearLaunch = (x, z, m) => { const dx = LAYOUT.rampDir.x, dz = LAYOUT.rampDir.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, rx = x - LAYOUT.ramp.x, rz = z - LAYOUT.ramp.z, t = clamp(rx * ux + rz * uz, -1, 18); return Math.hypot(rx - ux * t, rz - uz * t) < m; };
  for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2 + 0.3; const x = tc.x + Math.cos(a) * 4.6, z = tc.z + Math.sin(a) * 4.6; if (nearSigma(x, z, 3.2) || nearLaunch(x, z, 5.0)) continue; blobsSmall.push({ x, y: LAYOUT.cloudTop + 0.1, z, r: 2.3 + rnd() * 0.9, sy: 0.7, clu: [tc.x, LAYOUT.cloudTop, tc.z, 7], drift: 0, seed: rnd() * 100 }); }
  // 外から追加（枝の根元など）
  function addSkirt(x, z, r) { blobsSmall.push({ x, y: LAYOUT.cloudTop + r * 0.1, z, r, sy: 0.72, clu: [x, LAYOUT.cloudTop + r * 0.2, z, r * 1.6], drift: 0, seed: rnd() * 100 }); }

  const puffMat = new THREE.ShaderMaterial({
    uniforms: { ...atmo.u, ...cu }, alphaToCoverage: true,
    vertexShader: /* glsl */`
      uniform float uTime; uniform float uCloudTop; uniform vec3 uWind; uniform vec3 uSunDir;
      ${GLSL.noise}
      ${SEA_GLSL}
      attribute vec4 aClu; attribute vec4 aRnd;
      varying vec3 vWP; varying vec3 vN; varying vec4 vInfo; varying float vFreq;
      void main(){
        vec3 drift = vec3(uWind.x, 0.0, uWind.z)*(uTime*aRnd.y);
        mat3 m3 = mat3(instanceMatrix);
        vec3 c = instanceMatrix[3].xyz;
        float R = length(m3[0]);
        vec3 lp = m3*position;
        vec3 nW = normalize(m3*position);
        float n = fbm3(lp/R*1.9 + aRnd.x*7.3 + uTime*0.03);
        float n2 = vnoise(lp/R*5.0 + aRnd.x*3.1 - uTime*0.05);
        lp += nW*R*(0.42*(n-0.45) + 0.1*(n2-0.5));
        vec3 wp = c + lp + drift;
        vWP = wp; vN = nW;
        vec3 rel = wp-(aClu.xyz+drift);
        float seaY = seaHeightLod(wp.xz, 1.0);
        vInfo = vec4(dot(rel, uSunDir)/aClu.w, rel.y/aClu.w, smoothstep(seaY-0.3-R*0.04, seaY+0.9+R*0.22, wp.y), n);
        vFreq = 4.2/R;
        gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${GLSL.atmo}
      ${GLSL.noise}
      ${CLOUD_LIGHT_GLSL}
      varying vec3 vWP; varying vec3 vN; varying vec4 vInfo; varying float vFreq;
      void main(){
        vec3 V = normalize(cameraPosition-vWP);
        vec3 Ng = normalize(vN);
        vec3 q = vWP*vFreq + uTime*0.02;
        const float e = 0.12;
        float n0 = vnoise(q), m0 = vnoise(q*2.6+7.1);
        vec3 gN = vec3(vnoise(q+vec3(e,0,0))-n0, vnoise(q+vec3(0,e,0))-n0, vnoise(q+vec3(0,0,e))-n0)/e;
        gN += vec3(vnoise((q+vec3(e,0,0))*2.6+7.1)-m0, vnoise((q+vec3(0,e,0))*2.6+7.1)-m0, vnoise((q+vec3(0,0,e))*2.6+7.1)-m0)/e*0.28;
        vec3 N = normalize(Ng - (gN-Ng*dot(gN, Ng))*0.68);
        float ndv = dot(Ng, V);
        float a = smoothstep(0.0, 0.46, ndv + (n0-0.5)*0.22)*vInfo.z;
        a += (hash21(gl_FragCoord.xy)-0.5)*0.14*step(a, 0.98);
        if (a < 0.08) discard;
        float sunVis = mix(0.3, 1.0, smoothstep(-0.75, 0.55, vInfo.x));
        float ao = clamp(0.55 + 0.55*vInfo.y + 0.6*(vInfo.w-0.45) + 0.4*(n0-0.5) + 0.25*(m0-0.5), 0.0, 1.0);
        vec3 col = cloudShade(N, V, ao, sunVis);
        gl_FragColor = vec4(cloudAtmo(col, vWP), clamp(a, 0.0, 1.0));
      }`,
  });
  const puffMeshes = [];
  function buildPuffs() {
    for (const m of puffMeshes) { group.remove(m); m.geometry.dispose(); }
    puffMeshes.length = 0;
    const mk = (list, sub) => {
      if (!list.length) return;
      const g = icoSphere(sub);
      const mesh = new THREE.InstancedMesh(g, puffMat, list.length);
      const aClu = new Float32Array(list.length * 4), aRnd = new Float32Array(list.length * 4), m4 = new THREE.Matrix4();
      list.forEach((b, k) => {
        m4.makeScale(b.r, b.r * b.sy, b.r).setPosition(b.x, b.y, b.z); mesh.setMatrixAt(k, m4);
        aClu.set(b.clu, k * 4); aRnd.set([b.seed, b.drift, 0, 0], k * 4);
      });
      g.setAttribute('aClu', new THREE.InstancedBufferAttribute(aClu, 4));
      g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(aRnd, 4));
      mesh.frustumCulled = false; mesh.renderOrder = -4;
      group.add(mesh); puffMeshes.push(mesh);
    };
    mk(blobsBig, 3); mk(blobsSmall, 2);
  }

  function punch(p, radius) {
    if (punches.length >= 8) punches.shift();
    punches.push({ x: p.x, z: p.z, r: Math.max(0.8, radius), d0: Math.min(Math.max(radius * 1.25, 1.2), 4.2), age: 0, cur: 0, rc: Math.max(0.8, radius) });
  }
  function update(dt) {
    for (let k = punches.length - 1; k >= 0; k--) {
      const p = punches[k]; p.age += dt;
      const open = 1 - Math.pow(1 - clamp(p.age / 0.45, 0, 1), 3);
      const heal = Math.pow(1 - smoothstep(1.5, 21, p.age), 1.6);
      p.cur = p.d0 * open * heal; p.rc = p.r * (1 + 0.25 * smoothstep(0, 3, p.age) - 0.35 * smoothstep(5, 21, p.age));
      if (p.age > 21.5) punches.splice(k, 1);
    }
    const arr = cu.uPunch.value;
    for (let k = 0; k < 8; k++) { const p = punches[k]; if (p) arr[k].set(p.x, p.z, p.rc, p.cur); else arr[k].set(0, 0, 1, 0); }
  }
  return { cu, cloudY, punch, update, addSkirt, buildPuffs, punches, get triangles() { return seaGeo.index.count / 3 + blobsBig.length * 1280 + blobsSmall.length * 320; } };
}

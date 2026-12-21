// 頭の髪: 地肌をおおう層（焼いたメッシュ）＋ 頭の形に沿って流れる毛束（ここで生やす）＋ とかす前のはねた毛
import { THREE, makeMat, GLSL_COMMON, rng } from '../gl.js';
import { GLSL_HAIR } from '../hairshade.js';
import { RIG, GLSL_RIG } from './rig.js';
import { hairFlow } from './def.js';

export const HAIR_COL = {
  uHairBase: { value: new THREE.Color(0.68, 0.39, 0.085) },
  uHairTip: { value: new THREE.Color(0.84, 0.58, 0.19) },
  uHairDeep: { value: new THREE.Color(0.13, 0.055, 0.012) },
};
// 頭の髪のそろい具合（0 = もつれ, 1 = とかした）とはね毛の量
export const HEADHAIR = { uOrder: { value: 0.75 }, uFrizz: { value: 0.0 } };

const VS_TUBE = /* glsl */`
  ${GLSL_COMMON}
  ${GLSL_RIG}
  uniform float uFrizz;
  attribute vec3 aT; attribute vec4 aH, aM; attribute vec3 aF;
  varying vec3 vT, vN, vM, vW; varying vec4 vH; varying float vAo;
  void rigVec(inout vec3 v, float wn, float wh, float wc){
    vec3 a = mat3(uMNeck) * v, b = mat3(uMHead) * v; v = mix(mix(v, a, wn), b, wh); v = mix(v, mat3(uMChest) * v, wc);
  }
  void main(){
    vec3 r = position;
    vec3 p = position + aF * uFrizz, n = normal, T = aT, M = aM.xyz;
    float t = aH.w;
    // 風とゆれ（毛先ほど大きい）
    float sw = pow(t, 1.6);
    float ph = uTime * 1.3 + aH.z * 6.0;
    vec3 off = vec3(sin(ph) * 0.6 + sin(ph * 0.43 + 1.7), sin(ph * 0.7 + 0.5) * 0.25, cos(ph * 0.61) * 0.7) * 0.0026 * sw;
    off += uWind.xyz * sw * (0.6 + 0.4 * sin(uTime * 2.3 + aH.z * 9.0)) * 0.03;
    p += off;
    float wn = smoothstep(-0.215, -0.135, r.y), wh = smoothstep(-0.115, -0.03, r.y), wc = 1.0;
    p = headScaleP(p, r);
    rigBody(p, n, r, wn, wh, wc);
    rigVec(T, wn, wh, wc); rigVec(M, wn, wh, wc);
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vW = wp.xyz; mat3 mm = mat3(modelMatrix);
    vN = normalize(mm * n); vT = normalize(mm * T); vM = normalize(mm * M); vH = aH;
    vAo = aM.w;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const FS_HAIR = /* glsl */`
  ${GLSL_COMMON}
  ${GLSL_HAIR}
  uniform float uOrder;
  varying vec3 vT, vN, vM, vW; varying vec4 vH; varying float vAo;
  void main(){
    vec3 V = normalize(cameraPosition - vW);
    vec3 T = normalize(vT), N0 = normalize(vN), M = normalize(vM);
    // 束の丸みは少しだけ。全体のかたまりの向きでそろえる（天使の輪がつながる）
    vec3 N = normalize(mix(N0, M, mix(0.45, 0.70, uOrder)));
    N = normalize(N - T * dot(N, T));
    float side = dot(N0, M) * 0.5 + 0.5;
    float ao = vAo * mix(0.55, 1.0, side);
    float dIn = sunDepthIn(vW, 1.6);
    vec3 col = hairShade(T, N, V, vW, vH.x, vH.y, vH.z, vH.w, dIn, ao, uOrder);
    gl_FragColor = vec4(col, 1.0);
  }`;

export function hairTubeMaterial(extraUniforms = {}, vs = VS_TUBE) {
  return makeMat({ uniforms: { ...RIG, ...HAIR_COL, ...HEADHAIR, ...extraUniforms }, vertexShader: vs, fragmentShader: FS_HAIR });
}

function capMaterial() {
  return makeMat({
    uniforms: { ...RIG, ...HAIR_COL, ...HEADHAIR },
    vertexShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_RIG}
      attribute vec4 aTan, aAux;
      varying vec3 vT, vN, vW, vR, vTr, vNr; varying float vReg;
      void main(){
        vec3 p = position, n = normalize(normal.xyz), T = aTan.xyz;
        vTr = T; vNr = n;
        vec3 r = position; p = headScaleP(p, r);
        vec3 dummy = p; rigBody(p, n, r, rigWN(r), rigWH(r), rigWC(r)); rigBody(dummy, T, r, rigWN(r), rigWH(r), rigWC(r));
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vW = wp.xyz; vN = normalize(mat3(modelMatrix) * n); vT = normalize(mat3(modelMatrix) * T); vR = position; vReg = aAux.x;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_HAIR}
      uniform float uOrder;
      varying vec3 vT, vN, vW, vR, vTr, vNr; varying float vReg;
      void main(){
        vec3 V = normalize(cameraPosition - vW), N = normalize(vN), T = normalize(vT);
        T = normalize(T - N * dot(T, N));
        // 地肌の座標から毛筋の座標を作る（流れに直交する向き）
        vec3 Tr = normalize(vTr), Br = normalize(cross(Tr, normalize(vNr)));
        float a = dot(vR, Br) * 140.0 + vnoise3(vR * 60.0) * 0.5;
        float s = dot(vR, Tr) * 6.0;
        float dIn = sunDepthIn(vW, 1.6);
        float ao = mix(0.50, 0.85, vReg);
        vec3 col = hairShade(T, N, V, vW, fract(a), s, floor(a) * 0.137, 0.0, dIn, ao, uOrder);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

// ---------- 毛束を生やす ----------
const ELL = { c: [0, 0.030, -0.012], r: [0.0775, 0.089, 0.0915] };
// 体（ドレスの厚みもふくむ）のおおまかな形。外へ押し出すのに使う
function bodyPush(p, off) {
  let pushed = false;
  // 頭（楕円体）
  {
    const ex = (p.x - ELL.c[0]) / (ELL.r[0] + off), ey = (p.y - ELL.c[1]) / (ELL.r[1] + off), ez = (p.z - ELL.c[2]) / (ELL.r[2] + off);
    const k = Math.hypot(ex, ey, ez);
    if (k < 1) { p.x = ELL.c[0] + ex / k * (ELL.r[0] + off); p.y = ELL.c[1] + ey / k * (ELL.r[1] + off); p.z = ELL.c[2] + ez / k * (ELL.r[2] + off); pushed = true; }
  }
  const caps = [
    [0, -0.04, -0.020, 0, -0.215, -0.036, 0.034 + off * 0.6],
    [0.03, -0.157, -0.04, 0.12, -0.200, -0.032, 0.030 + off * 0.6],
    [-0.03, -0.157, -0.04, -0.12, -0.200, -0.032, 0.030 + off * 0.6],
    [0, -0.25, -0.03, 0, -0.48, -0.025, 0.080 + off * 0.6],
    [0.085, -0.24, -0.03, -0.085, -0.24, -0.03, 0.058 + off * 0.6],
  ];
  for (const c of caps) {
    const ax = c[0], ay = c[1], az = c[2], bx = c[3] - ax, by = c[4] - ay, bz = c[5] - az;
    let h = ((p.x - ax) * bx + (p.y - ay) * by + (p.z - az) * bz) / (bx * bx + by * by + bz * bz); h = Math.min(Math.max(h, 0), 1);
    const qx = ax + bx * h, qy = ay + by * h, qz = az + bz * h; const dx = p.x - qx, dy = p.y - qy, dz = p.z - qz; const d = Math.hypot(dx, dy, dz);
    if (d < c[6] && d > 1e-6) { p.x = qx + dx / d * c[6]; p.y = qy + dy / d * c[6]; p.z = qz + dz / d * c[6]; pushed = true; }
  }
  return pushed;
}

// 管（楕円の断面）を足す。cl = 中心線の点（Vector3 の配列）, w0/w1 = 根もと/先の幅, flat = 厚み/幅
function addClump(out, cl, w0, w1, flat, sides, seed, mass, aoBase, frizzOff) {
  const n = cl.length, base = out.pos.length / 3;
  const T = new THREE.Vector3(), Nn = new THREE.Vector3(), B = new THREE.Vector3(), M = new THREE.Vector3(), q = new THREE.Vector3();
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, n - 1);
    T.subVectors(cl[i1], cl[i0]).normalize();
    if (i > 0) acc += cl[i].distanceTo(cl[i - 1]);
    mass(cl[i], M);                                    // かたまりの外向き
    Nn.copy(M).addScaledVector(T, -M.dot(T)).normalize();
    B.crossVectors(T, Nn);
    const t = i / (n - 1);
    const w = (w0 + (w1 - w0) * Math.pow(t, 1.2)) * (1 - 0.85 * Math.pow(t, 6));
    for (let s = 0; s < sides; s++) {
      const an = (s / sides) * Math.PI * 2, c = Math.cos(an), sn = Math.sin(an);
      // 断面: 横（B）に広く、外向き（N）に薄い
      q.copy(B).multiplyScalar(c * w).addScaledVector(Nn, sn * w * flat);
      const nx = B.x * c * flat + Nn.x * sn, ny = B.y * c * flat + Nn.y * sn, nz = B.z * c * flat + Nn.z * sn; const nl = Math.hypot(nx, ny, nz);
      out.pos.push(cl[i].x + q.x, cl[i].y + q.y, cl[i].z + q.z);
      out.nrm.push(nx / nl, ny / nl, nz / nl);
      out.tan.push(T.x, T.y, T.z);
      out.h.push(s / sides, acc * 6.0, seed, t);
      out.m.push(M.x, M.y, M.z, aoBase);
      if (frizzOff) out.f.push(frizzOff[i * 3], frizzOff[i * 3 + 1], frizzOff[i * 3 + 2]); else out.f.push(0, 0, 0);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides, p = base + i * sides, qq = p + sides;
    out.idx.push(p + s, p + s1, qq + s, p + s1, qq + s1, qq + s);
  }
}

function smoothLine(pts, it = 2) {
  for (let k = 0; k < it; k++) for (let i = 1; i < pts.length - 1; i++) pts[i].lerp(new THREE.Vector3().addVectors(pts[i - 1], pts[i + 1]).multiplyScalar(0.5), 0.5);
}
function resample(pts, n) {
  const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const tot = L[L.length - 1], out = []; let j = 0;
  for (let i = 0; i < n; i++) { const d = (i / (n - 1)) * tot; while (j < pts.length - 2 && L[j + 1] < d) j++; const t = (d - L[j]) / Math.max(L[j + 1] - L[j], 1e-9); out.push(new THREE.Vector3().lerpVectors(pts[j], pts[j + 1], Math.min(Math.max(t, 0), 1))); }
  return out;
}

// 毛束を1本育てる
function growClump(root, n0, layerOff, len, R, opts = {}) {
  const pts = [root.clone()];
  const p = root.clone(), fl = [0, 0, 0];
  hairFlow(p.x, p.y, p.z, fl);
  const dir = new THREE.Vector3(fl[0], fl[1], fl[2]);
  dir.addScaledVector(n0, -dir.dot(n0)).normalize().addScaledVector(n0, 0.25).normalize();
  const step = 0.006; let L = 0;
  const g = new THREE.Vector3(0, -1, 0);
  while (L < len) {
    const fall = Math.min(L / 0.06, 1);
    dir.addScaledVector(g, 0.10 + 0.25 * fall);
    // 首より下では背中側へ集める
    if (p.y < -0.02 && !opts.front) { dir.z -= 0.10 * Math.min((-0.02 - p.y) / 0.05, 1); dir.x -= p.x * 0.6 * Math.min((-0.05 - p.y) / 0.1, 1) * (p.y < -0.05 ? 1 : 0); }
    if (opts.front && p.y < 0.0) { dir.z += 0.03; dir.x += Math.sign(p.x) * 0.012; }
    // 耳のうしろへ（顔まわりの束以外）
    if (!opts.front && p.y < 0.05 && p.y > -0.06 && Math.abs(p.x) > 0.05 && p.z > -0.035) dir.z -= 0.22;
    // 顔の前には垂らさない: 横へよけて後ろへ
    if (!opts.front && p.z > -0.01 && p.y < 0.085 && Math.abs(p.x) < 0.085) { const sx = p.x >= 0.012 ? 1 : -1; dir.x += sx * 0.30; dir.z -= 0.30; }
    if (opts.front && p.y < 0.05 && Math.abs(p.x) < 0.066) dir.x += Math.sign(p.x) * 0.25;
    dir.x += (R() - 0.5) * 0.04; dir.z += (R() - 0.5) * 0.04;
    dir.normalize();
    p.addScaledVector(dir, step); L += step;
    if (bodyPush(p, layerOff)) {
      // 押し戻されたら面にそってすべる
      const c = new THREE.Vector3().subVectors(p, pts[pts.length - 1]).normalize(); dir.lerp(c, 0.6).normalize();
    }
    pts.push(p.clone());
    if (p.y < (opts.endY ?? -0.40)) break;
  }
  smoothLine(pts, 3);
  return resample(pts, opts.n || 34);
}

export async function buildHeadHair({ cap, quality = 1, seed = 5 } = {}) {
  const group = new THREE.Group();
  const capMesh = new THREE.Mesh(cap.geo, capMaterial()); capMesh.frustumCulled = false; group.add(capMesh);
  // 根もとの候補: 地肌の層の頂点
  const P = cap.raw.position, Nr = cap.raw.normal, reg = cap.raw.aAux, nv = P.length / 3;
  const R = rng(seed);
  const out = { pos: [], nrm: [], tan: [], h: [], m: [], f: [], idx: [] };
  const C = new THREE.Vector3(0, 0.025, -0.015);
  const massHead = (p, o) => {
    // 頭のまわりは中心から外向き、首より下は背中から外向き
    o.subVectors(p, C);
    if (p.y < -0.03) { o.set(p.x * 1.2, 0.15, p.z + 0.02); }
    return o.normalize();
  };
  const count = Math.round(430 * quality);
  const roots = [];
  for (let tries = 0; roots.length < count && tries < count * 40; tries++) {
    const v = Math.floor(R() * nv);
    const r = reg[v * 4] / 255;
    if (r < 0.25) continue;
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (y < -0.04) continue;
    roots.push(v);
  }
  const tmpN = new THREE.Vector3();
  let ci = 0;
  for (const v of roots) {
    const root = new THREE.Vector3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    const n0 = new THREE.Vector3(Nr[v * 4] / 32767, Nr[v * 4 + 1] / 32767, Nr[v * 4 + 2] / 32767).normalize();
    const layer = R();
    const off = 0.003 + layer * 0.009;
    root.addScaledVector(n0, -0.0015);
    const cl = growClump(root, n0, off, 0.30 + R() * 0.25, R, { endY: -0.30 - R() * 0.14 });
    const w = 0.0046 + R() * 0.0036;
    addClump(out, cl, w, w * 0.55, 0.42, 6, R(), massHead, 0.55 + 0.45 * layer, null);
    ci++;
  }
  // 顔まわりの束（こめかみから肩の前へ）
  const frame = [[0.050, 0.060, 0.046], [0.058, 0.048, 0.032], [0.044, 0.070, 0.040], [-0.050, 0.060, 0.046], [-0.056, 0.050, 0.030], [-0.040, 0.072, 0.044]];
  for (const f of frame) {
    const root = new THREE.Vector3(f[0], f[1], f[2]);
    const n0 = new THREE.Vector3().subVectors(root, C).normalize();
    root.addScaledVector(n0, 0.002);
    const cl = growClump(root, n0, 0.010, 0.36 + R() * 0.06, R, { front: true, endY: -0.30 });
    addClump(out, cl, 0.0060, 0.0036, 0.45, 7, R(), massHead, 0.95, null);
  }
  // はね毛（もつれているときだけ外へ出る）
  const nFrizz = Math.round(120 * quality);
  for (let i = 0; i < nFrizz; i++) {
    const v = roots[Math.floor(R() * roots.length)];
    const root = new THREE.Vector3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    const n0 = new THREE.Vector3(Nr[v * 4] / 32767, Nr[v * 4 + 1] / 32767, Nr[v * 4 + 2] / 32767).normalize();
    const cl = growClump(root, n0, 0.010, 0.10 + R() * 0.16, R, { n: 14, endY: -0.30 });
    const fo = [];
    const kick = new THREE.Vector3(R() - 0.5, R() * 0.8, R() - 0.5).normalize();
    for (let k = 0; k < cl.length; k++) { const t = k / (cl.length - 1); massHead(cl[k], tmpN); const a = Math.pow(t, 1.4) * (0.018 + 0.03 * R()); fo.push((tmpN.x * 0.7 + kick.x * 0.5) * a, (tmpN.y * 0.7 + kick.y * 0.5) * a, (tmpN.z * 0.7 + kick.z * 0.5) * a); }
    addClump(out, cl, 0.0011, 0.0005, 0.9, 4, R(), massHead, 0.9, fo);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(out.nrm, 3));
  geo.setAttribute('aT', new THREE.Float32BufferAttribute(out.tan, 3));
  geo.setAttribute('aH', new THREE.Float32BufferAttribute(out.h, 4));
  geo.setAttribute('aM', new THREE.Float32BufferAttribute(out.m, 4));
  geo.setAttribute('aF', new THREE.Float32BufferAttribute(out.f, 3));
  geo.setIndex(out.idx);
  const tubes = new THREE.Mesh(geo, hairTubeMaterial()); tubes.frustumCulled = false; group.add(tubes);
  console.log('head hair clumps', ci, 'verts', out.pos.length / 3);
  return {
    group, capMesh, tubes,
    update(t, st) { if (st && st.order !== undefined) HEADHAIR.uOrder.value = st.order; if (st && st.frizz !== undefined) HEADHAIR.uFrizz.value = st.frizz; },
  };
}

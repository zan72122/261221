// 右の耳の後ろから胸の前へたれる三つ編み。ほどいたものからもらった色つきの糸が1本ずつ編みこまれていく
import { THREE, makeMat, GLSL_COMMON } from './gl.js';
import { GLSL_HAIR } from './hairshade.js';
import { HAIR_COL, HEADHAIR } from './princess/hair.js';
import { RIG, GLSL_RIG, headScale } from './princess/rig.js';
import { Path } from './path.js';

export const MAX_THREADS = 12;
const CENTER = [[-0.060, 0.012, -0.050], [-0.074, -0.040, -0.034], [-0.088, -0.120, -0.004], [-0.094, -0.200, 0.036], [-0.084, -0.290, 0.074], [-0.074, -0.380, 0.088], [-0.068, -0.450, 0.090]];
const NS = 150, CROSS = 10;

const VS = /* glsl */`
  ${GLSL_COMMON}
  ${GLSL_RIG}
  attribute vec3 aT; attribute vec4 aH, aM; attribute float aThread;
  uniform float uReveal[${MAX_THREADS}];
  varying vec3 vT, vN, vM, vW; varying vec4 vH; varying float vAo, vTh, vRev;
  void rigVec(inout vec3 v, float wn, float wh){ vec3 a = mat3(uMNeck) * v, b = mat3(uMHead) * v; v = mix(mix(v, a, wn), b, wh); v = mat3(uMChest) * v; }
  void main(){
    vec3 r = position, p = position, n = normal, T = aT, M = aM.xyz;
    float t = aH.w;
    float sw = pow(t, 1.5);
    p.x += sin(uTime * 1.1) * 0.003 * sw; p.z += sin(uTime * 0.8 + 1.0) * 0.002 * sw + uWind.z * 0.01 * sw;
    float wn = smoothstep(-0.215, -0.135, r.y), wh = smoothstep(-0.115, -0.03, r.y);
    p = headScaleP(p, r);
    rigBody(p, n, r, wn, wh, 1.0);
    rigVec(T, wn, wh); rigVec(M, wn, wh);
    float rev = 1.0;
    vTh = aThread;
    if (aThread >= 0.0) { int k = int(aThread + 0.5); for (int i = 0; i < ${MAX_THREADS}; i++) if (i == k) rev = uReveal[i]; }
    vRev = rev;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vW = wp.xyz; mat3 mm = mat3(modelMatrix);
    vN = normalize(mm * n); vT = normalize(mm * T); vM = normalize(mm * M); vH = aH; vAo = aM.w;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const FS = /* glsl */`
  ${GLSL_COMMON}
  ${GLSL_HAIR}
  uniform float uOrder; uniform vec3 uTC[${MAX_THREADS}];
  varying vec3 vT, vN, vM, vW; varying vec4 vH; varying float vAo, vTh, vRev;
  void main(){
    vec3 V = normalize(cameraPosition - vW), T = normalize(vT), N0 = normalize(vN), M = normalize(vM);
    if (vTh < 0.0) {
      vec3 N = normalize(mix(N0, M, 0.35)); N = normalize(N - T * dot(N, T));
      float ao = vAo * mix(0.55, 1.0, dot(N0, M) * 0.5 + 0.5);
      gl_FragColor = vec4(hairShade(T, N, V, vW, vH.x, vH.y, vH.z, vH.w, sunDepthIn(vW, 1.4), ao, uOrder), 1.0);
    } else {
      if (vH.w > vRev) discard;   // まだ編みこまれていない所
      int k = int(vTh + 0.5); vec3 c = vec3(1.0);
      for (int i = 0; i < ${MAX_THREADS}; i++) if (i == k) c = uTC[i];
      // 絹の糸: 糸の向きにそったつや
      vec3 n = N0;
      float sh = sunShadow(vW, n, 1.5);
      vec3 col = c * (uSunCol * saturate(dot(n, uSunDir) * 0.7 + 0.3) * sh * 0.6 + uKeyCol * saturate(dot(n, uKeyDir) * 0.6 + 0.4) + ambientLight(n));
      vec3 h = normalize(V + uKeyDir); float th = dot(T, h); col += uKeyCol * pow(sqrt(1.0 - th * th), 40.0) * 0.6 * (c * 0.5 + 0.5);
      vec3 hs = normalize(V + uSunDir); float ts = dot(T, hs); col += uSunCol * pow(sqrt(1.0 - ts * ts), 60.0) * 0.4 * sh;
      // 編みこんだばかりの糸は光る
      float fresh = smoothstep(0.92, 1.0, vRev) * (1.0 - smoothstep(1.0, 1.6, vRev));
      col += c * (0.25 + 1.2 * fresh * (0.5 + 0.5 * sin(uTime * 8.0 - vH.w * 30.0)));
      gl_FragColor = vec4(col, 1.0);
    }
  }`;

export function buildBraid() {
  const path = new Path(CENTER, CENTER.map(() => [-1, 0.0, 0.25]), 0.002);
  const pos = [], nrm = [], tan = [], h = [], m = [], th = [], idx = [];
  const o = { p: new THREE.Vector3(), t: new THREE.Vector3(), u: new THREE.Vector3(), s: new THREE.Vector3() };
  const C = new THREE.Vector3(), Cn = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3();
  const strandAt = (k, s, out) => {
    path.eval(s * path.length, o);
    const A = 0.0105 * (1 - 0.45 * s) + 0.002;
    const ph = s * CROSS * Math.PI * 2 + (k / 3) * Math.PI * 2;
    out.copy(o.p).addScaledVector(o.s, Math.sin(ph) * A).addScaledVector(o.u, Math.sin(2 * ph) * A * 0.42 + 0.004);
    return out;
  };
  const tube = (curve, r0, flat, sides, seed, thread) => {
    const base = pos.length / 3;
    for (let i = 0; i <= NS; i++) {
      const s = i / NS;
      curve(s, C); curve(Math.min(s + 1 / NS, 1), Cn); if (i === NS) { curve(s - 1 / NS, Cn); T.subVectors(C, Cn).normalize(); } else T.subVectors(Cn, C).normalize();
      path.eval(s * path.length, o);
      N.copy(o.u).addScaledVector(T, -o.u.dot(T)).normalize(); B.crossVectors(T, N);
      const r = r0 * (1 - 0.35 * s) * (i === NS ? 0.4 : 1);
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
        pos.push(C.x + (B.x * c + N.x * sn * flat) * r, C.y + (B.y * c + N.y * sn * flat) * r, C.z + (B.z * c + N.z * sn * flat) * r);
        const nx = B.x * c * flat + N.x * sn, ny = B.y * c * flat + N.y * sn, nz = B.z * c * flat + N.z * sn, nl = Math.hypot(nx, ny, nz);
        nrm.push(nx / nl, ny / nl, nz / nl); tan.push(T.x, T.y, T.z); h.push(k / sides, s * 6, seed, s); m.push(o.u.x, o.u.y, o.u.z, 0.85); th.push(thread);
      }
    }
    for (let i = 0; i < NS; i++) for (let k = 0; k < sides; k++) { const k1 = (k + 1) % sides, a = base + i * sides, b = a + sides; idx.push(a + k, a + k1, b + k, a + k1, b + k1, b + k); }
  };
  for (let k = 0; k < 3; k++) tube((s, out) => strandAt(k, s, out), 0.0072, 0.62, 8, 40 + k, -1);
  // 色つきの糸: 毛すじのまわりをまく
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  for (let j = 0; j < MAX_THREADS; j++) {
    const k = j % 3, ph0 = j * 1.7;
    tube((s, out) => {
      strandAt(k, s, out); strandAt(k, Math.min(s + 0.004, 1), tmp);
      const Tt = tmp.sub(out).normalize();
      path.eval(s * path.length, o);
      const Nn = tmp2.copy(o.u).addScaledVector(Tt, -o.u.dot(Tt)).normalize(); const Bb = new THREE.Vector3().crossVectors(Tt, Nn);
      const ps = s * 46 + ph0, rr = 0.0068 * (1 - 0.35 * s) + 0.0012;
      return out.addScaledVector(Bb, Math.cos(ps) * rr).addScaledVector(Nn, Math.sin(ps) * rr * 0.65);
    }, 0.00125, 1.0, 5, 0, j);
  }
  // 編み終わりの金の留め具
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aT', new THREE.Float32BufferAttribute(tan, 3)); geo.setAttribute('aH', new THREE.Float32BufferAttribute(h, 4));
  geo.setAttribute('aM', new THREE.Float32BufferAttribute(m, 4)); geo.setAttribute('aThread', new THREE.Float32BufferAttribute(th, 1));
  geo.setIndex(idx);
  const reveal = new Array(MAX_THREADS).fill(0), colors = Array.from({ length: MAX_THREADS }, () => new THREE.Color(1, 1, 1));
  const mat = makeMat({ uniforms: { ...RIG, ...HAIR_COL, ...HEADHAIR, uReveal: { value: reveal }, uTC: { value: colors } }, vertexShader: VS, fragmentShader: FS });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
  // 姫の肌の座標での三つ編みの先と根もと（頭の拡大をかけたもの）
  path.eval(path.length * 0.985, o); const endSkin = headScale(o.p.clone());
  path.eval(path.length * 0.35, o); const midSkin = headScale(o.p.clone());
  path.eval(0.02, o); const topSkin = headScale(o.p.clone());
  return {
    mesh, mat, reveal, colors, endSkin, midSkin, topSkin, path,
    setThread(j, rgb, rev) { colors[j].setRGB(rgb[0], rgb[1], rgb[2]); reveal[j] = rev; },
  };
}

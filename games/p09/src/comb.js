// 金のくし（立体: 弓なりの背・飾りの花と宝石・歯）と、毛玉の表面の結び目（引っかかり）
import { THREE, makeMat, GLSL_COMMON, rng } from './gl.js';
import { GLSL_HAIR } from './hairshade.js';
import { HAIR_COL } from './princess/hair.js';

const GLSL_GOLD = /* glsl */`
vec3 envLight(vec3 r){ // 部屋の中の映りこみ: 上は暖かい石、窓の方向は明るい空、下は床
  float up = r.y * 0.5 + 0.5;
  vec3 c = mix(vec3(0.20, 0.13, 0.08), vec3(0.42, 0.36, 0.30), smoothstep(0.2, 0.8, up));
  c += uAmbSky * 1.4 * pow(saturate(dot(r, normalize(uSunDir + vec3(0.0, -0.3, 0.0)))), 6.0);
  c += uSunCol * pow(saturate(dot(r, uSunDir)), 300.0) * 6.0;
  return c;
}
vec3 goldShade(vec3 base, vec3 n, vec3 v, vec3 wp, float rough){
  vec3 r = reflect(-v, n);
  float fres = pow(1.0 - saturate(dot(n, v)), 5.0);
  vec3 F = base + (1.0 - base) * fres;
  float sh = sunShadow(wp, n, 1.5);
  vec3 h = normalize(v + uSunDir); float nh = saturate(dot(n, h));
  float a = rough * rough; float d = nh * nh * (a * a - 1.0) + 1.0; float D = a * a / (3.14159 * d * d);
  vec3 col = F * envLight(r) * 1.25;
  col += F * uSunCol * D * 0.25 * sh * saturate(dot(n, uSunDir));
  vec3 hk = normalize(v + uKeyDir); float nk = saturate(dot(n, hk)); float dk = nk * nk * (a * a - 1.0) + 1.0;
  col += F * uKeyCol * (a * a / (3.14159 * dk * dk)) * 0.12;
  col += base * ambientLight(n) * 0.15;
  return col;
}`;

function combGeometry() {
  const parts = [];
  // 背（弓なりに反った帯を押し出す）
  const sh = new THREE.Shape();
  const W = 0.105, H0 = 0.018, H1 = 0.034;
  sh.moveTo(-W / 2, 0);
  for (let i = 0; i <= 24; i++) { const t = i / 24, x = -W / 2 + W * t; sh.lineTo(x, H0 + (H1 - H0) * Math.sin(Math.PI * t)); }
  sh.lineTo(W / 2, 0); sh.lineTo(-W / 2, 0);
  const spine = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.0025, bevelSize: 0.0025, bevelSegments: 3, curveSegments: 24 });
  spine.translate(0, 0, -0.004);
  parts.push([spine, 0]);
  // 歯
  const nT = 15;
  for (let i = 0; i < nT; i++) {
    const x = -W / 2 + 0.006 + (W - 0.012) * (i / (nT - 1));
    const len = 0.050 - 0.010 * Math.pow(Math.abs(i / (nT - 1) - 0.5) * 2, 2);
    const tooth = new THREE.CylinderGeometry(0.0021, 0.0011, len, 8, 1); tooth.translate(x, -len / 2 + 0.002, 0);
    const tip = new THREE.SphereGeometry(0.0012, 8, 6); tip.translate(x, -len + 0.002, 0);
    parts.push([tooth, 0], [tip, 0]);
  }
  // 飾り: 花びら5枚と中心の宝石
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + Math.PI / 2;
    const p = new THREE.SphereGeometry(0.0062, 14, 10); p.scale(1, 0.62, 0.45); p.rotateZ(a); p.translate(Math.cos(a) * 0.0068, 0.030 + Math.sin(a) * 0.0068, 0.0065);
    parts.push([p, 0]);
  }
  const gem = new THREE.SphereGeometry(0.0055, 20, 14); gem.scale(1, 1, 0.7); gem.translate(0, 0.030, 0.0085);
  parts.push([gem, 1]);
  for (const sx of [-1, 1]) { const g2 = new THREE.SphereGeometry(0.0032, 14, 10); g2.translate(sx * 0.028, 0.026, 0.006); parts.push([g2, 2]); }
  // まとめる（aKind: 0 金, 1 桃色の宝石, 2 水色の宝石）
  const pos = [], nrm = [], kind = [], idx = [];
  for (const [g, k] of parts) {
    const gi = g.index ? g : g.toNonIndexed();
    const base = pos.length / 3;
    const P = gi.attributes.position.array, N = gi.attributes.normal.array;
    for (let i = 0; i < P.length / 3; i++) { pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); nrm.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); kind.push(k); }
    if (gi.index) for (const v of gi.index.array) idx.push(base + v); else for (let i = 0; i < P.length / 3; i++) idx.push(base + i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  geo.setIndex(idx);
  return geo;
}

export function buildComb() {
  const mat = makeMat({
    uniforms: { uGlow: { value: 0 } },
    vertexShader: /* glsl */`attribute float aKind; varying vec3 vN, vW, vL; varying float vK;
      void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vL = position; vN = normalize(mat3(modelMatrix) * normal); vK = aKind; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`${GLSL_COMMON} ${GLSL_GOLD} uniform float uGlow; varying vec3 vN, vW, vL; varying float vK;
      void main(){
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
        vec3 col;
        if (vK < 0.5) {
          // 金: 背には細い彫りの線
          float eng = smoothstep(0.85, 1.0, sin(vL.x * 900.0 + sin(vL.y * 300.0) * 2.0)) * step(0.004, vL.y);
          vec3 base = vec3(1.0, 0.76, 0.33) * (1.0 - eng * 0.35);
          col = goldShade(base, n, v, vW, mix(0.22, 0.4, eng));
        } else {
          vec3 gc = vK < 1.5 ? vec3(1.0, 0.32, 0.55) : vec3(0.35, 0.80, 1.0);
          vec3 r = reflect(-v, n);
          col = gc * (0.35 + 0.65 * pow(1.0 - saturate(dot(n, v)), 1.5)) * (ambientLight(n) + uKeyCol * 0.5) * 1.6;
          col += envLight(r) * 0.6 + uSunCol * pow(saturate(dot(r, uSunDir)), 120.0) * 3.0;
          col += gc * 0.25;
        }
        col += vec3(1.0, 0.8, 0.45) * uGlow * 0.35;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(combGeometry(), mat);
  mesh.frustumCulled = false;
  const group = new THREE.Group(); group.add(mesh);
  return { group, mesh, mat };
}

// ---------- 結び目（毛玉の表面の小さなもつれ） ----------
function knotCurve(t, out) {
  // (2,3) のトーラス結び目を少しつぶす
  const a = t * Math.PI * 2;
  const r = 0.55 + 0.30 * Math.cos(3 * a);
  return out.set(r * Math.cos(2 * a), r * Math.sin(2 * a), 0.35 * Math.sin(3 * a));
}
function knotGeometry() {
  const N = 90, S = 6, pos = [], straight = [], nrm = [], h = [], idx = [];
  const c = new THREE.Vector3(), c2 = new THREE.Vector3(), T = new THREE.Vector3(), Nn = new THREE.Vector3(), Bn = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    knotCurve(t, c); knotCurve(t + 0.002, c2); T.subVectors(c2, c).normalize();
    Nn.crossVectors(T, up).normalize(); if (Nn.lengthSq() < 0.1) Nn.set(1, 0, 0); Bn.crossVectors(T, Nn);
    const sx = (t - 0.5) * 0.06, sy = 0.012 + t * 0.10;
    for (let s = 0; s < S; s++) {
      const a = (s / S) * Math.PI * 2, r = 0.13;
      const ox = Nn.x * Math.cos(a) * r + Bn.x * Math.sin(a) * r, oy = Nn.y * Math.cos(a) * r + Bn.y * Math.sin(a) * r, oz = Nn.z * Math.cos(a) * r + Bn.z * Math.sin(a) * r;
      pos.push(c.x + ox, c.y + oy, c.z + oz);
      straight.push(sx + ox * 0.3, sy * 10, oz * 0.3 + 0.2);
      const nl = Math.hypot(ox, oy, oz) || 1; nrm.push(ox / nl, oy / nl, oz / nl);
      h.push(s / S, t * 3.0, T.x, T.y);
    }
  }
  for (let i = 0; i < N; i++) for (let s = 0; s < S; s++) { const s1 = (s + 1) % S, a = i * S, b = a + S; idx.push(a + s, a + s1, b + s, a + s1, b + s1, b + s); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aStraight', new THREE.Float32BufferAttribute(straight, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('aH', new THREE.Float32BufferAttribute(h, 4)); g.setIndex(idx);
  return g;
}
export function buildKnots(max = 10) {
  const geo = knotGeometry();
  const inst = new Float32Array(max * 4);     // xyz: 位置, w: 大きさ
  const nrm = new Float32Array(max * 4);      // xyz: 表面の向き, w: ほどけ具合
  geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(inst, 4));
  geo.setAttribute('iNrm', new THREE.InstancedBufferAttribute(nrm, 4));
  geo.instanceCount = max;
  const mat = makeMat({
    uniforms: { ...HAIR_COL, uHi: { value: -1 } },
    vertexShader: /* glsl */`
      ${GLSL_COMMON}
      attribute vec3 aStraight; attribute vec4 aH, iPos, iNrm;
      uniform float uHi;
      varying vec3 vN, vW, vT; varying vec4 vH; varying float vHi;
      void main(){
        vec3 nz = normalize(iNrm.xyz);
        vec3 tx = normalize(cross(abs(nz.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), nz)); vec3 ty = cross(nz, tx);
        float u = smoothstep(0.0, 1.0, iNrm.w);
        float hi = step(abs(uHi - float(gl_InstanceID)), 0.5);
        vec3 lp = mix(position, aStraight, u) * (1.0 + 0.10 * sin(uTime * 9.0) * hi);
        float sc = iPos.w * (1.0 - smoothstep(0.75, 1.0, iNrm.w));
        // 結び目は表面の上に寝かせる（z が表面の外向き）
        vec3 p = iPos.xyz + (tx * lp.x + ty * lp.y + nz * (lp.z * 0.6 + 0.25)) * sc;
        vec3 n = normalize(tx * normal.x + ty * normal.y + nz * normal.z);
        vW = p; vN = n; vH = aH; vHi = hi;
        vT = normalize(tx * aH.z + ty * aH.w);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_HAIR}
      varying vec3 vN, vW, vT; varying vec4 vH; varying float vHi;
      void main(){
        vec3 V = normalize(cameraPosition - vW), N = normalize(vN), T = normalize(vT);
        vec3 col = hairShade(T, N, V, vW, vH.x, vH.y, 3.0, 0.6, 0.0, 0.9, 0.3);
        // 光る結び目（ここをとかしてね、のしるし）
        float tw = 0.5 + 0.5 * sin(uTime * 4.0 + vH.y * 2.0);
        col = col * 0.9 + vec3(1.0, 0.74, 0.32) * (0.10 + 0.10 * tw + 0.22 * vHi * (0.6 + 0.4 * tw));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
  return { mesh, inst, nrm, attrs: [geo.attributes.iPos, geo.attributes.iNrm], max };
}

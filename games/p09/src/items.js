// 毛玉の中から出てくるもの: 小鳥・どんぐり・リボン（立体）。出てきたあとは部屋に残る
import { THREE, makeMat, GLSL_COMMON } from './gl.js';

const toyMat = (opts = {}) => makeMat({
  uniforms: { uFlash: { value: 0 } },
  vertexShader: /* glsl */`attribute vec3 color; attribute float aGloss; varying vec3 vN, vW, vC; varying float vG;
    void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vC = color; vG = aGloss; gl_Position = projectionMatrix * viewMatrix * wp; }`,
  fragmentShader: /* glsl */`${GLSL_COMMON} uniform float uFlash; varying vec3 vN, vW, vC; varying float vG;
    void main(){ vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
      float sh = sunShadow(vW, n, 1.4);
      vec3 col = vC * (uSunCol * saturate(dot(n, uSunDir) * 0.8 + 0.2) * sh * 0.8 + uKeyCol * saturate(dot(n, uKeyDir) * 0.6 + 0.4) + ambientLight(n));
      vec3 h = normalize(v + uKeyDir); col += uKeyCol * pow(saturate(dot(n, h)), mix(8.0, 90.0, vG)) * vG * 0.9;
      vec3 hs = normalize(v + uSunDir); col += uSunCol * pow(saturate(dot(n, hs)), 60.0) * vG * sh * 0.5;
      col += vC * pow(1.0 - saturate(dot(n, v)), 3.0) * 0.35 * ambientLight(-v);
      col += vec3(1.0, 0.9, 0.6) * uFlash;
      gl_FragColor = vec4(col, 1.0); }`,
  ...opts,
});
// 部品をまとめて1つの形に（色・つやつき）
function merge(parts) {
  const pos = [], nrm = [], col = [], gl = [], idx = [];
  for (const [g0, c, gloss = 0.3] of parts) {
    const g = g0.index ? g0 : g0.toNonIndexed();
    const base = pos.length / 3, P = g.attributes.position.array, N = g.attributes.normal.array;
    const cc = new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
    for (let i = 0; i < P.length / 3; i++) { pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); nrm.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); col.push(cc.r, cc.g, cc.b); gl.push(gloss); }
    if (g.index) for (const v of g.index.array) idx.push(base + v); else for (let i = 0; i < P.length / 3; i++) idx.push(base + i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('aGloss', new THREE.Float32BufferAttribute(gl, 1)); geo.setIndex(idx);
  return geo;
}
const S = (r, ws = 24, hs = 16) => new THREE.SphereGeometry(r, ws, hs);
const tr = (g, x, y, z) => { g.translate(x, y, z); return g; };
const sc = (g, x, y, z) => { g.scale(x, y, z); return g; };

function birdModel() {
  const body = merge([
    [tr(sc(S(0.032), 1, 0.9, 1.25), 0, 0, 0), [120, 186, 240], 0.25],
    [tr(sc(S(0.026), 0.9, 0.8, 1.0), 0, -0.008, 0.012), [250, 246, 236], 0.2],
    [tr(S(0.024), 0, 0.030, 0.026), [120, 186, 240], 0.25],
    [tr(sc(S(0.010), 1.4, 0.8, 0.6), 0, 0.024, 0.042), [250, 220, 230], 0.2],
    [tr(new THREE.ConeGeometry(0.0062, 0.016, 12).rotateX(Math.PI / 2), 0, 0.028, 0.054), [255, 190, 70], 0.5],
    [tr(S(0.0052, 14, 10), 0.0125, 0.036, 0.042), [20, 18, 24], 0.95], [tr(S(0.0052, 14, 10), -0.0125, 0.036, 0.042), [20, 18, 24], 0.95],
    [tr(S(0.0016, 8, 6), 0.0140, 0.0385, 0.0465), [255, 255, 255], 0.2], [tr(S(0.0016, 8, 6), -0.0110, 0.0385, 0.0465), [255, 255, 255], 0.2],
    [tr(sc(new THREE.ConeGeometry(0.016, 0.045, 14), 1, 1, 0.35).rotateX(-Math.PI / 2 - 0.4), 0, 0.004, -0.050), [90, 150, 220], 0.3],
    [tr(new THREE.CylinderGeometry(0.0016, 0.0016, 0.018, 6), 0.010, -0.032, 0.004), [255, 170, 70], 0.3], [tr(new THREE.CylinderGeometry(0.0016, 0.0016, 0.018, 6), -0.010, -0.032, 0.004), [255, 170, 70], 0.3],
  ]);
  const wing = merge([[tr(sc(S(0.030, 18, 10), 0.28, 0.55, 1.0), 0, 0, -0.008), [95, 160, 228], 0.3], [tr(sc(S(0.020, 14, 8), 0.24, 0.45, 0.8), 0.002, -0.004, -0.024), [70, 130, 210], 0.3]]);
  const g = new THREE.Group(); const mat = toyMat();
  const b = new THREE.Mesh(body, mat); g.add(b);
  const wl = new THREE.Mesh(wing, mat), wr = new THREE.Mesh(wing, mat);
  const pl = new THREE.Group(), pr = new THREE.Group(); pl.position.set(0.026, 0.008, 0); pr.position.set(-0.026, 0.008, 0); wl.position.x = 0.004; wr.position.x = -0.004;
  pl.add(wl); pr.add(wr); g.add(pl, pr);
  return { group: g, mat, wings: [pl, pr] };
}
function acornModel() {
  const nut = sc(S(0.026, 28, 20), 1, 1.25, 1);
  const cap = new THREE.SphereGeometry(0.0285, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.5); sc(cap, 1, 0.62, 1); tr(cap, 0, 0.014, 0);
  // かさのぶつぶつ
  const parts = [[nut, [168, 104, 48], 0.7], [cap, [120, 84, 50], 0.15], [tr(new THREE.CylinderGeometry(0.0028, 0.0034, 0.014, 8), 0, 0.036, 0), [100, 70, 40], 0.1]];
  for (let i = 0; i < 26; i++) { const a = i * 2.399, h = (i / 26); const r = 0.0285 * Math.sqrt(1 - h * h * 0.8); const bb = S(0.0042, 8, 6); tr(bb, Math.cos(a) * r, 0.014 + h * 0.016, Math.sin(a) * r); parts.push([bb, [132, 94, 58], 0.1]); }
  parts.push([tr(sc(S(0.006, 10, 8), 1, 1.2, 1), 0, -0.032, 0), [140, 86, 40], 0.4]);
  const g = new THREE.Group(); const mat = toyMat(); g.add(new THREE.Mesh(merge(parts), mat));
  return { group: g, mat };
}
function ribbonModel() {
  const parts = [];
  const loop = (sx) => { const t = new THREE.TorusGeometry(0.020, 0.0055, 10, 28, Math.PI * 1.55); sc(t, 1.0, 0.75, 0.35); t.rotateZ(sx > 0 ? -0.75 : Math.PI - 0.75 + Math.PI * 0.0); tr(t, sx * 0.020, 0.002, 0); return t; };
  parts.push([loop(1), [255, 120, 160], 0.6], [loop(-1), [255, 120, 160], 0.6], [sc(S(0.0085), 1, 1.1, 0.7), [240, 90, 140], 0.6]);
  for (const sx of [-1, 1]) { const tail = new THREE.BoxGeometry(0.010, 0.040, 0.003, 1, 6, 1); tail.rotateZ(sx * 0.35); tr(tail, sx * 0.010, -0.024, 0); parts.push([tail, [255, 120, 160], 0.6]); }
  const g = new THREE.Group(); const mat = toyMat(); g.add(new THREE.Mesh(merge(parts), mat));
  return { group: g, mat };
}

// 糸の色（もらえる色）
export const THREAD_COLORS = { bird: [0.30, 0.66, 1.0], acorn: [0.98, 0.58, 0.16], ribbon: [1.0, 0.34, 0.58] };

export class Item {
  constructor(kind) {
    this.kind = kind;
    const m = kind === 'bird' ? birdModel() : kind === 'acorn' ? acornModel() : ribbonModel();
    this.group = m.group; this.mat = m.mat; this.wings = m.wings;
    this.group.visible = false; this.state = 'hidden'; this.t = 0; this.size = 1.6; this.onRest = null; this.baseYaw = 0; this.seed = Math.random();
    this.p = new THREE.Vector3(); this.from = new THREE.Vector3(); this.to = new THREE.Vector3(); this.n = new THREE.Vector3(0, 1, 0);
  }
  // 毛玉の表面の点 p（外向き n）から出てくる
  emerge(p, n, rest, faceTo) { this.state = 'emerge'; this.t = 0; this.from.copy(p); this.n.copy(n); this.to.copy(rest); this.faceTo = faceTo ? faceTo.clone() : null; this.group.visible = true; this.group.scale.setScalar(0.01); }
  update(dt, time) {
    this.t += dt; const t = this.t, g = this.group;
    this.mat.uniforms.uFlash.value = Math.max(0, 0.6 - t * 0.8) * (this.state === 'emerge' ? 1 : 0);
    if (this.state === 'emerge') {
      const k = Math.min(t / 0.7, 1), e = 1 - Math.pow(1 - k, 3);
      g.position.copy(this.from).addScaledVector(this.n, 0.05 * e + 0.03 * Math.sin(k * Math.PI));
      g.scale.setScalar((0.01 + 0.99 * e * (1 + 0.25 * Math.sin(k * Math.PI))) * this.size);
      g.rotation.set(0, Math.atan2(this.n.x, this.n.z), Math.sin(t * 20) * 0.2 * (1 - k));
      if (this.wings) for (const [i, w] of this.wings.entries()) w.rotation.z = (i ? -1 : 1) * Math.sin(t * 40) * 0.8 * k;
      if (t > 1.3) { this.state = 'travel'; this.t = 0; this.from.copy(g.position); }
    } else if (this.state === 'travel') {
      const dur = this.kind === 'acorn' ? 1.6 : 2.4;
      const k = Math.min(t / dur, 1), e = k * k * (3 - 2 * k);
      g.position.lerpVectors(this.from, this.to, e);
      if (this.kind === 'acorn') { g.position.y = Math.max(this.to.y, this.from.y * (1 - e) + Math.abs(Math.sin(e * Math.PI * 3)) * 0.06 * (1 - e)); g.rotation.x += dt * 8 * (1 - k); }
      else { g.position.y += Math.sin(e * Math.PI) * (this.kind === 'bird' ? 0.45 : 0.30); }
      const d = new THREE.Vector3().subVectors(this.to, this.from);
      if (this.kind !== 'acorn') g.rotation.set(0, Math.atan2(d.x, d.z), Math.sin(t * 5) * 0.15);
      if (this.wings) for (const [i, w] of this.wings.entries()) w.rotation.z = (i ? -1 : 1) * (0.3 + Math.sin(t * 34) * 0.9) * (1 - k * 0.7);
      if (this.kind === 'ribbon') g.rotation.z = Math.sin(t * 6) * 0.5;
      if (k >= 1) { this.state = 'rest'; this.t = 0; this.baseYaw = g.rotation.y; if (this.faceTo) { this.baseYaw = Math.atan2(this.faceTo.x - g.position.x, this.faceTo.z - g.position.z); g.rotation.set(0, this.baseYaw, 0); } if (this.onRest) { const f = this.onRest; this.onRest = null; f(this); } }
    } else if (this.state === 'rest') {
      if (this.kind === 'bird') {
        g.rotation.x = Math.sin(time * 1.7) * 0.06; g.position.y = this.to.y + Math.abs(Math.sin(time * 0.9)) * 0.004;
        g.rotation.y = this.baseYaw + Math.sin(time * 0.37 + this.seed * 9) * 0.45 + (Math.sin(time * 0.21 + this.seed * 5) > 0.55 ? 0.5 : 0);
        if (this.wings) for (const [i, w] of this.wings.entries()) w.rotation.z = (i ? -1 : 1) * (Math.sin(time * 0.7) > 0.95 ? Math.sin(time * 40) * 0.7 : 0.05);
      } else if (this.kind === 'ribbon') { if (!this.follow) g.rotation.z = Math.sin(time * 1.3) * 0.12; }
    }
  }
}

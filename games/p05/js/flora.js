// Everything that grows: tubes (twigs, roots, limbs) whose growth front is evaluated in the vertex shader from
// a per-bud clock, and instanced leaves / blossoms / fruit that unfold from the same clocks.
import * as THREE from 'three';
import { U, GLSL_NOISE, GLSL_CLOCK, GLSL_WIND, GLSL_FLOOR, bindShared, allocClock, clockData } from './shared.js';
import { GLSL_WOOD_FRAG, woodUniforms } from './wood.js';
import { FloatBuf, UintBuf, makeRng, vnoise, clamp, TAU } from './util.js';

const V3 = THREE.Vector3;
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
export const RISE_T0 = 10, RISE_T1 = 38;   // clock seconds over which limbs lift into their final pose

// ---------------------------------------------------------------------------------------------------
// Tubes
// ---------------------------------------------------------------------------------------------------
class TubeBuilder {
  constructor() { this.pos = new FloatBuf(1 << 18); this.nor = new FloatBuf(1 << 18); this.grow = new FloatBuf(1 << 18); this.rise = new FloatBuf(1 << 18); this.misc = new FloatBuf(1 << 18); this.idx = new UintBuf(1 << 19); this.nv = 0; }
  // pts: [{p, r, birth, flex, rise?}]  opts: {clk, spec, growK(r) | number, barkK, along0}
  addPath(pts, o) {
    const n = pts.length; if (n < 2) return;
    let rmax = 0; for (const p of pts) rmax = Math.max(rmax, p.r);
    const rad = o.radial ?? (rmax < 0.006 ? 3 : rmax < 0.02 ? 4 : rmax < 0.05 ? 6 : rmax < 0.12 ? 8 : rmax < 0.3 ? 11 : 16);
    const v0 = this.nv;
    const T = new V3(), N = new V3(), B = new V3(), prevT = new V3();
    let along = o.along0 ?? 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(n - 1, i + 1)].p;
      T.subVectors(b, a).normalize();
      if (i === 0) { N.set(0, 1, 0); if (Math.abs(T.y) > 0.9) N.set(1, 0, 0); N.addScaledVector(T, -N.dot(T)).normalize(); }
      else { _q.setFromUnitVectors(prevT, T); N.applyQuaternion(_q); N.addScaledVector(T, -N.dot(T)).normalize(); }
      B.crossVectors(T, N); prevT.copy(T);
      if (i > 0) along += pts[i].p.distanceTo(pts[i - 1].p);
      const P = pts[i], r = P.r;
      const gk = typeof o.growK === 'function' ? o.growK(r) : (o.growK ?? 1 / (1.5 + r * 45));
      const bk = o.barkK ?? (r > 0.05 ? clamp(0.05 / r, 0.12, 1) : 1);
      for (let k = 0; k < rad; k++) {
        const th = (k / rad) * TAU, cs = Math.cos(th), sn = Math.sin(th);
        _a.copy(N).multiplyScalar(cs).addScaledVector(B, sn);
        this.pos.push3(P.p.x + _a.x * r, P.p.y + _a.y * r, P.p.z + _a.z * r);
        this.nor.push3(_a.x, _a.y, _a.z);
        this.grow.push4(P.birth, o.clk, gk, P.flex);
        if (P.rise) this.rise.push3(P.rise.x, P.rise.y, P.rise.z); else this.rise.push3(0, 0, 0);
        this.misc.push4(r, o.spec ?? 0, along * bk, bk);
      }
    }
    // tip vertex
    const L = pts[n - 1];
    T.subVectors(L.p, pts[n - 2].p).normalize();
    this.pos.push3(L.p.x + T.x * L.r * 1.5, L.p.y + T.y * L.r * 1.5, L.p.z + T.z * L.r * 1.5);
    this.nor.push3(T.x, T.y, T.z); this.grow.push4(L.birth, o.clk, typeof o.growK === 'function' ? o.growK(L.r) : (o.growK ?? 1 / (1.5 + L.r * 45)), L.flex);
    if (L.rise) this.rise.push3(L.rise.x, L.rise.y, L.rise.z); else this.rise.push3(0, 0, 0);
    this.misc.push4(0.0001, o.spec ?? 0, along, 1);
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < rad; k++) {
      const a = v0 + i * rad + k, b = v0 + i * rad + ((k + 1) % rad), c = a + rad, d = b + rad;
      this.idx.push3(a, c, b); this.idx.push3(b, c, d);
    }
    const tip = v0 + n * rad;
    for (let k = 0; k < rad; k++) this.idx.push3(v0 + (n - 1) * rad + k, tip, v0 + (n - 1) * rad + ((k + 1) % rad));
    this.nv += n * rad + 1;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.done(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.done(), 3));
    g.setAttribute('aGrow', new THREE.BufferAttribute(this.grow.done(), 4));
    g.setAttribute('aRise', new THREE.BufferAttribute(this.rise.done(), 3));
    g.setAttribute('aMisc', new THREE.BufferAttribute(this.misc.done(), 4));
    g.setIndex(new THREE.BufferAttribute(this.idx.done(), 1));
    return g;
  }
}

const TUBE_VERT_PARS = /* glsl */`
attribute vec4 aGrow; attribute vec3 aRise; attribute vec4 aMisc;
${GLSL_NOISE}
${GLSL_CLOCK}
${GLSL_WIND}
`;
const TUBE_VERT_BEGIN = /* glsl */`
float tClk = growClock(aGrow.y);
float tC = tClk - aGrow.x;
float tS = tC <= 0.0 ? 0.0 : (1.0 - exp(-tC * aGrow.z)) * (0.82 + 0.18 * smoothstep(0.0, 60.0, tC));
vec3 tCenter = position - normal * aMisc.x + aRise * smoothstep(${RISE_T0.toFixed(1)}, ${RISE_T1.toFixed(1)}, tClk);
vec3 transformed = tCenter + normal * (aMisc.x * tS) + windSway(tCenter, aGrow.w);
`;
function makeTubeMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uPulse', 'uClockTex', 'uWind']);
    Object.assign(sh.uniforms, woodUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + TUBE_VERT_PARS + 'varying vec3 vTW; varying vec3 vTP; varying vec4 vTM;')
      .replace('#include <begin_vertex>', TUBE_VERT_BEGIN + /* glsl */`
        vTP = transformed;
        vec3 off = normal * aMisc.x * aMisc.w;
        vTW = vec3(aMisc.z, off.x + off.y * 0.7, off.z - off.y * 0.7);
        vTM = vec4(aMisc.x, aMisc.y, tC, tS);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTW; varying vec3 vTP; varying vec4 vTM; vec3 tEmis;\n' + GLSL_WOOD_FRAG)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          int si = int(vTM.y + 0.5);
          vec4 fib = n3v(vTW * vec3(5.0, 300.0, 300.0)); vec4 lowf = n3v(vTW * vec3(1.6, 22.0, 22.0) + 7.3);
          vec4 bk = barkPattern(vTW, si, fib, lowf, log2(max(length(dFdx(vTW)), length(dFdy(vTW))) + 1e-6));
          float k1 = step(0.5, uBarkP[si].z);
          float young = smoothstep(0.02, 0.006, vTM.x) * (1.0 - 0.6 * smoothstep(20.0, 90.0, vTM.z));
          float ageK = smoothstep(1.0, 12.0, vTM.z);
          vec3 twig = mix(vec3(0.34, 0.50, 0.14), mix(uBarkB[si], vec3(0.36, 0.20, 0.12), 0.5), ageK) * (0.85 + 0.3 * fib.r);
          vec3 col = mix(bk.rgb, twig, young);
          vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          float mossN = n3(vTP * 9.0 + 2.2) * 0.6 + n3(vTP * 33.0) * 0.4;
          float moss = smoothstep(0.03, 0.12, vTM.x) * smoothstep(0.35, 0.9, wn.y) * smoothstep(0.46, 0.6, mossN) * smoothstep(25.0, 80.0, vTM.z);
          col = mix(col, mix(vec3(0.05, 0.12, 0.02), vec3(0.17, 0.30, 0.05), fib.r), moss * 0.85);
          diffuseColor.rgb = col;
          roughnessFactor = mix(mix(0.96, 0.66, k1), 0.62, young);
          float hh = bk.a * mix(0.014, 0.004, k1) * (1.0 - young) / max(vTW.z * 0.0 + 1.0, 1.0) + moss * (mossN - 0.4) * 0.012;
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float hx = dFdx(hh), hy = dFdy(hh);
          float lim = 1.0 / (1.0 + length(vec2(hx, hy)) / max(max(length(dpx), length(dpy)), 1e-6) * 1.4);
          hx *= lim; hy *= lim;
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2));
          float gold = goldPulse(vTP, wn);
          tEmis = vec3(1.0, 0.66, 0.2) * (1.0 - exp(-gold * 0.9)) * (0.25 + fib.r * fib.r * 1.2)
                + vec3(0.5, 0.9, 0.25) * 0.5 * smoothstep(0.35, 0.0, vTM.z) * step(0.0, vTM.z);   // the growing tip glows
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += tEmis;');
  };
  return m;
}
function makeTubeDepthMaterial() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uClockTex', 'uWind']);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + TUBE_VERT_PARS).replace('#include <begin_vertex>', TUBE_VERT_BEGIN);
  };
  return m;
}

// ---------------------------------------------------------------------------------------------------
// Instanced leaves / flowers / fruit
// ---------------------------------------------------------------------------------------------------
function simpleLeafGeometry(rows = 4) {
  // unit leaf: y = 0..1 along the blade, x = -1..1 across (shaped in the shader), z = up
  const pos = [], leaf = [], nor = [], idx = [];
  for (let j = 0; j < rows; j++) for (let i = -1; i <= 1; i++) { const v = j / (rows - 1); pos.push(i, v, 0); leaf.push(i, v); nor.push(0, 0, 1); }
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < 2; i++) { const a = j * 3 + i, b = a + 1, c = a + 3, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 2)); g.setIndex(idx);
  return g;
}
function lobedLeafGeometry(kind) {
  // fan around the point where the stalk meets the blade; outline r(a) gives oak lobes or maple points
  const A = kind === 'maple' ? 30 : 26, pos = [0, 0, 0, 0, kind === 'maple' ? 0.38 : 0.45, 0.02], leaf = [0, 0, 0, 0.4], nor = [0, 0, 1, 0, 0, 1], idx = [];
  const cy = kind === 'maple' ? 0.38 : 0.45;
  for (let i = 0; i <= A; i++) {
    const a = -Math.PI / 2 + (i / A) * TAU;
    let r;
    if (kind === 'maple') {
      const lobes = [Math.PI / 2, Math.PI / 2 - 1.05, Math.PI / 2 + 1.05, Math.PI / 2 - 2.05, Math.PI / 2 + 2.05];
      const len = [0.62, 0.5, 0.5, 0.33, 0.33];
      r = 0.16;
      for (let k = 0; k < 5; k++) { let d = Math.abs(((a - lobes[k] + Math.PI * 3) % TAU) - Math.PI); r = Math.max(r, len[k] * Math.max(0, 1 - d / 0.42) ** 0.75 + 0.16 * Math.max(0, 1 - d / 0.8)); }
      if (Math.abs(((a + Math.PI / 2 + Math.PI * 3) % TAU) - Math.PI) < 0.25) r = cy;
    } else {
      const t = Math.sin(a);                          // -1 (stalk) .. 1 (tip)
      r = (0.3 + 0.2 * t) * (0.72 + 0.28 * Math.cos(a * 7.0)) * (Math.abs(Math.cos(a)) * 0.9 + 0.55);
      r = Math.max(r, t > 0.95 ? 0.5 : 0); if (t < -0.9) r = cy;
    }
    const x = Math.cos(a) * r, y = cy + Math.sin(a) * r;
    pos.push(x, y, 0.06 * (x * x + (y - cy) * (y - cy))); leaf.push(x * 2, y); nor.push(0, 0, 1);
    if (i > 0) idx.push(1, 2 + i - 1, 2 + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 2)); g.setIndex(idx);
  return g;
}
function flowerGeometry() {
  // five notched petals lying open in the XZ plane (face +Y) + a small stamen cone.  aLeaf = (petal angle, distance 0..1; -1 for the centre)
  const pos = [], leaf = [], nor = [], idx = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + 0.3, c = Math.cos(a), s = Math.sin(a);
    const pt = (r, t, y) => { pos.push(c * r - s * t, y, s * r + c * t); nor.push(0, 1, 0); };
    const b = pos.length / 3;
    pt(0.06, 0, 0.0); leaf.push(a, 0.06);
    pt(0.58, 0.36, 0.1); leaf.push(a, 0.6);
    pt(1.0, 0.2, 0.16); leaf.push(a, 1.0);
    pt(0.84, 0.0, 0.1); leaf.push(a, 0.86);
    pt(1.0, -0.2, 0.16); leaf.push(a, 1.0);
    pt(0.58, -0.36, 0.1); leaf.push(a, 0.6);
    pt(0.5, 0, 0.0); leaf.push(a, 0.5);
    idx.push(b, b + 6, b + 1, b + 6, b + 3, b + 1, b + 1, b + 3, b + 2, b, b + 5, b + 6, b + 6, b + 5, b + 3, b + 5, b + 4, b + 3);
  }
  const b = pos.length / 3;
  pos.push(0, 0.2, 0); leaf.push(0, -1); nor.push(0, 1, 0);
  for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; pos.push(Math.cos(a) * 0.2, 0.03, Math.sin(a) * 0.2); leaf.push(0, -1); nor.push(Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6); }
  for (let k = 0; k < 6; k++) idx.push(b, b + 1 + ((k + 1) % 6), b + 1 + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 2)); g.setIndex(idx);
  return g;
}
function blossomGeometry() {
  // the same five petals as two triangles each, for the thousands on the great tree
  const pos = [], leaf = [], nor = [], idx = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + 0.3, c = Math.cos(a), s = Math.sin(a);
    const pt = (r, t, y, d) => { pos.push(c * r - s * t, y, s * r + c * t); nor.push(0, 1, 0); leaf.push(a, d); };
    const b = pos.length / 3;
    pt(0.05, 0, 0.0, 0.05); pt(0.62, 0.38, 0.12, 0.62); pt(1.0, 0.0, 0.15, 1.0); pt(0.62, -0.38, 0.12, 0.62);
    idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 2)); g.setIndex(idx);
  return g;
}
function fruitGeometry() {
  const g0 = new THREE.IcosahedronGeometry(1, 1);
  const p = g0.attributes.position, leaf = [];
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = Math.hypot(x, z);
    const dip = Math.exp(-r * r * 9);
    y = y * (0.92 - 0.1 * (1 - r)) - (y > 0 ? 0.28 : -0.12) * dip;
    const k = 1 + 0.08 * y;
    p.setXYZ(i, x * k, y - 1.0, z * k);                 // hangs below its origin
    leaf.push(Math.atan2(z, x), y);
  }
  g0.computeVertexNormals();
  g0.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 2));
  return g0;
}

class InstSet {
  constructor(geo, mode) { this.geo = geo; this.mode = mode; this.posS = new FloatBuf(1 << 14); this.quat = new FloatBuf(1 << 14); this.grow = new FloatBuf(1 << 14); this.col = new FloatBuf(1 << 14); this.rise = new FloatBuf(1 << 14); this.n = 0; this.built = false; }
  // o: {p, q, scale, birth, clk, dur, flex, col:[r,g,b], w, rise}
  add(o) {
    if (this.built) return this._addDyn(o);
    this.posS.push4(o.p.x, o.p.y, o.p.z, o.scale); this.quat.push4(o.q.x, o.q.y, o.q.z, o.q.w);
    this.grow.push4(o.birth, o.clk, o.dur, o.flex ?? 0); this.col.push4(o.col[0], o.col[1], o.col[2], o.w ?? 0);
    if (o.rise) this.rise.push3(o.rise.x, o.rise.y, o.rise.z); else this.rise.push3(0, 0, 0);
    return this.n++;
  }
  build(mat, depthMat, reserve = 0) {
    const cap = this.n + reserve;
    const mk = (buf, size) => { const a = new Float32Array(cap * size); a.set(buf.a.subarray(0, this.n * size)); const at = new THREE.InstancedBufferAttribute(a, size); if (reserve) at.setUsage(THREE.DynamicDrawUsage); return at; };
    const g = new THREE.InstancedBufferGeometry();
    g.index = this.geo.index; for (const k of ['position', 'normal', 'aLeaf']) g.setAttribute(k, this.geo.getAttribute(k));
    this.aPosS = mk(this.posS, 4); this.aQuat = mk(this.quat, 4); this.aGrow = mk(this.grow, 4); this.aCol = mk(this.col, 4); this.aRise = mk(this.rise, 3);
    g.setAttribute('iPosS', this.aPosS); g.setAttribute('iQuat', this.aQuat); g.setAttribute('iGrow', this.aGrow); g.setAttribute('iCol', this.aCol); g.setAttribute('iRise', this.aRise);
    g.instanceCount = this.n;
    this.ig = g; this.cap = cap; this.static = this.n; this.ring = 0; this.reserve = reserve; this.built = true;
    this.posS = this.quat = this.grow = this.col = this.rise = null;
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.customDepthMaterial = depthMat;
    this.mesh = mesh; return mesh;
  }
  _addDyn(o) {
    if (!this.reserve) return -1;
    const i = this.static + (this.ring % this.reserve); this.ring++;
    this.aPosS.array.set([o.p.x, o.p.y, o.p.z, o.scale], i * 4); this.aQuat.array.set([o.q.x, o.q.y, o.q.z, o.q.w], i * 4);
    this.aGrow.array.set([o.birth, o.clk, o.dur, o.flex ?? 0], i * 4); this.aCol.array.set([o.col[0], o.col[1], o.col[2], o.w ?? 0], i * 4);
    this.aRise.array.set([0, 0, 0], i * 3);
    for (const a of [this.aPosS, this.aQuat, this.aGrow, this.aCol]) { a.addUpdateRange(i * 4, 4); a.needsUpdate = true; }
    this.aRise.addUpdateRange(i * 3, 3); this.aRise.needsUpdate = true;
    this.ig.instanceCount = Math.max(this.ig.instanceCount, i + 1);
    return i;
  }
  setClk(i, clk) { this.aGrow.array[i * 4 + 1] = clk; this.aGrow.addUpdateRange(i * 4, 4); this.aGrow.needsUpdate = true; }
}

const INST_VERT_PARS = /* glsl */`
attribute vec4 iPosS; attribute vec4 iQuat; attribute vec4 iGrow; attribute vec4 iCol; attribute vec3 iRise; attribute vec2 aLeaf;
varying vec4 vFC; varying vec3 vFL; varying vec3 vFW;
${GLSL_NOISE}
${GLSL_CLOCK}
${GLSL_WIND}
${GLSL_FLOOR}
vec3 qrot(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;
// MODE 0 simple leaf (shape from iCol.w), 1 lobed leaf, 2 flower, 3 fruit
const instVertNormal = (mode) => /* glsl */`
float fClk = 0.0, fG, fLift = 0.0;
if (iGrow.y < -0.5) { vec4 ff = floorField(iPosS.xz); fG = clamp((ff.g * 4.0 - iGrow.x) / iGrow.z, 0.0, 1.0); fLift = ff.r * 0.5; fClk = 1000.0; }
else { fClk = growClock(iGrow.y); fG = clamp((fClk - iGrow.x) / iGrow.z, 0.0, 1.0); }
fG = fG * fG * (3.0 - 2.0 * fG);
vec3 lp = position, ln = normal;
${mode === 0 ? /* glsl */`
  { // shape table: aspect, where the blade is widest, pointiness, droop
    float sid = iCol.w; vec4 shp = sid < 0.5 ? vec4(0.46, 0.72, 0.8, 0.35) : sid < 1.5 ? vec4(0.72, 0.52, 0.7, 0.25) : sid < 2.5 ? vec4(0.12, 0.8, 1.0, 0.8) : sid < 3.5 ? vec4(0.85, 1.0, 0.45, 0.15) : vec4(0.06, 0.5, 1.2, 1.1);
    float v = position.y; float wv = pow(max(sin(3.14159 * pow(v, shp.y)), 0.0), shp.z) * shp.x * 0.5;
    wv *= 1.0 + 0.1 * sin(v * 40.0) * step(sid, 1.5);
    lp = vec3(position.x * wv, v, 0.0);
    lp.z = abs(lp.x) * 0.35 - v * v * shp.w * 0.35 + sin(v * 9.0 + iPosS.x * 40.0) * 0.015;
    ln = normalize(vec3(-sign(position.x) * 0.33, v * shp.w * 0.5, 1.0));
  }` : ''}
${mode <= 1 ? /* glsl */`
  { float fold = (1.0 - fG) * 1.25 + 0.06; float cs = cos(fold), sn = sin(fold); float sx = sign(lp.x);
    lp = vec3(lp.x * cs, lp.y * (0.55 + 0.45 * fG), lp.z + abs(lp.x) * sn);
    ln = normalize(vec3(ln.x * cs - sx * ln.z * sn, ln.y, ln.z * cs + sx * ln.x * sn)); }` : ''}
${mode === 2 ? /* glsl */`
  { float shut = 1.0 - fG; float ang = shut * (1.2 + 0.45 * max(aLeaf.y, 0.0));
    vec3 rd = vec3(cos(aLeaf.x), 0.0, sin(aLeaf.x)); float ca = cos(ang), sa = sin(ang);
    if (aLeaf.y >= 0.0) {
      float pr = dot(lp, rd); vec3 pt = lp - rd * pr; pt.y = 0.0;
      lp = pt * (1.0 - 0.5 * shut) + rd * (pr * ca - lp.y * sa) + vec3(0.0, pr * sa + lp.y * ca, 0.0);
      float nr = dot(ln, rd); vec3 nt = ln - rd * nr; nt.y = 0.0;
      ln = normalize(nt + rd * (nr * ca - ln.y * sa) + vec3(0.0, nr * sa + ln.y * ca, 0.0) + rd * 0.35 * (aLeaf.y - 0.5));
    } else lp *= 0.3 + 0.7 * fG; }` : ''}
vec3 objectNormal = qrot(iQuat, ln);
`;
const instVertBegin = (mode) => /* glsl */`
float fS = iPosS.w * ${mode === 2 ? '(0.42 + 0.58 * fG) * step(0.004, fG)' : mode === 3 ? 'fG' : '(0.12 + 0.88 * fG) * step(0.004, fG)'};
vec3 fBase = iPosS.xyz + iRise * smoothstep(${RISE_T0.toFixed(1)}, ${RISE_T1.toFixed(1)}, fClk) + vec3(0.0, fLift, 0.0);
vec3 fSway = windSway(fBase, iGrow.w);
vec3 fW = qrot(iQuat, lp * fS);
float fFl = n3(vec3(fBase.x * 2.3 + uTime * 0.8, fBase.y * 2.3, fBase.z * 2.3 - uTime * 0.6)) - 0.5;
${mode <= 1 ? 'fW += qrot(iQuat, vec3(0.0, 0.0, 1.0)) * fFl * 0.5 * lp.y * fS * (0.4 + 2.0 * length(uWind));' : mode === 3 ? 'fW.xz += vec2(fFl, -fFl) * 0.2 * fS;' : 'fW += vec3(fFl, 0.0, -fFl) * 0.12 * fS;'}
vec3 transformed = fBase + fSway + fW;
`;
function makeInstMaterial(mode) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: mode === 3 ? 0.3 : 0.62, metalness: 0, side: mode === 3 ? THREE.FrontSide : THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uClockTex', 'uWind', 'uFloorTex', 'uFloorRect']);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + INST_VERT_PARS)
      .replace('#include <beginnormal_vertex>', instVertNormal(mode))
      .replace('#include <begin_vertex>', instVertBegin(mode) + '\nvFC = vec4(iCol.rgb, fG); vFL = vec3(aLeaf, iPosS.x * 7.0 + iPosS.z * 3.0); vFW = transformed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vFC; varying vec3 vFL; varying vec3 vFW; vec3 fTrans;\n' + GLSL_NOISE)
      .replace('#include <lights_physical_pars_fragment>', /* glsl */`#include <lights_physical_pars_fragment>
        #undef RE_Direct
        void RE_Direct_Flora( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
          RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
          float back = saturate( dot( -geometryNormal, directLight.direction ) );
          reflectedLight.directDiffuse += directLight.color * fTrans * (back * 0.75 + 0.1);
        }
        #define RE_Direct RE_Direct_Flora`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec3 c = vFC.rgb; float g = vFC.a;
          ${mode <= 1 ? /* glsl */`
            float u = vFL.x, v = vFL.y;
            float mid = smoothstep(0.1, 0.0, abs(u));
            float sv = smoothstep(0.42, 0.5, abs(fract((v - abs(u) * 0.3) * 7.0) - 0.5));
            c *= 0.82 + 0.3 * sv * (1.0 - mid) ;
            c = mix(c, c * 1.25 + vec3(0.03, 0.05, 0.0), mid * 0.6);
            c = mix(vec3(0.62, 0.78, 0.30), c, smoothstep(0.1, 0.95, g));     // new leaves are pale yellow-green
            c *= 0.85 + 0.3 * fract(vFL.z);
            fTrans = c * vec3(1.15, 1.25, 0.55);
          ` : mode === 2 ? /* glsl */`
            float d = vFL.y;
            if (d < 0.0) { c = vec3(0.95, 0.72, 0.18); fTrans = vec3(0.0); }
            else {
              vec3 deep = c * vec3(0.92, 0.52, 0.62);
              c = mix(deep, c, smoothstep(0.1, 0.55, d));
              c = mix(c, vec3(1.0, 0.97, 0.97), smoothstep(0.6, 1.0, d) * 0.35);
              c = mix(deep * 0.9, c, smoothstep(0.0, 0.7, g));                 // buds are darker pink
              c *= 0.7; fTrans = c * vec3(1.0, 0.75, 0.8) * 0.8;
            }
          ` : /* glsl */`
            float blush = n3(vFW * 30.0) * 0.6 + 0.4 * smoothstep(-1.2, -0.2, vFL.y);
            c = mix(vec3(0.75, 0.8, 0.25), c, smoothstep(0.25, 0.75, blush + g * 0.5 - 0.3));
            fTrans = vec3(0.0);
          `}
          diffuseColor.rgb = c;
        }`);
  };
  return m;
}
function makeInstDepthMaterial(mode) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uClockTex', 'uWind', 'uFloorTex', 'uFloorRect']);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + INST_VERT_PARS)
      .replace('#include <begin_vertex>', instVertNormal(mode) + instVertBegin(mode));
  };
  return m;
}

// ---------------------------------------------------------------------------------------------------
// Species: how each wood grows back
// ---------------------------------------------------------------------------------------------------
const hsl = (h, s, l) => { const c = new THREE.Color().setHSL(h, s, l); return [c.r, c.g, c.b]; };
export const PLANTS = [
  /* cherry  */ { len: [0.55, 1.0], r: 0.014, up: 0.5, curl: 0.5, kids: [2, 4], leaf: { set: 'simple', shape: 0, size: [0.055, 0.075], every: 0.13, col: () => hsl(0.24, 0.55, 0.30) }, flower: { every: 0.055, size: [0.034, 0.046], col: (r) => hsl(0.94 + r() * 0.03, 0.85, 0.86 + r() * 0.06), cluster: 3 } },
  /* oak     */ { len: [0.4, 0.8], r: 0.019, up: 0.25, curl: 0.9, kids: [2, 3], leaf: { set: 'oak', size: [0.09, 0.13], every: 0.05, col: (r) => hsl(0.26 + r() * 0.04, 0.6, 0.2 + r() * 0.06) } },
  /* birch   */ { len: [0.8, 1.35], r: 0.011, up: 0.15, curl: 0.45, droop: 0.9, kids: [3, 5], leaf: { set: 'simple', shape: 1, size: [0.04, 0.055], every: 0.045, col: (r) => hsl(0.2 + r() * 0.05, 0.7, 0.38 + r() * 0.08) } },
  /* maple   */ { len: [0.5, 0.95], r: 0.015, up: 0.4, curl: 0.5, kids: [2, 4], leaf: { set: 'maple', size: [0.1, 0.15], every: 0.06, col: (r) => hsl(0.01 + r() * 0.11, 0.9, 0.42 + r() * 0.1) } },
  /* apple   */ { len: [0.45, 0.85], r: 0.017, up: 0.35, curl: 0.8, kids: [2, 4], leaf: { set: 'simple', shape: 0, size: [0.06, 0.08], every: 0.07, col: (r) => hsl(0.28 + r() * 0.03, 0.55, 0.26 + r() * 0.05) }, flower: { every: 0.12, size: [0.03, 0.04], col: (r) => hsl(0.95, 0.6, 0.93 + r() * 0.04), cluster: 2 }, fruit: { n: [0, 2], size: [0.036, 0.046], col: (r) => hsl(0.99 + r() * 0.02, 0.85, 0.42) } },
  /* willow  */ { len: [0.5, 0.8], r: 0.013, up: 0.6, curl: 0.4, kids: [4, 6], weep: true, leaf: { set: 'simple', shape: 2, size: [0.09, 0.12], every: 0.04, col: (r) => hsl(0.19 + r() * 0.04, 0.6, 0.42 + r() * 0.08) } },
  /* wisteria*/ { len: [0.7, 1.2], r: 0.016, up: 0.3, curl: 1.3, kids: [2, 4], leaf: { set: 'simple', shape: 3, size: [0.035, 0.045], every: 0.05, col: (r) => hsl(0.27, 0.5, 0.33 + r() * 0.06) }, raceme: { n: [2, 4], len: [0.3, 0.55], col: (r) => hsl(0.74 + r() * 0.04, 0.6, 0.66 + r() * 0.1) } },
];

export class Flora {
  constructor() {
    this.tubes = new TubeBuilder();
    this.sets = { simple: new InstSet(simpleLeafGeometry(4), 0), oak: new InstSet(lobedLeafGeometry('oak'), 1), maple: new InstSet(lobedLeafGeometry('maple'), 1), flower: new InstSet(flowerGeometry(), 2), fruit: new InstSet(fruitGeometry(), 3),
      blade: new InstSet(simpleLeafGeometry(3), 0), bloom: new InstSet(flowerGeometry(), 2), blossom: new InstSet(blossomGeometry(), 2) };
    this.sets.blade.noShadow = true; this.sets.bloom.noShadow = true;
    this.roots = [];            // {clk, pts:[{x,z,r,birth}], next}
    this.blossoms = [];         // world positions of tree blossoms (petal sources)
    this.freeClk = []; this.freeQ = [];
  }
  // ---- generic growing axis.  Returns its nodes so leaves etc. can be hung on them.
  axis(o) {
    const pts = [];
    const p = o.p0.clone(), d = o.dir.clone().normalize();
    const n = Math.max(2, Math.round(o.len / (o.seg ?? 0.05)));
    const st = o.len / n, nf = o.nf ?? 5, ns = o.ns ?? 0;
    let birth = o.t0;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const r = o.r0 + (o.r1 - o.r0) * Math.pow(t, o.taper ?? 0.85);
      const flex = (o.flex0 ?? 0) + (o.flexTip ?? o.len * 0.08) * t * t;
      pts.push({ p: p.clone(), d: d.clone(), r, birth, flex, t, rise: o.riseFn ? o.riseFn(p, t) : null });
      d.x += (vnoise(p.x * nf + ns, p.y * nf, p.z * nf) - 0.5) * (o.curl ?? 0.5) * st * 8;
      d.y += (vnoise(p.x * nf, p.y * nf + ns + 17, p.z * nf) - 0.5) * (o.curl ?? 0.5) * st * 8 + (o.up ?? 0) * st * (o.upFn ? o.upFn(t) : 1);
      d.z += (vnoise(p.x * nf, p.y * nf, p.z * nf + ns + 41) - 0.5) * (o.curl ?? 0.5) * st * 8;
      if (o.steer) o.steer(p, d, t, st);
      d.normalize();
      p.addScaledVector(d, st);
      if (o.minY !== undefined && p.y < o.minY) { p.y = o.minY; if (d.y < 0) { d.y = 0; d.normalize(); } }
      birth += st / o.speed;
    }
    this.tubes.addPath(pts, { clk: o.clk, spec: o.spec, growK: o.growK, radial: o.radial, barkK: o.barkK });
    return pts;
  }
  orient(yAxis, zHint, out) {      // quaternion taking local +Y to yAxis and +Z towards zHint
    _a.copy(yAxis).normalize(); _c.copy(zHint).addScaledVector(_a, -zHint.dot(_a));
    if (_c.lengthSq() < 1e-6) _c.set(1, 0, 0).addScaledVector(_a, -_a.x); _c.normalize();
    _b.crossVectors(_a, _c);
    _m.makeBasis(_b, _a, _c); return out.setFromRotationMatrix(_m);
  }
  // leaves alternating around an axis' nodes
  leaves(pts, L, o, rng) {
    const set = this.sets[L.set]; let acc = rng() * L.every, ang = rng() * TAU;
    const q = new THREE.Quaternion(), dir = new V3(), side = new V3(), up = new V3(0, 1, 0);
    for (let i = 1; i < pts.length; i++) {
      const P = pts[i]; const st = P.p.distanceTo(pts[i - 1].p); acc += st;
      if (P.t < (o.from ?? 0.25)) continue;
      while (acc >= L.every) {
        acc -= L.every; ang += 2.4;
        side.set(Math.cos(ang), 0.25 + rng() * 0.5, Math.sin(ang)); side.addScaledVector(P.d, -side.dot(P.d)).normalize();
        dir.copy(side).addScaledVector(P.d, 0.7).normalize(); if (o.weep) { dir.y -= 0.9; dir.normalize(); }
        this.orient(dir, up, q);
        const size = L.size[0] + rng() * (L.size[1] - L.size[0]);
        set.add({ p: _d.copy(P.p).addScaledVector(side, P.r * 0.8), q, scale: size * (o.scale ?? 1), birth: P.birth + 0.6 + rng() * 1.5 + (o.delay ?? 0), clk: o.clk, dur: 2.2 + rng() * 1.5, flex: P.flex, col: L.col(rng), w: L.shape ?? 0, rise: P.rise });
      }
    }
  }
  flowers(pts, Fd, o, rng) {
    const set = o.set ?? this.sets.flower; let acc = rng() * Fd.every;
    const q = new THREE.Quaternion(), dir = new V3(), side = new V3();
    for (let i = 1; i < pts.length; i++) {
      const P = pts[i]; acc += P.p.distanceTo(pts[i - 1].p);
      if (P.t < (o.from ?? 0.15)) continue;
      while (acc >= Fd.every) {
        acc -= Fd.every;
        const nC = 1 + rng.int(Fd.cluster ?? 1);
        for (let k = 0; k < nC; k++) {
          const a = rng() * TAU;
          side.set(Math.cos(a), rng.range(-0.2, 0.9), Math.sin(a)); side.addScaledVector(P.d, -side.dot(P.d) * 0.8).normalize();
          dir.copy(side); this.orient(dir, _c.set(rng() - 0.5, rng() - 0.5, rng() - 0.5), q);
          const size = (Fd.size[0] + rng() * (Fd.size[1] - Fd.size[0])) * (o.scale ?? 1);
          const stalk = 0.012 + rng() * 0.03 * (o.scale ?? 1);
          _d.copy(P.p).addScaledVector(side, P.r + stalk);
          set.add({ p: _d, q, scale: size, birth: P.birth + (o.delay ?? 3) + rng() * 5, clk: o.clk, dur: 2.5 + rng() * 2, flex: P.flex * 1.05, col: Fd.col(rng), rise: P.rise });
          if (o.collect) o.collect.push(_d.x + (P.rise ? P.rise.x : 0), _d.y + (P.rise ? P.rise.y : 0), _d.z + (P.rise ? P.rise.z : 0), P.birth + (o.delay ?? 3) + 5, o.clk);
        }
      }
    }
  }
  // ---- a twig of the given species growing from a bud site
  twig(site, spec, rng, clk, scale = 1, lod = 1) {
    const S = PLANTS[spec];
    const len = rng.range(S.len[0], S.len[1]) * site.size * scale;
    const dir = site.d.clone(); dir.y += S.up * 0.6; dir.normalize();
    const main = this.axis({ p0: site.p.clone(), dir, len, r0: S.r * (0.7 + 0.5 * site.size) * scale, r1: 0.0025, t0: 0, speed: 0.11 * (0.8 + rng() * 0.5), seg: 0.06 * lod, curl: S.curl, up: S.droop ? -S.droop * 0.5 : S.up, upFn: S.droop ? (t) => (t < 0.35 ? -1.2 : 1 + t * 2) : null,
      clk, spec, ns: rng() * 100, flexTip: len * (S.droop || S.weep ? 0.16 : 0.09) });
    const nk = S.kids[0] + rng.int(S.kids[1] - S.kids[0] + 1);
    const all = [main];
    for (let k = 0; k < nk; k++) {
      const at = clamp(Math.floor((0.25 + 0.65 * (k + rng()) / nk) * (main.length - 1)), 1, main.length - 2);
      const P = main[at];
      const sd = _a.set(rng() - 0.5, rng() - 0.3, rng() - 0.5); sd.addScaledVector(P.d, -sd.dot(P.d)).normalize();
      const kd = sd.multiplyScalar(0.8).addScaledVector(P.d, 0.75).normalize().clone();
      if (S.weep) {
        const wl = rng.range(0.7, 1.5) * scale * Math.min(1.3, site.size + 0.3);
        const w = this.axis({ p0: P.p.clone(), dir: kd, len: wl, r0: Math.max(0.0035, P.r * 0.5), r1: 0.0016, t0: P.birth + 0.5, speed: 0.13, seg: 0.075 * lod, curl: 0.25, up: -2.6, clk, spec, ns: rng() * 100, flex0: P.flex, flexTip: wl * 0.3, minY: 0.03 });
        this.leaves(w, S.leaf, { clk, weep: true, from: 0.12 }, rng);
      } else {
        const kl = len * rng.range(0.3, 0.6);
        const kid = this.axis({ p0: P.p.clone(), dir: kd, len: kl, r0: Math.max(0.004, P.r * 0.6), r1: 0.002, t0: P.birth + 0.4, speed: 0.09, seg: 0.055 * lod, curl: S.curl, up: S.droop ? -S.droop : S.up, clk, spec, ns: rng() * 100, flex0: P.flex, flexTip: kl * 0.12 });
        all.push(kid);
      }
    }
    for (const ax of all) {
      if (S.leaf) this.leaves(ax, S.leaf, { clk, from: S.flower ? 0.45 : 0.2, delay: S.flower ? 4 : 0 }, rng);
      if (S.flower) this.flowers(ax, S.flower, { clk, from: 0.2, delay: 2.5, set: lod > 1 ? this.sets.blossom : this.sets.flower }, rng);
    }
    if (S.fruit) {
      const nf = S.fruit.n[0] + rng.int(S.fruit.n[1] - S.fruit.n[0] + 1); const q = new THREE.Quaternion();
      for (let k = 0; k < nf; k++) { const ax = rng.pick(all); const P = ax[clamp(Math.floor(rng.range(0.4, 0.95) * ax.length), 1, ax.length - 1)];
        this.sets.fruit.add({ p: _d.copy(P.p).addScaledVector(_a.set(rng() - 0.5, 0, rng() - 0.5), 0.09).setY(P.p.y - 0.012), q: q.setFromAxisAngle(_b.set(0, 1, 0), rng() * TAU), scale: rng.range(S.fruit.size[0], S.fruit.size[1]), birth: P.birth + 9 + rng() * 6, clk, dur: 7 + rng() * 4, flex: P.flex * 1.2, col: S.fruit.col(rng) }); }
    }
    if (S.raceme) {
      const nr = S.raceme.n[0] + rng.int(S.raceme.n[1] - S.raceme.n[0] + 1); const q = new THREE.Quaternion();
      for (let k = 0; k < nr; k++) {
        const ax = rng.pick(all); const P = ax[clamp(Math.floor(rng.range(0.3, 0.95) * ax.length), 1, ax.length - 1)];
        const rl = rng.range(S.raceme.len[0], S.raceme.len[1]);
        const str = this.axis({ p0: P.p.clone(), dir: new V3(rng() - 0.5, -1, rng() - 0.5), len: rl, r0: 0.0035, r1: 0.0012, t0: P.birth + 3, speed: 0.07, seg: 0.04, curl: 0.15, up: -3, clk, spec, ns: rng() * 100, flex0: P.flex, flexTip: rl * 0.35 });
        for (let j = 1; j < str.length; j++) { const Q = str[j]; const nfl = 3 + rng.int(3);
          for (let f = 0; f < nfl; f++) { const a = rng() * TAU; _a.set(Math.cos(a), rng.range(-0.5, 0.2), Math.sin(a)).normalize(); this.orient(_a.clone(), _c.set(0, 1, 0), q);
            this.sets.flower.add({ p: _d.copy(Q.p).addScaledVector(_a, 0.018 * (1.2 - Q.t)), q, scale: 0.02 * (1.25 - 0.6 * Q.t), birth: Q.birth + 1.5 + rng() * 2, clk, dur: 2.5, flex: Q.flex, col: S.raceme.col(rng) }); } }
      }
    }
  }
  // ---- a root creeping across the floor from a leg; records stamps for the floor heightfield
  root(site, spec, rng, clk, o = {}) {
    const len = (o.len ?? rng.range(0.7, 1.7)) * site.size, r0 = (o.r0 ?? 0.03) * (0.7 + 0.5 * site.size);
    const stamps = [];
    const run = (p0, dir, len, r0, t0, depth) => {
      const pts = this.axis({ p0, dir, len, r0, r1: r0 * 0.12, t0, speed: o.speed ?? 0.16, seg: Math.max(0.05, r0 * 1.6), curl: 0.9, up: 0, clk, spec, ns: rng() * 100, flexTip: 0, taper: 0.8, growK: (r) => 1 / (2 + r * 30),
        steer: (p, d, t) => { const ty = Math.max(0.012, (r0 + (r0 * 0.12 - r0) * Math.pow(t, 0.8)) * 0.55) + 0.02 * (vnoise(p.x * 3, 7.7, p.z * 3) - 0.3); d.y = (ty - p.y) * 3.5; } });
      for (const P of pts) stamps.push({ x: P.p.x, z: P.p.z, r: P.r, birth: P.birth });
      if (depth < (o.depth ?? 1)) {
        const nk = 1 + rng.int(2);
        for (let k = 0; k < nk; k++) { const P = pts[clamp(Math.floor(rng.range(0.25, 0.75) * pts.length), 1, pts.length - 2)];
          const a = rng.sign() * rng.range(0.5, 1.1); const dd = new V3(P.d.x * Math.cos(a) - P.d.z * Math.sin(a), 0, P.d.x * Math.sin(a) + P.d.z * Math.cos(a));
          run(P.p.clone(), dd, len * rng.range(0.35, 0.6), P.r * 0.6, P.birth + 0.5, depth + 1); }
      }
    };
    const p0 = site.p.clone(); p0.y = Math.max(p0.y, r0 * 0.8 + 0.03);
    run(p0, site.d.clone().setY(-0.25), len, r0, 0, 0);
    this.roots.push({ clk, pts: stamps, next: 0 });
  }
  // ---- small free-standing floor plants driven by the floor life field (clk < 0)
  floorPlant(kind, x, z, thr, rng) {
    const q = new THREE.Quaternion(), p = new V3(x, 0.036, z);
    if (kind === 'grass') {
      const n = 3 + rng.int(3);
      for (let i = 0; i < n; i++) { const a = rng() * TAU; this.orient(_a.set(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35).clone(), _c.set(Math.sin(a), 0.3, -Math.cos(a)), q);
        this.sets.blade.add({ p: _d.copy(p).add(_b.set(Math.cos(a) * 0.012, 0, Math.sin(a) * 0.012)), q, scale: rng.range(0.1, 0.24), birth: thr + rng() * 0.3, clk: -1, dur: 0.8, flex: 0.012, col: hsl(0.24 + rng() * 0.06, 0.6, 0.28 + rng() * 0.12), w: 4 }); }
    } else if (kind === 'clover') {
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + rng(); this.orient(_a.set(Math.cos(a), 0.5, Math.sin(a)).clone(), _c.set(0, 1, 0), q);
        this.sets.blade.add({ p, q, scale: rng.range(0.03, 0.05), birth: thr, clk: -1, dur: 0.7, flex: 0.004, col: hsl(0.3, 0.55, 0.3), w: 3 }); }
    } else {
      const h = rng.range(0.06, 0.2), a0 = rng() * TAU;
      const top = _d.copy(p).add(_b.set(Math.cos(a0) * h * 0.2, h, Math.sin(a0) * h * 0.2)).clone();
      this.orient(_a.subVectors(top, p).clone(), _c.set(1, 0, 0), q);
      this.sets.blade.add({ p, q, scale: h * 1.02, birth: thr, clk: -1, dur: 0.6, flex: 0.0, col: hsl(0.27, 0.5, 0.3), w: 4 });   // stem (a blade)
      for (let i = 0; i < 2; i++) { const a = a0 + i * 3.1 + 1; this.orient(_a.set(Math.cos(a), 0.6, Math.sin(a)).clone(), _c.set(0, 1, 0), q);
        this.sets.blade.add({ p: _d.copy(p).setY(p.y + h * 0.3), q, scale: rng.range(0.03, 0.055), birth: thr + 0.2, clk: -1, dur: 0.7, flex: 0.006, col: hsl(0.28, 0.55, 0.3), w: 0 }); }
      const cols = [hsl(0.14, 0.95, 0.6), hsl(0.75, 0.6, 0.66), hsl(0.6, 0.7, 0.68), hsl(0.0, 0.0, 0.96), hsl(0.93, 0.8, 0.75), hsl(0.07, 0.9, 0.6)];
      this.orient(_a.set(Math.cos(a0) * 0.3, 1, Math.sin(a0) * 0.3).clone(), _c.set(1, 0, 0), q);
      this.sets.bloom.add({ p: top, q, scale: rng.range(0.018, 0.032), birth: thr + 0.45, clk: -1, dur: 0.8, flex: h * 0.12, col: rng.pick(cols) });
    }
  }
  build(scene, reserve = { simple: 1800, flower: 1400 }) {
    const g = this.tubes.build();
    this.tubeMesh = new THREE.Mesh(g, makeTubeMaterial()); this.tubeMesh.frustumCulled = false; this.tubeMesh.castShadow = true; this.tubeMesh.receiveShadow = true;
    this.tubeMesh.customDepthMaterial = makeTubeDepthMaterial();
    scene.add(this.tubeMesh);
    const modes = { simple: 0, oak: 1, maple: 1, flower: 2, fruit: 3, blade: 0, bloom: 2, blossom: 2 };
    const mats = {}, dmats = {};
    for (const k of Object.keys(this.sets)) {
      const md = modes[k]; const key = md;
      const mat = makeInstMaterial(md), dm = makeInstDepthMaterial(md);
      mat.customProgramCacheKey = () => 'flora' + key; dm.customProgramCacheKey = () => 'florad' + key;
      const mesh = this.sets[k].build(mat, dm, reserve[k] ?? 0); if (this.sets[k].noShadow) mesh.castShadow = false; scene.add(mesh);
    }
    // clocks for free growth painted by the finger (always running; recycled)
    this.freeDone = allocClock(); clockData[this.freeDone] = 1000;
    for (let i = 0; i < 96; i++) { const c = allocClock(); clockData[c] = 1000; this.freeClk.push(c); }
    this.freeNext = 0;
    this.stats = { tubeTris: g.index.count / 3 }; for (const k of Object.keys(this.sets)) this.stats[k] = this.sets[k].n;
    this.tubes = null;
  }
  // a little flower / leaf tuft that springs up where the finger traces living wood
  spawnFree(kind, p, n, rng, colFn, t) {
    const clk = this.freeClk[this.freeNext++ % this.freeClk.length];
    // retire whatever still pointed at this clock
    for (let i = this.freeQ.length - 1; i >= 0; i--) if (this.freeQ[i].clk === clk) { const f = this.freeQ[i]; f.set.setClk(f.i, this.freeDone); this.freeQ.splice(i, 1); }
    clockData[clk] = 0;
    const q = new THREE.Quaternion();
    const add = (set, o) => { const i = set.add(o); if (i >= 0) this.freeQ.push({ set, i, clk, t }); };
    if (kind === 'flower') {
      const nfl = 1 + rng.int(3);
      for (let k = 0; k < nfl; k++) { _a.copy(n).add(_b.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(0.9)).normalize(); this.orient(_a.clone(), _c.set(rng() - 0.5, 1, rng() - 0.5), q);
        add(this.sets.flower, { p: _d.copy(p).addScaledVector(_a, 0.015 + rng() * 0.03).add(_b.multiplyScalar(0.05)), q, scale: rng.range(0.026, 0.044), birth: 0.1 + rng() * 0.8, clk, dur: 1.6, flex: 0.01, col: colFn(rng) }); }
    } else {
      const nl = 2 + rng.int(3);
      for (let k = 0; k < nl; k++) { _a.copy(n).add(_b.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(1.4)).normalize(); this.orient(_a.clone(), n, q);
        add(this.sets.simple, { p: _d.copy(p), q, scale: rng.range(0.04, 0.075), birth: 0.05 + rng() * 0.6, clk, dur: 1.4, flex: 0.01, col: colFn(rng), w: kind === 'grass' ? 4 : 0 }); }
    }
  }
  update(dt, t) {
    for (const c of this.freeClk) if (clockData[c] < 900) clockData[c] += dt;
  }
}

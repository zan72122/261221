// The earring: pendulum physics, gold fittings, and the faceted teardrop gem that holds the kingdom.
// The gem is a convex polyhedron (set of facet planes). Its shaders trace rays analytically through those planes:
// refraction at the surface, total internal reflection bounces, per-channel dispersion on exit.
import * as THREE from '../lib/three.min.js';

export const GEM = {
  profile: [[0.30, 0], [0.17, 0.066], [0.05, 0.118], [-0.05, 0.146], [-0.12, 0.128], [-0.17, 0.078], [-0.19, 0]],
  M: 8, KS: 0.128, KY: -0.10, chain: 0.13, len: 0.30, S: 1.3,
};
const NPL = (GEM.profile.length - 1) * GEM.M;

export function buildGem() {
  const planes = [];
  for (let j = 0; j < GEM.profile.length - 1; j++) {
    const [y0, r0] = GEM.profile[j], [y1, r1] = GEM.profile[j + 1];
    const dr = r1 - r0, dy = y1 - y0, il = 1 / Math.hypot(dr, dy), nr = -dy * il, ny = dr * il, dd = nr * r0 + ny * y0;
    for (let k = 0; k < GEM.M; k++) { const ph = (k + 0.5 * (j % 2)) * Math.PI * 2 / GEM.M; planes.push(new THREE.Vector4(nr * Math.cos(ph), ny, nr * Math.sin(ph), dd)); }
  }
  // facet polygons: clip a big quad in each plane by all the other half-spaces
  const pos = [], nrm = [], edge = [];
  const n = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < planes.length; i++) {
    n.set(planes[i].x, planes[i].y, planes[i].z); u.set(0, 1, 0).cross(n); if (u.lengthSq() < 1e-4) u.set(1, 0, 0); u.normalize(); v.crossVectors(n, u);
    const c = n.clone().multiplyScalar(planes[i].w);
    let poly = [[-2, -2], [2, -2], [2, 2], [-2, 2]].map(([a, b]) => c.clone().addScaledVector(u, a).addScaledVector(v, b));
    for (let j = 0; j < planes.length && poly.length; j++) {
      if (j === i) continue; const pj = planes[j], out = [];
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k], b = poly[(k + 1) % poly.length];
        const da = pj.x * a.x + pj.y * a.y + pj.z * a.z - pj.w, db = pj.x * b.x + pj.y * b.y + pj.z * b.z - pj.w;
        if (da <= 0) out.push(a);
        if ((da < 0 && db > 0) || (da > 0 && db < 0)) out.push(a.clone().lerp(b, da / (da - db)));
      }
      poly = out;
    }
    if (poly.length < 3) continue;
    const cen = new THREE.Vector3(); poly.forEach((p) => cen.add(p)); cen.multiplyScalar(1 / poly.length);
    // winding: make it counter-clockwise seen from outside
    const w = new THREE.Vector3().subVectors(poly[1], poly[0]).cross(new THREE.Vector3().subVectors(poly[2], poly[0])).dot(n) > 0;
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k], b = poly[(k + 1) % poly.length];
      const tri = w ? [cen, a, b] : [cen, b, a];
      tri.forEach((p, t) => { pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); edge.push(t === 0 ? 1 : 0); });
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); geo.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
  return { planes, geo };
}

// shared uniforms of the gem shaders
export function makeGemUniforms(planes) {
  return {
    uPl: { value: planes }, uCamL: { value: new THREE.Vector3() }, tRoom: { value: null }, uG2W: { value: new THREE.Matrix3() },
    tSky: { value: null }, uSkyM: { value: new THREE.Matrix4() }, uSkyMix: { value: 0 }, uSkyZoom: { value: 1.6 },
    tK: { value: null }, uKM: { value: new THREE.Matrix4() }, tTop: { value: null }, uKP: { value: new THREE.Vector2(GEM.KY + 0.10 * GEM.KS, GEM.KS) },
    uIor: { value: 1.55 }, uDisp: { value: 0.03 }, uRich: { value: 0 }, uTime: { value: 0 },
    uKeyDir: { value: new THREE.Vector3(0, 1, 0) }, uKeyCol: { value: new THREE.Color(1, 0.9, 0.8) }, uRimDir: { value: new THREE.Vector3(0, 1, 0) }, uRimCol: { value: new THREE.Color(0.5, 0.6, 1) },
    uHeadDir: { value: new THREE.Vector3(-1, 0.4, 0).normalize() }, uEnvGain: { value: 1.0 }, uInGlow: { value: 0 }, uKGlow: { value: 0 },
  };
}

const GEM_GLSL = /* glsl */`
#define NPL ${NPL}
varying vec3 vL; varying vec3 vNl; varying float vEdge;
uniform vec4 uPl[NPL]; uniform vec3 uCamL; uniform samplerCube tRoom; uniform mat3 uG2W;
uniform sampler2D tSky; uniform mat4 uSkyM; uniform float uSkyMix; uniform float uSkyZoom;
uniform sampler2D tK; uniform mat4 uKM; uniform sampler2D tTop; uniform vec2 uKP;
uniform float uIor; uniform float uDisp; uniform float uRich; uniform float uTime; uniform float uEnvGain; uniform float uInGlow; uniform float uKGlow;
uniform vec3 uKeyDir; uniform vec3 uKeyCol; uniform vec3 uRimDir; uniform vec3 uRimCol; uniform vec3 uHeadDir;
float gHash(vec3 p){ p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
// light arriving from outside along world direction (after leaving the gem)
vec3 envOut(vec3 dl){
  vec3 dw = normalize(uG2W * dl);
  vec3 c = max(textureCube(tRoom, dw).rgb, vec3(0.045, 0.035, 0.07) * (1.0 + dw.y)) * uEnvGain;
  // her skin and hair fill the directions toward the head
  float hd = dot(dw, uHeadDir);
  c = mix(c, mix(vec3(0.95, 0.66, 0.52), vec3(0.95, 0.70, 0.25), smoothstep(0.0, 0.7, dw.y)) * 0.75, smoothstep(0.35, 0.85, hd) * 0.8 * (1.0 - uSkyMix));
  vec4 sc = uSkyM * vec4(dw, 0.0);
  if (sc.w > 0.0) { vec2 uv = sc.xy / sc.w * uSkyZoom; float m = max(abs(uv.x), abs(uv.y)); if (m < 1.0) { vec4 s = texture2D(tSky, uv * 0.5 + 0.5); c = mix(c, s.rgb, s.a * smoothstep(1.0, 0.86, m) * uSkyMix); } }
  // the lamps: tight highlights that flash as facets swing through them
  c += uKeyCol * (pow(max(dot(dw, uKeyDir), 0.0), 700.0) * 110.0 + pow(max(dot(dw, uKeyDir), 0.0), 30.0) * 1.1);
  c += uRimCol * (pow(max(dot(dw, uRimDir), 0.0), 400.0) * 60.0 + pow(max(dot(dw, uRimDir), 0.0), 16.0) * 0.9);
  // more and more tiny coloured glints as the kingdom grows
  vec3 g = dw * 7.0; vec3 gi = floor(g); float h = gHash(gi);
  float st = step(1.0 - 0.07 - 0.30 * uRich, h) * smoothstep(0.30, 0.0, length(fract(g) - 0.5));
  c += (0.5 + 0.5 * cos(6.2831 * (h * 9.0 + vec3(0.0, 0.33, 0.67)))) * st * (2.0 + 5.0 * uRich) * (0.6 + 0.4 * sin(uTime * 3.0 + h * 40.0));
  return c;
}
float exitT(vec3 p, vec3 d, out vec3 n){
  float tm = 1e9; n = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < NPL; i++){ vec4 pl = uPl[i]; float dn = dot(pl.xyz, d); if (dn > 1e-5){ float t = (pl.w - dot(pl.xyz, p)) / dn; if (t < tm){ tm = t; n = pl.xyz; } } }
  return max(tm, 0.0);
}
vec3 kingdomFromAbove(vec3 q){ vec2 uv = vec2(q.x, -q.z) / uKP.y * 0.5 + 0.5; return texture2D(tTop, uv).rgb; }
// follow a ray travelling inside the gem: bounces by total internal reflection, leaks light where it can refract out
vec3 traceInside(vec3 p, vec3 d, bool first){
  vec3 col = vec3(0.0); vec3 thr = vec3(1.0);
  for (int b = 0; b < 4; b++){
    vec3 n; float t = exitT(p, d, n);
    if (!(first && b == 0)) {
      float tk = (uKP.x - p.y) / d.y;
      if (tk > 0.0 && tk < t) { vec3 q = p + d * tk; if (length(q.xz) < uKP.y * 0.99) { vec3 kc = d.y < 0.0 ? kingdomFromAbove(q) : vec3(0.95, 0.66, 0.22) * (0.25 + 0.5 * uKGlow); return col + thr * kc; } }
    }
    p += d * t; thr *= exp(-vec3(0.9, 0.35, 0.25) * t * 1.2);
    vec3 o = refract(d, -n, uIor); float F = 1.0;
    if (dot(o, o) > 0.0) {
      float f0 = (uIor - 1.0) / (uIor + 1.0); f0 *= f0; F = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(o, n), 0.0, 1.0), 5.0);
      vec3 e;
      if (b == 0) { vec3 oR = refract(d, -n, uIor - uDisp), oB = refract(d, -n, uIor + uDisp); if (dot(oB, oB) == 0.0) oB = o; if (dot(oR, oR) == 0.0) oR = o; e = vec3(envOut(oR).r, envOut(o).g, envOut(oB).b); }
      else e = envOut(o);
      col += thr * (1.0 - F) * e;
    }
    thr *= F; d = reflect(d, n);
    if (max(thr.r, max(thr.g, thr.b)) < 0.05) break;
  }
  return col + thr * envOut(d) * 0.3;
}
vec3 gemTint(float y){ return mix(vec3(0.72, 0.95, 1.0), vec3(1.0, 0.84, 0.97), smoothstep(-0.12, 0.28, y)) * 1.15; }
`;

export function makeGemMaterial(GU, inside) {
  return new THREE.ShaderMaterial({
    uniforms: GU, side: inside ? THREE.BackSide : THREE.FrontSide,
    vertexShader: `attribute float edge; varying vec3 vL; varying vec3 vNl; varying float vEdge; void main(){ vL = position; vNl = normal; vEdge = edge; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: GEM_GLSL + (inside ? /* glsl */`
void main(){
  vec3 n = normalize(vNl); vec3 I = normalize(vL - uCamL);
  vec3 o = refract(I, -n, uIor); float F = 1.0; vec3 col = vec3(0.0);
  if (dot(o, o) > 0.0) {
    float f0 = (uIor - 1.0) / (uIor + 1.0); f0 *= f0; F = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(o, n), 0.0, 1.0), 5.0);
    vec3 oR = refract(I, -n, uIor - uDisp), oB = refract(I, -n, uIor + uDisp); if (dot(oB, oB) == 0.0) oB = o; if (dot(oR, oR) == 0.0) oR = o;
    col += (1.0 - F) * vec3(envOut(oR).r, envOut(o).g, envOut(oB).b);
  }
  if (F > 0.03) col += F * traceInside(vL, reflect(I, n), false);
  col *= gemTint(vL.y);
  float ed = 1.0 - smoothstep(0.0, 0.03, vEdge);
  col += vec3(0.75, 0.85, 1.0) * ed * (0.10 + 0.25 * uInGlow);
  col += vec3(0.30, 0.22, 0.45) * uInGlow * (0.35 + 0.65 * smoothstep(-0.1, 0.3, vL.y)) * 0.35;
  gl_FragColor = vec4(col, 1.0);
}` : /* glsl */`
float kT(vec3 p, vec3 d){
  float t = -1.0;
  if (d.y < -1e-4) { t = (uKP.x - p.y) / d.y; vec3 q = p + d * t; if (t < 0.0 || length(q.xz) > uKP.y * 1.08) t = -1.0; }
  if (t < 0.0) t = max(-dot(p.xz, d.xz) / max(dot(d.xz, d.xz), 1e-5), 0.0);
  return t;
}
vec4 kSample(vec3 T){ vec3 q = vL + T * kT(vL, T); vec4 c = uKM * vec4(q, 1.0); vec2 uv = c.xy / c.w * 0.5 + 0.5; vec4 s = texture2D(tK, uv); float m = max(abs(uv.x - 0.5), abs(uv.y - 0.5)); return s * step(m, 0.5); }
void main(){
  vec3 N = normalize(vNl); vec3 I = normalize(vL - uCamL);
  float cosi = clamp(-dot(I, N), 0.0, 1.0);
  float f0 = (uIor - 1.0) / (uIor + 1.0); f0 *= f0; float F = f0 + (1.0 - f0) * pow(1.0 - cosi, 5.0);
  vec3 refl = envOut(reflect(I, N));
  vec3 Tg = refract(I, N, 1.0 / uIor), Tr = refract(I, N, 1.0 / (uIor - uDisp)), Tb = refract(I, N, 1.0 / (uIor + uDisp));
  vec4 kg = kSample(Tg), kr = kSample(Tr), kb = kSample(Tb);
  vec3 tr = traceInside(vL, Tg, true);
  vec3 inner = vec3(mix(tr.r, kr.r, kr.a), mix(tr.g, kg.g, kg.a), mix(tr.b, kb.b, kb.a));
  // the kingdom's own lights make the stone glow a little from within
  inner += vec3(1.0, 0.62, 0.30) * uKGlow * 0.10;
  vec3 col = refl * F + (1.0 - F) * inner * gemTint(vL.y);
  float ed = 1.0 - smoothstep(0.0, 0.035, vEdge);
  col += vec3(0.85, 0.92, 1.0) * ed * 0.10 * (1.0 + 2.0 * F);
  gl_FragColor = vec4(col, 1.0);
}`),
  });
}

// golden bowl that carries the kingdom inside the gem (gem-local units), lit like the kingdom
export function makeBowl(KU) {
  const pts = [[0.0, -0.179], [0.035, -0.176], [0.070, -0.165], [0.100, -0.145], [0.121, -0.120], [0.1285, -0.098], [0.1285, -0.066], [0.1235, -0.066], [0.1235, -0.09]].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 48);
  const m = new THREE.ShaderMaterial({
    uniforms: KU, side: THREE.DoubleSide,
    vertexShader: `varying vec3 vP; varying vec3 vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`varying vec3 vP; varying vec3 vN; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform float uGlow; uniform float uTime;
void main(){ vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N; float a = atan(vP.z, vP.x);
  float pat = smoothstep(0.35, 0.5, abs(fract(a * 24.0 / 6.2831 + vP.y * 30.0) - 0.5)) * 0.5 + smoothstep(0.42, 0.5, abs(fract(vP.y * 60.0) - 0.5));
  vec3 gold = mix(vec3(0.95, 0.58, 0.14), vec3(0.60, 0.28, 0.06), clamp(pat, 0.0, 1.0) * 0.6);
  float ndl = max(dot(N, uSun), 0.0); float sp = pow(max(dot(reflect(-uSun, N), vec3(0.0, 0.3, 0.95)), 0.0), 12.0);
  vec3 c = gold * (0.22 + 0.75 * ndl) + vec3(1.0, 0.85, 0.6) * sp * 0.5 + uSky * 0.15 * (1.0 - ndl) + gold * vec3(1.0, 0.6, 0.3) * uGlow * 0.4;
  gl_FragColor = vec4(c, 1.0); }`,
  });
  return new THREE.Mesh(g, m);
}

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

// pendulum + fittings. `gemObject` is whatever hangs at the end (hero: the kingdom gem; other ear: a plain crystal).
export function createEarring({ scene, anchor, headSpace, gemObject, gold, gravity = 34 }) {
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3(), q1 = new THREE.Vector3(), q2 = new THREE.Vector3();
  const st = { alpha: 0, alphaV: 0, init: false, vel: new THREE.Vector3(), acc: new THREE.Vector3(), gx: 0, gz: 0, speed: 0, p0, p1, p2 };
  const gem = new THREE.Group(); gem.add(gemObject); gem.scale.setScalar(GEM.S); scene.add(gem);
  const LEN = GEM.len * GEM.S;
  // cap + bail on the gem's tip
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.085, 8, 1, true), gold); cap.position.y = 0.262; gem.add(cap);
  const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.008, 6, 16), gold); capRing.rotation.x = Math.PI / 2; capRing.position.y = 0.222; gem.add(capRing);
  for (let k = 0; k < 8; k++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 6), gold); const an = k * Math.PI / 4; b.position.set(Math.cos(an) * 0.050, 0.213, Math.sin(an) * 0.050); gem.add(b); }
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.006, 6, 14), gold); bail.position.y = 0.315; gem.add(bail);
  // chain links + ear hook
  const links = []; const NL = 5;
  for (let k = 0; k < NL; k++) { const l = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0048, 6, 12), gold); l.castShadow = true; scene.add(l); links.push(l); }
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.007, 8, 20), gold); scene.add(hook);
  const stud = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), gold); scene.add(stud);
  const fwd = new THREE.Vector3(), headC = new THREE.Vector3(), neckA = new THREE.Vector3(), neckB = new THREE.Vector3();

  function pushSphere(p, c, r) { _d.subVectors(p, c); const l = _d.length(); if (l < r && l > 1e-5) p.addScaledVector(_d, (r - l) / l); }
  const c1 = new THREE.Vector3(), c2 = new THREE.Vector3(), c3 = new THREE.Vector3(), mid = new THREE.Vector3(), mid0 = new THREE.Vector3();
  function pushCapsule(p, a, b, r) { c1.subVectors(b, a); const t = Math.min(Math.max(c2.subVectors(p, a).dot(c1) / c1.lengthSq(), 0), 1); c3.copy(a).addScaledVector(c1, t); pushSphere(p, c3, r); }

  function update(dt, t) {
    anchor.getWorldPosition(p0);
    headSpace.updateWorldMatrix(true, false);
    fwd.set(0, 0, 1).transformDirection(headSpace.matrixWorld);
    headC.set(0, -0.22, 0.02).applyMatrix4(headSpace.matrixWorld);
    neckB.set(0, -0.95, -0.20).applyMatrix4(headSpace.matrixWorld); neckA.set(0, -1.95, -0.42);
    if (!st.init) { p1.copy(p0).y -= GEM.chain; p2.copy(p1).y -= LEN; q1.copy(p1); q2.copy(p2); st.alpha = Math.atan2(fwd.x, fwd.z); st.init = true; }
    const sub = 3, h = dt / sub, damp = Math.max(0, 1 - 0.55 * h);
    const before = _x.copy(p2);
    for (let s = 0; s < sub; s++) {
      for (const [p, q] of [[p1, q1], [p2, q2]]) { _v.subVectors(p, q).multiplyScalar(damp); q.copy(p); p.add(_v); p.y -= gravity * h * h; }
      for (let it = 0; it < 5; it++) {
        _d.subVectors(p1, p0); let l = _d.length() || 1e-5; p1.copy(p0).addScaledVector(_d, GEM.chain / l);
        _d.subVectors(p2, p1); l = _d.length() || 1e-5; const df = (l - LEN) / l; p1.addScaledVector(_d, df * 0.2); p2.addScaledVector(_d, -df * 0.8);
        pushSphere(p2, headC, 0.80 + 0.16); pushCapsule(p2, neckA, neckB, 0.42 + 0.16);
        mid.lerpVectors(p1, p2, 0.5); mid0.copy(mid); pushSphere(mid, headC, 0.80 + 0.07); pushCapsule(mid, neckA, neckB, 0.42 + 0.07); mid.sub(mid0); p2.add(mid); p1.addScaledVector(mid, 0.5);
      }
      _d.subVectors(p1, p0); const l = _d.length() || 1e-5; p1.copy(p0).addScaledVector(_d, GEM.chain / l);
    }
    // velocity / acceleration of the gem (for the water inside)
    _v.subVectors(p2, before).divideScalar(Math.max(dt, 1e-4));
    _a.subVectors(_v, st.vel).divideScalar(Math.max(dt, 1e-4)); st.vel.copy(_v); st.acc.lerp(_a, Math.min(dt * 12, 1)); st.speed = _v.length();
    // twist follows the head's yaw with a lazy, bouncy spring
    const psi = Math.atan2(fwd.x, fwd.z); let e = psi - st.alpha; e = Math.atan2(Math.sin(e), Math.cos(e));
    st.alphaV += (e * 26 - st.alphaV * 1.5) * dt + (st.vel.x * fwd.z - st.vel.z * fwd.x) * 0.9 * dt; st.alpha += st.alphaV * dt;
    _y.subVectors(p1, p2).normalize(); _z.set(Math.sin(st.alpha), 0, Math.cos(st.alpha)); _z.addScaledVector(_y, -_z.dot(_y)).normalize(); _x.crossVectors(_y, _z);
    gem.position.copy(p2); gem.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); gem.updateMatrixWorld(true);
    // apparent gravity in the gem's frame: mostly true gravity (the bowl tilts, the water stays level) plus a little inertia
    _v.set(0, -1, 0).addScaledVector(st.acc, -0.10 / gravity); _b.copy(_v);
    const gx = _b.dot(_x), gy = _b.dot(_y), gz = _b.dot(_z), ig = 1 / Math.max(-gy, 0.35);
    st.gx = gx * ig; st.gz = gz * ig;
    // chain
    _d.subVectors(p1, p0); const len = _d.length(); _d.normalize();
    for (let k = 0; k < NL; k++) {
      const l = links[k]; l.position.copy(p0).addScaledVector(_d, len * (k + 0.6) / (NL + 0.2));
      _z.set(Math.sin(st.alpha + k * Math.PI / 2), 0, Math.cos(st.alpha + k * Math.PI / 2)); _z.addScaledVector(_d, -_z.dot(_d)).normalize(); _a.crossVectors(_d, _z);
      l.quaternion.setFromRotationMatrix(_m.makeBasis(_a, _d, _z));
    }
    hook.position.copy(p0); hook.position.y += 0.022; hook.quaternion.setFromUnitVectors(_z.set(0, 0, 1), _a.set(fwd.x, 0, fwd.z).normalize());
    stud.position.copy(p0).addScaledVector(_a.set(fwd.z, 0, -fwd.x), 0.03); stud.position.y += 0.05;
  }
  return { gem, st, update, parts: [...links, hook, stud], setVisible(v) { gem.visible = v; for (const l of links) l.visible = v; hook.visible = v; stud.visible = v; } };
}

// small coloured drops that appear around the cap as the kingdom grows (the earring gets richer)
export function makeCharms(gemGroup, gold) {
  const cols = [0xff8fc0, 0x8fd8ff, 0xffd070, 0xc9a0ff, 0x9fffd0, 0xff9f80];
  const charms = [];
  for (let k = 0; k < 6; k++) {
    const g = new THREE.Group(); const an = k * Math.PI / 3 + 0.3;
    g.position.set(Math.cos(an) * 0.062, 0.214, Math.sin(an) * 0.062); g.rotation.order = 'YXZ';
    const arm = new THREE.Group(); arm.rotation.z = 0.62; arm.rotation.order = 'YXZ'; const yaw = new THREE.Group(); yaw.rotation.y = -an; yaw.add(arm); g.add(yaw);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.06, 5), gold); stem.position.y = -0.03; arm.add(stem);
    const drop = new THREE.Mesh(new THREE.OctahedronGeometry(0.02, 0), new THREE.MeshPhysicalMaterial({ color: cols[k], roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.5, emissive: new THREE.Color(cols[k]).multiplyScalar(0.9), flatShading: true }));
    drop.scale.set(1.3, 2.3, 1.3); drop.position.y = -0.098; arm.add(drop);
    g.scale.setScalar(0.0001); g.userData = { s: 0, ph: k * 1.7, an }; gemGroup.add(g); charms.push(g);
  }
  return {
    update(dt, t, progress, swing) {
      charms.forEach((g, k) => {
        const tg = progress * 6.2 > k + 0.6 ? 1 : 0; const u = g.userData; u.s += (tg - u.s) * Math.min(dt * 3, 1);
        g.scale.setScalar(Math.max(u.s * (1 + 0.25 * Math.sin(Math.min(u.s, 1) * Math.PI)), 0.0001));
        g.rotation.set(Math.sin(t * 2.3 + u.ph) * 0.22 * (0.3 + swing), 0, Math.cos(t * 1.9 + u.ph) * 0.22 * (0.3 + swing));
      });
    },
  };
}

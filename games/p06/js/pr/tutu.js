// Classical tutu: seven tulle layers (one mesh, alpha-to-coverage, translucent shadows) + a lace overlay whose holes
// project real light, with spring dynamics (tilt / bounce / twist lag / spin lift) and thighs pushing the plate.
import { THREE, makeMat, lin, setCast } from '../core.js';
import { J } from './skel.js';

const LAYERS = [
  // R, droop deg, yOff, opacity
  [0.405, 5, 0.000, 0.50], [0.395, 10, -0.004, 0.42], [0.375, 16, -0.008, 0.40], [0.345, 23, -0.012, 0.40],
  [0.305, 31, -0.016, 0.42], [0.255, 41, -0.020, 0.46], [0.195, 54, -0.024, 0.55],
];
const NA = 288, NT = 22;
const Y0 = 0.985 - J.hips[1];           // waist ring height in hips-local space

const U = {
  uDynA: { value: new THREE.Vector4() }, uDynB: { value: new THREE.Vector4(0, 0, 0, 1) },
  uLegA: { value: new THREE.Vector4(0, -9, 0, 0) }, uLegB: { value: new THREE.Vector4(0, -9, 0, 0) },
};

const GLSL_TUTU_V = /* glsl */`
attribute vec4 aL; attribute vec2 aPolar;
uniform vec4 uDynA; uniform vec4 uDynB; uniform vec4 uLegA; uniform vec4 uLegB;
varying vec4 vT;   // layer, t, ang, r
float legPush(vec4 leg, float a, float r, float y, float li){
  float da = atan(sin(a - leg.x), cos(a - leg.x));
  float w = exp(-da * da / 0.30) * leg.z;
  float yl = ${(J.hip[1] - J.hips[1]).toFixed(4)} + r * leg.y + 0.070 * sqrt(1.0 + leg.y * leg.y) - li * 0.003;
  return mix(y, max(y, yl), w);
}
vec3 tutuPos(float ang, float t, vec4 L){
  float li = L.w; float lag = clamp(li / 6.0, 0.0, 1.0);
  float a = ang + uDynA.w * t * (0.45 + 0.8 * lag);
  vec2 dir = vec2(sin(a), cos(a));
  vec2 inner = vec2(0.113 * dir.x, 0.077 * dir.y - 0.003);
  float r0 = length(inner);
  float R = L.x * (1.0 + 0.035 * sin(a * 2.0 + li * 1.3) + 0.02 * sin(a * 5.0 - li));
  float r = mix(r0, R, t);
  float lift = uDynB.z;
  float tanA = L.y * (1.0 - 0.6 * lift);
  float y = L.z - (r - r0) * tanA - 0.045 * t * t * (0.25 + lag) * (1.0 - lift);
  float np = 44.0 + li * 6.0;
  float pl = sin(a * np + li * 1.7 + 1.6 * sin(a * 7.0 + li * 2.0));
  float pl2 = sin(a * (np * 2.3) + li * 4.1 + 2.0 * sin(a * 11.0));
  float amp = (0.003 + 0.017 * t * t) * (0.65 + 0.6 * lag);
  y += amp * pl * t + 0.0045 * pl2 * t * t;
  r += 0.004 * pl2 * t * t;
  vec2 tilt = mix(uDynA.xy, uDynB.xy, lag);
  y += dot(dir, tilt) * (r - r0) + uDynA.z * t * t * (0.5 + 0.7 * lag);
  y += uDynB.w * sin(a * 3.0 + uTime * (1.7 + li * 0.13) + li * 1.9) * t * t * 0.006;
  y += uDynB.w * sin(a * 9.0 - uTime * (2.3 + li * 0.2) + li) * t * t * t * 0.003;
  y = legPush(uLegA, a, r, y, li); y = legPush(uLegB, a, r, y, li);
  return vec3(dir.x * r, y + ${Y0.toFixed(4)}, dir.y * r);
}
`;
const VERT_MAIN = /* glsl */`
  {
    vec3 p0 = tutuPos(aPolar.x, aPolar.y, aL);
    vec3 pa = tutuPos(aPolar.x + 0.004, aPolar.y, aL), pt = tutuPos(aPolar.x, aPolar.y + 0.02, aL);
    transformed = p0;
    objectNormal = normalize(cross(pa - p0, pt - p0));
    vT = vec4(aL.w, aPolar.y, aPolar.x, length(p0.xz));
  }
`;

function ringGeo(layers) {
  const nv = layers.length * (NA + 1) * (NT + 1);
  const P = new Float32Array(nv * 3), L = new Float32Array(nv * 4), PO = new Float32Array(nv * 2), I = [];
  let o = 0;
  for (const ly of layers) {
    const base = o;
    for (let j = 0; j <= NT; j++) for (let i = 0; i <= NA; i++) {
      L[o * 4] = ly[0]; L[o * 4 + 1] = Math.tan(ly[1] * Math.PI / 180); L[o * 4 + 2] = ly[2]; L[o * 4 + 3] = ly[4];
      PO[o * 2] = i / NA * Math.PI * 2; PO[o * 2 + 1] = j / NT; o++;
    }
    for (let j = 0; j < NT; j++) for (let i = 0; i < NA; i++) { const a = base + j * (NA + 1) + i, b = a + 1, c = a + NA + 1, d = c + 1; I.push(a, b, c, b, d, c); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aL', new THREE.BufferAttribute(L, 4)); g.setAttribute('aPolar', new THREE.BufferAttribute(PO, 2));
  g.setIndex(I); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1);
  return g;
}

const GLSL_LACE = /* glsl */`
// lace coverage in polar coords: a = angle, v = 0..1 across the band
float laceCov(float a, float v){
  float N = 22.0; float u = a / 6.2831853 * N; vec2 c = vec2(fract(u) - 0.5, v);
  float cov = 0.0;
  // scalloped border
  float sc = length(vec2(c.x, (v - 0.80) * 1.25));
  cov = max(cov, step(abs(sc - 0.46), 0.045)); cov = max(cov, step(abs(sc - 0.33), 0.028));
  float inS = step(sc, 0.46) + step(v, 0.80);
  // flower in each repeat
  vec2 f = vec2(c.x, (v - 0.50) * 1.3); float fr = length(f), fa = atan(f.y, f.x);
  float petal = step(fr, 0.26 * (0.55 + 0.45 * abs(cos(fa * 3.0)))) * step(0.055, fr);
  cov = max(cov, petal); cov = max(cov, step(fr, 0.032));
  // small flowers between
  vec2 f2 = vec2(fract(u + 0.5) - 0.5, (v - 0.24) * 1.3); float fr2 = length(f2);
  cov = max(cov, step(fr2, 0.13 * (0.6 + 0.4 * abs(cos(atan(f2.y, f2.x) * 2.5)))) * step(0.03, fr2));
  // net ground
  vec2 g = vec2(u * 7.0, v * 9.0); float n1 = abs(fract(g.x + g.y) - 0.5), n2 = abs(fract(g.x - g.y) - 0.5);
  cov = max(cov, step(min(n1, n2), 0.085));
  // inner hem
  cov = max(cov, step(v, 0.05));
  return cov * step(min(inS, 1.0), 1.5) * step(sc, 0.505 + step(v, 0.80));
}
`;

export function buildTutu(pr) {
  const rig = pr.rig, hips = rig.B.hips;
  const tulle = makeMat({
    name: 'tulle', shq: 1, side: THREE.DoubleSide, alphaToCoverage: true, cast: 'trans', uniforms: U,
    vertPars: GLSL_TUTU_V, vertMain: VERT_MAIN,
    fragPars: `varying vec4 vT;
      vec3 tulleCol(float li, float t){ vec3 top = mix(vec3(0.62, 0.36, 0.86), vec3(0.98, 0.62, 0.80), smoothstep(0.25, 1.0, t)); vec3 under = mix(vec3(0.98, 0.70, 0.82), vec3(1.0, 0.90, 0.92), fract(li * 0.5) * 2.0); return mix(top, under, step(0.5, li)); }
      float tulleAlpha(float li, float t, float ang, float r){
        float op = li < 0.5 ? 0.52 : (li < 5.5 ? 0.40 : 0.55);
        vec2 g = vec2(ang * r * 520.0, r * 520.0); float net = min(abs(fract(g.x + g.y) - 0.5), abs(fract(g.x - g.y) - 0.5));
        float a = op * (0.72 + 0.5 * smoothstep(0.16, 0.05, net));
        a *= 1.0 - smoothstep(0.975, 1.0, t + 0.018 * sin(ang * (70.0 + li * 9.0)));
        a = mix(a, 0.95, smoothstep(0.045, 0.0, t));
        return a;
      }`,
    surface: /* glsl */`
      float li = vT.x, t = vT.y;
      vec3 col = tulleCol(li, t);
      s.alpha = tulleAlpha(li, t, vT.z, vT.w);
      // sequins scattered on the top layer
      vec2 sq = vec2(vT.z * 30.0, t * 14.0); vec2 si = floor(sq); vec2 sf = fract(sq) - 0.5 - (hash22(si) - 0.5) * 0.5;
      float seq = step(length(sf), 0.085) * step(0.45, hash21(si + 3.1)) * step(li, 0.5) * step(0.12, t);
      float tw = pow(max(0.0, sin(uTime * (2.0 + 3.0 * hash21(si)) + 6.28 * hash21(si + 9.0) + dot(V, vec3(7.0, 3.0, 5.0)))), 12.0);
      s.albedo = mix(col, vec3(1.0, 0.78, 0.36), seq); s.alpha = max(s.alpha, seq);
      s.emissive = vec3(1.0, 0.82, 0.5) * seq * (0.08 + 1.6 * tw);
      s.rough = 0.75; s.spec = 0.5; s.wrap = 0.55; s.sheen = col * 0.55; s.trans = col * 0.85;
      s.ao = mix(0.55, 1.0, smoothstep(0.0, 0.5, t)) * (li < 0.5 ? 1.0 : mix(0.7, 1.0, t));
    `,
    transmit: /* glsl */`
      float li = vT.x, t = vT.y;
      float a = tulleAlpha(li, t, vT.z, vT.w);
      T = mix(vec3(1.0), tulleCol(li, t) * 0.55, a * 0.80);
    `,
  });
  const g = ringGeo(LAYERS.map((l, i) => [...l, i]));
  const mesh = new THREE.Mesh(g, tulle); mesh.frustumCulled = false; setCast(mesh, {});
  hips.add(mesh);

  // lace overlay on top (opaque caster with alpha test -> the pattern is projected by the orb)
  const lace = makeMat({
    name: 'lace', shq: 1, side: THREE.DoubleSide, alphaToCoverage: true, uniforms: U,
    vertPars: GLSL_TUTU_V, vertMain: VERT_MAIN,
    fragPars: `varying vec4 vT; ${GLSL_LACE}`,
    surface: /* glsl */`
      float cov = laceCov(vT.z, vT.y);
      if (cov < 0.5) discard;
      s.albedo = vec3(1.0, 0.93, 0.86); s.rough = 0.7; s.wrap = 0.4; s.sheen = vec3(0.4, 0.35, 0.3); s.trans = vec3(0.5, 0.42, 0.38);
      float gold = step(vT.y, 0.05); s.albedo = mix(s.albedo, vec3(1.0, 0.74, 0.32), gold); s.metal = gold; s.rough = mix(s.rough, 0.32, gold);
    `,
    depthTest: `if (laceCov(vT.z, vT.y) < 0.5) discard;`,
  });
  const lg = ringGeo([[0.300, 4, 0.006, 1, 0], [0.165, 60, -0.03, 1, 6.5]]);
  const lmesh = new THREE.Mesh(lg, lace); lmesh.frustumCulled = false; setCast(lmesh, { moon: true });
  hips.add(lmesh);

  // ---- dynamics
  const hp = new THREE.Vector3(), hq = new THREE.Quaternion(), sc = new THREE.Vector3(), qi = new THREE.Quaternion();
  const last = new THREE.Vector3(), vel = new THREE.Vector3(), lastV = new THREE.Vector3(), acc = new THREE.Vector3(), accS = new THREE.Vector3();
  const lastQ = new THREE.Quaternion(), dq = new THREE.Quaternion();
  let inited = false, yawRate = 0, lift = 0;
  const sA = { x: 0, z: 0, vx: 0, vz: 0 }, sB = { x: 0, z: 0, vx: 0, vz: 0 }; let bn = 0, bv = 0, twv = 0, twx = 0;
  const tmp = new THREE.Vector3(), eu = new THREE.Euler();
  const spring = (s, tx, tz, w, z, dt) => { s.vx += (w * w * (tx - s.x) - 2 * z * w * s.vx) * dt; s.vz += (w * w * (tz - s.z) - 2 * z * w * s.vz) * dt; s.x += s.vx * dt; s.z += s.vz * dt; };
  function update(dt) {
    hips.matrixWorld.decompose(hp, hq, sc);
    if (!inited) { last.copy(hp); lastQ.copy(hq); inited = true; }
    const idt = 1 / Math.max(dt, 1e-3);
    vel.copy(hp).sub(last).multiplyScalar(idt); last.copy(hp);
    acc.copy(vel).sub(lastV).multiplyScalar(idt); lastV.copy(vel);
    acc.clampLength(0, 30); accS.lerp(acc, Math.min(1, dt * 18));
    qi.copy(hq).invert();
    // angular velocity (local)
    dq.copy(lastQ).invert().multiply(hq); lastQ.copy(hq);
    const ang = tmp.set(dq.x, dq.y, dq.z).multiplyScalar(2 * idt * (dq.w < 0 ? -1 : 1));
    yawRate += (ang.y - yawRate) * Math.min(1, dt * 12);
    const la = tmp.clone();              // local angular velocity
    const aLoc = accS.clone().applyQuaternion(qi);
    // tilt targets: inertia (plate lags the pelvis) + rotation lag
    const tx = -aLoc.x * 0.020 + la.z * 0.045, tz = -aLoc.z * 0.020 - la.x * 0.045;
    const sub = 2; const h = Math.min(dt, 1 / 30) / sub;
    for (let k = 0; k < sub; k++) {
      spring(sA, tx, tz, 17, 0.28, h); spring(sB, tx * 1.5, tz * 1.5, 10, 0.22, h);
      bv += (13 * 13 * (-aLoc.y * 0.0042 - bn) - 2 * 0.25 * 13 * bv) * h; bn += bv * h;
      twv += (11 * 11 * (-yawRate * 0.085 - twx) - 2 * 0.35 * 11 * twv) * h; twx += twv * h;
    }
    const cl = (v, m) => Math.max(-m, Math.min(m, v));
    lift += (Math.min(1, Math.max(0, (Math.abs(yawRate) - 1.5) / 7)) - lift) * Math.min(1, dt * 5);
    U.uDynA.value.set(cl(sA.x, 0.5), cl(sA.z, 0.5), cl(bn, 0.12), cl(twx, 0.9));
    U.uDynB.value.set(cl(sB.x, 0.6), cl(sB.z, 0.6), lift, 1);
    // thighs
    for (const [s, u] of [[rig.side.L, U.uLegA], [rig.side.R, U.uLegB]]) {
      tmp.setFromMatrixPosition(rig.B['shin' + s.sfx].matrixWorld).sub(tmp2.setFromMatrixPosition(rig.B['thigh' + s.sfx].matrixWorld)).normalize().applyQuaternion(qi);
      const hz = Math.hypot(tmp.x, tmp.z);
      u.value.set(Math.atan2(tmp.x, tmp.z), tmp.y / Math.max(hz, 0.05), Math.min(1, Math.max(0, (hz - 0.30) / 0.3)), 0);
    }
  }
  const tmp2 = new THREE.Vector3();
  return { mesh, lace: lmesh, update, U };
}

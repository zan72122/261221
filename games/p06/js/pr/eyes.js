// Eyeballs (cornea bulge, refracted iris, lid shadow), eyelashes that follow the lids, eyebrows made of single hairs.
import { THREE, G, makeMat, lin, setCast } from '../core.js';
import { EYE, SK, GLSL_LID, DEG } from './params.js';
import { PU, GLSL_EYE_FN } from './head.js';

const IRIS_ANG = Math.asin(EYE.irisR / EYE.rEye);       // angular radius of the iris on the eyeball
const CORNEA_ANG = IRIS_ANG * 1.16;
const CORNEA_H = 0.00115;

function eyeballGeometry() {
  const R = EYE.rEye; const rings = [];
  // dense rings near the front pole
  let a = 0; while (a < Math.PI) { rings.push(a); a += a < 0.75 ? 0.02 : a < 1.5 ? 0.05 : 0.14; }
  rings.push(Math.PI);
  const seg = 72; const pos = [], nrm = [], idx = [];
  const rad = (psi) => R + (psi < CORNEA_ANG ? CORNEA_H * Math.pow(Math.cos(Math.PI * 0.5 * psi / CORNEA_ANG), 1.6) : 0);
  for (let i = 0; i < rings.length; i++) {
    const psi = rings[i];
    for (let j = 0; j <= seg; j++) {
      const th = j / seg * Math.PI * 2; const r = rad(psi);
      const x = Math.sin(psi) * Math.cos(th), y = Math.sin(psi) * Math.sin(th), z = Math.cos(psi);
      pos.push(x * r, y * r, z * r);
      // analytic normal of r(psi): n ~ r*e_r - r'*e_psi
      const e = 1e-3; const dr = (rad(psi + e) - rad(Math.max(psi - e, 0))) / (psi > e ? 2 * e : e);
      const ex = Math.cos(psi) * Math.cos(th), ey = Math.cos(psi) * Math.sin(th), ez = -Math.sin(psi);
      let nx = x * r - dr * ex, ny = y * r - dr * ey, nz = z * r - dr * ez; const l = Math.hypot(nx, ny, nz);
      nrm.push(nx / l, ny / l, nz / l);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a0 = i * (seg + 1) + j, b0 = a0 + 1, c0 = a0 + seg + 1, d0 = c0 + 1;
    idx.push(a0, c0, b0, b0, c0, d0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

const EYE_BRDF = /* glsl */`
vec3 evalLight(Surf s, vec3 L, vec3 V, vec3 rad){
  float nl = dot(s.N, L);
  vec3 outc = s.albedo * clamp((nl + 0.35) / 1.35, 0.0, 1.0);
  if (nl > 0.0) {
    vec3 H = normalize(L + V);
    float nh = max(dot(s.N, H), 0.0), vh = max(dot(V, H), 0.0);
    float a = s.rough * s.rough; float a2 = a * a; float d = nh * nh * (a2 - 1.0) + 1.0;
    float F = 0.04 + 0.96 * pow(1.0 - vh, 5.0);
    outc += vec3(min(a2 / (d * d), 900.0) * 0.25 * F) * nl * s.spec;
  }
  return outc * rad;
}
vec3 evalLightCheap(Surf s, vec3 L, vec3 V, vec3 rad){
  float nl = dot(s.N, L);
  vec3 outc = s.albedo * clamp((nl + 0.35) / 1.35, 0.0, 1.0);
  if (nl > 0.0) { vec3 H = normalize(L + V); outc += vec3(pow(max(dot(s.N, H), 0.0), 300.0) * 2.0) * s.spec * nl; }
  return outc * rad;
}
uniform vec3 uFillCol;
vec3 evalAmbient(Surf s, vec3 V){
  vec3 amb = mix(uAmbGround, uAmbSky, s.N.y * 0.5 + 0.5) + uFillCol * 1.3;
  float nv = max(dot(s.N, V), 0.0);
  vec3 c = s.albedo * amb * s.ao;
  c += envRefl(reflect(-V, s.N), 0.08) * (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * s.ao * s.spec * 1.4;
  return c;
}
`;

export function makeEyeMat(side) {
  return makeMat({
    name: 'eye', shq: 0, cast: 'none', brdf: EYE_BRDF,
    uniforms: {
      uFillCol: PU.uFillCol, uLid: PU.uLid,
      uGaze: { value: new THREE.Matrix3() }, uSide: { value: side === 0 ? 1 : -1 },
      uPupil: { value: 0.36 },
      uIrisA: { value: lin(0x4f9a58, 0.85) }, uIrisB: { value: lin(0x245c40, 0.8) }, uIrisC: { value: lin(0xa89a4a, 0.8) },
      uKeyDir: { value: new THREE.Vector3(-0.35, 0.5, 0.8).normalize() },
    },
    vertPars: /* glsl */`varying vec3 vCamO; varying vec3 vNo; varying vec3 vL0;`,
    vertMain: /* glsl */`
      mat4 inv = inverse(modelMatrix);
      vCamO = (inv * vec4(cameraPosition, 1.0)).xyz;
      vL0 = (inv * vec4(uOrbPosV, 1.0)).xyz;
      vNo = normal;
    `,
    fragPars: /* glsl */`
      ${GLSL_LID}
      uniform vec4 uLid; uniform mat3 uGaze; uniform float uSide; uniform float uPupil;
      uniform vec3 uIrisA; uniform vec3 uIrisB; uniform vec3 uIrisC; uniform vec3 uKeyDir;
      varying vec3 vCamO; varying vec3 vNo; varying vec3 vL0;
    `,
    surface: /* glsl */`
      const float R = ${EYE.rEye.toFixed(5)}; const float IR = ${EYE.irisR.toFixed(5)};
      vec3 p = vOP; vec3 n0 = normalize(p);
      float cpsi = n0.z;
      float cosC = ${Math.cos(CORNEA_ANG).toFixed(5)};
      vec3 No = normalize(vNo);
      vec3 Vo = normalize(vCamO - p);
      // sclera
      vec3 scl = vec3(0.80, 0.775, 0.76);
      float vein = fbm2(n0.xy * 34.0 + 3.0);
      scl = mix(scl, vec3(0.82, 0.60, 0.56), smoothstep(0.55, 0.15, cpsi) * 0.5 + smoothstep(0.62, 0.8, vein) * 0.05);
      vec3 col = scl; float rough = 0.22; float irisMask = 0.0;
      // iris seen through the refracting cornea
      vec3 T = refract(-Vo, No, 1.0 / 1.376);
      float zi = R * ${Math.cos(IRIS_ANG).toFixed(5)} - 0.0006;
      vec3 ph = p + T * ((zi - p.z) / min(T.z, -0.05));
      float rho = length(ph.xy) / IR;
      float inC = smoothstep(cosC - 0.004, cosC + 0.012, cpsi);
      if (inC > 0.0) {
        float ang = atan(ph.y, ph.x);
        float fib = vnoise2(vec2(ang * 14.0, rho * 3.0)) * 0.6 + vnoise2(vec2(ang * 37.0, rho * 6.0 + 4.0)) * 0.4;
        vec3 ic = mix(uIrisA, uIrisB, smoothstep(0.45, 1.0, rho));
        ic = mix(ic, uIrisC, smoothstep(0.60, 0.36, rho) * 0.55);
        ic *= 0.72 + 0.6 * fib;
        // caustic crescent opposite to the main light
        vec3 Lo = normalize(vL0 - p);
        float cau = pow(clamp(dot(normalize(ph.xy + 1e-6), -normalize(Lo.xy + 1e-6)), 0.0, 1.0), 1.5) * smoothstep(0.25, 0.85, rho);
        ic *= 1.0 + 1.3 * cau;
        ic *= 1.0 - 0.75 * smoothstep(0.80, 1.0, rho);                          // limbal ring
        float pup = smoothstep(uPupil + 0.035, uPupil - 0.02, rho);
        ic = mix(ic, vec3(0.006, 0.006, 0.008), pup);
        float im = smoothstep(1.03, 0.96, rho) * inC;
        col = mix(scl * (1.0 - 0.35 * smoothstep(1.25, 1.0, rho)), ic, im);
        irisMask = im; rough = mix(0.22, 0.05, inC);
      }
      // lids cast a soft shadow on the ball
      vec3 dh = uGaze * n0;
      float a = atan(dh.x * uSide, dh.z); float b = asin(clamp(dh.y, -1.0, 1.0));
      float u = clamp((a - LID_AIN) / (LID_AOUT - LID_AIN), 0.0, 1.0);
      float bu = lidUpperB(u), bl = lidLowerB(u);
      vec2 lid = uSide > 0.0 ? uLid.xy : uLid.zw;
      float up = mix(bu, bl + (bu - bl) * 0.06, lid.x), lo = mix(bl, bl + (bu - bl) * 0.30, lid.y);
      float sh = 1.0 - 0.78 * smoothstep(up - 0.36, up - 0.02, b);
      sh *= 1.0 - 0.35 * smoothstep(lo + 0.14, lo, b);
      sh *= 1.0 - 0.45 * smoothstep(0.80, 1.0, abs(u - 0.5) * 2.0);
      s.albedo = col; s.ao = sh; s.rough = rough; s.spec = sh; s.N = normalize(vWN);
      // painted key catch-light: a soft window high on the cornea, always there (animation-style sparkle)
      vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vec3 Lk = normalize(V * 0.80 + camU * 0.46 - camR * 0.34);
      vec3 Hk = normalize(Lk + V);
      float kk = pow(max(dot(s.N, Hk), 0.0), 900.0);
      vec3 Lk2 = normalize(V * 0.9 - camU * 0.30 + camR * 0.30);
      float kk2 = pow(max(dot(s.N, normalize(Lk2 + V)), 0.0), 2600.0);
      s.emissive = (vec3(1.0, 0.97, 0.92) * kk * 5.0 + vec3(0.9, 0.95, 1.0) * kk2 * 1.6) * sh * (0.4 + 0.6 * inC);
    `,
  });
}
// (the template declares uOrbPos[] only in the fragment stage; give the vertex stage the first orb position)
function patchEyeMat(m) {
  m.vertexShader = m.vertexShader.replace('uniform float uTime;', 'uniform float uTime; uniform vec3 uOrbPos[3];\n#define uOrbPosV uOrbPos[0]');
  return m;
}

// ---- eyelashes: tapered tubes whose roots ride on the current lid edge (computed in the vertex shader) ----
function lashGeometry(side, rng) {
  const pos = [], aL = [], aM = [], idx = [], si = [], sw = [];
  const SEG = 7, SIDES = 4;
  const add = (u, len, r0, splay, curl, lower, clump) => {
    const base = pos.length / 3;
    for (let k = 0; k <= SEG; k++) for (let j = 0; j < SIDES; j++) {
      pos.push(0, 0, 0);
      aL.push(u, k / SEG, j / SIDES * Math.PI * 2, len);
      aM.push(r0, splay, curl, lower + clump * 0.01);
      si.push(2, 0, 0, 0); sw.push(1, 0, 0, 0);
    }
    for (let k = 0; k < SEG; k++) for (let j = 0; j < SIDES; j++) {
      const a = base + k * SIDES + j, b = base + k * SIDES + (j + 1) % SIDES, c = a + SIDES, d = b + SIDES;
      idx.push(a, b, c, b, d, c);
    }
  };
  // upper lashes: longer and more swept towards the outer corner, gathered in soft clumps of three
  const NUP = 74;
  for (let i = 0; i < NUP; i++) {
    const u = 0.07 + 0.92 * (i + (rng() - 0.5) * 0.5) / (NUP - 1);
    const outer = Math.pow(Math.max(u, 0), 1.6);
    const len = (0.0066 + 0.0082 * outer) * (0.86 + rng() * 0.3);
    const clumpC = (Math.floor(i / 3) * 3 + 1) / (NUP - 1) * 0.92 + 0.07;
    const splay = (u - 0.42) * 1.25 + (clumpC - u) * 9.0 + (rng() - 0.5) * 0.12;
    add(u, len, 0.00034 + rng() * 0.00008, splay, 1.0 + rng() * 0.25, 0, 0);
  }
  // lower lashes: short, sparse, outer two thirds
  const NLO = 15;
  for (let i = 0; i < NLO; i++) {
    const u = 0.34 + 0.6 * (i + (rng() - 0.5) * 0.6) / (NLO - 1);
    add(u, 0.0026 + rng() * 0.0014, 0.00014, (u - 0.45) * 1.2 + (rng() - 0.5) * 0.25, 0.7, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  g.setAttribute('aL', new THREE.Float32BufferAttribute(aL, 4));
  g.setAttribute('aM', new THREE.Float32BufferAttribute(aM, 4));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 0.5);
  return g;
}

function makeLashMat(side) {
  return makeMat({
    name: 'lash', shq: 0, cast: 'none', side: THREE.DoubleSide,
    uniforms: { uLid: PU.uLid, uEyeC: PU.uEyeC, uExpr: PU.uExpr, uHeadC: PU.uHeadC, uSideI: { value: side } },
    vertPars: /* glsl */`
      attribute vec4 aL; attribute vec4 aM; uniform int uSideI;
      ${GLSL_EYE_FN}
      vec3 sph(float a, float b, float sg){ return vec3(sin(a) * cos(b) * sg, sin(b), cos(a) * cos(b)); }
    `,
    vertMain: /* glsl */`
      {
        float u = aL.x, sp = aL.y, ring = aL.z, len = aL.w;
        float sg = uSideI == 0 ? 1.0 : -1.0;
        vec2 lid = uSideI == 0 ? uLid.xy : uLid.zw;
        bool lower = aM.w > 0.5;
        float a = mix(LID_AIN, LID_AOUT, u);
        float bu = lidUpperB(u), bl = lidLowerB(u);
        float up = mix(bu, bl + (bu - bl) * 0.06, lid.x), lo = mix(bl, bl + (bu - bl) * 0.30, lid.y);
        float b = lower ? lo - 0.012 : up + 0.012;
        vec3 n = sph(a, b, sg);
        vec3 c = uEyeC[uSideI];
        vec3 root = c + n * (R_LID - 0.0003);
        vec3 tu = normalize(sph(a + 0.02, b, sg) - n);          // along the lid edge (towards outer corner)
        vec3 tv = normalize(cross(n, tu)) * sg;                  // "up" on the lid
        if (dot(tv, vec3(0.0, 1.0, 0.0)) < 0.0) tv = -tv;
        // growth direction bends from outward to upward (curl); closing the lid swings the lashes down
        float th0 = lower ? -0.9 : (-0.50 - lid.x * 1.0);
        float th1 = lower ? -0.5 : (1.50 * aM.z - lid.x * 0.5);
        float th = th0 + th1 * sp;
        vec3 dirO = n; vec3 dirU = lower ? tv : tv;
        // closed form of the integral of the direction along the lash
        float I1 = abs(th1) > 1e-3 ? (sin(th) - sin(th0)) / th1 : cos(th0) * sp;
        float I2 = abs(th1) > 1e-3 ? (cos(th0) - cos(th)) / th1 : sin(th0) * sp;
        vec3 side3 = tu * aM.y;
        vec3 cen = root + len * (dirO * I1 + dirU * I2 + side3 * sp * (0.6 + 0.4 * sp) * 0.5);
        vec3 dir = normalize(dirO * cos(th) + dirU * sin(th) + side3 * 0.5);
        vec3 e1 = normalize(cross(dir, tu + vec3(0.0, 0.001, 0.0))); vec3 e2 = cross(dir, e1);
        float rad = aM.x * pow(1.0 - sp * 0.97, 0.75);
        vec3 off = e1 * cos(ring) + e2 * sin(ring);
        transformed = cen + off * rad + exprDeform(root - uHeadC) * 0.6;
        objectNormal = off;
      }
    `,
    surface: /* glsl */`
      s.albedo = vec3(0.030, 0.018, 0.012); s.rough = 0.35; s.spec = 0.6; s.ao = 1.0;
    `,
  });
}

// ---- eyebrows: a few hundred short hairs lying on the brow, following its arch ----
function browGeometry(head, side, rng) {
  const hc = SK.headCenter; const sg = side === 0 ? 1 : -1;
  // candidate surface vertices in the brow box (bind space)
  const cand = [];
  const { pos, nrm, NU, NV } = head;
  for (let v = 0; v < NU * NV; v++) {
    const x = (pos[v * 3] - hc[0]) * sg, y = pos[v * 3 + 1] - hc[1], z = pos[v * 3 + 2] - hc[2];
    if (z > 0.03 && x > 0.004 && x < 0.075 && y > -0.010 && y < 0.032) cand.push(v);
  }
  const surf = (x, y) => { // nearest vertex in the frontal projection
    let best = -1, bd = 1e9;
    for (const v of cand) { const dx = (pos[v * 3] - hc[0]) * sg - x, dy = pos[v * 3 + 1] - hc[1] - y; const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = v; } }
    return best;
  };
  // brow centre line: starts near the nose bridge, arches, tapers towards the temple
  const N = 1500; const P = [], Nn = [], idx = [], si = [], sw = [], aB = [];
  const SEG = 4, SIDES = 3;
  for (let i = 0; i < N; i++) {
    const t = Math.pow(rng(), 0.9);                      // 0 = inner end, 1 = tail
    const cx = 0.0135 + t * 0.0475;
    const arch = 0.0062 + 0.0062 * Math.sin(Math.min(t / 0.66, 1) * Math.PI * 0.5) - 0.0075 * Math.pow(Math.max(t - 0.66, 0) / 0.34, 1.5);
    const halfW = 0.0041 * (1 - 0.86 * Math.pow(t, 2.2)) + 0.0003;
    const off = (rng() * 2 - 1);
    const y = arch + off * halfW * (1.0 - 0.3 * rng());
    const v = surf(cx, y); if (v < 0) continue;
    const rx = pos[v * 3], ry = pos[v * 3 + 1], rz = pos[v * 3 + 2];
    const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
    // growth direction: inner hairs point up, the rest sweep outward along the arch; upper-row hairs lean down, lower-row up (they meet at the spine)
    const sweep = Math.min(1, t * 2.2);
    let dx = sg * (0.45 + 0.55 * sweep), dy = (1 - sweep) * 0.75 + 0.26 * Math.cos(t * 2.6) - off * 0.36 * sweep - 0.55 * Math.max(t - 0.6, 0);
    let dz = 0;
    // project onto the tangent plane
    const dn = dx * nx + dy * ny + dz * nz; dx -= dn * nx; dy -= dn * ny; dz -= dn * nz;
    const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    const len = (0.0036 + rng() * 0.0022) * (1 - 0.35 * t);
    const r0 = 0.00017 + rng() * 0.00006;
    const base = P.length / 3;
    // side vector
    const sx = dy * nz - dz * ny, sy = dz * nx - dx * nz, sz = dx * ny - dy * nx;
    for (let k = 0; k <= SEG; k++) {
      const sp = k / SEG; const lift = 0.00045 + 0.0009 * Math.sin(sp * Math.PI * 0.6);
      const cxp = rx + dx * len * sp + nx * lift, cyp = ry + dy * len * sp + ny * lift, czp = rz + dz * len * sp + nz * lift;
      const rad = r0 * (1 - sp * 0.9);
      for (let j = 0; j < SIDES; j++) {
        const a = j / SIDES * Math.PI * 2; const ox = sx * Math.cos(a) + nx * Math.sin(a), oy = sy * Math.cos(a) + ny * Math.sin(a), oz = sz * Math.cos(a) + nz * Math.sin(a);
        P.push(cxp + ox * rad, cyp + oy * rad, czp + oz * rad); Nn.push(ox * 0.5 + nx * 0.5, oy * 0.5 + ny * 0.5, oz * 0.5 + nz * 0.5);
        si.push(2, 0, 0, 0); sw.push(1, 0, 0, 0); aB.push(rx, ry, rz, rng());
      }
    }
    for (let k = 0; k < SEG; k++) for (let j = 0; j < SIDES; j++) {
      const a = base + k * SIDES + j, b = base + k * SIDES + (j + 1) % SIDES, c = a + SIDES, d = b + SIDES;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 4));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 0.5);
  return g;
}
function makeBrowMat() {
  return makeMat({
    name: 'brow', shq: 0, cast: 'none', side: THREE.DoubleSide,
    uniforms: { uLid: PU.uLid, uEyeC: PU.uEyeC, uExpr: PU.uExpr, uHeadC: PU.uHeadC },
    vertPars: /* glsl */`attribute vec4 aB; varying float vRnd; ${GLSL_EYE_FN}`,
    vertMain: /* glsl */`vRnd = aB.w; transformed += exprDeform(aB.xyz - uHeadC);`,
    fragPars: /* glsl */`varying float vRnd;`,
    surface: /* glsl */`
      s.albedo = mix(vec3(0.21, 0.12, 0.052), vec3(0.37, 0.225, 0.10), vRnd); s.rough = 0.4; s.spec = 0.5; s.wrap = 0.4;
    `,
  });
}

function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// Build everything. headBone: THREE.Bone at SK.headPivot in bind pose. skeleton bones order [chest, neck, head].
export function buildEyes(head, headBone, skeleton) {
  const hc = SK.headCenter, hp = SK.headPivot;
  const geo = eyeballGeometry();
  const eyes = [];
  const out = { eyes, lashes: [], brows: [] };
  for (let side = 0; side < 2; side++) {
    const sg = side === 0 ? 1 : -1;
    const mat = patchEyeMat(makeEyeMat(side));
    const m = new THREE.Mesh(geo, mat);
    m.position.set(hc[0] + sg * EYE.cx - hp[0], hc[1] + EYE.cy - hp[1], hc[2] + EYE.cz - hp[2]);
    m.frustumCulled = false;
    headBone.add(m);
    eyes.push(m);
    const rng = mulberry(11 + side * 0);         // same pattern, mirrored
    const lash = new THREE.SkinnedMesh(lashGeometry(side, rng), makeLashMat(side));
    lash.frustumCulled = false; setCast(lash, { orb: false });
    out.lashes.push(lash);
    const brow = new THREE.SkinnedMesh(browGeometry(head, side, mulberry(5)), makeBrowMat());
    brow.frustumCulled = false; setCast(brow, { orb: false });
    out.brows.push(brow);
  }
  // gaze: yaw (+ = towards her left / screen right), pitch (+ = up), radians
  const e = new THREE.Euler();
  out.setGaze = (yaw, pitch) => {
    for (let side = 0; side < 2; side++) {
      const m = eyes[side];
      // slight natural divergence so the eyes read as parallel, not crossed
      e.set(-pitch, yaw + (side === 0 ? 0.035 : -0.035), 0, 'YXZ');
      m.quaternion.setFromEuler(e);
      m.updateMatrix();
      m.material.uniforms.uGaze.value.setFromMatrix4(m.matrix);
    }
  };
  out.setGaze(0, 0);
  return out;
}

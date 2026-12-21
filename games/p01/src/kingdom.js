// The tiny kingdom inside the earring: lake, canals, houses, shallow-water simulation, things that get built where water arrives.
// Units: "KU" — the kingdom disc has radius 1. Everything lives in kingdom-local space (y up); the group is scaled into the gem.
import * as THREE from '../lib/three.min.js';

export const KN = 128;
const N = KN, NN = N * N, L = 2 / N;
const RL = 0.26, R1 = 0.60, R2 = 0.86, WC = 0.040, WW = 0.014, A0 = 15 * Math.PI / 180;
const CX = 0.42 * Math.cos(105 * Math.PI / 180), CZ = 0.42 * Math.sin(105 * Math.PI / 180);
const LAKE = 0.085, SILL = 0.108, LAND = 0.114;
const sstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const hash2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise2(x, y) { const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); return mix(mix(hash2(xi, yi), hash2(xi + 1, yi), fx), mix(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), fx), fy); }
let seed = 7; const R = () => { seed = (seed * 16807) % 2147483647; return (seed & 0xffffff) / 0x1000000; };

const bedAt = (r) => 0.070 - 0.045 * sstep(RL, R2, r);
// distance to the nearest canal centre line + which canal (0..5 inner radial, 6 ring1, 7..12 outer radial, 13 ring2)
function canalInfo(x, z) {
  const r = Math.hypot(x, z); let best = 1e9, id = -1;
  for (let k = 0; k < 6; k++) {
    const a = A0 + k * Math.PI / 3, ca = Math.cos(a), sa = Math.sin(a);
    const al = x * ca + z * sa, pe = Math.abs(-x * sa + z * ca);
    if (al > RL - 0.05 && al < R1 + 0.01 && pe < best) { best = pe; id = k; }
    const a2 = a + Math.PI / 6, c2 = Math.cos(a2), s2 = Math.sin(a2);
    const al2 = x * c2 + z * s2, pe2 = Math.abs(-x * s2 + z * c2);
    if (al2 > R1 - 0.01 && al2 < R2 + 0.01 && pe2 < best) { best = pe2; id = 7 + k; }
  }
  const d1 = Math.abs(r - R1); if (d1 < best) { best = d1; id = 6; }
  const d2 = Math.abs(r - R2); if (d2 < best) { best = d2; id = 13; }
  return [best, id];
}
function landH(x, z) {
  const r2 = x * x + z * z; const dx = x - CX, dz = z - CZ;
  return LAND + 0.020 * noise2(x * 2.6 + 3.1, z * 2.6 - 1.7) + 0.008 * noise2(x * 7.0, z * 7.0) + 0.02 * r2 + 0.095 * Math.exp(-(dx * dx + dz * dz) / (2 * 0.095 * 0.095));
}
function terrainH(x, z) {
  const r = Math.hypot(x, z); const [dc] = canalInfo(x, z);
  let h = mix(bedAt(r), landH(x, z), sstep(WC, WC + WW, dc));
  h = mix(0.008, h, sstep(RL - 0.075, RL + 0.012, r));
  return r > 0.925 ? Math.max(h, 0.10 + 0.16 * sstep(0.925, 1.0, r)) : h;
}

// ------------------------------------------------------------------------------------------------ geometry helpers
function merge(parts) {
  let n = 0; const gs = parts.map((p) => { const g = p.g.index ? p.g.toNonIndexed() : p.g.clone(); if (p.m) g.applyMatrix4(p.m); n += g.attributes.position.count; return g; });
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), aux = new Float32Array(n * 2);
  let o = 0;
  gs.forEach((g, k) => {
    const p = parts[k], c = p.c || [1, 1, 1], cnt = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nrm.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < cnt; i++) { col[(o + i) * 3] = c[0]; col[(o + i) * 3 + 1] = c[1]; col[(o + i) * 3 + 2] = c[2]; aux[(o + i) * 2] = p.tint || 0; aux[(o + i) * 2 + 1] = p.em || 0; }
    o += cnt;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('acol', new THREE.BufferAttribute(col, 3)); g.setAttribute('aux', new THREE.BufferAttribute(aux, 2));
  return g;
}
const M = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

const LIGHT_GLSL = /* glsl */`
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGround; uniform float uTime; uniform float uGlow;
vec3 kLight(vec3 alb, vec3 N){ float ndl = max(dot(N, uSun), 0.0); vec3 amb = mix(uGround, uSky, N.y * 0.5 + 0.5); return alb * (amb + uSunCol * ndl) + alb * vec3(1.0, 0.55, 0.28) * uGlow * 0.30; }
float kHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float kNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(kHash(i), kHash(i+vec2(1,0)), f.x), mix(kHash(i+vec2(0,1)), kHash(i+vec2(1,1)), f.x), f.y); }
`;

export function createKingdom(scale = 1) {
  const group = new THREE.Group();
  const KU = {
    uSun: { value: new THREE.Vector3(-0.50, 0.62, 0.60).normalize() }, uSunCol: { value: new THREE.Color(0.95, 0.74, 0.54) },
    uSky: { value: new THREE.Color(0.13, 0.14, 0.32) }, uGround: { value: new THREE.Color(0.10, 0.06, 0.11) },
    uTime: { value: 0 }, uGlow: { value: 0 }, tSim: { value: null }, uCam: { value: new THREE.Vector3(0, 1, 2) },
    uSkyHi: { value: new THREE.Color(0.46, 0.30, 0.56) },
  };

  // ---------------------------------------------------------------- simulation state
  const b = new Float32Array(NN), bOpen = new Float32Array(NN), d = new Float32Array(NN), fL = new Float32Array(NN), fR = new Float32Array(NN), fT = new Float32Array(NN), fB = new Float32Array(NN);
  const foam = new Float32Array(NN), wet = new Float32Array(NN), mask = new Uint8Array(NN), xc = new Float32Array(N);
  const gateOpen = new Float32Array(6), sillCells = [[], [], [], [], [], []];
  for (let i = 0; i < N; i++) xc[i] = -1 + (i + 0.5) * L;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const q = j * N + i, x = xc[i], z = xc[j], r = Math.hypot(x, z);
    bOpen[q] = b[q] = terrainH(x, z); mask[q] = r < 0.985 && i > 0 && j > 0 && i < N - 1 && j < N - 1 ? 1 : 0;
    const [dc, id] = canalInfo(x, z);
    if (id >= 0 && id < 6 && dc < WC + WW + 0.004 && r > RL + 0.012 && r < RL + 0.052) sillCells[id].push(q);
    if (r < RL + 0.03 && b[q] < LAKE) d[q] = LAKE - b[q];
  }
  function applyGate(k) { const e = sstep(0, 1, gateOpen[k]); for (const q of sillCells[k]) b[q] = Math.max(bOpen[q], mix(SILL, bOpen[q], e)); }
  for (let k = 0; k < 6; k++) applyGate(k);
  const cellAt = (x, z) => { const i = Math.min(Math.max(Math.floor((x + 1) / L), 1), N - 2), j = Math.min(Math.max(Math.floor((z + 1) / L), 1), N - 2); return j * N + i; };
  const events = [];   // droplet spawn candidates [q, strength]

  function simStep(dt, sx, sz) {
    const c = dt * 1.6 * 6 * L, damp = Math.max(0, 1 - 0.55 * dt), l2 = L * L;
    for (let j = 1; j < N - 1; j++) {
      const tz = sz * xc[j], tzm = sz * xc[j - 1], tzp = sz * xc[j + 1];
      for (let i = 1, q = j * N + 1; i < N - 1; i++, q++) {
        if (!mask[q]) continue;
        const di = d[q];
        if (di < 1e-6) { fL[q] = fR[q] = fT[q] = fB[q] = 0; continue; }
        const tx = sx * xc[i], h = b[q] + di + tx + tz;
        let l = mask[q - 1] ? fL[q] * damp + c * (h - (b[q - 1] + d[q - 1] + sx * xc[i - 1] + tz)) : 0; if (l < 0) l = 0;
        let r = mask[q + 1] ? fR[q] * damp + c * (h - (b[q + 1] + d[q + 1] + sx * xc[i + 1] + tz)) : 0; if (r < 0) r = 0;
        let t = mask[q - N] ? fT[q] * damp + c * (h - (b[q - N] + d[q - N] + tx + tzm)) : 0; if (t < 0) t = 0;
        let u = mask[q + N] ? fB[q] * damp + c * (h - (b[q + N] + d[q + N] + tx + tzp)) : 0; if (u < 0) u = 0;
        const sum = l + r + t + u;
        if (sum > 0) { const K = di * l2 / (sum * dt); if (K < 1) { l *= K; r *= K; t *= K; u *= K; } }
        fL[q] = l; fR[q] = r; fT[q] = t; fB[q] = u;
      }
    }
    const fd = Math.max(0, 1 - 2.2 * dt);
    for (let j = 1; j < N - 1; j++) for (let i = 1, q = j * N + 1; i < N - 1; i++, q++) {
      if (!mask[q]) continue;
      const dv = fR[q - 1] + fL[q + 1] + fB[q - N] + fT[q + N] - (fL[q] + fR[q] + fT[q] + fB[q]);
      if (dv === 0 && d[q] === 0) { foam[q] *= fd; continue; }
      const dd = dt * dv / l2; let nd = d[q] + dd; if (nd < 0) nd = 0;
      // water that ran onto the land seeps in (and leaves the ground wet for good)
      if (bOpen[q] > 0.102 && nd > 0) { nd = Math.max(0, nd - dt * 0.012); }
      d[q] = nd;
      const ad = dd > 0 ? dd : -dd;
      let f = foam[q] * fd + ad * 30; if (f > 1) f = 1; foam[q] = f;
      if (nd > 0.003) { const w = wet[q] + dt * 0.8; wet[q] = w > 1 ? 1 : w; }
      if (dd > 0.0011 && events.length < 40 && Math.random() < 0.05) events.push(q, dd);
    }
  }
  function totalLake() { let s = 0, n = 0; for (let j = 54; j < 74; j++) for (let i = 54; i < 74; i++) { const q = j * N + i; s += b[q] + d[q]; n++; } return s / n; }
  const ring2Cells = []; for (let q = 0; q < NN; q++) { const x = xc[q % N], z = xc[(q / N) | 0]; if (mask[q] && Math.abs(Math.hypot(x, z) - R2) < WC) ring2Cells.push(q); }
  const springCells = []; for (let q = 0; q < NN; q++) { const x = xc[q % N], z = xc[(q / N) | 0]; if (Math.hypot(x, z) < 0.07) springCells.push(q); }
  function sources(dt) {
    if (totalLake() < LAKE) for (const q of springCells) d[q] += dt * 0.05;
    for (const q of ring2Cells) { const ex = b[q] + d[q] - 0.079; if (ex > 0) d[q] -= Math.min(d[q], ex * dt * 1.2); }
  }
  function spreadWet(dt) {
    for (let j = 1; j < N - 1; j++) for (let i = 1, q = j * N + 1; i < N - 1; i++, q++) {
      if (!mask[q]) continue;
      const m = Math.max(wet[q - 1], wet[q + 1], wet[q - N], wet[q + N]) - 0.045 - wet[q];
      if (m > 0) wet[q] += m * dt * 1.6;
    }
  }

  // ---------------------------------------------------------------- sim texture (R surface, G depth, B foam, A wetness)
  const texData = new Uint16Array(NN * 4);
  const simTex = new THREE.DataTexture(texData, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  simTex.minFilter = simTex.magFilter = THREE.LinearFilter; simTex.wrapS = simTex.wrapT = THREE.ClampToEdgeWrapping;
  KU.tSim.value = simTex;
  const toH = THREE.DataUtils.toHalfFloat;
  function uploadTex() {
    for (let q = 0, o = 0; q < NN; q++, o += 4) {
      let h = b[q] + d[q];
      if (d[q] < 0.0008 && q > N && q < NN - N - 1) {
        // dry cell next to water: keep the water sheet level there (the bank hides it) instead of climbing the bank
        let s = 0, n = 0;
        if (d[q - 1] > 0.0008) { s += b[q - 1] + d[q - 1]; n++; } if (d[q + 1] > 0.0008) { s += b[q + 1] + d[q + 1]; n++; }
        if (d[q - N] > 0.0008) { s += b[q - N] + d[q - N]; n++; } if (d[q + N] > 0.0008) { s += b[q + N] + d[q + N]; n++; }
        if (n) h = Math.min(h, s / n);
      }
      texData[o] = toH(h); texData[o + 1] = toH(d[q]); texData[o + 2] = toH(foam[q]); texData[o + 3] = toH(wet[q]);
    }
    simTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- terrain mesh
  {
    const TN = 240, tv = TN + 1, pos = new Float32Array(tv * tv * 3), nrm = new Float32Array(tv * tv * 3), uv = new Float32Array(tv * tv * 2), idx = new Uint32Array(TN * TN * 6);
    const hs = new Float32Array(tv * tv);
    for (let j = 0; j < tv; j++) for (let i = 0; i < tv; i++) { const x = -1 + 2 * i / TN, z = -1 + 2 * j / TN; hs[j * tv + i] = terrainH(x, z); }
    for (let j = 0; j < tv; j++) for (let i = 0; i < tv; i++) {
      const k = j * tv + i, x = -1 + 2 * i / TN, z = -1 + 2 * j / TN;
      pos[k * 3] = x; pos[k * 3 + 1] = hs[k]; pos[k * 3 + 2] = z; uv[k * 2] = (x + 1) / 2; uv[k * 2 + 1] = (z + 1) / 2;
      const hx = hs[j * tv + Math.min(i + 1, TN)] - hs[j * tv + Math.max(i - 1, 0)], hz = hs[Math.min(j + 1, TN) * tv + i] - hs[Math.max(j - 1, 0) * tv + i];
      const s = 4 / TN, il = 1 / Math.hypot(hx, s, hz); nrm[k * 3] = -hx * il; nrm[k * 3 + 1] = s * il; nrm[k * 3 + 2] = -hz * il;
    }
    let o = 0;
    for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) {
      const x = -1 + 2 * (i + 0.5) / TN, z = -1 + 2 * (j + 0.5) / TN; if (x * x + z * z > 1.03) continue;
      const a = j * tv + i, c = a + tv; idx[o++] = a; idx[o++] = c; idx[o++] = a + 1; idx[o++] = a + 1; idx[o++] = c; idx[o++] = c + 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx.subarray(0, o), 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: KU,
      vertexShader: `varying vec3 vP; varying vec3 vN; varying vec2 vUv; void main(){ vP = position; vN = normal; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`varying vec3 vP; varying vec3 vN; varying vec2 vUv; uniform sampler2D tSim; ${LIGHT_GLSL}
void main(){
  float r = length(vP.xz); if (r > 0.995) discard;
  vec4 s = texture2D(tSim, vUv); float wetv = s.a, depth = s.g;
  vec3 N = normalize(vN); float slope = 1.0 - N.y;
  float n1 = kNoise(vP.xz * 34.0), n2 = kNoise(vP.xz * 150.0), n3 = kNoise(vP.xz * 9.0);
  vec3 dry = mix(vec3(0.66, 0.47, 0.36), vec3(0.80, 0.60, 0.44), n1) * (0.90 + 0.18 * n2);
  vec3 grass = mix(vec3(0.24, 0.58, 0.25), vec3(0.55, 0.82, 0.32), n2 * 0.6 + n3 * 0.4);
  float g = smoothstep(0.30, 0.62, wetv * 1.3 - 0.2 + (n1 - 0.5) * 0.45 + (n3 - 0.5) * 0.3);
  vec3 col = mix(dry, grass, g);
  vec2 fq = vP.xz * 110.0; vec2 fc = floor(fq), ff = fract(fq) - 0.5; float fh = kHash(fc);
  float fl = step(0.78, fh) * smoothstep(0.34, 0.14, length(ff + (vec2(kHash(fc + 3.1), kHash(fc + 7.7)) - 0.5) * 0.4)) * smoothstep(0.55, 0.95, wetv);
  vec3 fcol = fh > 0.93 ? vec3(1.0, 0.45, 0.68) : (fh > 0.86 ? vec3(1.0, 0.88, 0.35) : vec3(1.0, 0.97, 1.0));
  col = mix(col, fcol, fl);
  // stone: canal walls and beds, lake quay
  float stone = max(smoothstep(0.10, 0.30, slope), smoothstep(0.104, 0.090, vP.y));
  float bricks = smoothstep(0.42, 0.5, abs(fract(vP.y * 130.0) - 0.5)) + smoothstep(0.44, 0.5, abs(fract((vP.x + vP.z) * 55.0 + floor(vP.y * 130.0) * 0.5) - 0.5)) * 0.6;
  vec3 st = mix(vec3(0.42, 0.40, 0.56), vec3(0.60, 0.56, 0.70), kNoise(vP.xz * 70.0)) * (1.0 - 0.18 * clamp(bricks, 0.0, 1.0) * smoothstep(0.15, 0.4, slope));
  st = mix(st, vec3(0.30, 0.42, 0.55), smoothstep(0.090, 0.05, vP.y) * 0.6);
  float quay = smoothstep(${(RL + 0.075).toFixed(3)}, ${(RL + 0.055).toFixed(3)}, r) * smoothstep(${(RL - 0.01).toFixed(3)}, ${(RL + 0.012).toFixed(3)}, r);
  float tiles = smoothstep(0.40, 0.5, abs(fract(atan(vP.z, vP.x) * 12.0) - 0.5)) + smoothstep(0.40, 0.5, abs(fract(r * 60.0) - 0.5));
  col = mix(col, mix(vec3(0.84, 0.72, 0.68), vec3(0.62, 0.52, 0.58), clamp(tiles, 0.0, 1.0) * 0.6), quay * (1.0 - stone));
  col = mix(col, st, stone);
  float rim = smoothstep(0.925, 0.955, r); col = mix(col, vec3(1.0, 0.76, 0.34) * (0.8 + 0.3 * sin(atan(vP.z, vP.x) * 48.0)), rim);
  col *= mix(1.0, 0.60, smoothstep(0.0, 0.012, depth));
  col *= mix(1.0, 0.86, smoothstep(0.3, 1.0, wetv) * (1.0 - g) * (1.0 - stone));
  gl_FragColor = vec4(kLight(col, N), 1.0);
}`,
    });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; group.add(mesh);
  }

  // ---------------------------------------------------------------- water mesh
  {
    const pos = new Float32Array(NN * 3), uv = new Float32Array(NN * 2), idx = new Uint32Array((N - 1) * (N - 1) * 6);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = j * N + i; pos[q * 3] = xc[i]; pos[q * 3 + 2] = xc[j]; uv[q * 2] = (i + 0.5) / N; uv[q * 2 + 1] = (j + 0.5) / N; }
    let o = 0;
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, c = a + N; if (!mask[a] && !mask[c + 1]) continue; idx[o++] = a; idx[o++] = c; idx[o++] = a + 1; idx[o++] = a + 1; idx[o++] = c; idx[o++] = c + 1; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx.subarray(0, o), 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: KU, transparent: true, depthWrite: false,
      vertexShader: `uniform sampler2D tSim; varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vec4 s = texture2D(tSim, uv); vec3 p = position; p.y = s.r + 0.0006; vP = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: /* glsl */`varying vec2 vUv; varying vec3 vP; uniform sampler2D tSim; uniform vec3 uCam; uniform vec3 uSkyHi; ${LIGHT_GLSL}
void main(){
  vec4 s = texture2D(tSim, vUv); float depth = s.g; if (depth < 0.0010) discard;
  const float T = ${(1 / N).toFixed(7)};
  vec4 a = texture2D(tSim, vUv + vec2(T, 0.0)), b2 = texture2D(tSim, vUv - vec2(T, 0.0)), c = texture2D(tSim, vUv + vec2(0.0, T)), e = texture2D(tSim, vUv - vec2(0.0, T));
  float hx = (a.g > 0.001 ? a.r : s.r) - (b2.g > 0.001 ? b2.r : s.r), hz = (c.g > 0.001 ? c.r : s.r) - (e.g > 0.001 ? e.r : s.r);
  vec3 N = normalize(vec3(-hx, ${(2 * L).toFixed(6)}, -hz));
  vec2 rp = vP.xz * 46.0; float tt = uTime;
  N.xz += (vec2(kNoise(rp + tt * vec2(0.9, 0.5)), kNoise(rp * 1.3 - tt * vec2(0.4, 0.8))) - 0.5) * 0.16 + (vec2(kNoise(rp * 3.1 + tt), kNoise(rp * 2.7 - tt)) - 0.5) * 0.07;
  N = normalize(N);
  vec3 V = normalize(uCam - vP);
  float F = min(0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0), 0.40);
  vec3 Rr = reflect(-V, N);
  vec3 sky = mix(vec3(0.10, 0.18, 0.50), uSkyHi, smoothstep(0.0, 0.8, Rr.y));
  float sd = max(dot(Rr, uSun), 0.0);
  float spec = pow(sd, 220.0) * 9.0 + pow(sd, 20.0) * 0.30;
  vec3 body = mix(vec3(0.06, 0.70, 0.76), vec3(0.01, 0.22, 0.62), smoothstep(0.0, 0.075, depth)) * (0.75 + 0.55 * max(dot(N, uSun), 0.0));
  float ca = kNoise(vP.xz * 80.0 + N.xz * 6.0 + tt * 0.6); body += vec3(0.5, 0.9, 0.9) * smoothstep(0.62, 0.9, ca) * 0.20 * smoothstep(0.05, 0.0, depth);
  body += vec3(1.0, 0.55, 0.25) * uGlow * 0.22;
  vec3 col = mix(body, sky, F) + uSunCol * spec;
  float fm = smoothstep(0.25, 1.0, s.b) * (0.5 + 0.5 * kNoise(vP.xz * 120.0 + tt));
  col = mix(col, vec3(0.92, 0.97, 1.0) * 0.95, fm * 0.85);
  float al = max(smoothstep(0.0010, 0.007, depth) * mix(0.82, 1.0, F), fm);
  gl_FragColor = vec4(col, al);
}`,
    });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 5; group.add(mesh);
    mesh.onBeforeRender = (r, sc, cam) => { KU.uCam.value.setFromMatrixPosition(cam.matrixWorld); group.worldToLocal(KU.uCam.value); };
  }

  // ---------------------------------------------------------------- instanced "object" material
  const objMat = new THREE.ShaderMaterial({
    uniforms: KU,
    vertexShader: /* glsl */`attribute vec3 acol; attribute vec2 aux; attribute vec4 iData; varying vec3 vC; varying vec3 vN; varying float vEm; varying float vLit; varying vec3 vP;
void main(){ vec4 p = instanceMatrix * vec4(position, 1.0); vN = normalize(mat3(instanceMatrix) * normal);
  vC = mix(acol, acol * iData.rgb, aux.x) * mix(0.58, 1.0, smoothstep(0.0, 0.03, position.y)); vEm = aux.y; vLit = iData.a; vP = p.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * p; }`,
    fragmentShader: /* glsl */`varying vec3 vC; varying vec3 vN; varying float vEm; varying float vLit; varying vec3 vP; ${LIGHT_GLSL}
void main(){ vec3 N = normalize(vN); vec3 c = kLight(vC, N);
  float fl = 0.82 + 0.18 * sin(uTime * 6.0 + vP.x * 190.0 + vP.z * 130.0);
  c = mix(c, mix(vC * 0.22, vec3(1.0, 0.70, 0.30) * 3.4 * fl, vLit), vEm);
  gl_FragColor = vec4(c, 1.0); }`,
  });
  function instanced(geo, count) {
    const m = new THREE.InstancedMesh(geo, objMat, count); m.frustumCulled = false;
    const data = new THREE.InstancedBufferAttribute(new Float32Array(count * 4).fill(1), 4); geo.setAttribute('iData', data);
    m.userData.data = data; group.add(m); return m;
  }
  const dummy = new THREE.Object3D();
  const setInst = (m, i, x, y, z, ry, sx, sy, sz) => { dummy.position.set(x, y, z); dummy.rotation.set(0, ry, 0); dummy.scale.set(sx, sy === undefined ? sx : sy, sz === undefined ? sx : sz); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); };

  // ---------------------------------------------------------------- sites
  const gates = [], bridges = [], wheels = [];
  for (let k = 0; k < 6; k++) {
    const a = A0 + k * Math.PI / 3, a2 = a + Math.PI / 6;
    gates.push({ x: Math.cos(a) * (RL + 0.032), z: Math.sin(a) * (RL + 0.032), a });
    bridges.push({ x: Math.cos(a) * 0.45, z: Math.sin(a) * 0.45, ry: -a + Math.PI / 2, t: 0, built: 0, anim: 0 });
    const a3 = a2 + 0.26; bridges.push({ x: Math.cos(a3) * R1, z: Math.sin(a3) * R1, ry: -a3, t: 0, built: 0, anim: 0 });
    wheels.push({ x: Math.cos(a2) * 0.735, z: Math.sin(a2) * 0.735, a: a2, t: 0, built: 0, anim: 0, ang: R() * 6, w: 0 });
  }

  // houses
  const houseGeo = merge([
    { g: box(0.052, 0.040, 0.046), m: M(0, 0.020, 0), c: [0.92, 0.80, 0.70] },
    { g: new THREE.ConeGeometry(0.046, 0.034, 4), m: M(0, 0.057, 0, 1, 1, 0.9, Math.PI / 4), c: [1, 1, 1], tint: 1 },
    { g: box(0.010, 0.022, 0.010), m: M(0.014, 0.066, -0.006), c: [0.75, 0.62, 0.62] },
    { g: box(0.011, 0.020, 0.004), m: M(0, 0.010, 0.0235), c: [0.50, 0.30, 0.22] },
    { g: box(0.010, 0.011, 0.004), m: M(-0.015, 0.025, 0.0235), c: [1, 0.85, 0.5], em: 1 },
    { g: box(0.010, 0.011, 0.004), m: M(0.015, 0.025, 0.0235), c: [1, 0.85, 0.5], em: 1 },
    { g: box(0.004, 0.011, 0.010), m: M(0.0265, 0.024, 0), c: [1, 0.85, 0.5], em: 1 },
    { g: box(0.004, 0.011, 0.010), m: M(-0.0265, 0.024, 0), c: [1, 0.85, 0.5], em: 1 },
    { g: box(0.010, 0.011, 0.004), m: M(0, 0.026, -0.0235), c: [1, 0.85, 0.5], em: 1 },
  ]);
  const housePos = [];
  const roofCols = [[0.92, 0.25, 0.38], [0.40, 0.34, 0.85], [0.98, 0.50, 0.20], [0.22, 0.56, 0.82], [0.80, 0.30, 0.70], [0.95, 0.70, 0.22]];
  function tryHouse(x, z, face, district, force) {
    const r = Math.hypot(x, z); const [dc] = canalInfo(x, z);
    if (!force && (dc < WC + WW + 0.034 || r < RL + 0.085 || r > 0.915 || Math.hypot(x - CX, z - CZ) < 0.14)) return;
    for (const h of housePos) if (Math.hypot(h.x - x, h.z - z) < 0.068) return;
    for (const s of bridges) if (Math.hypot(s.x - x, s.z - z) < 0.085) return;
    housePos.push({ x, z, ry: face, district, s: 0.68 + R() * 0.34, sy: 0.9 + R() * 0.7, lit: 0, base: R() < 0.3 ? 0.9 : 0.0, col: roofCols[(R() * 6) | 0] });
  }
  for (let k = 0; k < 6; k++) {
    const a = A0 + k * Math.PI / 3, a2 = a + Math.PI / 6;
    for (const sd of [1, -1]) {
      for (let r = 0.37; r < 0.56; r += 0.072) { const off = 0.088 + R() * 0.012; tryHouse(Math.cos(a) * r - Math.sin(a) * off * sd, Math.sin(a) * r + Math.cos(a) * off * sd, -a + (sd > 0 ? Math.PI : 0) + Math.PI / 2 + Math.PI / 2, k); }
      for (let r = 0.68; r < 0.80; r += 0.075) { const off = 0.088 + R() * 0.012; tryHouse(Math.cos(a2) * r - Math.sin(a2) * off * sd, Math.sin(a2) * r + Math.cos(a2) * off * sd, -a2 + (sd > 0 ? Math.PI : 0) + Math.PI, 7 + k); }
    }
    for (let u = 0.12; u < 0.95; u += 0.135) { const an = a + u * Math.PI / 3; for (const rr of [R1 + 0.092, R1 - 0.09, R2 - 0.088]) { const kk = rr > 0.7 ? 7 + ((k + (u > 0.5 ? 0 : 5)) % 6) : (u > 0.5 ? (k + 1) % 6 : k); tryHouse(Math.cos(an) * rr, Math.sin(an) * rr, -an + (rr > R1 && rr < 0.75 ? -Math.PI / 2 : Math.PI / 2), kk); } }
  }
  const houses = instanced(houseGeo, housePos.length);
  housePos.forEach((h, i) => { setInst(houses, i, h.x, terrainH(h.x, h.z) - 0.004, h.z, h.ry, h.s, h.s * h.sy, h.s); houses.userData.data.setXYZW(i, h.col[0], h.col[1], h.col[2], h.base); });

  // castle (one instance) on its hill
  {
    const st = [0.80, 0.74, 0.86], rf = [0.50, 0.30, 0.80], parts = [];
    const cyl = (r, h, seg = 10) => new THREE.CylinderGeometry(r, r * 1.08, h, seg);
    parts.push({ g: cyl(0.046, 0.13), m: M(0, 0.065, 0), c: st }, { g: new THREE.ConeGeometry(0.056, 0.085, 10), m: M(0, 0.172, 0), c: rf });
    parts.push({ g: new THREE.SphereGeometry(0.008, 8, 6), m: M(0, 0.218, 0), c: [1, 0.8, 0.3], em: 1 });
    for (let k = 0; k < 4; k++) {
      const an = k * Math.PI / 2 + Math.PI / 4, x = Math.cos(an) * 0.075, z = Math.sin(an) * 0.075;
      parts.push({ g: cyl(0.021, 0.10, 8), m: M(x, 0.05, z), c: st }, { g: new THREE.ConeGeometry(0.028, 0.055, 8), m: M(x, 0.127, z), c: k % 2 ? [0.95, 0.5, 0.65] : rf });
      parts.push({ g: box(0.008, 0.014, 0.008), m: M(x * 1.24, 0.07, z * 1.24, 1, 1, 1, -an), c: [1, 0.85, 0.5], em: 1 });
      const an2 = an + Math.PI / 4; parts.push({ g: box(0.105, 0.05, 0.012), m: M(Math.cos(an2) * 0.053, 0.025, Math.sin(an2) * 0.053, 1, 1, 1, -an2 + Math.PI / 2), c: st });
      parts.push({ g: box(0.009, 0.016, 0.006), m: M(Math.cos(an2) * 0.047, 0.085, Math.sin(an2) * 0.047, 1, 1, 1, -an2 + Math.PI / 2), c: [1, 0.85, 0.5], em: 1 });
      parts.push({ g: box(0.009, 0.016, 0.006), m: M(Math.cos(an2) * 0.047, 0.115, Math.sin(an2) * 0.047, 1, 1, 1, -an2 + Math.PI / 2), c: [1, 0.85, 0.5], em: 1 });
    }
    const castle = instanced(merge(parts), 1);
    setInst(castle, 0, CX, terrainH(CX, CZ) - 0.012, CZ, 0.4, 1.25); castle.userData.data.setXYZW(0, 1, 1, 1, 1);
  }

  // trees (grow with the wetness under them)
  const treeGeo = merge([
    { g: new THREE.CylinderGeometry(0.004, 0.006, 0.02, 5), m: M(0, 0.01, 0), c: [0.45, 0.30, 0.22] },
    { g: new THREE.IcosahedronGeometry(0.022, 1), m: M(0, 0.036, 0, 1, 1.15, 1), c: [1, 1, 1], tint: 1 },
    { g: new THREE.IcosahedronGeometry(0.015, 1), m: M(0.008, 0.056, 0.004), c: [1.08, 1.08, 1.0], tint: 1 },
  ]);
  const treePos = [];
  for (let t = 0; t < 900 && treePos.length < 170; t++) {
    const an = R() * 6.283, r = 0.30 + R() * 0.62, x = Math.cos(an) * r, z = Math.sin(an) * r; const [dc] = canalInfo(x, z);
    if (dc < WC + WW + 0.018 || r < RL + 0.08 || r > 0.92 || Math.hypot(x - CX, z - CZ) < 0.13) continue;
    let ok = true; for (const h of housePos) if (Math.hypot(h.x - x, h.z - z) < 0.045) { ok = false; break; }
    for (const s of bridges) if (Math.hypot(s.x - x, s.z - z) < 0.075) { ok = false; break; }
    if (!ok) continue;
    const blossom = R() < 0.22;
    treePos.push({ x, z, y: terrainH(x, z) - 0.002, q: cellAt(x, z), s: 0.62 + R() * 0.5, ry: R() * 6, g: 0.0, col: blossom ? [1.0, 0.62, 0.78] : [0.25 + R() * 0.2, 0.62 + R() * 0.2, 0.25 + R() * 0.1] });
  }
  const trees = instanced(treeGeo, treePos.length);
  treePos.forEach((t, i) => { trees.userData.data.setXYZW(i, t.col[0], t.col[1], t.col[2], 0); setInst(trees, i, t.x, t.y, t.z, t.ry, t.s * 0.3); });

  // sluice gates: frame (static) + plate that lifts as the sill opens for good
  const gateFrame = instanced(merge([
    { g: box(0.012, 0.085, 0.014), m: M(-0.052, 0.0425, 0), c: [0.72, 0.56, 0.42] }, { g: box(0.012, 0.085, 0.014), m: M(0.052, 0.0425, 0), c: [0.72, 0.56, 0.42] },
    { g: box(0.125, 0.012, 0.018), m: M(0, 0.089, 0), c: [0.80, 0.62, 0.46] }, { g: new THREE.SphereGeometry(0.008, 8, 6), m: M(0, 0.103, 0), c: [1, 0.8, 0.3], em: 1 },
  ]), 6);
  const gatePlate = instanced(merge([{ g: box(0.092, 0.046, 0.006), m: M(0, 0.023, 0), c: [0.55, 0.40, 0.32] }, { g: box(0.092, 0.006, 0.008), m: M(0, 0.030, 0), c: [0.9, 0.72, 0.35] }]), 6);
  gates.forEach((gt, k) => { setInst(gateFrame, k, gt.x, 0.066, gt.z, -gt.a + Math.PI / 2, 1); });

  // bridges (arched) — appear where water has been delivered
  const bridgeGeo = (() => {
    const parts = [], st = [0.95, 0.90, 0.86], SP = 0.074;
    for (let i = 0; i < 9; i++) { const u = (i - 4) / 4, x = u * SP, y = 0.030 * (1 - u * u); const sl = -2 * 0.030 * u / SP; parts.push({ g: box(SP / 4 * 1.12, 0.008, 0.040), m: M(x, y + 0.002, 0, 1, 1, 1, 0, 0, Math.atan(sl)), c: st }); }
    for (const sz of [-1, 1]) for (let i = 0; i < 9; i += 2) { const u = (i - 4) / 4, x = u * SP, y = 0.030 * (1 - u * u); parts.push({ g: box(0.005, 0.016, 0.005), m: M(x, y + 0.012, sz * 0.018), c: [0.85, 0.74, 0.70] }); }
    for (const sz of [-1, 1]) for (let i = 0; i < 8; i++) { const u = (i - 3.5) / 4, x = u * SP, y = 0.030 * (1 - u * u); parts.push({ g: box(SP / 4, 0.003, 0.004), m: M(x, y + 0.020, sz * 0.018, 1, 1, 1, 0, 0, Math.atan(-2 * 0.030 * u / SP)), c: [0.85, 0.74, 0.70] }); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { parts.push({ g: box(0.004, 0.030, 0.004), m: M(sx * (SP + 0.004), 0.015, sz * 0.021), c: [0.5, 0.42, 0.5] }, { g: new THREE.SphereGeometry(0.006, 8, 6), m: M(sx * (SP + 0.004), 0.034, sz * 0.021), c: [1, 0.85, 0.5], em: 1 }); }
    return merge(parts);
  })();
  const bridgeMesh = instanced(bridgeGeo, bridges.length);
  // waterwheels
  const wheelGeo = (() => {
    const parts = [], wd = [0.70, 0.48, 0.30], RW = 0.040;
    for (const sz of [-1, 1]) parts.push({ g: new THREE.TorusGeometry(RW, 0.0032, 6, 20), m: M(0, 0, sz * 0.012), c: wd });
    for (let k = 0; k < 8; k++) { const an = k * Math.PI / 4; parts.push({ g: box(0.014, 0.003, 0.028), m: M(Math.cos(an) * RW, Math.sin(an) * RW, 0, 1, 1, 1, 0, 0, an), c: [0.90, 0.70, 0.45] }); if (k < 4) parts.push({ g: box(RW * 2, 0.003, 0.003), m: M(0, 0, 0, 1, 1, 1, 0, 0, an), c: wd }); }
    parts.push({ g: new THREE.CylinderGeometry(0.005, 0.005, 0.05, 8), m: M(0, 0, 0, 1, 1, 1, 0, Math.PI / 2), c: [0.5, 0.36, 0.26] });
    return merge(parts);
  })();
  const wheelMesh = instanced(wheelGeo, wheels.length);
  const wheelFrame = instanced(merge([
    { g: box(0.008, 0.075, 0.008), m: M(0, 0.0375, -0.030), c: [0.6, 0.45, 0.35] }, { g: box(0.008, 0.075, 0.008), m: M(0, 0.0375, 0.030), c: [0.6, 0.45, 0.35] },
    { g: new THREE.ConeGeometry(0.012, 0.014, 4), m: M(0, 0.082, -0.030), c: [0.9, 0.5, 0.6] }, { g: new THREE.ConeGeometry(0.012, 0.014, 4), m: M(0, 0.082, 0.030), c: [0.9, 0.5, 0.6] },
  ]), wheels.length);
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), v4 = new THREE.Vector3(), s4 = new THREE.Vector3();
  const pop = (a) => { if (a <= 0) return 0; if (a >= 1) return 1; const s = 1.70158 * 1.4; const t = a - 1; return 1 + (s + 1) * t * t * t + s * t * t; };
  function placeBuilt() {
    bridges.forEach((s, i) => { const e = pop(s.anim); setInst(bridgeMesh, i, s.x, 0.108 - (1 - e) * 0.04, s.z, s.ry, Math.max(e, 0.0001), Math.max(e, 0.0001), Math.max(e, 0.0001)); bridgeMesh.userData.data.setXYZW(i, 1, 1, 1, s.anim >= 1 ? 1 : 0); });
    wheels.forEach((s, i) => {
      const e = Math.max(pop(s.anim), 0.0001);
      e4.set(0, -s.a + Math.PI / 2, s.ang, 'YXZ'); q4.setFromEuler(e4); v4.set(s.x, 0.098, s.z); s4.set(e, e, e); m4.compose(v4, q4, s4); wheelMesh.setMatrixAt(i, m4);
      setInst(wheelFrame, i, s.x, 0.02, s.z, -s.a + Math.PI / 2, e, e, e);
    });
    gates.forEach((gt, k) => { setInst(gatePlate, k, gt.x, 0.066 + 0.042 * sstep(0, 1, gateOpen[k]), gt.z, -gt.a + Math.PI / 2, 1); });
    for (const m of [bridgeMesh, wheelMesh, wheelFrame, gatePlate]) { m.instanceMatrix.needsUpdate = true; } bridgeMesh.userData.data.needsUpdate = true;
  }

  // ---------------------------------------------------------------- flower lanterns
  const NLAN = 560;
  const lan = { x: new Float32Array(NLAN), y: new Float32Array(NLAN), z: new Float32Array(NLAN), vy: new Float32Array(NLAN), mode: new Uint8Array(NLAN), age: new Float32Array(NLAN), life: new Float32Array(NLAN), ph: new Float32Array(NLAN), sz: new Float32Array(NLAN), rise: new Float32Array(NLAN), keep: new Uint8Array(NLAN) };
  const lanGeo = (() => {
    const pos = [], nrm = [], kind = [];
    const tri = (a, b2, c, k) => { const n = new THREE.Vector3().subVectors(b2, a).cross(new THREE.Vector3().subVectors(c, a)).normalize(); for (const p of [a, b2, c]) { pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); } kind.push(...k); };
    for (let k = 0; k < 6; k++) {
      const an = k * Math.PI / 3, dir = new THREE.Vector3(Math.cos(an), 0, Math.sin(an)), sd = new THREE.Vector3(-Math.sin(an), 0, Math.cos(an));
      const base = dir.clone().multiplyScalar(0.12), tip = dir.clone().multiplyScalar(1.0).setY(0.42), mid = dir.clone().multiplyScalar(0.55).setY(0.10);
      const l = mid.clone().addScaledVector(sd, 0.30).setY(0.20), r = mid.clone().addScaledVector(sd, -0.30).setY(0.20);
      tri(base, l, mid, [0.1, 0.5, 0.4]); tri(base, mid, r, [0.1, 0.4, 0.5]); tri(l, tip, mid, [0.5, 1.0, 0.4]); tri(mid, tip, r, [0.4, 1.0, 0.5]);
    }
    const sp = new THREE.IcosahedronGeometry(0.2, 0).toNonIndexed(); const pa = sp.attributes.position, na = sp.attributes.normal;
    for (let i = 0; i < pa.count; i++) { pos.push(pa.getX(i), pa.getY(i) + 0.2, pa.getZ(i)); nrm.push(na.getX(i), na.getY(i), na.getZ(i)); kind.push(2.0); }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1));
    return g;
  })();
  const lanA = new THREE.InstancedBufferAttribute(new Float32Array(NLAN * 4), 4), lanB = new THREE.InstancedBufferAttribute(new Float32Array(NLAN * 4), 4);
  lanA.setUsage(THREE.DynamicDrawUsage); lanB.setUsage(THREE.DynamicDrawUsage);
  lanGeo.setAttribute('iA', lanA); lanGeo.setAttribute('iB', lanB); lanGeo.instanceCount = NLAN;
  const lanMesh = new THREE.Mesh(lanGeo, new THREE.ShaderMaterial({
    uniforms: KU, side: THREE.DoubleSide,
    vertexShader: /* glsl */`attribute float kind; attribute vec4 iA; attribute vec4 iB; varying float vK; varying vec3 vCol; varying float vF; uniform float uTime;
void main(){ float s = iA.w; float c = cos(iB.w), sn = sin(iB.w); vec3 p = position; float open = iB.a;
  p.xz = mat2(c, -sn, sn, c) * p.xz; vec3 w = p * s + iA.xyz; vK = kind; vCol = iB.rgb; vF = 0.85 + 0.15 * sin(uTime * 5.0 + iB.w * 7.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(w, 1.0); if (s < 0.0005) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: /* glsl */`varying float vK; varying vec3 vCol; varying float vF;
void main(){ vec3 c = vK > 1.5 ? vec3(1.0, 0.80, 0.42) * 3.0 : vCol * vCol * mix(0.45, 1.55, vK * vK); gl_FragColor = vec4(c * vF, 1.0); }`,
  }));
  lanMesh.frustumCulled = false; group.add(lanMesh);
  const lanCols = [[1.0, 0.45, 0.62], [1.0, 0.72, 0.30], [0.85, 0.55, 1.0], [1.0, 0.90, 0.55], [0.55, 0.85, 1.0], [1.0, 0.60, 0.45]];
  let lanCursor = 0, lanAlive = 0;
  function spawnLantern(x, z, delay, rise, keep, y0) {
    for (let t = 0; t < NLAN; t++) {
      const i = (lanCursor + t) % NLAN; if (lan.mode[i]) continue; lanCursor = i + 1;
      lan.x[i] = x; lan.z[i] = z; lan.y[i] = y0 === undefined ? -1 : y0; lan.mode[i] = 1; lan.age[i] = -delay; lan.life[i] = 16 + R() * 22; lan.ph[i] = R() * 6.283; lan.sz[i] = 0.016 + R() * 0.010; lan.rise[i] = rise ? 2.5 + R() * 9 : 1e9; lan.keep[i] = keep ? 1 : 0; lan.vy[i] = 0;
      const c = lanCols[(R() * lanCols.length) | 0]; lanB.setXYZW(i, c[0], c[1], c[2], lan.ph[i]); return i;
    }
    return -1;
  }
  function randomWetCell() { for (let t = 0; t < 60; t++) { const q = (Math.random() * NN) | 0; if (mask[q] && d[q] > 0.012) return q; } return -1; }
  function updateLanterns(dt, t) {
    let alive = 0, glow = 0; const a = lanA.array;
    for (let i = 0; i < NLAN; i++) {
      if (!lan.mode[i]) { a[i * 4 + 3] = 0; continue; }
      lan.age[i] += dt; const age = lan.age[i]; if (age < 0) { a[i * 4 + 3] = 0; continue; }
      alive++;
      let x = lan.x[i], z = lan.z[i]; const q = cellAt(x, z);
      let fade = Math.min(age * 1.6, 1);
      if (lan.mode[i] === 1) {
        const dq = d[q];
        if (dq > 0.004) {
          const dd = L * Math.max(dq, 0.012) * 2;
          let vx = (fR[q - 1] - fL[q] + fR[q] - fL[q + 1]) / dd, vz = (fB[q - N] - fT[q] + fB[q] - fT[q + N]) / dd;
          const sp = Math.hypot(vx, vz); if (sp > 0.5) { vx *= 0.5 / sp; vz *= 0.5 / sp; }
          vx += Math.sin(t * 0.7 + lan.ph[i]) * 0.006; vz += Math.cos(t * 0.6 + lan.ph[i] * 1.7) * 0.006;
          const nx = x + vx * dt, nz = z + vz * dt;
          if (d[cellAt(nx, z)] > 0.004) x = nx; if (d[cellAt(x, nz)] > 0.004) z = nz;
          lan.x[i] = x; lan.z[i] = z;
        }
        const ty = b[q] + dq + 0.004 + Math.sin(t * 2.0 + lan.ph[i]) * 0.0015;
        lan.y[i] = lan.y[i] < 0 ? ty : lan.y[i] + (ty - lan.y[i]) * Math.min(dt * 10, 1);
        if (age > lan.rise[i]) { lan.mode[i] = 2; lan.vy[i] = 0.02; }
        else if (!lan.keep[i] && age > lan.life[i]) { fade = 1 - (age - lan.life[i]) / 2; if (fade <= 0) { lan.mode[i] = 0; a[i * 4 + 3] = 0; continue; } }
      } else {
        lan.vy[i] = Math.min(lan.vy[i] + dt * 0.05, 0.11 + 0.05 * Math.sin(lan.ph[i] * 3.0));
        lan.y[i] += lan.vy[i] * dt; lan.x[i] += Math.sin(t * 0.5 + lan.ph[i]) * 0.012 * dt - x * 0.05 * dt; lan.z[i] += Math.cos(t * 0.4 + lan.ph[i] * 2.0) * 0.012 * dt - z * 0.05 * dt;
        const top = 1.25 + 0.5 * Math.sin(lan.ph[i] * 5.0);
        if (lan.y[i] > top) { fade = 1 - (lan.y[i] - top) / 0.25; if (fade <= 0) { lan.mode[i] = 0; a[i * 4 + 3] = 0; continue; } }
      }
      a[i * 4] = lan.x[i]; a[i * 4 + 1] = lan.y[i]; a[i * 4 + 2] = lan.z[i]; a[i * 4 + 3] = lan.sz[i] * pop(Math.min(age * 1.5, 1)) * Math.max(fade, 0);
      glow += fade;
    }
    lanA.needsUpdate = true; lanB.needsUpdate = true; lanAlive = alive;
    return glow;
  }

  // ---------------------------------------------------------------- droplets (splashes)
  const NDR = 260, dr = { p: new Float32Array(NDR * 3), v: new Float32Array(NDR * 3), life: new Float32Array(NDR), s: new Float32Array(NDR) };
  const drGeo = new THREE.InstancedBufferGeometry(); { const s = new THREE.IcosahedronGeometry(1, 1); drGeo.setAttribute('position', s.attributes.position); drGeo.setAttribute('normal', s.attributes.normal); if (s.index) drGeo.setIndex(s.index); }
  const drA = new THREE.InstancedBufferAttribute(new Float32Array(NDR * 4), 4); drA.setUsage(THREE.DynamicDrawUsage); drGeo.setAttribute('iA', drA); drGeo.instanceCount = NDR;
  const drMesh = new THREE.Mesh(drGeo, new THREE.ShaderMaterial({
    uniforms: KU,
    vertexShader: `attribute vec4 iA; varying vec3 vN; void main(){ vN = normal; vec3 w = position * iA.w + iA.xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(w, 1.0); if (iA.w < 0.0001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `varying vec3 vN; uniform vec3 uSun; uniform vec3 uSkyHi; void main(){ vec3 N = normalize(vN); float k = max(dot(N, uSun), 0.0); gl_FragColor = vec4(mix(vec3(0.20, 0.55, 0.80), vec3(0.85, 0.97, 1.0), 0.25 + 0.75 * k) * (0.7 + 1.6 * pow(k, 6.0)) + uSkyHi * 0.10, 1.0); }`,
  }));
  drMesh.frustumCulled = false; group.add(drMesh);
  let drCursor = 0;
  function spawnDrop(x, y, z, vx, vy, vz, s) { const i = drCursor; drCursor = (drCursor + 1) % NDR; dr.p[i * 3] = x; dr.p[i * 3 + 1] = y; dr.p[i * 3 + 2] = z; dr.v[i * 3] = vx; dr.v[i * 3 + 1] = vy; dr.v[i * 3 + 2] = vz; dr.life[i] = 1; dr.s[i] = s; }
  function updateDrops(dt) {
    const a = drA.array;
    for (let i = 0; i < NDR; i++) {
      if (dr.life[i] <= 0) { a[i * 4 + 3] = 0; continue; }
      dr.v[i * 3 + 1] -= 1.9 * dt; dr.p[i * 3] += dr.v[i * 3] * dt; dr.p[i * 3 + 1] += dr.v[i * 3 + 1] * dt; dr.p[i * 3 + 2] += dr.v[i * 3 + 2] * dt;
      const q = cellAt(dr.p[i * 3], dr.p[i * 3 + 2]);
      if (dr.v[i * 3 + 1] < 0 && dr.p[i * 3 + 1] < b[q] + d[q]) { dr.life[i] = 0; if (mask[q]) { d[q] += 0.0015; foam[q] = Math.min(1, foam[q] + 0.4); } a[i * 4 + 3] = 0; continue; }
      a[i * 4] = dr.p[i * 3]; a[i * 4 + 1] = dr.p[i * 3 + 1]; a[i * 4 + 2] = dr.p[i * 3 + 2]; a[i * 4 + 3] = dr.s[i];
    }
    drA.needsUpdate = true;
  }

  // ---------------------------------------------------------------- top-down camera (for the gem's inner reflections)
  const topCam = new THREE.OrthographicCamera(-scale, scale, scale, -scale, 0.05 * scale, 3 * scale); topCam.position.set(0, 2, 0); topCam.rotation.set(-Math.PI / 2, 0, 0); group.add(topCam);

  // ---------------------------------------------------------------- public actions
  const state = { progress: 0, glow: 0, t: 0, built: 0, justBuilt: 0, wetFrac: 0, tsunamiT: -100 };
  function addWater(x, z, rad, amt) {
    const ci = Math.floor((x + 1) / L), cj = Math.floor((z + 1) / L), rr = Math.ceil(rad / L);
    for (let j = cj - rr; j <= cj + rr; j++) for (let i = ci - rr; i <= ci + rr; i++) { if (i < 1 || j < 1 || i >= N - 1 || j >= N - 1) continue; const q = j * N + i; if (!mask[q]) continue; const dx = xc[i] - x, dz = xc[j] - z; d[q] += amt * Math.exp(-(dx * dx + dz * dz) / (rad * rad * 0.5)); }
  }
  function splash(x, z, power = 1) {
    const r = Math.hypot(x, z); if (r > 0.93) { x *= 0.93 / r; z *= 0.93 / r; }
    addWater(x, z, 0.05, 0.030 * power);
    const q = cellAt(x, z), y = b[q] + d[q];
    for (let k = 0; k < 16 * power; k++) { const an = Math.random() * 6.283, sp = 0.10 + Math.random() * 0.22; spawnDrop(x, y + 0.01, z, Math.cos(an) * sp, 0.35 + Math.random() * 0.45, Math.sin(an) * sp, 0.003 + Math.random() * 0.004); }
    for (let k = 0; k < 5; k++) { const an = Math.random() * 6.283, rr = 0.02 + Math.random() * 0.05; spawnLantern(x + Math.cos(an) * rr, z + Math.sin(an) * rr, 0.2 + k * 0.12, Math.random() < 0.4, false); }
  }
  function tsunami(power = 1) {
    state.tsunamiT = state.t;
    addWater(0, 0, 0.13, 0.20 * power);
    for (let k = 0; k < 60; k++) { const an = Math.random() * 6.283, sp = 0.15 + Math.random() * 0.35; spawnDrop(Math.cos(an) * 0.05, LAKE + 0.03, Math.sin(an) * 0.05, Math.cos(an) * sp, 0.5 + Math.random() * 0.7, Math.sin(an) * sp, 0.004 + Math.random() * 0.005); }
    const n = Math.round(300 * power);
    for (let k = 0; k < n; k++) {
      let x, z;
      if (k % 5 < 2) { const an = Math.random() * 6.283, r = 0.03 + Math.sqrt(Math.random()) * 0.22; x = Math.cos(an) * r; z = Math.sin(an) * r; }
      else { const q = randomWetCell(); if (q < 0) continue; x = xc[q % N]; z = xc[(q / N) | 0]; }
      spawnLantern(x, z, 0.5 + Math.hypot(x, z) / 0.42 + Math.random() * 1.2, Math.random() < 0.42, Math.random() < 0.12);
    }
  }

  // ---------------------------------------------------------------- update
  let wetTick = 0, frame = 0, buildCool = 1.5;
  function update(dt, t, gx, gz) {
    state.t = t; KU.uTime.value = t; frame++;
    const sx = -Math.max(-0.30, Math.min(0.30, gx)), sz = -Math.max(-0.30, Math.min(0.30, gz));
    const sub = 2, h = Math.min(dt, 1 / 30) / sub;
    for (let s = 0; s < sub; s++) { simStep(h, sx, sz); sources(h); }
    wetTick += dt; if (wetTick > 0.12) { spreadWet(wetTick); wetTick = 0; }
    // gates wear open where water keeps pouring over them (permanent)
    let changed = false, built = 0;
    for (let k = 0; k < 6; k++) {
      if (gateOpen[k] < 1) { let over = 0; for (const q of sillCells[k]) if (d[q] > 0.003 && bOpen[q] < 0.09) over++; if (over >= 2) { gateOpen[k] = Math.min(1, gateOpen[k] + dt * 0.22); applyGate(k); changed = true; } }
      built += gateOpen[k];
    }
    state.justBuilt = 0;
    buildCool -= dt;
    for (const s of bridges) { if (!s.built) { if (d[cellAt(s.x, s.z)] > 0.010) { s.t += dt; if (s.t > 2.2 && buildCool <= 0) { s.built = 1; buildCool = 4.0; state.justBuilt++; burst(s.x, s.z); } } } else if (s.anim < 1) { s.anim = Math.min(1, s.anim + dt / 1.1); changed = true; } built += s.built; }
    for (const s of wheels) {
      const q = cellAt(s.x, s.z);
      if (!s.built) { if (d[q] > 0.010) { s.t += dt; if (s.t > 2.2 && buildCool <= 0) { s.built = 1; buildCool = 4.0; state.justBuilt++; burst(s.x, s.z); } } } else if (s.anim < 1) s.anim = Math.min(1, s.anim + dt / 1.1);
      built += s.built;
      if (s.built) { const ca = Math.cos(s.a), sa = Math.sin(s.a), dd = L * Math.max(d[q], 0.012) * 2; const vx = (fR[q - 1] - fL[q] + fR[q] - fL[q + 1]) / dd, vz = (fB[q - N] - fT[q] + fB[q] - fT[q + N]) / dd; const flow = vx * ca + vz * sa; s.w += ((0.9 + flow * 30) * (d[q] > 0.004 ? 1 : 0.1) - s.w) * Math.min(dt * 2, 1); s.ang -= s.w * dt; changed = true; }
    }
    state.built = built; state.progress = built / 24;
    if (changed || frame < 3) placeBuilt();
    // houses light up as their canal comes alive; trees grow on wet ground
    if (frame % 6 === 0) {
      const hd = houses.userData.data;
      housePos.forEach((hs, i) => { const k = hs.district; const on = k < 6 ? bridges[k * 2].built : wheels[k - 7].built; const tg = Math.max(hs.base, on ? 1 : 0); if (hs.lit !== tg) { hs.lit += Math.sign(tg - hs.lit) * Math.min(Math.abs(tg - hs.lit), 0.08); hd.setW(i, hs.lit); hd.needsUpdate = true; } });
      let ws = 0;
      treePos.forEach((tr, i) => { const w = wet[tr.q]; ws += w; const tg = 0.30 + 0.70 * sstep(0.2, 0.9, w); if (Math.abs(tg - tr.g) > 0.004 || frame < 8) { tr.g += (tg - tr.g) * 0.12; const sw = 1 + 0.03 * Math.sin(t * 1.3 + i); setInst(trees, i, tr.x, tr.y, tr.z, tr.ry, tr.s * tr.g * sw, tr.s * tr.g, tr.s * tr.g * sw); trees.instanceMatrix.needsUpdate = true; } });
      state.wetFrac = ws / treePos.length;
    }
    // droplets thrown up by fast rising water (wave fronts)
    for (let k = 0; k < events.length; k += 2) { const q = events[k], st = Math.min(events[k + 1] * 220, 1.2); const x = xc[q % N], z = xc[(q / N) | 0]; spawnDrop(x + (Math.random() - 0.5) * L, b[q] + d[q], z + (Math.random() - 0.5) * L, (Math.random() - 0.5) * 0.25, 0.18 + st * 0.5 * Math.random(), (Math.random() - 0.5) * 0.25, 0.0025 + Math.random() * 0.0035); }
    events.length = 0;
    updateDrops(dt);
    // a base population of floating lanterns that grows with the kingdom
    const want = 10 + Math.round(70 * state.progress);
    if (lanAlive < want && frame % 20 === 0) { const q = randomWetCell(); if (q >= 0) spawnLantern(xc[q % N], xc[(q / N) | 0], 0, Math.random() < 0.25, true); }
    const glow = updateLanterns(dt, t);
    state.glow += (Math.min(glow / 220, 1) - state.glow) * Math.min(dt * 2, 1); KU.uGlow.value = state.glow;
    uploadTex();
  }
  function burst(x, z) { const q = cellAt(x, z), y = b[q] + d[q] + 0.02; for (let k = 0; k < 10; k++) { const an = Math.random() * 6.283; spawnDrop(x, y, z, Math.cos(an) * 0.12, 0.3 + Math.random() * 0.3, Math.sin(an) * 0.12, 0.0035); } for (let k = 0; k < 8; k++) { const an = Math.random() * 6.283; spawnLantern(x + Math.cos(an) * 0.05, z + Math.sin(an) * 0.05, k * 0.1, true, false, 0.13); } }

  // initial state: one gate already open, a little water on its way, some lanterns on the lake
  gateOpen[0] = 1; applyGate(0);
  for (let s = 0; s < 170; s++) { simStep(1 / 120, 0, 0); sources(1 / 120); }
  for (let k = 0; k < 14; k++) { const an = R() * 6.283, r = 0.04 + R() * 0.18; spawnLantern(Math.cos(an) * r, Math.sin(an) * r, 0, false, true); }
  placeBuilt(); uploadTex();
  houses.instanceMatrix.needsUpdate = true;

  return { group, uniforms: KU, state, update, tsunami, splash, topCam, gateOpen, bridges, wheels, heightAt: (x, z) => { const q = cellAt(x, z); return b[q] + d[q]; }, terrainH, lakeLevel: LAKE };
}

// 遠景の立体モデル: 小舟・船乗り・アザラシ・岩・港町。光柱/月/霧を受ける共通マテリアル。
import * as THREE from '../lib/three.module.js';
import { L } from './shared.js';
import { GLSL_WORLD, worldUniforms } from './world.js';
import { Builder, lin } from './geo.js';
import { rng } from './noise.js';

export function objMaterial(opts = {}) {
  return new THREE.ShaderMaterial({
    side: opts.side ?? THREE.DoubleSide,
    uniforms: worldUniforms({ uLitFrac: { value: opts.lit ?? 0 }, uEmitGain: { value: opts.gain ?? 6 }, uFlutter: { value: opts.flutter ?? 0 }, uWetY: { value: opts.wetY ?? -1000 }, uFur: { value: opts.fur ?? 0 } }),
    vertexShader: GLSL_WORLD + /* glsl */`
      in vec4 aC; in float aF; uniform float uFlutter;
      out vec3 vW; out vec3 vN; out vec4 vC; out vec3 vL;
      void main(){
        vec3 p = position;
        p.x += sin(uTime * 7.0 + p.y * 2.6 + p.z * 3.1) * aF * uFlutter + sin(uTime * 2.3 + p.z * 1.3) * aF * 0.25;
        vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vC = aC; vL = position;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: GLSL_WORLD + /* glsl */`
      in vec3 vW; in vec3 vN; in vec4 vC; in vec3 vL;
      uniform float uLitFrac; uniform float uEmitGain; uniform float uWetY; uniform float uFur;
      void main(){
        vec3 N = normalize(vN); if(!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vW);
        vec3 alb = vC.rgb;
        float isEm = step(0.0005, vC.a);
        float em = isEm * smoothstep(vC.a - 0.012, vC.a, uLitFrac + 0.0001);
        float wet = smoothstep(uWetY + 1.6, uWetY - 0.1, vW.y);
        alb *= mix(1.0, 0.42, wet);
        float mv = moonVis(vW);
        float bd; float bc = beamCone(vW, bd); vec3 be = BEAM_COL * (bc * beamAtt(bd) * uBeamOn);
        vec3 Lb = normalize(uBeamPos - vW);
        float wrap = mix(0.0, 0.45, uFur);
        vec3 lit = ambientIrr(N) * 1.9 + vec3(0.55, 0.66, 1.0) * uFlash * (0.4 + 0.6 * max(dot(N, uFlashDir), 0.0));
        lit += uMoonCol * mv * sat((dot(N, uMoonDir) + wrap) / (1.0 + wrap));
        lit += be * (0.28 + 0.72 * sat((dot(N, Lb) + wrap) / (1.0 + wrap)));
        lit += pointLights(vW, N);
        vec3 col = alb * lit * (1.0 - em * 0.8);
        vec3 H = normalize(Lb + V), Hm = normalize(uMoonDir + V);
        float gl = 0.18 + wet * 0.6;
        col += (be * pow(max(dot(N, H), 0.0), 36.0) + uMoonCol * mv * pow(max(dot(N, Hm), 0.0), 36.0)) * gl * 0.5;
        // 毛のふち明かり（アザラシの赤ちゃん）
        col += uFur * (be * 0.6 + uMoonCol * mv * 0.5 + ambientIrr(N)) * pow(1.0 - max(dot(N, V), 0.0), 2.5) * 0.5;
        float tw = 0.88 + 0.12 * sin(uTime * (3.0 + fract(vC.a * 37.0) * 5.0) + vC.a * 90.0);
        col += vC.rgb * em * uEmitGain * tw;
        col = applyFog(col, vW);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

const M4 = () => new THREE.Matrix4();
const T = (x, y, z) => M4().makeTranslation(x, y, z);
const TRS = (x, y, z, rx, ry, rz, sx = 1, sy = 1, sz = 1) => M4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));

// ---------- 小舟（+Z が船首、原点は喫水線の中央）
export const BOAT_LEN = 7.4;
export function buildBoat(hull, accent) {
  const B = new Builder(); const Lh = BOAT_LEN, Bh = 2.7;
  const hb = (t) => (t < 0.35 ? 0.80 + 0.20 * Math.sin(t / 0.35 * Math.PI / 2) : Math.pow(Math.max(0, 1 - Math.pow((t - 0.35) / 0.65, 2.2)), 0.62)) * Bh / 2;
  const sheer = (t) => 0.78 + 0.62 * Math.pow(Math.max(0, (t - 0.3) / 0.7), 2) + 0.14 * Math.pow(Math.max(0, (0.3 - t) / 0.3), 2);
  const keel = (t) => -0.6 * (t < 0.12 ? 0.6 + 0.4 * t / 0.12 : (t > 0.85 ? Math.max(0.05, 1 - (t - 0.85) / 0.15 * 0.9) : 1));
  const white = [0.92, 0.92, 0.88, 0], bottom = [0.30, 0.10, 0.08, 0], wood = [0.42, 0.29, 0.17, 0];
  B.grid(lin(27), lin(21), (u, v) => {
    const s = Math.abs(v * 2 - 1), side = v < 0.5 ? -1 : 1;
    const x = side * hb(u) * Math.pow(s, 0.5), y = keel(u) + (sheer(u) - keel(u)) * Math.pow(s, 1.7);
    const c = s > 0.87 ? white : (y < 0.06 ? bottom : (s > 0.74 && s < 0.80 ? accent : hull));
    return { p: [x, y, (u - 0.5) * Lh], c: [...c.slice(0, 3), 0] };
  });
  // 船尾板
  B.grid(lin(21), lin(4), (v, w) => { const s = Math.abs(v * 2 - 1), side = v < 0.5 ? -1 : 1; const x = side * hb(0) * Math.pow(s, 0.5), y = keel(0) + (sheer(0) - keel(0)) * Math.pow(s, 1.7); return { p: [x, y + (sheer(0) - y) * w, -Lh / 2], c: [...hull.slice(0, 3), 0] }; });
  // 甲板
  B.grid(lin(20, 0.01, 0.975), lin(7, -1, 1), (u, v) => ({ p: [hb(u) * 0.95 * v, sheer(u) - 0.17 - 0.05 * v * v, (u - 0.5) * Lh], c: [wood[0] * (0.85 + 0.3 * ((Math.floor(v * 4 + 8) % 2))), wood[1], wood[2], 0] }));
  const dy = 0.62;
  // 小屋
  B.add(new THREE.BoxGeometry(1.35, 1.25, 1.35), T(0, dy + 0.62, -0.95), [0.93, 0.90, 0.82, 0]);
  B.add(new THREE.BoxGeometry(1.6, 0.12, 1.65), T(0, dy + 1.30, -0.95), [...accent.slice(0, 3), 0]);
  const win = [1.0, 0.76, 0.36];
  B.add(new THREE.BoxGeometry(0.42, 0.42, 0.06), T(-0.32, dy + 0.78, -0.26), [...win, 0.55]);
  B.add(new THREE.BoxGeometry(0.42, 0.42, 0.06), T(0.32, dy + 0.78, -0.26), [...win, 0.55]);
  B.add(new THREE.BoxGeometry(0.06, 0.42, 0.5), T(-0.68, dy + 0.78, -0.95), [...win, 0.55]);
  B.add(new THREE.BoxGeometry(0.06, 0.42, 0.5), T(0.68, dy + 0.78, -0.95), [...win, 0.55]);
  // 帆柱・帆桁
  const mz = 0.95;
  B.add(new THREE.CylinderGeometry(0.045, 0.065, 4.6, 8), T(0, dy + 2.3, mz), wood);
  B.add(new THREE.CylinderGeometry(0.04, 0.04, 3.3, 6), TRS(0, dy + 1.12, mz - 1.6, Math.PI / 2, 0, 0), wood);
  // 主帆（三角、ふくらみ、つぎはぎ）
  const tack = [0, dy + 1.2, mz - 0.08], clew = [0, dy + 1.2, mz - 3.15], headP = [0, dy + 4.5, mz - 0.08];
  B.grid(lin(13), lin(13), (u, v) => {
    const a = u * (1 - v);
    const p = [0, 0, 0]; for (let k = 0; k < 3; k++) p[k] = tack[k] + a * (clew[k] - tack[k]) + v * (headP[k] - tack[k]);
    const belly = 0.55 * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 1.15)) * (1 - 0.3 * v);
    p[0] += belly;
    const seam = (Math.floor(u * 5.99) % 2) ? 0.93 : 1.0; const patch = (u > 0.35 && u < 0.6 && v > 0.25 && v < 0.5) ? accent : [0.93 * seam, 0.89 * seam, 0.76 * seam];
    return { p, c: [patch[0], patch[1], patch[2], 0], f: 0.22 * Math.sin(Math.PI * u) * (1 - 0.5 * v) };
  });
  // 前の小さい帆
  const j0 = [0, dy + 4.25, mz + 0.06], j1 = [0, dy + 1.05, Lh / 2 - 0.25], j2 = [0, dy + 1.1, mz + 0.2];
  B.grid(lin(9), lin(9), (u, v) => {
    const a = u * (1 - v);
    const p = [0, 0, 0]; for (let k = 0; k < 3; k++) p[k] = j2[k] + a * (j1[k] - j2[k]) + v * (j0[k] - j2[k]);
    p[0] += 0.34 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
    return { p, c: [0.90, 0.86, 0.74, 0], f: 0.16 * Math.sin(Math.PI * u) };
  });
  // 旗
  B.grid(lin(7), lin(3), (u, v) => ({ p: [0, dy + 4.62 + (v - 0.5) * 0.34 * (1 - u), mz - u * 0.85], c: [...accent.slice(0, 3), 0], f: 0.28 * u }));
  // 船首のランタン
  B.add(new THREE.CylinderGeometry(0.035, 0.035, 1.25, 6), T(0, dy + 1.25, Lh / 2 - 0.75), wood);
  B.add(new THREE.SphereGeometry(0.27, 14, 10), T(0, dy + 2.05, Lh / 2 - 0.75), [1.0, 0.74, 0.32, 0.3]);
  B.add(new THREE.ConeGeometry(0.30, 0.22, 10), T(0, dy + 2.40, Lh / 2 - 0.75), [0.15, 0.12, 0.10, 0]);
  B.add(new THREE.SphereGeometry(0.12, 10, 8), T(0, dy + 4.68, mz), [1.0, 0.8, 0.45, 0.8]);
  return B.build();
}
// 船乗り（黄色い雨がっぱ）。腕は別メッシュで振る
export function buildSailor() {
  const B = new Builder(); const coat = [0.95, 0.72, 0.10, 0], skin = [0.93, 0.72, 0.58, 0];
  B.add(new THREE.CapsuleGeometry(0.28, 0.42, 6, 14), T(0, 0.52, 0), coat);
  B.add(new THREE.SphereGeometry(0.26, 16, 12), T(0, 1.18, 0), skin);
  B.add(new THREE.SphereGeometry(0.28, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), T(0, 1.24, 0), coat);
  B.add(new THREE.CylinderGeometry(0.40, 0.44, 0.04, 16), TRS(0, 1.25, -0.04, -0.12, 0, 0), coat);
  B.add(new THREE.SphereGeometry(0.035, 8, 6), T(-0.09, 1.17, 0.235), [0.05, 0.04, 0.04, 0]);
  B.add(new THREE.SphereGeometry(0.035, 8, 6), T(0.09, 1.17, 0.235), [0.05, 0.04, 0.04, 0]);
  const A = new Builder();
  A.add(new THREE.CapsuleGeometry(0.085, 0.36, 4, 10), T(0, -0.25, 0), coat);
  A.add(new THREE.SphereGeometry(0.095, 10, 8), T(0, -0.50, 0), skin);
  return { body: B.build(), arm: A.build() };
}

// ---------- アザラシ（+Z が頭。scale と色で母と子を作り分ける）
export function buildSeal(pup) {
  const B = new Builder(); const len = 1.0;
  const prof = [[0, 0.03], [0.03, 0.12], [0.09, 0.21], [0.16, 0.245], [0.24, 0.235], [0.32, 0.25], [0.45, 0.31], [0.58, 0.30], [0.72, 0.22], [0.84, 0.13], [0.93, 0.07], [1.0, 0.02]];
  const rad = (t) => { for (let i = 1; i < prof.length; i++) if (t <= prof[i][0]) { const a = prof[i - 1], b = prof[i]; const k = (t - a[0]) / (b[0] - a[0]); const s = k * k * (3 - 2 * k); return a[1] + (b[1] - a[1]) * s; } return 0.02; };
  const lift = (t) => 0.26 * Math.pow(Math.max(0, 1 - t / 0.42), 1.8);
  const rs = rng(pup ? 5 : 9);
  const spots = []; for (let i = 0; i < 26; i++) spots.push([rs() * 6.28, 0.25 + rs() * 0.6, 0.04 + rs() * 0.06]);
  B.grid(lin(29), lin(25), (u, v) => {
    const a = u * Math.PI * 2, r = rad(v) * (pup ? 1.12 : 1.0);
    let x = Math.sin(a) * r, y = Math.cos(a) * r * 0.86; if (y < 0) y *= 0.72;
    const z = (0.5 - v) * len;
    y += r * 0.62 + lift(v);
    let c;
    if (pup) { const g = 0.93 + 0.05 * Math.cos(a); c = [g, g, g * 0.97]; if (v < 0.07) c = [0.62, 0.60, 0.58]; }
    else {
      const top = Math.cos(a) * 0.5 + 0.5; c = [0.36 + 0.2 * (1 - top), 0.37 + 0.2 * (1 - top), 0.40 + 0.2 * (1 - top)];
      for (const s of spots) { const da = Math.atan2(Math.sin(a - s[0]), Math.cos(a - s[0])); const d = Math.hypot(da * r, (v - s[1]) * len); if (d < s[2]) { c = [0.17, 0.17, 0.19]; break; } }
      if (v < 0.06) c = [0.2, 0.2, 0.21];
    }
    return { p: [x, y, z], c: [c[0], c[1], c[2], 0] };
  });
  const hy = rad(0.14) * 0.62 + lift(0.14), hz = (0.5 - 0.14) * len; const black = [0.02, 0.02, 0.025, 0];
  const er = pup ? 0.052 : 0.034;
  for (const sx of [-1, 1]) {
    B.add(new THREE.SphereGeometry(er, 12, 10), T(sx * 0.115, hy + 0.105, hz + 0.115), black);
    B.add(new THREE.SphereGeometry(er * 0.3, 6, 5), T(sx * 0.10, hy + 0.13, hz + 0.155), [1, 1, 1, 0.02]);
    // 前ひれ・尾ひれ（平たい楕円体）
    B.add(new THREE.SphereGeometry(1, 10, 8), TRS(sx * 0.27, 0.06, 0.12, 0, sx * 0.5, sx * -0.35, 0.16, 0.035, 0.09), pup ? [0.86, 0.86, 0.84, 0] : [0.25, 0.25, 0.27, 0]);
    B.add(new THREE.SphereGeometry(1, 10, 8), TRS(sx * 0.07, 0.07, -0.53, 0, sx * 0.45, 0, 0.055, 0.03, 0.13), pup ? [0.84, 0.84, 0.82, 0] : [0.22, 0.22, 0.24, 0]);
  }
  B.add(new THREE.SphereGeometry(pup ? 0.036 : 0.03, 8, 6), T(0, hy + 0.045, hz + 0.245), black);
  return B.build();
}

// ---------- 岩
export function buildRock(r, h, flat, seed) {
  const g = new THREE.IcosahedronGeometry(1, 5); const pos = g.attributes.position; const rs = rng(seed);
  const ph = []; for (let i = 0; i < 9; i++) ph.push([rs() * 6.28, rs() * 6.28, rs() * 6.28, 1.2 + rs() * 3.2]);
  const B = new Builder(); const v = new THREE.Vector3();
  const P = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    let n = 0, am = 0.26; for (const q of ph) { n += Math.sin(v.x * q[3] + q[0]) * Math.sin(v.y * q[3] * 1.3 + q[1]) * Math.sin(v.z * q[3] + q[2]) * am; am *= 0.78; }
    const s = 1 + n; let x = v.x * r * s, y = v.y * s, z = v.z * r * s;
    y = y > 0 ? (flat ? h * (1 - Math.pow(1 - Math.min(1, y * 1.25), 3.0)) + n * 0.35 : h * Math.pow(y, 0.8)) : y * 3.5;
    if (v.y <= 0) { // 水面下は裾を広げる（波の谷でも浮いて見えないように）
      const hl = Math.max(1e-3, Math.hypot(v.x, v.z)), k = Math.min(1, -v.y * 3); const rr = r * s * (1 + 0.55 * k + 0.25 * -v.y);
      x = x + (v.x / hl * rr - x) * k; z = z + (v.z / hl * rr - z) * k;
    }
    P.push(x, y, z);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(g.index);
  geo.computeVertexNormals();
  const c = [], f = [];
  for (let i = 0; i < pos.count; i++) {
    const y = P[i * 3 + 1]; const k = Math.min(1, Math.max(0, y / Math.max(h, 0.5)));
    const m = 0.12 + 0.11 * k + 0.05 * rs(); const algae = Math.exp(-Math.pow((y - 0.5) / 0.55, 2)) * 0.07;
    c.push(m - algae * 0.3, m + algae, m * 1.03 - algae * 0.2, 0); f.push(0);
  }
  geo.setAttribute('aC', new THREE.Float32BufferAttribute(c, 4)); geo.setAttribute('aF', new THREE.Float32BufferAttribute(f, 1));
  return geo;
}

// ---------- 港町（丘・岸壁・突堤・家々・教会・街灯）。世界座標で 1 つにまとめる
export const HARBOR = {
  pierA: [41, -150], pierB: [15, -145.5], quayA: [40, -150], quayB: [82, -144],
  center: [62, -166], entrance: [5, -134],
};
export function terrainH(x, z) {
  const g = (cx, cz, sx, sz, a) => a * Math.exp(-(((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2));
  return g(100, -196, 50, 36, 33) + g(62, -172, 27, 17, 12) + g(132, -158, 34, 30, 20) - 2.6;
}
export function buildHarbor() {
  const B = new Builder(); const SY = L.SEA_Y; const rs = rng(2026);
  // 丘
  B.grid(lin(46), lin(40), (u, v) => {
    const x = 18 + u * 190, z = -262 + v * 135; const h = terrainH(x, z);
    const n = Math.sin(x * 0.21) * Math.sin(z * 0.17) * 0.5 + Math.sin(x * 0.53 + 1) * Math.sin(z * 0.61) * 0.25;
    const y = SY + Math.max(-6, h + n * Math.min(1, Math.max(0, h) * 0.2));
    const k = Math.min(1, Math.max(0, h / 22));
    const c = h < 1.3 ? [0.10, 0.10, 0.11] : [0.075 + 0.05 * k + 0.02 * n, 0.115 + 0.04 * k + 0.03 * n, 0.085];
    return { p: [x, y, z], c: [c[0], c[1], c[2], 0] };
  }, true);
  const stone = [0.30, 0.29, 0.27, 0];
  const box = (x, y, z, sx, sy, sz, ry, c) => B.add(new THREE.BoxGeometry(sx, sy, sz), TRS(x, y, z, 0, ry, 0), c);
  // 岸壁と突堤
  const seg = (a, b, w, top, c) => { const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); box((a[0] + b[0]) / 2, SY + top - 3, (a[1] + b[1]) / 2, w, 6, len, Math.atan2(dx, dz), c); };
  seg(HARBOR.quayA, HARBOR.quayB, 5, 1.7, stone); seg(HARBOR.pierA, HARBOR.pierB, 3.4, 1.5, stone);
  // 突堤の先の小さな標識灯（赤白のしま）
  const [bx, bz] = HARBOR.pierB;
  for (let k = 0; k < 4; k++) B.add(new THREE.CylinderGeometry(0.75 - k * 0.07, 0.82 - k * 0.07, 1.1, 12), T(bx + 1.2, SY + 2.05 + k * 1.1, bz + 0.2), k % 2 ? [0.9, 0.9, 0.86, 0] : [0.75, 0.13, 0.10, 0]);
  B.add(new THREE.SphereGeometry(0.5, 12, 10), T(bx + 1.2, SY + 6.3, bz + 0.2), [0.45, 1.0, 0.55, 0.001]);
  B.add(new THREE.ConeGeometry(0.62, 0.6, 12), T(bx + 1.2, SY + 7.0, bz + 0.2), [0.2, 0.2, 0.22, 0]);
  // 街灯（突堤と岸壁）
  const lamp = (x, z, rank) => { B.add(new THREE.CylinderGeometry(0.06, 0.08, 3.0, 6), T(x, SY + 3.1, z), [0.12, 0.12, 0.13, 0]); B.add(new THREE.SphereGeometry(0.34, 10, 8), T(x, SY + 4.75, z), [1.0, 0.80, 0.45, rank]); };
  for (let k = 0; k < 4; k++) { const t = (k + 0.5) / 4; lamp(HARBOR.pierA[0] + (HARBOR.pierB[0] - HARBOR.pierA[0]) * t, HARBOR.pierA[1] + (HARBOR.pierB[1] - HARBOR.pierA[1]) * t - 1.1, 0.12 + 0.2 * k); }
  for (let k = 0; k < 5; k++) { const t = (k + 0.5) / 5; lamp(HARBOR.quayA[0] + (HARBOR.quayB[0] - HARBOR.quayA[0]) * t, HARBOR.quayA[1] + (HARBOR.quayB[1] - HARBOR.quayA[1]) * t - 1.6, 0.2 + 0.17 * k); }
  // 家
  const walls = [[0.90, 0.88, 0.80], [0.93, 0.80, 0.72], [0.80, 0.86, 0.90], [0.94, 0.88, 0.62], [0.86, 0.72, 0.70], [0.78, 0.84, 0.72]];
  const roofs = [[0.42, 0.17, 0.12], [0.22, 0.24, 0.30], [0.36, 0.22, 0.14]];
  const houses = []; let guard = 0;
  while (houses.length < 40 && guard++ < 4000) {
    const x = 36 + rs() * 110, z = -238 + rs() * 86; const h = terrainH(x, z);
    if (h < 2.2 || h > 26) continue;
    if (z > -152 + (x - 40) * 0.14) continue;
    let ok = true; for (const o of houses) if (Math.hypot(o[0] - x, o[1] - z) < 8.5) { ok = false; break; }
    if (ok) houses.push([x, z, h]);
  }
  houses.forEach(([x, z, h], i) => {
    const w = 5.5 + rs() * 2.5, d = 5 + rs() * 1.5, ht = 4.6 + rs() * 3.2, rh = 2.4 + rs() * 1.2;
    const yaw = Math.atan2(L.CAM.x - x, L.CAM.z - z) + (rs() - 0.5) * 0.5; const y0 = SY + h - 0.6;
    const wc = walls[i % walls.length], rc = roofs[(i * 7) % roofs.length];
    const m = TRS(x, y0, z, 0, yaw, 0);
    B.add(new THREE.BoxGeometry(w, ht + 1.2, d), m.clone().multiply(T(0, ht / 2 - 0.6, 0)), [...wc, 0]);
    // 切妻屋根（三角柱）
    const roof = new THREE.CylinderGeometry(1, 1, 1, 3, 1);
    B.add(roof, m.clone().multiply(TRS(0, ht + rh * 0.25, 0, 0, 0, Math.PI / 2, rh * 1.0, w + 0.7, d * 0.64)), [...rc, 0]);
    B.add(new THREE.BoxGeometry(0.7, 1.6, 0.7), m.clone().multiply(T(w * 0.28, ht + rh * 0.55, 0)), [0.3, 0.2, 0.17, 0]);
    // 窓（海側の面）と戸
    const cols = w > 6.6 ? 3 : 2, rows = ht > 6 ? 2 : (rs() > 0.4 ? 2 : 1);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const wx = (c - (cols - 1) / 2) * (w / (cols + 0.4)), wy = 1.6 + r * 2.5 + (rows === 1 ? 0.6 : 0);
      if (wy > ht - 0.8) continue;
      const warm = rs(); B.add(new THREE.BoxGeometry(1.05, 1.25, 0.12), m.clone().multiply(T(wx, wy, d / 2 + 0.02)), [1.0, 0.70 + 0.14 * warm, 0.30 + 0.22 * warm, 0.03 + 0.96 * rs()]);
    }
    B.add(new THREE.BoxGeometry(0.06, 1.3, 0.9), m.clone().multiply(T(w / 2 + 0.02, 2.0, 0)), [1.0, 0.78, 0.42, 0.05 + 0.95 * rs()]);
  });
  // 教会（町のまんなか。丸窓は最初から灯っている）
  { const x = 72, z = -186, h = terrainH(x, z), y0 = SY + h - 0.5, yaw = Math.atan2(L.CAM.x - x, L.CAM.z - z); const m = TRS(x, y0, z, 0, yaw, 0);
    B.add(new THREE.BoxGeometry(6, 17, 6), m.clone().multiply(T(0, 8, 0)), [0.86, 0.84, 0.78, 0]);
    B.add(new THREE.ConeGeometry(4.6, 9, 4), m.clone().multiply(TRS(0, 21, 0, 0, Math.PI / 4, 0)), [0.20, 0.23, 0.30, 0]);
    B.add(new THREE.BoxGeometry(9, 9, 15), m.clone().multiply(T(0, 4, -9)), [0.86, 0.84, 0.78, 0]);
    B.add(new THREE.CylinderGeometry(1.5, 1.5, 0.2, 16), m.clone().multiply(TRS(0, 12.5, 3.05, Math.PI / 2, 0, 0)), [1.0, 0.82, 0.5, 0.004]);
    B.add(new THREE.BoxGeometry(1.4, 3.2, 0.2), m.clone().multiply(T(0, 6.4, 3.05)), [1.0, 0.76, 0.40, 0.30]);
  }
  return B.build();
}

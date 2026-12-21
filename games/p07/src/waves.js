// ゲルストナー波の定義。GPU（海の頂点シェーダ）と CPU（舟の浮き沈み・しぶきの発生）で同じ式を使う。
const G = 9.81;
const MAIN = 55 * Math.PI / 180; // 進む向き: +Z（こちら向き）を 0 として +X へ
// 波長[m], 振幅[m], 向きのずれ[deg], 静かな時に残る割合
const TABLE = [
  [64.0, 1.50, 0, 0.30],
  [43.0, 1.00, -24, 0.26],
  [29.0, 0.74, 30, 0.20],
  [19.0, 0.52, -42, 0.14],
  [13.0, 0.36, 15, 0.10],
  [8.6, 0.235, 54, 0.08],
  [5.7, 0.15, -30, 0.07],
  [3.8, 0.10, 38, 0.06],
];
export const NW = TABLE.length;
const QG = 0.92; // 尖りの強さ（1 で折り返し寸前）
export const WAVES = TABLE.map(([lam, amp, dd, cf], i) => {
  const a = MAIN + dd * Math.PI / 180;
  const k = 2 * Math.PI / lam; const om = Math.sqrt(G * k);
  return { dx: Math.sin(a), dz: Math.cos(a), k, om, amp, h: QG / (k * NW) * Math.min(1.35, amp * k * NW / 1.9 + 0.35), ph: i * 1.713 + 0.4, cf, lam };
});

export function waveUniforms() {
  return {
    uWaveA: { value: WAVES.map((w) => [w.dx, w.dz, w.k, w.om]).flat() },
    uWaveB: { value: WAVES.map((w) => [w.amp, w.h, w.ph, w.cf]).flat() },
  };
}

export const GLSL_WAVES = /* glsl */`
const int NW = ${NW};
uniform vec4 uWaveA[NW]; // dir.x, dir.z, k, omega
uniform vec4 uWaveB[NW]; // amp, 水平振幅, 位相, 静かな時の割合
// x0: 変位前の xz、storm: その場所の嵐の強さ 0..1、grid: 格子の間隔[m]（細かい波を消すため）
void gerstner(vec2 x0, float t, float storm, float grid, out vec3 disp, out vec3 nrm, out float jac){
  disp = vec3(0.0); float jxx = 1.0, jzz = 1.0, jxz = 0.0; vec2 slope = vec2(0.0);
  for(int i = 0; i < NW; i++){
    vec4 A = uWaveA[i], B = uWaveB[i];
    float lam = 6.2831853 / A.z;
    float f = mix(B.w, 1.0, storm) * (1.0 - smoothstep(0.22, 0.55, grid / lam));
    float ph = A.z * dot(A.xy, x0) - A.w * t + B.z;
    float s = sin(ph), c = cos(ph);
    float a = B.x * f, h = B.y * f * mix(0.55, 1.0, storm);
    disp.x += A.x * h * c; disp.z += A.y * h * c; disp.y += a * s;
    float hk = h * A.z * s;
    jxx -= A.x * A.x * hk; jzz -= A.y * A.y * hk; jxz -= A.x * A.y * hk;
    slope += A.xy * (a * A.z * c);
  }
  jac = jxx * jzz - jxz * jxz;
  vec3 T = vec3(jxx, slope.x, jxz), Bt = vec3(jxz, slope.y, jzz);
  nrm = normalize(cross(Bt, T));
}
// 折り返しの度合いだけ（泡の履歴用）
float gerstnerJac(vec2 x0, float t, float storm, float grid){
  float jxx = 1.0, jzz = 1.0, jxz = 0.0;
  for(int i = 0; i < NW; i++){
    vec4 A = uWaveA[i], B = uWaveB[i];
    float lam = 6.2831853 / A.z;
    float f = mix(B.w, 1.0, storm) * (1.0 - smoothstep(0.22, 0.55, grid / lam));
    float hk = B.y * f * mix(0.55, 1.0, storm) * A.z * sin(A.z * dot(A.xy, x0) - A.w * t + B.z);
    jxx -= A.x * A.x * hk; jzz -= A.y * A.y * hk; jxz -= A.x * A.y * hk;
  }
  return jxx * jzz - jxz * jxz;
}
`;

// CPU 版。out = {x,y,z 変位, jac}
const _o = { x: 0, y: 0, z: 0, jac: 1, sx: 0, sz: 0 };
export function gerstnerCPU(x, z, t, storm, out = _o) {
  let dx = 0, dy = 0, dz = 0, jxx = 1, jzz = 1, jxz = 0, sx = 0, sz = 0;
  for (let i = 0; i < NW; i++) {
    const w = WAVES[i];
    const f = w.cf + (1 - w.cf) * storm;
    const ph = w.k * (w.dx * x + w.dz * z) - w.om * t + w.ph;
    const s = Math.sin(ph), c = Math.cos(ph);
    const a = w.amp * f, h = w.h * f * (0.55 + 0.45 * storm);
    dx += w.dx * h * c; dz += w.dz * h * c; dy += a * s;
    const hk = h * w.k * s;
    jxx -= w.dx * w.dx * hk; jzz -= w.dz * w.dz * hk; jxz -= w.dx * w.dz * hk;
    sx += w.dx * a * w.k * c; sz += w.dz * a * w.k * c;
  }
  out.x = dx; out.y = dy; out.z = dz; out.jac = jxx * jzz - jxz * jxz; out.sx = sx; out.sz = sz;
  return out;
}
// 世界座標 (x,z) での水面の高さ（平均海面からの差）と傾き。変位の逆を 2 回の反復で近似。
const _h = { y: 0, sx: 0, sz: 0, jac: 1 };
export function seaHeight(x, z, t, storm, out = _h) {
  let px = x, pz = z;
  for (let it = 0; it < 2; it++) { const g = gerstnerCPU(px, pz, t, storm); px = x - g.x; pz = z - g.z; }
  const g = gerstnerCPU(px, pz, t, storm);
  out.y = g.y; out.sx = g.sx; out.sz = g.sz; out.jac = g.jac;
  return out;
}

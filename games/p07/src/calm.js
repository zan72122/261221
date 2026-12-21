// 静まりマップ: 光柱が通った跡（R）、舟の航跡（G）、通りたての残光（B）を世界 XZ 上に蓄積する。
// GPU 側はピンポン描画、CPU 側は粗い格子で同じ式を追う（舟の浮き沈み・月光・達成度の計算用）。
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { W } from './world.js';

export const NWAKE = 8;
export function createCalm(renderer) {
  const SW = 512, SH = 432;
  const mk = () => new THREE.WebGLRenderTarget(SW, SH, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
  let a = mk(), b = mk();
  const wakes = []; for (let i = 0; i < NWAKE; i++) wakes.push(new THREE.Vector4(0, 0, 1, 0));
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    vertexShader: `in vec3 position; in vec2 uv; out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`precision highp float; precision highp sampler2D;
      in vec2 vUv; out vec4 o;
      uniform sampler2D prev; uniform vec2 px; uniform float dt; uniform float keep; uniform float first;
      uniform vec3 uBeamPos; uniform vec3 uBeamDir; uniform float uBeamCos; uniform float uBeamOn; uniform float uBeamBack;
      uniform vec4 uCalmRect; uniform vec4 uWake[${NWAKE}];
      const float SEA_Y = ${L.SEA_Y.toFixed(1)};
      float beamCone(vec3 p){
        vec3 v0 = p - uBeamPos; float ax = dot(v0, uBeamDir);
        vec3 v = v0 + uBeamDir * uBeamBack;
        float c = dot(v, uBeamDir) * inversesqrt(max(dot(v, v), 1e-6));
        float t = (c - uBeamCos) / (1.0 - uBeamCos);
        return smoothstep(0.0, 0.22, t) * (0.62 + 0.38 * clamp(t, 0.0, 1.0)) * step(0.0, ax);
      }
      void main(){
        if(first > 0.5){ o = vec4(0.0); return; }
        vec4 c = texture(prev, vUv);
        vec4 n = (texture(prev, vUv + vec2(px.x, 0.0)) + texture(prev, vUv - vec2(px.x, 0.0)) + texture(prev, vUv + vec2(0.0, px.y)) + texture(prev, vUv - vec2(0.0, px.y))) * 0.25;
        vec2 xz = uCalmRect.xy + vUv / uCalmRect.zw;
        float cone = beamCone(vec3(xz.x, SEA_Y, xz.y)) * uBeamOn;
        float r = c.r;
        // 染みるように広がる（増える方向だけ）
        r += dt * (1.6 * max(n.r - r, 0.0) + 0.030 * r * (1.0 - r));
        float bb = min(1.0, c.b * exp(-dt / 3.2) + cone * dt * 7.0);
        r += dt * 0.62 * bb * (1.0 - r * 0.5);
        float g = c.g * exp(-dt / 26.0);
        g = mix(g, n.g, min(1.0, dt * 1.5));
        for(int i = 0; i < ${NWAKE}; i++){
          vec2 d = xz - uWake[i].xy; float w = exp(-dot(d, d) / (uWake[i].z * uWake[i].z));
          g += w * uWake[i].w * dt * 2.0;
          r += w * uWake[i].w * dt * 0.5 * (1.0 - r);
        }
        o = vec4(min(r, 1.0) * keep, min(g, 1.0), min(bb, 1.0), 1.0);
      }`,
    uniforms: {
      prev: { value: null }, px: { value: new THREE.Vector2(1 / SW, 1 / SH) }, dt: { value: 0 }, keep: { value: 1 }, first: { value: 1 },
      uBeamPos: U.uBeamPos, uBeamDir: U.uBeamDir, uBeamCos: U.uBeamCos, uBeamOn: U.uBeamOn, uBeamBack: W.uBeamBack,
      uCalmRect: U.uCalmRect, uWake: { value: wakes },
    },
  });
  // ぼかした版（雲の裂け目と月光の筋はこちらを読む: ふちがやわらかく、ゆっくり開く）
  const BW = 128, BH = 108;
  const mkB = () => new THREE.WebGLRenderTarget(BW, BH, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const b1 = mkB(), b2 = mkB();
  const blur = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    vertexShader: `in vec3 position; in vec2 uv; out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec2 dir;
      void main(){ vec4 s = texture(t, vUv) * 0.16; 
        s += (texture(t, vUv + dir * 1.45) + texture(t, vUv - dir * 1.45)) * 0.15;
        s += (texture(t, vUv + dir * 3.4) + texture(t, vUv - dir * 3.4)) * 0.12;
        s += (texture(t, vUv + dir * 5.35) + texture(t, vUv - dir * 5.35)) * 0.09;
        s += (texture(t, vUv + dir * 7.3) + texture(t, vUv - dir * 7.3)) * 0.06;
        o = s; }`,
    uniforms: { t: { value: null }, dir: { value: new THREE.Vector2() } },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const sc = new THREE.Scene(); sc.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // CPU の粗い格子
  const R = U.uCalmRect.value; const X0 = R.x, Z0 = R.y, WX = 1 / R.z, WZ = 1 / R.w;
  const CELL = 4; const GW = Math.round(WX / CELL), GH = Math.round(WZ / CELL);
  const grid = new Float32Array(GW * GH), glow = new Float32Array(GW * GH);
  // 達成度を測る範囲（カメラから見える扇形）
  const mask = new Uint8Array(GW * GH); let maskN = 0;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x = X0 + (i + 0.5) * CELL - L.CAM.x, z = Z0 + (j + 0.5) * CELL - L.CAM.z;
    const d = Math.hypot(x, z), be = Math.atan2(x, -z);
    if (d > 48 && d < 300 && Math.abs(be) < 0.5) { mask[j * GW + i] = 1; maskN++; }
  }
  const bp = new THREE.Vector3(), bd = new THREE.Vector3();
  function coneCPU(x, y, z) {
    const vx = x - bp.x, vy = y - bp.y, vz = z - bp.z;
    const ax = vx * bd.x + vy * bd.y + vz * bd.z; if (ax < 0) return 0;
    const back = W.uBeamBack.value; const wx = vx + bd.x * back, wy = vy + bd.y * back, wz = vz + bd.z * back;
    const c = (wx * bd.x + wy * bd.y + wz * bd.z) / Math.sqrt(wx * wx + wy * wy + wz * wz + 1e-6);
    const cc = U.uBeamCos.value; const t = (c - cc) / (1 - cc);
    if (t <= 0) return 0;
    const s = Math.min(1, t / 0.22); return s * s * (3 - 2 * s) * (0.62 + 0.38 * Math.min(1, t));
  }
  let first = true, keepPending = 1;
  const api = {
    get texture() { return a.texture; },
    cone: (x, y, z) => { bp.copy(U.uBeamPos.value); bd.copy(U.uBeamDir.value); return coneCPU(x, y, z) * U.uBeamOn.value; },
    // 光がある点 (x,z) の海面に当たっている強さ（CPU）
    setWake(i, x, z, r, s) { wakes[i].set(x, z, r, s); },
    update(dt) {
      mat.uniforms.prev.value = a.texture; mat.uniforms.dt.value = dt; mat.uniforms.keep.value = keepPending; mat.uniforms.first.value = first ? 1 : 0;
      const prevRT = renderer.getRenderTarget();
      quad.material = mat;
      renderer.setRenderTarget(b); renderer.render(sc, cam);
      const t = a; a = b; b = t; U.uCalm.value = a.texture; first = false;
      quad.material = blur;
      blur.uniforms.t.value = a.texture; blur.uniforms.dir.value.set(1 / BW, 0); renderer.setRenderTarget(b1); renderer.render(sc, cam);
      blur.uniforms.t.value = b1.texture; blur.uniforms.dir.value.set(0, 1 / BH); renderer.setRenderTarget(b2); renderer.render(sc, cam);
      W.uCalmB.value = b2.texture;
      renderer.setRenderTarget(prevRT);
      // CPU
      bp.copy(U.uBeamPos.value); bd.copy(U.uBeamDir.value); const on = U.uBeamOn.value;
      const sy = L.SEA_Y;
      for (let j = 0; j < GH; j++) {
        const z = Z0 + (j + 0.5) * CELL;
        for (let i = 0; i < GW; i++) {
          const k = j * GW + i; let r = grid[k];
          r += dt * 0.030 * r * (1 - r);
          let b = glow[k] * Math.exp(-dt / 3.2);
          if (on > 0.01) { const c = coneCPU(X0 + (i + 0.5) * CELL, sy, z) * on; if (c > 0) b = Math.min(1, b + c * dt * 7.0); }
          glow[k] = b; if (b > 0.002) r += dt * 0.62 * b * (1 - r * 0.5);
          grid[k] = Math.min(1, r) * keepPending;
        }
      }
      for (let w = 0; w < NWAKE; w++) {
        const wk = wakes[w]; if (wk.w <= 0) continue;
        const ci = Math.floor((wk.x - X0) / CELL), cj = Math.floor((wk.y - Z0) / CELL); const rr = Math.ceil(wk.z * 2 / CELL);
        for (let j = Math.max(0, cj - rr); j <= Math.min(GH - 1, cj + rr); j++) for (let i = Math.max(0, ci - rr); i <= Math.min(GW - 1, ci + rr); i++) {
          const dx = X0 + (i + 0.5) * CELL - wk.x, dz = Z0 + (j + 0.5) * CELL - wk.y;
          const k = j * GW + i; grid[k] = Math.min(1, grid[k] + Math.exp(-(dx * dx + dz * dz) / (wk.z * wk.z)) * wk.w * dt * 0.5 * (1 - grid[k]));
        }
      }
      keepPending = 1;
    },
    // 新しい嵐: 全体を少しずつ薄める（1 フレームぶんの係数）
    fade(k) { keepPending = k; },
    raw(x, z) {
      const fx = (x - X0) / CELL - 0.5, fz = (z - Z0) / CELL - 0.5;
      const i = Math.floor(fx), j = Math.floor(fz);
      if (i < 0 || j < 0 || i >= GW - 1 || j >= GH - 1) return 0;
      const u = fx - i, v = fz - j, k = j * GW + i;
      return (grid[k] * (1 - u) + grid[k + 1] * u) * (1 - v) + (grid[k + GW] * (1 - u) + grid[k + GW + 1] * u) * v;
    },
    calmAt(x, z) { return Math.min(1, api.raw(x, z) + (1 - U.uStorm.value)); },
    stormAt(x, z) { const c = api.calmAt(x, z); const t = Math.min(1, Math.max(0, (c - 0.05) / 0.85)); return 1 - t * t * (3 - 2 * t); },
    moonVisAt(x, y, z) {
      const m = W.uMoonRay.value; const k = (y - L.SEA_Y) / m.y;
      const c = api.calmAt(x - m.x * k, z - m.z * k); const t = Math.min(1, Math.max(0, (c - 0.22) / 0.58)); return t * t * (3 - 2 * t);
    },
    // (x,y,z) から月の円盤が雲の裂け目ごしに見えている割合
    moonSeenFrom(x, y, z) {
      const d = U.uMoonDir.value; const k = (L.CLOUD_Y - y) / d.y;
      return api.moonVisAt(x + d.x * k, L.CLOUD_Y, z + d.z * k);
    },
    coverage() { let s = 0; for (let k = 0; k < grid.length; k++) if (mask[k]) s += Math.min(1, grid[k] * 1.25); return s / maskN; },
    reset() { grid.fill(0); glow.fill(0); first = true; },
  };
  api.update(0);
  return api;
}

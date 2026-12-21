// 雨（光に照らされる雨粒の筋）と、波頭・岩で砕けるしぶき
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { GLSL_WORLD, worldUniforms } from './world.js';
import { seaHeight, WAVES } from './waves.js';
import { rng } from './noise.js';

export function createRain() {
  const N = 7500;
  // 細い三角柱（長さ 1、y 方向）
  const g = new THREE.InstancedBufferGeometry();
  const pos = [], idx = [];
  for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; pos.push(Math.cos(a), 0, Math.sin(a), Math.cos(a), 1, Math.sin(a)); }
  for (let k = 0; k < 3; k++) { const a = k * 2, b = ((k + 1) % 3) * 2; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const r = rng(77); const seed = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) seed[i] = r();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = N;
  const off = new THREE.Vector3(), vel = new THREE.Vector3(5, -10, 1.5);
  const mat = new THREE.ShaderMaterial({
    uniforms: worldUniforms({ uOff: { value: off }, uVel: { value: vel }, uPix: { value: 0.00085 } }),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: GLSL_WORLD + /* glsl */`
      in vec4 aSeed; uniform vec3 uOff; uniform vec3 uVel; uniform float uPix;
      out vec3 vW; out float vA;
      const vec3 BOX = vec3(27.0, 15.0, 31.0); const vec3 BMIN = vec3(-15.0, -6.5, -27.0);
      void main(){
        float sp = 0.78 + 0.44 * aSeed.w;
        vec3 c = mod(aSeed.xyz * BOX + uOff * sp, BOX) + BMIN;
        vec3 dir = normalize(uVel);
        float len = (0.22 + 0.30 * aSeed.w) * (0.6 + 0.4 * uStorm);
        vec3 s1 = normalize(cross(dir, vec3(0.3, 0.0, 1.0))); vec3 s2 = cross(dir, s1);
        float dist = length(c - cameraPosition);
        float w0 = 0.0016 + 0.0012 * fract(aSeed.w * 7.3);
        float w = max(w0, dist * uPix * 0.62);
        vec3 p = c + dir * (position.y - 0.5) * len + (s1 * position.x + s2 * position.z) * w;
        // 屋根の下には降りこまない（風上の端だけ吹きこむ）
        vec2 entry = c.xz - uVel.xz * ((3.42 - c.y) / uVel.y);
        float roof = step(c.y, 3.42) * step(length(entry), 3.42);
        float a = (w0 / w) * (1.0 - roof) * smoothstep(0.35, 1.2, dist) * step(fract(aSeed.w * 13.7), uRainAmt * 1.02);
        vA = a; vW = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        if(a <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: GLSL_WORLD + /* glsl */`
      in vec3 vW; in float vA;
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        vec3 Lk; vec3 key = lensIrr(vW, Lk);
        // 雨粒は光を前へ強く通す: 光源のほうを見ているほど明るい
        float fw = pow(max(dot(-V, Lk), 0.0), 3.0) * 2.5 + 0.55;
        vec3 col = key * fw * 0.9 + beamIrr(vW) * 0.11 + (uAmbSky + uAmbGround) * 1.4;
        col += uMoonCol * uMoonLocal * (0.05 + 0.32 * pow(max(dot(-V, uMoonDir), 0.0), 8.0));
        col += vec3(0.55, 0.66, 1.0) * uFlash * 1.2;
        gl_FragColor = vec4(col * vA * 0.55, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 30;
  return {
    mesh, mat,
    update(dt, h) {
      const w = U.uWind.value; const gst = U.uGust.value;
      vel.set(w.x * (0.75 + 0.5 * gst), -(8.5 + 2.5 * U.uStorm.value), w.z * (0.75 + 0.5 * gst));
      off.addScaledVector(vel, dt);
      if (h) mat.uniforms.uPix.value = (50 * Math.PI / 180) / h;
    },
  };
}

// しぶき: 砕けた波頭や岩から立つ、やわらかい水けむりの粒（立体の粒を CPU で飛ばす）
export function createSpray(calm) {
  const N = 1100;
  const geo = new THREE.InstancedBufferGeometry();
  const ico = new THREE.IcosahedronGeometry(1, 1);
  geo.setAttribute('position', ico.attributes.position); geo.setAttribute('normal', ico.attributes.normal);
  const iPos = new Float32Array(N * 4), iCol = new Float32Array(N * 4);
  const aP = new THREE.InstancedBufferAttribute(iPos, 4), aQ = new THREE.InstancedBufferAttribute(iCol, 4);
  aP.setUsage(THREE.DynamicDrawUsage); aQ.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aP', aP); geo.setAttribute('aQ', aQ); geo.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    uniforms: worldUniforms({}), transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: GLSL_WORLD + /* glsl */`
      in vec4 aP; in vec4 aQ; out vec3 vW; out vec3 vN; out float vA;
      void main(){
        vec3 sc = vec3(aP.w) * vec3(1.0 + aQ.y, 1.0 - aQ.y * 0.4, 1.0 + aQ.y);
        vec3 p = aP.xyz + position * sc; vW = p; vN = normal; vA = aQ.x;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        if(aQ.x <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: GLSL_WORLD + /* glsl */`
      in vec3 vW; in vec3 vN; in float vA;
      void main(){
        vec3 N = normalize(vN); vec3 V = normalize(cameraPosition - vW);
        float soft = pow(max(dot(N, V), 0.0), 1.6);
        float n = texture(uNoise, vW.xz * 0.6 + vW.y * 0.35).b;
        float a = vA * soft * (0.55 + 0.75 * n);
        vec3 lit = ambientIrr(N) * 2.2 + uMoonCol * moonVis(vW) * (0.5 + 0.5 * max(dot(N, uMoonDir), 0.0)) + beamIrr(vW) * 0.8 + vec3(0.55, 0.66, 1.0) * uFlash + pointLights(vW, N);
        vec3 col = applyFog(vec3(0.92, 0.95, 0.97) * lit, vW);
        gl_FragColor = vec4(col * a, a * fogTrans(length(vW - cameraPosition)));
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 25;
  // 粒の状態
  const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N);
  const life = new Float32Array(N), age = new Float32Array(N).fill(1e9), size = new Float32Array(N), alpha = new Float32Array(N);
  let head = 0; const r = rng(4242);
  function emit(x, y, z, ux, uy, uz, s, l, a) {
    const i = head; head = (head + 1) % N;
    px[i] = x; py[i] = y; pz[i] = z; vx[i] = ux; vy[i] = uy; vz[i] = uz; size[i] = s; life[i] = l; age[i] = 0; alpha[i] = a;
  }
  const cx = L.CAM.x, cz = L.CAM.z;
  const api = {
    mesh, emit,
    // 岩などからの大きなしぶき
    burst(x, y, z, n, power) {
      const w = U.uWind.value;
      for (let k = 0; k < n; k++) {
        const a = r() * Math.PI * 2, sp = (0.5 + r()) * power;
        emit(x + (r() - 0.5) * 3, y + r() * 0.8, z + (r() - 0.5) * 3, Math.cos(a) * sp * 0.6 + w.x * 0.35, (2.5 + r() * 4.5) * power * 0.55, Math.sin(a) * sp * 0.6 + w.z * 0.35, 0.5 + r() * 0.9, 1.3 + r() * 1.3, 0.5 + r() * 0.35);
      }
    },
    update(dt, t) {
      const w = U.uWind.value;
      // 砕ける波頭を探して発生
      const tries = 46;
      for (let k = 0; k < tries; k++) {
        const be = (r() - 0.5) * 1.25, d = 34 + r() * r() * 250;
        const x = cx + Math.sin(be) * d, z = cz - Math.cos(be) * d;
        const st = calm.stormAt(x, z); if (st < 0.3) continue;
        const h = seaHeight(x, z, t, st);
        if (h.jac < 0.36 && h.y > 0.6) {
          const n = 2 + ((r() * 3) | 0); const m = WAVES[0];
          for (let q = 0; q < n; q++) emit(x + (r() - 0.5) * 2.5, L.SEA_Y + h.y + 0.2, z + (r() - 0.5) * 2.5, m.dx * (2.5 + r() * 3) + w.x * 0.5, 1.6 + r() * 3.4 * st, m.dz * (2.5 + r() * 3) + w.z * 0.5, 0.45 + r() * 0.7, 0.9 + r() * 1.3, (0.28 + r() * 0.3) * st);
        }
      }
      for (let i = 0; i < N; i++) {
        const o = i * 4;
        if (age[i] >= life[i]) { iCol[o] = 0; continue; }
        age[i] += dt; const k = age[i] / life[i];
        vy[i] -= 6.0 * dt; vx[i] += (w.x - vx[i]) * dt * 0.9; vz[i] += (w.z - vz[i]) * dt * 0.9;
        px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt;
        iPos[o] = px[i]; iPos[o + 1] = py[i]; iPos[o + 2] = pz[i]; iPos[o + 3] = size[i] * (0.55 + 2.4 * Math.sqrt(k));
        iCol[o] = alpha[i] * Math.min(1, k * 8) * (1 - k) * (1 - k); iCol[o + 1] = 0.5 * k;
      }
      aP.needsUpdate = true; aQ.needsUpdate = true;
    },
  };
  return api;
}

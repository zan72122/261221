// 体積光: 霧と雨の中の光柱（円錐を解析的に切り出して積分）、雲の裂け目から降りる月光の筋、レンズのまわりのにじみ
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { W } from './world.js';

export function createVolumetric(noise) {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const head = 'precision highp float; precision highp sampler2D; precision highp sampler3D;\nin vec2 vUv; out vec4 o;\n';
  const vs = 'in vec3 position; in vec2 uv; out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const uni = {
    tDepth: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
    uNear: { value: 0.1 }, uFar: { value: 6000 }, uRes: { value: new THREE.Vector2(4, 4) }, uFrame: { value: 0 },
    uNoise3: { value: noise.tex3 }, uNoise: W.uNoise,
    uTime: U.uTime, uBeamPos: U.uBeamPos, uBeamDir: U.uBeamDir, uBeamCos: U.uBeamCos, uBeamOn: U.uBeamOn, uBeamBack: W.uBeamBack, uBeamPow: W.uBeamPow,
    uMoonDir: U.uMoonDir, uMoonRay: W.uMoonRay, uMoonCol: U.uMoonCol, uCalmB: W.uCalmB, uCalm: U.uCalm, uCalmRect: U.uCalmRect, uStorm: U.uStorm, uFogDen: U.uFogDen,
    uLensPos: U.uLensPos, uLensGlow: U.uLensGlow, uWind: U.uWind, uFlash: U.uFlash, uRainAmt: W.uRainAmt,
  };
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: uni, vertexShader: vs,
    fragmentShader: head + /* glsl */`
      uniform sampler2D tDepth; uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCamPos; uniform float uNear; uniform float uFar; uniform vec2 uRes; uniform float uFrame;
      uniform sampler3D uNoise3; uniform sampler2D uNoise;
      uniform float uTime; uniform vec3 uBeamPos; uniform vec3 uBeamDir; uniform float uBeamCos; uniform float uBeamOn; uniform float uBeamBack; uniform float uBeamPow;
      uniform vec3 uMoonDir; uniform vec3 uMoonRay; uniform vec3 uMoonCol; uniform sampler2D uCalm; uniform sampler2D uCalmB; uniform vec4 uCalmRect; uniform float uStorm; uniform float uFogDen;
      uniform vec3 uLensPos; uniform float uLensGlow; uniform vec3 uWind; uniform float uFlash; uniform float uRainAmt;
      const float SEA_Y = ${L.SEA_Y.toFixed(1)}; const float CLOUD_Y = ${L.CLOUD_Y.toFixed(1)};
      const vec3 BEAM_COL = vec3(1.0, 0.86, 0.60); const vec3 LENS_COL = vec3(1.0, 0.74, 0.42);
      float calmAt(vec2 xz){
        vec2 uv = (xz - uCalmRect.xy) * uCalmRect.zw;
        vec2 e = smoothstep(vec2(0.0), vec2(0.02), uv) * smoothstep(vec2(0.0), vec2(0.02), 1.0 - uv);
        return clamp(texture(uCalm, uv).r * e.x * e.y + (1.0 - uStorm), 0.0, 1.0);
      }
      float calmBlur(vec2 xz){
        vec2 uv = (xz - uCalmRect.xy) * uCalmRect.zw;
        vec2 e = smoothstep(vec2(0.0), vec2(0.03), uv) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - uv);
        return clamp(texture(uCalmB, uv).r * e.x * e.y + (1.0 - uStorm), 0.0, 1.0);
      }
      float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      float fogN(vec3 p){ return texture(uNoise3, p).r; }
      void main(){
        vec2 ndc = vUv * 2.0 - 1.0;
        vec4 h = uInvProj * vec4(ndc, 1.0, 1.0); vec3 vd = normalize(h.xyz / h.w);
        vec3 rd = normalize(mat3(uCamWorld) * vd);
        float z = texture(tDepth, vUv).r;
        float nz = z * 2.0 - 1.0;
        float viewZ = (2.0 * uNear * uFar) / (uFar + uNear - nz * (uFar - uNear));
        float sceneD = z >= 0.99999 ? 1.0e5 : viewZ / max(-vd.z, 1e-3);
        float jit = fract(ign(gl_FragCoord.xy) + uFrame * 0.61803398875);
        vec3 O = uCamPos;
        float sigT = uFogDen * mix(0.30, 1.0, uStorm);
        vec3 acc = vec3(0.0);

        // ---------- 光柱（円錐）
        if(uBeamOn > 0.003){
          vec3 d = uBeamDir; vec3 A = uBeamPos - d * uBeamBack; vec3 co = O - A;
          float c2 = uBeamCos * uBeamCos;
          float rdd = dot(rd, d), cod = dot(co, d);
          float a = rdd * rdd - c2, b = 2.0 * (rdd * cod - dot(rd, co) * c2), c = cod * cod - dot(co, co) * c2;
          float disc = b * b - 4.0 * a * c;
          float t0 = 1.0, t1 = -1.0;
          if(disc > 0.0 && abs(a) > 1e-7){
            float sq = sqrt(disc);
            float r0 = (-b - sq) / (2.0 * a), r1 = (-b + sq) / (2.0 * a);
            if(r0 > r1){ float tmp = r0; r0 = r1; r1 = tmp; }
            if(a < 0.0){ if(cod + 0.5 * (r0 + r1) * rdd > 0.0){ t0 = r0; t1 = r1; } }
            else if(rdd > 0.0){ t0 = r1; t1 = 1.0e5; }
            else { t0 = -1.0e5; t1 = r0; }
          }
          // レンズより前、長さの上限
          float lim0 = (uBeamBack - cod), lim1 = (uBeamBack + 650.0 - cod);
          if(abs(rdd) > 1e-5){
            float ta = lim0 / rdd, tb = lim1 / rdd;
            if(rdd > 0.0){ t0 = max(t0, ta); t1 = min(t1, tb); } else { t1 = min(t1, ta); t0 = max(t0, tb); }
          }
          t0 = max(t0, 0.05); t1 = min(t1, sceneD);
          if(t1 > t0){
            const int NS = 26;
            float dt = (t1 - t0) / float(NS);
            vec3 wv = uWind * uTime;
            float sum = 0.0;
            for(int i = 0; i < NS; i++){
              float t = t0 + (float(i) + jit) * dt;
              vec3 X = O + rd * t;
              vec3 v0 = X - uBeamPos; float s = dot(v0, d);
              vec3 v = X - A; float cc = dot(v, d) * inversesqrt(dot(v, v));
              float tt = (cc - uBeamCos) / (1.0 - uBeamCos);
              float tc = clamp(tt, 0.0, 1.0); float prof = smoothstep(0.0, 0.5, tt) * (0.30 + 0.70 * tc * tc);
              float I = uBeamPow / (1.0 + s * s * (1.0 / (48.0 * 48.0)));
              // 霧のむら（風で流れる）と、雨の筋（下へ速く落ちる縦縞）
              float n = fogN((X + wv * 0.35) * 0.045) * 0.65 + fogN((X + wv * 0.6) * 0.17) * 0.35;
              float calm = calmAt(X.xz);
              float dens = (0.22 + 1.5 * n * n) * mix(0.5, 1.0, 1.0 - calm) * (1.0 + 0.35 * uRainAmt);
              I *= exp(-s * (1.0 / 55.0));
              sum += I * prof * dens * exp(-sigT * (t + s * 0.6)) * dt;
            }
            acc += BEAM_COL * (sum * 0.0062 * uBeamOn * (9.0 / (9.0 + (t1 - t0))));
          }
        }

        // ---------- 月光の筋（静まりマップを月の向きに投影した光の地図を空中で読む）
        {
          float tEnd = min(sceneD, 460.0);
          if(rd.y > 0.02) tEnd = min(tEnd, (CLOUD_Y - O.y) / rd.y);
          float tS = 5.0;
          if(tEnd > tS){
            const int NM = 14;
            float dt = (tEnd - tS) / float(NM);
            float cosm = dot(rd, uMoonDir);
            float g = 0.55; float ph = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cosm, 1.5) * 0.10 + 0.30;
            float sum = 0.0;
            for(int i = 0; i < NM; i++){
              float t = tS + (float(i) + jit) * dt;
              vec3 X = O + rd * t;
              vec2 sxz = X.xz - uMoonRay.xz * ((X.y - SEA_Y) / uMoonRay.y);
              float lit = smoothstep(0.15, 0.7, calmBlur(sxz));
              float hf = exp(-max(X.y - SEA_Y, 0.0) * 0.022);
              sum += lit * (0.35 + 0.65 * hf) * exp(-sigT * t) * dt;
            }
            acc += uMoonCol * (sum * ph * 0.00105);
          }
        }

        // ---------- レンズのまわりのにじみ（点光源の散乱の閉じた式）
        {
          vec3 q = uLensPos - O; float tc = dot(q, rd); float h2 = max(dot(q, q) - tc * tc, 0.03);
          float hh = sqrt(h2); float T = min(sceneD, 60.0);
          float integ = (atan((T - tc) / hh) - atan(-tc / hh)) / hh;
          acc += LENS_COL * (uLensGlow * integ * 0.012 * (0.6 + 0.4 * uStorm));
        }
        o = vec4(acc, min(sceneD, 2000.0));
      }`,
  });
  // 合成: 奥行きを見ながら拡大＋ぼかし
  const comp = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: vs,
    uniforms: { tScene: { value: null }, tVol: { value: rt.texture }, tDepth: { value: null }, uInvProj: uni.uInvProj, uNear: uni.uNear, uFar: uni.uFar, uVolRes: { value: new THREE.Vector2(4, 4) } },
    fragmentShader: head + /* glsl */`
      uniform sampler2D tScene; uniform sampler2D tVol; uniform sampler2D tDepth; uniform mat4 uInvProj; uniform float uNear; uniform float uFar; uniform vec2 uVolRes;
      void main(){
        vec3 sc = texture(tScene, vUv).rgb;
        float z = texture(tDepth, vUv).r; float nz = z * 2.0 - 1.0;
        vec4 h = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 vd = normalize(h.xyz / h.w);
        float viewZ = (2.0 * uNear * uFar) / (uFar + uNear - nz * (uFar - uNear));
        float d0 = z >= 0.99999 ? 2000.0 : min(viewZ / max(-vd.z, 1e-3), 2000.0);
        vec2 p = vUv * uVolRes - 0.5; vec2 ip = floor(p); vec2 f = p - ip;
        vec3 acc = vec3(0.0); float wsum = 0.0;
        for(int j = -1; j <= 2; j++) for(int i = -1; i <= 2; i++){
          vec2 q = ip + vec2(float(i), float(j));
          vec4 v = texelFetch(tVol, ivec2(clamp(q, vec2(0.0), uVolRes - 1.0)), 0);
          vec2 dd = (q - p); float wg = exp(-dot(dd, dd) * 0.42);
          float wd = 1.0 / (0.02 + abs(v.a - d0) / (0.04 * d0 + 0.05));
          float w = wg * wd; acc += v.rgb * w; wsum += w;
        }
        o = vec4(sc + acc / max(wsum, 1e-5), 1.0);
      }`,
  });
  let frame = 0;
  return {
    setSize(w, h) { const vw = Math.max(2, w >> 1), vh = Math.max(2, h >> 1); rt.setSize(vw, vh); uni.uRes.value.set(vw, vh); comp.uniforms.uVolRes.value.set(vw, vh); },
    render(renderer, sceneTex, depthTex, camera, pass, outRT) {
      uni.tDepth.value = depthTex; comp.uniforms.tDepth.value = depthTex; comp.uniforms.tScene.value = sceneTex;
      uni.uInvProj.value.copy(camera.projectionMatrixInverse); uni.uCamWorld.value.copy(camera.matrixWorld);
      uni.uCamPos.value.setFromMatrixPosition(camera.matrixWorld); uni.uNear.value = camera.near; uni.uFar.value = camera.far;
      uni.uFrame.value = (frame++) % 64;
      pass(mat, rt);
      pass(comp, outRT);
    },
  };
}

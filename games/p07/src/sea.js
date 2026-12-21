// 嵐の海: 重なるゲルストナー波、尖った波頭、泡（できたて・引きずった跡・風の筋）、光柱と月光の当たり
import * as THREE from '../lib/three.module.js';
import { L } from './shared.js';
import { GLSL_WORLD, worldUniforms, NLIGHT } from './world.js';
import { GLSL_WAVES, waveUniforms } from './waves.js';

export const NROCK = 6;
export function createSea() {
  // カメラを中心にした扇形の極座標格子（遠くほど粗い）
  const COLS = 384, ROWS = 400, HALF = 64 * Math.PI / 180, R0 = 16, R1 = 1700;
  const pos = new Float32Array(COLS * ROWS * 3);
  const cx = L.CAM.x, cz = L.CAM.z;
  for (let j = 0; j < ROWS; j++) {
    const r = R0 * Math.pow(R1 / R0, j / (ROWS - 1));
    for (let i = 0; i < COLS; i++) {
      const b = -HALF + 2 * HALF * i / (COLS - 1);
      const k = (j * COLS + i) * 3;
      pos[k] = cx + Math.sin(b) * r; pos[k + 1] = 0; pos[k + 2] = cz - Math.cos(b) * r;
    }
  }
  const idx = new Uint32Array((COLS - 1) * (ROWS - 1) * 6); let q = 0;
  for (let j = 0; j < ROWS - 1; j++) for (let i = 0; i < COLS - 1; i++) {
    const a = j * COLS + i, b = a + 1, c = a + COLS, d = c + 1;
    idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = d; idx[q++] = c;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const gridK = Math.max(2 * HALF / (COLS - 1), Math.pow(R1 / R0, 1 / (ROWS - 1)) - 1);

  const rocks = []; for (let i = 0; i < NROCK; i++) rocks.push(new THREE.Vector4(0, 0, 0, 0));
  const mat = new THREE.ShaderMaterial({
    uniforms: worldUniforms({ ...waveUniforms(), uSeaC: { value: new THREE.Vector2(cx, cz) }, uGridK: { value: gridK }, uRocks: { value: rocks }, uHarbor: { value: new THREE.Vector4(0, 0, -2, -1) } }),
    vertexShader: GLSL_WORLD + GLSL_WAVES + /* glsl */`
      uniform vec2 uSeaC; uniform float uGridK; uniform vec4 uHarbor;
      out vec3 vW; out vec3 vN; out vec4 vFoam; out vec4 vCalm; out vec2 vX0; out float vH;
      void main(){
        vec2 x0 = position.xz;
        float r = length(x0 - uSeaC); float grid = r * uGridK;
        vec4 cm = calmTex(x0); float storm = stormOf(calmOf(cm)) * smoothstep(uHarbor.z, uHarbor.w, length(x0 - uHarbor.xy));
        vec3 d, n; float j; gerstner(x0, uTime, storm, grid, d, n, j);
        float j1 = gerstnerJac(x0, uTime - 0.9, storm, grid);
        float j2 = gerstnerJac(x0, uTime - 2.2, storm, grid);
        vec3 wp = vec3(x0.x, SEA_Y, x0.y) + d;
        vW = wp; vN = n; vFoam = vec4(j, j1, j2, storm); vCalm = cm; vX0 = x0; vH = d.y;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: GLSL_WORLD + /* glsl */`
      in vec3 vW; in vec3 vN; in vec4 vFoam; in vec4 vCalm; in vec2 vX0; in float vH;
      uniform vec4 uRocks[${NROCK}];
      vec2 ripple(vec2 p, float sc, vec2 vel){
        return texture(uNoiseG, p * sc + vel * uTime).rg * 2.0 - 1.0;
      }
      void main(){
        vec3 Vv = cameraPosition - vW; float dist = length(Vv); vec3 V = Vv / dist;
        float storm = vFoam.w; float calm = 1.0 - storm;
        vec2 wdir = normalize(uWind.xz);
        // ---- 細かい法線（さざ波）。遠くでは消す
        float f1 = 1.0 - smoothstep(60.0, 260.0, dist), f2 = 1.0 - smoothstep(25.0, 130.0, dist), f3 = 1.0 - smoothstep(180.0, 700.0, dist);
        vec2 g = ripple(vX0, 1.0 / 9.0, wdir * 0.035) * 0.55 * f1
               + ripple(vX0.yx, 1.0 / 2.7, -wdir.yx * 0.09) * 0.42 * f2
               + ripple(vX0 + 31.0, 1.0 / 34.0, wdir * 0.012) * 0.40 * f3;
        g *= mix(0.42, 1.0, storm);
        vec3 N = normalize(vN + vec3(g.x, 0.0, g.y) * 0.55);
        float NV = max(dot(N, V), 0.0);
        float F = 0.02 + 0.98 * pow(1.0 - NV, 5.0);
        // ---- 水の色（深い所）と空の映り込み
        vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
        vec3 sky = skyLow(R, vW);
        vec3 deep = mix(vec3(0.0035, 0.014, 0.022), vec3(0.004, 0.020, 0.036), calm);
        // ---- 光
        float mv = moonVis(vW);
        vec3 moonE = uMoonCol * mv;
        float bd; float bc = beamCone(vW, bd) * uBeamOn;
        vec3 beamE = BEAM_COL * (bc * beamAtt(bd));
        vec3 Lb = normalize(uBeamPos - vW);
        vec3 amb = ambientIrr(N) + vec3(0.5, 0.62, 0.9) * uFlash * 0.6;
        vec3 pl = pointLights(vW, N);
        // 水の中で散る光（濁った嵐の海は少し緑がかる）。波頭は薄くてよく透ける
        float crest = smoothstep(0.3, 2.4, vH) * storm;
        vec3 scatCol = mix(vec3(0.020, 0.085, 0.090), vec3(0.030, 0.17, 0.15), crest);
        float wrapB = 0.45 + 0.55 * max(dot(N, Lb), 0.0);
        vec3 col = deep * (amb * 6.0 + moonE * 0.7 + pl);
        vec3 scatB = mix(vec3(0.052, 0.088, 0.090), vec3(0.085, 0.15, 0.14), crest); // 光柱の当たる所は白っぽい水色に
        col += scatB * (beamE * wrapB * (0.30 + 0.5 * crest + 0.35 * texture(uNoise, vX0 * 0.05 + uTime * 0.01).r));
        col += scatCol * (moonE * 0.45 * (0.4 + 0.6 * max(dot(N, uMoonDir), 0.0)) + amb * 1.2);
        col = mix(col, sky, F * 0.92);
        // 月のきらめき（静まった海に散る光の粒）
        vec3 Hm = normalize(uMoonDir + V);
        float nh = max(dot(N, Hm), 0.0);
        float glit = pow(nh, 90.0) * 1.3 + pow(nh, 900.0) * 16.0;
        float tw = texture(uNoise, vX0 * 0.31 + uTime * vec2(0.03, 0.05)).a;
        glit *= 0.55 + 1.4 * smoothstep(0.55, 0.95, tw);
        col += moonE * glit * (0.5 + 0.5 * calm);
        // 光柱の照り返し（レンズが映る）
        vec3 Hb = normalize(Lb + V);
        float nb = max(dot(N, Hb), 0.0);
        col += beamE * (pow(nb, 30.0) * 0.35 + pow(nb, 220.0) * 3.0 + pow(nb, 1200.0) * 16.0);
        // 舟や港の灯りの映り込み（縦にのびる）
        for(int i = 0; i < ${NLIGHT}; i++){
          vec3 dl = uLights[i].xyz - vW; float d2 = dot(dl, dl); vec3 ld = dl * inversesqrt(d2 + 1e-4);
          vec3 Nf = normalize(vec3(N.x * 0.25, N.y, N.z));
          float sp = pow(max(dot(reflect(-V, Nf), ld), 0.0), 220.0) + 0.15 * pow(max(dot(reflect(-V, N), ld), 0.0), 40.0);
          col += uLightCol[i] * (uLights[i].w * sp * 6.0 / (1.0 + d2 * 0.004));
        }
        // ---- 泡
        float jac = vFoam.x;
        float fresh = smoothstep(0.66, 0.18, jac);                       // 砕けたばかりの波頭
        float trail = max(smoothstep(0.70, 0.20, vFoam.y) * 0.62, smoothstep(0.70, 0.20, vFoam.z) * 0.34); // 通りすぎた跡
        vec2 fuv = vX0 + wdir * uTime * 0.25;
        float cell = texture(uNoise, fuv * 0.085).g;                     // 泡の網目
        float cell2 = texture(uNoise, fuv * 0.31 + 0.37).g;
        float blot = texture(uNoise, vX0 * 0.012 + wdir * uTime * 0.004).r;
        // 風の筋（風下へ長く伸びる白い筋）
        vec2 sw = vec2(dot(vX0, wdir), dot(vX0, vec2(-wdir.y, wdir.x)));
        float streak = texture(uNoise, vec2(sw.x * 0.006 + uTime * 0.01, sw.y * 0.085)).b;
        streak = smoothstep(0.60, 0.86, streak) * smoothstep(0.35, 0.65, blot) * storm * (1.0 - smoothstep(120.0, 420.0, dist));
        float amount = fresh * 1.05 + trail * (0.55 + 0.7 * blot) + streak * 0.42 + vCalm.g * 0.8;
        // 岩のまわりの泡
        for(int i = 0; i < ${NROCK}; i++){
          float dr = length(vW.xz - uRocks[i].xy) - uRocks[i].z;
          float sw2 = 0.5 + 0.5 * sin(uTime * 0.9 + float(i) * 2.1 - dr * 0.35);
          amount += smoothstep(5.5 + 3.0 * sw2, 0.0, dr) * (0.35 + 0.55 * storm) * step(0.01, uRocks[i].z);
        }
        amount *= mix(0.35, 1.0, storm) + vCalm.g;
        float pat = cell * 0.62 + cell2 * 0.38;
        float foam = smoothstep(1.02 - amount * 1.15, 1.25 - amount * 0.85, pat + amount * 0.5);
        foam = max(foam, smoothstep(0.75, 1.15, fresh * (0.75 + 0.5 * cell2)));
        // 遠くの泡は平均化
        foam = mix(foam, sat(amount * 0.75), smoothstep(90.0, 320.0, dist));
        vec3 foamCol = vec3(0.90, 0.94, 0.96) * (amb * 1.9 + moonE * (0.45 + 0.55 * max(dot(N, uMoonDir), 0.0)) + beamE * (0.55 + 0.45 * wrapB) + pl * 1.5);
        foamCol *= 0.72 + 0.28 * pat;
        col = mix(col, foamCol, foam);
        // 通りたての残光（金色のきらめきが水面に残って消えていく）
        float sp2 = texture(uNoise, vX0 * 2.3 + uTime * vec2(0.21, -0.13)).a * texture(uNoise, vX0 * 0.9 - uTime * 0.05).a;
        col += vec3(1.0, 0.74, 0.34) * vCalm.b * (0.035 + 1.6 * smoothstep(0.55, 0.8, sp2) * f2) * (1.0 - bc);
        col = applyFog(col, vW);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, mat, rocks };
}

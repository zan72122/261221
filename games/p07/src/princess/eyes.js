// 眼球（角膜のふくらみ・屈折で奥まった虹彩・瞳孔・キャッチライト・まぶたの影）
import * as THREE from '../../lib/three.module.js';
import { GLSL_LIGHT_DECL, sharedUniforms, LIGHT_UNIFORM_NAMES } from '../shared.js';
import { GLSL_EYEDEF, GLSL_LIGHT_FN } from './skin.js';
import { FD } from './facedef.js';

const E = FD.eye;

export function makeEyeGeometry() {
  const NA = 56, NB = 72;
  const pos = [], nor = [], idx = [];
  const rad = (a) => { const t = THREE.MathUtils.smoothstep(a, E.irisAng * 0.15, E.irisAng * 1.22); return E.R + E.cornea * (1 - t); };
  const P = (a, b) => { const r = rad(a); return [Math.sin(a) * Math.cos(b) * r, Math.sin(a) * Math.sin(b) * r, Math.cos(a) * r]; };
  for (let i = 0; i <= NA; i++) {
    // 正面（虹彩まわり）を細かく
    const u = i / NA, a = Math.PI * 0.62 * Math.pow(u, 1.35);
    for (let j = 0; j <= NB; j++) {
      const b = j / NB * Math.PI * 2;
      const p = P(a, b);
      pos.push(p[0], p[1], p[2]);
      // 法線は断面の差分から
      const e = 0.002, p1 = P(Math.max(a - e, 0), b), p2 = P(a + e, b);
      const tx = p2[0] - p1[0], ty = p2[1] - p1[1], tz = p2[2] - p1[2];
      const sx = -Math.sin(b), sy = Math.cos(b), sz = 0;
      let nx = sy * tz - sz * ty, ny = sz * tx - sx * tz, nz = sx * ty - sy * tx;
      nx = -nx; ny = -ny; nz = -nz;
      let l = Math.hypot(nx, ny, nz);
      if (a < 1e-5 || l < 1e-9) { nx = 0; ny = 0; nz = 1; l = 1; }
      nor.push(nx / l, ny / l, nz / l);
    }
  }
  for (let i = 0; i < NA; i++) for (let j = 0; j < NB; j++) {
    const a = i * (NB + 1) + j, b = a + 1, c = a + NB + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export function makeEyeMaterial(faceU, side) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...sharedUniforms(LIGHT_UNIFORM_NAMES), uHeadCenter: faceU.uHeadCenter, uFace: faceU.uFace,
      uSide: { value: side }, uGaze: { value: new THREE.Matrix3() }, uPupil: { value: 0.46 },
      uSockInv: { value: new THREE.Matrix3() }, // 世界 → 眼窩（まぶた基準）の回転
    },
    vertexShader: /* glsl */`
      uniform mat3 uGaze;
      varying vec3 vLocal; varying vec3 vNLocal; varying vec3 vSock; varying vec3 vWPos; varying vec3 vWNor;
      void main(){
        vLocal = position; vNLocal = normal;
        vSock = uGaze * position;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWPos = w.xyz; vWNor = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      ${GLSL_LIGHT_DECL}
      ${GLSL_LIGHT_FN}
      ${GLSL_EYEDEF}
      uniform float uSide; uniform float uPupil; uniform vec4 uFace; uniform mat3 uSockInv; uniform mat3 uGaze;
      varying vec3 vLocal; varying vec3 vNLocal; varying vec3 vSock; varying vec3 vWPos; varying vec3 vWNor;
      const float IRIS_ANG = ${E.irisAng.toFixed(5)};
      float hash1(float n){ return fract(sin(n) * 43758.5453); }
      float noise1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.0 - 2.0*f); return mix(hash1(i), hash1(i + 1.0), f); }
      void main(){
        vec3 N = (vWNor * inversesqrt(max(dot(vWNor, vWNor), 1e-12))); vec3 V = normalize(cameraPosition - vWPos);
        // 眼球ローカルの視線・光
        mat3 w2l = transpose(uGaze) * uSockInv;      // 世界 → 眼球ローカル
        vec3 Vl = normalize(w2l * V);
        vec3 Nl = normalize(vNLocal);
        vec3 Lk; vec3 key = lensIrr(vWPos, Lk);
        vec3 Ll = normalize(w2l * Lk);
        float Ri = EYE_R * sin(IRIS_ANG);
        float zi = EYE_R * cos(IRIS_ANG) - 0.0006;    // 虹彩の面
        // 角膜で屈折して虹彩面へ
        vec3 rd = refract(-Vl, Nl, 1.0 / 1.34);
        float t = (zi - vLocal.z) / min(rd.z, -0.05);
        vec3 Q = vLocal + rd * t;
        float ir = length(Q.xy) / Ri;
        float surfAng = acos(clamp(normalize(vLocal).z, -1.0, 1.0));
        float corneaM = 1.0 - smoothstep(IRIS_ANG * 1.02, IRIS_ANG * 1.12, surfAng);
        // --- 虹彩
        float ang = atan(Q.y, Q.x);
        float fib = noise1(ang * 30.0) * 0.6 + noise1(ang * 77.0 + 9.0) * 0.4;
        float fib2 = noise1(ang * 150.0 + ir * 6.0);
        vec3 cIn = vec3(0.27, 0.36, 0.085), cMid = vec3(0.075, 0.30, 0.125), cOut = vec3(0.018, 0.12, 0.070);
        vec3 iris = mix(cIn, cMid, smoothstep(uPupil, uPupil + 0.26, ir));
        iris = mix(iris, cOut, smoothstep(0.60, 1.0, ir));
        iris *= 0.80 + 0.40 * fib * smoothstep(uPupil, uPupil + 0.2, ir) + 0.12 * fib2;
        float limbal = smoothstep(0.80, 1.0, ir);
        iris *= 1.0 - 0.80 * limbal;
        float pupil = 1.0 - smoothstep(uPupil - 0.035, uPupil + 0.02, ir);
        // 虹彩の照らされ方: 光と反対側が明るくなる（角膜の集光）＋全体の拡散
        vec2 l2 = normalize(Ll.xy + 1e-4);
        float caust = pow(max(dot(normalize(Q.xy + 1e-5), -l2), 0.0), 1.5) * smoothstep(0.2, 0.8, ir) * clamp(length(Ll.xy) * 1.6, 0.0, 1.0);
        float irisLit = max(Ll.z, 0.0) * 0.55 + 0.32 + caust * 1.2;
        vec3 fill = hairFill(vWPos, N) + ambientIrr(N) * 1.5 + uMoonCol * uMoonLocal * 0.35 + vec3(0.75, 0.85, 1.0) * uFlash * 0.8;
        // 髪がともって明るい時も瞳の色が白っぽく飛ばないよう、虹彩に当たる光をなだらかに抑える
        vec3 il = key * irisLit + fill; il *= 1.18 / (1.0 + 0.50 * max(il.r, max(il.g, il.b)));
        vec3 irisCol = iris * il;
        irisCol *= 1.0 - pupil;
        // --- 白目
        vec3 sclera = vec3(0.74, 0.73, 0.72);
        float edge = smoothstep(IRIS_ANG * 1.25, 1.35, surfAng);
        sclera = mix(sclera, vec3(0.80, 0.66, 0.64), edge * 0.55);
        float ndl = dot(N, Lk);
        vec3 scl = sclera * (key * clamp((ndl + 0.45) / 1.45, 0.0, 1.0) * 0.9 + fill * 0.95);
        // 虹彩のふちは白目へやわらかく
        float inIris = (1.0 - smoothstep(0.97, 1.03, ir));
        vec3 col = mix(scl, irisCol, inIris);
        // --- まぶたの影（眼窩の角度で）
        vec3 sp = vSock; sp.x *= uSide;                    // 外側を +x にそろえる
        float th = atan(sp.x, sp.z), ph = asin(clamp(sp.y / length(sp), -1.0, 1.0));
        float s = lidS(th);
        float blink = uSide > 0.0 ? uFace.x : uFace.y;
        float U = lidUpper(s), Lo = lidLower(s);
        float Uc = U - blink * (U - Lo) * 0.94;
        float sh = smoothstep(Uc - 0.30, Uc + 0.02, ph);
        float shL = smoothstep(Lo + 0.10, Lo - 0.02, ph);
        float corner = smoothstep(0.16, 0.0, s) + smoothstep(0.86, 1.0, s);
        col *= (1.0 - 0.62 * sh) * (1.0 - 0.25 * shL) * (1.0 - 0.30 * corner);
        // --- 反射（キャッチライト）
        vec3 R = reflect(-V, N);
        float spec = pow(max(dot(R, Lk), 0.0), 900.0) * 34.0 + pow(max(dot(R, Lk), 0.0), 90.0) * 0.9;
        vec3 hl = key * spec * (0.35 + 0.65 * corneaM);
        // 見かけのキャッチライト（カメラの左上の大きな窓と、右下の小さな照り返し）: 光の向きに関わらず瞳に光が入る
        vec3 cr = normalize(cross(vec3(0.0, 1.0, 0.0), V));
        vec3 cu = cross(V, cr);
        float c1 = smoothstep(0.9760, 0.9840, dot(R, normalize(V - cr * 0.30 + cu * 0.36)));
        float c2 = smoothstep(0.9930, 0.9965, dot(R, normalize(V + cr * 0.24 - cu * 0.27)));
        vec3 catchC = min(fill * 3.2 + key * 1.1 + vec3(0.030, 0.034, 0.042), vec3(3.0));
        hl += catchC * (c1 + c2 * 0.45) * corneaM;
        // 髪の光の映りこみ（上のほうに広く）と空
        vec3 hd = normalize(uHeadCenter + vec3(0.0, 0.16, 0.05) - vWPos);
        float soft = smoothstep(0.80, 0.97, dot(R, normalize(hd + V * 0.9)));
        hl += HAIR_GLOW_COL * uHairGlow * soft * 0.16 * corneaM;
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        hl += (uAmbSky * 1.6 + uMoonCol * uMoonLocal * 0.25) * fres;
        // 月の小さな映りこみ
        hl += uMoonCol * uMoonLocal * pow(max(dot(R, uMoonDir), 0.0), 500.0) * 10.0;
        col += hl * (1.0 - 0.75 * sh);
        // 下まぶたの涙の線
        col += (key * 0.25 + fill * 0.35) * (1.0 - smoothstep(0.0, 0.035, abs(ph - Lo - 0.015))) * 0.35 * smoothstep(0.1, 0.4, s) * (1.0 - smoothstep(0.7, 0.98, s));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

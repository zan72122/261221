// 眼球（虹彩の模様・角膜のふくらみと屈折・映りこみ・まぶたの影）
import { THREE, makeMat, GLSL_COMMON } from '../gl.js';
import { RIG, GLSL_RIG } from './rig.js';
import { EYE, LID } from './def.js';

const f = (x) => { const s = String(x); return /[.e]/.test(s) ? s : s + '.0'; };
const IRIS_ANG = Math.asin(EYE.irisR / EYE.r);
const Z_LIMB = Math.sqrt(EYE.r * EYE.r - EYE.irisR * EYE.irisR);
const RC = 0.0150;                                  // 角膜の球の半径
const Z_CORNEA = Z_LIMB - Math.sqrt(RC * RC - EYE.irisR * EYE.irisR);

export function buildEyes() {
  const geo = new THREE.SphereGeometry(EYE.r, 72, 56);
  geo.rotateX(Math.PI / 2);   // 極を +Z（目の軸）へ
  const group = new THREE.Group();
  const eyes = [];
  for (const side of [1, -1]) {
    const mat = makeMat({
      uniforms: { ...RIG, uSide: { value: side }, uGaze: { value: new THREE.Vector2(0, 0) }, uPupil: { value: 1.0 }, uLidShade: { value: 1.0 } },
      vertexShader: /* glsl */`
        ${GLSL_COMMON}
        ${GLSL_RIG}
        uniform float uSide; uniform vec2 uGaze;
        varying vec3 vW, vLocal, vSock, vBx, vBy, vBz;
        mat3 rotYX(float yaw, float pitch){ float cy = cos(yaw), sy = sin(yaw), cx = cos(pitch), sx = sin(pitch);
          return mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy) * mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx); }
        void main(){
          // 角膜のふくらみ
          vec3 p = position; float a = acos(clamp(p.z / EYE_R, -1.0, 1.0));
          float bulge = ${f(Z_CORNEA + RC - EYE.r)} * smoothstep(${f(IRIS_ANG * 1.12)}, ${f(IRIS_ANG * 0.25)}, a);
          p += normalize(p) * bulge;
          vLocal = p;
          // 視線（外向きの軸 + 視線の角度）。右目は左右を鏡うつしにしない: 視線は同じ向き
          mat3 R = rotYX(uSide * EYE_TOE + uGaze.x, -uGaze.y);
          vec3 q = R * p;
          // まぶたの影のための座標（視線で回さない・鏡うつしの目の局所）
          mat3 T = rotYX(uSide * EYE_TOE, 0.0);
          vec3 s = transpose(T) * q; vSock = vec3(uSide * s.x, s.y, s.z);
          vec3 c = vec3(uSide * EYE_C.x, EYE_C.y, EYE_C.z);
          vec3 hp = q + c, n0 = vec3(0.0, 1.0, 0.0);
          vec3 bx = R[0], by = R[1], bz = R[2], o = c, d0 = vec3(0.0, 1.0, 0.0);
          rigHead(hp, d0);
          vec3 t;
          t = c; rigHead(t, bx); t = c; rigHead(t, by); t = c; rigHead(t, bz);
          mat3 mm = mat3(modelMatrix);
          vBx = normalize(mm * bx); vBy = normalize(mm * by); vBz = normalize(mm * bz);
          vec4 wp = modelMatrix * vec4(hp, 1.0);
          vW = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        ${GLSL_COMMON}
        uniform float uSide, uPupil, uLidShade; uniform vec2 uBlink;
        varying vec3 vW, vLocal, vSock, vBx, vBy, vBz;
        const float EYE_R = ${f(EYE.r)}; const float IRIS_R = ${f(EYE.irisR)};
        float arch(float t, float p, float q){ return pow(max(sin(PI * pow(clamp(t, 0.0, 1.0), p)), 0.0), q); }
        void main(){
          mat3 B = mat3(normalize(vBx), normalize(vBy), normalize(vBz));   // 目の局所 → 世界
          vec3 vw = normalize(cameraPosition - vW);
          vec3 vl = transpose(B) * vw;                                    // 目の局所での視線
          vec3 pl = vLocal;
          vec3 nS = normalize(pl);                                        // 白目の法線
          vec3 nC = normalize(pl - vec3(0.0, 0.0, ${f(Z_CORNEA)}));       // 角膜の法線
          float rr = length(pl.xy);
          float cm = 1.0 - smoothstep(IRIS_R * 0.96, IRIS_R * 1.10, rr);  // 角膜のところ
          cm *= step(0.0, pl.z);
          vec3 nl = normalize(mix(nS, nC, cm));
          // 屈折して虹彩の面に当たる所
          vec3 rf = refract(-vl, nl, 1.0 / 1.34);
          float zi = ${f(Z_LIMB - 0.0012)};
          float tt = (pl.z - zi) / max(-rf.z, 0.15);
          vec2 uv = (pl.xy + rf.xy * tt * cm) / IRIS_R;
          float r = length(uv), ang = atan(uv.y, uv.x);
          // --- 虹彩 ---
          float pr = ${f(EYE.pupilR / EYE.irisR)} * uPupil;
          vec3 green1 = vec3(0.070, 0.30, 0.095), green2 = vec3(0.30, 0.62, 0.16), gold = vec3(0.78, 0.66, 0.20), ringc = vec3(0.012, 0.055, 0.028);
          float fib = vnoise2(vec2(ang * 9.0, r * 2.2)) * 0.55 + vnoise2(vec2(ang * 26.0, r * 5.0 + 3.0)) * 0.30 + vnoise2(vec2(ang * 61.0, r * 9.0)) * 0.15;
          float fib2 = vnoise2(vec2(ang * 14.0 + 20.0, r * 1.4));
          float k = smoothstep(pr, 1.0, r);
          vec3 iris = mix(green2, green1, smoothstep(0.25, 0.95, k + (fib - 0.5) * 0.35));
          iris = mix(iris, gold, (1.0 - smoothstep(0.0, 0.42, k)) * (0.50 + 0.5 * fib2));       // 瞳孔のまわりの金色
          iris *= 0.72 + 0.60 * fib;
          iris = mix(iris, ringc, smoothstep(0.80, 0.99, r));                                    // ふちの濃い輪
          float pupil = 1.0 - smoothstep(pr - 0.035, pr + 0.035, r);
          // 虹彩の光: すりばち状の法線（光の反対側が明るくなる）
          vec3 nI = normalize(vec3(-uv * 0.62, 1.0));
          vec3 sunL = transpose(B) * uSunDir, keyL = transpose(B) * uKeyDir;
          float sh = sunShadow(vW, B * nS, 2.0);
          vec3 lightI = uSunCol * saturate(dot(nI, sunL)) * sh * 0.7 + uKeyCol * (0.35 + 0.95 * saturate(dot(nI, keyL))) + ambientLight(B * nS) * 1.15;
          vec3 irisCol = iris * lightI * (1.0 - pupil) * 1.55;
          // --- 白目 ---
          vec3 scl = vec3(0.93, 0.915, 0.895);
          scl = mix(scl, vec3(0.80, 0.83, 0.90), smoothstep(1.35, 1.02, r) * 0.38);              // 虹彩のきわは少し青い
          scl = mix(scl, vec3(0.93, 0.70, 0.66), smoothstep(0.45, 0.95, abs(nS.x)) * 0.30);       // 目頭・目じりは赤み
          vec3 nw = B * nS;
          vec3 lightS = uSunCol * saturate(dot(nw, uSunDir) * 0.6 + 0.4) * sh * 0.55 + uKeyCol * saturate(dot(nw, uKeyDir) * 0.55 + 0.45) + ambientLight(nw) * 1.0;
          vec3 sclCol = scl * lightS * 0.86;
          float irisMask = 1.0 - smoothstep(0.955, 1.035, r);
          irisMask *= step(0.0, pl.z);
          vec3 col = mix(sclCol, irisCol, irisMask);
          // --- まぶたの影 ---
          float rq = length(vSock);
          float th = atan(vSock.x, vSock.z), ph = asin(clamp(vSock.y / rq, -1.0, 1.0));
          float t = (th - (${f(LID.thIn)})) / (${f(LID.thOut - LID.thIn)});
          float base = mix(${f(LID.phIn)}, ${f(LID.phOut)}, t);
          float pu = base + ${f(LID.upA)} * arch(t, ${f(LID.upP)}, ${f(LID.upQ)});
          float plo = base - ${f(LID.loA)} * arch(t, ${f(LID.loP)}, ${f(LID.loQ)});
          float pc = base - ${f(LID.closeA)} * arch(t, 1.0, 0.9);
          float bl = uSide < 0.0 ? uBlink.y : uBlink.x;
          pu = mix(pu, pc, bl);
          float du = pu - ph, dl = ph - plo;
          float lidSh = mix(0.30, 1.0, smoothstep(-0.02, 0.34, du)) * mix(0.72, 1.0, smoothstep(0.0, 0.12, dl));
          lidSh *= mix(0.62, 1.0, smoothstep(0.0, 0.16, t) * (1.0 - smoothstep(0.86, 1.0, t)));
          col *= mix(1.0, lidSh, uLidShade);
          // --- 映りこみ ---
          vec3 nwC = normalize(B * nl);
          vec3 R = reflect(-vw, nwC);
          vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 c1 = normalize(vw + camU * 0.50 - camR * 0.40), c2 = normalize(vw - camU * 0.36 + camR * 0.44);
          float h1 = smoothstep(0.9920, 0.9968, dot(R, c1)), h2 = smoothstep(0.9975, 0.9992, dot(R, c2));
          float fres = 0.04 + 0.96 * pow(1.0 - saturate(dot(nwC, vw)), 5.0);
          vec3 spec = (uKeyCol * 3.2 + ambientLight(R) * 2.0) * (h1 * 1.0 + h2 * 0.55) * lidSh;
          // 太陽のするどい光
          vec3 hs = normalize(vw + uSunDir); float nh = saturate(dot(nwC, hs));
          spec += uSunCol * pow(nh, 900.0) * 6.0 * sh;
          // 空の映り（うっすら）
          spec += ambientLight(R) * fres * 0.8 * lidSh;
          col += spec * mix(0.55, 1.0, cm);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    group.add(mesh);
    eyes.push({ side, mesh, mat });
  }
  return {
    group, eyes,
    // 視線（ラジアン。yaw: 姫の左が＋, pitch: 上が＋）。少し寄り目にして近くを見る
    setGaze(yaw, pitch, verge = 0.02) {
      for (const e of eyes) e.mat.uniforms.uGaze.value.set(yaw - e.side * verge, pitch);
    },
  };
}

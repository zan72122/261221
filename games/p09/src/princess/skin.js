// 肌（顔・首・胸もと）のマテリアル
import { THREE, makeMat, GLSL_COMMON } from '../gl.js';
import { RIG, GLSL_RIG } from './rig.js';

const sc = (r, g, b) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);

export const GLSL_SKIN_LIGHT = /* glsl */`
// 肌の光: 赤い成分ほど奥まで回りこむ
vec3 skinWrap(float ndl){ vec3 w = vec3(0.46, 0.26, 0.18); vec3 d = saturate((vec3(ndl) + w) / (1.0 + w)); return d * d * (3.0 - 2.0 * d) * (1.0 + w * 0.25); }
float ggx(float nh, float a){ float a2 = a * a; float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
float specTerm(vec3 n, vec3 v, vec3 l, float rough, float f0){
  vec3 h = normalize(v + l); float nh = saturate(dot(n, h)), nl = saturate(dot(n, l)), nv = saturate(dot(n, v)) + 1e-3, vh = saturate(dot(v, h));
  float a = rough * rough; float D = ggx(nh, a); float k = a * 0.5 + 0.02;
  float Gv = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  float F = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  return D * Gv * F * 0.25 * nl;
}
vec3 skinShade(vec3 alb, vec3 n, vec3 v, vec3 wp, float ao, float aoWide, float thin, float rough, float specAmt){
  float sh = sunShadow(wp, n, 2.2);
  vec3 shc = pow(vec3(sh), vec3(1.0, 1.5, 2.1));           // 影のふちが赤くにじむ
  float ndl = dot(n, uSunDir);
  vec3 col = alb * skinWrap(ndl) * uSunCol * shc;
  float ndk = dot(n, uKeyDir);
  float keyOcc = mix(0.45, 1.0, aoWide) * mix(0.6, 1.0, ao);
  col += alb * skinWrap(ndk) * uKeyCol * keyOcc;
  vec3 bl = uBouncePos - wp; float bd = length(bl); bl /= bd;
  col += alb * skinWrap(dot(n, bl)) * uBounceCol * (1.0 / (1.0 + bd * bd)) * mix(0.5, 1.0, aoWide);
  vec3 aoc = mix(vec3(0.52, 0.26, 0.20), vec3(1.0), ao) * mix(0.62, 1.0, aoWide);   // くぼみは赤茶に沈む
  col += alb * ambientLight(n) * aoc;
  // 逆光で薄いところが透ける
  float back = pow(saturate(dot(v, -uSunDir) * 0.5 + 0.5), 3.0);
  col += vec3(1.0, 0.30, 0.18) * uSunCol * thin * back * 0.22 * mix(0.3, 1.0, sh);
  // つや（2つの山）
  float s1 = specTerm(n, v, uSunDir, rough, 0.03) * sh, s2 = specTerm(n, v, uKeyDir, rough * 1.1, 0.03) * keyOcc;
  col += (uSunCol * s1 + uKeyCol * s2) * specAmt * ao;
  // ふちのうぶ毛の光
  float fr = pow(1.0 - saturate(dot(n, v)), 3.5);
  col += fr * (ambientLight(-v) * 0.25 + uSunCol * 0.10 * pow(saturate(dot(-v, uSunDir) * 0.5 + 0.5), 2.0) * sh) * ao;
  return col;
}`;

export function makeSkinMaterial(extra, opt = {}) {
  const ms = extra.morphScale || {};
  const hasMorph = !!ms.smile;
  return makeMat({
    uniforms: {
      ...RIG,
      uLidScale: { value: extra.lidScale || 1.2 },
      uMS: { value: new THREE.Vector2(ms.smile || 0, ms.oh || 0) },
      uSkin: { value: sc(253, 216, 194) }, uSkinDeep: { value: sc(236, 162, 142) },
      uLip: { value: sc(222, 104, 118) }, uBlushC: { value: sc(248, 140, 142) },
    },
    defines: hasMorph ? { MORPH: 1 } : {},
    vertexShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_RIG}
      attribute vec4 aMask, aAux; attribute vec2 aLid;
      #ifdef MORPH
      attribute vec4 aD_smile, aN_smile, aD_oh, aN_oh; uniform vec2 uMS;
      #endif
      uniform float uLidScale;
      varying vec3 vN, vW, vRest; varying vec4 vMask; varying vec3 vAux;
      void main(){
        vec3 p = position, n = normalize(normal.xyz), r = position;
        #ifdef MORPH
        p += aD_smile.xyz * (uMS.x * uSmile) + aD_oh.xyz * (uMS.y * uOh);
        n = normalize(n + aN_smile.xyz * (2.0 * uSmile) + aN_oh.xyz * (2.0 * uOh));
        #endif
        p += browShift(r);
        float bl = r.x < 0.0 ? uBlink.y : uBlink.x, lo = r.x < 0.0 ? uLidLo.y : uLidLo.x;
        float ang = (aLid.x * bl + aLid.y * (lo + bl * 0.9)) * uLidScale;
        if (abs(ang) > 1e-5) lidRotate(p, n, ang);
        rigSkin(p, n, r);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vW = wp.xyz; vN = normalize(mat3(modelMatrix) * n); vRest = r; vMask = aMask; vAux = aAux.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_SKIN_LIGHT}
      uniform vec3 uSkin, uSkinDeep, uLip, uBlushC;
      uniform vec2 uBlink;
      ${''}
      const vec3 EYE_C = vec3(${RIGNUM('x')}, ${RIGNUM('y')}, ${RIGNUM('z')});
      varying vec3 vN, vW, vRest; varying vec4 vMask; varying vec3 vAux;
      void main(){
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
        float lips = vMask.x, blush = vMask.y, warm = vMask.z, thin = vMask.w;
        float ao = vAux.x, aoWide = vAux.y;
        vec3 alb = uSkin;
        // ごく弱い色むら
        float mott = vnoise3(vRest * 260.0) * 0.5 + vnoise3(vRest * 90.0) * 0.5;
        alb *= mix(vec3(0.985, 0.97, 0.965), vec3(1.01, 1.0, 1.0), mott);
        alb = mix(alb, uBlushC, blush * 0.52);
        alb = mix(alb, uSkinDeep, warm * 0.30);
        // 目のまわり（式で描く）: まつ毛の生えぎわ・二重の線・うすい影
        ${EYE_DETAIL}
        // 生えぎわのうぶ毛（細い金色のすじでぼかす）
        float hl = vAux.z;
        float fuzz = vnoise2(vec2(atan(vRest.x, vRest.z + 0.012) * 260.0, vRest.y * 30.0));
        alb = mix(alb, vec3(0.62, 0.40, 0.17), saturate(hl * (0.35 + 0.75 * fuzz) - 0.08) * 0.75);
        float lipTex = 0.92 + 0.08 * vnoise2(vec2(vRest.x * 900.0, vRest.y * 240.0));
        alb = mix(alb, uLip * lipTex, lips * 0.92);
        float rough = mix(0.50, 0.30, lips), specAmt = mix(0.75, 1.6, lips);
        vec3 col = skinShade(alb, n, v, vW, ao, aoWide, thin, rough, specAmt);
        gl_FragColor = vec4(col, 1.0);
      }`,
    ...opt,
  });
}

import { EYE, LID } from './def.js';
function RIGNUM(k) { const s = String(EYE[k]); return /[.e]/.test(s) ? s : s + '.0'; }
const f = (x) => { const s = String(x); return /[.e]/.test(s) ? s : s + '.0'; };
// 肌のフラグメントで目のまわりを描く（残りの定数は def.js から）
const EYE_DETAIL = /* glsl */`
  {
    float sd = vRest.x < 0.0 ? -1.0 : 1.0;
    vec3 q = vec3(sd * (vRest.x - sd * EYE_C.x), vRest.y - EYE_C.y, vRest.z - EYE_C.z);
    float ct = cos(${f(EYE.toe)}), st = sin(${f(EYE.toe)});
    q = vec3(q.x * ct - q.z * st, q.y, q.x * st + q.z * ct);
    float rq = length(q);
    if (q.z > 0.0 && rq < ${f(EYE.r + 0.03)}) {
      float th = atan(q.x, q.z), ph = asin(clamp(q.y / rq, -1.0, 1.0));
      float t = (th - (${f(LID.thIn)})) / (${f(LID.thOut - LID.thIn)});
      float tc = clamp(t, 0.0, 1.0);
      float base = mix(${f(LID.phIn)}, ${f(LID.phOut)}, t);
      float pu = base + ${f(LID.upA)} * pow(max(sin(PI * pow(tc, ${f(LID.upP)})), 0.0), ${f(LID.upQ)});
      float pl = base - ${f(LID.loA)} * pow(max(sin(PI * pow(tc, ${f(LID.loP)})), 0.0), ${f(LID.loQ)});
      float near = 1.0 - smoothstep(${f(EYE.r + 0.004)}, ${f(EYE.r + 0.014)}, rq);
      float du = ph - pu, dl = pl - ph;
      float inT = smoothstep(-0.03, 0.05, t) * (1.0 - smoothstep(1.02, 1.12, t));
      float inW = smoothstep(-0.03, 0.05, t) * (1.0 - smoothstep(1.10, 1.22, t));
      // 上まぶたの生えぎわ（濃い茶）: 目じりへ向かって太く、少しはね上げる
      float wing = smoothstep(0.55, 1.0, t);
      float lw = mix(0.080, 0.150, wing) * (1.0 - 0.45 * smoothstep(1.0, 1.2, t));
      float duW = du - 0.10 * smoothstep(0.95, 1.2, t);     // 目じりで少しはね上げる
      float line = (1.0 - smoothstep(lw * 0.55, lw, duW)) * step(-0.05, du) * inW * near;
      alb = mix(alb, vec3(0.034, 0.018, 0.014), line * 0.97);
      // まぶたのふち（粘膜）はうすい桃色
      float rim = (1.0 - smoothstep(${f(EYE.r + 0.0002)}, ${f(EYE.r + 0.0017)}, rq)) * step(du, 0.02);
      alb = mix(alb, vec3(0.92, 0.55, 0.52), rim * 0.55 * (1.0 - line));
      // 二重の線
      float cr = du - mix(0.115, 0.150, sin(PI * tc));
      float crease = exp(-cr * cr / (0.011 * 0.011)) * inT * near * smoothstep(0.04, 0.2, tc) * (1.0 - smoothstep(0.86, 1.0, tc));
      alb *= mix(vec3(1.0), vec3(0.72, 0.50, 0.46), crease * 0.55);
      // まぶたのうすい色（桃〜茶）
      float shadow = (1.0 - smoothstep(0.0, 0.30, du)) * step(0.0, du) * inT * near;
      alb = mix(alb, vec3(0.80, 0.50, 0.46), shadow * 0.30);
      // 下まぶたのきわ
      float lline = (1.0 - smoothstep(0.0, 0.022, dl)) * step(-0.03, dl) * inT * near * smoothstep(0.25, 0.8, t);
      alb = mix(alb, vec3(0.42, 0.24, 0.20), lline * 0.50);
      float under = (1.0 - smoothstep(0.0, 0.22, dl)) * step(0.0, dl) * inT * near;
      alb = mix(alb, vec3(0.93, 0.62, 0.58), under * 0.14);
    }
  }`;

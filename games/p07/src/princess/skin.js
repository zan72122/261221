// 肌・眉・まつ毛のマテリアルと、顔の変形（瞬き・笑顔・眉・首のねじれ）の共通 GLSL
import * as THREE from '../../lib/three.module.js';
import { GLSL_LIGHT_DECL, sharedUniforms, LIGHT_UNIFORM_NAMES } from '../shared.js';
import { FD } from './facedef.js';

const E = FD.eye;
const f = (x) => { const s = Number(x).toFixed(6); return s.includes('.') ? s : s + '.0'; };

// 顔の状態（姫 1 人ぶんを全マテリアルで共有）
export function makeFaceUniforms() {
  return {
    uHeadQ: { value: new THREE.Vector4(0, 0, 0, 1) },
    uHeadPivot: { value: new THREE.Vector3(...FD.headPivot) },
    uFace: { value: new THREE.Vector4(0, 0, 0.25, 0.1) },   // 瞬き左, 瞬き右, 笑顔, 目を細める
    uFace2: { value: new THREE.Vector4(0, 0, 0, 0) },        // 眉上げ, 眉頭上げ, 口すぼめ, 息(胸)
    uHeadFwd: { value: new THREE.Vector3(0, 0, 1) },         // 頭の正面（世界）
    uHeadUp: { value: new THREE.Vector3(0, 1, 0) },
    uHeadCenter: { value: new THREE.Vector3(0, 1.4, 0) },    // 頭の中心（世界）
  };
}

// 目の角度・まぶたの曲線（GLSL）
export const GLSL_EYEDEF = /* glsl */`
const vec3 EYE_C = vec3(${f(E.x)}, ${f(E.y)}, ${f(E.z)});
const float EYE_R = ${f(E.R)};
const float EYE_TOE = ${f(E.toe)};
const float LID_T = ${f(E.lidT)};
const float TH_IN = ${f(E.thIn)}; const float TH_OUT = ${f(E.thOut)};
const float PH_IN = ${f(E.phIn)}; const float PH_OUT = ${f(E.phOut)};
const float LID_HU = ${f(E.Hu)}; const float LID_HL = ${f(E.Hl)};
float lidS(float th){ return (th - TH_IN) / (TH_OUT - TH_IN); }
float lidUpper(float s){ s = clamp(s, 0.0, 1.0); float x = abs(2.0*pow(s, 0.90) - 1.0); return mix(PH_IN, PH_OUT, s) + LID_HU * pow(max(1.0 - pow(x, 2.3), 0.0), 0.80); }
float lidLower(float s){ s = clamp(s, 0.0, 1.0); float x = abs(2.0*pow(s, 1.12) - 1.0); return mix(PH_IN, PH_OUT, s) - LID_HL * pow(max(1.0 - pow(x, 2.0), 0.0), 0.90); }
// 左目の枠での (水平角, 高さ角, 半径)。右目は x を反転して渡す
vec3 eyeAngles(vec3 p){
  vec3 v = p - EYE_C; float ct = cos(EYE_TOE), st = sin(EYE_TOE);
  float lx = v.x*ct - v.z*st, lz = v.x*st + v.z*ct; float r = length(vec3(lx, v.y, lz));
  return vec3(atan(lx, lz), asin(clamp(v.y / max(r, 1e-5), -1.0, 1.0)), r);
}
`;

// 頂点の変形。使う側は position/normal を渡し、aLid（上まぶた移動角, 下まぶた移動角）を与える
export const GLSL_DEFORM = /* glsl */`
uniform vec4 uHeadQ; uniform vec3 uHeadPivot; uniform vec4 uFace; uniform vec4 uFace2;
${GLSL_EYEDEF}
const float NECK0 = ${f(FD.neckW0)}; const float NECK1 = ${f(FD.neckW1)}; const float HEAD_S = ${f(FD.headScale)};
vec3 qrot(vec4 q, vec3 v){ return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
vec3 lidRotV(vec3 q, float ang, float side){
  q.x *= side;
  vec3 ax = vec3(cos(EYE_TOE), 0.0, -sin(EYE_TOE));
  float c = cos(ang), s = sin(ang);
  q = q*c + cross(ax, q)*s + ax*dot(ax, q)*(1.0 - c);
  q.x *= side; return q;
}
vec3 lidRotP(vec3 p, float ang, float side){
  vec3 c = vec3(EYE_C.x*side, EYE_C.y, EYE_C.z);
  return c + lidRotV(p - c, ang, side);
}
float gs(vec3 a, vec3 c, vec3 r){ vec3 d = (a - c)/r; return exp(-dot(d, d)); }
vec3 faceMorph(vec3 p){
  float sx = p.x >= 0.0 ? 1.0 : -1.0; vec3 a = vec3(abs(p.x), p.y, p.z);
  vec3 d = vec3(0.0);
  float smile = uFace.z;
  d += smile * gs(a, vec3(0.0205, -0.0655, 0.0790), vec3(0.0150)) * vec3(0.0040, 0.0044, -0.0024);   // 口角
  d += smile * gs(a, vec3(0.0400, -0.0400, 0.0600), vec3(0.0230)) * vec3(0.0010, 0.0030, 0.0022);    // 頬
  d += smile * gs(a, vec3(0.0, -0.0690, 0.0920), vec3(0.011, 0.007, 0.012)) * vec3(0.0, -0.0004, -0.0010); // 唇の中央は少し引く
  d += uFace2.x * gs(a, vec3(0.0340, 0.0235, 0.0800), vec3(0.030, 0.0135, 0.030)) * vec3(0.0, 0.0045, 0.0004); // 眉上げ
  d += uFace2.y * gs(a, vec3(0.0135, 0.0190, 0.0860), vec3(0.0130)) * vec3(0.0, 0.0036, 0.0);                  // 眉頭上げ
  d += uFace2.z * gs(a, vec3(0.0200, -0.0670, 0.0800), vec3(0.012)) * vec3(-0.0032, -0.0008, 0.0012);          // 口すぼめ
  d += uFace2.z * gs(a, vec3(0.0, -0.0670, 0.0930), vec3(0.010, 0.008, 0.01)) * vec3(0.0, 0.0, 0.0014);
  // 形の補正（参照イメージとの見比べ）: あごの横をふっくら、あご先を短く、頬を丸く
  float mid = smoothstep(0.0, 0.014, a.x);
  d += gs(a, vec3(0.0430, -0.0740, 0.0480), vec3(0.026, 0.024, 0.032)) * vec3(0.0050 * mid, 0.0008, 0.0022);
  d += gs(a, vec3(0.0, -0.1030, 0.0700), vec3(0.030, 0.020, 0.030)) * vec3(0.0, 0.0036, -0.0008);
  d += gs(a, vec3(0.0460, -0.0450, 0.0580), vec3(0.022)) * vec3(0.0014 * mid, 0.0, 0.0022);
  d.x *= sx;
  return p + d;
}
// p, n を変形する。lid = (上まぶた, 下まぶた) の移動角 [rad]
void faceDeform(inout vec3 p, inout vec3 n, vec2 lid, float headW){
  float side = p.x >= 0.0 ? 1.0 : -1.0;
  float blink = side > 0.0 ? uFace.x : uFace.y;
  float ang = blink * lid.x - (blink * 0.06 + uFace.w * 0.22) * lid.y;
  if (abs(ang) > 1e-5){ p = lidRotP(p, ang, side); n = lidRotV(n, ang, side); }
  // モーフ（法線は差分で）
  n = normalize(n + vec3(1e-6));
  vec3 t1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(n, t1);
  const float e = 0.0012;
  vec3 m0 = faceMorph(p), m1 = faceMorph(p + t1*e), m2 = faceMorph(p + t2*e);
  n = normalize(cross(m1 - m0, m2 - m0));
  p = m0;
  // 目の下のふくらみとくぼみの陰影をやわらげる（くまに見えないよう、法線を丸い頬の向きへ寄せる）
  float uw = gs(vec3(abs(p.x), p.y, p.z), vec3(0.0320, -0.0300, 0.0740), vec3(0.0210, 0.0105, 0.0220));
  n = normalize(mix(n, normalize(p - vec3(0.0, -0.0300, -0.0100)), 0.62 * uw));
  // 頭の回転（首は重みでねじる）
  vec4 q = normalize(mix(vec4(0.0, 0.0, 0.0, 1.0), uHeadQ, headW));
  p = uHeadPivot + qrot(q, (p - uHeadPivot) * mix(1.0, HEAD_S, headW)); n = qrot(q, n);
}
float neckWeight(float y){ return smoothstep(NECK0, NECK1, y); }
`;

// 近景の共通ライティング（肌・目・髪・布で使い回す部品）
export const GLSL_LIGHT_FN = /* glsl */`
uniform vec3 uHeadCenter;
const vec3 HAIR_GLOW_COL = vec3(1.0, 0.72, 0.36);
// 髪の発光がまわりを照らす補助光（頭のまわりから回り込む）
vec3 hairFill(vec3 p, vec3 n){
  vec3 d = uHeadCenter + vec3(0.0, -0.10, 0.0) - p; float l = length(d);
  float w = 0.62 + 0.38 * dot(n, d / max(l, 1e-4)) * -1.0;          // 頭の外向きの面ほど当たる（髪は外側にある）
  float up = 0.75 + 0.25 * n.y;
  float fall = 1.0 / (1.0 + l*l*2.2);
  return HAIR_GLOW_COL * uHairGlow * (0.72 * w * up) * (0.35 + 0.65*fall) ;
}
float ggx(float nh, float a){ float a2 = a*a; float d = nh*nh*(a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
`;

const BROW = FD.brow;
const GLSL_SKIN_FRAG = /* glsl */`
precision highp float;
${GLSL_LIGHT_DECL}
${GLSL_LIGHT_FN}
${GLSL_EYEDEF}
uniform vec3 uHeadFwd; uniform vec3 uHeadUp;
uniform float uFaceMode; // 1=顔つき, 0=体の肌
uniform float uWet; uniform float uDbg;
varying vec3 vWPos; varying vec3 vWNor; varying vec3 vRest; varying vec4 vMask;

float hash3(vec3 p){ p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float sdSeg(vec2 p, vec2 a, vec2 b, out float h){ vec2 pa = p - a, ba = b - a; h = clamp(dot(pa, ba)/dot(ba, ba), 0.0, 1.0); return length(pa - ba*h); }
// 眉の塗り（毛の下地）
float browMask(vec3 r){
  vec2 p = vec2(abs(r.x), r.y);
  vec2 b0 = vec2(${f(BROW.pts[0][0])}, ${f(BROW.pts[0][1])}), b1 = vec2(${f(BROW.pts[1][0])}, ${f(BROW.pts[1][1])}), b2 = vec2(${f(BROW.pts[2][0])}, ${f(BROW.pts[2][1])}), b3 = vec2(${f(BROW.pts[3][0])}, ${f(BROW.pts[3][1])});
  float h; float m = 0.0;
  float d = sdSeg(p, b0, b1, h); m = max(m, 1.0 - smoothstep(0.55, 1.05, d / (0.5*mix(${f(BROW.th[0])}, ${f(BROW.th[1])}, h))));
  d = sdSeg(p, b1, b2, h);       m = max(m, 1.0 - smoothstep(0.55, 1.05, d / (0.5*mix(${f(BROW.th[1])}, ${f(BROW.th[2])}, h))));
  d = sdSeg(p, b2, b3, h);       m = max(m, 1.0 - smoothstep(0.55, 1.05, d / (0.5*mix(${f(BROW.th[2])}, ${f(BROW.th[3])}, h))));
  return m * step(0.05, r.z);
}
void main(){
  vec3 N = (vWNor * inversesqrt(max(dot(vWNor, vWNor), 1e-12))); vec3 V = normalize(cameraPosition - vWPos);
  float lip = vMask.x, ao = vMask.y, thin = vMask.z;
  vec3 r = vRest; vec3 a = vec3(abs(r.x), r.y, r.z);
  // --- 色
  vec3 base = vec3(0.900, 0.640, 0.530);
  float n1 = vnoise(r * 380.0), n2 = vnoise(r * 1400.0);
  base *= 0.97 + 0.05 * n1;
  float blush = 0.0, lashLine = 0.0, shadow = 0.0, brow = 0.0, frk = 0.0, lipM = 0.0, nost = 0.0;
  if (uFaceMode > 0.5) {
    blush = 0.92 * exp(-dot((a - vec3(0.0425, -0.0395, 0.0600)) / vec3(0.023, 0.018, 0.03), (a - vec3(0.0425, -0.0395, 0.0600)) / vec3(0.023, 0.018, 0.03)));
    blush += 0.24 * exp(-dot((r - vec3(0.0, -0.0425, 0.103)) / 0.011, (r - vec3(0.0, -0.0425, 0.103)) / 0.011));   // 鼻先
    blush += 0.16 * exp(-dot((r - vec3(0.0, -0.094, 0.075)) / 0.016, (r - vec3(0.0, -0.094, 0.075)) / 0.016));     // あご
    blush += 0.28 * smoothstep(0.066, 0.080, a.x) * step(a.z, 0.03);                                                // 耳
    // そばかす
    vec2 fp = r.xy * 900.0; vec2 fi = floor(fp); float fh = hash3(vec3(fi, 3.0));
    vec2 fc = fi + 0.5 + (vec2(hash3(vec3(fi, 7.0)), hash3(vec3(fi, 11.0))) - 0.5) * 0.6;
    float fmx = a.x / 0.036, fmy = (r.y + 0.030) / 0.013; float fm = exp(-fmx*fmx - fmy*fmy) * step(0.06, r.z);
    frk = (1.0 - smoothstep(0.16, 0.34, length(fp - fc))) * step(0.62, fh) * fm * 0.36;
    // まぶたのふちの線・アイシャドウ
    vec3 ea = eyeAngles(a);
    if (ea.z < EYE_R + 0.016) {
      float s = lidS(ea.x); float U = lidUpper(s), Lo = lidLower(s);
      float inS = smoothstep(-0.02, 0.06, s) * (1.0 - smoothstep(1.02, 1.12, s));
      float rad = 1.0 - smoothstep(EYE_R + 0.004, EYE_R + 0.009, ea.z);
      float dU = ea.y - U;
      lashLine = (1.0 - smoothstep(0.060, 0.135, abs(dU - 0.042))) * inS * rad * (0.70 + 0.30 * smoothstep(0.1, 0.9, s));
      // 目尻のはね上げ
      float wgx = (ea.x - TH_OUT - 0.05) / 0.06, wgy = (ea.y - PH_OUT - 0.035) / 0.035; float wing = exp(-wgx*wgx - wgy*wgy);
      lashLine = max(lashLine, wing * 0.8 * rad);
      float dL = Lo - ea.y;
      lashLine = max(lashLine, (1.0 - smoothstep(0.0, 0.05, abs(dL - 0.01))) * inS * rad * 0.30 * smoothstep(0.35, 0.9, s));
      shadow = smoothstep(0.42, 0.04, dU) * step(0.0, dU + 0.03) * inS * rad;
    }
    brow = browMask(r);
    lipM = lip;
    vec3 nd = (a - vec3(0.0042, -0.0468, 0.0880)) / vec3(0.0021, 0.0013, 0.0034);
    nost = exp(-dot(nd, nd));
  }
  vec3 alb = mix(base, vec3(0.90, 0.36, 0.40), clamp(blush, 0.0, 1.0) * 0.50);
  alb = mix(alb, alb * vec3(0.95, 0.80, 0.80), shadow * 0.55);
  alb = mix(alb, vec3(0.50, 0.28, 0.18), frk);
  vec3 lipCol = mix(vec3(0.80, 0.255, 0.295), vec3(0.68, 0.185, 0.235), smoothstep(-0.0672, -0.0655, r.y) * 0.5);
  alb = mix(alb, lipCol, lipM * 0.92);
  alb = mix(alb, vec3(0.30, 0.17, 0.085), brow * 0.62);
  alb = mix(alb, vec3(0.30, 0.12, 0.09), nost * 0.80);
  alb = mix(alb, vec3(0.040, 0.020, 0.016), clamp(lashLine, 0.0, 1.0) * 0.97);
  // 微細な凹凸
  vec3 dn = vec3(vnoise(r*1500.0 + 3.1), vnoise(r*1500.0 + 7.7), vnoise(r*1500.0 + 13.3)) - 0.5;
  N = normalize(N + dn * 0.05 * (1.0 - lipM));
  // 目の下は焼いた陰を弱める（くまに見えないように）
  if (uFaceMode > 0.5) { vec3 ud = (a - vec3(0.0320, -0.0290, 0.0760)) / vec3(0.0200, 0.0110, 0.030); ao = mix(ao, 1.0, 0.75 * exp(-dot(ud, ud))); }
  float aoS = mix(0.30, 1.0, ao);
  // --- 光
  vec3 Lk; vec3 key = lensIrr(vWPos, Lk);
  float ndl = dot(N, Lk);
  vec3 wrap = vec3(0.62, 0.36, 0.26) + thin * vec3(0.30, 0.12, 0.06);
  vec3 dif = clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0);
  dif *= dif * (3.0 - 2.0*dif) * 0.35 + dif * 0.65;
  vec3 light = key * dif * mix(0.55, 1.0, ao);
  // 裏からの透け（耳・小鼻）
  light += key * thin * max(-ndl, 0.0) * vec3(0.55, 0.12, 0.06);
  // 髪の光の回り込み
  light += hairFill(vWPos, N) * aoS;
  // 環境
  light += ambientIrr(N) * aoS * 1.5;
  // 月
  float nm = dot(N, uMoonDir);
  vec3 moon = uMoonCol * uMoonLocal;
  light += moon * clamp((nm + 0.3) / 1.3, 0.0, 1.0) * 0.9 * mix(0.5, 1.0, ao);
  // 稲光
  light += vec3(0.75, 0.85, 1.0) * uFlash * clamp((dot(N, uFlashDir) + 0.4) / 1.4, 0.0, 1.0) * 1.6;
  // 髪がともって明るい時に肌が白く飛ばないよう、強い光だけなだらかに抑える（色とほお紅を残す）
  float lmx = max(light.r, max(light.g, light.b));
  light *= mix(1.0, 0.80, smoothstep(0.9, 2.4, lmx));
  vec3 col = alb * light;
  // 皮下の赤み（明暗の境目）
  float term = smoothstep(-0.25, 0.1, ndl) * (1.0 - smoothstep(0.1, 0.55, ndl));
  col += alb * key * term * vec3(0.16, 0.03, 0.01) * (1.0 - lipM);
  // --- つや
  float rough = mix(0.46, 0.25, lipM); rough = mix(rough, 0.32, uWet * 0.5);
  float specW = mix(0.035, 0.11, lipM) * (1.0 + uWet * 0.8) * mix(0.4, 1.0, ao) * (1.0 - 0.9 * clamp(lashLine, 0.0, 1.0));
  vec3 H = normalize(Lk + V); float nh = max(dot(N, H), 0.0);
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  col += key * ggx(nh, rough*rough) * specW * max(ndl, 0.0) * (0.6 + fres * 4.0);
  vec3 Hm = normalize(uMoonDir + V);
  col += moon * ggx(max(dot(N, Hm), 0.0), rough*rough) * specW * max(nm, 0.0);
  // 輪郭のリム（空の寒色＋月）
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.5);
  col += (uAmbSky * 2.2 + moon * 0.35 * max(nm + 0.4, 0.0) + vec3(0.75, 0.85, 1.0) * uFlash * 0.6) * rim * aoS * 0.55;
  col += HAIR_GLOW_COL * uHairGlow * rim * 0.10 * aoS;
  col *= 1.0 - 0.70 * clamp(lashLine, 0.0, 1.0);   // まつ毛の生え際は明るい光でも濃く
  if (uDbg > 5.5) { col = uDbg < 6.5 ? alb : uDbg < 7.5 ? light * 0.5 : uDbg < 8.5 ? vec3(dif) : fract(vRest * 100.0); } else if (uDbg > 0.5) { col = uDbg < 1.5 ? vec3(ao) : uDbg < 2.5 ? vec3(thin) : uDbg < 3.5 ? vMask.www : uDbg < 4.5 ? N*0.5+0.5 : vec3(lashLine, shadow, brow); }
  gl_FragColor = vec4(col, 1.0);
}
`;

export function makeSkinMaterial(faceU, { face = true, bones = 0, breath = null } = {}) {
  const uniforms = { ...sharedUniforms(LIGHT_UNIFORM_NAMES), ...faceU, uFaceMode: { value: face ? 1 : 0 }, uWet: { value: face ? 0.35 : 0.15 }, uDbg: { value: 0 } };
  if (bones) uniforms.uBones = { value: Array.from({ length: bones }, () => new THREE.Matrix4()) };
  if (breath) uniforms.uBreath = breath;
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      ${face ? GLSL_DEFORM : ''}
      attribute vec4 aMask; ${face ? 'attribute vec4 aLid;' : ''}
      ${bones ? `uniform mat4 uBones[${bones}]; attribute float aBone;` : ''}
      ${breath ? 'uniform float uBreath;' : ''}
      varying vec3 vWPos; varying vec3 vWNor; varying vec3 vRest; varying vec4 vMask;
      void main(){
        vec3 p = position, n = normal;
        vRest = position; vMask = aMask;
        ${face ? 'faceDeform(p, n, aLid.xy, neckWeight(position.y));' : ''}
        ${bones ? 'mat4 B = uBones[int(aBone + 0.5)]; p = (B * vec4(p, 1.0)).xyz; n = normalize(mat3(B) * n);' : ''}
        ${breath ? 'float by = (position.y + 0.295) / 0.075; p += vec3(0.0, 0.35, 1.0) * (uBreath * 0.0035 * exp(-by*by) * smoothstep(-0.05, 0.03, position.z));' : ''}
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWPos = w.xyz; vWNor = mat3(modelMatrix) * n;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: GLSL_SKIN_FRAG,
  });
}

// 眉・まつ毛（細い毛の筒）。aEx = (u, 乱数, 上まぶた移動角, 下まぶた移動角)
export function makeFaceHairMaterial(faceU, { color = [0.20, 0.11, 0.055], lash = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms(LIGHT_UNIFORM_NAMES), ...faceU, uCol: { value: new THREE.Vector3(...color) } },
    vertexShader: /* glsl */`
      ${GLSL_DEFORM}
      attribute vec4 aEx; attribute vec3 aTan;
      varying vec3 vWPos; varying vec3 vWNor; varying vec3 vWTan; varying float vU; varying float vRnd;
      void main(){
        vec3 p = position, n = normal, t = aTan;
        ${lash ? `
        // まつ毛はまぶたと一緒に回る（根元の移動角）
        float side = p.x >= 0.0 ? 1.0 : -1.0;
        float blink = side > 0.0 ? uFace.x : uFace.y;
        float ang = blink * aEx.z - (blink * 0.06 + uFace.w * 0.22) * aEx.w;
        // 閉じるにつれて毛先が下を向きすぎないよう少し戻す
        p = lidRotP(p, ang, side); n = lidRotV(n, ang, side); t = lidRotV(t, ang, side);
        ` : `
        vec3 m = faceMorph(p); p = m;
        `}
        vec4 q = uHeadQ;
        p = uHeadPivot + qrot(q, (p - uHeadPivot) * HEAD_S); n = qrot(q, n); t = qrot(q, t);
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWPos = w.xyz; vWNor = mat3(modelMatrix) * n; vWTan = mat3(modelMatrix) * t;
        vU = aEx.x; vRnd = aEx.y;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      ${GLSL_LIGHT_DECL}
      ${GLSL_LIGHT_FN}
      uniform vec3 uCol;
      const float FILL_K = ${lash ? '0.30' : '0.80'};   // まつ毛は髪の光でも黒さを保つ
      varying vec3 vWPos; varying vec3 vWNor; varying vec3 vWTan; varying float vU; varying float vRnd;
      void main(){
        vec3 T = (vWTan * inversesqrt(max(dot(vWTan, vWTan), 1e-12))), V = normalize(cameraPosition - vWPos);
        vec3 Lk; vec3 key = lensIrr(vWPos, Lk);
        float tl = dot(T, Lk); float dif = sqrt(max(1.0 - tl*tl, 0.0));
        vec3 H = normalize(Lk + V); float th = dot(T, H); float spec = pow(sqrt(max(1.0 - th*th, 0.0)), 60.0);
        vec3 alb = uCol * (0.8 + 0.5 * vRnd);
        vec3 col = alb * (key * dif * 0.8 + hairFill(vWPos, (vWNor * inversesqrt(max(dot(vWNor, vWNor), 1e-12)))) * FILL_K + ambientIrr(vec3(0.0, 1.0, 0.0)) * 1.5 + uMoonCol * uMoonLocal * 0.4);
        col += key * spec * 0.05;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

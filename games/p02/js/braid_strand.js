// braid_strand.js — 三つ編みの描画器（中心線テクスチャ → 頂点シェーダーで房・毛・後れ毛を編む）
// すべて立体のチューブ（毛=3角断面, 芯=8角断面）のインスタンス。板ポリ・ビルボードは使わない。
import { THREE, atmo, GLSL, clamp, mulberry32 } from './core.js';

const TAU = Math.PI * 2;

// ------------------------------------------------------------------ 共通 GLSL（頂点）
// 節座標 sc（小数の節番号）→ 中心線の枠 → 房の中心 → 毛の位置
const VERT_COMMON = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D tPos, tUp, tVel;
uniform vec4 uP;       // x=節の数 y=grow z=weave w=start（すべて節単位）
uniform vec4 uGeo;     // x=節の間隔(m) y=半径R(m) z=ω(rad/m) w=maxNodes
uniform vec4 uShape;   // x=編み込みの境目の長さ y=筆先の長さ z=毛先のばらつき w=根元の細りの長さ（節単位）
uniform vec4 uShape2;  // x=根元の太さ倍率 y=ほどけた房の広がり z=房内のねじれ(rad/周期) w=終端の毛先のばらつき(節)
uniform vec4 uGrad;    // x=色の起点(節) y=1/長さ(節) z=明るさ w=彩度
uniform vec3 uColRoot, uColMid, uColTip;
uniform float uTime; uniform vec3 uWind;
uniform vec4 uView;    // x=tan(画角/2) y=遠景の編み目の陰影の強さ
vec3 gP0, gP1, gP2, gP3, gU1, gU2, gFN, gFB;
vec3 fP(int i){ return texelFetch(tPos, ivec2(clamp(i, 0, int(uP.x)-1), 0), 0).xyz; }
vec3 fU(int i){ return texelFetch(tUp, ivec2(clamp(i, 0, int(uP.x)-1), 0), 0).xyz; }
vec3 fV(int i){ return texelFetch(tVel, ivec2(clamp(i, 0, int(uP.x)-1), 0), 0).xyz; }
void loadSeg(float sc){ int i = int(floor(sc)); gP0 = fP(i-1); gP1 = fP(i); gP2 = fP(i+1); gP3 = fP(i+2); gU1 = fU(i); gU2 = fU(i+1); }
// Catmull-Rom の位置と接線、直交化した枠（N=表, B=横）
void frameAt(float f, out vec3 C, out vec3 T, out vec3 N, out vec3 B){
  vec3 b = gP2-gP0, c = 2.0*gP0-5.0*gP1+4.0*gP2-gP3, d = -gP0+3.0*gP1-3.0*gP2+gP3;
  C = 0.5*(2.0*gP1 + b*f + c*f*f + d*f*f*f);
  T = normalize(0.5*(b + 2.0*c*f + 3.0*d*f*f) + vec3(1e-6, 0.0, 0.0));
  vec3 u = mix(gU1, gU2, clamp(f, 0.0, 1.0));
  N = normalize(u - T*dot(u, T) + vec3(0.0, 1e-6, 0.0)); B = cross(T, N);
}
// 編めている度合い(1=編めた, 0=ほどけた房)
float weaveAt(float sc){
  float wv = 1.0 - smoothstep(uP.z - uShape.x, uP.z, sc);
  wv *= 1.0 - smoothstep(uP.x-1.0-uShape.y, uP.x-1.0-uShape.y*0.5, sc);
  return wv;
}
// 太さの倍率（根元は細く、終端は筆先のようにすぼまる）
float radiusAt(float sc){
  float rs = mix(uShape2.x, 1.0, smoothstep(0.0, uShape.w + 1e-4, sc));
  rs *= 1.0 - 0.7*smoothstep(uP.x-1.0-uShape.y*0.7, uP.x-1.0, sc);
  return rs;
}
// 房 k の中心（断面内, R=1）。編み=8の字、ほどけ=3本が並んでゆるく波打つ
vec2 lobeXY(float nu, float k, float wv){
  float ph = nu + k*2.0943951;
  vec2 w = vec2(0.53*sin(ph), 0.33*sin(2.0*ph));
  float t = uTime;
  vec2 l = vec2((k-1.0)*0.62 + 0.26*sin(nu*0.29 + k*2.4 + t*0.9) + 0.11*sin(nu*0.83 + k*1.3 - t*1.4),
                0.30*sin(nu*0.23 + k*4.1 + t*0.7) + 0.13*sin(nu*0.71 + k*0.7 + t*1.2))*uShape2.y;
  return mix(l, w, wv);
}
// 房の中心（ワールド）
vec3 lobeAt(float sc, float f, float k, out vec3 C, out vec3 N, out vec3 B, out float wv, out float rs){
  vec3 T; frameAt(f, C, T, N, B);
  wv = weaveAt(sc); rs = radiusAt(sc)*uGeo.y; gFN = N; gFB = B;
  vec2 o = lobeXY(uGeo.z*uGeo.x*sc, k, wv);
  return C + (B*o.x + N*o.y)*rs;
}
// 編み目の奥行きの手がかり: x=断面の中でカメラ側へどれだけ出ているか(山=1, 谷=小) y=遠さ(0=寄り 1=遠景)
vec2 depthCue(vec3 P, vec3 C, vec3 N, vec3 B, float rs){
  vec3 Vd = cameraPosition - C; float dist = length(Vd); Vd /= max(dist, 1e-4);
  float vb = dot(Vd, B), vn = dot(Vd, N);
  float ext = sqrt(vb*vb*0.97 + vn*vn*0.38) + 1e-4;
  float px = uGeo.y/(dist*uView.x);
  return vec2(dot(P - C, Vd)/(rs*ext), 1.0 - smoothstep(0.03, 0.09, px));
}
// 毛1本の位置。hair = (房, ρ, θ0, 乱数)
vec3 hairAt(float sc, float f, vec4 hair, out vec3 Lc, out vec3 Cc, out float wv){
  vec3 N, B; float rs;
  Lc = lobeAt(sc, f, hair.x, Cc, N, B, wv, rs);
  float nu = uGeo.z*uGeo.x*sc;
  float th = hair.z + uShape2.z*nu*0.15915 + 0.22*sin(nu*0.37 + hair.w*31.0);
  float fluff = 1.0 + 0.5*(1.0-wv);
  float rho = hair.y + 0.05*sin(nu*1.37 + hair.w*77.0);
  vec2 e = vec2(cos(th)*0.455, sin(th)*0.285)*rho*fluff;
  e += (0.018 + 0.22*max(hair.y - 1.0, 0.0))*vec2(sin(nu*2.3 + hair.w*50.0), cos(nu*1.9 + hair.w*31.0));
  e += (1.0-wv)*0.2*hair.y*vec2(sin(nu*0.9 + hair.w*40.0 + uTime*1.1), cos(nu*0.7 + hair.w*23.0 - uTime*0.8));
  return Lc + (B*e.x + N*e.y)*rs;
}
// 根元→毛先の色
vec3 hairColor(float sc, float rnd, float rnd2){
  float tp = clamp((sc - uGrad.x)*uGrad.y, 0.0, 1.0);
  tp = clamp(tp + (rnd2-0.5)*0.22, 0.0, 1.0);
  vec3 c = mix(uColRoot, uColMid, smoothstep(0.0, 0.42, tp));
  c = mix(c, uColTip, smoothstep(0.42, 1.0, tp));
  c *= 0.66 + 0.68*rnd*rnd;
  c = mix(c, c*vec3(1.1, 0.93, 0.68), (rnd2-0.5)*0.5);       // 赤みのある束／白っぽい束
  float g = dot(c, vec3(0.3, 0.6, 0.1)); c = mix(vec3(g), c, uGrad.w)*uGrad.z;
  return c;
}
`;

// ------------------------------------------------------------------ 共通 GLSL（フラグメント）
const FRAG_COMMON = /* glsl */`
precision highp float;
${GLSL.atmo}
uniform vec4 uFx;        // x=濡れ y=追加の発光 z=ハイライトの強さ w=節の間隔(m)
uniform float uMagic; uniform vec3 uGlowCol;
float hh(float n){ return fract(sin(n*127.1)*43758.5453); }
float hh2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
// 金髪のライティング。T=毛の向き(根元→毛先) N=房の外向き ao=遮蔽(0..1)
vec3 shadeHair(vec3 alb, vec3 T, vec3 N, vec3 V, float ao, float seed, float sm){
  vec3 L = uSunDir; float wet = uFx.x;
  alb *= 1.0 - 0.22*wet;
  float TdL = dot(T, L), sinTL = sqrt(max(1.0 - TdL*TdL, 0.0));
  float NdL = dot(N, L);
  float wrap = clamp((NdL + 0.5)/1.5, 0.0, 1.0);
  float occ = mix(0.32, 1.0, ao);
  vec3 col = alb*0.3183*uSunCol*(0.3 + 0.7*sinTL)*wrap*occ;
  col += alb*alb*0.3183*uSunCol*0.22*clamp(NdL*0.5 + 0.5, 0.0, 1.0)*occ;           // 髪の中で散乱した光
  vec3 hemi = mix(uAmbGround, uAmbSky, N.y*0.5 + 0.5);
  col += alb*0.3183*hemi*(0.3 + 0.7*ao);
  // 二重ハイライト: 一次=白く根元側へ、二次=髪色で毛先側へ
  vec3 H = normalize(L + V);
  float sh = (hh(seed*7.31) - 0.5)*0.24 + 0.05*sin(sm*23.0 + seed*40.0);
  vec3 T1 = normalize(T - N*(0.11 + sh)), T2 = normalize(T + N*(0.17 - sh));
  float a1 = dot(T1, H), a2 = dot(T2, H);
  float s1 = pow(max(1.0 - a1*a1, 0.0), mix(70.0, 160.0, wet)), s2 = pow(max(1.0 - a2*a2, 0.0), 13.0);
  float lit = smoothstep(-0.35, 0.45, NdL)*occ*uFx.z;
  col += uSunCol*(s1*0.32*(1.0 + 2.2*wet)*vec3(1.0, 0.96, 0.88) + s2*0.42*alb*1.7)*lit;
  // 空の映り込み
  float aV = dot(T, V); float sV = pow(max(1.0 - aV*aV, 0.0), 5.0);
  col += hemi*0.05*sV*ao*(1.0 + 3.0*wet);
  // 逆光で透ける縁
  float back = pow(clamp(dot(-V, L), 0.0, 1.0), 2.5);
  float rim = pow(1.0 - abs(dot(N, V)), 1.5);
  col += pow(alb, vec3(0.7))*uSunCol*back*(0.1 + 0.6*rim)*0.5*mix(0.45, 1.0, ao);
  // 濡れた粒のきらめき
  if (wet > 0.01) {
    float cell = floor(sm*90.0);
    float gl = step(0.972, hh2(vec2(cell, seed*91.0)))*(0.5 + 0.5*sin(uTime*(5.0 + 9.0*hh(cell)) + seed*60.0));
    col += (uSunCol*1.6 + hemi*1.2)*gl*wet*smoothstep(-0.2, 0.3, NdL);
  }
  return col;
}
// 魔法の発光（内側ほど強い。光の波が根元→毛先へ走る）
vec3 magicGlow(float sm, float inner, float seed){
  float k = uMagic + uFx.y; if (k < 0.002) return vec3(0.0);
  float wave = 0.5 + 0.5*sin(sm*1.9 - uTime*6.5);
  float tw = 0.75 + 0.25*sin(uTime*7.0 + seed*50.0 + sm*9.0);
  return uGlowCol*k*(0.25 + 0.95*inner)*(0.35 + 1.25*wave*wave)*tw;
}
`;

// ------------------------------------------------------------------ 毛（3角断面チューブ）
const VERT_HAIR = /* glsl */`
${VERT_COMMON}
attribute vec4 aHair;    // x=房(0,1,2) y=ρ z=θ0 w=乱数
attribute vec4 aHair2;   // x=順位(0..1) y=太さの乱数 z=毛先のばらつき w=色の乱数
uniform vec4 uSec;       // x=区間の先頭の節 y=区間の長さ(節) z=描く割合(順位のしきい) w=毛の半径(m)
uniform float uSegInv;    // 1/分割数（毛ごとに標本位置をずらし、折れ目が横一列に揃わないようにする）
varying vec3 vT; varying vec3 vN; varying vec3 vTn; varying vec3 vW; varying vec3 vCol; varying vec4 vMisc;
void main(){
  float s = uSec.x + (position.x + fract(aHair.w*17.3)*uSegInv)*uSec.y;
  float sEnd = min(uP.y - aHair2.z*uShape.z, uP.x - 1.0 - aHair2.z*uShape2.w);
  float sBeg = uP.w + aHair2.z*uShape.z*0.4;
  float live = step(sBeg + 0.05, sEnd);
  float sc = clamp(s, sBeg, max(sEnd, sBeg));
  loadSeg(sc); float f = sc - floor(sc);
  vec3 Lc, Cc, Lc2, Cc2; float wv, wv2;
  vec3 P = hairAt(sc, f, aHair, Lc, Cc, wv);
  vec3 P2 = hairAt(sc + 0.07, f + 0.07, aHair, Lc2, Cc2, wv2);
  vec3 Th = normalize(P2 - P + vec3(1e-7, 0.0, 0.0));
  vec3 nl = P - Lc; nl = normalize(nl - Th*dot(nl, Th) + (P - Cc)*1e-3 + vec3(0.0, 1e-7, 0.0));
  vec3 e1 = normalize(cross(Th, nl)), e2 = cross(e1, Th);
  float tl = max(uShape.z*0.35, 0.6);
  float taper = smoothstep(0.0, tl, sEnd - s)*smoothstep(-0.02, tl*0.4, s - sBeg)*live;
  float lod = 1.0 - smoothstep(uSec.z*0.78, uSec.z, aHair2.x);
  float w = uSec.w*(0.62 + 0.76*aHair2.y)*taper*lod*(1.0 + 0.25*(1.0 - wv));
  vec3 rn = e1*position.y + e2*position.z;
  vec3 wp = P + rn*w;
  vec3 nb = P - Cc; float rb = length(nb)/(uGeo.y*radiusAt(sc) + 1e-5);
  vT = Th; vTn = rn; vN = normalize(nl*0.6 + normalize(nb + vec3(0.0, 1e-6, 0.0))*0.4);
  vW = wp; vCol = hairColor(sc, aHair2.w, aHair.w);
  float ao = (0.42 + 0.58*smoothstep(0.12, 0.85, rb))*(0.86 + 0.14*smoothstep(0.9, 1.1, aHair.y));
  vec2 dc = depthCue(P, Cc, gFN, gFB, uGeo.y*radiusAt(sc) + 1e-5);
  ao *= mix(1.0, 0.26 + 0.74*smoothstep(0.3, 0.95, dc.x), (0.3 + 0.7*dc.y)*uView.y*wv);   // 房が潜る所は暗く（遠景ほどはっきり）
  ao = mix(ao, 0.8, 1.0 - wv);            // ほどけた房は光が回る
  vMisc = vec4(ao, aHair.w, sc*uGeo.x, 0.3);
  gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0);
}`;
const FRAG_HAIR = /* glsl */`
${FRAG_COMMON}
varying vec3 vT; varying vec3 vN; varying vec3 vTn; varying vec3 vW; varying vec3 vCol; varying vec4 vMisc;
void main(){
  vec3 T = normalize(vT); vec3 N = normalize(vN + vTn*0.38);
  vec3 V = normalize(cameraPosition - vW);
  vec3 col = shadeHair(vCol, T, N, V, vMisc.x, vMisc.y, vMisc.z);
  col += magicGlow(vMisc.z, vMisc.w, vMisc.y)*(0.5 + 0.5*vCol);
  gl_FragColor = vec4(applyAtmo(col, vW), 1.0);
}`;

// ------------------------------------------------------------------ 芯（房ごとの8角チューブ。毛の層の下地）
const VERT_CORE_BODY = /* glsl */`
${VERT_COMMON}
attribute vec2 aCore;    // x=区間番号 y=房
uniform vec4 uCore;      // x=区間の長さ(節) y=芯の太さ z=ほどけ時の太さ w=毛先の丸め(節)
varying vec3 vT; varying vec3 vN; varying vec3 vW; varying vec3 vCol; varying vec4 vMisc;
void coreVertex(out vec3 wp){
  float s = (aCore.x + position.x)*uCore.x;
  float sEnd = min(uP.y - 0.35*uShape.z, uP.x - 1.0 - 0.6*uShape2.w);
  float sBeg = uP.w + 0.15*uShape.z;
  float live = step(sBeg + 0.05, sEnd);
  float sc = clamp(s, sBeg, max(sEnd, sBeg));
  loadSeg(sc); float f = sc - floor(sc);
  vec3 C, N, B, C2, N2, B2; float wv, rs, wv2, rs2;
  vec3 Lc = lobeAt(sc, f, aCore.y, C, N, B, wv, rs);
  vec3 Lc2 = lobeAt(sc + 0.07, f + 0.07, aCore.y, C2, N2, B2, wv2, rs2);
  vec3 Lt = normalize(Lc2 - Lc + vec3(1e-7, 0.0, 0.0));
  vec3 u1 = normalize(B - Lt*dot(B, Lt)), u2 = cross(Lt, u1);
  float taper = sqrt(smoothstep(0.0, uCore.w, sEnd - s))*sqrt(smoothstep(-0.02, uCore.w*0.5, s - sBeg))*live;
  float k = mix(uCore.z, uCore.y, wv)*taper*rs;
  vec2 e = vec2(position.y*0.455, position.z*0.285);
  wp = Lc + (u1*e.x + u2*e.y)*k;
  vT = Lt; vN = normalize(u1*position.y*0.285 + u2*position.z*0.455);
  vW = wp; vCol = hairColor(sc, 0.45, 0.5);
  vec3 nb = wp - C; float rb = length(nb)/(rs + 1e-5);
  float ao = 0.34 + 0.4*smoothstep(0.15, 0.8, rb);
  vec2 dc = depthCue(wp, C, N, B, rs + 1e-5);
  ao = mix(ao, (0.2 + 0.62*smoothstep(0.3, 0.95, dc.x)), (0.3 + 0.7*dc.y)*uView.y);
  vMisc = vec4(mix(0.62, ao, wv), atan(position.z, position.y) + uShape2.z*uGeo.z*uGeo.x*sc*0.15915, sc*uGeo.x, dc.y*wv);
}`;
const VERT_CORE = /* glsl */`
${VERT_CORE_BODY}
void main(){ vec3 wp; coreVertex(wp); gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0); }`;
const FRAG_CORE = /* glsl */`
${FRAG_COMMON}
varying vec3 vT; varying vec3 vN; varying vec3 vW; varying vec3 vCol; varying vec4 vMisc;
void main(){
  vec3 T = normalize(vT); vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  // 細い毛筋の縞（房の周方向に並ぶ）
  float a = vMisc.y*74.0/6.2832 + 0.35*sin(vMisc.z*31.0 + vMisc.y*5.0); float id = floor(a), fr = fract(a);
  float r1 = hh(id*3.7 + 1.3), r2 = hh(id*9.1 + 4.7);
  float far = clamp(vMisc.w, 0.0, 1.0);                       // 遠景では縞をならして、毛の層と同じ明るさに寄せる
  float ridge = mix(1.0 - abs(fr - 0.5)*2.0, 0.6, far);
  r1 = mix(r1, 0.5, far*0.8);
  vec3 Bn = normalize(cross(T, N));
  N = normalize(N + Bn*(fr - 0.5)*0.9*(1.0 - far));
  vec3 alb = vCol*(0.5 + 0.36*r1)*(0.72 + 0.28*ridge)*(1.0 + 0.35*far);
  float ao = vMisc.x*(0.55 + 0.45*ridge);
  vec3 col = shadeHair(alb, normalize(T + Bn*(r2 - 0.5)*0.18), N, V, ao, r2, vMisc.z);
  col += magicGlow(vMisc.z, 1.0, r1)*(0.55 + 0.45*vCol)*1.15;
  gl_FragColor = vec4(applyAtmo(col, vW), 1.0);
}`;
const VERT_CORE_DEPTH = /* glsl */`
${VERT_CORE_BODY}
void main(){ vec3 wp; coreVertex(wp); gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0); }`;
const FRAG_DEPTH = /* glsl */`void main(){ gl_FragColor = vec4(1.0); }`;

// ------------------------------------------------------------------ 後れ毛（編み目から飛び出して風になびく）
const VERT_FLY = /* glsl */`
${VERT_COMMON}
attribute vec4 aFly;     // x=位置(0..1) y=房 z=θ0 w=乱数
attribute vec4 aFly2;    // x=長さの乱数 y=立ち上がり角 z=窓(0=全長 1=カメラ近く) w=くせの乱数
uniform vec4 uFly;       // x=カメラ近くの中心(節) y=窓の幅(節) z=毛の半径(m) w=長さ(m)
uniform vec4 uFly2;      // x=風の効き y=1ピクセルの角度 z=描く割合 w=-
varying vec3 vT; varying vec3 vN; varying vec3 vTn; varying vec3 vW; varying vec3 vCol; varying vec4 vMisc;
void main(){
  float s;
  if (aFly2.z < 0.5) s = aFly.x*uGeo.w;
  else { float base = uFly.x - 0.5*uFly.y; s = base + mod(aFly.x*uFly.y - base, uFly.y); }
  float sEnd = min(uP.y - uShape.z*0.6, uP.x - 1.5), sBeg = uP.w + 0.5;
  float live = step(sBeg, s)*step(s, sEnd);
  float sc = clamp(s, 0.0, max(uP.x - 1.001, 0.0));
  loadSeg(sc); float f = sc - floor(sc);
  vec3 C, N, B, C2, N2, B2; float wv, rs, wv2, rs2;
  vec3 Lc = lobeAt(sc, f, aFly.y, C, N, B, wv, rs);
  vec3 Lc2 = lobeAt(sc + 0.07, f + 0.07, aFly.y, C2, N2, B2, wv2, rs2);
  vec3 Lt = normalize(Lc2 - Lc + vec3(1e-7, 0.0, 0.0));
  float th = aFly.z;
  vec3 nl = normalize(B*cos(th)*0.285 + N*sin(th)*0.455);
  vec3 root = Lc + (B*cos(th)*0.455 + N*sin(th)*0.285)*rs*(0.96 + 0.4*(1.0 - wv));
  float sgn = aFly.w < 0.82 ? 1.0 : -1.0;                           // たまに逆毛
  float ang = aFly2.y*(1.0 + 0.6*(1.0 - wv));
  vec3 side = cross(Lt, nl);
  vec3 dir = normalize(Lt*sgn*cos(ang) + nl*sin(ang) + side*(aFly2.w - 0.5)*0.7);
  float len = uFly.w*(0.3 + 1.0*aFly2.x*aFly2.x)*(rs/uGeo.y)*(1.0 + 0.5*(1.0 - wv));
  // 風: 世界の風 + 髪の動きの相対風。突風でゆれる
  vec3 vel = mix(fV(int(floor(sc))), fV(int(floor(sc)) + 1), f);
  vec3 wr = uWind*0.3 - vel;
  float gust = 0.55 + 0.45*sin(uTime*(2.1 + 2.0*aFly2.w) + aFly.w*40.0 + s*0.9) + 0.25*sin(uTime*7.3 + aFly.w*91.0);
  vec3 bend = (wr - nl*min(dot(wr, nl), 0.0))*0.11*uFly2.x*gust;
  float bl = length(bend); bend *= min(1.0, 1.1/max(bl, 1e-4));
  vec3 curl = (side*(aFly2.w - 0.5)*1.1 - nl*0.25 + vec3(0.0, -0.25, 0.0));
  float q = position.x;
  vec3 P = root + (dir*q + (curl*0.45 + bend)*q*q)*len;
  vec3 Th = normalize(dir + (curl*0.45 + bend)*2.0*q);
  vec3 e1 = normalize(cross(Th, nl + vec3(1e-4, 0.0, 0.0))), e2 = cross(e1, Th);
  float dist = length(P - cameraPosition);
  float w = max(uFly.z*(0.6 + 0.8*aFly2.x), dist*uFly2.y*0.55)*(1.0 - 0.85*q)*live;
  w *= 1.0 - smoothstep(26.0, 44.0, dist*(0.6 + 0.8*aFly.w));        // 遠くの細い毛は消す
  vec3 rn = e1*position.y + e2*position.z;
  vec3 wp = P + rn*w;
  vT = Th; vTn = rn; vN = normalize(nl + Th*0.2); vW = wp;
  vCol = hairColor(sc, 0.75 + 0.25*aFly2.x, aFly.w)*1.12;
  vMisc = vec4(0.9, aFly.w, sc*uGeo.x, 0.25);
  gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0);
}`;

// ------------------------------------------------------------------ 形
// position = (t, cosα, sinα)。t は区間内 0..1、α は断面の角度
function tubeGeo(segs, sides) {
  const pos = new Float32Array((segs + 1) * sides * 3), idx = [];
  for (let i = 0; i <= segs; i++) for (let j = 0; j < sides; j++) {
    const a = j / sides * TAU, o = (i * sides + j) * 3;
    pos[o] = i / segs; pos[o + 1] = Math.cos(a); pos[o + 2] = Math.sin(a);
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < sides; j++) {
    const a = i * sides + j, b = i * sides + (j + 1) % sides, c = a + sides, d = b + sides;
    idx.push(a, b, c, b, d, c);
  }
  return { pos: new THREE.BufferAttribute(pos, 3), idx: new THREE.BufferAttribute(new Uint16Array(idx), 1), tris: segs * sides * 2 };
}
const lin = (hex) => new THREE.Color(hex);    // sRGB hex → 線形

// ------------------------------------------------------------------ 本体
export function createBraidStrand(G, opts = {}) {
  const maxNodes = opts.maxNodes || 512;
  const o = {
    spacing: 0.12, radius: 0.15, hairs: 132, hairsMin: 14, flyaways: 1500, seed: 7, shadow: true,
    ...opts,
  };
  const R = o.radius;
  const period = o.period || R * 6;
  const secNodes = o.secNodes || Math.max(4, Math.round(period * 2.1 / o.spacing));
  const nSec = Math.ceil((maxNodes - 1) / secNodes);
  const perSec = secNodes * o.spacing / period;                       // 1区間に入る周期数
  const segs = o.segs || [Math.round(perSec * 20), Math.round(perSec * 15), Math.round(perSec * 11), Math.round(perSec * 7.5)].map((v) => Math.max(4, v));
  const rnd = mulberry32((o.seed * 2654435761) >>> 0);

  const group = new THREE.Group(); group.name = 'braidStrand';
  const nodes = new Float32Array(maxNodes * 3), ups = new Float32Array(maxNodes * 3);
  for (let i = 0; i < maxNodes; i++) ups[i * 3 + 1] = 1;
  const dPos = new Float32Array(maxNodes * 4), dUp = new Float32Array(maxNodes * 4), dVel = new Float32Array(maxNodes * 4);
  const mkTex = (d) => { const t = new THREE.DataTexture(d, maxNodes, 1, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
  const tPos = mkTex(dPos), tUp = mkTex(dUp), tVel = mkTex(dVel);

  // 共有ユニフォーム
  const U = {
    ...atmo.u,
    tPos: { value: tPos }, tUp: { value: tUp }, tVel: { value: tVel },
    uP: { value: new THREE.Vector4(0, 0, 0, 0) },
    uGeo: { value: new THREE.Vector4(o.spacing, R, TAU / period, maxNodes) },
    uShape: { value: new THREE.Vector4(10, 8, 6, 0) },
    uShape2: { value: new THREE.Vector4(1, 1, 0.9, 4) },
    uGrad: { value: new THREE.Vector4(0, 1 / 300, 1, 1) },
    uColRoot: { value: lin('#a8782e') }, uColMid: { value: lin('#e0b050') }, uColTip: { value: lin('#f6dc98') },
    uFx: { value: new THREE.Vector4(0, 0, 1, o.spacing) },
    uGlowCol: { value: new THREE.Color(1.0, 0.62, 0.2).multiplyScalar(1.5) },
    uView: { value: new THREE.Vector4(0.34, 1, 0, 0) },
  };

  // ---------------- 毛（区間ごと）
  const tiers = segs.map((n) => tubeGeo(n, 3));
  const nHair = o.hairs * 3;
  const aHair = new Float32Array(nHair * 4), aHair2 = new Float32Array(nHair * 4);
  for (let i = 0; i < nHair; i++) {
    const k = i % 3, j = Math.floor(i / 3);
    aHair[i * 4] = k; aHair[i * 4 + 1] = (j % 4 === 3) ? 1.0 + 0.16 * rnd() : 0.9 + 0.11 * rnd();
    aHair[i * 4 + 2] = (j * 0.61803398875 + k * 0.137) % 1 * TAU; aHair[i * 4 + 3] = rnd();
    aHair2[i * 4] = (i + 0.5) / nHair; aHair2[i * 4 + 1] = rnd(); aHair2[i * 4 + 2] = rnd(); aHair2[i * 4 + 3] = rnd();
  }
  const baHair = new THREE.InstancedBufferAttribute(aHair, 4), baHair2 = new THREE.InstancedBufferAttribute(aHair2, 4);
  const sections = [];
  for (let s = 0; s < nSec; s++) {
    const geos = tiers.map((t) => {
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', t.pos); g.setIndex(t.idx);
      g.setAttribute('aHair', baHair); g.setAttribute('aHair2', baHair2); g.instanceCount = 0;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
      return g;
    });
    const mat = new THREE.ShaderMaterial({ uniforms: { ...U, uSec: { value: new THREE.Vector4(s * secNodes, secNodes, 1, R * 0.011) }, uSegInv: { value: 1 / segs[0] } }, vertexShader: VERT_HAIR, fragmentShader: FRAG_HAIR, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geos[0], mat); mesh.frustumCulled = false; mesh.visible = false; mesh.name = 'braid.hair' + s;
    group.add(mesh);
    sections.push({ mesh, geos, mat, tier: 0, n: 0, c: new THREE.Vector3(), rad: 1 });
  }

  // ---------------- 芯（全区間を1回で描く）
  const coreSegs = Math.max(8, Math.round(perSec * 19));
  const coreT = tubeGeo(coreSegs, 6);
  const coreTLo = tubeGeo(Math.max(6, Math.round(perSec * 11)), 6);              // 品質を落とした時の粗い芯
  const aCore = new Float32Array(nSec * 3 * 2);
  for (let s = 0; s < nSec; s++) for (let k = 0; k < 3; k++) { aCore[(s * 3 + k) * 2] = s; aCore[(s * 3 + k) * 2 + 1] = k; }
  const baCore = new THREE.InstancedBufferAttribute(aCore, 2);
  const mkCore = (t) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', t.pos); g.setIndex(t.idx); g.setAttribute('aCore', baCore); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); return g; };
  const coreGeo = mkCore(coreT), coreGeoLo = mkCore(coreTLo);
  const uCore = { value: new THREE.Vector4(secNodes, 0.9, 0.5, 4) };
  const coreMat = new THREE.ShaderMaterial({ uniforms: { ...U, uCore }, vertexShader: VERT_CORE, fragmentShader: FRAG_CORE, side: THREE.DoubleSide });
  const core = new THREE.Mesh(coreGeo, coreMat); core.frustumCulled = false; core.name = 'braid.core';
  if (o.shadow) {
    core.castShadow = true;
    core.customDepthMaterial = new THREE.ShaderMaterial({ uniforms: { ...U, uCore }, vertexShader: VERT_CORE_DEPTH, fragmentShader: FRAG_DEPTH, side: THREE.DoubleSide });
  }
  group.add(core);

  // ---------------- 後れ毛
  const nFly = o.flyaways | 0;
  let fly = null; const uFly = { value: new THREE.Vector4(0, 80, R * 0.008, R * 0.9) }, uFly2 = { value: new THREE.Vector4(1, 0.0006, 1, 0) };
  if (nFly > 0) {
    const ft = tubeGeo(4, 3);
    const fg = new THREE.InstancedBufferGeometry(); fg.setAttribute('position', ft.pos); fg.setIndex(ft.idx);
    const a1 = new Float32Array(nFly * 4), a2 = new Float32Array(nFly * 4);
    const nearShare = o.flyNear != null ? o.flyNear : 0.55;
    for (let i = 0; i < nFly; i++) {
      a1[i * 4] = rnd(); a1[i * 4 + 1] = i % 3; a1[i * 4 + 2] = rnd() * TAU; a1[i * 4 + 3] = rnd();
      a2[i * 4] = rnd(); a2[i * 4 + 1] = 0.2 + 0.75 * rnd() * rnd(); a2[i * 4 + 2] = rnd() < nearShare ? 1 : 0; a2[i * 4 + 3] = rnd();
    }
    fg.setAttribute('aFly', new THREE.InstancedBufferAttribute(a1, 4)); fg.setAttribute('aFly2', new THREE.InstancedBufferAttribute(a2, 4));
    fg.instanceCount = nFly; fg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const fm = new THREE.ShaderMaterial({ uniforms: { ...U, uFly, uFly2 }, vertexShader: VERT_FLY, fragmentShader: FRAG_HAIR, side: THREE.DoubleSide });
    fly = new THREE.Mesh(fg, fm); fly.frustumCulled = false; fly.name = 'braid.fly'; fly.userData.tris = ft.tris;
    group.add(fly);
  }

  const prev = new Float32Array(maxNodes * 3); let hasPrev = false;
  const frustum = new THREE.Frustum(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _sph = new THREE.Sphere();
  const stat = { hairs: 0, tris: 0, calls: 0, fly: 0 };

  const api = {
    group, nodes, ups, count: 0, grow: 0, weave: 0, start: 0,
    maxNodes, spacing: o.spacing, radius: R, period, secNodes, segs,
    // 調整値（長さはメートル）
    params: {
      weaveLen: Math.max(1.2, period * 1.3) * (R / 0.15 < 0.5 ? R / 0.15 * 2 : 1),   // 編み込みの境目
      endTaper: period * 1.0,          // 終端の筆先
      tipFade: period * 0.9,           // 伸びている先端の毛先のばらつき
      endStagger: period * 0.55,       // 終端の毛先のばらつき
      rootLen: 0, rootScale: 1,        // 根元の細り
      looseSpread: 1.0, twist: 0.9,
      gradStart: 0, gradLen: 36,       // 根元→毛先の色の変化（m）
      brightness: 1, saturation: 1, spec: 1,
      flyWind: 1, flyLen: R * 0.95, flyWindow: 14,     // 後れ毛: 風の効き・長さ(m)・カメラ近くに集める範囲(m)
      lodBias: 1,                      // >1 で毛を増やす
      farWeave: 1,                     // 遠景で編み目の陰影を強める度合い
    },
    wet: 0, glow: 0,
    setWet(k) { api.wet = clamp(k, 0, 1); },
    setGlow(k) { api.glow = Math.max(0, k); },
    // nodes/ups をテクスチャへ。teleport=true で速度を捨てる（経路を作り直した時）
    commit(dt = G.dt || 1 / 60, teleport = false) {
      const n = clamp(api.count | 0, 0, maxNodes);
      let px = 0, py = 1, pz = 0;
      const idt = dt > 1e-5 ? 1 / dt : 0, keep = hasPrev && !teleport;
      for (let i = 0; i < n; i++) {
        const a = i * 3, b = i * 4, i0 = Math.max(i - 1, 0) * 3, i1 = Math.min(i + 1, n - 1) * 3;
        const x = nodes[a], y = nodes[a + 1], z = nodes[a + 2];
        dPos[b] = x; dPos[b + 1] = y; dPos[b + 2] = z;
        let tx = nodes[i1] - nodes[i0], ty = nodes[i1 + 1] - nodes[i0 + 1], tz = nodes[i1 + 2] - nodes[i0 + 2];
        const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        let ux = ups[a], uy = ups[a + 1], uz = ups[a + 2];
        let d = ux * tx + uy * ty + uz * tz; ux -= tx * d; uy -= ty * d; uz -= tz * d;
        let ul = Math.hypot(ux, uy, uz);
        if (ul < 1e-3) { d = px * tx + py * ty + pz * tz; ux = px - tx * d; uy = py - ty * d; uz = pz - tz * d; ul = Math.hypot(ux, uy, uz) || 1; }
        ux /= ul; uy /= ul; uz /= ul; px = ux; py = uy; pz = uz;
        dUp[b] = ux; dUp[b + 1] = uy; dUp[b + 2] = uz;
        if (keep) {
          dVel[b] += ((x - prev[a]) * idt - dVel[b]) * 0.5; dVel[b + 1] += ((y - prev[a + 1]) * idt - dVel[b + 1]) * 0.5; dVel[b + 2] += ((z - prev[a + 2]) * idt - dVel[b + 2]) * 0.5;
        } else { dVel[b] = dVel[b + 1] = dVel[b + 2] = 0; }
        prev[a] = x; prev[a + 1] = y; prev[a + 2] = z;
      }
      hasPrev = n > 0;
      tPos.needsUpdate = true; tUp.needsUpdate = true; tVel.needsUpdate = true;
    },
    // LOD・ユニフォームの更新。camera は G.camera でよい
    update(dt, camera = G.camera) {
      const P = api.params, sp = api.spacing, n = clamp(api.count | 0, 0, maxNodes);
      U.uP.value.set(n, Math.min(api.grow, n - 1), api.weave, api.start);
      U.uGeo.value.set(sp, R, TAU / period, maxNodes);
      U.uShape.value.set(P.weaveLen / sp, P.endTaper / sp, P.tipFade / sp, P.rootLen / sp);
      U.uShape2.value.set(P.rootScale, P.looseSpread, P.twist, P.endStagger / sp);
      U.uGrad.value.set(P.gradStart / sp, sp / Math.max(P.gradLen, 1e-3), P.brightness, P.saturation);
      U.uFx.value.set(api.wet, api.glow, P.spec, sp);
      uCore.value.set(secNodes, 0.9, 0.5, Math.max(P.tipFade / sp * 0.5, 1.5));
      stat.hairs = 0; stat.tris = 0; stat.calls = 0;
      const vis = n >= 2 && api.grow > api.start + 0.05;
      group.visible = vis;
      if (!vis) return;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const cp = camera.getWorldPosition(_v), cx = cp.x, cy = cp.y, cz = cp.z;
      const tanH = Math.tan((camera.fov || 40) * Math.PI / 360);
      U.uView.value.set(tanH, P.farWeave, 0, 0);
      const q = clamp(G.quality == null ? 1 : G.quality, 0.3, 1) * P.lodBias;
      const lastNode = Math.min(n - 1, Math.ceil(api.grow)), firstNode = Math.max(0, Math.floor(api.start));
      const used = Math.min(nSec, Math.ceil((lastNode + 0.01) / secNodes));
      // カメラに最も近い節（後れ毛を集める中心）
      let best = 1e30, bi = 0;
      for (let i = firstNode; i <= lastNode; i += 2) { const a = i * 3, dx = nodes[a] - cx, dy = nodes[a + 1] - cy, dz = nodes[a + 2] - cz, d2 = dx * dx + dy * dy + dz * dz; if (d2 < best) { best = d2; bi = i; } }
      for (let s = 0; s < nSec; s++) {
        const S = sections[s], i0 = s * secNodes, i1 = Math.min(i0 + secNodes, n - 1);
        if (s >= used || i1 < firstNode || i0 > lastNode) { S.mesh.visible = false; continue; }
        // 区間の包む球と最短距離
        const im = Math.min((i0 + i1) >> 1, n - 1) * 3;
        S.c.set(nodes[im], nodes[im + 1], nodes[im + 2]);
        let rad = 0, dmin = 1e30;
        for (let i = i0; i <= i1; i += 2) {
          const a = i * 3, ex = nodes[a] - S.c.x, ey = nodes[a + 1] - S.c.y, ez = nodes[a + 2] - S.c.z; rad = Math.max(rad, ex * ex + ey * ey + ez * ez);
          const dx = nodes[a] - cx, dy = nodes[a + 1] - cy, dz = nodes[a + 2] - cz; dmin = Math.min(dmin, dx * dx + dy * dy + dz * dz);
        }
        { const a = i1 * 3, ex = nodes[a] - S.c.x, ey = nodes[a + 1] - S.c.y, ez = nodes[a + 2] - S.c.z; rad = Math.max(rad, ex * ex + ey * ey + ez * ez); }
        _sph.center.copy(S.c); _sph.radius = Math.sqrt(rad) + R * 3 + secNodes * sp * 0.2;
        if (!frustum.intersectsSphere(_sph)) { S.mesh.visible = false; continue; }
        const d = Math.max(Math.sqrt(dmin), R * 2);
        const px = R / (d * tanH);                                   // 画面の半分の高さに対する三つ編みの半径
        const hMin = Math.max(6, o.hairsMin * (0.5 + 0.5 * Math.min(q, 1)));
        let nl = clamp(o.hairs * px / 0.25, hMin, o.hairs);
        nl = Math.max(Math.min(hMin, nl), nl * q);
        const tier = Math.min(3, (px > 0.11 ? 0 : px > 0.05 ? 1 : px > 0.02 ? 2 : 3) + (q < 0.75 ? 1 : 0));
        const cnt = Math.max(3, Math.round(nl) * 3);
        const g = S.geos[tier];
        if (S.mesh.geometry !== g) S.mesh.geometry = g;
        g.instanceCount = cnt;
        const u = S.mat.uniforms.uSec.value;
        u.z = cnt / nHair;
        u.w = R * 0.0108 * Math.sqrt(o.hairs / nl) * (tier === 3 ? 1.12 : 1);
        S.mat.uniforms.uSegInv.value = 1 / segs[tier];
        S.mesh.visible = true; S.tier = tier; S.n = cnt;
        stat.hairs += cnt; stat.tris += cnt * tiers[tier].tris; stat.calls++;
      }
      const cLo = q < 0.75, cg = cLo ? coreGeoLo : coreGeo;
      if (core.geometry !== cg) core.geometry = cg;
      cg.instanceCount = used * 3;
      stat.tris += used * 3 * (cLo ? coreTLo : coreT).tris; stat.calls++;
      if (fly) {
        const fq = clamp((q - 0.25) / 0.75, 0.15, 1);
        uFly.value.set(bi, Math.max(8, P.flyWindow / sp), R * 0.0085, P.flyLen);
        uFly2.value.set(P.flyWind, 2 * tanH / Math.max(G.h * (G.pr || 1), 200), fq, 0);
        fly.geometry.instanceCount = Math.max(1, Math.round(nFly * fq));
        stat.fly = fly.geometry.instanceCount; stat.tris += stat.fly * fly.userData.tris; stat.calls++;
      }
    },
    stats() { return { ...stat }; },
    dispose() {
      for (const S of sections) { for (const g of S.geos) g.dispose(); S.mat.dispose(); }
      coreGeo.dispose(); coreGeoLo.dispose(); coreMat.dispose(); if (core.customDepthMaterial) core.customDepthMaterial.dispose();
      if (fly) { fly.geometry.dispose(); fly.material.dispose(); }
      tPos.dispose(); tUp.dispose(); tVel.dispose();
      if (group.parent) group.parent.remove(group);
    },
  };
  return api;
}

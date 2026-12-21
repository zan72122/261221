// 描画の共通基盤: 全マテリアルが共有する光の計算（GLSL）とユニフォーム、マテリアル生成
import * as THREE from '../lib/three.module.js';

export const NPL = 6; // 点光源の数（ろうそく・溶けた金・毛先の光）

function tex1(r, g, b, a = 255) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true; return t;
}
function defaultCube() {
  // 開発用のやわらかい環境（上が明るい）
  const mk = (c) => { const d = new Uint8Array(4 * 4 * 4); for (let i = 0; i < 16; i++) { d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255; } const t = new THREE.DataTexture(d, 4, 4, THREE.RGBAFormat); t.needsUpdate = true; return t; };
  const side = [60, 56, 70], up = [96, 100, 130], dn = [40, 30, 28];
  const c = new THREE.CubeTexture([mk(side), mk(side), mk(up), mk(dn), mk(side), mk(side)]);
  c.needsUpdate = true; return c;
}

// 全マテリアル共通のユニフォーム（同じ参照を共有する）
export const U = {
  uTime: { value: 0 },
  // 窓からの光（月・朝日）
  uWinDir: { value: new THREE.Vector3(0.3, 0.7, -0.6).normalize() },  // 面 → 光源
  uWinCol: { value: new THREE.Color(1, 1, 1) },
  uWinC: { value: new THREE.Vector3(0, 1.4, 0) },   // 窓の中心
  uWinX: { value: new THREE.Vector3(1, 0, 0) },
  uWinY: { value: new THREE.Vector3(0, 1, 0) },
  uWinN: { value: new THREE.Vector3(0, 0, 1) },     // 部屋の内側向き
  uWinR: { value: 0.7 },                             // ゴボ画像の半幅（m）
  uWinGobo: { value: tex1(255, 255, 255) },
  uWinAux: { value: tex1(128, 128, 128) },
  uWinUse: { value: 0 },                              // 0: ただの平行光（開発用）, 1: 窓を通す
  uWinVP: { value: new THREE.Matrix4() },
  uWinDepth: { value: tex1(255, 255, 255) },
  uWinTint: { value: tex1(255, 255, 255, 255) },
  uShadowOn: { value: 0 },
  uShadowTexel: { value: 1 / 1024 },
  uWobble: { value: 1 },
  uPLPos: { value: Array.from({ length: NPL }, () => new THREE.Vector3(0, -100, 0)) },
  uPLCol: { value: Array.from({ length: NPL }, () => new THREE.Vector4(0, 0, 0, 1)) },
  uAmbTop: { value: new THREE.Color(0.10, 0.12, 0.20) },
  uAmbBot: { value: new THREE.Color(0.06, 0.045, 0.04) },
  uBouncePos: { value: new THREE.Vector3(0, 0, 0) },
  uBounceCol: { value: new THREE.Color(0, 0, 0) },
  uEnv: { value: defaultCube() },
  uEnvGain: { value: 1 },
  uFogCol: { value: new THREE.Color(0, 0, 0) },
};

export const GLSL_NOISE = /* glsl */`
float hash11(float n){ return fract(sin(n*127.1+311.7)*43758.5453123); }
float hash21(vec2 p){ p = fract(p*vec2(123.34, 345.45)); p += dot(p, p+34.345); return fract(p.x*p.y); }
vec2 hash22(vec2 p){ float n = hash21(p); return vec2(n, hash21(p+n+17.17)); }
float hash31(vec3 p){ p = fract(p*vec3(0.1031,0.1030,0.0973)); p += dot(p, p.yzx+33.33); return fract((p.x+p.y)*p.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x), f.y); }
float vnoise3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float a=mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x), mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x), f.y);
  float b=mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x), mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x), f.y);
  return mix(a,b,f.z); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,9.7); a*=0.5; } return s; }
float fbm3(vec3 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*vnoise3(p); p=p*2.03+vec3(17.1,9.7,3.3); a*=0.5; } return s; }
`;

// 光の計算（フラグメント用）
export const GLSL_LIGHT = /* glsl */`
#define NPL ${NPL}
uniform float uTime;
uniform vec3 uWinDir, uWinCol, uWinC, uWinX, uWinY, uWinN;
uniform float uWinR, uWinUse, uShadowOn, uShadowTexel, uWobble;
uniform sampler2D uWinGobo, uWinAux, uWinDepth, uWinTint;
uniform mat4 uWinVP;
uniform vec3 uPLPos[NPL]; uniform vec4 uPLCol[NPL];
uniform vec3 uAmbTop, uAmbBot, uBouncePos, uBounceCol;
uniform samplerCube uEnv; uniform float uEnvGain;

float winShadow(vec3 P, float t){
  if (uShadowOn < 0.5) return 1.0;
  vec4 lp = uWinVP * vec4(P, 1.0);
  vec3 q = lp.xyz / lp.w * 0.5 + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  float bias = 0.0016;
  float rad = uShadowTexel * (1.2 + 2.2 * clamp(t, 0.0, 4.0));
  float s = 0.0;
  // 9点。回転させて縞を散らす
  float a = hash21(gl_FragCoord.xy) * 6.2832; vec2 r0 = vec2(cos(a), sin(a)) * rad;
  vec2 r1 = vec2(-r0.y, r0.x);
  s += step(q.z - bias, texture2D(uWinDepth, q.xy).r);
  s += step(q.z - bias, texture2D(uWinDepth, q.xy + r0).r);
  s += step(q.z - bias, texture2D(uWinDepth, q.xy - r0).r);
  s += step(q.z - bias, texture2D(uWinDepth, q.xy + r1).r);
  s += step(q.z - bias, texture2D(uWinDepth, q.xy - r1).r);
  s += step(q.z - bias, texture2D(uWinDepth, q.xy + (r0 + r1) * 0.6).r);
  s += step(q.z - bias, texture2D(uWinDepth, q.xy - (r0 + r1) * 0.6).r);
  s += step(q.z - bias, texture2D(uWinDepth, q.xy + (r0 - r1) * 0.6).r);
  s += step(q.z - bias, texture2D(uWinDepth, q.xy - (r0 - r1) * 0.6).r);
  s /= 9.0;
  return s;
}
// かけら（宙にあるガラス）の色つき影
vec3 winTint(vec3 P){
  if (uShadowOn < 0.5) return vec3(1.0);
  vec4 lp = uWinVP * vec4(P, 1.0);
  vec3 q = lp.xyz / lp.w * 0.5 + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec3(1.0);
  vec4 tc = texture2D(uWinTint, q.xy);
  return q.z > tc.a + 0.004 ? tc.rgb : vec3(1.0);
}
// 肌用: 色ガラスの光を少し暖色に寄せ（gSkinWarm）、光のむらをやわらげる（gWinSoft）。顔に強いまだらや青紫が出ないように
float gSkinWarm = 0.0, gWinSoft = 0.0;
// 窓を通ってきた光の色（影つき）。P: 世界座標
vec3 winLight(vec3 P){
  if (uWinUse < 0.5) return uWinCol;
  float dn = dot(uWinN, uWinDir);
  float t = dot(uWinC - P, uWinN) / min(dn, -0.05);   // 窓の面までさかのぼる距離
  if (t < 0.0) return vec3(0.0);
  vec3 Q = P + uWinDir * t;
  vec2 q = vec2(dot(Q - uWinC, uWinX), dot(Q - uWinC, uWinY)) / uWinR;
  vec2 uv = q * 0.5 + 0.5;
  // 厚みムラのレンズ効果: 遠いほど像がずれ、明るい筋と暗い筋に分かれる
  vec4 aux = texture2D(uWinAux, uv);
  vec2 defl = (aux.rg - 0.5) * 2.0;
  float tt = min(t, 5.0);
  // ゆらぎ（空気と光のゆらめき）
  vec2 wob = vec2(sin(q.y * 9.0 + uTime * 0.9) + sin(q.x * 13.0 - uTime * 0.63 + 1.7), cos(q.x * 8.0 + uTime * 0.71) + sin(q.y * 15.0 + uTime * 0.52)) * 0.0011 * uWobble;
  float tb = min(tt, 2.1);   // 遠い壁でも模様がくずれすぎないように、ゆがみとぼけは頭打ちにする
  vec2 uv2 = uv - defl * 0.0105 * tb - wob * (0.4 + tb);
  if (uv2.x < 0.0 || uv2.x > 1.0 || uv2.y < 0.0 || uv2.y > 1.0) return vec3(0.0);
  float lod = log2(1.0 + tb * 1.3) + 2.2 * gWinSoft;
  vec3 c = texture2DLodEXT_(uWinGobo, uv2, lod);
  float curv = (texture2D(uWinAux, uv2).b - 0.5) * 2.0;
  float focus = mix(1.0 / clamp(1.0 + curv * 0.36 * tb, 0.6, 2.0), 1.0, 0.85 * gWinSoft) * (1.0 - 0.38 * gWinSoft);
  float shimmer = 1.0 + 0.05 * uWobble * sin(uTime * 1.7 + q.x * 21.0 + q.y * 17.0);
  // 壁の厚み（窓の穴のふち）にさえぎられる分
  float rev = 1.0;
  { float zw = 3.12 - sqrt(max(0.01, 9.0 - Q.x * Q.x)) - 0.008;   // 壁の内面の奥行き（world.js の ROOM と同じ値）
    float tr = t + zw / min(dn, -0.05);
    vec3 Q2 = P + uWinDir * max(tr, 0.0); rev = smoothstep(1.055, 1.02, length(vec2(dot(Q2 - uWinC, uWinX), dot(Q2 - uWinC, uWinY))) / uWinR); }
  return uWinCol * c * focus * shimmer * rev * winShadow(P, t) * winTint(P);
}

struct Surf { vec3 P; vec3 N; vec3 V; vec3 albedo; float rough; float metal; vec3 wrap; float ao; float specK; };

float ggxD(float nh, float a){ float a2 = a*a; float d = nh*nh*(a2-1.0)+1.0; return a2/(3.14159*d*d+1e-6); }
float ggxV(float nl, float nv, float a){ float k = a*0.5+0.02; return 1.0/((nl*(1.0-k)+k)*(nv*(1.0-k)+k)*4.0+1e-4); }
vec3 fresnel(vec3 f0, float vh){ return f0 + (1.0-f0)*pow(1.0-vh, 5.0); }

vec3 litBy(Surf s, vec3 L, vec3 col){
  float nl = dot(s.N, L);
  vec3 dif = clamp((vec3(nl) + s.wrap) / (1.0 + s.wrap), 0.0, 1.0);
  vec3 f0 = mix(vec3(0.04) * s.specK, s.albedo, s.metal);
  vec3 H = normalize(L + s.V);
  float nh = max(dot(s.N, H), 0.0), nv = max(dot(s.N, s.V), 0.001), vh = max(dot(s.V, H), 0.0);
  float a = max(s.rough*s.rough, 0.002);
  float nlc = max(nl, 0.0);
  vec3 spec = fresnel(f0, vh) * ggxD(nh, a) * ggxV(nlc, nv, a) * nlc;
  return col * (s.albedo * (1.0 - s.metal) * dif / 3.14159 + min(spec, vec3(24.0)));
}

vec3 envSpec(Surf s){
  vec3 R = reflect(-s.V, s.N);
  float nv = max(dot(s.N, s.V), 0.0);
  vec3 f0 = mix(vec3(0.04) * s.specK, s.albedo, s.metal);
  vec3 F = f0 + (max(vec3(1.0 - s.rough), f0) - f0) * pow(1.0 - nv, 5.0);
  vec3 e = textureCubeLodEXT_(uEnv, R, s.rough * 6.0) * uEnvGain;
  return e * F;
}

vec3 ambient(Surf s){
  float h = s.N.y * 0.5 + 0.5;
  vec3 a = mix(uAmbBot, uAmbTop, h);
  // 床の光だまりからの照り返し
  vec3 d = uBouncePos - s.P; float d2 = dot(d, d);
  float nb = clamp(dot(s.N, d * inversesqrt(d2 + 1e-4)) * 0.6 + 0.4, 0.0, 1.0);
  a += uBounceCol * nb / (1.0 + d2 * 0.9);
  return a;
}

// まとめ: 窓の光 + 点光源 + 環境
vec3 shade(Surf s){
  vec3 c = vec3(0.0);
  vec3 wl = winLight(s.P);
  if (gSkinWarm > 0.0) wl = mix(wl, dot(wl, vec3(0.32, 0.52, 0.16)) * vec3(1.24, 1.0, 0.76), gSkinWarm);
  c += litBy(s, uWinDir, wl * 3.14159);
  for (int i = 0; i < NPL; i++) {
    vec3 d = uPLPos[i] - s.P; float d2 = dot(d, d);
    float r = uPLCol[i].a;
    float att = 1.0 / (1.0 + d2 / (r * r));
    att *= att;
    if (att > 0.0004) c += litBy(s, d * inversesqrt(d2 + 1e-6), uPLCol[i].rgb * att * 3.14159);
  }
  c += ambient(s) * s.albedo * (1.0 - s.metal) * s.ao;
  c += envSpec(s) * s.ao;
  return c;
}
`;

const VERT_TMPL = (o) => /* glsl */`
varying vec3 vWP; varying vec3 vWN; varying vec3 vOP; varying vec2 vUv; varying vec3 vICol;
uniform float uTime;
${o.vertHead || ''}
void main(){
  vec3 P = position; vec3 N = normal; mat4 MM = modelMatrix;
  vICol = vec3(1.0);
  #ifdef USE_INSTANCING
    MM = modelMatrix * instanceMatrix;
  #endif
  #ifdef USE_INSTANCING_COLOR
    vICol = instanceColor;
  #endif
  vUv = uv;
  vOP = position;
  ${o.vert || ''}
  vec4 wp = MM * vec4(P, 1.0);
  vWP = wp.xyz; vWN = normalize(mat3(MM) * N);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG_COMPAT = /* glsl */`
vec3 texture2DLodEXT_(sampler2D s, vec2 uv, float l){ return textureLod(s, uv, l).rgb; }
vec3 textureCubeLodEXT_(samplerCube s, vec3 d, float l){ return textureLod(s, d, l).rgb; }
`;

const FRAG_TMPL = (o) => /* glsl */`
varying vec3 vWP; varying vec3 vWN; varying vec3 vOP; varying vec2 vUv; varying vec3 vICol;
${FRAG_COMPAT}
${GLSL_NOISE}
${o.noLight ? 'uniform float uTime;' : GLSL_LIGHT}
${o.fragHead || ''}
void main(){
  vec3 V = normalize(cameraPosition - vWP);
  vec3 N = normalize(vWN);
  ${o.doubleSided ? 'if (!gl_FrontFacing) N = -N;' : ''}
  vec3 col = vec3(0.0); float alpha = 1.0;
  ${o.frag}
  gl_FragColor = vec4(col, alpha);
}`;

const allMats = [];
// マテリアルを作る。o.vert: 頂点の変形（P, N, MM を書き換える）、o.frag: col（HDR 線形）を決める
export function makeMat(o) {
  const uniforms = Object.assign({}, U, o.uniforms || {});
  const m = new THREE.ShaderMaterial({
    name: o.name || 'mat',
    uniforms,
    vertexShader: VERT_TMPL(o),
    fragmentShader: FRAG_TMPL(o),
    side: o.side ?? (o.doubleSided ? THREE.DoubleSide : THREE.FrontSide),
    transparent: !!o.transparent,
    depthWrite: o.depthWrite ?? !o.transparent,
    depthTest: o.depthTest ?? true,
    blending: o.blending ?? THREE.NormalBlending,
  });
  if (o.polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = o.polygonOffset; m.polygonOffsetUnits = o.polygonOffset; }
  // 影用（深度のみ）。同じ頂点変形を使う
  if (o.shadow !== false) {
    m.userData.depthMat = new THREE.ShaderMaterial({
      name: (o.name || 'mat') + '_depth',
      uniforms,
      vertexShader: VERT_TMPL(o),
      fragmentShader: `void main(){ gl_FragColor = vec4(1.0); }`,
      side: o.shadowSide ?? THREE.DoubleSide,
      colorWrite: false,
    });
  }
  allMats.push(m);
  return m;
}

// 標準的な不透明マテリアル用のフラグメント断片
export const FRAG_STD = /* glsl */`
  Surf s; s.P = vWP; s.N = N; s.V = V; s.albedo = albedo; s.rough = rough; s.metal = metal; s.wrap = vec3(wrap); s.ao = ao; s.specK = specK;
  col = shade(s) + emissive;
`;

export function stdMat(o) {
  return makeMat(Object.assign({}, o, {
    frag: /* glsl */`
      vec3 albedo = vec3(0.8); float rough = 0.6, metal = 0.0, wrap = 0.0, ao = 1.0, specK = 1.0; vec3 emissive = vec3(0.0);
      ${o.surf || ''}
      ${FRAG_STD}
    `,
  }));
}

export { THREE };

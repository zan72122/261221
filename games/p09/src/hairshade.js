// 髪の光り方（毛の中の散乱・2種のツヤのずれ・束の内側の自己影・逆光の金の縁取り）
// 毛1本を「うろこ（キューティクル）が根もと側へ傾いた透明な筒」とみなす:
//   R   … 表面で1回はねる白いツヤ（根もと側へずれる）
//   TT  … 毛を通りぬける光（逆光で金色に透ける。毛先側へ少しずれる）
//   TRT … 毛の中で1回はねて出てくる色つきのツヤ（毛先側へ大きくずれる・きらめく）
// uGloss（とかした量の蓄積）で、毛筋の細かさ・ツヤの帯のそろい方・きらめきが上がる。
export const GLSL_HAIR = /* glsl */`
uniform vec3 uHairBase, uHairTip, uHairDeep;
// 毛筋ごとの乱れ: a = 束のまわりの位置(0..1), s = 長さ方向の位置, seed = 束の種
// 戻り値 x: ずれ（ツヤの位置の乱れ）, y: 明るさ, z: 毛筋の中での横位置(-1..1), w: 毛筋の番号の乱数
vec4 hairFiber(float a, float s, float seed, float order){
  float nF = mix(5.0, 15.0, uGloss);                         // とかすほど毛筋が細かく見える
  float fa = a * nF + seed * 31.7;
  float id = floor(fa), fr = fract(fa);
  float r1 = hash21(vec2(id, seed * 91.3)), r2 = hash21(vec2(id + 7.0, seed * 13.1));
  float wob = vnoise2(vec2(s * mix(9.0, 4.0, order), id * 3.1 + seed * 50.0)) - 0.5;  // 長さ方向のうねり
  float jit = mix(0.34, 0.035, order);                       // そろっていない髪ほどツヤがばらける
  float sh = (r1 - 0.5) * jit + wob * jit * 1.1;
  float br = 0.80 + 0.40 * r2;
  return vec4(sh, br, fr * 2.0 - 1.0, r1);
}
float hairGauss(float b, float x){ return exp(-0.5 * x * x / (b * b)) / (2.5066 * b); }
// 1つの光についての3つの山。T: 根もと→毛先, N: かたまりの法線
// trans: 光から見た手前の髪を通ってきた量(0..1), backW: 透ける光の重み
vec3 hairLobes(vec3 T, vec3 N, vec3 V, vec3 L, vec3 base, float rough, float order, float trans, float glint, out vec3 scatter){
  float sTL = clamp(dot(T, L), -1.0, 1.0), sTV = clamp(dot(T, V), -1.0, 1.0);
  float thL = asin(sTL), thV = asin(sTV);
  float thH = 0.5 * (thL + thV), thD = 0.5 * (thV - thL);
  vec3 Lp = L - sTL * T, Vp = V - sTV * T;
  float cosPhi = dot(Lp, Vp) * inversesqrt(dot(Lp, Lp) * dot(Vp, Vp) + 1e-5);
  float cosHalf = sqrt(saturate(0.5 + 0.5 * cosPhi));
  float cosD = max(cos(thD), 0.05);
  float aR = -0.115, bR = rough;                               // うろこの傾き: 根もと側へ
  // R
  float MR = hairGauss(bR, thH - aR);
  float fr = 0.046 + 0.954 * pow(1.0 - sqrt(saturate(0.5 + 0.5 * dot(V, L))), 5.0);
  vec3 R = vec3(MR * 0.25 * cosHalf * fr * 2.6);
  // TT（逆光）
  float MTT = hairGauss(bR * 0.62, thH + aR * 0.5);
  float NTT = exp(-3.65 * cosPhi - 3.98);
  vec3 absorb = pow(base, vec3(0.55 / cosD));
  vec3 TT = absorb * (MTT * NTT * 1.55);
  // TRT（色つきのツヤ・きらめき）
  float MTRT = hairGauss(bR * 1.9, thH + aR * 1.5);
  float NTRT = exp(17.0 * cosPhi - 16.78) + 0.045 + glint * 1.6 * exp(40.0 * cosPhi - 39.0);
  vec3 TRT = pow(base, vec3(0.85 / cosD)) * (MTRT * NTRT * 0.62);
  // 毛の中で散らばった光（やわらかい色つきの明るさ）
  float kaj = sqrt(saturate(1.0 - sTL * sTL));
  float wrap = saturate((dot(N, L) + 0.45) / 1.45);
  scatter = sqrt(base) * mix(wrap, kaj * (0.35 + 0.65 * wrap), 0.45) * 0.34;
  // 影の中では白いツヤから先に消え、透けた色だけが残る
  vec3 col = (R * trans * trans + TRT * trans) * mix(0.55, 1.0, order) + TT * mix(trans, 1.0, 0.25);
  return col;
}
// まとめ: 髪1点の色
//  T, N, V: 世界。a,s,seed: 毛筋の座標。depthIn: 光から見てもぐった深さ(m)。ao: 束の内側の暗さ(0..1)。order: そろい具合(0..1)
vec3 hairShade(vec3 T, vec3 N, vec3 V, vec3 wp, float a, float s, float seed, float tip, float depthIn, float ao, float order){
  vec4 fb = hairFiber(a, s, seed, order);
  vec3 base = mix(uHairBase, uHairTip, tip) * mix(vec3(0.86, 0.80, 0.70), vec3(1.10, 1.06, 1.0), fb.w);
  base = mix(uHairDeep, base, mix(0.72, 1.0, ao));
  // 毛筋ごとにツヤの位置をずらす（＝ T を法線の方へ傾ける）、毛筋の丸み
  vec3 B = normalize(cross(T, N));
  vec3 Tf = normalize(T + N * fb.x);
  vec3 Nf = normalize(N + B * fb.z * mix(0.55, 0.30, uGloss));
  float rough = mix(0.21, 0.105, order * (0.55 + 0.45 * uGloss));
  float glint = uGloss * order * step(0.86, fb.w + 0.10 * sin(s * 190.0 + seed * 40.0));
  // 太陽: もぐった深さで弱まる（束の内側の自己影）
  float sig = 16.0;
  float trans = exp(-depthIn * sig);
  vec3 sc;
  vec3 col = hairLobes(Tf, Nf, V, uSunDir, base, rough, order, trans, glint, sc) * uSunCol;
  col += sc * uSunCol * mix(trans, 1.0, 0.10) * pow(base, vec3(1.0 - trans) * 0.9);
  // 逆光のふちどり: かたまりのふちで、太陽が向こう側にあるとき金色に光る
  float edge = pow(1.0 - saturate(abs(dot(N, V))), 2.6);
  float behind = pow(saturate(dot(-V, uSunDir) * 0.5 + 0.5), 2.2);
  col += pow(base, vec3(0.42)) * uSunCol * edge * behind * mix(trans, 1.0, 0.35) * 0.62;
  // 顔を照らす光（影の地図なし。束の内側ほど暗い）
  vec3 sc2;
  float occ = mix(0.30, 1.0, ao);
  col += hairLobes(Tf, Nf, V, uKeyDir, base, rough * 1.15, order, occ, glint * 0.6, sc2) * uKeyCol;
  col += sc2 * uKeyCol * occ;
  // 床からの照り返し
  vec3 bl = uBouncePos - wp; float bd = length(bl); bl /= bd;
  vec3 sc3; vec3 bc = uBounceCol / (1.0 + bd * bd);
  col += (hairLobes(Tf, Nf, V, bl, base, rough * 1.4, order, occ, 0.0, sc3) * 0.6 + sc3) * bc * occ;
  // 環境光: 毛の中で色が濃くなる
  vec3 amb = ambientLight(normalize(Nf + T * 0.2));
  col += base * amb * mix(0.25, 1.0, ao) * 0.62;
  // 空のうすい映り（天使の輪の下地）
  float skyM = hairGauss(rough * 2.2, asin(clamp(dot(Tf, normalize(vec3(0.0, 1.0, 0.0) + V)), -1.0, 1.0)) + 0.1);
  col += uAmbSky * skyM * 0.10 * occ;
  col *= fb.y * mix(0.80, 1.0, 1.0 - abs(fb.z) * abs(fb.z) * mix(0.9, 0.5, uGloss));   // 毛筋のすき間の暗さ
  return col;
}
`;

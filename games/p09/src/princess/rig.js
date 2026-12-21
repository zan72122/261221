// 姫の骨組み（首・頭・上半身）と表情の uniform。全部の部品のシェーダが同じ参照を使う。
import { THREE } from '../gl.js';
import { EYE, LID, PIVOT } from './def.js';

export const HEAD_SCALE = 0.14;
export const RIG = {
  uMNeck: { value: new THREE.Matrix4() },   // 首の骨（肌の座標 → 肌の座標）
  uMHead: { value: new THREE.Matrix4() },   // 頭の骨（首の回転もふくむ）
  uMChest: { value: new THREE.Matrix4() },  // 上半身（腰を中心にひねる・傾く）
  uBreath: { value: 0 },                    // 呼吸（0..1）
  uBlink: { value: new THREE.Vector2(0, 0) },   // まばたき（左, 右）
  uLidLo: { value: new THREE.Vector2(0, 0) },   // 下まぶた（笑うと上がる）
  uSmile: { value: 0 }, uOh: { value: 0 }, uBrow: { value: 0 },
};

const f = (x) => { const s = String(x); return /[.e]/.test(s) ? s : s + '.0'; };
export const GLSL_EYEDEF = /* glsl */`
const vec3 EYE_C = vec3(${f(EYE.x)}, ${f(EYE.y)}, ${f(EYE.z)});
const float EYE_R = ${f(EYE.r)}; const float EYE_LID = ${f(EYE.lid)}; const float EYE_TOE = ${f(EYE.toe)};
const float LID_TI = ${f(LID.thIn)}; const float LID_TO = ${f(LID.thOut)}; const float LID_PI = ${f(LID.phIn)}; const float LID_PO = ${f(LID.phOut)};
float lidArch(float t, float p, float q){ return pow(max(sin(3.14159265 * pow(clamp(t, 0.0, 1.0), p)), 0.0), q); }
float lidT(float th){ return (th - LID_TI) / (LID_TO - LID_TI); }
float lidUpper(float th){ float t = lidT(th); return mix(LID_PI, LID_PO, t) + ${f(LID.upA)} * lidArch(t, ${f(LID.upP)}, ${f(LID.upQ)}); }
float lidLower(float th){ float t = lidT(th); return mix(LID_PI, LID_PO, t) - ${f(LID.loA)} * lidArch(t, ${f(LID.loP)}, ${f(LID.loQ)}); }
// 肌の座標 → 目の局所（左右を鏡うつし）
vec3 eyeLocal(vec3 p){ float sd = p.x < 0.0 ? -1.0 : 1.0; vec3 q = vec3(sd * (p.x - sd * EYE_C.x), p.y - EYE_C.y, p.z - EYE_C.z);
  float c = cos(EYE_TOE), s = sin(EYE_TOE); return vec3(q.x * c - q.z * s, q.y, q.x * s + q.z * c); }
vec3 eyeLocalInv(vec3 q, float sd){ float c = cos(EYE_TOE), s = sin(EYE_TOE); vec3 p = vec3(q.x * c + q.z * s, q.y, -q.x * s + q.z * c);
  return vec3(sd * p.x + sd * EYE_C.x, p.y + EYE_C.y, p.z + EYE_C.z); }
`;

export const GLSL_RIG = /* glsl */`
uniform mat4 uMNeck, uMHead, uMChest; uniform float uBreath, uSmile, uOh, uBrow; uniform vec2 uBlink, uLidLo;
${GLSL_EYEDEF}
float rigWN(vec3 r){ return smoothstep(-0.215, -0.135, r.y + 0.35 * (r.z + 0.03)); }
float rigWH(vec3 r){ return smoothstep(-0.128, -0.066, r.y + 0.35 * (r.z + 0.03)); }
float rigWC(vec3 r){ return smoothstep(-0.60, -0.34, r.y); }
// まぶたの回転（ang: ラジアン。目の横軸まわり）
void lidRotate(inout vec3 p, inout vec3 n, float ang){
  float sd = p.x < 0.0 ? -1.0 : 1.0;
  vec3 q = eyeLocal(p);
  float c = cos(ang), s = sin(ang);
  q = vec3(q.x, q.y * c + q.z * s, q.z * c - q.y * s);
  p = eyeLocalInv(q, sd);
  // 法線（向きだけ回す）
  float ct = cos(EYE_TOE), st = sin(EYE_TOE);
  vec3 m = vec3(sd * n.x, n.y, n.z); m = vec3(m.x * ct - m.z * st, m.y, m.x * st + m.z * ct);
  m = vec3(m.x, m.y * c + m.z * s, m.z * c - m.y * s);
  m = vec3(m.x * ct + m.z * st, m.y, -m.x * st + m.z * ct); n = vec3(sd * m.x, m.y, m.z);
}
// 眉の上げ下げ（肌と眉の毛で同じ式）
vec3 browShift(vec3 r){ float ax = abs(r.x); float g = exp(-pow((ax - 0.034) / 0.030, 2.0) - pow((r.y - 0.034) / 0.017, 2.0)) * step(0.02, r.z);
  return vec3(0.0, 0.0045 * uBrow * g, 0.0006 * uBrow * g); }
// 頭を少し大きく（首の付け根を中心に。首のところでなめらかに 1 へもどる）
const vec3 HS_PIV = vec3(0.0, -0.125, -0.02);
vec3 headScaleP(vec3 p, vec3 r){ float k = 1.0 + ${HEAD_SCALE.toFixed(3)} * smoothstep(-0.135, -0.065, r.y + 0.3 * (r.z + 0.02)); return HS_PIV + (p - HS_PIV) * k; }
// 首・頭・上半身
void rigBody(inout vec3 p, inout vec3 n, vec3 r, float wn, float wh, float wc){
  float br = uBreath * smoothstep(-0.50, -0.31, r.y) * (1.0 - smoothstep(-0.25, -0.17, r.y));
  p.z += 0.0042 * br * smoothstep(-0.03, 0.03, r.z); p.y += 0.0022 * uBreath * smoothstep(-0.46, -0.24, r.y) * (1.0 - wh);
  vec3 pn = (uMNeck * vec4(p, 1.0)).xyz, ph = (uMHead * vec4(p, 1.0)).xyz;
  vec3 nn = mat3(uMNeck) * n, nh = mat3(uMHead) * n;
  p = mix(mix(p, pn, wn), ph, wh); n = mix(mix(n, nn, wn), nh, wh);
  p = mix(p, (uMChest * vec4(p, 1.0)).xyz, wc); n = normalize(mix(n, mat3(uMChest) * n, wc));
}
void rigSkin(inout vec3 p, inout vec3 n, vec3 r){ p = headScaleP(p, r); rigBody(p, n, r, rigWN(r), rigWH(r), rigWC(r)); }
void rigHead(inout vec3 p, inout vec3 n){ p = headScaleP(p, vec3(0.0, 0.05, 0.0)); rigBody(p, n, vec3(0.0, 0.05, 0.0), 1.0, 1.0, 1.0); }
`;

// 頭・首・上半身の姿勢から行列を作る
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _t2 = new THREE.Matrix4();
function about(out, pivot, yaw, pitch, roll) {
  _e.set(pitch, yaw, roll, 'YXZ'); _q.setFromEuler(_e);
  out.makeRotationFromQuaternion(_q);
  _t.makeTranslation(pivot[0], pivot[1], pivot[2]); _t2.makeTranslation(-pivot[0], -pivot[1], -pivot[2]);
  return out.premultiply(_t).multiply(_t2);
}
// pose = { headYaw, headPitch, headRoll, chestYaw, chestPitch, chestRoll }（ラジアン）
export function setPose(pose) {
  const k = 0.38; // 首が受け持つ割合
  about(RIG.uMNeck.value, PIVOT.neck, pose.headYaw * k, pose.headPitch * k, pose.headRoll * k);
  about(_m, PIVOT.head, pose.headYaw * (1 - k), pose.headPitch * (1 - k), pose.headRoll * (1 - k));
  RIG.uMHead.value.copy(RIG.uMNeck.value).multiply(_m);
  about(RIG.uMChest.value, PIVOT.chest, pose.chestYaw || 0, pose.chestPitch || 0, pose.chestRoll || 0);
}
// 頭の拡大（シェーダの headScaleP と同じ）
export function headScale(v) { const ry = v.y + 0.3 * (v.z + 0.02); let t = (ry + 0.135) / 0.07; t = Math.min(Math.max(t, 0), 1); const k = 1 + HEAD_SCALE * t * t * (3 - 2 * t); return v.set(v.x * k, -0.125 + (v.y + 0.125) * k, -0.02 + (v.z + 0.02) * k); }
// 肌の座標の点（頭に固定）を、姿勢をかけた肌の座標へ
export function headPoint(v) { return headScale(v).applyMatrix4(RIG.uMHead.value).applyMatrix4(RIG.uMChest.value); }
export function chestPoint(v) { return v.applyMatrix4(RIG.uMChest.value); }

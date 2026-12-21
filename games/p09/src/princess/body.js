// 体: 腕（2関節 IK・骨の重みで変形）・手・袖・ドレス
import { THREE, makeMat, GLSL_COMMON } from '../gl.js';
import { RIG, GLSL_RIG } from './rig.js';
import { GLSL_SKIN_LIGHT } from './skin.js';

export const ARM = { upper: 0.205, fore: 0.190 };
const WR = ARM.upper + ARM.fore;
const SHOULDER = new THREE.Vector3(0.121, -0.218, -0.030);
const sc = (r, g, b) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);

export const DRESS_COL = {
  uBodice: { value: sc(122, 70, 160) }, uSkirt: { value: sc(168, 128, 212) }, uSkirt2: { value: sc(214, 160, 214) },
  uLace: { value: sc(246, 168, 196) }, uSleeveA: { value: sc(236, 186, 222) }, uSleeveB: { value: sc(160, 116, 206) },
};

// 布の光（サテンのつや＋けば立ちの光）
const GLSL_CLOTH = /* glsl */`
vec3 clothShade(vec3 alb, vec3 n, vec3 v, vec3 wp, float ao, float sheen, float gloss){
  float sh = sunShadow(wp, n, 2.0);
  float ndl = dot(n, uSunDir);
  vec3 col = alb * uSunCol * saturate((ndl + 0.15) / 1.15) * sh;
  col += alb * uKeyCol * saturate(dot(n, uKeyDir) * 0.6 + 0.4) * mix(0.55, 1.0, ao);
  vec3 bl = uBouncePos - wp; float bd = length(bl); bl /= bd;
  col += alb * uBounceCol * saturate(dot(n, bl) * 0.6 + 0.4) / (1.0 + bd * bd) * ao;
  col += alb * ambientLight(n) * ao;
  float nv = saturate(dot(n, v));
  // ふちが明るくなる布らしさ
  float rim = pow(1.0 - nv, 3.0);
  col += sheen * rim * (ambientLight(-v) * 0.6 + uSunCol * 0.25 * sh * saturate(dot(-v, uSunDir) * 0.5 + 0.5)) * mix(vec3(1.0), alb * 2.0, 0.5) * ao;
  // サテンのつや
  vec3 h = normalize(v + uSunDir); float nh = saturate(dot(n, h));
  col += uSunCol * pow(nh, 40.0) * gloss * sh * saturate(ndl) * 0.6;
  vec3 hk = normalize(v + uKeyDir);
  col += uKeyCol * pow(saturate(dot(n, hk)), 24.0) * gloss * 0.35 * ao;
  return col;
}`;

function armMaterial() {
  return makeMat({
    uniforms: { ...RIG, uB0: { value: new THREE.Matrix4() }, uB1: { value: new THREE.Matrix4() }, uB2: { value: new THREE.Matrix4() }, uSkin: { value: sc(255, 222, 202) }, uNail: { value: sc(255, 196, 196) } },
    vertexShader: /* glsl */`
      ${GLSL_COMMON}
      uniform mat4 uB0, uB1, uB2;
      attribute vec4 aBone, aAux;
      varying vec3 vN, vW, vR; varying vec2 vA;
      void main(){
        mat4 M = uB0 * aBone.x + uB1 * aBone.y + uB2 * aBone.z;
        vec3 p = (M * vec4(position, 1.0)).xyz, n = normalize(mat3(M) * normal.xyz);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vW = wp.xyz; vN = normalize(mat3(modelMatrix) * n); vR = position; vA = aAux.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_SKIN_LIGHT}
      uniform vec3 uSkin, uNail;
      varying vec3 vN, vW, vR; varying vec2 vA;
      void main(){
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
        float nail = vA.y;
        vec3 alb = uSkin * (0.97 + 0.03 * vnoise3(vR * 300.0));
        // 指先・ひじは少し赤い
        float tipW = smoothstep(-0.45, -0.52, vR.y);
        alb = mix(alb, vec3(0.96, 0.66, 0.58), tipW * 0.25);
        alb = mix(alb, uNail, nail);
        vec3 col = skinShade(alb, n, v, vW, vA.x, mix(0.75, 1.0, vA.x), 0.35 * tipW, mix(0.5, 0.22, nail), mix(0.6, 2.2, nail));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
function sleeveMaterial() {
  return makeMat({
    uniforms: { ...RIG, ...DRESS_COL, uB0: { value: new THREE.Matrix4() } },
    vertexShader: /* glsl */`
      ${GLSL_COMMON}
      uniform mat4 uB0; attribute vec4 aAux;
      varying vec3 vN, vW, vR; varying vec2 vA;
      void main(){
        vec3 p = (uB0 * vec4(position, 1.0)).xyz, n = normalize(mat3(uB0) * normal.xyz);
        vec4 wp = modelMatrix * vec4(p, 1.0); vW = wp.xyz; vN = normalize(mat3(modelMatrix) * n); vR = position; vA = aAux.xy;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_CLOTH}
      uniform vec3 uSleeveA, uSleeveB, uLace;
      varying vec3 vN, vW, vR; varying vec2 vA;
      void main(){
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
        float a = atan(vR.z, vR.x - 0.01);
        float stripe = smoothstep(0.35, 0.65, abs(fract(a * 9.0 / 6.2831 + 0.25) - 0.5) * 2.0);
        vec3 alb = mix(uSleeveA, uSleeveB, stripe);
        alb = mix(alb, uLace, vA.y);
        vec3 col = clothShade(alb, n, v, vW, vA.x, 0.9, mix(0.5, 0.9, stripe));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
function dressMaterial() {
  return makeMat({
    uniforms: { ...RIG, ...DRESS_COL },
    vertexShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_RIG}
      attribute vec4 aAux;
      varying vec3 vN, vW, vR; varying vec4 vA;
      void main(){
        vec3 p = position, n = normalize(normal.xyz), r = position;
        // すそのゆれ
        float hem = smoothstep(-0.75, -1.07, r.y);
        float a = atan(r.x, r.z - 0.15);
        p.x += sin(uTime * 0.9 + a * 3.0) * 0.004 * hem + uWind.x * 0.02 * hem;
        p.z += cos(uTime * 0.7 + a * 2.0) * 0.004 * hem + uWind.z * 0.02 * hem;
        rigSkin(p, n, r);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vW = wp.xyz; vN = normalize(mat3(modelMatrix) * n); vR = r; vA = aAux;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_CLOTH}
      uniform vec3 uBodice, uSkirt, uSkirt2, uLace;
      varying vec3 vN, vW, vR; varying vec4 vA;
      void main(){
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
        float kind = vA.y, fold = vA.z, rimN = vA.w, ao = vA.x;
        // スカート: 小さな花の模様と、ひだの奥の濃さ
        vec2 q = vec2(atan(vR.x, vR.z - 0.15) * 0.35, vR.y) * 34.0;
        vec2 cell = floor(q), f = fract(q) - 0.5;
        vec2 jit = hash22(cell) - 0.5;
        float dot1 = smoothstep(0.16, 0.06, length(f - jit * 0.4));
        vec3 sk = mix(uSkirt, uSkirt2, smoothstep(-0.95, -1.06, vR.y) * 0.7);
        sk = mix(sk, uSkirt2 * 1.15, dot1 * 0.45);
        sk *= mix(0.80, 1.06, fold);
        // ボディス: 胸の前の編み上げ
        vec3 bo = uBodice;
        float ax = abs(vR.x);
        float laceZone = step(ax, 0.026) * step(0.0, vR.z) * smoothstep(-0.30, -0.29, -vR.y - 0.0) ;
        float yy = (vR.y + 0.30) / 0.022;
        float cross1 = abs(fract(yy + ax / 0.022) - 0.5), cross2 = abs(fract(yy - ax / 0.022) - 0.5);
        float lace = (1.0 - smoothstep(0.06, 0.13, min(cross1, cross2))) * step(ax, 0.020) * step(vR.y, -0.300) * step(-0.465, vR.y) * step(0.0, vR.z);
        float eyelet = step(abs(ax - 0.021), 0.003) * step(0.0, vR.z) * step(abs(fract(yy) - 0.5), 0.12) * step(vR.y, -0.300) * step(-0.465, vR.y);
        bo = mix(bo, uLace, lace);
        bo = mix(bo, vec3(0.85, 0.72, 0.40), eyelet);
        // えりのふちどり（金色のパイピング）
        bo = mix(bo, uLace * 1.05, rimN * 0.85);
        vec3 alb = mix(bo, sk, kind);
        float gloss = mix(0.7, 0.45, kind) + lace * 0.4;
        vec3 col = clothShade(alb, n, v, vW, ao, mix(0.6, 1.0, kind), gloss);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function mirrorGeometry(geo) {
  const g = geo.clone();
  const p = g.attributes.position;
  const arr = new Float32Array(p.array); for (let i = 0; i < arr.length; i += 3) arr[i] = -arr[i];
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const n = g.attributes.normal; const na = new Int16Array(n.array); for (let i = 0; i < na.length; i += 4) na[i] = -na[i];
  g.setAttribute('normal', new THREE.BufferAttribute(na, 4, true));
  const ix = g.index.array, ni = new Uint32Array(ix.length); for (let i = 0; i < ix.length; i += 3) { ni[i] = ix[i]; ni[i + 1] = ix[i + 2]; ni[i + 2] = ix[i + 1]; }
  g.setIndex(new THREE.BufferAttribute(ni, 1));
  return g;
}

// 2関節 IK（左腕の座標で解く）
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Matrix4(), _t = new THREE.Matrix4();
function frame(out, X, Y, Z, o) { out.set(X.x, Y.x, Z.x, o.x, X.y, Y.y, Z.y, o.y, X.z, Y.z, Z.z, o.z, 0, 0, 0, 1); return out; }
class Arm {
  constructor(side, bins, group) {
    this.side = side;
    const geoA = side > 0 ? bins.arm.geo : mirrorGeometry(bins.arm.geo);
    const geoS = side > 0 ? bins.sleeve.geo : mirrorGeometry(bins.sleeve.geo);
    this.mat = armMaterial(); this.smat = sleeveMaterial();
    this.mesh = new THREE.Mesh(geoA, this.mat); this.mesh.frustumCulled = false;
    this.sleeve = new THREE.Mesh(geoS, this.smat); this.sleeve.frustumCulled = false;
    group.add(this.mesh, this.sleeve);
    this.wrist = new THREE.Vector3(0.085, -0.52, 0.20); this.handDir = new THREE.Vector3(0, -0.4, 1).normalize(); this.palm = new THREE.Vector3(0, -1, 0);
    this.pole = new THREE.Vector3(0.6, -0.3, -0.7);
    this.elbow = new THREE.Vector3();
  }
  // 目標は左腕の座標系（右腕は x を反転して渡す）
  solve(chestM0) {
    const chestM = this.side > 0 ? chestM0 : _m.makeScale(-1, 1, 1).multiply(chestM0).multiply(_t.makeScale(-1, 1, 1));
    const S = _v.copy(SHOULDER).applyMatrix4(chestM);
    const W = this.wrist.clone();
    const a = ARM.upper, b = ARM.fore;
    const d0 = _a.subVectors(W, S); let d = d0.length();
    const dir = d0.clone().normalize();
    d = Math.min(Math.max(d, 0.08), a + b - 0.002);
    W.copy(S).addScaledVector(dir, d);
    const ca = (a * a + d * d - b * b) / (2 * a * d), al = Math.acos(Math.min(Math.max(ca, -1), 1));
    const pole = this.pole.clone().addScaledVector(dir, -this.pole.dot(dir)).normalize();
    const E = S.clone().addScaledVector(dir, Math.cos(al) * a).addScaledVector(pole, Math.sin(al) * a);
    this.elbow.copy(E);
    const dU = E.clone().sub(S).normalize(), dF = W.clone().sub(E).normalize();
    let X = new THREE.Vector3().crossVectors(dU, dF).multiplyScalar(-1);
    if (X.lengthSq() < 1e-6) X.crossVectors(dU, pole).multiplyScalar(-1);
    X.normalize();
    const Yu = dU.clone().negate(), Zu = new THREE.Vector3().crossVectors(X, Yu);
    const Yf = dF.clone().negate(), Zf = new THREE.Vector3().crossVectors(X, Yf);
    const B0 = frame(new THREE.Matrix4(), X, Yu, Zu, S);
    const B1 = frame(new THREE.Matrix4(), X, Yf, Zf, E).multiply(_t.makeTranslation(0, ARM.upper, 0));
    // 手
    const Yh = this.handDir.clone().negate().normalize();
    let Xh = this.palm.clone().negate(); Xh.addScaledVector(Yh, -Xh.dot(Yh)).normalize();
    const Zh = new THREE.Vector3().crossVectors(Xh, Yh);
    const B2 = frame(new THREE.Matrix4(), Xh, Yh, Zh, W).multiply(_t.makeTranslation(0, WR, 0));
    if (this.side < 0) { const Mi = new THREE.Matrix4().makeScale(-1, 1, 1); for (const B of [B0, B1, B2]) B.premultiply(Mi).multiply(Mi); }
    this.mat.uniforms.uB0.value.copy(B0); this.mat.uniforms.uB1.value.copy(B1); this.mat.uniforms.uB2.value.copy(B2);
    this.smat.uniforms.uB0.value.copy(B0);
  }
}

// 腕の形（左腕の座標。右腕は x を反転して使う）: [手首, 手の向き, 手のひらの向き, ひじの向き]
export const ARM_POSES = {
  lap: [[0.070, -0.488, 0.215], [-0.38, -0.20, 0.90], [0.05, -1, 0.15], [0.55, -0.15, -0.8]],
  lapOpen: [[0.095, -0.478, 0.235], [-0.10, -0.30, 0.95], [0.20, -1, 0.0], [0.55, -0.15, -0.8]],
  chest: [[0.040, -0.335, 0.140], [-0.55, 0.55, 0.62], [-0.2, -0.1, -1], [0.7, -0.4, -0.5]],
  reach: [[0.200, -0.430, 0.330], [0.30, -0.35, 0.89], [0.10, -1, 0.15], [0.80, -0.3, -0.5]],
  wave: [[0.200, -0.200, 0.200], [0.15, 0.95, 0.25], [0.15, 0.1, -1], [0.9, -0.4, -0.2]],
  braid: [[-0.035, -0.290, 0.105], [-0.45, 0.62, 0.64], [0.6, -0.1, 0.8], [0.75, -0.55, -0.3]],
  sill: [[0.330, -0.330, 0.060], [0.82, -0.25, 0.50], [0.0, -1, 0.0], [0.4, -0.7, -0.6]],
  cheek: [[0.045, -0.140, 0.120], [-0.15, 0.95, 0.30], [-0.85, 0.1, -0.4], [0.75, -0.6, -0.1]],
  sillFront: [[0.115, -0.205, 0.235], [-0.10, -0.05, 1.0], [0.05, -1, 0.10], [0.85, -0.45, -0.25]],
};
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export function buildBody(bins, skinGroup) {
  const dress = new THREE.Mesh(bins.dress.geo, dressMaterial()); dress.frustumCulled = false;
  skinGroup.add(dress);
  const armL = new Arm(1, bins, skinGroup), armR = new Arm(-1, bins, skinGroup);
  const st = { L: { pose: 'lap', k: 3, off: new THREE.Vector3() }, R: { pose: 'lap', k: 3, off: new THREE.Vector3() } };
  const tv = new THREE.Vector3();
  function drive(arm, s, dt, t) {
    const P = ARM_POSES[s.pose] || ARM_POSES.lap;
    const sx = arm.side;
    const wob = Math.sin(t * 0.9 + sx) * 0.004;
    tv.set(P[0][0], P[0][1] + wob, P[0][2]).add(s.off);
    arm.wrist.x = damp(arm.wrist.x, tv.x, s.k, dt); arm.wrist.y = damp(arm.wrist.y, tv.y, s.k, dt); arm.wrist.z = damp(arm.wrist.z, tv.z, s.k, dt);
    arm.handDir.lerp(tv.set(...P[1]).normalize(), 1 - Math.exp(-s.k * dt)).normalize();
    arm.palm.lerp(tv.set(...P[2]).normalize(), 1 - Math.exp(-s.k * dt)).normalize();
    arm.pole.lerp(tv.set(...P[3]).normalize(), 1 - Math.exp(-s.k * dt)).normalize();
  }
  return {
    dress, armL, armR, st,
    // side: 'L' | 'R', pose 名。off は手首のずらし（姫の左腕の座標）
    pose(side, name, k = 3, off) { const s = st[side]; s.pose = name; s.k = k; if (off) s.off.copy(off); else s.off.set(0, 0, 0); },
    update(dt, t) { drive(armL, st.L, dt, t); drive(armR, st.R, dt, t); armL.solve(RIG.uMChest.value); armR.solve(RIG.uMChest.value); },
    snap() { for (const [arm, s] of [[armL, st.L], [armR, st.R]]) { drive(arm, s, 10, 0); } armL.solve(RIG.uMChest.value); armR.solve(RIG.uMChest.value); },
  };
}

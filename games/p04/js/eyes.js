// Eyeball: real sphere with a bulged cornea; iris is shaded with refraction through the
// cornea onto a recessed iris plane; lids cast analytic occlusion onto the ball.
import * as THREE from '../lib/three.module.min.js';

export function makeEyeGeometry(E) {
  const R = E.R;
  const g = new THREE.SphereGeometry(R, 72, 56);
  const p = g.attributes.position;
  const sinL = E.irisR / R, cosL = Math.sqrt(1 - sinL * sinL), limb = Math.asin(sinL);
  const rc = 0.78, zc = cosL - Math.sqrt(rc * rc - sinL * sinL);
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) / R, y = p.getY(i) / R, z = p.getZ(i) / R;
    const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
    const ang = Math.acos(Math.min(1, Math.max(-1, z)));
    if (ang < limb * 1.1) {
      const b = z * zc;
      const t = b + Math.sqrt(Math.max(0, b * b - (zc * zc - rc * rc)));
      let w = (limb * 1.1 - ang) / (limb * 0.25); w = Math.min(1, Math.max(0, w)); w = w * w * (3 - 2 * w);
      const rr = R * (1 + (t - 1) * w);
      p.setXYZ(i, x * rr, y * rr, z * rr);
    }
  }
  g.userData.zc = zc; g.userData.rc = rc;
  return g;
}

const VERT = /* glsl */ `
uniform mat3 uEyeRot;
varying vec3 vObj;
varying vec3 vSock;
void main(){
  vObj = position;
  vSock = uEyeRot * position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
#include <common>
uniform float uR, uIrisR, uPupil, uZc, uRc, uSide, uBlink, uSmile;
uniform vec3 uCamObj, uLightObj, uLightColor, uAmbSky, uAmbGround, uCamUpObj, uCamRightObj;
uniform mat3 uEyeRot;
uniform vec4 uLidA;   // a0, awIn, awOut, tilt
uniform vec2 uLidE;   // EU, EL
uniform vec3 uIrisA, uIrisB, uIrisC;
varying vec3 vObj;
varying vec3 vSock;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void lidCurves(float a, out float s, out float eu, out float el){
  s = (a - uLidA.x) / (a < uLidA.x ? uLidA.y : uLidA.z);
  float sc = clamp(s, -1.0, 1.0);
  float su = sc + 0.12 * (1.0 - sc * sc);
  float sl = sc - 0.10 * (1.0 - sc * sc);
  float up = pow(max(0.0, 1.0 - pow(abs(su), 2.3)), 0.62);
  float lo = pow(max(0.0, 1.0 - pow(abs(sl), 2.0)), 0.85);
  eu = uLidE.x * up + uLidA.w * sc;
  el = -uLidE.y * lo + uLidA.w * sc;
}
void main(){
  vec3 P = vObj;
  vec3 d = normalize(P);
  vec3 V = normalize(uCamObj - P);
  float sinL = uIrisR / uR;
  float limb = asin(sinL);
  float cosL = cos(limb);
  float ang = acos(clamp(d.z, -1.0, 1.0));
  vec3 nC = normalize(P - vec3(0.0, 0.0, uZc * uR));
  float inC = smoothstep(limb * 1.1, limb * 0.86, ang);
  vec3 N = normalize(mix(d, nC, inC));
  vec3 L = normalize(uLightObj);

  // ---------------- sclera
  float side = smoothstep(0.35, 1.25, ang);
  vec3 sclera = mix(vec3(0.95, 0.945, 0.93), vec3(0.93, 0.80, 0.78), side * 0.55);
  // faint veins toward the corners
  float vein = smoothstep(0.62, 0.9, noise(d.xy * vec2(9.0, 26.0) + 3.0)) * side * 0.12;
  sclera = mix(sclera, vec3(0.86, 0.5, 0.5), vein);

  // ---------------- iris through the cornea
  vec3 rdir = refract(-V, N, 1.0 / 1.336);
  float zIris = cosL * uR - 0.19 * uR * 0.55;
  float t = (zIris - P.z) / min(rdir.z, -0.05);
  vec2 uv = (P.xy + rdir.xy * t) / uIrisR;
  float rad = length(uv);
  vec2 dir = uv / max(rad, 1e-4);
  float fib = noise(dir * 9.0 + rad * 0.8) * 0.55 + noise(dir * 23.0 + 7.0 + rad * 1.7) * 0.3 + noise(dir * 51.0 - rad * 2.0) * 0.15;
  float pup = uPupil / uIrisR;
  vec3 iris = mix(uIrisC, uIrisB, smoothstep(pup, pup + 0.3, rad + (fib - 0.5) * 0.22));
  iris = mix(iris, uIrisA, smoothstep(0.5, 0.98, rad + (fib - 0.5) * 0.3));
  iris *= 0.72 + 0.62 * fib;
  // radial crypt streaks
  iris *= 1.0 - 0.3 * smoothstep(0.55, 0.9, noise(dir * 15.0 + 11.0)) * smoothstep(pup, pup + 0.25, rad);
  // limbal ring + pupil
  iris *= mix(1.0, 0.2, smoothstep(0.74, 1.0, rad));
  iris *= smoothstep(pup - 0.035, pup + 0.035, rad);
  // iris lighting: caustic crescent opposite the light
  vec2 l2 = normalize(L.xy + 1e-4);
  float caust = pow(saturate(dot(dir, -l2) * 0.5 + 0.5), 2.2) * smoothstep(pup, 1.0, rad);
  float ndlI = saturate(dot(vec3(0.0, 0.0, 1.0), L) * 0.6 + 0.4);
  vec3 irisLit = iris * ((uAmbSky * 0.75 + uAmbGround * 0.25) * 1.25 + uLightColor * (0.22 + 0.95 * caust) * ndlI);

  float ndl = dot(N, L);
  vec3 hemi = mix(uAmbGround, uAmbSky, N.y * 0.5 + 0.5);
  vec3 scleraLit = sclera * (hemi * 0.95 + uLightColor * saturate(ndl * 0.6 + 0.4) * 0.34);
  float irisMask = smoothstep(1.03, 0.96, rad) * inC;
  vec3 col = mix(scleraLit, irisLit, irisMask);
  // soft dark halo just outside the limbus
  col *= 1.0 - 0.16 * smoothstep(limb * 1.35, limb * 1.02, ang) * (1.0 - irisMask);

  // ---------------- lid occlusion (socket space)
  vec3 ds = normalize(vSock); ds.x *= uSide;
  float a = atan(ds.x, ds.z), e = asin(clamp(ds.y, -1.0, 1.0));
  float s, eu, el; lidCurves(a, s, eu, el);
  float euB = mix(eu, el + 0.1 * (eu - el), uBlink);
  float elB = el + uSmile * 0.085;
  float shU = smoothstep(-0.02, 0.5, euB - e);
  float shL = smoothstep(-0.02, 0.2, e - elB);
  float corner = 1.0 - pow(min(abs(s), 1.0), 3.0);
  float lidAO = mix(0.3, 1.0, shU) * mix(0.62, 1.0, shL) * mix(0.6, 1.0, corner);
  col *= lidAO;

  // ---------------- wet speculars
  float F = 0.03 + 0.97 * pow(1.0 - saturate(dot(N, V)), 5.0);
  vec3 Rv = uEyeRot * reflect(-V, N);
  vec3 envc = mix(uAmbGround * 0.6, uAmbSky * 1.5, smoothstep(-0.2, 0.7, Rv.y));
  col += envc * F * (0.5 + 0.5 * inC) * lidAO;
  vec3 H = normalize(L + V);
  float sp = pow(max(dot(N, H), 0.0), 700.0) * 5.0 + pow(max(dot(N, H), 0.0), 90.0) * 0.14;
  col += uLightColor * sp * shU;
  // camera-attached key catchlights (keep the eyes alive from every angle)
  vec3 K1 = normalize(V + uCamUpObj * 0.55 - uCamRightObj * 0.4);
  vec3 K2 = normalize(V - uCamUpObj * 0.42 + uCamRightObj * 0.34);
  float k1 = smoothstep(0.9965, 0.9982, dot(N, normalize(K1 + V)));
  float k2 = smoothstep(0.9988, 0.9995, dot(N, normalize(K2 + V)));
  vec3 keyCol = (uAmbSky * 1.1 + uLightColor * 0.5);
  col += keyCol * (k1 * 1.5 + k2 * 0.75) * smoothstep(0.02, 0.2, euB - e + 0.05) * (0.35 + 0.65 * inC);
  // tear meniscus along the lower lid
  float men = smoothstep(0.055, 0.02, abs(e - elB - 0.03)) * corner;
  col += keyCol * men * 0.16;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeEye(E, side, shared) {
  const geo = shared.eyeGeo || (shared.eyeGeo = makeEyeGeometry(E));
  const uniforms = {
    uR: { value: E.R }, uIrisR: { value: E.irisR }, uPupil: { value: E.pupilR },
    uZc: { value: geo.userData.zc }, uRc: { value: geo.userData.rc },
    uSide: { value: side }, uBlink: shared.uBlink, uSmile: shared.uSmile,
    uCamObj: { value: new THREE.Vector3() }, uLightObj: { value: new THREE.Vector3(0.3, 0.6, 0.7) },
    uCamUpObj: { value: new THREE.Vector3(0, 1, 0) }, uCamRightObj: { value: new THREE.Vector3(1, 0, 0) },
    uLightColor: shared.uLightColor, uAmbSky: shared.uAmbSky, uAmbGround: shared.uAmbGround,
    uEyeRot: { value: new THREE.Matrix3() },
    uLidA: { value: new THREE.Vector4(E.a0, E.awIn, E.awOut, E.tilt) },
    uLidE: { value: new THREE.Vector2(E.EU, E.EL) },
    uIrisA: { value: new THREE.Color(0.05, 0.3, 0.24) },   // outer: deep teal-green
    uIrisB: { value: new THREE.Color(0.2, 0.62, 0.34) },   // mid: spring green
    uIrisC: { value: new THREE.Color(0.72, 0.58, 0.2) },   // around the pupil: gold
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(side * E.x, E.y, E.z);
  const inv = new THREE.Matrix4(), tmp = new THREE.Vector3(), m4 = new THREE.Matrix4();
  mesh.onBeforeRender = (renderer, scene, camera) => {
    inv.copy(mesh.matrixWorld).invert();
    uniforms.uCamObj.value.copy(camera.position).applyMatrix4(inv);
    uniforms.uLightObj.value.copy(shared.lightDirWorld).transformDirection(inv);
    m4.extractRotation(camera.matrixWorld);
    uniforms.uCamUpObj.value.set(0, 1, 0).applyMatrix4(m4).transformDirection(inv);
    uniforms.uCamRightObj.value.set(1, 0, 0).applyMatrix4(m4).transformDirection(inv);
    uniforms.uEyeRot.value.setFromMatrix4(m4.makeRotationFromQuaternion(mesh.quaternion));
  };
  mesh.userData.uniforms = uniforms;
  return mesh;
}

// Material patches for the princess (skin, hair, eyes, cloth) built on three's physical material.
import * as THREE from '../lib/three.min.js';

// shared animation uniforms (one object reused by every patched material)
export const U = {
  uTime: { value: 0 },
  uBreath: { value: 0 },
  uKeyDir: { value: new THREE.Vector3(0.4, 0.6, 0.7) },      // world-space direction TO the key light
  uKeyCol: { value: new THREE.Color(1, 0.9, 0.8) },
  uRimDir: { value: new THREE.Vector3(-0.6, 0.4, -0.7) },
  uRimCol: { value: new THREE.Color(0.5, 0.6, 1.0) },
  uSway: { value: new THREE.Vector3() },                     // braid / loose hair lag (model space)
  uGust: { value: 0 },
  uBlush: { value: 0 },
  uGemGlow: { value: new THREE.Color(0, 0, 0) },             // coloured light cast by the earring onto the neck / jaw
  uGemPos: { value: new THREE.Vector3(0.8, -0.8, 0) },       // world
};

const BREATH_GLSL = /* glsl */`
uniform float uBreath;
vec3 p01Breath(vec3 p){
  float chest = smoothstep(-1.55, -2.4, p.y);
  float sh = smoothstep(0.5, 1.4, abs(p.x)) * smoothstep(-1.5, -2.0, p.y);
  vec3 o = p;
  o.x *= 1.0 + 0.012 * chest * uBreath;
  o.y += ((0.030 * chest + 0.022 * sh) * smoothstep(-3.5, -2.2, p.y) + 0.012 * chest) * uBreath;
  o.z += 0.045 * chest * smoothstep(-0.6, 0.3, p.z) * uBreath;
  return o;
}`;

const NOISE_GLSL = /* glsl */`
float p01Hash(vec3 p){ p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
float p01Noise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(p01Hash(i), p01Hash(i+vec3(1,0,0)), f.x), mix(p01Hash(i+vec3(0,1,0)), p01Hash(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(p01Hash(i+vec3(0,0,1)), p01Hash(i+vec3(1,0,1)), f.x), mix(p01Hash(i+vec3(0,1,1)), p01Hash(i+vec3(1,1,1)), f.x), f.y), f.z); }
float p01Fbm(vec3 p){ float a = 0.5, s = 0.0; for(int i=0;i<4;i++){ s += a * p01Noise(p); p *= 2.03; a *= 0.5; } return s; }
`;

function patch(mat, fn) {
  mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U, mat.userData.uniforms || {}); fn(sh); };
  mat.customProgramCacheKey = () => mat.userData.key || mat.uuid;
  return mat;
}
const rep = (src, a, b) => { if (!src.includes(a)) console.warn('shader patch miss:', a); return src.replace(a, b); };

// ------------------------------------------------------------------------------------------------ skin
export function makeSkinMaterial() {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.46, metalness: 0, sheen: 0.55, sheenRoughness: 0.45, sheenColor: new THREE.Color(1.0, 0.72, 0.62),
    specularIntensity: 0.55, clearcoat: 0.0,
  });
  mat.userData.key = 'p01skin';
  return patch(mat, (sh) => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>
attribute vec4 maskA; attribute vec4 maskB; varying vec4 vMaskA; varying vec4 vMaskB; varying vec3 vRest; varying vec3 vWN; varying vec3 vWP;
${BREATH_GLSL}`);
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `vec3 transformed = p01Breath(position); vMaskA = maskA; vMaskB = maskB; vRest = position;`);
    sh.vertexShader = rep(sh.vertexShader, '#include <project_vertex>', `#include <project_vertex>
vWN = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz); vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>
varying vec4 vMaskA; varying vec4 vMaskB; varying vec3 vRest; varying vec3 vWN; varying vec3 vWP;
uniform vec3 uKeyDir; uniform vec3 uKeyCol; uniform vec3 uRimDir; uniform vec3 uRimCol; uniform float uBlush; uniform vec3 uGemGlow; uniform vec3 uGemPos; uniform float uTime;
${NOISE_GLSL}`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
{
  float lip = vMaskA.x, brow = vMaskA.y, lash = vMaskA.z, blush = vMaskA.w, lidS = vMaskB.z;
  vec3 base = vec3(0.955, 0.735, 0.655);
  // large scale tone variation (forehead / jaw slightly different)
  float tone = p01Fbm(vRest * 2.3);
  base *= mix(vec3(0.965, 0.955, 0.95), vec3(1.03, 1.0, 0.985), tone);
  // blush (animated a little by uBlush)
  vec3 rosy = vec3(0.98, 0.52, 0.50);
  base = mix(base, rosy, clamp(blush * (0.85 + 0.35 * uBlush), 0.0, 1.0));
  base = mix(base, vec3(0.98, 0.60, 0.56), smoothstep(0.10, 0.0, length(vRest - vec3(0.0, -0.50, 1.10))) * 0.14);
  // freckles across nose and cheeks
  vec3 fp = vRest * 62.0; vec3 fi = floor(fp); vec3 ff = fract(fp) - 0.5;
  float fr = p01Hash(fi);
  float fz = smoothstep(0.86, 0.96, fr) * smoothstep(0.30, 0.10, length(ff + (vec3(p01Hash(fi+7.0), p01Hash(fi+13.0), p01Hash(fi+29.0)) - 0.5) * 0.5));
  float fzone = smoothstep(0.30, 0.0, abs(vRest.y + 0.36)) * smoothstep(0.62, 0.30, abs(vRest.x)) * smoothstep(0.55, 0.8, vRest.z);
  base = mix(base, vec3(0.74, 0.44, 0.30), fz * fzone * 0.85);
  // eyelid shadow (soft lilac-rose)
  base = mix(base, vec3(0.82, 0.56, 0.62), lidS * 0.34);
  // lips
  float lipLines = 0.94 + 0.06 * p01Noise(vec3(vRest.x * 190.0, vRest.y * 9.0, 1.0));
  vec3 lipCol = mix(vec3(0.84, 0.28, 0.36), vec3(0.93, 0.40, 0.46), smoothstep(-0.86, -0.76, vRest.y)) * lipLines;
  base = mix(base, lipCol, smoothstep(0.08, 0.75, lip));
  // brows: fine hair strokes following the arch
  float bh = p01Noise(vec3(vRest.x * 55.0 + vRest.y * 210.0, vRest.y * 30.0 - vRest.x * 60.0, 3.0));
  float bw = smoothstep(0.02, 0.24, brow * (0.80 + 0.45 * bh));
  base = mix(base, vec3(0.36, 0.21, 0.09) * (0.8 + 0.4 * bh), bw * 0.96);
  // lash line
  base = mix(base, vec3(0.085, 0.045, 0.03), smoothstep(0.15, 0.7, lash));
  diffuseColor.rgb = base;
}`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.24, smoothstep(0.2, 0.8, vMaskA.x));
roughnessFactor = mix(roughnessFactor, 0.36, smoothstep(0.75, 1.05, vRest.z) * smoothstep(-0.7, -0.3, vRest.y) * 0.6);`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  float ao = mix(0.42, 1.0, vMaskB.x);
  float thin = vMaskB.y;
  vec3 Nw = normalize(vWN);
  vec3 Vw = normalize(cameraPosition - vWP);
  vec3 alb = diffuseColor.rgb;
  // soft subsurface wrap around the terminator of the key light
  float ndl = dot(Nw, normalize(uKeyDir));
  float wrap = smoothstep(-0.55, 0.20, ndl) * (1.0 - smoothstep(0.05, 0.75, ndl));
  reflectedLight.directDiffuse += alb * uKeyCol * vec3(1.0, 0.30, 0.20) * wrap * 0.20 * ao;
  // back-lit translucency through thin parts (ears, nose wings)
  float back = pow(clamp(dot(-Vw, normalize(uRimDir)) * 0.5 + 0.5, 0.0, 1.0), 2.0) * smoothstep(0.35, 0.95, thin);
  reflectedLight.directDiffuse += vec3(1.0, 0.25, 0.16) * (uRimCol + uKeyCol * 0.5) * back * 0.45;
  // cool rim
  float fres = pow(1.0 - clamp(dot(Nw, Vw), 0.0, 1.0), 3.0);
  reflectedLight.directSpecular += uRimCol * fres * clamp(dot(Nw, normalize(uRimDir)) * 0.6 + 0.4, 0.0, 1.0) * 0.55 * ao;
  // coloured glow from the earring on the jaw / neck
  vec3 gd = uGemPos - vWP; float gl = length(gd);
  reflectedLight.directDiffuse += alb * uGemGlow * clamp(dot(Nw, gd / gl) * 0.7 + 0.3, 0.0, 1.0) / (1.0 + 18.0 * gl * gl);
  reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao;
  reflectedLight.directDiffuse *= mix(0.80, 1.0, ao);
  // bounce warmth in occluded creases (keeps shadows from going grey)
  reflectedLight.indirectDiffuse += alb * vec3(0.30, 0.10, 0.07) * (1.0 - ao) * 0.55;
}`);
  });
}

// ------------------------------------------------------------------------------------------------ hair
// kind: 0 cap, 1 locks, 2 braid (skinned)
export function makeHairMaterial(kind) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.0, side: THREE.DoubleSide });
  mat.userData.key = 'p01hair' + kind;
  return patch(mat, (sh) => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>
attribute vec3 htangent; attribute vec4 hcoord; varying vec3 vHT; varying vec4 vHC; varying vec3 vRest; varying vec3 vWN; varying vec3 vWP;
uniform vec3 uSway; uniform float uTime; uniform float uGust;
${BREATH_GLSL}`);
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `vec3 transformed = position; vHC = hcoord; vRest = position;
${kind === 2 ? `
  float bt = hcoord.y;
  transformed = mix(transformed, p01Breath(transformed), smoothstep(0.2, 0.4, bt));
  float free = smoothstep(0.30, 1.0, bt);
  transformed += uSway * free * free * 1.0;
  transformed.x += sin(uTime * 1.3 + bt * 5.0) * 0.012 * free * (1.0 + uGust);
  transformed.z += cos(uTime * 1.1 + bt * 4.0) * 0.010 * free * (1.0 + uGust);
` : kind === 1 ? `
  float wisp = step(1.5, hcoord.z) * hcoord.y * hcoord.y;
  transformed += uSway * wisp * 0.35;
  transformed.x += sin(uTime * 1.7 + hcoord.x * 3.0) * 0.012 * wisp * (1.0 + uGust * 2.0);
  transformed.z += cos(uTime * 1.4 + hcoord.x * 5.0) * 0.012 * wisp * (1.0 + uGust * 2.0);
` : ''}`);
    sh.vertexShader = rep(sh.vertexShader, '#include <project_vertex>', `#include <project_vertex>
vWN = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz); vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
vec3 tObj = htangent;
#ifdef USE_SKINNING
  mat4 skinM = bindMatrixInverse * (skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW) * bindMatrix;
  tObj = (skinM * vec4(tObj, 0.0)).xyz;
#endif
vHT = normalize(mat3(modelMatrix) * tObj);`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>
varying vec3 vHT; varying vec4 vHC; varying vec3 vRest; varying vec3 vWN; varying vec3 vWP;
uniform vec3 uKeyDir; uniform vec3 uKeyCol; uniform vec3 uRimDir; uniform vec3 uRimCol; uniform float uTime;
${NOISE_GLSL}
float p01Strand(vec3 T, vec3 H, float ex){ float d = dot(T, H); return pow(max(1.0 - d * d, 0.0), ex * 0.5); }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
float hStripe; float hId;
{
  ${kind === 0 ? `
  float lam = vHC.x, mu = vHC.y;
  float s1 = p01Noise(vec3(lam * 70.0, mu * 1.5, 1.0)), s2 = p01Noise(vec3(lam * 260.0, mu * 3.0, 5.0));
  hStripe = s1 * 0.6 + s2 * 0.4; hId = p01Noise(vec3(lam * 22.0, 0.0, 9.0));` : `
  float s1 = p01Noise(vec3(vHC.x * 9.0, vHC.y * 2.0, 2.0)), s2 = p01Noise(vec3(vHC.x * 34.0, vHC.y * 5.0, 7.0));
  hStripe = s1 * 0.55 + s2 * 0.45; hId = fract(sin(floor(vHC.x) * 12.9898) * 43758.5453);`}
  vec3 gold = mix(vec3(0.66, 0.36, 0.06), vec3(1.0, 0.69, 0.17), hStripe);
  gold = mix(gold, vec3(1.0, 0.80, 0.38), smoothstep(0.55, 1.0, hId) * 0.35);
  gold *= mix(0.80, 1.06, hId);
  ${kind === 0 ? `gold = mix(vec3(0.93, 0.72, 0.58), gold, smoothstep(0.0, 0.55, vHC.w)); gold *= mix(0.72, 1.0, smoothstep(0.0, 0.8, vHC.w));` : ''}
  diffuseColor.rgb = gold;
}`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  vec3 T = normalize(vHT); vec3 Nw = normalize(vWN); vec3 Vw = normalize(cameraPosition - vWP);
  if (!gl_FrontFacing) Nw = -Nw;
  float shift = (hStripe - 0.5) * 0.35 + (hId - 0.5) * 0.25;
  vec3 T1 = normalize(T + Nw * (shift - 0.08)), T2 = normalize(T + Nw * (shift + 0.22));
  vec3 Lk = normalize(uKeyDir), Lr = normalize(uRimDir);
  vec3 Hk = normalize(Lk + Vw), Hr = normalize(Lr + Vw);
  float nk = clamp(dot(Nw, Lk) * 0.6 + 0.4, 0.0, 1.0), nr = clamp(dot(Nw, Lr) * 0.6 + 0.4, 0.0, 1.0);
  vec3 spec = uKeyCol * nk * (vec3(1.0, 0.97, 0.90) * p01Strand(T1, Hk, 90.0) * 0.16 + diffuseColor.rgb * p01Strand(T2, Hk, 22.0) * 0.42);
  spec += uRimCol * nr * (vec3(1.0) * p01Strand(T1, Hr, 70.0) * 0.22 + diffuseColor.rgb * p01Strand(T2, Hr, 18.0) * 0.6);
  reflectedLight.directSpecular = reflectedLight.directSpecular * 0.25 + spec * (0.55 + 0.45 * hStripe);
  // translucent golden rim
  float fres = pow(1.0 - clamp(dot(Nw, Vw), 0.0, 1.0), 2.5);
  reflectedLight.directDiffuse += diffuseColor.rgb * (uRimCol * 0.5 + uKeyCol * 0.5) * fres * 0.3;
  reflectedLight.indirectDiffuse *= vec3(1.25, 0.95, 0.55); reflectedLight.indirectSpecular *= vec3(0.5, 0.4, 0.25);
}`);
  });
}

// ------------------------------------------------------------------------------------------------ eyes
export function makeEyeMaterial(irisR, R) {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.22, metalness: 0, clearcoat: 1.0, clearcoatRoughness: 0.035, specularIntensity: 0.4, envMapIntensity: 1.0 });
  mat.userData.key = 'p01eye';
  mat.userData.uniforms = { uIrisR: { value: irisR }, uEyeR: { value: R }, uPupil: { value: 0.40 }, uLidOpen: { value: new THREE.Vector4(0.37, -0.43, 0, 0) }, uEyeRot: { value: new THREE.Matrix3() } };
  return patch(mat, (sh) => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>
varying vec3 vEL; varying vec3 vEV;`);
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
vEL = position; vEV = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>
varying vec3 vEL; varying vec3 vEV; uniform float uIrisR; uniform float uEyeR; uniform float uPupil; uniform float uTime; uniform vec4 uLidOpen; uniform mat3 uEyeRot; uniform vec3 uKeyDir;
${NOISE_GLSL}
float irisMask;`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
{
  vec3 d = normalize(vEL);
  vec3 v = normalize(vEV);
  // iris disc sits slightly behind the cornea: refract the view ray for parallax
  float irisZ = sqrt(max(uEyeR * uEyeR - uIrisR * uIrisR, 0.0));
  vec3 vin = refract(-v, d, 1.0 / 1.336);
  float tHit = (irisZ - 0.012 - vEL.z) / min(vin.z, -0.05);
  vec2 ip = vEL.xy + vin.xy * max(tHit, 0.0) * step(0.0, d.z);
  float r = length(ip) / uIrisR;
  float ang = atan(ip.y, ip.x);
  irisMask = smoothstep(1.04, 0.97, r) * step(0.0, d.z);
  // sclera
  vec3 sclera = vec3(0.965, 0.955, 0.94);
  float edge = smoothstep(0.55, 1.0, length(d.xy));
  sclera = mix(sclera, vec3(0.93, 0.80, 0.78), edge * 0.5);
  // iris
  float fib = p01Noise(vec3(ang * 14.0, r * 3.0, 1.0)) * 0.6 + p01Noise(vec3(ang * 43.0, r * 7.0, 4.0)) * 0.4;
  vec3 c1 = vec3(0.07, 0.30, 0.15), c2 = vec3(0.24, 0.62, 0.30), c3 = vec3(0.80, 0.72, 0.28);
  vec3 iris = mix(c1, c2, smoothstep(0.25, 0.95, fib));
  iris = mix(iris, c3, smoothstep(0.62, 0.36, r) * (0.55 + 0.3 * fib));        // golden ring around the pupil
  iris *= mix(1.0, 0.30, smoothstep(0.80, 1.0, r));                             // limbal ring
  iris *= 0.75 + 0.5 * smoothstep(-0.9, 0.9, -ip.y / uIrisR);                    // lower half catches light (caustic)
  float pupil = smoothstep(uPupil + 0.03, uPupil - 0.03, r);
  iris = mix(iris, vec3(0.012, 0.012, 0.016), pupil);
  vec3 col = mix(sclera, iris, irisMask);
  // soft shadow from the upper lid / lashes
  vec3 ds = uEyeRot * d;
  float el = asin(clamp(ds.y, -1.0, 1.0));
  float lidSh = smoothstep(uLidOpen.x - 0.42, uLidOpen.x + 0.03, el);
  col *= mix(1.0, 0.42, lidSh);
  col *= mix(1.0, 0.82, smoothstep(uLidOpen.y + 0.25, uLidOpen.y, el));
  diffuseColor.rgb = col;
}`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * irisMask * 0.10;
{ vec3 nV = normalize(vNormal); vec3 vV = normalize(vViewPosition); vec3 kV = normalize((viewMatrix * vec4(uKeyDir, 0.0)).xyz);
  float sp = pow(max(dot(nV, normalize(kV + vV)), 0.0), 700.0); vec3 k2 = normalize((viewMatrix * vec4(normalize(uKeyDir + vec3(0.9, -0.5, 0.2)), 0.0)).xyz); float sp2 = pow(max(dot(nV, normalize(k2 + vV)), 0.0), 1600.0);
  totalEmissiveRadiance += vec3(1.0, 0.97, 0.92) * (sp * 5.0 + sp2 * 2.5); }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(0.30, 0.55, irisMask);`);
  });
}

// ------------------------------------------------------------------------------------------------ dress
export function makeDressMaterial() {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, sheen: 1.0, sheenRoughness: 0.35, sheenColor: new THREE.Color(0.95, 0.75, 1.0) });
  mat.userData.key = 'p01dress';
  return patch(mat, (sh) => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>
attribute vec4 dmask; varying vec4 vDM; varying vec3 vRest; uniform float uTime; uniform vec3 uSway;
${BREATH_GLSL}`);
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `vec3 transformed = p01Breath(position); vDM = dmask; vRest = position;
{ float sl = dmask.x; // puff sleeves settle and bounce a little
  transformed.y += sl * (0.012 * sin(uTime * 1.9 + position.x * 2.0) * 0.5 + uSway.y * 0.25);
  transformed.xz += sl * uSway.xz * 0.20 * smoothstep(-2.6, -2.0, position.y); }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>
varying vec4 vDM; varying vec3 vRest; uniform float uTime;
${NOISE_GLSL}`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
float dTrim;
{
  float sl = vDM.x; dTrim = vDM.y;
  vec3 lilac = vec3(0.56, 0.36, 0.78), deep = vec3(0.40, 0.22, 0.62), pink = vec3(0.98, 0.62, 0.80), cream = vec3(1.0, 0.95, 0.90);
  // bodice: brocade lattice with tiny flowers
  vec2 q = vec2(vRest.x * 7.0 + vRest.y * 7.0, vRest.x * 7.0 - vRest.y * 7.0);
  vec2 qi = floor(q), qf = fract(q) - 0.5;
  float flower = smoothstep(0.32, 0.22, length(qf) * (1.0 + 0.35 * cos(atan(qf.y, qf.x) * 5.0)));
  float lattice = smoothstep(0.46, 0.5, max(abs(qf.x), abs(qf.y)));
  vec3 bod = mix(lilac, deep, 0.25 + 0.35 * p01Noise(vRest * 9.0));
  bod = mix(bod, vec3(0.70, 0.50, 0.90), flower * 0.55);
  bod = mix(bod, vec3(0.93, 0.78, 0.45), lattice * 0.35);
  // centre panel (pink) under the lacing
  float panel = smoothstep(0.20, 0.16, abs(vRest.x)) * smoothstep(0.2, 0.5, vRest.z);
  bod = mix(bod, pink * (0.92 + 0.08 * sin(vRest.y * 120.0)), panel);
  bod = mix(bod, vec3(0.95, 0.80, 0.45), smoothstep(0.035, 0.015, abs(abs(vRest.x) - 0.19)) * smoothstep(0.2, 0.5, vRest.z));  // gold piping
  // sleeves: lilac / pink stripes following the pleats
  float sa = atan(vRest.z + 0.46, abs(vRest.x) - 1.27);
  float stripe = smoothstep(-0.2, 0.2, cos(sa * 11.0));
  vec3 slv = mix(vec3(0.62, 0.42, 0.84), vec3(0.97, 0.70, 0.86), stripe);
  slv = mix(slv, vec3(0.99, 0.68, 0.82), smoothstep(-2.60, -2.66, vRest.y));   // cuff
  vec3 c = mix(bod, slv, sl);
  // lace trim: scalloped cream band
  float sc = 0.5 + 0.5 * cos(vRest.x * 46.0 + vRest.z * 46.0);
  vec3 lace = cream * (0.86 + 0.14 * sc) ;
  c = mix(c, lace, dTrim);
  diffuseColor.rgb = c * mix(0.55, 1.0, vDM.z);
}`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(0.60, 0.85, dTrim);`);
  });
}

export function makeBreathingStandard(params) {
  const mat = new THREE.MeshPhysicalMaterial(params);
  mat.userData.key = 'p01breath' + (params.color ?? 0);
  return patch(mat, (sh) => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>\n${BREATH_GLSL}`);
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `vec3 transformed = p01Breath(position);`);
  });
}

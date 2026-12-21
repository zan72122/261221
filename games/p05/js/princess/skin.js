// Skin + bodice material (one mesh carries both, split by baked masks) and the shared face-morph vertex chunk.
import * as THREE from 'three';

// ---- shared face uniforms (blink, jaw, smile, brows).  All face-attached meshes use the same objects.
export function makeFaceUniforms(meta) {
  const e = meta.eye, h = meta.head;
  const yaw = e.yaw * Math.PI / 180;
  return {
    uBlink: { value: new THREE.Vector2(0, 0) },      // x: +X eye (her left), y: -X eye
    uSquint: { value: 0 },
    uJaw: { value: -0.012 },
    uSmile: { value: 0 },
    uPucker: { value: 0 },
    uBrow: { value: new THREE.Vector2(0, 0) },       // x: whole brow up, y: inner brow up
    uEyeC: { value: new THREE.Vector3(h[0] + e.x, h[1] + e.y, h[2] + e.z) },
    uEyeAxis: { value: new THREE.Vector2(Math.cos(yaw), Math.sin(yaw)) },
    uJawPivot: { value: new THREE.Vector3(h[0], h[1] - 0.030, h[2] - 0.012) },
    uLidScale: { value: meta.lidScale },
  };
}

export const FACE_VERT_PARS = /* glsl */`
attribute vec4 morphA;
attribute vec4 morphB;
uniform vec2 uBlink; uniform float uSquint; uniform float uJaw; uniform float uSmile; uniform float uPucker; uniform vec2 uBrow;
uniform vec3 uEyeC; uniform vec2 uEyeAxis; uniform vec3 uJawPivot; uniform float uLidScale;
vec3 prRot(vec3 v, vec3 k, float a){ float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
void prDeform(inout vec3 p, inout vec3 n){
  float sd = p.x >= 0.0 ? 1.0 : -1.0;
  float ja = uJaw * morphA.y;
  vec3 kx = vec3(1.0, 0.0, 0.0);
  p = uJawPivot + prRot(p - uJawPivot, kx, ja); n = prRot(n, kx, ja);
  float cw = morphA.z;
  p += cw * (uSmile * vec3(sd * 0.0030, 0.0032, -0.0018) + uPucker * vec3(-sd * 0.0026, -0.0003, 0.0012));
  p += morphA.w * uSmile * vec3(sd * 0.0006, 0.0021, 0.0012);
  p.y += morphB.x * uBrow.x * 0.0036 + morphB.y * uBrow.y * 0.0032;
  float la = morphA.x * uLidScale;
  float bl = sd > 0.0 ? uBlink.x : uBlink.y;
  float amt = la > 0.0 ? bl : (bl + uSquint * 4.5);
  float a = la * amt;
  vec3 c = vec3(sd * uEyeC.x, uEyeC.y, uEyeC.z);
  vec3 k = vec3(uEyeAxis.x, 0.0, -sd * uEyeAxis.y);
  p = c + prRot(p - c, k, a); n = prRot(n, k, a);
}
`;

// Insert the face deformation into a standard-material vertex shader.
export function injectFaceDeform(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + FACE_VERT_PARS)
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 prP = position; prDeform(prP, objectNormal);')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = prP;');
}

// ---- lighting patch: wrapped, red-shifted diffuse (subsurface look), back-light through thin parts,
//      and a softened sun shadow.  Globals prSSS / prSSSAmt / prThin / prShadowK must be set in main().
let _pars = null, _begin = null;
export function patchLighting(shader) {
  if (!_pars) {
    _pars = THREE.ShaderChunk.lights_physical_pars_fragment
      .replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n\tvec3 irradiance = dotNL * directLight.color;',
        `float prNL = dot( geometryNormal, directLight.direction );
	float dotNL = saturate( prNL );
	vec3 irradiance = dotNL * directLight.color;
	vec3 prWrap = saturate( ( vec3( prNL ) + prSSS ) / ( 1.0 + prSSS ) );
	vec3 prIrr = mix( vec3( dotNL ), prWrap * prWrap * ( 3.0 - 2.0 * prWrap ) * 0.5 + prWrap * 0.5, prSSSAmt ) * directLight.color;
	prIrr += prThin * pow( saturate( dot( geometryViewDir, - directLight.direction ) ), 3.0 ) * directLight.color * prThinCol * 0.9;`)
      .replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', 'reflectedLight.directDiffuse += prIrr * diffuseBRDF * ( 1.0 - F );');
    if (!_pars.includes('prIrr * diffuseBRDF')) console.warn('[princess] lighting patch did not apply (three.js version?)');
    _begin = THREE.ShaderChunk.lights_fragment_begin.replace(
      /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap\[ i \][^;]*?\)) : 1\.0;/,
      'directLight.color *= mix( 1.0, ( directLight.visible && receiveShadow ) ? $1 : 1.0, prShadowK );');
    if (!_begin.includes('prShadowK')) console.warn('[princess] shadow patch did not apply (three.js version?)');
  }
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <lights_physical_pars_fragment>', 'vec3 prSSS = vec3( 0.0 ); float prSSSAmt = 0.0; float prThin = 0.0; float prShadowK = 1.0; vec3 prThinCol = vec3( 1.0, 0.32, 0.2 );\n' + _pars)
    .replace('#include <lights_fragment_begin>', _begin);
}

export const NOISE_GLSL = /* glsl */`
float prHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float prNoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(prHash(i), prHash(i + vec3(1,0,0)), f.x), mix(prHash(i + vec3(0,1,0)), prHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(prHash(i + vec3(0,0,1)), prHash(i + vec3(1,0,1)), f.x), mix(prHash(i + vec3(0,1,1)), prHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;

export function makeSkinMaterial(face, opts = {}) {
  const uni = {
    uSkin: { value: new THREE.Color(0xf6ccb0) },
    uSkinDeep: { value: new THREE.Color(0xe59a86) },
    uBlushCol: { value: new THREE.Color(0xef7f86) },
    uLipCol: { value: new THREE.Color(0xe98a94) },
    uFabric: { value: new THREE.Color(0xf6eedd) },
    uGold: { value: new THREE.Color(0xe9b44c) },
    uShadowSoft: { value: opts.shadowSoft ?? 0.55 },
    uHeadY: { value: opts.headY ?? 1.3 },
    uFaceY: { value: opts.faceY ?? 1.453 },
  };
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.0, sheen: 0.0 });
  mat.userData.uniforms = uni;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, face, uni);
    if (opts.face !== false) injectFaceDeform(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 maskA; attribute vec4 maskB; varying vec4 vMaskA; varying vec4 vMaskB; varying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMaskA = maskA; vMaskB = maskB; vBind = position;\n#ifdef PR_FACE\n  vBrowP = morphB.w;\n#endif')
      .replace('#include <common>', '#include <common>\n#ifdef PR_FACE\nvarying float vBrowP;\n#endif');
    patchLighting(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vMaskA; varying vec4 vMaskB; varying vec3 vBind;
#ifdef PR_FACE
varying float vBrowP;
#endif
uniform vec3 uSkin; uniform vec3 uSkinDeep; uniform vec3 uBlushCol; uniform vec3 uLipCol; uniform vec3 uFabric; uniform vec3 uGold;
uniform float uShadowSoft; uniform float uHeadY; uniform float uFaceY;
${NOISE_GLSL}
// gold leaf embroidery on the bodice: returns 0..1 coverage
float prLeaf(vec2 p, float ang, float len, float wid){ float c = cos(ang), s = sin(ang); vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y); q.x -= len * 0.5;
  float t = q.x / (len * 0.5); float w = wid * (1.0 - t * t); return smoothstep(0.0008, -0.0004, abs(q.y) - w) * step(abs(t), 1.0); }
float prEmbroidery(vec3 b){
  float ang = atan(b.x, b.z + 0.02);
  vec2 uv = vec2(ang * 0.11, b.y);
  float cover = 0.0;
  // vertical vine up the centre front and two mirrored sprays
  float ax = abs(uv.x);
  float stem = smoothstep(0.0013, 0.0004, abs(ax - 0.006 - 0.004 * sin(uv.y * 90.0)));
  cover = max(cover, stem * step(1.03, uv.y) * step(uv.y, 1.185));
  float cell = floor(uv.y / 0.026); float fy = uv.y - (cell + 0.5) * 0.026;
  float side = mod(cell, 2.0) < 0.5 ? 1.0 : -1.0;
  vec2 lp = vec2(ax - 0.008, fy);
  cover = max(cover, prLeaf(lp, 0.7 + 0.25 * side, 0.017, 0.0042) * step(1.03, uv.y) * step(uv.y, 1.19));
  cover = max(cover, prLeaf(vec2(ax - 0.03, fy + 0.006), 1.15, 0.012, 0.003) * step(1.06, uv.y) * step(uv.y, 1.16) * step(0.5, side));
  return cover;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float prAO = vMaskA.r; float prBlush = vMaskA.g; float prLip = vMaskA.b; float prThinM = vMaskA.a;
  float prDark = vMaskB.r; float prFab = vMaskB.g; float prTrim = vMaskB.b; float prLash = vMaskB.a;
  float prHeadK = smoothstep(uHeadY - 0.02, uHeadY + 0.03, vBind.y);
  vec3 prCol = uSkin;
  // subtle large-scale variation, warmer cheeks and nose
  float prN = prNoise(vBind * 55.0) * 0.5 + prNoise(vBind * 140.0) * 0.5;
  prCol *= 0.97 + 0.06 * prN;
  prCol = mix(prCol, uBlushCol, prBlush * 0.52);
  // freckles across the nose bridge and upper cheeks (very faint)
  float prFk = smoothstep(0.80, 0.90, prNoise(vBind * 1900.0 + 3.0)) * smoothstep(0.35, 0.6, prNoise(vBind * 300.0));
  float prFkArea = smoothstep(0.052, 0.01, abs(vBind.x)) * smoothstep(0.024, 0.0, abs(vBind.y - (uFaceY - 0.031))) * prHeadK;
  prCol = mix(prCol, prCol * vec3(0.80, 0.62, 0.50), prFk * prFkArea * 0.42);
  prCol = mix(prCol, uLipCol, prLip * 0.8);
  prCol = mix(prCol, vec3(0.16, 0.035, 0.04), prDark);
  prCol = mix(prCol, vec3(0.05, 0.028, 0.02), prLash * 0.92);
  #ifdef PR_FACE
  prCol = mix(prCol, vec3(0.34, 0.20, 0.085), vBrowP * (0.55 + 0.25 * prNoise(vBind * vec3(1400.0, 500.0, 300.0))));
  #endif
  float prEmb = prFab > 0.5 ? prEmbroidery(vBind) : 0.0;
  vec3 prFabCol = uFabric * (0.96 + 0.05 * prNoise(vBind * vec3(900.0, 300.0, 900.0)));
  float prGoldK = max(prTrim * prFab, prEmb * prFab);
  prFabCol = mix(prFabCol, uGold, prGoldK);
  prCol = mix(prCol, prFabCol, prFab);
  diffuseColor.rgb = prCol;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(0.50, 0.26, prLip);
  roughnessFactor = mix(roughnessFactor, mix(0.46, 0.34, prGoldK), prFab);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor = prGoldK * 0.85;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  prSSS = vec3(0.50, 0.31, 0.23) * (1.0 - prFab);
  prSSSAmt = (1.0 - prFab) * (1.0 - prDark);
  prThin = prThinM * (1.0 - prFab);
  prShadowK = mix(1.0, uShadowSoft, prHeadK);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  float prAOk = mix(prAO, 1.0, 0.12);
  reflectedLight.indirectDiffuse *= prAOk;
  reflectedLight.directDiffuse *= mix(1.0, prAOk, 0.35);
  reflectedLight.directSpecular *= prAOk;
  // skin: warm the occluded creases (blood under thin skin), cool rim from the sky
  vec3 prDeep = uSkinDeep * (1.0 - prAO) * 0.12 * (1.0 - prFab) * (1.0 - prDark);
  reflectedLight.indirectDiffuse += prDeep * (reflectedLight.indirectDiffuse.r + 0.05);
  float prRim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 4.0);
  reflectedLight.indirectSpecular += prRim * 0.055 * (1.0 - prDark) * vec3(1.0, 0.96, 0.92) * prAO * (reflectedLight.indirectDiffuse.g * 2.0 + 0.1);`);
  };
  if (opts.face !== false) mat.defines = { ...(mat.defines || {}), PR_FACE: 1 };
  mat.customProgramCacheKey = () => 'pr-skin' + (opts.face === false ? '0' : '1');
  return mat;
}

// Skin material: MeshPhysicalMaterial patched with
//  - wrap / red-shifted subsurface diffuse, back-translucency on thin parts (ears, nostrils)
//  - baked AO (vertex colour alpha) tinted warm instead of grey
//  - per-vertex gloss (lips, lid margin)
//  - 2-bone head/neck blend done in the vertex shader (uHeadMat), shared with the depth pass
import * as THREE from '../lib/three.module.min.js';

const HEAD_PARS = /* glsl */ `
uniform mat4 uHeadMat;
uniform float uHeadBlend;
float headWeight(vec3 p){
  // 1 above the jaw line, 0 at the base of the neck (rest pose, cm)
  return uHeadBlend * smoothstep(-18.5, -9.0, p.y + 0.35 * p.z);
}`;

export function patchHeadBlend(material, uniforms) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.uniforms.uHeadMat = uniforms.uHeadMat;
    shader.uniforms.uHeadBlend = uniforms.uHeadBlend;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + HEAD_PARS)
      .replace('#include <morphtarget_vertex>', `#include <morphtarget_vertex>
        float hw = headWeight(position);
        transformed = mix(transformed, (uHeadMat * vec4(transformed, 1.0)).xyz, hw);`);
    if (shader.vertexShader.includes('#include <morphnormal_vertex>')) {
      shader.vertexShader = shader.vertexShader.replace('#include <morphnormal_vertex>', `#include <morphnormal_vertex>
        objectNormal = normalize(mix(objectNormal, mat3(uHeadMat) * objectNormal, headWeight(position)));`);
    }
  };
  material.customProgramCacheKey = () => 'headblend' + (material.userData.key || '');
  return material;
}

export function makeSkinMaterial(shared) {
  const uniforms = {
    uHeadMat: shared.uHeadMat, uHeadBlend: shared.uHeadBlend,
    uSSS: { value: 1.0 },
    uShadowSoft: shared.uShadowSoft || { value: 0.55 },
  };
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.52, metalness: 0,
    sheen: 0.35, sheenRoughness: 0.45, sheenColor: new THREE.Color(1.0, 0.82, 0.74),
    specularIntensity: 0.55, envMapIntensity: 0.6,
  });
  mat.userData.key = 'skin';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSSS = uniforms.uSSS;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aux;\nvarying vec4 vAux;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAux = aux;');
    let lp = THREE.ShaderChunk.lights_physical_pars_fragment;
    lp = lp.replace(
      'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      /* glsl */ `
      float ndlS = dot( geometryNormal, directLight.direction );
      vec3 wrapC = vec3(0.46, 0.24, 0.17) * uSSS;
      vec3 sdiff = clamp((vec3(ndlS) + wrapC) / (1.0 + wrapC), 0.0, 1.0);
      sdiff = mix(sdiff, sdiff * sdiff * (3.0 - 2.0 * sdiff), 0.35);
      // light leaking through thin parts
      float thin = 1.0 - vAux.y;
      float back = pow(saturate(dot(geometryViewDir, -directLight.direction) * 0.5 + 0.5), 2.0);
      vec3 trans = vec3(1.0, 0.28, 0.16) * thin * (0.25 + 0.75 * back) * 0.55 * uSSS;
      reflectedLight.directDiffuse += directLight.color * (sdiff + trans) * BRDF_Lambert( material.diffuseColor );`
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vAux;\nuniform float uSSS;')
      .replace('#include <lights_physical_pars_fragment>', lp)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.6, 0.2, smoothstep(0.2, 1.0, vAux.x));`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        #ifdef USE_COLOR_ALPHA
        {
          float aoS = vColor.a;
          // occluded skin goes warm/red rather than grey (multiple scattering)
          vec3 aoTint = mix(vec3(0.62, 0.2, 0.14), vec3(1.0), aoS);
          aoTint = mix(aoTint, vec3(aoS), 0.35);
          reflectedLight.indirectDiffuse *= aoTint;
          reflectedLight.directDiffuse *= mix(vec3(1.0), aoTint, 0.55);
          reflectedLight.indirectSpecular *= aoS * aoS;
          reflectedLight.directSpecular *= mix(1.0, aoS, 0.7);
        }
        #endif`);
  };
  patchHeadBlend(mat, uniforms);
  mat.userData.uniforms = uniforms;
  return mat;
}

// matching depth material so shadows follow the head turn + morphs
export function makeHeadDepthMaterial(shared) {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.userData.key = 'depth';
  return patchHeadBlend(mat, shared);
}

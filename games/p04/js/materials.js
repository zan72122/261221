// Small helper to patch three's standard/physical materials with procedural detail.
import * as THREE from '../lib/three.module.min.js';

export const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y); }
float fbm2(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 3.1; a *= 0.5; } return s; }
`;

// opts: { key, uniforms, vertPars, vert (after begin_vertex; may edit `transformed`), vertNormal (after beginnormal_vertex),
//         fragPars, color (after color_fragment; may set pmRough/pmMetal/pmEmissive, edit diffuseColor), normal (after normal_fragment_maps),
//         ao: true -> use vertex colour alpha as baked AO, world: true -> provide vWorldPos }
export function patchMaterial(mat, opts) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, renderer) => {
    if (prev) prev(sh, renderer);
    Object.assign(sh.uniforms, opts.uniforms || {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vWorldPos;\nvarying vec2 vUv0;\n${opts.vertPars || ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${opts.vert || ''}\nvObjPos = transformed;\nvUv0 = uv;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_BATCHING
            wp = batchingMatrix * wp;
          #endif
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          vWorldPos = (modelMatrix * wp).xyz; }`);
    if (opts.vertNormal) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${opts.vertNormal}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vWorldPos;\nvarying vec2 vUv0;\n${NOISE_GLSL}\n${opts.fragPars || ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat pmRough = -1.0; float pmMetal = -1.0; vec3 pmEmissive = vec3(0.0);\n${opts.color || ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (pmRough >= 0.0) roughnessFactor = pmRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (pmMetal >= 0.0) metalnessFactor = pmMetal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += pmEmissive;');
    if (opts.normal) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${opts.normal}`);
    if (opts.ao) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
        #ifdef USE_COLOR_ALPHA
          reflectedLight.indirectDiffuse *= vColor.a; reflectedLight.indirectSpecular *= vColor.a * vColor.a;
          reflectedLight.directDiffuse *= mix(1.0, vColor.a, 0.4);
        #endif`);
    }
    if (opts.post) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `${opts.post}\n#include <opaque_fragment>`);
  };
  const key = opts.key || Math.random().toString(36).slice(2);
  mat.customProgramCacheKey = () => key;
  return mat;
}

export const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
export const hex = (h) => new THREE.Color(h);

// Small face parts: lashes / brows / tear line (baked ribbons that follow the face morphs) and the teeth.
import * as THREE from 'three';
import { octDecode } from './binload.js';
import { injectFaceDeform } from './skin.js';

export function makeFaceHair(sec, face) {
  const A = sec.attrs; const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(A.position.data, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(octDecode(A.normalOct.data), 3));
  g.setAttribute('morphA', new THREE.BufferAttribute(A.morphA.data, 4, true));
  g.setAttribute('morphB', new THREE.BufferAttribute(A.morphB.data, 4, true));
  g.setAttribute('fh', new THREE.BufferAttribute(A.fh.data, 4, false));
  g.setIndex(new THREE.BufferAttribute(sec.index, 1));
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, face);
    injectFaceDeform(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 fh; varying vec2 vFh;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFh = vec2( fh.x, fh.y / 255.0 );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFh;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  float prBrow = step( 0.5, vFh.x ) * step( vFh.x, 1.5 ); float prWet = step( 1.5, vFh.x );
  vec3 prC = mix( vec3( 0.020, 0.012, 0.009 ), vec3( 0.21, 0.12, 0.045 ) * ( 0.85 + 0.5 * vFh.y ), prBrow );
  diffuseColor.rgb = mix( prC, vec3( 0.93, 0.74, 0.72 ), prWet );`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix( mix( 0.5, 0.62, prBrow ), 0.06, prWet );')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize( mix( normal, vec3( 0.0, 0.25, 1.0 ), 0.55 * ( 1.0 - prWet ) ) );')
    // lashes and brows stay matt: a strong key light must not bleach them
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directSpecular *= prWet; reflectedLight.indirectSpecular *= prWet;\n  reflectedLight.directDiffuse *= mix( 0.6, 1.0, max( prWet, prBrow ) );');
  };
  mat.customProgramCacheKey = () => 'pr-facehair';
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.receiveShadow = false; mesh.castShadow = false;
  return mesh;
}

// upper teeth: a small arc just behind the lips; it slides down a little as the jaw opens so a smile shows them
export function makeTeeth(meta) {
  const H = meta.head, M = meta.mouth;
  const pos = [], idx = [], col = [];
  const R = 0.0150, zc = H[2] + M.z - 0.0062 - R, y0 = H[1] + M.y;
  const NA = 16, NV = 3;
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NA; i++) {
    const th = (i / NA * 2 - 1) * 1.0; const t = j / NV;
    const tooth = Math.abs(Math.sin(i / NA * Math.PI * 8));            // slight scallop between teeth
    const y = y0 + 0.0076 - t * 0.0060 - (j === NV ? 0.0004 * tooth : 0);      // hidden behind the upper lip at rest
    const r = R - (j === NV ? 0.0007 : 0);
    pos.push(H[0] + Math.sin(th) * r, y, zc + Math.cos(th) * r);
    const k = 0.80 + 0.20 * t - 0.06 * (1 - tooth) * (j > 0 ? 1 : 0);
    col.push(k, k * 0.98, k * 0.94);
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + 1, c = a + NA + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xcfc8c0, vertexColors: true, roughness: 0.25, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  return mesh;
}

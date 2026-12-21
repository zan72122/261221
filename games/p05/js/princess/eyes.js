// Eyeballs: a globe with a corneal bulge; iris, pupil, limbus, lid shadow and catch-lights are procedural.
import * as THREE from 'three';
import { patchLighting, NOISE_GLSL } from './skin.js';

export function makeEyeGeometry(R, irisR) {
  const rings = 40, segs = 56;
  const pos = [], idx = [];
  const aIris = Math.asin(irisR / R);
  for (let i = 0; i <= rings; i++) {
    // denser rings near the front pole
    const u = i / rings; const th = Math.PI * (0.62 * u + 0.38 * u * u);
    for (let j = 0; j <= segs; j++) {
      const ph = (j / segs) * Math.PI * 2;
      let r = R;
      const t = th / (aIris * 1.12);
      if (t < 1) r += R * 0.062 * Math.pow(Math.cos(t * Math.PI * 0.5), 1.6);   // cornea
      pos.push(r * Math.sin(th) * Math.cos(ph), r * Math.sin(th) * Math.sin(ph), r * Math.cos(th));
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) {
    const a = i * (segs + 1) + j, b = a + segs + 1;
    if (i > 0) idx.push(a, b, a + 1);
    idx.push(a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function makeEyeMaterial(meta, face) {
  const e = meta.eye;
  const uni = {
    uR: { value: e.R }, uIrisR: { value: e.iris }, uPupilR: { value: e.pupil },
    uIrisA: { value: new THREE.Color(0x3f9a4f) },   // mid green
    uIrisB: { value: new THREE.Color(0x1d5a3a) },   // outer deep green
    uIrisC: { value: new THREE.Color(0xc9c06a) },   // warm ring near the pupil
    uSide: { value: 1 },
    uCatch: { value: 1.0 },
    uDilate: { value: 0 },
    uSock: { value: new THREE.Matrix3() },            // eye -> socket (head) rotation, set every frame
  };
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.035 });
  mat.userData.uniforms = uni;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uni, { uBlink: face.uBlink, uSquint: face.uSquint });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vObj; varying vec3 vObjCam; varying vec3 vSock;
uniform float uSide; uniform mat3 uSock;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vObj = position;
  vObjCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  // socket-space direction (parent = head): used for lid shadow, independent of gaze
  vSock = uSock * position;`);
    patchLighting(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vObj; varying vec3 vObjCam; varying vec3 vSock;
uniform float uR; uniform float uIrisR; uniform float uPupilR; uniform vec3 uIrisA; uniform vec3 uIrisB; uniform vec3 uIrisC;
uniform float uSide; uniform float uCatch; uniform float uDilate; uniform vec2 uBlink; uniform float uSquint;
${NOISE_GLSL}
float prIrisMask = 0.0; vec3 prEmis = vec3(0.0); float prOcc = 1.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 P = vObj; vec3 V = normalize(vObjCam - vObj);
    float zi = sqrt(uR * uR - uIrisR * uIrisR) - uR * 0.045;      // iris plane depth
    vec2 ip = P.xy; float rr = length(P.xy);
    if (P.z > 0.0) {
      // refract the view ray into the cornea and hit the iris plane
      vec3 N = normalize(P);
      vec3 rf = refract(-V, N, 1.0 / 1.36);
      float tpl = (zi - P.z) / min(rf.z, -0.12);
      ip = P.xy + rf.xy * tpl * smoothstep(uIrisR * 1.25, uIrisR * 0.9, rr);
    }
    float ir = length(ip) / uIrisR;
    float ang = atan(ip.y, ip.x);
    float pup = uPupilR / uIrisR * (1.0 + 0.28 * uDilate);
    // sclera
    vec3 scl = vec3(0.93, 0.925, 0.915);
    float edge = smoothstep(uIrisR * 1.0, uR * 0.98, rr);
    scl = mix(scl, vec3(0.90, 0.80, 0.78), edge * 0.55);
    // iris
    float fib = prNoise(vec3(ang * 14.0, ir * 5.0, 1.0)) * 0.55 + prNoise(vec3(ang * 38.0, ir * 9.0, 7.0)) * 0.45;
    float t = smoothstep(pup, 1.0, ir);
    vec3 iris = mix(uIrisA, uIrisB, smoothstep(0.45, 1.0, t));
    iris = mix(iris, uIrisC, smoothstep(0.42, 0.0, t) * 0.75);
    iris *= 0.72 + 0.62 * fib;
    iris *= 1.0 - 0.75 * smoothstep(0.80, 1.0, ir);                // limbal ring
    // bright lower crescent (light pooling in the iris), stylised
    float cres = smoothstep(-0.1, 0.9, -sin(ang + 0.35)) * smoothstep(pup, pup + 0.25, ir) * smoothstep(1.0, 0.7, ir);
    iris += uIrisA * cres * 0.75 + vec3(0.25, 0.3, 0.1) * cres * 0.35;
    float pm = smoothstep(pup + 0.035, pup - 0.035, ir);
    iris = mix(iris, vec3(0.012, 0.01, 0.012), pm);
    prIrisMask = smoothstep(1.03, 0.97, ir) * step(0.0, P.z);
    vec3 col = mix(scl, iris, prIrisMask);
    // lid shadow / socket occlusion in socket space
    vec2 q = vec2(vSock.x * uSide, vSock.y);
    float bl = uSide > 0.0 ? uBlink.x : uBlink.y;
    float lidY = uR * (0.46 - 0.30 * (q.x / uR) * (q.x / uR)) - bl * uR * 0.9;
    float sh = smoothstep(lidY - uR * 0.30, lidY + uR * 0.02, q.y);
    float e2 = (q.x * q.x) / (uR * uR * 0.62) + (q.y * q.y) / (uR * uR * 0.215);
    prOcc = (1.0 - 0.42 * sh) * (1.0 - 0.24 * smoothstep(0.45, 1.05, e2));
    // inner-corner flesh tint
    col = mix(col, vec3(0.86, 0.55, 0.52), smoothstep(-uR * 0.52, -uR * 0.74, q.x) * (1.0 - prIrisMask) * 0.8);
    diffuseColor.rgb = col;
  }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(0.42, 0.22, prIrisMask);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  prSSS = mix(vec3(0.35), vec3(0.85, 0.8, 0.78), 1.0 - prIrisMask); prSSSAmt = 1.0; prShadowK = 0.35;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.directDiffuse *= prOcc; reflectedLight.indirectDiffuse *= prOcc * 1.15;
  {
    // painted catch-lights, fixed relative to the viewer (the classic animation cheat)
    vec3 Rv = reflect(-geometryViewDir, geometryClearcoatNormal);
    float k1 = dot(Rv, normalize(vec3(-0.42, 0.50, 0.76)));
    float k2 = dot(Rv, normalize(vec3(0.36, -0.30, 0.88)));
    float c1 = smoothstep(0.972, 0.987, k1);
    float c2 = smoothstep(0.9925, 0.9965, k2) * 0.55;
    float lum = dot(reflectedLight.indirectDiffuse + reflectedLight.directDiffuse, vec3(0.33)) ;
    totalEmissiveRadiance += (c1 + c2) * uCatch * prOcc * (0.55 + 1.6 * lum) * vec3(1.0, 0.985, 0.96);
  }`);
  };
  mat.customProgramCacheKey = () => 'pr-eye';
  return mat;
}

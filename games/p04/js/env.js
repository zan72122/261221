// Procedural sky dome + PMREM environment generated from it.
import * as THREE from '../lib/three.module.min.js';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FRAG = /* glsl */ `
#include <common>
uniform vec3 uTop, uHorizon, uGround, uSunDir, uSunColor;
uniform float uSunSize, uHaze, uTime, uCloud;
varying vec3 vDir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+7.1; a*=0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uTop, pow(saturate(h), 0.55));
  col = mix(col, uGround, smoothstep(0.0, -0.25, h));
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sd, 900.0 / uSunSize) * 6.0 + pow(sd, 24.0) * 0.22 * uHaze + pow(sd, 4.0) * 0.08 * uHaze);
  // soft high clouds (only when the world is alive)
  if (uCloud > 0.001 && h > 0.0) {
    vec2 q = d.xz / (h + 0.18) * 1.4 + vec2(uTime * 0.012, uTime * 0.004);
    float c = smoothstep(0.48, 0.82, fbm(q)) * smoothstep(0.0, 0.25, h) * uCloud;
    vec3 cc = mix(uHorizon * 1.15 + uSunColor * 0.25, vec3(1.0), 0.55);
    col = mix(col, cc, c * 0.8);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeSky() {
  const uniforms = {
    uTop: { value: new THREE.Color(0.25, 0.5, 0.95) }, uHorizon: { value: new THREE.Color(0.8, 0.88, 1.0) },
    uGround: { value: new THREE.Color(0.55, 0.5, 0.45) }, uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
    uSunColor: { value: new THREE.Color(1.0, 0.92, 0.8) }, uSunSize: { value: 1.0 }, uHaze: { value: 1.0 },
    uTime: { value: 0 }, uCloud: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms, side: THREE.BackSide, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.scale.setScalar(400);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}

// Bake the sky into a PMREM env texture (call again when the mood changes a lot).
export function bakeEnv(renderer, sky, prev) {
  const pm = new THREE.PMREMGenerator(renderer);
  const sc = new THREE.Scene();
  const m = new THREE.Mesh(sky.mesh.geometry, sky.mesh.material);
  m.scale.setScalar(50);
  sc.add(m);
  const old = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  const rt = pm.fromScene(sc, 0.03, 0.1, 100);
  renderer.toneMapping = old;
  pm.dispose();
  if (prev) prev.dispose();
  return rt;
}

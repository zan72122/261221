// post.js — HDRレンダーターゲット→合成（仮実装: トーンマップのみ）
import { THREE, G, atmo } from './core.js';

export function createPost(G) {
  const r = G.renderer;
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
  const params = { exposure: 1, bloom: 1, godrays: 0, mist: 0, speed: 0, flash: 0, vignette: 0.25, saturation: 1.05 };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { tScene: { value: rt.texture }, uExposure: { value: 1 }, uFlash: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
      uniform sampler2D tScene; uniform float uExposure; uniform float uFlash; varying vec2 vUv;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
      void main(){ vec3 c = texture2D(tScene, vUv).rgb*uExposure; c = aces(c); c = mix(c, vec3(1.0), uFlash);
        gl_FragColor = vec4(pow(c, vec3(1.0/2.2)), 1.0); }`,
    depthTest: false, depthWrite: false,
  }));
  quad.frustumCulled = false;
  const qs = new THREE.Scene(); qs.add(quad);
  const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    params,
    setSize(w, h, pr) { rt.setSize(Math.round(w * pr), Math.round(h * pr)); },
    render(scene, camera) {
      r.setRenderTarget(rt); r.render(scene, camera);
      quad.material.uniforms.uExposure.value = params.exposure; quad.material.uniforms.uFlash.value = params.flash;
      r.setRenderTarget(null); r.render(qs, qc);
    },
  };
}

// 後処理: HDR に描く → にじみ（ブルーム）→ 階調と色の仕上げ
import { THREE } from './gl.js';

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));

export class Post {
  constructor(renderer, { width, height, samples = 4, bloom = true }) {
    this.r = renderer; this.bloomOn = bloom;
    this.exposure = 1.0; this.bloomGain = 0.55; this.vignette = 0.28; this.warmth = 0.0; this.fade = 0.0;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(tri, null); this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.samples = samples;
    this.mDown = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 0 } }, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThresh; varying vec2 vUv;
        vec3 pre(vec3 c){ if (uThresh <= 0.0) return c; float l = max(c.r, max(c.g, c.b)); float k = max(l - uThresh, 0.0); k = k * k / (k + 0.6); return c * (k / max(l, 1e-4)); }
        void main(){ vec3 c = pre(texture2D(tSrc, vUv).rgb) * 0.25;
          c += pre(texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb) * 0.1875; c += pre(texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb) * 0.1875;
          c += pre(texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb) * 0.1875; c += pre(texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb) * 0.1875;
          gl_FragColor = vec4(min(c, vec3(24.0)), 1.0); }` });
    this.mUp = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, vertexShader: VS, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true,
      fragmentShader: /* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
        void main(){ vec3 c = texture2D(tSrc, vUv).rgb * 0.25;
          c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb * 0.125; c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb * 0.125;
          c += texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb * 0.125; c += texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb * 0.125;
          c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb * 0.0625; c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb * 0.0625;
          c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb * 0.0625; c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb * 0.0625;
          gl_FragColor = vec4(c, 1.0); }` });
    this.mFinal = new THREE.ShaderMaterial({ uniforms: { tScene: { value: null }, tBloom: { value: null }, uExposure: { value: 1 }, uBloom: { value: 0.5 }, uVig: { value: 0.3 }, uWarm: { value: 0 }, uFade: { value: 0 }, uAspect: { value: 1 } }, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */`uniform sampler2D tScene, tBloom; uniform float uExposure, uBloom, uVig, uWarm, uFade, uAspect; varying vec2 vUv;
        vec3 tone(vec3 x){ // やわらかい肩のフィルム風
          x = max(x, 0.0); vec3 a = x * (x * 2.51 + 0.03); vec3 b = x * (x * 2.43 + 0.59) + 0.14; return clamp(a / b, 0.0, 1.0); }
        void main(){
          vec3 c = texture2D(tScene, vUv).rgb;
          vec3 b = texture2D(tBloom, vUv).rgb;
          c = c + b * uBloom;
          c *= uExposure;
          c *= mix(vec3(1.0), vec3(1.06, 1.0, 0.92), uWarm);
          vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
          c *= 1.0 - uVig * smoothstep(0.35, 1.05, length(q) * 1.25);
          c = tone(c);
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, 1.08);
          c = pow(max(c, 0.0), vec3(1.0 / 2.2));
          c = mix(c, vec3(1.0, 0.97, 0.90), uFade);
          float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          gl_FragColor = vec4(c + n / 255.0, 1.0);
        }` });
    this.setSize(width, height);
  }
  setSize(w, h) {
    this.w = w; this.h = h;
    if (this.rt) { this.rt.dispose(); this.mips.forEach((m) => m.dispose()); }
    const cap = this.r.capabilities;
    const type = THREE.HalfFloatType;
    this.rt = new THREE.WebGLRenderTarget(w, h, { type, samples: this.samples, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.mips = [];
    let mw = Math.max(2, w >> 1), mh = Math.max(2, h >> 1);
    for (let i = 0; i < 5; i++) { this.mips.push(new THREE.WebGLRenderTarget(mw, mh, { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })); mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1); }
  }
  // scene を描いて画面（または target）へ。viewport = [x,y,w,h]（画面の一部に出すとき）
  render(scene, camera, viewport) {
    const r = this.r;
    r.setRenderTarget(this.rt); r.setViewport(0, 0, this.w, this.h); r.setScissorTest(false); r.clear(); r.render(scene, camera);
    let src = this.rt.texture;
    if (this.bloomOn) {
      for (let i = 0; i < this.mips.length; i++) {
        const m = this.mips[i]; this.quad.material = this.mDown; this.mDown.uniforms.tSrc.value = src; this.mDown.uniforms.uTexel.value.set(1 / (i ? this.mips[i - 1].width : this.w), 1 / (i ? this.mips[i - 1].height : this.h)); this.mDown.uniforms.uThresh.value = i === 0 ? 1.0 : 0.0;
        r.setRenderTarget(m); r.setViewport(0, 0, m.width, m.height); r.render(this.scene, this.cam); src = m.texture;
      }
      r.autoClear = false;
      for (let i = this.mips.length - 1; i > 0; i--) {
        const m = this.mips[i - 1]; this.quad.material = this.mUp; this.mUp.uniforms.tSrc.value = this.mips[i].texture; this.mUp.uniforms.uTexel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height);
        r.setRenderTarget(m); r.setViewport(0, 0, m.width, m.height); r.render(this.scene, this.cam);
      }
      r.autoClear = true;
    }
    const u = this.mFinal.uniforms;
    u.tScene.value = this.rt.texture; u.tBloom.value = this.mips[0].texture; u.uExposure.value = this.exposure; u.uBloom.value = this.bloomOn ? this.bloomGain : 0; u.uVig.value = this.vignette; u.uWarm.value = this.warmth; u.uFade.value = this.fade; u.uAspect.value = this.w / this.h;
    this.quad.material = this.mFinal;
    r.setRenderTarget(null);
    if (viewport) { r.setViewport(...viewport); r.setScissor(...viewport); r.setScissorTest(true); } else { const s = r.getDrawingBufferSize(new THREE.Vector2()); r.setViewport(0, 0, s.x / r.getPixelRatio(), s.y / r.getPixelRatio()); r.setScissorTest(false); }
    r.render(this.scene, this.cam);
  }
}

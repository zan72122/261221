// HDR scene target (MSAA) -> bloom -> filmic tonemap + grade -> screen
import { THREE } from './core.js';

const FS_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

function fsMat(frag, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
}

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    const gl = renderer.getContext();
    this.hf = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    this.type = this.hf ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.samples = 4;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.levels = 5;
    this.w = 0; this.h = 0;
    this.exposure = 1.0;
    this.bloomStrength = 0.55;
    this.mThresh = fsMat(/* glsl */`
      uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
      vec3 pre(vec3 c){ float l = max(c.r, max(c.g, c.b)); float k = max(l - 0.85, 0.0); k = k * k / (k + 0.6); return c * (k / max(l, 1e-4)); }
      void main(){
        vec3 c = pre(texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb) + pre(texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb)
               + pre(texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb) + pre(texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb);
        gl_FragColor = vec4(min(c * 0.25, vec3(24.0)), 1.0);
      }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mDown = fsMat(/* glsl */`
      uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
        c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
           + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
        gl_FragColor = vec4(c / 8.0, 1.0);
      }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mUp = fsMat(/* glsl */`
      uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uTexel; uniform float uW; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb
               + texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb;
        c = c * 0.125 + texture2D(tSrc, vUv).rgb * 0.5;
        gl_FragColor = vec4(c * uW + texture2D(tAdd, vUv).rgb, 1.0);
      }`, { tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() }, uW: { value: 1 } });
    this.mFinal = fsMat(/* glsl */`
      uniform sampler2D tSrc; uniform sampler2D tBloom; uniform float uExposure; uniform float uBloom; uniform float uTime; uniform float uVig; uniform float uFade;
      varying vec2 vUv;
      vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main(){
        vec3 c = texture2D(tSrc, vUv).rgb;
        vec3 b = texture2D(tBloom, vUv).rgb;
        c += b * uBloom;
        c *= uExposure;
        vec2 q = vUv - 0.5;
        float vig = 1.0 - uVig * smoothstep(0.25, 0.95, length(q * vec2(1.0, 1.15)));
        c *= vig;
        c = aces(c);
        // gentle grade: lift blacks to deep blue, keep skin warm
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.25);
        c += vec3(0.004, 0.005, 0.012) * (1.0 - c);
        c = pow(c, vec3(1.0 / 2.2));
        c *= uFade;
        c += (h(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0;
        gl_FragColor = vec4(c, 1.0);
      }`, { tSrc: { value: null }, tBloom: { value: null }, uExposure: { value: 1 }, uBloom: { value: 0.5 }, uTime: { value: 0 }, uVig: { value: 0.42 }, uFade: { value: 1 } });
  }

  setSize(w, h) {
    w = Math.max(8, Math.floor(w)); h = Math.max(8, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    if (this.rtScene) { this.rtScene.dispose(); this.mips.forEach((m) => m.dispose()); this.ups.forEach((m) => m.dispose()); }
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { type: this.type, format: THREE.RGBAFormat, samples: this.samples, depthBuffer: true, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.mips = []; this.ups = [];
    let mw = w, mh = h;
    for (let i = 0; i < this.levels; i++) {
      mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1);
      const o = { type: this.type, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, o));
      this.ups.push(new THREE.WebGLRenderTarget(mw, mh, o));
    }
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }

  // call after the main scene has been rendered into this.rtScene
  finish(time, fade = 1) {
    const r = this.renderer;
    const prevAuto = r.autoClear; r.autoClear = false;
    const src = this.rtScene.texture;
    this.mThresh.uniforms.tSrc.value = src; this.mThresh.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    this.pass(this.mThresh, this.mips[0]);
    for (let i = 1; i < this.levels; i++) {
      this.mDown.uniforms.tSrc.value = this.mips[i - 1].texture;
      this.mDown.uniforms.uTexel.value.set(1 / this.mips[i - 1].width, 1 / this.mips[i - 1].height);
      this.pass(this.mDown, this.mips[i]);
    }
    let prev = this.mips[this.levels - 1];
    for (let i = this.levels - 2; i >= 0; i--) {
      this.mUp.uniforms.tSrc.value = prev.texture;
      this.mUp.uniforms.tAdd.value = this.mips[i].texture;
      this.mUp.uniforms.uTexel.value.set(1 / prev.width, 1 / prev.height);
      this.mUp.uniforms.uW.value = 0.9;
      this.pass(this.mUp, this.ups[i]);
      prev = this.ups[i];
    }
    const u = this.mFinal.uniforms;
    u.tSrc.value = src; u.tBloom.value = prev.texture; u.uExposure.value = this.exposure; u.uBloom.value = this.bloomStrength; u.uTime.value = time; u.uFade.value = fade;
    this.pass(this.mFinal, null);
    r.autoClear = prevAuto;
  }
}

// HDR の描画先 → ガラス用の背景コピー → 光の筋 → ブルーム → トーンマップ
import * as THREE from '../lib/three.module.js';

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function fsMat(frag, uniforms, extra = {}) {
  return new THREE.ShaderMaterial(Object.assign({ vertexShader: VS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false }, extra));
}

export class Post {
  constructor(renderer, opt = {}) {
    this.r = renderer;
    this.samples = opt.samples ?? 0;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.qscene = new THREE.Scene(); this.qscene.add(this.quad);
    this.qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.bloomLevels = 5;
    this.exposure = 1.0;
    this.bloomGain = 0.55;
    this.vignette = 0.32;
    this.shafts = null;   // 光の筋のパス（main 側から差し込む）
    this.mCopy = fsMat(`uniform sampler2D tSrc; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tSrc, vUv); }`, { tSrc: { value: null } });
    this.mBright = fsMat(/* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb
               + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb;
        c *= 0.25; c = min(c, vec3(40.0));
        float l = max(c.r, max(c.g, c.b));
        float k = smoothstep(0.85, 1.9, l);
        gl_FragColor = vec4(c * k, 1.0);
      }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mDown = fsMat(/* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
        c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
           + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
        gl_FragColor = vec4(c / 8.0, 1.0);
      }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mUp = fsMat(/* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb
               + texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb;
        c += (texture2D(tSrc, vUv + uTexel * vec2(-0.7, -0.7)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.7, -0.7)).rgb
            + texture2D(tSrc, vUv + uTexel * vec2(-0.7, 0.7)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.7, 0.7)).rgb);
        gl_FragColor = vec4(c / 8.0, 1.0);
      }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.mFinal = fsMat(/* glsl */`uniform sampler2D tSrc, tBloom; uniform float uExposure, uBloom, uVig, uTime; uniform vec2 uRes; varying vec2 vUv;
      vec3 tone(vec3 x){ // ACES 近似
        x *= 0.72; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      float hash(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      void main(){
        vec3 c = texture2D(tSrc, vUv).rgb;
        vec3 b = texture2D(tBloom, vUv).rgb;
        c += b * uBloom;
        vec2 d = vUv - 0.5; float v = 1.0 - uVig * smoothstep(0.25, 0.95, dot(d, d) * 2.2);
        c *= uExposure * v;
        c = tone(c);
        // 彩度をほんの少し持ち上げる
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, 1.08);
        c = pow(max(c, 0.0), vec3(1.0 / 2.2));
        c += (hash(gl_FragCoord.xy + uTime) - 0.5) / 255.0;
        gl_FragColor = vec4(c, 1.0);
      }`, { tSrc: { value: null }, tBloom: { value: null }, uExposure: { value: 1 }, uBloom: { value: 0.5 }, uVig: { value: 0.3 }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2() } });
    this.setSize(opt.width || 4, opt.height || 4);
  }

  setSize(w, h) {
    w = Math.max(4, Math.floor(w)); h = Math.max(4, Math.floor(h));
    if (this.w === w && this.h === h) return;
    this.w = w; this.h = h;
    const disp = (t) => t && t.dispose();
    disp(this.rtScene); disp(this.rtRefr); (this.rtB || []).forEach(disp); disp(this.rtShaft);
    const hf = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.rtScene = new THREE.WebGLRenderTarget(w, h, Object.assign({}, hf, { depthBuffer: true, samples: this.samples }));
    this.rtScene.depthTexture = new THREE.DepthTexture(w, h);
    this.rtScene.depthTexture.type = THREE.UnsignedIntType;
    // ガラスが屈折して見る背景（半分の解像度、ミップでぼかす）
    this.rtRefr = new THREE.WebGLRenderTarget(w >> 1, h >> 1, Object.assign({}, hf, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }));
    this.rtShaft = new THREE.WebGLRenderTarget(w >> 1, h >> 1, hf);
    this.rtB = [];
    let bw = w >> 1, bh = h >> 1;
    for (let i = 0; i < this.bloomLevels; i++) { this.rtB.push(new THREE.WebGLRenderTarget(Math.max(2, bw), Math.max(2, bh), hf)); bw >>= 1; bh >>= 1; }
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.qscene, this.qcam);
  }

  // layers: 0 = 不透明, 1 = ガラスなど背景を屈折させるもの
  render(scene, camera, time = 0) {
    const r = this.r;
    r.autoClear = false;
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 1); r.clear(true, true, true);
    camera.layers.set(0);
    r.render(scene, camera);
    // 背景コピー
    this.mCopy.uniforms.tSrc.value = this.rtScene.texture;
    this.pass(this.mCopy, this.rtRefr);
    // ガラス
    camera.layers.set(1);
    r.setRenderTarget(this.rtScene);
    r.render(scene, camera);
    camera.layers.set(0);
    // 光の筋
    if (this.shafts) this.shafts(this);
    // ブルーム
    const B = this.rtB;
    this.mBright.uniforms.tSrc.value = this.rtScene.texture; this.mBright.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    this.pass(this.mBright, B[0]);
    for (let i = 1; i < B.length; i++) {
      this.mDown.uniforms.tSrc.value = B[i - 1].texture; this.mDown.uniforms.uTexel.value.set(1 / B[i - 1].width, 1 / B[i - 1].height);
      this.pass(this.mDown, B[i]);
    }
    for (let i = B.length - 1; i > 0; i--) {
      this.mUp.uniforms.tSrc.value = B[i].texture; this.mUp.uniforms.uTexel.value.set(1 / B[i].width, 1 / B[i].height);
      this.pass(this.mUp, B[i - 1]);
    }
    // 仕上げ
    const u = this.mFinal.uniforms;
    u.tSrc.value = this.rtScene.texture; u.tBloom.value = B[0].texture; u.uExposure.value = this.exposure; u.uBloom.value = this.bloomGain; u.uVig.value = this.vignette; u.uTime.value = time % 10;
    this.quad.material = this.mFinal;
    this.r.setRenderTarget(null);
    if (this.outViewport) { const v = this.outViewport; this.r.setViewport(v[0], v[1], v[2], v[3]); }
    this.r.render(this.qscene, this.qcam);
  }
}

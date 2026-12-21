// HDR scene target -> dual-filter bloom -> ACES + grade to the canvas.
import * as THREE from 'three';

const VS = /* glsl */`
out vec2 vUv;
void main(){ vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }`;

function pass(frag, uniforms) {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: 'precision highp float;\nin vec2 vUv; out vec4 o;\n' + frag, uniforms, depthTest: false, depthWrite: false });
}

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.levels = 5;
    this.scene = new THREE.Scene();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    g.setDrawRange(0, 3);
    this.tri = new THREE.Mesh(g, null); this.tri.frustumCulled = false; this.scene.add(this.tri);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.rt = null; this.mips = [];
    this.mBright = pass(`uniform sampler2D t; uniform vec2 px; uniform float thr;
      void main(){ vec3 c = (texture(t, vUv + px*vec2(-1,-1)).rgb + texture(t, vUv + px*vec2(1,-1)).rgb + texture(t, vUv + px*vec2(-1,1)).rgb + texture(t, vUv + px*vec2(1,1)).rgb) * 0.25;
        c = min(c, vec3(24.0)); float l = max(c.r, max(c.g, c.b)); float k = max(l - thr, 0.0); k = k / (k + 0.6) ; o = vec4(c * (k / max(l, 1e-4)) * 1.6, 1.0); }`,
      { t: { value: null }, px: { value: new THREE.Vector2() }, thr: { value: 1.0 } });
    this.mDown = pass(`uniform sampler2D t; uniform vec2 px;
      void main(){ vec3 c = texture(t, vUv).rgb * 4.0; c += texture(t, vUv + px*vec2(-1,-1)).rgb + texture(t, vUv + px*vec2(1,-1)).rgb + texture(t, vUv + px*vec2(-1,1)).rgb + texture(t, vUv + px*vec2(1,1)).rgb; o = vec4(c * 0.125, 1.0); }`,
      { t: { value: null }, px: { value: new THREE.Vector2() } });
    this.mUp = pass(`uniform sampler2D t; uniform sampler2D prev; uniform vec2 px; uniform float mixk;
      void main(){ vec3 c = texture(t, vUv + px*vec2(-2,0)).rgb + texture(t, vUv + px*vec2(2,0)).rgb + texture(t, vUv + px*vec2(0,-2)).rgb + texture(t, vUv + px*vec2(0,2)).rgb;
        c += (texture(t, vUv + px*vec2(-1,-1)).rgb + texture(t, vUv + px*vec2(1,-1)).rgb + texture(t, vUv + px*vec2(-1,1)).rgb + texture(t, vUv + px*vec2(1,1)).rgb) * 2.0;
        o = vec4(texture(prev, vUv).rgb + c * (1.0/12.0) * mixk, 1.0); }`,
      { t: { value: null }, prev: { value: null }, px: { value: new THREE.Vector2() }, mixk: { value: 1.0 } });
    this.mFinal = pass(`uniform sampler2D t; uniform sampler2D bloom; uniform float bloomK; uniform float exposure; uniform vec3 tint; uniform float vig; uniform float seed;
      vec3 aces(vec3 x){ x *= 0.6; return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
      void main(){ vec3 c = texture(t, vUv).rgb; vec3 b = texture(bloom, vUv).rgb; c = (c + b * bloomK) * exposure * tint;
        vec2 q = vUv - 0.5; c *= 1.0 - vig * dot(q, q) * 1.5;
        c = aces(c); c = pow(c, vec3(1.0/2.2));
        float lum = dot(c, vec3(0.299, 0.587, 0.114)); c = mix(vec3(lum), c, 1.08);
        float n = fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        o = vec4(c + n / 255.0, 1.0); }`,
      { t: { value: null }, bloom: { value: null }, bloomK: { value: 0.55 }, exposure: { value: 1.0 }, tint: { value: new THREE.Vector3(1, 1, 1) }, vig: { value: 0.45 }, seed: { value: 0 } });
  }
  setSize(w, h, samples = 4) {
    if (this.rt && this.w === w && this.h === h) return;
    this.w = w; this.h = h;
    if (this.rt) { this.rt.dispose(); for (const m of this.mips) { m.a.dispose(); m.b && m.b.dispose(); } }
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples, depthBuffer: true, colorSpace: THREE.LinearSRGBColorSpace });
    this.rt.texture.minFilter = this.rt.texture.magFilter = THREE.LinearFilter;
    this.mips = [];
    let mw = w, mh = h;
    for (let i = 0; i < this.levels; i++) {
      mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1);
      const mk = () => { const t = new THREE.WebGLRenderTarget(mw, mh, { type: THREE.HalfFloatType, depthBuffer: false }); t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter; return t; };
      this.mips.push({ a: mk(), b: i < this.levels - 1 ? mk() : null, w: mw, h: mh });
    }
  }
  _draw(mat, target) { this.tri.material = mat; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  render(scene, camera) {
    const r = this.r;
    r.setRenderTarget(this.rt); r.render(scene, camera);
    const m = this.mips;
    this.mBright.uniforms.t.value = this.rt.texture; this.mBright.uniforms.px.value.set(0.5 / this.w, 0.5 / this.h);
    this._draw(this.mBright, m[0].a);
    for (let i = 1; i < m.length; i++) {
      this.mDown.uniforms.t.value = m[i - 1].a.texture; this.mDown.uniforms.px.value.set(0.5 / m[i - 1].w, 0.5 / m[i - 1].h);
      this._draw(this.mDown, m[i].a);
    }
    let src = m[m.length - 1].a;
    for (let i = m.length - 2; i >= 0; i--) {
      this.mUp.uniforms.t.value = src.texture; this.mUp.uniforms.prev.value = m[i].a.texture;
      this.mUp.uniforms.px.value.set(0.5 / (src.width), 0.5 / (src.height));
      this._draw(this.mUp, m[i].b); src = m[i].b;
    }
    this.mFinal.uniforms.t.value = this.rt.texture; this.mFinal.uniforms.bloom.value = src.texture;
    this.mFinal.uniforms.seed.value = (this.mFinal.uniforms.seed.value + 17.13) % 1000;
    this._draw(this.mFinal, null);
  }
}

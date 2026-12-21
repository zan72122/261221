// HDR の描画先・ブルーム・トーンマップ。体積光パス（任意）をはさめる。
import * as THREE from '../lib/three.module.js';

const VS = /* glsl */`
out vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

function fsq(frag, uniforms) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: 'in vec3 position; in vec2 uv;\n' + VS,
    fragmentShader: 'precision highp float; precision highp sampler2D;\nin vec2 vUv; out vec4 o;\n' + frag,
    uniforms, depthTest: false, depthWrite: false,
  });
}

export function createPost(renderer, opts = {}) {
  const tri = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  tri.frustumCulled = false;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sc = new THREE.Scene(); sc.add(tri);
  const samples = opts.samples ?? 4;
  let W = 4, H = 4;

  const depthTex = new THREE.DepthTexture(4, 4);
  depthTex.type = THREE.UnsignedIntType;
  const sceneRT = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, samples, depthTexture: depthTex,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true,
  });
  const mk = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const N = 6;
  const down = [], up = [];
  for (let i = 0; i < N; i++) { down.push(mk()); up.push(mk()); }
  const compRT = mk();

  const mDown = fsq(/* glsl */`
    uniform sampler2D t; uniform vec2 px; uniform float first;
    void main(){
      vec3 a = texture(t, vUv + px*vec2(-1.0,-1.0)).rgb, b = texture(t, vUv + px*vec2(1.0,-1.0)).rgb;
      vec3 c = texture(t, vUv + px*vec2(-1.0, 1.0)).rgb, d = texture(t, vUv + px*vec2(1.0, 1.0)).rgb;
      vec3 e = texture(t, vUv).rgb;
      vec3 s = (a+b+c+d)*0.2 + e*0.2;
      if(first > 0.5){ // 明るすぎる点のちらつきを抑える
        float l = max(s.r, max(s.g, s.b)); s *= 1.0 / (1.0 + l*0.06);
        s = min(s, vec3(40.0));
      }
      o = vec4(s, 1.0);
    }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
  const mUp = fsq(/* glsl */`
    uniform sampler2D t; uniform sampler2D hi; uniform vec2 px; uniform float w;
    void main(){
      vec3 s = vec3(0.0);
      s += texture(t, vUv + px*vec2(-1.0, 0.0)).rgb + texture(t, vUv + px*vec2(1.0, 0.0)).rgb;
      s += texture(t, vUv + px*vec2(0.0,-1.0)).rgb + texture(t, vUv + px*vec2(0.0, 1.0)).rgb;
      s = s*0.125 + texture(t, vUv).rgb*0.25;
      s += (texture(t, vUv + px*vec2(-1.0,-1.0)).rgb + texture(t, vUv + px*vec2(1.0,-1.0)).rgb
          + texture(t, vUv + px*vec2(-1.0, 1.0)).rgb + texture(t, vUv + px*vec2(1.0, 1.0)).rgb) * 0.0625;
      o = vec4(texture(hi, vUv).rgb + s * w, 1.0);
    }`, { t: { value: null }, hi: { value: null }, px: { value: new THREE.Vector2() }, w: { value: 1 } });
  const mFinal = fsq(/* glsl */`
    uniform sampler2D t; uniform sampler2D bloom; uniform float bloomAmt; uniform float exposure; uniform float time;
    uniform float vig; uniform vec3 tint; uniform float fade;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture(t, vUv).rgb;
      vec3 b = texture(bloom, vUv).rgb;
      c = mix(c, b, bloomAmt);
      c *= exposure * tint;
      vec2 q = vUv - 0.5; float v = 1.0 - vig * dot(q, q) * 1.6;
      c *= v;
      // 暗部を少し持ち上げてから ACES（夜でも姫と海の形が読めるように）
      c = aces(c * 1.05 + vec3(0.0012, 0.0016, 0.0024));
      c = pow(c, vec3(1.0/2.2));
      c += (hash(gl_FragCoord.xy + fract(time)*91.7) - 0.5) / 255.0 * 1.5;
      c *= fade;
      o = vec4(c, 1.0);
    }`, { t: { value: null }, bloom: { value: null }, bloomAmt: { value: 0.16 }, exposure: { value: 1.0 }, time: { value: 0 }, vig: { value: 0.55 }, tint: { value: new THREE.Vector3(1, 1, 1) }, fade: { value: 1 } });

  function pass(mat, target) {
    tri.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(sc, cam);
  }

  const api = {
    sceneRT, depthTex, final: mFinal,
    volumetric: null, // { render(renderer, sceneRT, depthTex, camera, pass, outRT) → 合成済みを outRT に描く }
    setSize(w, h) {
      W = Math.max(4, w | 0); H = Math.max(4, h | 0);
      sceneRT.setSize(W, H);
      compRT.setSize(W, H);
      let bw = W >> 1, bh = H >> 1;
      for (let i = 0; i < N; i++) { down[i].setSize(Math.max(2, bw), Math.max(2, bh)); up[i].setSize(Math.max(2, bw), Math.max(2, bh)); bw >>= 1; bh >>= 1; }
      if (api.volumetric && api.volumetric.setSize) api.volumetric.setSize(W, H);
    },
    get width() { return W; }, get height() { return H; },
    render(scene, camera, time) {
      renderer.setRenderTarget(sceneRT);
      renderer.clear();
      renderer.render(scene, camera);
      let src = sceneRT.texture;
      if (api.volumetric) {
        api.volumetric.render(renderer, sceneRT.texture, depthTex, camera, pass, compRT);
        src = compRT.texture;
      }
      // bloom
      let t = src;
      for (let i = 0; i < N; i++) {
        mDown.uniforms.t.value = t; mDown.uniforms.px.value.set(1 / (i === 0 ? W : down[i - 1].width), 1 / (i === 0 ? H : down[i - 1].height));
        mDown.uniforms.first.value = i === 0 ? 1 : 0;
        pass(mDown, down[i]); t = down[i].texture;
      }
      let acc = down[N - 1].texture;
      for (let i = N - 2; i >= 0; i--) {
        mUp.uniforms.t.value = acc; mUp.uniforms.hi.value = down[i].texture;
        mUp.uniforms.px.value.set(1 / down[i + 1].width, 1 / down[i + 1].height);
        mUp.uniforms.w.value = 1.0;
        pass(mUp, up[i]); acc = up[i].texture;
      }
      mFinal.uniforms.t.value = src; mFinal.uniforms.bloom.value = acc; mFinal.uniforms.time.value = time || 0;
      // bloom は N 段の和なので正規化
      pass(mFinal, null);
    },
  };
  // 和の正規化（各段 1.0 ずつ足しているので 1/N）
  const bloomNorm = 1 / N;
  const origFinal = mFinal.fragmentShader;
  mFinal.fragmentShader = origFinal.replace('vec3 b = texture(bloom, vUv).rgb;', `vec3 b = texture(bloom, vUv).rgb * ${bloomNorm.toFixed(6)};`);
  return api;
}

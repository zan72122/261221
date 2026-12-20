// HDR描画 → ブルーム → トーンマップ（街の灯り・金糸・サテンのハイライトをにじませる）
import * as THREE from '../lib/three.module.js';

const VERT = /* glsl */`
out vec2 vUv;
void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;

function pass(frag, uniforms) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: 'precision highp float;\nin vec3 position;\n' + VERT,
    fragmentShader: 'precision highp float;\nin vec2 vUv;\nout vec4 o;\n' + frag,
    uniforms, depthTest: false, depthWrite: false,
  });
}

export function createPost(renderer) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(geo, null);
  quad.frustumCulled = false;
  const cam = new THREE.Camera();
  const LEVELS = 6;
  let rtScene = null, mips = [];

  const mPre = pass(/* glsl */`
    uniform sampler2D t; uniform vec2 px; uniform float thr;
    vec3 pre(vec2 uv){ vec3 c = min(texture(t, uv).rgb, vec3(24.)); float l = max(c.r, max(c.g, c.b));
      float k = smoothstep(thr * .9, thr * 2.4, l); return c * k / (1. + l * .1); }
    void main(){
      vec3 c = pre(vUv) * .25;
      c += (pre(vUv + px * vec2(1, 1)) + pre(vUv + px * vec2(-1, 1)) + pre(vUv + px * vec2(1, -1)) + pre(vUv + px * vec2(-1, -1))) * .1875;
      o = vec4(c, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, thr: { value: 1.0 } });

  const mDown = pass(/* glsl */`
    uniform sampler2D t; uniform vec2 px;
    void main(){
      vec3 c = texture(t, vUv).rgb * .25;
      c += (texture(t, vUv + px * vec2(1, 1)).rgb + texture(t, vUv + px * vec2(-1, 1)).rgb + texture(t, vUv + px * vec2(1, -1)).rgb + texture(t, vUv + px * vec2(-1, -1)).rgb) * .1875;
      o = vec4(c, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() } });

  const mUp = pass(/* glsl */`
    uniform sampler2D t; uniform vec2 px; uniform float w;
    void main(){
      vec3 c = texture(t, vUv).rgb * .25;
      c += (texture(t, vUv + px * vec2(1, 0)).rgb + texture(t, vUv + px * vec2(-1, 0)).rgb + texture(t, vUv + px * vec2(0, 1)).rgb + texture(t, vUv + px * vec2(0, -1)).rgb) * .125;
      c += (texture(t, vUv + px * vec2(1, 1)).rgb + texture(t, vUv + px * vec2(-1, 1)).rgb + texture(t, vUv + px * vec2(1, -1)).rgb + texture(t, vUv + px * vec2(-1, -1)).rgb) * .0625;
      o = vec4(c * w, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, w: { value: 1 } });
  mUp.blending = THREE.AdditiveBlending; mUp.transparent = true;

  const mOut = pass(/* glsl */`
    uniform sampler2D t; uniform sampler2D b; uniform float bloom; uniform float exposure; uniform float time; uniform float flash;
    vec3 neutral(vec3 color){
      const float sc = .8 - .04; const float des = .15;
      float x = min(color.r, min(color.g, color.b));
      float off = x < .08 ? x - 6.25 * x * x : .04;
      color -= off;
      float peak = max(color.r, max(color.g, color.b));
      if(peak < sc) return color;
      float d = 1. - sc; float np = 1. - d * d / (peak + d - sc);
      color *= np / peak;
      float g = 1. - 1. / (des * (peak - np) + 1.);
      return mix(color, vec3(np), g);
    }
    float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    void main(){
      vec3 c = texture(t, vUv).rgb;
      vec3 bl = texture(b, vUv).rgb;
      c += bl * bloom;
      c *= exposure;
      vec2 q = vUv - .5;
      float vig = smoothstep(1.05, .25, length(q * vec2(1.05, 1.25)));
      c *= mix(.62, 1., vig);
      c += flash * vec3(1., .92, .96);
      c = neutral(max(c, 0.));
      c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
      c += (h(gl_FragCoord.xy + fract(time) * 91.7) - .5) / 255.;
      o = vec4(c, 1.); }`, {
    t: { value: null }, b: { value: null }, bloom: { value: 0.16 }, exposure: { value: 1.0 }, time: { value: 0 }, flash: { value: 0 },
  });

  function setSize(w, h) {
    if (rtScene) { rtScene.dispose(); mips.forEach(m => m.dispose()); }
    rtScene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true, stencilBuffer: false });
    rtScene.texture.minFilter = rtScene.texture.magFilter = THREE.LinearFilter;
    mips = [];
    let mw = Math.max(2, w >> 1), mh = Math.max(2, h >> 1);
    for (let i = 0; i < LEVELS; i++) {
      const rt = new THREE.WebGLRenderTarget(mw, mh, { type: THREE.HalfFloatType, depthBuffer: false });
      rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
      mips.push(rt);
      mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1);
    }
  }

  function blit(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quad, cam);
  }

  function render(scene, camera, time) {
    renderer.setRenderTarget(rtScene);
    renderer.clear();
    renderer.render(scene, camera);
    const ac = renderer.autoClear; renderer.autoClear = false;
    // 明部抽出 + 縮小
    mPre.uniforms.t.value = rtScene.texture; mPre.uniforms.px.value.set(1 / rtScene.width, 1 / rtScene.height);
    renderer.setRenderTarget(mips[0]); renderer.clear(); blit(mPre, mips[0]);
    for (let i = 1; i < LEVELS; i++) {
      mDown.uniforms.t.value = mips[i - 1].texture; mDown.uniforms.px.value.set(1 / mips[i - 1].width, 1 / mips[i - 1].height);
      renderer.setRenderTarget(mips[i]); renderer.clear(); blit(mDown, mips[i]);
    }
    // 拡大しながら加算
    for (let i = LEVELS - 1; i > 0; i--) {
      mUp.uniforms.t.value = mips[i].texture; mUp.uniforms.px.value.set(1 / mips[i].width, 1 / mips[i].height);
      mUp.uniforms.w.value = 1.0;
      blit(mUp, mips[i - 1]);
    }
    mOut.uniforms.t.value = rtScene.texture; mOut.uniforms.b.value = mips[0].texture; mOut.uniforms.time.value = time;
    renderer.setRenderTarget(null);
    blit(mOut, null);
    renderer.autoClear = ac;
  }

  return { setSize, render, uniforms: mOut.uniforms, pre: mPre.uniforms };
}

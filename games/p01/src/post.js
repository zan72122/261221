// HDR pipeline: MSAA half-float scene target -> dual-filter bloom + star glare -> ACES tone map.
import * as THREE from '../lib/three.min.js';

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function createPost(renderer) {
  const tri = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
  tri.frustumCulled = false;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const scene = new THREE.Scene(); scene.add(tri);
  const LEVELS = 6;
  let main = null, mips = [], glareA = null, glareB = null, W = 0, H = 0;
  const mk = (w, h, opt = {}) => new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...opt });

  const downMat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, vertexShader: VS, depthTest: false, depthWrite: false,
    fragmentShader: /* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst; varying vec2 vUv;
      vec3 pre(vec3 c){ if (uFirst < 0.5) return c; c = min(c, vec3(60.0)); float l = max(c.r, max(c.g, c.b)); float w = smoothstep(0.75, 2.2, l); return c * (0.012 + 0.988 * w) / (1.0 + 0.04 * l); }
      void main(){ vec2 o = uTexel;
        vec3 s = pre(texture2D(tSrc, vUv).rgb) * 4.0;
        s += pre(texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb) + pre(texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb) + pre(texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb) + pre(texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb);
        gl_FragColor = vec4(s / 8.0, 1.0); }`,
  });
  const upMat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, vertexShader: VS, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true,
    fragmentShader: /* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
      void main(){ vec2 o = uTexel * 0.5;
        vec3 s = texture2D(tSrc, vUv + vec2(-o.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(o.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, -o.y * 2.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, o.y * 2.0)).rgb;
        s += (texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb) * 2.0;
        gl_FragColor = vec4(s / 12.0, 1.0); }`,
  });
  // star glare: directional streak blur of the bright mip (two passes per direction)
  const glareMat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() }, uGain: { value: 1 } }, vertexShader: VS, depthTest: false, depthWrite: false,
    fragmentShader: /* glsl */`uniform sampler2D tSrc; uniform vec2 uDir; uniform float uGain; varying vec2 vUv;
      void main(){ vec3 s = vec3(0.0); float wsum = 0.0;
        for (int i = -7; i <= 7; i++){ float fi = float(i); float w = exp(-abs(fi) * 0.42); s += texture2D(tSrc, vUv + uDir * fi).rgb * w; wsum += w; }
        gl_FragColor = vec4(s / wsum * uGain, 1.0); }`,
  });
  const addMat = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null } }, vertexShader: VS, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true,
    fragmentShader: `uniform sampler2D tSrc; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).rgb, 1.0); }` });
  const finalMat = new THREE.ShaderMaterial({
    uniforms: { tMain: { value: null }, tBloom: { value: null }, tGlare: { value: null }, uBloom: { value: 0.05 }, uGlare: { value: 0.22 }, uExposure: { value: 1.0 }, uTime: { value: 0 }, uVig: { value: 1.0 }, uFlash: { value: 0 }, uFlashCol: { value: new THREE.Color(1, 1, 1) }, uCA: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: VS, depthTest: false, depthWrite: false,
    fragmentShader: /* glsl */`uniform sampler2D tMain, tBloom, tGlare; uniform float uBloom, uGlare, uExposure, uTime, uVig, uFlash, uCA, uAspect; uniform vec3 uFlashCol; varying vec2 vUv;
      vec3 aces(vec3 x){ const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e), 0.0, 1.0); }
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 c = vUv - 0.5;
        vec3 col;
        if (uCA > 0.001) { // chromatic split used while diving through the gem
          vec2 o = c * uCA;
          col = vec3(texture2D(tMain, vUv + o).r, texture2D(tMain, vUv).g, texture2D(tMain, vUv - o).b);
        } else col = texture2D(tMain, vUv).rgb;
        vec3 bl = texture2D(tBloom, vUv).rgb, gl = texture2D(tGlare, vUv).rgb;
        col += bl * uBloom + gl * uGlare;
        col += uFlashCol * uFlash;
        float r2 = dot(c * vec2(uAspect, 1.0), c * vec2(uAspect, 1.0));
        col *= mix(1.0, smoothstep(0.95, 0.12, r2), 0.42 * uVig);
        col = aces(col * uExposure);
        col = pow(col, vec3(1.0 / 2.2));
        col += (hash(vUv * 917.0 + uTime) - 0.5) / 255.0 * 1.5;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });

  function pass(mat, target) { tri.material = mat; renderer.setRenderTarget(target); renderer.render(scene, cam); }

  function resize(w, h) {
    W = w; H = h;
    if (main) { main.dispose(); mips.forEach(m => m.dispose()); glareA.dispose(); glareB.dispose(); }
    main = mk(w, h, { samples: 4, depthBuffer: true });
    mips = [];
    let mw = w >> 1, mh = h >> 1;
    for (let i = 0; i < LEVELS; i++) { mips.push(mk(mw, mh)); mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1); }
    glareA = mk(mips[1].width, mips[1].height); glareB = mk(mips[1].width, mips[1].height);
    finalMat.uniforms.uAspect.value = w / h;
  }

  function render(t) {
    const prevAuto = renderer.autoClear; renderer.autoClear = true;
    // downsample chain (first pass prefilters highlights)
    let src = main;
    for (let i = 0; i < LEVELS; i++) {
      downMat.uniforms.tSrc.value = src.texture; downMat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height); downMat.uniforms.uFirst.value = i === 0 ? 1 : 0;
      pass(downMat, mips[i]); src = mips[i];
    }
    // glare from mip 1 (before upsampling pollutes it)
    const ang = 0.38;
    for (let d = 0; d < 2; d++) {
      const a = ang + d * Math.PI / 2, dx = Math.cos(a), dy = Math.sin(a) * (W / H);
      glareMat.uniforms.uGain.value = 1;
      glareMat.uniforms.tSrc.value = mips[1].texture; glareMat.uniforms.uDir.value.set(dx * 1.6 / mips[1].width, dy * 1.6 / mips[1].width); pass(glareMat, glareB);
      glareMat.uniforms.tSrc.value = glareB.texture; glareMat.uniforms.uDir.value.set(dx * 6.5 / mips[1].width, dy * 6.5 / mips[1].width);
      if (d === 0) pass(glareMat, glareA);
      else { renderer.autoClear = false; const b = glareMat.blending; glareMat.blending = THREE.AdditiveBlending; glareMat.transparent = true; pass(glareMat, glareA); glareMat.blending = b; glareMat.transparent = false; renderer.autoClear = true; }
    }
    // upsample (additive)
    renderer.autoClear = false;
    for (let i = LEVELS - 1; i > 0; i--) {
      upMat.uniforms.tSrc.value = mips[i].texture; upMat.uniforms.uTexel.value.set(1 / mips[i].width, 1 / mips[i].height);
      pass(upMat, mips[i - 1]);
    }
    renderer.autoClear = true;
    finalMat.uniforms.tMain.value = main.texture; finalMat.uniforms.tBloom.value = mips[0].texture; finalMat.uniforms.tGlare.value = glareA.texture; finalMat.uniforms.uTime.value = t % 10;
    pass(finalMat, null);
    renderer.autoClear = prevAuto;
  }
  return { resize, render, get target() { return main; }, uniforms: finalMat.uniforms };
}

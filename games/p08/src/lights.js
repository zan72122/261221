// 窓を通る光: 型紙（色ガラスを通った光の色の絵）、厚みムラによるずれ、影、宙のかけらの色つき影
import { THREE, U, GLSL_NOISE } from './gl.js';
import { WIN } from './world.js';
import { GLSL_THICK } from './glass.js';

export class WindowLight {
  constructor(renderer, winGroup, glassMat, goldMats) {
    this.r = renderer; this.winGroup = winGroup; this.glassMat = glassMat; this.goldMats = goldMats || [];
    const hf = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, magFilter: THREE.LinearFilter, depthBuffer: true };
    this.gobo = new THREE.WebGLRenderTarget(512, 512, Object.assign({}, hf, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }));
    this.aux = new THREE.WebGLRenderTarget(512, 512, { type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.shadow = new THREE.WebGLRenderTarget(1024, 1024, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    this.shadow.depthTexture = new THREE.DepthTexture(1024, 1024); this.shadow.depthTexture.type = THREE.UnsignedIntType;
    this.shadow.depthTexture.minFilter = THREE.NearestFilter; this.shadow.depthTexture.magFilter = THREE.NearestFilter;
    this.tint = new THREE.WebGLRenderTarget(512, 512, Object.assign({}, hf, { minFilter: THREE.LinearFilter }));
    // 型紙を撮るカメラ（窓の正面から）
    const G = WIN.GOBO;
    this.goboCam = new THREE.OrthographicCamera(-G, G, G, -G, 0.01, 2);
    this.goboCam.position.set(0, 0, 1); this.goboCam.lookAt(0, 0, 0);
    winGroup.add(this.goboCam);
    this.goboCam.layers.set(3);
    // 型紙の下地: 窓の外は真っ黒、窓の丸の中は素通しの白
    const disc = new THREE.Mesh(new THREE.CircleGeometry(WIN.R * 1.004, 64), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    disc.position.z = -0.05; disc.layers.set(3); winGroup.add(disc); this.disc = disc;
    // 光の向きから見るカメラ（影・色つき影）
    this.lightCam = new THREE.OrthographicCamera(-0.74, 0.74, 0.74, -0.74, 0.3, 14);
    this.casters = [];
    this.tintList = [];
    this.goboDirty = true;
    this.dGobo = U.uWinGobo.value; this.dTint = U.uWinTint.value;   // 自分自身へ描くあいだの代わりの絵
    U.uWinGobo.value = this.gobo.texture; U.uWinAux.value = this.aux.texture;
    U.uWinDepth.value = this.shadow.depthTexture; U.uWinTint.value = this.tint.texture;
    U.uShadowTexel.value = 1 / 1024; U.uShadowOn.value = 1; U.uWinUse.value = 1;
    U.uWinC.value.copy(WIN.C); U.uWinX.value.set(1, 0, 0); U.uWinY.value.set(0, 1, 0); U.uWinN.value.set(0, 0, 1); U.uWinR.value = G;
    this._auxDone = false;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */`varying vec2 vUv; ${GLSL_NOISE} ${GLSL_THICK}
        void main(){
          vec2 w = (vUv - 0.5) * 2.0 * ${G.toFixed(4)};
          vec3 g = glassGrad(w);
          float e = 0.022;
          float lap = (glassThick(w + vec2(e, 0.0)) + glassThick(w - vec2(e, 0.0)) + glassThick(w + vec2(0.0, e)) + glassThick(w - vec2(0.0, e)) - 4.0 * g.z) / (e * e);
          gl_FragColor = vec4(clamp(g.xy * 0.045 + 0.5, 0.0, 1.0), clamp(lap * 0.0030 + 0.5, 0.0, 1.0), 1.0);
        }`, depthTest: false, depthWrite: false }));
    this.quad.frustumCulled = false;
    this.qscene = new THREE.Scene(); this.qscene.add(this.quad); this.qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._v = new THREE.Vector3(); this._m = new THREE.Matrix4();
  }

  // 影を落とすもの
  addCaster(mesh) { if (mesh.material && mesh.material.userData.depthMat) { mesh.layers.enable(5); this.casters.push(mesh); } }
  addCasters(root) { root.traverse((o) => { if (o.isMesh) this.addCaster(o); }); }

  update(scene) {
    const r = this.r;
    const prevRT = r.getRenderTarget();
    if (!this._auxDone) { r.setRenderTarget(this.aux); r.render(this.qscene, this.qcam); this._auxDone = true; }
    // 光のカメラ
    const L = U.uWinDir.value, c = this.lightCam;
    c.position.copy(WIN.C).addScaledVector(L, 5.0); c.up.set(0, 1, 0); c.lookAt(WIN.C); c.updateMatrixWorld(); c.updateProjectionMatrix();
    U.uWinVP.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    r.autoClear = true;
    // 影（深度だけ）
    const saved = [];
    for (const m of this.casters) { saved.push(m.material); m.material = m.material.userData.depthMat; }
    c.layers.set(5);
    r.setRenderTarget(this.shadow); r.setClearColor(0xffffff, 1); r.render(scene, c);
    this.casters.forEach((m, i) => { m.material = saved[i]; });
    // 宙や床にあるかけらの色つき影
    this.glassMat.uniforms.uPass.value = 2;
    c.layers.set(4);
    U.uWinTint.value = this.dTint;
    r.setRenderTarget(this.tint); r.setClearColor(0xffffff, 1); r.render(scene, c);
    U.uWinTint.value = this.tint.texture;
    // 型紙（変わったときだけ）
    if (this.goboDirty) {
      this.glassMat.uniforms.uPass.value = 1;
      for (const g of this.goldMats) g.uniforms.uPass.value = 1;
      U.uWinGobo.value = this.dGobo;
      r.setRenderTarget(this.gobo); r.setClearColor(0x000000, 1);
      r.render(this.winGroup, this.goboCam);
      U.uWinGobo.value = this.gobo.texture;
      for (const g of this.goldMats) g.uniforms.uPass.value = 0;
      this.goboDirty = false;
    }
    this.glassMat.uniforms.uPass.value = 0;
    r.setRenderTarget(prevRT);
    r.autoClear = false;
  }
}

// 光の筋（空気中のほこりに当たった色の光）。半分の解像度で光線を進めて足し合わせる
export function makeShafts(post, camera) {
  const mat = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, U, {
      tDepth: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
      uDensity: { value: 0.05 }, uSteps: { value: 20 },
    }),
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv; uniform sampler2D tDepth, uWinGobo, uWinDepth; uniform mat4 uInvVP, uWinVP; uniform vec3 uCamPos;
      uniform vec3 uWinDir, uWinCol, uWinC, uWinX, uWinY, uWinN; uniform float uWinR, uDensity, uTime, uShadowOn;
      ${GLSL_NOISE}
      vec3 beam(vec3 P){
        float dn = dot(uWinN, uWinDir);
        float t = dot(uWinC - P, uWinN) / min(dn, -0.05);
        if (t < 0.0) return vec3(0.0);
        vec3 Q = P + uWinDir * t;
        vec2 uv = vec2(dot(Q - uWinC, uWinX), dot(Q - uWinC, uWinY)) / uWinR * 0.5 + 0.5;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec3(0.0);
        vec3 c = textureLod(uWinGobo, uv, 1.5 + min(t, 4.0) * 0.5).rgb;
        vec4 lp = uWinVP * vec4(P, 1.0); vec3 q = lp.xyz / lp.w * 0.5 + 0.5;
        float sh = (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) ? 1.0 : step(q.z - 0.002, texture2D(uWinDepth, q.xy).r);
        { float zw = 3.12 - sqrt(max(0.01, 9.0 - Q.x * Q.x)) - 0.008; float tr = t + zw / min(dn, -0.05);
          vec3 Q2 = P + uWinDir * max(tr, 0.0); sh *= smoothstep(1.055, 1.02, length(vec2(dot(Q2 - uWinC, uWinX), dot(Q2 - uWinC, uWinY))) / uWinR); }
        return c * sh;
      }
      void main(){
        float d = texture2D(tDepth, vUv).r;
        vec4 wp = uInvVP * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); wp /= wp.w;
        vec3 ro = uCamPos, rd = wp.xyz - ro; float len = min(length(rd), 9.0); rd = normalize(rd);
        const int NS = 22;
        float j = hash21(gl_FragCoord.xy + fract(uTime) * 61.0);
        vec3 acc = vec3(0.0);
        float dt = len / float(NS);
        for (int i = 0; i < NS; i++) {
          vec3 P = ro + rd * (float(i) + j) * dt;
          // ほこりの濃さのむら（ゆっくり流れる）
          float dust = 0.65 + 0.7 * vnoise3(P * 2.2 + vec3(uTime * 0.05, -uTime * 0.035, uTime * 0.02));
          acc += beam(P) * dust;
        }
        // 光のほうを向くと強く見える
        float ph = 0.55 + 1.6 * pow(max(dot(rd, uWinDir), 0.0), 3.0);
        gl_FragColor = vec4(acc * dt * uDensity * ph * uWinCol, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const add = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
      void main(){ vec3 c = texture2D(tSrc, vUv).rgb * 0.4;
        c += 0.15 * (texture2D(tSrc, vUv + uTexel * vec2(1.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(-1.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 1.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -1.5)).rgb);
        gl_FragColor = vec4(c, 1.0); }`,
    depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true,
  });
  const m4 = new THREE.Matrix4();
  return (p) => {
    mat.uniforms.tDepth.value = p.rtScene.depthTexture;
    m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    mat.uniforms.uInvVP.value.copy(m4); mat.uniforms.uCamPos.value.copy(camera.position);
    p.pass(mat, p.rtShaft);
    add.uniforms.tSrc.value = p.rtShaft.texture; add.uniforms.uTexel.value.set(1 / p.rtShaft.width, 1 / p.rtShaft.height);
    p.pass(add, p.rtScene);
  };
}

// 太陽の影の地図（正射影・深さテクスチャ）。各メッシュは「深さだけ書く」マテリアルの双子を持つ
import { THREE, G } from './gl.js';

const FS_DEPTH = /* glsl */`void main(){ gl_FragColor = vec4(1.0); }`;
function depthTwin(mat) {
  if (mat.userData.depth) return mat.userData.depth;
  const d = new THREE.ShaderMaterial({ uniforms: mat.uniforms, vertexShader: mat.vertexShader, fragmentShader: FS_DEPTH, defines: { ...(mat.defines || {}), DEPTH_PASS: 1 }, side: mat.side === THREE.BackSide ? THREE.BackSide : THREE.DoubleSide });
  d.colorWrite = false;
  mat.userData.depth = d;
  return d;
}

export class SunShadow {
  constructor(renderer, size = 2048) {
    this.r = renderer; this.size = size;
    const dt = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    this.rt = new THREE.WebGLRenderTarget(size, size, { depthTexture: dt, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.rt.texture.generateMipmaps = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    this.center = new THREE.Vector3(); this.half = 1.5; this.depth = 12;
    this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    G.uShadowMap.value = dt; G.uShadowOn.value = 1; G.uShadowTexel.value = 1 / size;
  }
  // 影を落とす範囲: 中心と半径（m）
  fit(center, half, depth = 12) { this.center.copy(center); this.half = half; this.depth = depth; }
  render(scene) {
    const c = this.cam, d = G.uSunDir.value;
    c.position.copy(this.center).addScaledVector(d, this.depth * 0.5);
    c.up.set(0, 1, 0); if (Math.abs(d.y) > 0.98) c.up.set(0, 0, 1);
    c.lookAt(this.center);
    c.left = -this.half; c.right = this.half; c.top = this.half; c.bottom = -this.half; c.near = 0.01; c.far = this.depth;
    c.updateProjectionMatrix(); c.updateMatrixWorld();
    G.uShadowMat.value.copy(this.bias).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    G.uShadowRange.value = this.depth;
    G.uShadowTexel.value = 1 / this.size * (1.5 / this.half);   // 影のぼかしは m 単位でおよそ一定に
    const swapped = [], hidden = [];
    scene.traverseVisible((o) => {
      if (!o.isMesh) return;
      if (o.userData.noShadow) { hidden.push(o); return; }
      swapped.push([o, o.material]);
      o.material = depthTwin(o.material);
    });
    for (const o of hidden) o.visible = false;
    const was = G.uShadowOn.value; G.uShadowOn.value = 0;
    this.r.setRenderTarget(this.rt); this.r.setViewport(0, 0, this.size, this.size); this.r.setScissorTest(false);
    this.r.clear(true, true, false);
    this.r.render(scene, c);
    this.r.setRenderTarget(null);
    G.uShadowOn.value = was;
    for (const [o, m] of swapped) o.material = m;
    for (const o of hidden) o.visible = true;
  }
}

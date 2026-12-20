// env.js — 世界（仮実装: 空のグラデーションと床だけ）
import { THREE, G, atmo, LAYOUT, GLSL, surf } from './core.js';

export function createEnv(G) {
  const group = new THREE.Group(); G.scene.add(group);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...atmo.u },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; }',
    fragmentShader: /* glsl */`uniform vec3 uSkyZenith, uSkyHorizon, uSkySunDir, uSunCol; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); float h = pow(1.0-max(d.y,0.0), 2.5);
        vec3 c = mix(uSkyZenith, uSkyHorizon, h); c += uSunCol*0.25*pow(max(dot(d,uSkySunDir),0.0), 24.0);
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  sky.frustumCulled = false; sky.renderOrder = -10;
  sky.onBeforeRender = (r, s, cam) => { sky.position.copy(cam.position); sky.updateMatrixWorld(); };
  group.add(sky);
  const anchors = [
    { id: 0, u: 4, y: -1.5 }, { id: 1, u: 13, y: 2.5 }, { id: 2, u: 21, y: -3.0 }, { id: 3, u: 30, y: 3.5 },
  ].map(a => ({ ...a, pos: surf.point(a.u, a.y), radius: 1.8, kind: 'branch' }));
  return {
    group, anchors,
    update(dt) {},
    shake(id, strength) {},
    punch(pos, radius) {},
    cloudY(x, z) { return LAYOUT.cloudTop; },
    refreshEnvMap(force) {},
  };
}

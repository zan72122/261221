// 場面の組み立てと進行
import * as THREE from '../lib/three.module.js';
import { createPrincess, HU } from './princess.js';
import { clamp, lerp, damp } from './util.js';

function tempEnv(G) {
  // 仮の環境光（あとで env.js に置き換える）
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 v; void main(){ vec3 d = normalize(v);
      vec3 c = mix(vec3(.9,.55,.5), vec3(.12,.14,.4), smoothstep(-.1,.7,d.y));
      c = mix(c, vec3(.25,.18,.25), smoothstep(0.,-.4,d.y));
      c += vec3(6.,4.5,3.) * smoothstep(.93,.99, dot(d, normalize(vec3(.5,.5,.7))));
      c += vec3(1.2,1.5,2.5) * smoothstep(.9,.99, dot(d, normalize(vec3(-.7,.4,-.5))));
      gl_FragColor = vec4(c,1.); }`,
  }));
  s.add(sky);
  const pm = new THREE.PMREMGenerator(G.renderer);
  const rt = pm.fromScene(s, 0.02);
  G.scene.environment = rt.texture;
  G.scene.background = new THREE.Color(0x201c40);
}

export async function createGame(G) {
  const { scene, camera } = G;
  tempEnv(G);
  const hemi = new THREE.HemisphereLight(0xc0b4e6, 0xa57c70, 0.6);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe2c4, 1.9);
  key.position.set(2.2, 3.4, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -1.2; key.shadow.camera.right = 1.2; key.shadow.camera.top = 1.4; key.shadow.camera.bottom = -1.0;
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 14;
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.004; key.shadow.radius = 5;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x9fb4ff, 1.2);
  rim.position.set(-3, 2.5, -4);
  scene.add(rim, rim.target);
  G.lights = { hemi, key, rim };

  const princess = createPrincess(G);
  scene.add(princess.root);
  key.target.position.set(0, 1.4, 0);
  rim.target.position.set(0, 1.4, 0);

  const view = { pos: new THREE.Vector3(0, 1.47, 1.5), tgt: new THREE.Vector3(0, 1.45, 0), fov: 22 };
  const game = {
    princess, view,
    setView(px, py, pz, tx, ty, tz, fov) { view.pos.set(px, py, pz); view.tgt.set(tx, ty, tz); if (fov) view.fov = fov; },
    update(dt) {
      camera.position.copy(view.pos); camera.lookAt(view.tgt);
      if (camera.fov !== view.fov) { camera.fov = view.fov; camera.updateProjectionMatrix(); }
      const kd = key.position.clone().sub(key.target.position).normalize();
      princess.eyeU.uKeyDir.value.copy(kd);
      princess.update(dt, G.time);
    },
  };
  return game;
}

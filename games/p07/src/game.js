// 進行・入力・カメラ（まずは海と空の確認用の最小版）
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { W } from './world.js';
import { createCalm } from './calm.js';
import { createSea } from './sea.js';
import { createSky } from './sky.js';
import { createVolumetric } from './volumetric.js';

export async function createGame({ renderer, scene, camera, post, noise, canvas, query }) {
  const calm = createCalm(renderer);
  post.volumetric = createVolumetric(noise);
  const sky = createSky(); scene.add(sky.mesh);
  const sea = createSea(); scene.add(sea.mesh);
  camera.position.copy(L.CAM); camera.rotation.set(-6 * Math.PI / 180, 0, 0, 'YXZ');
  const target = new THREE.Vector3(10, L.SEA_Y, -110);
  const api = {
    calm, sea, sky, target,
    resize() {},
    // 確認用: 描かずに的を動かして進める
    sweep(x0, z0, x1, z1, sec) { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) { const k = i / n; target.set(x0 + (x1 - x0) * k, L.SEA_Y, z0 + (z1 - z0) * k); U.uTime.value += 1 / 30; api.update(1 / 30, U.uTime.value); } },
    update(dt, t) {
      U.uBeamDir.value.copy(target).sub(U.uBeamPos.value).normalize();
      calm.update(dt);
    },
    preRender() { sky.mesh.position.copy(camera.position); sky.mesh.scale.setScalar(3000); },
  };
  return api;
}

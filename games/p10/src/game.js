// 仮: 姫・塔・空を置いて見た目を確認する
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { createPrincess } from './princess/index.js';
import { createSkyDome, setTimeOfDay } from './env.js';
import { buildBalcony } from './balcony.js';
import { buildKingdom } from './kingdom.js';

export async function createGame({ renderer, scene, camera, post, canvas, query }) {
  const princess = await createPrincess({ U, L });
  scene.add(princess.group);
  const sky = createSkyDome(); scene.add(sky);
  const bal = buildBalcony(); scene.add(bal.group);
  const king = buildKingdom(); scene.add(king.group);
  if (query.has('lit')) king.houses.forEach((h) => { king.mat.uniforms.uHouseT.value[h.i] = 10; });
  if (query.has('lit')) { king.mat.uniforms.uHouseT.value[63] = 10; king.mat.uniforms.uLampChain.value = 1.2; }
  const cam = query.get('cam');
  post.final.uniforms.exposure.value = query.has('exp') ? +query.get('exp') : 0.55;
  const tod = query.has('tod') ? +query.get('tod') : 0;
  function update(dt, t) {
    setTimeOfDay(tod);
    princess.update(dt, t, { camPos: camera.position, lookCam: 0.6 });
    if (cam) { const c = cam.split(',').map(Number); camera.position.set(c[0], c[1], c[2]); camera.lookAt(c[3], c[4], c[5]); if (c[6]) { camera.fov = c[6]; camera.updateProjectionMatrix(); } }
    else { camera.position.copy(L.CAM); camera.lookAt(L.CAM_T); }
  }
  return { update, preRender() { king.shadow.render(renderer); }, resize() {}, princess, king };
}

// Scene assembly, input, flow and camera (first pass: hall only).
import * as THREE from 'three';
import { U, allocClock, clockData, clockCount, flushClocks } from './shared.js';
import { Flora } from './flora.js';
import { makeRng } from './util.js';
import { buildHall, HALL } from './hall.js';
import { buildFurniture } from './furniture.js';

export async function createGame({ renderer, scene, camera, canvas, post, qs }) {
  const hall = buildHall(scene, renderer);
  const tmpFloor = new THREE.Mesh(new THREE.PlaneGeometry(14, 36), new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.5 }));
  tmpFloor.rotation.x = -Math.PI / 2; tmpFloor.position.set(0, 0, -12); tmpFloor.receiveShadow = true; scene.add(tmpFloor);

  const furn = buildFurniture(scene, HALL);
  const flora = new Flora();
  const rng = makeRng(2026);
  for (const o of furn.chairs) {
    const far = o.center.z < -13;
    for (const s of o.sites) {
      if (far && s.kind !== 'root' && rng() < 0.4) continue;
      s.clk = allocClock();
      s.gate = s.kind === 'root' ? rng.range(1.45, 1.9) : s.kind === 'twig' ? rng.range(1.7, 2.4) : rng.range(2.0, 2.6);
      if (s.kind === 'root') flora.root(s, o.spec, rng, s.clk); else flora.twig(s, o.spec, rng, s.clk, s.kind === 'shoot' ? 0.55 : 1);
    }
  }
  flora.build(scene);
  console.log('flora', JSON.stringify(flora.stats), 'clocks', clockCount());
  let t = 0;
  const camPos = new THREE.Vector3(1.6, 1.5, 4.6), camTgt = new THREE.Vector3(-0.1, 1.15, -3);
  const game = {
    hall, furn,
    step(dt) { t += dt; U.uTime.value = t; furn.update(dt, t); flora.update(dt, t); flushClocks(); },
    setClocks(x) { for (let i = 0; i < clockCount(); i++) clockData[i] = x; },
    flora,
    setLifeAll(x) { for (const o of furn.objects) if (o.kind !== 'beam') furn.setLife(o, x); },
    preRender() {
      camera.position.copy(camPos); camera.lookAt(camTgt); camera.fov = 40; camera.updateProjectionMatrix();
      hall.fill.position.copy(camera.position).add(new THREE.Vector3(-0.8, 0.5, -0.5));
    },
    setCam(p, q, fov) { camPos.set(...p); camTgt.set(...q); },
    debug() { return { t }; },
  };
  return game;
}

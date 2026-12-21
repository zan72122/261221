// 姫モジュール（仮: 頭のみ。あとで体・髪・動きを足す）
import * as THREE_NS from '../../lib/three.module.js';
import { loadBin } from './binload.js';
import { makeFaceUniforms } from './skin.js';
import { buildHead, updateEyeUniforms } from './head.js';
import { FD } from './facedef.js';

export async function createPrincess({ THREE = THREE_NS, U, L }) {
  const base = new URL('../../assets/', import.meta.url);
  const headBin = await loadBin(new URL('princess_head.bin', base));
  const faceU = makeFaceUniforms();
  const group = new THREE.Group();
  group.position.copy(L.PRINCESS); group.rotation.y = L.PRINCESS_YAW;
  const headSpace = new THREE.Group();
  headSpace.position.set(0, FD.HEAD_Y, FD.HEAD_Z);
  group.add(headSpace);
  const head = buildHead(headBin, faceU);
  headSpace.add(head.skin, head.brows, head.lashes, head.headJoint);
  const worldHair = new THREE.Group(); const coil = new THREE.Group(); worldHair.add(coil);
  const _v = new THREE.Vector3();
  return {
    group, worldHair, coil, faceU, head,
    update(dt, t, s = {}) {
      group.updateMatrixWorld(true);
      faceU.uHeadCenter.value.set(0, 0.02, 0).applyMatrix4(headSpace.matrixWorld);
      updateEyeUniforms(head.eyes);
    },
    headPos(out) { return out.set(0, -0.005, 0.03).applyMatrix4(headSpace.matrixWorld); },
  };
}

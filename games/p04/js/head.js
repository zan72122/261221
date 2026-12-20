// Assemble the princess head from the baked pack: skin (morphs), eyes, lashes, brows, hair cap.
// Everything is authored in cm; the caller scales the returned group.
import * as THREE from '../lib/three.module.min.js';
import { setMorph } from './pack.js';
import { makeSkinMaterial, makeHeadDepthMaterial, patchHeadBlend } from './skin.js';
import { makeEye } from './eyes.js';

export const HEAD_PIVOT = new THREE.Vector3(0, -8.6, -1.2);

export function buildHead(pack, shared) {
  const E = pack.extra.eye;
  const root = new THREE.Group();          // chest space (cm)
  shared.uHeadMat = shared.uHeadMat || { value: new THREE.Matrix4() };
  shared.uHeadBlend = shared.uHeadBlend || { value: 1 };
  shared.uBlink = { value: 0 }; shared.uSmile = { value: 0 };

  const skinMat = makeSkinMaterial(shared);
  const skin = new THREE.Mesh(pack.geo.head, skinMat);
  skin.customDepthMaterial = makeHeadDepthMaterial(shared);
  skin.castShadow = true; skin.receiveShadow = false;
  skin.frustumCulled = false;
  root.add(skin);

  // rigid head group (follows uHeadMat)
  const headGroup = new THREE.Group();
  headGroup.matrixAutoUpdate = false;
  root.add(headGroup);

  const eyeL = makeEye(E, 1, shared), eyeR = makeEye(E, -1, shared);
  headGroup.add(eyeL, eyeR);

  const lashMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide });
  const lashes = new THREE.Mesh(pack.geo.lashes, lashMat);
  lashes.frustumCulled = false;
  headGroup.add(lashes);
  const browMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
  const brows = new THREE.Mesh(pack.geo.brows, browMat);
  brows.frustumCulled = false;
  headGroup.add(brows);

  const state = { blink: 0, smile: 0, browUp: 0, ooh: 0, yaw: 0, pitch: 0, roll: 0, gazeYaw: 0, gazePitch: 0 };
  const q = new THREE.Quaternion(), e = new THREE.Euler(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
  function apply() {
    const b = THREE.MathUtils.clamp(state.blink, 0, 1);
    const half = b < 0.5 ? b * 2 : (1 - b) * 2, full = b < 0.5 ? 0 : b * 2 - 1;
    for (const m of [skin, lashes]) { setMorph(m, 'blinkHalf', half); setMorph(m, 'blink', full); }
    for (const m of [skin, lashes, brows]) setMorph(m, 'smile', state.smile);
    for (const m of [skin, brows]) setMorph(m, 'browUp', state.browUp);
    setMorph(skin, 'ooh', state.ooh);
    shared.uBlink.value = b; shared.uSmile.value = state.smile;
    // head transform about the neck pivot
    e.set(state.pitch, state.yaw, state.roll, 'YXZ'); q.setFromEuler(e);
    m1.makeTranslation(HEAD_PIVOT.x, HEAD_PIVOT.y, HEAD_PIVOT.z);
    m2.makeRotationFromQuaternion(q); m1.multiply(m2);
    m2.makeTranslation(-HEAD_PIVOT.x, -HEAD_PIVOT.y, -HEAD_PIVOT.z); m1.multiply(m2);
    shared.uHeadMat.value.copy(m1);
    headGroup.matrix.copy(m1); headGroup.matrixWorldNeedsUpdate = true;
    // gaze (both eyes; slight convergence)
    for (const eye of [eyeL, eyeR]) {
      const conv = eye === eyeL ? -0.035 : 0.035;
      eye.rotation.set(-state.gazePitch, state.gazeYaw + conv, 0, 'YXZ');
    }
  }
  apply();
  return { root, skin, headGroup, eyeL, eyeR, lashes, brows, state, apply, E, skinMat };
}

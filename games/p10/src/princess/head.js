// 頭部の組み立て（肌・眉・まつ毛・眼球）
import * as THREE from '../../lib/three.module.js';
import { decodePos } from './binload.js';
import { makeSkinMaterial, makeFaceHairMaterial } from './skin.js';
import { makeEyeGeometry, makeEyeMaterial } from './eyes.js';
import { FD } from './facedef.js';

function normAttr(arr, n) { return new THREE.BufferAttribute(arr, n, true); }

export function tubeGeometry(t) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(decodePos(t.pos, t.min, t.max), 3));
  g.setAttribute('normal', normAttr(t.nor, 3));
  g.setAttribute('aTan', normAttr(t.tan, 3));
  g.setAttribute('aEx', normAttr(t.ex, 4));
  g.setIndex(new THREE.BufferAttribute(t.idx, 1));
  return g;
}

export function buildHead(bin, faceU) {
  const E = FD.eye;
  const out = {};
  // 肌（頭〜首）: 頭ローカル座標のまま置き、頭の回転はシェーダで
  const h = bin.head;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(decodePos(h.pos, h.min, h.max), 3));
  g.setAttribute('normal', normAttr(h.nor, 3));
  g.setAttribute('aMask', normAttr(h.mask, 4));
  g.setAttribute('aLid', normAttr(h.lid, 4));
  g.setIndex(new THREE.BufferAttribute(h.idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.02, 0), 0.4);
  out.skinMat = makeSkinMaterial(faceU, { face: true });
  out.skin = new THREE.Mesh(g, out.skinMat);
  out.skin.frustumCulled = false;
  out.vertexCount = h.n;

  out.brows = new THREE.Mesh(tubeGeometry(bin.brows), makeFaceHairMaterial(faceU, { color: [0.15, 0.085, 0.040] }));
  out.lashes = new THREE.Mesh(tubeGeometry(bin.lashes), makeFaceHairMaterial(faceU, { color: [0.026, 0.015, 0.012], lash: true }));
  out.brows.frustumCulled = false; out.lashes.frustumCulled = false;

  // 頭の剛体部分（眼球・髪・ティアラ）: headJoint は回転中心に置き、その子 headRigid を頭ローカル原点へ戻す
  out.headJoint = new THREE.Group();
  out.headJoint.position.set(...FD.headPivot);
  out.headRigid = new THREE.Group();
  out.headRigid.position.set(-FD.headPivot[0], -FD.headPivot[1], -FD.headPivot[2]);
  out.headJoint.add(out.headRigid);

  const eg = makeEyeGeometry();
  out.eyes = [];
  for (const side of [1, -1]) {
    const sock = new THREE.Group();
    sock.position.set(E.x * side, E.y, E.z);
    sock.rotation.y = E.toe * side;
    const mat = makeEyeMaterial(faceU, side);
    const ball = new THREE.Mesh(eg, mat);
    ball.frustumCulled = false;
    sock.add(ball);
    out.headRigid.add(sock);
    out.eyes.push({ side, sock, ball, mat });
  }
  return out;
}

const _m4 = new THREE.Matrix4(), _m3 = new THREE.Matrix3();
export function updateEyeUniforms(eyes) {
  for (const e of eyes) {
    e.ball.updateMatrix();
    e.mat.uniforms.uGaze.value.setFromMatrix4(e.ball.matrix);
    e.sock.updateWorldMatrix(true, false);
    _m4.copy(e.sock.matrixWorld);
    _m3.setFromMatrix4(_m4);
    // 回転のみ（スケールなし）と仮定して転置＝逆
    e.mat.uniforms.uSockInv.value.copy(_m3).transpose();
  }
}

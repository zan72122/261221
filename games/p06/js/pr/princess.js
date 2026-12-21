// Princess assembly: rig + head + eyes + body (+ hair, tutu when available).
import { THREE } from '../core.js';
import { Rig, POSE0 } from './rig.js';
import { loadHead, buildHeadMeshes, PU } from './head.js';
import { buildEyes } from './eyes.js';
import { buildBody } from './body.js';

export async function buildPrincess(engine, opts = {}) {
  const base = opts.base || '';
  const rig = new Rig();
  const [head, body] = await Promise.all([loadHead(base + 'assets/head.bin'), buildBody(rig, base + 'assets/body.bin')]);
  const hm = buildHeadMeshes(head, rig.skeleton);
  for (const m of hm.all) { rig.root.add(m); m.bind(rig.skeleton, new THREE.Matrix4()); }
  const eyes = buildEyes(head, rig.B.head, rig.skeleton);
  for (const m of [...eyes.lashes, ...eyes.brows]) { rig.root.add(m); m.bind(rig.skeleton, new THREE.Matrix4()); }
  const pr = { rig, head, hm, eyes, body, PU, pose: { ...POSE0 }, parts: {} };
  if (opts.hair !== false) { const { buildHair } = await import('./hair.js'); pr.hair = buildHair(pr); }
  if (opts.tutu !== false) { const { buildTutu } = await import('./tutu.js'); pr.tutu = buildTutu(pr); }
  rig.solve(pr.pose);
  rig.root.updateMatrixWorld(true);
  return pr;
}

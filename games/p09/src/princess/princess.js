// 姫の組み立て: 頭・胸もと・目・まつ毛・眉・髪（体・腕・ドレスは body.js）
import { THREE } from '../gl.js';
import { loadBin } from '../binload.js';
import { makeSkinMaterial } from './skin.js';
import { buildEyes } from './eyes.js';
import { buildLashes, buildBrows } from './lashes.js';
import { buildHeadHair } from './hair.js';
import { RIG, setPose } from './rig.js';
import { buildBody } from './body.js';
import { buildBraid } from '../braid.js';

export async function buildPrincess({ base = './', quality = 1 } = {}) {
  const [bins, bbins] = await Promise.all([loadBin(base + 'assets/head.bin'), loadBin(base + 'assets/body.bin')]);
  const root = new THREE.Group();          // 世界での位置と向き
  const skin = new THREE.Group();          // 肌の座標（目の高さが原点）
  root.add(skin);
  const head = new THREE.Mesh(bins.head.geo, makeSkinMaterial(bins.head.extra)); head.frustumCulled = false;
  const bust = new THREE.Mesh(bins.bust.geo, makeSkinMaterial(bins.bust.extra)); bust.frustumCulled = false;
  const eyes = buildEyes();
  const lashes = buildLashes();
  const brows = buildBrows(bins.head.extra.brow);
  const hair = await buildHeadHair({ cap: bins.cap, quality });
  const braid = buildBraid();
  skin.add(head, bust, eyes.group, lashes, brows, hair.group, braid.mesh);
  const body = buildBody(bbins, skin);
  body.snap();
  return { root, skin, head, bust, eyes, lashes, brows, hair, braid, body, bins, RIG, setPose };
}

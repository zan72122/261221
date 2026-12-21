// Face inspection scene: head + eyes on a 3-bone skeleton, neutral backdrop.
import { THREE, G, makeMat, makeGlow, mk, lin } from '../../js/core.js';
import { SK } from '../../js/pr/params.js';
import { loadHead, buildHeadMeshes, PU } from '../../js/pr/head.js';
import { buildEyes } from '../../js/pr/eyes.js';
export async function build(engine, P) {
  const q = new URLSearchParams(location.search);
  const sc = engine.scene;
  const wall = mk(new THREE.PlaneGeometry(30, 20), makeMat({ surface: `s.albedo = vec3(0.30, 0.31, 0.42); s.rough = 0.9;` }), { orb: false });
  wall.position.set(0, 2, -3); sc.add(wall);
  const chest = new THREE.Bone(), neck = new THREE.Bone(), headB = new THREE.Bone();
  chest.position.set(0, 1.21, -0.01);
  neck.position.set(SK.neck[0], SK.neck[1] - 1.21, SK.neck[2] + 0.01);
  headB.position.set(SK.headPivot[0] - SK.neck[0], SK.headPivot[1] - SK.neck[1], SK.headPivot[2] - SK.neck[2]);
  chest.add(neck); neck.add(headB);
  const root = new THREE.Group(); root.add(chest); sc.add(root);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([chest, neck, headB]);
  const head = await loadHead('../assets/' + (q.get('hb') || 'head.bin'));
  const hm = buildHeadMeshes(head, skeleton);
  for (const m of hm.all) { root.add(m); m.bind(skeleton, new THREE.Matrix4()); }
  const eyes = buildEyes(head, headB, skeleton);
  for (const m of [...eyes.lashes, ...eyes.brows]) { root.add(m); m.bind(skeleton, new THREE.Matrix4()); }
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.02, 16, 12), makeGlow({ surface: `col = vec3(8.0, 6.0, 3.0);` }));
  sc.add(orb);
  G.uOrbPos.value[0].set(-0.55, 1.75, 1.2);
  G.uOrbCol.value[0].copy(lin(0xfff0dc, 2.6));
  G.uAmbSky.value.copy(lin(0x39406a, 0.5)); G.uAmbGround.value.copy(lin(0x4a3428, 0.4));
  engine.bg.set(0x10121c);
  engine.post.exposure = 1.0;
  engine.add(() => { orb.position.copy(G.uOrbPos.value[0]); });
  const hc = SK.headCenter;
  const views = {
    front: [0, hc[1] - 0.012, 0.74, 0, hc[1] - 0.012, 0, 24],
    q34: [0.46, hc[1], 0.60, 0, hc[1] - 0.012, 0.02, 24],
    side: [0.78, hc[1], 0.03, 0, hc[1] - 0.012, 0.03, 24],
    low: [0.2, hc[1] - 0.28, 0.66, 0, hc[1] - 0.02, 0.02, 24],
    eye: [0.045, hc[1] - 0.012, 0.36, 0.03, hc[1] - 0.016, 0.06, 14],
    mouth: [0.03, hc[1] - 0.07, 0.36, 0.0, hc[1] - 0.07, 0.08, 14],
    bust: [0, 1.46, 1.25, 0, 1.44, 0, 24],
  };
  const api = {
    head, hm, eyes, bones: { chest, neck, headB }, PU,
    view: (n) => { const v = views[n]; P.cam(...v); },
    lid: (a, b = 0) => { PU.uLid.value.set(a, b, a, b); engine.frame(0); },
    expr: (sm, br = 0, po = 0) => { PU.uExpr.value.set(sm, br, po, 0); engine.frame(0); },
    gaze: (y, p) => { eyes.setGaze(y, p); engine.frame(0); },
    turn: (y, x = 0, z = 0) => { headB.rotation.set(x, y, z); engine.frame(0); },
    light: (x, y, z, k) => { G.uOrbPos.value[0].set(x, y, z); if (k) G.uOrbCol.value[0].copy(lin(0xfff0dc, k)); engine.frame(0); },
  };
  PU.uLid.value.set(0.13, 0.22, 0.13, 0.22);
  api.view('front');
  return api;
}

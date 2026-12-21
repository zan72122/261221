// Princess inspection scene: full figure on a neutral floor + back wall.
import { THREE, G, makeMat, makeGlow, mk, lin } from '../../js/core.js';
import { buildPrincess } from '../../js/pr/princess.js';
import { POSE0 } from '../../js/pr/rig.js';
export async function build(engine, P) {
  const q = new URLSearchParams(location.search);
  const sc = engine.scene;
  const wall = mk(new THREE.PlaneGeometry(30, 20), makeMat({ surface: `s.albedo = vec3(0.42, 0.40, 0.50); s.rough = 0.9;` }), { orb: false });
  wall.position.set(0, 2, -2.2); sc.add(wall);
  const floor = mk(new THREE.PlaneGeometry(30, 20), makeMat({ surface: `s.albedo = vec3(0.30, 0.24, 0.22); s.rough = 0.6;` }), { orb: false });
  floor.rotation.x = -Math.PI / 2; sc.add(floor);
  const pr = await buildPrincess(engine, { base: '../', hair: q.get('hair') !== '0', tutu: q.get('tutu') !== '0' });
  sc.add(pr.rig.root);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.02, 16, 12), makeGlow({ surface: `col = vec3(8.0, 6.0, 3.0);` }));
  sc.add(orb);
  G.uOrbPos.value[0].set(-0.9, 1.9, 2.4);
  G.uOrbCol.value[0].copy(lin(0xfff0dc, 9));
  G.uAmbSky.value.copy(lin(0x39406a, 0.6)); G.uAmbGround.value.copy(lin(0x4a3428, 0.5));
  engine.bg.set(0x10121c);
  let anim = null;
  if (q.get('dance') === '1') { const { Dancer } = await import('../../js/pr/dance.js'); anim = new Dancer(pr); }
  engine.add((dt, t) => {
    orb.position.copy(G.uOrbPos.value[0]);
    if (anim) anim.update(dt, t); else { pr.rig.solve(pr.pose); }
    pr.rig.root.updateMatrixWorld(true);
    if (pr.hair) pr.hair.update(dt, t);
    if (pr.tutu) pr.tutu.update(dt, t);
  });
  const views = {
    full: [0, 0.95, 4.6, 0, 0.85, 0, 24], side: [4.6, 0.95, 0.2, 0, 0.85, 0, 24], back: [0, 0.95, -4.6, 0, 0.85, 0, 24], q34: [2.6, 1.2, 3.6, 0, 0.85, 0, 24],
    bust: [0, 1.42, 1.5, 0, 1.38, 0, 24], face: [0, 1.49, 0.74, 0, 1.49, 0, 24], face34: [0.46, 1.5, 0.60, 0, 1.49, 0.02, 24], faceSide: [0.8, 1.5, 0.02, 0, 1.49, 0.02, 24], hairBack: [0.5, 1.5, -1.3, 0, 1.38, 0, 24],
    handL: [0.75, 1.05, 0.55, 0.56, 0.96, 0, 14], feet: [0.5, 0.25, 1.1, 0, 0.1, 0, 24], waist: [0.6, 1.1, 1.7, 0, 0.98, 0, 24], top: [0, 4, 0.8, 0, 0.9, 0, 24],
  };
  const api = {
    pr, anim, POSE0,
    view: (n) => { P.cam(...views[n]); },
    pose: (o) => { Object.assign(pr.pose, POSE0, o); engine.frame(0); },
    set: (o) => { Object.assign(pr.pose, o); engine.frame(0); },
    light: (x, y, z, k) => { G.uOrbPos.value[0].set(x, y, z); if (k) G.uOrbCol.value[0].copy(lin(0xfff0dc, k)); engine.frame(0); },
  };
  pr.PU.uLid.value.set(0.13, 0.22, 0.13, 0.22);
  api.view('full');
  return api;
}

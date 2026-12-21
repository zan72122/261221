// Dev scene for the king + crowns module:  tools/dev.html?m=king   (&nk=1 : crowns only, no king)
import { THREE, G, makeMat, makeGlow, mk, lin } from '../../js/core.js';
import { LAYOUT, polar } from '../../js/layout.js';
import { makeHeadwear, HEADWEAR_COUNT } from '../../js/crowns.js';

export async function build(engine, P) {
  const sc = engine.scene;
  const q = new URLSearchParams(location.search);
  const wallMat = makeMat({ surface: `s.albedo = vec3(0.66, 0.6, 0.53) * (0.92 + 0.16 * fbm3(vWP * 3.0)); s.rough = 0.85;`, side: THREE.DoubleSide });
  const floorMat = makeMat({ surface: `vec2 q = vWP.xz * 2.0; float c = mod(floor(q.x) + floor(q.y), 2.0); s.albedo = mix(vec3(0.25, 0.14, 0.08), vec3(0.42, 0.26, 0.14), c); s.rough = 0.3;` });
  const wall = mk(new THREE.CylinderGeometry(LAYOUT.apseR, LAYOUT.apseR, 8, 96, 1, true, Math.PI - LAYOUT.apseHalfAngle, LAYOUT.apseHalfAngle * 2), wallMat, { orb: false });
  wall.position.set(LAYOUT.apseX, 4, LAYOUT.apseZ); sc.add(wall);
  const floor = mk(new THREE.PlaneGeometry(16, 14), floorMat, { orb: false }); floor.rotation.x = -Math.PI / 2; sc.add(floor);
  const colMat = makeMat({ surface: `s.albedo = vec3(0.8, 0.76, 0.7); s.rough = 0.5;` });
  if (!q.get('nocol')) for (const a of LAYOUT.columnAngles) {
    const c = mk(new THREE.CylinderGeometry(LAYOUT.columnR, LAYOUT.columnR, 5.6, 32), colMat);
    c.position.set(Math.sin(a) * (LAYOUT.apseR - 0.3), 2.8, LAYOUT.apseZ - Math.cos(a) * (LAYOUT.apseR - 0.3)); sc.add(c);
  }
  // stand-in dancer so that scale / shadows can be judged
  const dancer = mk(new THREE.CapsuleGeometry(0.16, 1.0, 8, 24), makeMat({ surface: `s.albedo = vec3(0.95, 0.6, 0.7); s.rough = 0.5;`, shq: 1 }));
  dancer.position.set(0, 0.68, 0); sc.add(dancer);
  dancer.visible = !q.get('nod');

  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 16), makeGlow({ surface: `col = vec3(8.0, 6.0, 3.0);` }));
  sc.add(orb);
  G.uOrbPos.value[0].set(-1.0, 1.0, 1.7);
  G.uOrbCol.value[0].copy(lin(0xffe2b0, 9));
  const kp = polar(LAYOUT.kingAngle, LAYOUT.kingRadius);
  // dim warm candle near the king (front-left of him, high)
  G.uCandlePos.value[5].set(kp[0] - 1.3, 2.6, kp[2] + 1.9); G.uCandleCol.value[5].copy(lin(0xffb070, 2.2));
  engine.add(() => { orb.position.copy(G.uOrbPos.value[0]); });

  const api = { HEADWEAR_COUNT };
  // all headwear in a row for inspection
  let row = null;
  api.crownRow = (on = true, y = 1.25, z = 1.2, dx = 0.46) => {
    if (row) { sc.remove(row); row = null; }
    if (!on) return;
    row = new THREE.Group();
    for (let k = 0; k < HEADWEAR_COUNT; k++) {
      const h = makeHeadwear(k);
      h.position.set((k - (HEADWEAR_COUNT - 1) / 2) * dx, y, z);
      row.add(h);
    }
    sc.add(row); api.row = row;
    return row.children.map((h) => `${h.userData.kind}: tris ${h.userData.tris} h ${h.userData.height.toFixed(3)} r ${h.userData.radius}`).join(' | ');
  };
  api.spin = (a) => { if (row) for (const h of row.children) h.rotation.y = a; engine.frame(0); };
  api.candle = (m) => { G.uCandleCol.value[5].copy(lin(0xffb070, m)); engine.frame(0); };
  api.bright = (m) => { G.uOrbCol.value[0].copy(lin(0xffe2b0, m)); engine.frame(0); };

  if (!q.get('nk')) {
    const { buildKing } = await import('../../js/king.js');
    const king = await buildKing(engine);
    king.lookTarget.set(0, 1.3, 0);
    engine.add((dt, t) => king.update(dt, t));
    api.king = king;
    api.stolen = [];
    api.steal = () => {
      const c = king.steal();
      if (c) { // fly it to a shelf on the left so that re-parenting can be checked
        const n = api.stolen.length; api.stolen.push(c);
        c.position.set(-2.4 + n * 0.3, 0.9, -1.5); c.rotation.set(0, 0, 0); c.scale.setScalar(0.6);
      }
      return king.state;
    };
    // camera presets relative to the king
    const kw = new THREE.Vector3(kp[0], 0, kp[2]);
    const fwd = new THREE.Vector3(0 - kp[0], 0, 0.8 - kp[2]).normalize();
    const right = new THREE.Vector3(fwd.z, 0, -fwd.x); // king's left (+X local)
    api.kcam = (dist = 2.2, h = 1.6, side = 0, ty = 1.45, fov = 30, up = 0) => {
      const p = kw.clone().addScaledVector(fwd, dist).addScaledVector(right, side); p.y = h;
      P.cam(p.x, p.y, p.z, kw.x, ty, kw.z, fov);
      void up;
    };
    api.fcam = (dist = 0.95, side = 0, h = 1.78, fov = 26) => { // face close-up
      const head = new THREE.Vector3(); king.getHeadTopWorld(head);
      const p = head.clone().addScaledVector(fwd, dist).addScaledVector(right, side); p.y = h;
      P.cam(p.x, p.y, p.z, head.x, head.y - 0.2, head.z, fov);
    };
    api.main = () => P.cam(0, 1.7, 8.6, 0, 1.9, -1, 36);
    api.info = () => {
      const v = new THREE.Vector3(), w = new THREE.Vector3();
      king.getCrownWorld(v); king.getHeadTopWorld(w);
      return { crown: v.toArray().map((x) => +x.toFixed(3)), headTop: w.toArray().map((x) => +x.toFixed(3)), state: king.state, hasCrown: king.hasCrown, kind: king.crownKind, tris: king.tris };
    };
  }
  return api;
}

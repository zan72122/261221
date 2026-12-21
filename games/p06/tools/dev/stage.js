// Dev scene for the stage module: stand-in dancer + king, orb glow, camera presets, stats.
import { THREE, G, makeMat, makeGlow, mk, lin } from '../../js/core.js';
import { LAYOUT, polar } from '../../js/layout.js';
import { buildStage } from '../../js/stage.js';

export async function build(engine, P) {
  const q = new URLSearchParams(location.search);
  const sc = engine.scene;
  const stage = await buildStage(engine);
  engine.add((dt, t) => stage.update(dt, t));

  // stand-in princess: capsule body + head + tutu disc + raised arm (1.65 m)
  const standMat = makeMat({ surface: `s.albedo = vec3(0.95, 0.62, 0.7); s.rough = 0.5;`, shq: 1 });
  const dancer = new THREE.Group();
  if (q.get('nodancer') === null) {
    const body = mk(new THREE.CapsuleGeometry(0.13, 0.95, 8, 20), standMat, { moon: true }); body.position.y = 0.95; dancer.add(body);
    const head = mk(new THREE.SphereGeometry(0.115, 24, 16), standMat, { moon: true }); head.position.y = 1.54; dancer.add(head);
    const tutu = mk(new THREE.CylinderGeometry(0.46, 0.5, 0.03, 40), standMat, { moon: true }); tutu.position.y = 0.98; dancer.add(tutu);
    const arm = mk(new THREE.CapsuleGeometry(0.035, 0.55, 6, 12), standMat, { moon: true }); arm.position.set(0.36, 1.48, 0); arm.rotation.z = -1.05; dancer.add(arm);
    const arm2 = mk(new THREE.CapsuleGeometry(0.035, 0.55, 6, 12), standMat, { moon: true }); arm2.position.set(-0.3, 1.2, 0); arm2.rotation.z = 1.9; dancer.add(arm2);
  }
  sc.add(dancer);
  // stand-in king blob on a dais
  const king = new THREE.Group();
  if (q.get('noking') === null) {
    const kMat = makeMat({ surface: `s.albedo = vec3(0.55, 0.12, 0.14); s.rough = 0.6;`, shq: 1 });
    const gMat = makeMat({ surface: `s.albedo = vec3(1.0, 0.72, 0.25); s.metal = 1.0; s.rough = 0.25;`, shq: 1 });
    const dais = mk(new THREE.CylinderGeometry(1.15, 1.25, LAYOUT.daisH, 40), kMat); dais.position.y = LAYOUT.daisH / 2; king.add(dais);
    const back = mk(new THREE.BoxGeometry(0.9, 2.0, 0.14), kMat); back.position.set(0, LAYOUT.daisH + 1.0, -0.45); king.add(back);
    const bod = mk(new THREE.CapsuleGeometry(0.3, 0.5, 8, 20), kMat); bod.position.set(0, LAYOUT.daisH + 0.85, 0); king.add(bod);
    const hd = mk(new THREE.SphereGeometry(0.17, 20, 14), standMat); hd.position.set(0, LAYOUT.daisH + 1.52, 0.02); king.add(hd);
    const cr = mk(new THREE.CylinderGeometry(0.15, 0.13, 0.14, 12, 1, true), gMat); cr.position.set(0, LAYOUT.daisH + 1.74, 0.02); king.add(cr);
    const kp = polar(LAYOUT.kingAngle, LAYOUT.kingRadius);
    king.position.set(kp[0], 0, kp[2]); king.rotation.y = Math.atan2(-kp[0], -kp[2]);
  }
  sc.add(king);

  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 24, 16), makeGlow({ surface: `col = vec3(9.0, 6.6, 3.4);` }));
  sc.add(orb);
  G.uOrbPos.value[0].set(-1.0, 1.0, 1.7);
  G.uOrbCol.value[0].copy(lin(0xffe2b0, 9));
  engine.add((dt, t) => { orb.position.copy(G.uOrbPos.value[0]); dancer.rotation.y = Math.sin(t * 0.6) * 0.5; });

  // a few stand-in loot spheres
  const lootMat = makeMat({ surface: `s.albedo = vec3(1.0, 0.72, 0.25); s.metal = 1.0; s.rough = 0.22;`, shq: 1 });
  const loot = (n) => { for (let i = 0; i < Math.min(n, stage.cabinet.slots.length); i++) { const s = stage.cabinet.slots[i]; if (s.children.length) continue; const m = mk(new THREE.SphereGeometry(0.1, 20, 14), lootMat); m.position.y = 0.1; s.add(m); } engine.frame(0); };

  const views = {
    main: [0, 1.7, 8.6, 0, 1.9, -1, 36],
    close: [0, 1.45, 3.2, 0, 1.4, 0, 36],
    low: [0, 0.55, 8.6, 0, 5.2, -1, 46],
    dome: [0, 1.0, 5.0, 0, 9.0, -2.5, 50],
    col: [1.9, 1.9, 0.3, 3.2, 2.6, -4.2, 36],
    colcap: [1.6, 3.6, -1.0, 2.5, 4.9, -4.4, 30],
    win: [-0.6, 1.7, 2.6, -4.3, 2.6, -3.2, 36],
    cab: [-1.2, 1.5, 0.4, -2.62, 1.35, -3.85, 36],
    king: [1.0, 1.6, 1.0, 2.2, 1.7, -3.9, 36],
    wide: [0, 2.4, 15.5, 0, 3.4, -1, 46],
    floor: [0, 3.4, 4.6, 0, 0, -0.4, 40],
    top: [0, 16, 0.2, 0, 0, -0.5, 50],
    niche: [0, 2.2, 1.6, 0, 2.9, -5, 36],
  };
  const stats = () => {
    let tris = 0, calls = 0; const rows = [];
    stage.group.traverse((o) => { if (o.isMesh && o.visible) { const g = o.geometry; let n = (g.index ? g.index.count : g.attributes.position.count) / 3; if (o.isInstancedMesh) n *= o.count; tris += n; calls++; rows.push(`${o.name || o.material.name}:${Math.round(n)}`); } });
    return { tris: Math.round(tris), calls, rows: rows.join(' ') };
  };
  return {
    stage, dancer, king,
    view: (name) => P.cam(...views[name]),
    loot, stats,
    reveal: (v, glow, now = true) => { stage.cabinet.setReveal(v); if (glow !== undefined) stage.cabinet.setGlow(glow); if (now) engine.advance(3); else engine.frame(0); },
    exposure: (e) => { engine.post.exposure = e; engine.frame(0); },
  };
}

// Stand-in scene to validate the core lighting / shadow pipeline.
import { THREE, G, makeMat, makeGlow, mk, lin } from '../../js/core.js';
import { LAYOUT } from '../../js/layout.js';
export async function build(engine) {
  const sc = engine.scene;
  const wallMat = makeMat({ surface: `s.albedo = vec3(0.62, 0.56, 0.5) * (0.9 + 0.2 * fbm3(vWP * 3.0)); s.rough = 0.85;`, side: THREE.DoubleSide });
  const floorMat = makeMat({ surface: `vec2 q = vWP.xz * 2.0; float c = mod(floor(q.x) + floor(q.y), 2.0); s.albedo = mix(vec3(0.25, 0.14, 0.08), vec3(0.42, 0.26, 0.14), c); s.rough = 0.25;` });
  const wall = mk(new THREE.CylinderGeometry(LAYOUT.apseR, LAYOUT.apseR, 8, 96, 1, true, Math.PI - LAYOUT.apseHalfAngle, LAYOUT.apseHalfAngle * 2), wallMat, { orb: false });
  wall.position.set(0, 4, LAYOUT.apseZ); sc.add(wall);
  const floor = mk(new THREE.PlaneGeometry(16, 14), floorMat, { orb: false }); floor.rotation.x = -Math.PI / 2; sc.add(floor);
  const colMat = makeMat({ surface: `s.albedo = vec3(0.8, 0.76, 0.7); s.rough = 0.5;` });
  for (const a of LAYOUT.columnAngles) {
    const c = mk(new THREE.CylinderGeometry(0.27, 0.27, 5.6, 32), colMat);
    c.position.set(Math.sin(a) * (LAYOUT.apseR - 0.3), 2.8, LAYOUT.apseZ - Math.cos(a) * (LAYOUT.apseR - 0.3)); sc.add(c);
  }
  // stand-in "princess": torus knot + sphere + tulle disc + lace ring
  const body = mk(new THREE.TorusKnotGeometry(0.32, 0.09, 200, 24), makeMat({ surface: `s.albedo = vec3(0.9, 0.5, 0.6); s.rough = 0.4;`, shq: 1 }), { moon: true });
  body.position.set(0, 1.1, 0); sc.add(body);
  const gold = mk(new THREE.SphereGeometry(0.18, 48, 32), makeMat({ surface: `s.albedo = vec3(1.0, 0.72, 0.25); s.metal = 1.0; s.rough = 0.22;`, shq: 1 }));
  gold.position.set(2.5, 2.0, -3.4); sc.add(gold);
  const tulle = mk(new THREE.RingGeometry(0.15, 0.6, 96, 8), makeMat({
    side: THREE.DoubleSide, cast: 'trans', alphaToCoverage: true, shq: 1,
    surface: `s.albedo = vec3(1.0, 0.75, 0.85); s.rough = 0.8; s.trans = s.albedo * 0.6; s.alpha = 0.55; s.wrap = 0.5;`,
    transmit: `T = vec3(0.75, 0.6, 0.66);`,
  }));
  tulle.rotation.x = -Math.PI / 2 + 0.35; tulle.position.set(0, 1.0, 0); sc.add(tulle);
  const lace = mk(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 96, 1, true), makeMat({
    side: THREE.DoubleSide, shq: 1,
    fragPars: `float laceA(vec2 uv){ vec2 g = fract(uv * vec2(40.0, 3.0)) - 0.5; return step(0.3, length(g)); }`,
    surface: `if (laceA(vUv) < 0.5) discard; s.albedo = vec3(0.95);`,
    depthTest: `if (laceA(vUv) < 0.5) discard;`,
  }));
  lace.position.set(0, 1.6, 0); sc.add(lace);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 16), makeGlow({ surface: `col = vec3(8.0, 6.0, 3.0);` }));
  sc.add(orb);
  G.uOrbPos.value[0].set(-1.0, 1.05, 1.9);
  G.uOrbCol.value[0].copy(lin(0xffe2b0, 9));
  G.uMoonCol.value.copy(lin(0x9db8ff, 1.2));
  G.uMoonWinC.value.set(-4.6, 3.6, -3.0); G.uMoonWinN.value.set(0.8, 0, 0.6).normalize(); G.uMoonWinU.value.set(0.6, 0, -0.8).normalize();
  G.uMoonDir.value.set(-0.62, 0.62, -0.42).normalize();
  G.uCandlePos.value[0].set(4.2, 2.2, -2.5); G.uCandleCol.value[0].copy(lin(0xffa050, 2.5));
  engine.add((dt, t) => { orb.position.copy(G.uOrbPos.value[0]); body.rotation.y = t * 0.7; });
  return { split: (d) => {
    G.uOrbCount.value = 3; const p = G.uOrbPos.value[0];
    G.uOrbPos.value[1].set(p.x + d, p.y + d * 0.3, p.z); G.uOrbPos.value[2].set(p.x - d, p.y + d * 0.5, p.z);
    G.uOrbCol.value[0].copy(lin(0xffc070, 4)); G.uOrbCol.value[1].copy(lin(0xff70b0, 4)); G.uOrbCol.value[2].copy(lin(0x60c8ff, 4));
    engine.frame(0);
  } };
}

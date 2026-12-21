// 金の糸・糸巻き・糸くず
import * as THREE from '../lib/three.module.js';
import { rng } from './util.js';
const { sin, cos, PI, min, max, hypot } = Math;

export function createThread(G) {
  const group = new THREE.Group();
  const SEG = 96, SIDES = 7;
  // ---- 糸：毎フレーム作りなおす細い管 ----
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array((SEG + 1) * SIDES * 3), nor = new Float32Array((SEG + 1) * SIDES * 3), uv = new Float32Array((SEG + 1) * SIDES * 2);
  const idx = new Uint16Array(SEG * SIDES * 6);
  { let q = 0; for (let i = 0; i < SEG; i++) for (let j = 0; j < SIDES; j++) { const a = i * SIDES + j, b = i * SIDES + (j + 1) % SIDES, c = a + SIDES, d = b + SIDES; idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d; } }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.MeshStandardMaterial({ color: 0xffc64f, metalness: 1, roughness: 0.32, emissive: 0xff9a1a, emissiveIntensity: 0.55, envMapIntensity: 1.5 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTimeT = G.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTuv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTuv = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vTuv; uniform float uTimeT;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float tw = .5 + .5 * sin(vTuv.x * 6.2832 + vTuv.y * 900.);            // より糸
        diffuseColor.rgb *= .75 + .35 * tw;
        float run = pow(.5 + .5 * sin(vTuv.y * 60. - uTimeT * 9.), 12.);        // 糸を走る光
        totalEmissiveRadiance *= .6 + .5 * tw + run * 4.;`);
  };
  const tube = new THREE.Mesh(geo, mat); tube.frustumCulled = false; group.add(tube);
  const V = THREE.Vector3;
  const cr = (a, b, c, d, t) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  const tmpP = new V(), tmpT = new V(), tmpN = new V(), tmpB = new V(), prevN = new V(0, 1, 0);
  function setPath(pts, radius, camPos) {
    const n = pts.length; let q = 0, u = 0;
    let lastx = 0, lasty = 0, lastz = 0, len = 0;
    for (let i = 0; i <= SEG; i++) {
      const f = (i / SEG) * (n - 1), k = min(n - 2, Math.floor(f)), t = f - k;
      const a = pts[max(0, k - 1)], b = pts[k], c = pts[k + 1], d = pts[min(n - 1, k + 2)];
      const x = cr(a.x, b.x, c.x, d.x, t), y = cr(a.y, b.y, c.y, d.y, t), z = cr(a.z, b.z, c.z, d.z, t);
      const t2 = min(1, t + 0.02);
      tmpT.set(cr(a.x, b.x, c.x, d.x, t2) - x, cr(a.y, b.y, c.y, d.y, t2) - y, cr(a.z, b.z, c.z, d.z, t2) - z);
      if (tmpT.lengthSq() < 1e-12) tmpT.set(c.x - b.x, c.y - b.y, c.z - b.z);
      tmpT.normalize();
      tmpN.copy(prevN).addScaledVector(tmpT, -prevN.dot(tmpT)); if (tmpN.lengthSq() < 1e-8) tmpN.set(1, 0, 0); tmpN.normalize(); prevN.copy(tmpN);
      tmpB.crossVectors(tmpT, tmpN);
      if (i > 0) len += hypot(x - lastx, y - lasty, z - lastz);
      lastx = x; lasty = y; lastz = z;
      // 遠くでも見えるよう、カメラからの距離で少し太らせる
      const dist = camPos ? hypot(x - camPos.x, y - camPos.y, z - camPos.z) : 5;
      const r = radius * (0.55 + 0.09 * dist);
      for (let j = 0; j < SIDES; j++) {
        const an = (j / SIDES) * PI * 2, cs = cos(an), sn = sin(an);
        const nx = tmpN.x * cs + tmpB.x * sn, ny = tmpN.y * cs + tmpB.y * sn, nz = tmpN.z * cs + tmpB.z * sn;
        pos[q] = x + nx * r; pos[q + 1] = y + ny * r; pos[q + 2] = z + nz * r; nor[q] = nx; nor[q + 1] = ny; nor[q + 2] = nz;
        uv[u++] = j / SIDES; uv[u++] = len; q += 3;
      }
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true; geo.attributes.uv.needsUpdate = true;
  }

  // ---- 糸巻き ----
  const spool = new THREE.Group(); group.add(spool);
  const gold = new THREE.MeshStandardMaterial({ color: 0xffc04a, metalness: 1, roughness: 0.25, envMapIntensity: 1.6, emissive: 0x6a3a00, emissiveIntensity: 0.4 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xf6d9c0, roughness: 0.6 });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 24), wood); core.rotation.z = PI / 2; spool.add(core);
  const flGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.022, 48); flGeo.rotateZ(PI / 2);
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(flGeo, gold); f.position.x = s * 0.14; spool.add(f);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), gold); knob.position.x = s * 0.165; knob.scale.x = 0.6; spool.add(knob);
    // ハート形の飾り穴のかわりに小さな宝石
    for (let k = 0; k < 6; k++) { const a = k / 6 * PI * 2; const j = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), new THREE.MeshPhysicalMaterial({ color: 0xff6fb0, roughness: 0.1, clearcoat: 1, emissive: 0xff3f90, emissiveIntensity: 0.7 })); j.position.set(s * 0.153, 0.105 * cos(a), 0.105 * sin(a)); spool.add(j); }
  }
  // 巻かれた糸（溜まるほど太る）
  const woundGeo = new THREE.CylinderGeometry(1, 1, 0.25, 48, 24, true); woundGeo.rotateZ(PI / 2);
  { const p = woundGeo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); const bulge = 1 - 0.35 * Math.pow(Math.abs(x) / 0.125, 3); p.setY(i, p.getY(i) * bulge); p.setZ(i, p.getZ(i) * bulge); } woundGeo.computeVertexNormals(); }
  const woundMat = new THREE.MeshStandardMaterial({ color: 0xffc64f, metalness: 1, roughness: 0.36, emissive: 0xff9a1a, emissiveIntensity: 0.35, envMapIntensity: 1.4 });
  woundMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp0;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp0 = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp0;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float a = atan(vWp0.y, vWp0.z); float l = .5 + .5 * sin(vWp0.x * 420. + a * 3.); float l2 = .5 + .5 * sin(vWp0.x * 190. - a * 5. + 1.);
          diffuseColor.rgb *= .62 + .3 * l + .2 * l2; }`);
  };
  const wound = new THREE.Mesh(woundGeo, woundMat); spool.add(wound);
  const spin = new THREE.Group();   // 回る部分をまとめる
  while (spool.children.length) spin.add(spool.children[0]);
  spool.add(spin);

  // ---- 糸くず ----
  const NL = 220;
  const lintGeo = new THREE.TorusGeometry(0.03, 0.0045, 5, 12, 4.4);
  const lintMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  const lint = new THREE.InstancedMesh(lintGeo, lintMat, NL); lint.frustumCulled = false; lint.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(lint);
  const L = []; const R = rng(99);
  const cols = [0xf1e3cf, 0xe6c7a4, 0xdcb2ae, 0xc6b8da, 0xffc04a, 0xffc04a].map(c => new THREE.Color(c));
  for (let i = 0; i < NL; i++) { L.push({ life: 0, p: new V(), v: new V(), r: new V(R() * 6, R() * 6, R() * 6), w: new V(R() - .5, R() - .5, R() - .5).multiplyScalar(8), s: 1 }); lint.setColorAt(i, cols[i % cols.length]); }
  lint.instanceColor.needsUpdate = true;
  let li = 0; const dummy = new THREE.Object3D();
  function emit(p, n = 1, spread = 0.3, up = 0.6) {
    for (let k = 0; k < n; k++) {
      const q = L[li]; li = (li + 1) % NL;
      q.life = 1.6 + R() * 1.6; q.p.copy(p); q.s = 0.7 + R() * 1.1;
      q.v.set((R() - .5) * spread * 2, R() * up, (R() - .2) * spread * 2 + 0.3);
    }
  }
  function updateLint(dt) {
    for (let i = 0; i < NL; i++) {
      const q = L[i];
      if (q.life > 0) {
        q.life -= dt; q.v.y -= 2.2 * dt; q.v.multiplyScalar(1 - 1.6 * dt);
        q.v.x += sin(q.p.y * 3 + i) * 0.6 * dt; q.p.addScaledVector(q.v, dt);
        q.r.addScaledVector(q.w, dt);
        dummy.position.copy(q.p); dummy.rotation.set(q.r.x, q.r.y, q.r.z); dummy.scale.setScalar(q.s * min(1, q.life * 1.5));
      } else dummy.scale.setScalar(0);
      dummy.updateMatrix(); lint.setMatrixAt(i, dummy.matrix);
    }
    lint.instanceMatrix.needsUpdate = true;
  }

  const T = { group, spool, spin, wound, tube, setPath, emit, amount: 0, radius: 0.012 };
  T.update = (dt, t) => {
    const r = 0.045 + 0.1 * (1 - Math.exp(-T.amount * 0.16));
    wound.scale.set(1, r, r);
    updateLint(dt);
  };
  return T;
}

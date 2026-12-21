// Bake princess body parts.   node bake_body.mjs [--fast]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshSDF, sdfAO, sdfThickness, Pack, clamp, mix, sstep, buildTubes } from './sdflib.mjs';
import { skinColor } from './sculpt_head.mjs';
import { RIG, sdTorso, sdSkin, sdBodice, sdArm, sdPuff, sdLegs, sdShoes, sdTiara, tiaraGems, neckY, basqueY } from './sculpt_body.mjs';

const fast = process.argv.includes('--fast');
const F = fast ? 1.7 : 1;
const here = path.dirname(fileURLToPath(import.meta.url));
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const pack = new Pack();

function bakeSkin(mesh, sdf, tint) {
  const nv = mesh.position.length / 3;
  const color = new Float32Array(nv * 4), aux = new Float32Array(nv * 4), o = {};
  for (let v = 0; v < nv; v++) {
    const x = mesh.position[v * 3], y = mesh.position[v * 3 + 1], z = mesh.position[v * 3 + 2];
    const nx = mesh.normal[v * 3], ny = mesh.normal[v * 3 + 1], nz = mesh.normal[v * 3 + 2];
    if (tint) tint(x, y, z, o); else skinColor(x, y, z, nx, ny, nz, o);
    const ao = sdfAO(sdf, x, y, z, nx, ny, nz, 1.0);
    const th = sdfThickness(sdf, x, y, z, nx, ny, nz, 2.4);
    color[v * 4] = o.r; color[v * 4 + 1] = o.g; color[v * 4 + 2] = o.b; color[v * 4 + 3] = clamp(0.3 + 0.7 * ao, 0, 1);
    aux[v * 4] = o.gloss; aux[v * 4 + 1] = th; aux[v * 4 + 2] = 0; aux[v * 4 + 3] = 0;
  }
  mesh.color = color; mesh.aux = aux;
}
function bakeAO(mesh, sdf, scale = 1) {
  const nv = mesh.position.length / 3;
  const color = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v++) {
    const ao = sdfAO(sdf, mesh.position[v * 3], mesh.position[v * 3 + 1], mesh.position[v * 3 + 2], mesh.normal[v * 3], mesh.normal[v * 3 + 1], mesh.normal[v * 3 + 2], scale);
    color[v * 4] = 1; color[v * 4 + 1] = 1; color[v * 4 + 2] = 1; color[v * 4 + 3] = clamp(0.3 + 0.7 * ao, 0, 1);
  }
  mesh.color = color;
}

// ---- bust (neck / shoulders / upper chest skin)
const bust = meshSDF(sdSkin, { min: [-16, -38, -11], max: [16, -13.2, 10], h: 0.3 * F, project: 3, keep: (x, y, z) => y < -13.7 && y > -37 });
bakeSkin(bust, sdSkin);
pack.add('bust', bust); log('bust', bust.position.length / 3);

// ---- bodice
const bodice = meshSDF(sdBodice, { min: [-15, -55, -12], max: [15, -16, 11], h: 0.3 * F, project: 3 });
bakeAO(bodice, sdBodice, 0.8);
pack.add('bodice', bodice); log('bodice', bodice.position.length / 3);

// ---- arm (left). skin weights: 0 upper, 1 fore, 2 hand
const SKINA = [0.985, 0.845, 0.765];
const arm = meshSDF(sdArm, { min: [-6.5, -58, -5.5], max: [6.5, 2.6, 7], h: 0.24 * F, focus: [{ c: [-0.8, -47.5, 0.8], s: 5.5, a: 0.55 }], project: 3 });
bakeSkin(arm, sdArm, (x, y, z, o) => {
  // warm knuckles / fingertips / elbow
  const tip = sstep(-48.5, -52, y) * 0.3 + 0.16 * Math.exp(-((y + 20.8) ** 2) / 6) * sstep(0, -1.5, z);
  o.r = mix(SKINA[0], 0.97, tip); o.g = mix(SKINA[1], 0.62, tip); o.b = mix(SKINA[2], 0.58, tip); o.gloss = 0.25;
});
{
  const nv = arm.position.length / 3;
  const si = new Uint8Array(nv * 4), sw = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v++) {
    const y = arm.position[v * 3 + 1];
    const e = sstep(RIG.elbowY + 3.2, RIG.elbowY - 3.2, y);      // 0 upper -> 1 fore
    const w = sstep(RIG.wristY + 1.6, RIG.wristY - 1.8, y);      // 0 fore -> 1 hand
    if (w > 0) { si[v * 4] = 1; si[v * 4 + 1] = 2; sw[v * 4] = 1 - w; sw[v * 4 + 1] = w; }
    else { si[v * 4] = 0; si[v * 4 + 1] = 1; sw[v * 4] = 1 - e; sw[v * 4 + 1] = e; }
  }
  arm.skinIndex = si; arm.skinWeight = sw;
}
pack.add('arm', arm); log('arm', arm.position.length / 3);

// ---- puff sleeve
const puff = meshSDF(sdPuff, { min: [-6.5, -10.5, -7.5], max: [8, 4, 7.5], h: 0.22 * F, project: 3 });
bakeAO(puff, sdPuff, 0.6);
pack.add('puff', puff); log('puff', puff.position.length / 3);

// ---- legs / shoes
const legs = meshSDF(sdLegs, { min: [-13, -141, -12], max: [13, -44, 8], h: 0.42 * F, project: 3, keep: (x, y, z) => y < -47 });
bakeAO(legs, sdLegs, 1.0);
pack.add('legs', legs); log('legs', legs.position.length / 3);
const shoes = meshSDF(sdShoes, { min: [-8.5, -141.6, -7], max: [8.5, -133, 9.5], h: 0.2 * F, project: 3 });
bakeAO(shoes, sdShoes, 0.5);
pack.add('shoes', shoes); log('shoes', shoes.position.length / 3);

// ---- tiara
const tiara = meshSDF(sdTiara, { min: [-8, 5.5, -3.5], max: [8, 14.5, 8.5], h: 0.085 * F, project: 3 });
bakeAO(tiara, sdTiara, 0.25);
pack.add('tiara', tiara); log('tiara', tiara.position.length / 3);
pack.extra.gems = tiaraGems();

// ---- trims (gold piping on the neckline and the basque waist)
const sdB = (x, y, z) => sdTorso(x, y, z) - 0.42;
function solveZ(x, y, z0, dir) {
  // march from z0 along dir until inside; refine
  let z = z0, prev = sdB(x, y, z);
  if (prev < 0) return null;
  for (let i = 0; i < 200; i++) {
    const zn = z + dir * 0.15;
    const d = sdB(x, y, zn);
    if (d < 0) { const t = prev / (prev - d); return z + dir * 0.15 * t; }
    z = zn; prev = d;
  }
  return null;
}
const GOLD = [1.0, 0.78, 0.36];
const trims = [];
{
  const front = [], back = [];
  for (let i = 0; i <= 120; i++) {
    const x = mix(-10.2, 10.2, i / 120), y = neckY(Math.abs(x)) + 0.1;
    const zf = solveZ(x, y, 16, -1), zb = solveZ(x, y, -18, 1);
    if (zf !== null && zb !== null && zf - zb > 0.6) { front.push([x, y, zf + 0.1, 0.34]); back.push([x, y, zb - 0.1, 0.34]); }
  }
  const loop = front.concat(back.reverse()); loop.push(loop[0].slice());
  trims.push({ pts: loop, anchor: [0, 0, 0], color: GOLD, up: [0, 1, 0.01] });
  pack.extra.brooch = front[Math.floor(front.length / 2)].slice(0, 3);
}
{
  const loop = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2, sx = Math.sin(a), cz = Math.cos(a);
    let r = 12, y = -50;
    for (let it = 0; it < 4; it++) {
      const x = sx * r, z = cz * r - 1.7;
      y = basqueY(x, z) - 0.15;
      // march inward along the radial direction
      let rr = 16, prev = sdB(sx * rr, y, cz * rr - 1.7);
      for (let k = 0; k < 200; k++) { const rn = rr - 0.12; const d = sdB(sx * rn, y, cz * rn - 1.7); if (d < 0) { rr = rr - 0.12 * (prev / (prev - d)); break; } rr = rn; prev = d; }
      r = rr;
    }
    loop.push([sx * (r + 0.12), y, cz * (r + 0.12) - 1.7, 0.36]);
  }
  trims.push({ pts: loop, anchor: [0, 0, 0], color: GOLD, up: [0, 1, 0.01] });
}
const trim = buildTubes(trims, 8); delete trim._anchor;
pack.add('trim', trim); log('trim', trim.position.length / 3);

pack.extra.rig = RIG;
const out = path.join(here, '..', 'assets', 'body.bin');
log('wrote', out, (pack.write(out) / 1e6).toFixed(2), 'MB');

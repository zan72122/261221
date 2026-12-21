// Scene assembly, input, the princess's own restless healing, forest spread, light and camera.
import * as THREE from 'three';
import { U, NPULSE, PULSE_RMAX, PULSE_SPEED, allocClock, clockData, clockCount, flushClocks } from './shared.js';
import { buildHall, HALL } from './hall.js';
import { buildFurniture, TABLE } from './furniture.js';
import { buildFloor } from './floor.js';
import { Flora, PLANTS } from './flora.js';
import { buildTree } from './tree.js';
import { buildPetals, buildMotes, buildButterflies } from './fx.js';
import { makeRng, clamp, smoothstep, lerp, vnoise } from './util.js';

const V3 = THREE.Vector3;
const PRINCESS_POS = new V3(-0.42, 0, 2.3);
const CAM = {
  work: { p: new V3(0.16, 1.3, 5.05), q: new V3(0.1, 0.86, 2.2), fov: 34 },
  table: { p: new V3(0.5, 1.42, 5.5), q: new V3(0.05, 0.9, 0.0), fov: 38 },
  tree: { p: new V3(0.36, 1.1, 5.8), q: new V3(0.0, 2.75, -3.5), fov: 42 },
};

async function loadPrincess(qs) {
  if (qs.has('noprincess')) return null;
  try { const m = await import('./princess/princess.js'); return await m.createPrincess({}); }
  catch (e) { console.warn('princess unavailable: ' + (e && e.message)); return null; }
}

export async function createGame({ renderer, scene, camera, canvas, post, qs }) {
  const hall = buildHall(scene, renderer);
  const furn = buildFurniture(scene, HALL);
  const flora = new Flora();
  const rng = makeRng(2026);
  for (const o of furn.chairs) {
    const z = o.center.z, cls = o.hero || z > -7 ? 0 : z > -13 ? 1 : 2;
    o.rate = o.hero ? 0.05 : 0.032;
    for (const s of o.sites) {
      if (cls && rng() > (s.kind === 'root' ? [1, 0.5, 0.3][cls] : [1, 0.55, 0.3][cls])) continue;
      s.clk = allocClock();
      s.gate = s.kind === 'root' ? rng.range(1.45, 1.9) : s.kind === 'twig' ? rng.range(1.7, 2.4) : rng.range(2.0, 2.6);
      if (s.kind === 'root') flora.root(s, o.spec, rng, s.clk); else flora.twig(s, o.spec, rng, s.clk, s.kind === 'shoot' ? 0.55 : 1, cls ? 1.7 : 1);
    }
  }
  const tree = buildTree(scene, flora, furn);
  const floor = buildFloor(scene, flora);
  flora.build(scene);
  const petals = buildPetals(scene, flora);
  const motes = buildMotes(scene);
  const butterflies = buildButterflies(scene, [
    // (their loops keep clear of the space between the camera and her face)
    { x: 0.95, y: 1.35, z: 2.0, r: 0.55 }, { x: 0.9, y: 1.9, z: 0.6, r: 1.0 }, { x: 1.5, y: 1.5, z: 1.1, r: 0.8 }, { x: -1.6, y: 1.4, z: 0.8, r: 0.8 },
    { x: 0.0, y: 1.6, z: -2.5, r: 1.3 }, { x: 0.9, y: 2.1, z: 0.2, r: 1.6 }, { x: -1.0, y: 2.3, z: -1.0, r: 1.8 }, { x: 1.7, y: 1.2, z: 2.7, r: 0.55 },
    { x: 1.8, y: 1.9, z: -3.5, r: 1.5 }, { x: -1.9, y: 1.8, z: -4.5, r: 1.5 }, { x: 0.0, y: 3.0, z: -5.0, r: 2.2 }, { x: 0.3, y: 2.6, z: 1.0, r: 2.0 },
  ]);
  const princess = await loadPrincess(qs);
  if (princess) { scene.add(princess.root); princess.root.position.copy(PRINCESS_POS); princess.root.rotation.y = 0.2; }
  const heroes = furn.chairs.filter((o) => o.hero);
  // her key light: the hall's own fill light is moved in front of her face so the skin never sits in murk
  hall.fill.intensity = 3.6; hall.fill.distance = 6; hall.fill.color.setRGB(1.0, 0.93, 0.84);

  renderer.shadowMap.autoUpdate = false;
  let t = 0, frame = 0, shadowEvery = 2;

  // ------------------------------------------------------------------ gold pulses
  const pulses = []; let pulseSlot = 0;
  function emitPulse(pt, gain = 0.14) {
    const slot = pulseSlot++ % NPULSE;
    U.uPulse.value[slot].set(pt.x, pt.y, pt.z, t);
    pulses.push({ x: pt.x, y: pt.y, z: pt.z, t0: t, tPrev: t, gain });
  }
  const hand = new V3(), head = new V3(), tmp = new V3(), tmp2 = new V3();
  const handPos = () => { if (princess) princess.getHandPos(hand); else hand.set(PRINCESS_POS.x + 0.25, 1.0, PRINCESS_POS.z + 0.2); return hand; };
  const headPos = () => { if (princess) princess.getHeadPos(head); else head.set(PRINCESS_POS.x, 1.4, PRINCESS_POS.z); return head; };
  // where her attention and her hand go
  const focus = { p: new V3(), until: -1, reachUntil: -1 };
  function attend(pt, hold = 1.6) {
    focus.p.copy(pt); focus.until = t + hold; focus.reachUntil = t + Math.min(hold, 0.9);
  }
  function castTo(pt, n = 2) { motes.emit(handPos(), pt, t, n); }

  // ------------------------------------------------------------------ input
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  const mkHit = () => ({ point: new V3(), normal: new V3(), t: 0, obj: null });
  const hitA = mkHit(), hitB = mkHit();
  const pointers = new Map();
  const crownC = new V3(0, 5.5, -5.5), crownR = new V3(5.6, 2.3, 8.2);
  const crownObj = { kind: 'crown' }, trunkObj = { kind: 'trunk' }, princessObj = { kind: 'princess' };
  function pick(cx, cy, out) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    let best = null;
    const a = furn.raycast(ray.ray, hitA); if (a) best = a;
    const b = floor.raycast(ray.ray, hitB); if (b && (!best || b.t < best.t)) best = b;
    if (princess && princess.pick) { const ph = princess.pick(ray); if (ph && (!best || (ph.distance ?? 0) < best.t)) { out.point.copy(ph.point ?? headPos()); out.normal.set(0, 0, 1); out.obj = princessObj; out.t = ph.distance ?? 0; return out; } }
    const ck = tree.clock();
    if (ck > 6) { // the standing trunk
      const o = ray.ray.origin, d = ray.ray.direction; const ox = o.x - 0.05, oz = o.z - TABLE.trunkZ; const A = d.x * d.x + d.z * d.z, B = 2 * (ox * d.x + oz * d.z), C = ox * ox + oz * oz - 0.3;
      const D = B * B - 4 * A * C; if (D > 0) { const tt = (-B - Math.sqrt(D)) / (2 * A); const y = o.y + d.y * tt; if (tt > 0 && y > 0.9 && y < 3.6 && (!best || tt < best.t)) { out.point.copy(o).addScaledVector(d, tt); out.normal.set(out.point.x - 0.05, 0, out.point.z - TABLE.trunkZ).normalize(); out.obj = trunkObj; out.t = tt; return out; } }
    }
    if (ck > 24 && (!best || best.obj.kind === 'floor' && best.point.z < -3 || best.t > 14)) { // up in the blossom
      const o = tmp.copy(ray.ray.origin).sub(crownC).divide(crownR), d = tmp2.copy(ray.ray.direction).divide(crownR);
      const A = d.dot(d), B = 2 * o.dot(d), C = o.dot(o) - 1, D = B * B - 4 * A * C;
      if (D > 0) { const tt = (-B - Math.sqrt(D)) / (2 * A) + 0.6; if (tt > 0 && ray.ray.direction.y > 0.05) { out.point.copy(ray.ray.origin).addScaledVector(ray.ray.direction, tt); out.normal.set(0, -1, 0); out.obj = crownObj; out.t = tt; return out; } }
    }
    if (!best) return null;
    out.point.copy(best.point); out.normal.copy(best.normal); out.obj = best.obj; out.t = best.t;
    return out;
  }
  const freeRng = makeRng(7);
  const wildCol = (r) => { const c = new THREE.Color().setHSL(r.pick([0.14, 0.75, 0.6, 0.93, 0.0, 0.08]), 0.85, 0.68); return [c.r, c.g, c.b]; };
  let hairFlowers = 0, lastGiggle = -10;
  function touchAt(P, first) {
    const h = pick(P.x, P.y, P.hit); if (!h) return;
    const o = h.obj;
    game.lastTouch = t; game.touchPoint.copy(h.point); game.touchKind = o.kind;
    if (o.kind === 'princess') {
      if (first && t - lastGiggle > 1.2) { lastGiggle = t; princess.react('giggle'); if (hairFlowers < 40) { princess.addHairFlower(new THREE.Color().setHSL(freeRng.pick([0.94, 0.14, 0.75, 0.0, 0.58]), 0.8, 0.72).getHex()); hairFlowers++; } motes.emit(h.point, tmp.copy(h.point).add(tmp2.set(0, 0.35, 0)), t, 10); }
      return;
    }
    const moved = P.last ? h.point.distanceTo(P.last) : 1;
    if (!(first || moved > 0.09 || t - P.lastT > 0.13)) return;
    P.last = (P.last || new V3()).copy(h.point); P.lastT = t;
    attend(h.point); castTo(h.point, first ? 5 : 2);
    if (o.kind === 'crown') { petals.puff(h.point, first ? 26 : 7, t); return; }
    emitPulse(h.point, first ? 0.22 : 0.14);
    if (o.kind === 'trunk') { if (first) petals.shed(40, t, wind); return; }
    if (o.kind === 'table') tree.touch(h.point.z);
    // living wood answers the finger at once: little leaves and flowers where it passes
    const lf = o.kind === 'floor' ? floor.lifeAt(h.point.x, h.point.z) : furn.lifeAt(o, h.point);
    if (lf > 1.25 && freeRng() < 0.75) {
      if (o.kind === 'floor') flora.spawnFree(freeRng() < 0.45 ? 'grass' : 'flower', h.point, h.normal, freeRng, wildCol, t);
      else { const S = PLANTS[o.spec] || PLANTS[0]; const fl = (S.flower || S.raceme) && freeRng() < 0.6;
        flora.spawnFree(fl ? 'flower' : 'leaf', h.point, h.normal, freeRng, fl ? (S.flower || S.raceme).col : S.leaf.col, t); }
    }
  }
  const newPointer = (x, y) => ({ x, y, hit: mkHit(), last: null, lastT: -1, fresh: true });
  const onDown = (e) => { e.preventDefault(); pointers.set(e.pointerId, newPointer(e.clientX, e.clientY)); try { canvas.setPointerCapture(e.pointerId); } catch {} };
  const onMove = (e) => { const P = pointers.get(e.pointerId); if (P) { P.x = e.clientX; P.y = e.clientY; } };
  const onUp = (e) => { pointers.delete(e.pointerId); };
  canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onUp); canvas.addEventListener('lostpointercapture', onUp);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const ev of ['touchstart', 'touchmove', 'gesturestart', 'dblclick']) canvas.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

  // ------------------------------------------------------------------ the princess heals on her own, too
  const demo = { path: null, s: 0, seg: 0, kind: '', obj: null, lastEmit: 0 };
  let nextAuto = 4.4, tableDone = false, autoCount = 0;
  const demoRng = makeRng(404);
  function chairPath(o) {
    // a wandering stroke over the chair's surface: greedy nearest-neighbour walk through a sparse sample of its vertices
    const pts = []; const step = Math.max(1, Math.floor((o.v1 - o.v0) / 90));
    for (let v = o.v0 + demoRng.int(step); v < o.v1; v += step) pts.push(new V3(furn.pos[v * 3], furn.pos[v * 3 + 1], furn.pos[v * 3 + 2]));
    let cur = 0, by = -1; pts.forEach((p, i) => { if (p.y > by) { by = p.y; cur = i; } });
    const out = [pts[cur]]; const used = new Set([cur]);
    while (out.length < Math.min(46, pts.length)) {
      let bi = -1, bd = 1e9; for (let i = 0; i < pts.length; i++) { if (used.has(i)) continue; const d = pts[i].distanceToSquared(out[out.length - 1]); if (d < bd) { bd = d; bi = i; } }
      if (bi < 0) break; used.add(bi); out.push(pts[bi]);
    }
    return out;
  }
  function startDemo(kind, obj) {
    demo.kind = kind; demo.obj = obj; demo.s = 0; demo.seg = 0; demo.lastEmit = -1;
    if (kind === 'table') { demo.path = []; for (let i = 0; i <= 16; i++) demo.path.push(new V3(Math.sin(i * 1.3) * 0.45, TABLE.top + 0.005, TABLE.z1 - 0.15 - i * 0.2)); }
    else if (kind === 'floor') { const a = demoRng() * 6.28, c = new V3(PRINCESS_POS.x + demoRng.range(0.5, 1.5) * demoRng.sign() + 0.3, 0, PRINCESS_POS.z + demoRng.range(0.2, 1.1)); demo.path = []; for (let i = 0; i <= 14; i++) demo.path.push(new V3(c.x + Math.cos(a + i * 0.5) * (0.15 + i * 0.03), 0, c.z + Math.sin(a + i * 0.5) * (0.15 + i * 0.03))); }
    else demo.path = chairPath(obj);
    if (princess) princess.react(kind === 'table' ? 'wonder' : 'joy');
  }
  function director(dt, touching) {
    const idle = t - game.lastTouch;
    if (furn.table.awake) tableDone = true;
    if (!demo.path) {
      if (!tableDone && t > 15) startDemo('table', furn.table);
      else if (idle > 4.2 && t > nextAuto) {
        const cands = heroes.filter((o) => o.meanLife < 2.4);
        if (autoCount === 0) startDemo('chair', heroes[0]);
        else if (cands.length && demoRng() < 0.7) startDemo('chair', demoRng.pick(cands));
        else startDemo('floor', floor);
        autoCount++;
      }
      return;
    }
    if (touching && demo.kind !== 'table') { demo.path = null; nextAuto = t + 7; return; }      // the child has taken over
    const a = demo.path[demo.seg], b = demo.path[demo.seg + 1];
    if (!b) { demo.path = null; nextAuto = t + (demo.kind === 'table' ? 9 : 5.5 + demoRng() * 4); return; }
    const L = a.distanceTo(b); demo.s += dt * (L > 0.45 ? 3 : 0.5);
    if (demo.s >= L) { demo.s -= L; demo.seg++; return; }
    tmp.copy(a).lerp(b, demo.s / Math.max(L, 1e-4));
    if (L <= 0.45 && t - demo.lastEmit > 0.11) {
      demo.lastEmit = t; emitPulse(tmp, 0.15); castTo(tmp, 2); attend(tmp, 1.2);
      if (demo.kind === 'table') tree.touch(tmp.z);
    }
  }

  // ------------------------------------------------------------------ the forest spreads from the tree
  let spreadT = 0, bloomed = new Set(), treeAnnounced = false;
  function spread(dt) {
    const ck = tree.clock(), ck2 = tree.clock2();
    spreadT += dt; if (spreadT < 0.4) return; spreadT = 0;
    if (ck > 5) {
      const R = Math.min(34, (ck - 5) * 0.2);
      floor.wave(0, TABLE.trunkZ, R, 2.5);
      if (ck2 > 5) floor.wave(0, TABLE.trunk2Z, Math.min(30, (ck2 - 5) * 0.17), 2.4);
      for (const o of furn.chairs) { if (o.awake) continue; const d = Math.hypot(o.center.x, o.center.z - TABLE.trunkZ); if (d < R * 0.9 + 1.5) furn.wake(o, 0); }
    }
    for (const o of furn.chairs) if (!bloomed.has(o.id) && o.meanLife > 2.2) {
      bloomed.add(o.id); butterflies.release(t); if (o.hero) butterflies.release(t + 1.5);
      if (princess && o.hero) { princess.react('joy'); if (hairFlowers < 40) { const S = PLANTS[o.spec]; const c = S.flower ? S.flower.col(freeRng) : S.leaf.col(freeRng); princess.addHairFlower(new THREE.Color(c[0], c[1], c[2]).getHex()); hairFlowers++; } }
    }
    if (!treeAnnounced && ck > 0.5) { treeAnnounced = true; if (princess) princess.react('wonder'); }
    if (ck > 34 + butterflies.shown() * 6) butterflies.release(t);
  }

  // ------------------------------------------------------------------ air and light
  const wind = new V3(0.06, 0, 0.03), sunDir = new V3(), sun0 = new V3(-0.72, 0.60, -0.26);
  function ambience(dt) {
    const ck = tree.clock();
    const forest = smoothstep(14, 110, ck);
    U.uForest.value = forest;
    const g = Math.pow(vnoise(t * 0.11, 3.3, 0.7), 2.2) * 2.4, a = t * 0.05 + vnoise(t * 0.03, 0, 9) * 4;
    const ws = 0.05 + 0.1 * forest + g * (0.12 + 0.3 * forest);
    wind.set(Math.cos(a) * ws, 0, Math.sin(a) * ws * 0.7 + ws * 0.35);
    U.uWind.value.copy(wind);
    // the sun creeps, so the window light and the leaf shadows never sit still
    const az = Math.sin(t * 0.021) * 0.13 + forest * 0.06, el = sun0.y + Math.sin(t * 0.017 + 1.3) * 0.035;
    sunDir.set(sun0.x * Math.cos(az) - sun0.z * Math.sin(az), el, sun0.x * Math.sin(az) + sun0.z * Math.cos(az)).normalize();
    hall.setSun(sunDir);
    hall.hemi.intensity = 0.22 + 0.16 * forest;
    const bloomK = smoothstep(20, 60, ck);
    post.mFinal.uniforms.tint.value.set(1.0, 1.0 - 0.015 * bloomK, 1.0 - 0.03 * bloomK + 0.02 * forest);
    const rate = (ck > 22 ? 4 + 30 * bloomK : 0) * (0.6 + 2.2 * g);
    petals.update(dt, t, rate, wind);
    motes.update();
  }

  // ------------------------------------------------------------------ the princess
  let yaw = 0.2, lookMode = 0, lookT = 0;
  const lookP = new V3();
  function princessStep(dt) {
    if (!princess) return;
    const ck = tree.clock();
    const busy = t < focus.until;
    let yawT = 0.45, awe = 0, smile = 0.35;
    if (t < 4.2 && !busy) { lookP.copy(camera.position); smile = 0.75; yawT = 0.2; }
    else if (busy) {
      lookP.copy(focus.p); smile = 0.6;
      // turn towards it, but never so far that her face is lost to the camera
      const dx = focus.p.x - PRINCESS_POS.x, dz = focus.p.z - PRINCESS_POS.z; yawT = clamp(Math.atan2(dx, dz) * 0.7, -0.4, 0.8);
      if (dz < -0.3) yawT = dx > 0 ? 0.8 : -0.4;
    } else if (ck > 1 && ck < 9.5) { lookP.set(0.3, 2.0 + ck * 0.45, -7); yawT = 0.85; awe = 1; smile = 0.2; }
    // (later she looks up into the branches, but on our side of her: chin raised, face still in view)
    else if (ck >= 9.5 && ck < 40) { lookP.set(0.5 + Math.sin(t * 0.4) * 1.3, 2.75 + Math.sin(t * 0.23) * 0.4, 4.6); yawT = 0.25; awe = 0.7; smile = 0.7; }
    else {
      lookT -= dt; if (lookT <= 0) { lookMode = (lookMode + 1) % 4; lookT = 2.6 + Math.random() * 2.4; }
      if (lookMode === 0 || lookMode === 2) lookP.copy(camera.position);
      else if (lookMode === 1) lookP.copy(heroes[0].center).setY(0.9);
      else if (ck > 20) { lookP.set(0.7, 3.0, 4.4); awe = 0.4; } else lookP.set(0, 1.0, -2.2);
      smile = lookMode % 2 === 0 ? 0.55 : 0.4; yawT = lookMode === 3 ? 0.15 : 0.45;
    }
    headPos();
    const faceUs = (p) => { // bend a target that lies behind her round to her side
      const dx = p.x - head.x, dz = p.z - head.z; if (dz >= 0) return p;
      const L = Math.hypot(dx, dz), sx = (dx >= 0 ? 1 : -1) * Math.max(Math.abs(dx), 0.75 * L);
      p.x = head.x + sx; p.z = head.z + dz * 0.12; return p;
    };
    faceUs(lookP);
    yaw += (yawT - yaw) * (1 - Math.exp(-dt * 1.6));
    princess.root.rotation.y = yaw;
    const fy = floor.heightAt(PRINCESS_POS.x, PRINCESS_POS.z) * 0.9; princess.root.position.y += (fy - princess.root.position.y) * (1 - Math.exp(-dt * 2));
    princess.lookAt(lookP);
    if (t < focus.reachUntil) {
      // touch it if it is within arm's length, otherwise hold the hand out towards it
      tmp.copy(focus.p); faceUs(tmp); tmp.sub(tmp2.set(head.x, head.y - 0.22, head.z)); const d = tmp.length();
      if (d > 0.62) tmp.multiplyScalar(0.5 / d);
      princess.reach(tmp.add(tmp2));
    } else princess.reach(null);
    princess.setMood({ smile, awe });
    princess.setWind(wind);
    princess.setCamera(camera);
    princess.update(dt, t);
  }

  // ------------------------------------------------------------------ camera
  const camPos = new V3().copy(CAM.work.p), camTgt = new V3().copy(CAM.work.q), cp = new V3(), cq = new V3();
  let wide = 0, tableK = 0, devCam = false, intro = 1, fovT = 34, fov = 34;
  function cameraStep(dt) {
    if (devCam) return;
    const ck = tree.clock(), idle = t - game.lastTouch;
    const nearTouch = idle < 3 && game.touchPoint.z > -1 && game.touchPoint.y < 2.2;
    let wT = 0;
    if (ck > 1.5 && ck < 60) wT = nearTouch ? 0.72 : 1;
    else if (ck >= 60) wT = nearTouch ? 0.3 : 0.62 + 0.38 * Math.sin(t * 0.07);
    wide += (wT - wide) * (1 - Math.exp(-dt * 0.55));
    const tT = ck < 1.5 && (demo.kind === 'table' && demo.path || furn.table.awake) ? 1 : 0;
    tableK += (tT - tableK) * (1 - Math.exp(-dt * 0.7));
    const w = wide * wide * (3 - 2 * wide), k = tableK * (1 - w);
    cp.copy(CAM.work.p).lerp(CAM.table.p, k).lerp(CAM.tree.p, w); cq.copy(CAM.work.q).lerp(CAM.table.q, k).lerp(CAM.tree.q, w);
    fovT = lerp(lerp(CAM.work.fov, CAM.table.fov, k), CAM.tree.fov, w);
    // slow breathing drift
    cp.x += Math.sin(t * 0.13) * 0.1; cp.y += Math.sin(t * 0.17 + 1) * 0.03; cq.x += Math.sin(t * 0.09 + 2) * 0.06;
    // opening: close on her face, then ease back
    intro = 1 - smoothstep(1.4, 4.6, t + Math.max(0, 3 - (t - game.lastTouch)) * 0.0);
    if (intro > 0.001) { headPos(); const e = intro * intro * (3 - 2 * intro); tmp.set(head.x + 0.22, head.y + 0.02, head.z + 1.05); cp.lerp(tmp, e); cq.lerp(tmp2.set(head.x, head.y - 0.015, head.z), e); fovT = lerp(fovT, 30, e); }
    const s = dt > 0 ? 1 - Math.exp(-dt * 3.0) : 1;
    camPos.lerp(cp, t < 0.2 ? 1 : s); camTgt.lerp(cq, t < 0.2 ? 1 : s); fov += (fovT - fov) * (t < 0.2 ? 1 : s);
  }

  const game = {
    hall, furn, floor, flora, tree, petals, motes, princess, clockData, lastTouch: -100, touchPoint: new V3(), touchKind: '',
    step(dt) {
      t += dt; U.uTime.value = t; frame++;
      if (dt > 0) {
        let touching = false;
        for (const P of pointers.values()) { touchAt(P, P.fresh); P.fresh = false; touching = true; }
        if (!game.noAuto) director(dt, touching);
        for (let i = pulses.length - 1; i >= 0; i--) {
          const p = pulses[i];
          furn.applyPulse(p, t); floor.applyPulse(p, t); p.tPrev = t;
          if ((t - p.t0) * PULSE_SPEED > PULSE_RMAX + 0.05) pulses.splice(i, 1);
        }
      }
      furn.update(dt, t); tree.update(dt, t); spread(dt); floor.update(dt, t); flora.update(dt, t);
      ambience(dt);
      princessStep(dt);
      flushClocks();
      cameraStep(dt);
    },
    preRender() {
      const asp = camera.aspect; camera.fov = fov * (asp > 1.25 ? 1 : asp > 0.9 ? 1.2 : 1.55);
      camera.position.copy(camPos); camera.lookAt(camTgt); camera.updateProjectionMatrix();
      headPos(); tmp.copy(camera.position).sub(head).normalize(); hall.fill.position.copy(head).addScaledVector(tmp, 1.15).add(tmp2.set(-0.4, 0.2, 0.1));
      if (frame % shadowEvery === 0 || game.forceShadow) renderer.shadowMap.needsUpdate = true;
    },
    onPerf(ms, scale) { if (scale <= 0.72 && ms > 26) shadowEvery = 3; if (scale <= 0.62 && ms > 30) shadowEvery = 4; },
    // ---- dev helpers
    forceShadow: !!qs.get('paused') || qs.has('paused'), noAuto: qs.has('noauto'),
    setCam(p, q) { devCam = true; camPos.set(...p); camTgt.set(...q); },
    freeCam() { devCam = false; },
    setLifeAll(x) { for (const o of furn.objects) if (o.kind !== 'beam') furn.setLife(o, x); },
    setClocks(x) { for (let i = 0; i < clockCount(); i++) clockData[i] = x; },
    devPointer(id, x, y, down) { if (down) { const P = pointers.get(id); if (P) { P.x = x; P.y = y; } else pointers.set(id, newPointer(x, y)); } else pointers.delete(id); },
    run(sec, dt = 1 / 30) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) game.step(dt); return game.debug(); },
    debug() { return { t: +t.toFixed(2), pulses: pulses.length, tree: +tree.clock().toFixed(1), table: +furn.table.meanLife.toFixed(2), wide: +wide.toFixed(2), petals: petals.count(), demo: demo.path ? demo.kind : '' }; },
  };
  return game;
}

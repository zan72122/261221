// princess.js — 姫の組み立て: 体(body.js) + 頭(head.js) + 髪(hair.js) + 自分の三つ編み。視線・表情・しぐさの制御。
import { THREE, G, atmo, LAYOUT, clamp, lerp, damp, sat, smoothstep, noise1, patchStd, DEG } from './core.js';
import { loadBin } from './assets.js';
import { SLED } from './sled.js';
import { createHead } from './head.js';
import { createHeadHair, Chain, hairU } from './hair.js';

const V3 = THREE.Vector3;

const FACES = {
  calm: { jaw: -0.008, smile: 0.3, pucker: 0, cheek: 0.1, wide: 0, squint: 0, brow: 0 },
  happy: { jaw: 0.0, smile: 0.85, pucker: 0, cheek: 0.5, wide: 0.15, squint: 0.1, brow: 0.25 },
  focus: { jaw: 0.006, smile: 0.5, pucker: 0.06, cheek: 0.15, wide: 0.4, squint: 0, brow: 0.5 },
  wow: { jaw: 0.07, smile: 0.7, pucker: 0.2, cheek: 0.3, wide: 1.0, squint: 0, brow: 1.0 },
  joy: { jaw: 0.07, smile: 1.0, pucker: 0, cheek: 0.75, wide: 0.45, squint: 0.12, brow: 0.7 },
  brace: { jaw: 0.0, smile: 0.6, pucker: 0.1, cheek: 0.35, wide: 0.15, squint: 0.4, brow: -0.2 },
  bliss: { jaw: 0.0, smile: 1.0, pucker: 0, cheek: 0.8, wide: 0, squint: 0.9, brow: 0.4 },
};

export async function createPrincess(G, opts = {}) {
  const shared = { uHairGlow: hairU.uHairGlow };
  const bin = await loadBin(new URL('../assets/' + (opts.bin || 'princess.bin'), import.meta.url).href);
  const head = createHead(bin, shared);
  let body = null;
  if (!opts.noBody) {
    try { const B = await import('./body.js'); body = await B.createBody(G, shared, { foot: SLED.foot, handle: SLED.handle }); } catch (e) { console.warn('body.js 読み込み失敗', e); }
  }
  const root = body ? body.root : new THREE.Group();
  const chest = body ? body.chest : (() => { const g = new THREE.Group(); g.position.set(0, 1.22, 0); root.add(g); return g; })();
  chest.add(head.root);
  // 頭を少し大きく、首を少し短く（幼い子が親しみやすい、おとぎ話の姫の等身）。首の付け根あたりを基準に拡大する
  const HS = 1.15; head.root.scale.setScalar(HS); head.root.position.y += (1 - HS) * -0.12 - 0.026; head.root.position.z += (1 - HS) * -0.015;
  const hair = createHeadHair(bin, head, { headScale: HS });
  const dyn = new THREE.Group(); dyn.name = 'princessDyn'; dyn.add(hair.dyn);   // ワールド空間で揺れるもの（scene 直下に置く）

  // 影: 細かい肌メッシュは影を落とさず、単純な代理（頭と首）に任せる
  head.skin.castShadow = false;
  {
    const m = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const s1 = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), m); s1.scale.set(0.074, 0.088, 0.088); s1.position.set(0, 0.02, -0.012); s1.castShadow = true; head.hg.add(s1);
    const s2 = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), m); s2.scale.set(0.05, 0.05, 0.05); s2.position.set(0, -0.052, 0.035); s2.castShadow = true; head.hg.add(s2);
  }

  // ---- 髪飾り: 結び目のリボンと真珠、小さなティアラ
  const deco = new THREE.Group(); head.hg.add(deco);
  {
    const silk = patchStd(new THREE.MeshPhysicalMaterial({ color: 0xff8fb5, roughness: 0.42, sheen: 1, sheenColor: new THREE.Color(1, 0.75, 0.85), sheenRoughness: 0.35, side: THREE.DoubleSide }));
    const pearl = patchStd(new THREE.MeshPhysicalMaterial({ color: 0xfff3ec, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12, iridescence: 1, iridescenceIOR: 1.5 }));
    const gold = patchStd(new THREE.MeshStandardMaterial({ color: 0xffc45a, roughness: 0.28, metalness: 1 }));
    const gp = hair.gather;
    // 蝶結び（ふくらみのある輪2つ＋結び目＋垂れ）
    const loop = (sd) => {
      const pos = [], idx = [], NU = 20, NV = 8;
      for (let i = 0; i <= NU; i++) {
        const t = i / NU, a = t * Math.PI * 2, r = 0.034 * Math.sin(a * 0.5) ** 0.8;
        const cx = sd * (0.008 + 0.042 * Math.sin(a * 0.5) ** 1.2), cy = 0.016 * Math.sin(a) * (1 - 0.3 * t), cz = -0.012 * Math.sin(a * 0.5);
        for (let j = 0; j <= NV; j++) { const v = j / NV - 0.5; pos.push(cx + sd * 0.004 * Math.cos(a) * v, cy + v * 0.03 * (0.5 + 0.5 * Math.sin(a * 0.5)), cz + 0.012 * Math.cos(v * Math.PI) * Math.sin(a * 0.5)); }
      }
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + 1, c = a + NV + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
    };
    const bow = new THREE.Group(); bow.position.set(gp.x, gp.y + 0.012, gp.z - 0.012); bow.rotation.x = 0.35;
    for (const sd of [1, -1]) { const m = new THREE.Mesh(loop(sd), silk); m.castShadow = true; bow.add(m); }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 10), silk); knot.scale.set(1, 1.2, 0.9); bow.add(knot);
    const pk = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 14, 10), pearl); pk.position.set(0, 0, -0.011); bow.add(pk);
    deco.add(bow);
    // ティアラ: 細い金の弧に真珠と星
    const arc = [];
    for (let i = 0; i <= 24; i++) { const a = (i / 24 - 0.5) * 1.9; arc.push(new V3(Math.sin(a) * 0.069, 0.0925 + 0.012 * Math.cos(a * 1.0) - 0.0165 * a * a, 0.033 + Math.cos(a) * 0.048 - 0.02)); }
    const band = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc), 48, 0.0021, 8), gold); band.castShadow = true; deco.add(band);
    for (let i = 2; i <= 22; i += 4) { const p = arc[i]; const up = (i === 10 || i === 14) ? 0.007 : 0.0045; const s = new THREE.Mesh(new THREE.SphereGeometry(i === 10 || i === 14 ? 0.005 : 0.0037, 12, 8), pearl); s.position.set(p.x, p.y + up, p.z + 0.001); deco.add(s); }
    { // 中央の小さな星
      const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.0052 : 0.012; if (i === 0) sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); else sh.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.002, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0012, bevelSegments: 2 });
      const st = new THREE.Mesh(g, gold); const p = arc[12]; st.position.set(p.x, p.y + 0.015, p.z); st.rotation.x = -0.35; deco.add(st);
    }
  }

  // ---- 自分の三つ編み（結び目から背中へ）: 鎖の物理 → braid_strand で描く
  let ownBraid = null; const braidChain = new Chain(22, 0.045, { drag: 1.5, damping: 0.975, radius: 0.03, gravity: 9.8 });
  if (!opts.noBraid) {
    try {
      const BS = await import('./braid.js');
      const st = BS.createBraidStrand(G, { maxNodes: 32, spacing: 0.045, radius: 0.03, hairs: 46, flyaways: 60, seed: 7, thin: true });
      st.count = 22; st.grow = 22; st.weave = 22; ownBraid = st; dyn.add(st.group);
    } catch (e) { console.warn('braid.js（姫の三つ編み）読み込み失敗', e); }
  }
  const tipBow = new THREE.Group(); dyn.add(tipBow);   // 三つ編みの先の小さなリボン（位置は毎フレーム）
  {
    const silk = patchStd(new THREE.MeshPhysicalMaterial({ color: 0xff8fb5, roughness: 0.42, sheen: 1, sheenColor: new THREE.Color(1, 0.75, 0.85), sheenRoughness: 0.35 }));
    for (const sd of [1, -1]) { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), silk); m.scale.set(0.03, 0.017, 0.008); m.position.set(sd * 0.028, 0, 0); m.rotation.z = sd * 0.35; tipBow.add(m); }
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 8), silk); tipBow.add(k);
  }

  const st = {
    face: 'calm', look: null, lookW: 1, yaw: 0, pitch: 0, roll: 0, t: 0, nod: 0,
    aimT: null, aimW: 0, magic: 0, magicT: 0, noBlink: 0, vel: new V3(), prev: new V3(), inited: false,
  };
  const _v = new V3(), _v2 = new V3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _wind = new V3(), _g = new V3(), _up = new V3();
  const cols = [];

  const api = {
    root, dyn, body, head, hair, chest, ownBraid, st,
    eyeHeight: body ? body.eyeHeight : 1.22,
    setPose(name, time = 0.5) { if (body) body.setPose(name, time); },
    // 視線の先（ワールド座標）。null ならカメラ（＝こちら）を見る
    lookAt(p) { st.look = p; },
    face(name) { if (FACES[name]) { st.face = name; head.express(FACES[name]); } },
    aim(p, w = 1) { st.aimT = p; st.aimW = w; },
    setMagic(k) { st.magicT = k; },
    nod() { st.nod = 1; },
    headWorld(out = new V3()) { return out.set(0, 0, 0).applyMatrix4(head.hg.matrixWorld); },
    handWorld(side, out = new V3()) { if (body) return body.handPos(side, out); return out.copy(root.position).add(_v.set(side === 'L' ? 0.25 : -0.25, 0.9, 0.1)); },
    // ctx: { wind:V3, colliders:[...] }（wind は世界の風。root の動きによる相対風はここで足す）
    update(dt, ctx = {}) {
      st.t += dt;
      const fdt = G.rawDt || dt;            // 表情・首・まばたきは実時間で（スローモーションでも顔は生きている）
      root.updateWorldMatrix(true, false);
      // root の速度（布と髪の相対風）
      _v.setFromMatrixPosition(root.matrixWorld);
      if (!st.inited) { st.prev.copy(_v); st.inited = true; }
      if (dt > 1e-5) { _v2.copy(_v).sub(st.prev).divideScalar(dt); if (_v2.lengthSq() > 3600) _v2.set(0, 0, 0); st.vel.lerp(_v2, 1 - Math.exp(-12 * dt)); }
      st.prev.copy(_v);
      const wind = ctx.wind || G.wind; _wind.copy(wind).sub(st.vel);
      // 体
      if (body) {
        if (st.aimT) body.aimArm('L', st.aimT, st.aimW); else body.aimArm('L', null, 0);
        body.update(dt, { wind, vel: st.vel, colliders: ctx.colliders || [] });
      }
      // 頭の向き: 目標を胸の座標系で見て、頭が6割・目が残りを受け持つ
      chest.updateWorldMatrix(true, false);
      const tgt = st.look || G.camera.position;
      _v.copy(tgt); chest.worldToLocal(_v); _v.y -= 0.0; // 胸のローカル=頭の座標系
      const yawT = Math.atan2(_v.x, Math.max(0.05, _v.z)), pitchT = Math.atan2(_v.y, Math.hypot(_v.x, _v.z));
      const behind = _v.z < 0.05 ? 0.4 : 1;
      const hy = clamp(yawT * 0.72, -0.95, 0.95) * behind, hp = clamp(pitchT * 0.55, -0.4, 0.5);
      const sway = noise1(st.t * 0.35) * 0.035, bob = noise1(st.t * 0.5 + 9) * 0.02;
      st.yaw = damp(st.yaw, hy + sway, 5, fdt); st.pitch = damp(st.pitch, hp + bob, 5, fdt);
      st.roll = damp(st.roll, -st.yaw * 0.12 + noise1(st.t * 0.27 + 4) * 0.03, 4, fdt);
      st.nod = Math.max(0, st.nod - fdt * 2.2);
      if (st.noBlink > 0) { st.noBlink -= fdt; head.st.blinkT = Math.max(head.st.blinkT, 0.5); if (head.st.blinkPhase >= 0) { head.st.blinkPhase = -1; head.st.blink = 0; } }
      head.setHeadRotation(st.yaw, -st.pitch + Math.sin(st.nod * Math.PI * 2) * 0.09 * st.nod, st.roll);
      head.setGaze(clamp(yawT - st.yaw, -0.34, 0.34) * 0.85, clamp(pitchT - st.pitch, -0.26, 0.3) * 0.85);
      head.update(fdt);
      // 魔法の輝き（髪と顔を照らす）
      st.magic = damp(st.magic, st.magicT, 4, dt); atmo.u.uMagic.value = st.magic;
      // 髪
      cols.length = 0; if (body) for (const c of body.colliders()) cols.push(c);
      hair.update(dt, { wind: _wind, colliders: cols });
      // 自分の三つ編み
      head.hg.updateWorldMatrix(true, false);
      _m.copy(head.hg.matrixWorld); _g.copy(hair.gather).add(_v.set(0, -0.012, -0.018)).applyMatrix4(_m);
      _m.makeTranslation(_g.x, _g.y, _g.z);
      const sub = dt > 1 / 45 ? 2 : 1; for (let i = 0; i < sub; i++) braidChain.step(dt / sub, _m, _wind, cols);
      if (ownBraid) {
        const p = braidChain.p, n = braidChain.n;
        _up.set(0, 0, -1).transformDirection(head.hg.matrixWorld);
        for (let i = 0; i < n; i++) { ownBraid.nodes[i * 3] = p[i * 3]; ownBraid.nodes[i * 3 + 1] = p[i * 3 + 1]; ownBraid.nodes[i * 3 + 2] = p[i * 3 + 2]; ownBraid.ups[i * 3] = _up.x; ownBraid.ups[i * 3 + 1] = _up.y; ownBraid.ups[i * 3 + 2] = _up.z; }
        ownBraid.count = n; ownBraid.commit(); ownBraid.update(dt, G.camera);
      }
      { const p = braidChain.p, n = braidChain.n, o = (n - 3) * 3; tipBow.position.set(p[o], p[o + 1], p[o + 2]); _v.set(p[o] - p[o - 3], p[o + 1] - p[o - 2], p[o + 2] - p[o - 1]).normalize(); _q.setFromUnitVectors(_v2.set(0, -1, 0), _v); tipBow.quaternion.copy(_q); }
    },
  };
  api.face('calm');
  return api;
}

// 確認ページ用: ?mod=princess&pose=stand&face=happy&wind=2&speed=0
export async function devCreate(G, scene, Q) {
  const p = await createPrincess(G, { noBraid: Q.get('braid') === '0', noBody: Q.get('body') === '0' });
  scene.add(p.root); scene.add(p.dyn);
  if (Q.get('pose')) p.setPose(Q.get('pose'), 0);
  if (Q.get('face')) p.face(Q.get('face'));
  if (Q.has('wind')) G.wind.set(parseFloat(Q.get('wind')), 0, -0.4);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(2, 40), new THREE.MeshStandardMaterial({ color: 0xcfd6e6, roughness: 0.9 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const speed = parseFloat(Q.get('speed') || '0'); const w = new V3();
  return { obj: p, center: [0, Q.get('pose') && Q.get('pose').startsWith('sit') ? 0.45 : 0.72, 0], dist: 4.3, update(dt) { w.copy(G.wind); w.z -= speed; p.update(dt, { wind: w }); } };
}

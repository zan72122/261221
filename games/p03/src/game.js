// 場面の組み立てと進行：顔のアップ → 糸を引く → 一気にほどける → ドレスになって回る
import * as THREE from '../lib/three.module.js';
import { createPrincess } from './princess.js';
import { createEnvironment, KEY_DIR, MOON_DIR } from './env.js';
import { createTower, TW, frontPoint, wallR } from './tower.js';
import { createThread } from './thread.js';
import { clamp, lerp, damp, smoothstep, noise1 } from './util.js';
const { sin, cos, PI, min, max, hypot, atan2, floor } = Math;
const V3 = THREE.Vector3;

const PULL_ROWS = 9;          // 手で引くあいだにほどける行数
const PULL_LIMIT = 50;        // この秒数までには必ず一気にほどける

export async function createGame(G) {
  const { scene, camera, renderer } = G;
  // ---------- 環境と光 ----------
  const env = createEnvironment(G);
  scene.add(env.group);
  scene.environment = env.envTexture; scene.fog = env.fog;
  scene.background = new THREE.Color(0x0b0a24);
  const hemi = new THREE.HemisphereLight(0xb0a8e8, 0x8a6470, 0.62); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffd9b4, 2.2);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 1.9, bottom: -1.3, near: 0.5, far: 16 });
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.004; key.shadow.radius = 5;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x9db6ff, 1.25); scene.add(rim, rim.target);
  const front = new THREE.DirectionalLight(0xffc9d8, 0.5); scene.add(front, front.target);   // 顔をやわらかく起こす光
  G.lights = { hemi, key, rim, front };

  // ---------- 塔・姫・糸 ----------
  const tower = createTower(G, { lamps: env.lamps, floor: () => 0 });
  scene.add(tower.group);
  const princess = createPrincess(G);
  princess.root.position.set(0, TW.H, 0);
  scene.add(princess.root);
  const thread = createThread(G);
  scene.add(thread.group);
  const faceY = TW.H + 1.455;
  const setLightTarget = () => {
    const p = princess.root.position;
    key.target.position.set(p.x, p.y + 1.2, p.z); key.position.copy(key.target.position).addScaledVector(KEY_DIR, 8);
    rim.target.position.copy(key.target.position); rim.position.copy(key.target.position).addScaledVector(MOON_DIR, 8);
    front.target.position.copy(key.target.position); front.position.set(p.x - 2, p.y + 2.2, p.z + 6);
  };
  setLightTarget();
  princess.eyeU.uKeyDir.value.copy(KEY_DIR);

  // ---------- 状態 ----------
  const st = G.state = {
    phase: 'intro', t: 0, pt: 0, S: 0, Sv: 0, idle: 0, drag: false, row: 0, light: 0.25,
    px: 0.62, py: -0.45, lastX: 0, lastY: 0, moved: 0, downT: 0,
    spin: 0, spinV: 0, spinGoal: 0, turns: 0, waveT: 99, tug: 0, wound: 0, finT: 0, dressT: 0, autoSpinT: 6, windV: 0,
  };
  // ---------- 入力：どこを触ってもよい ----------
  const el = renderer.domElement;
  const ndc = (e) => { const r = el.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1), r.width / r.height]; };
  const onDown = (x, y) => { st.drag = true; st.idle = 0; st.lastX = x; st.lastY = y; st.moved = 0; st.downT = st.t; st.px = x; st.py = y; };
  const onMove = (x, y, asp) => {
    if (!st.drag) return;
    const dx = (x - st.lastX) * asp * 0.5, dy = (y - st.lastY) * 0.5;     // 画面の高さを 1 とした移動量
    const d = hypot(dx, dy); st.moved += d; st.idle = 0;
    st.lastX = x; st.lastY = y; st.px = x; st.py = y;
    if (st.phase === 'pull') { st.Sv += d * 0.36; st.tug = min(1, st.tug + d * 4); }
    else if (st.phase === 'dress') { st.spinGoal += dx * 3.4; }
    else if (st.phase === 'intro') st.pt = max(st.pt, 3.0);
  };
  const onUp = () => {
    if (!st.drag) return; st.drag = false;
    if (st.moved < 0.03) {            // タップ
      if (st.phase === 'pull') { st.Sv += 0.1; st.tug = 1; princess.joy(0.3); }
      else if (st.phase === 'dress') twirl(1);
    } else if (st.phase === 'dress') {
      // 手を離したら、きりのよい回転まで回りきる
      // かならず顔がこちらを向く向き（一回転のきりのよい所）で止まる
      const T = PI * 2, rem = st.spinGoal - st.spin;
      if (Math.abs(rem) > 0.5) st.spinGoal = (rem > 0 ? Math.ceil((st.spinGoal - 0.4) / T) : floor((st.spinGoal + 0.4) / T)) * T;
      else st.spinGoal = Math.round(st.spinGoal / T) * T;
      princess.joy(0.4);
    }
  };
  el.addEventListener('pointerdown', (e) => { const [x, y] = ndc(e); try { el.setPointerCapture(e.pointerId); } catch (_) { } onDown(x, y); });
  el.addEventListener('pointermove', (e) => { const [x, y, a] = ndc(e); onMove(x, y, a); });
  el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
  function twirl(n) { st.spinGoal += Math.PI * 2 * n; st.idle = 0; princess.joy(0.6); }

  // ---------- カメラ ----------
  const tmpV = new V3(), tmpV2 = new V3();
  const cam = { pos: new V3(0.3, faceY + 0.05, 2.2), tgt: new V3(0, faceY - 0.02, 0), fov: 21, manual: false };
  const goal = { pos: new V3(), tgt: new V3(), fov: 30, k: 1.2 };
  function camGoal(t) {
    const ph = st.phase, sway = sin(t * 0.21) * 0.5, sway2 = sin(t * 0.16 + 1.3);
    if (ph === 'intro') {
      goal.pos.set(0.32 + sway * 0.1, faceY + 0.06, 2.25); goal.tgt.set(0, faceY - 0.03, 0); goal.fov = 21; goal.k = 1.5;
    } else if (ph === 'pull') {
      const p = clamp(st.S / PULL_ROWS, 0, 1);
      // 放っておくと顔へ寄る／触るとほどけ目まで見える引きに戻る
      const close = smoothstep(7, 11, st.idle) * (1 - smoothstep(0.3, 0.55, p));
      const dist = lerp(6.8, 10.8, p), ty = lerp(9.45, 7.75, p);
      goal.pos.set(0.9 + sway * 0.9, lerp(10.1, 9.7, p), dist); goal.tgt.set(0, ty, 0); goal.fov = 33;
      goal.pos.lerp(tmpV.set(0.5 + sway * 0.2, faceY + 0.1, 3.0), close); goal.tgt.lerp(tmpV.set(0, faceY - 0.12, 0), close); goal.fov = lerp(goal.fov, 24, close);
      goal.k = 1.1;
    } else if (ph === 'finale') {
      const ft = st.finT;
      const a = smoothstep(0, 2.2, ft), b = smoothstep(5.0, 9.5, ft);
      goal.pos.set(lerp(1.2, 4.5, a), lerp(9.6, 7.2, a), lerp(9.5, 21, a)); goal.tgt.set(0, lerp(8.2, 5.6, a), 0); goal.fov = lerp(33, 40, a);
      goal.pos.lerp(tmpV.set(0.9, 12.0, 7.2), b); goal.tgt.lerp(tmpV.set(0, 9.0, 0), b); goal.fov = lerp(goal.fov, 46, b);
      goal.k = 1.6;
    } else {
      // ドレス：ふだんは姫と滝のような裾、回ると広場ぜんたいが見える引き、放っておくと顔へ
      const wide = smoothstep(0, 0.6, st.waveT) * (1 - smoothstep(5.5, 8.5, st.waveT));
      const close = smoothstep(9, 13, st.idle) * (0.5 + 0.5 * sin(t * 0.13)) * (1 - wide);
      goal.pos.set(0.9 + sway * 1.4, 12.0 + sway2 * 0.25, 7.2); goal.tgt.set(0, 9.0, 0); goal.fov = 46;
      goal.pos.lerp(tmpV.set(3.5 + sway * 2, 17.5, 25), wide); goal.tgt.lerp(tmpV.set(0, 4.2, 0), wide); goal.fov = lerp(goal.fov, 46, wide);
      goal.pos.lerp(tmpV.set(0.5 + sway * 0.3, faceY + 0.5, 3.4), close); goal.tgt.lerp(tmpV.set(0, faceY - 0.15, 0), close); goal.fov = lerp(goal.fov, 26, close);
      goal.k = 1.0;
    }
  }

  // ---------- 糸の通り道 ----------
  const pathPts = []; for (let i = 0; i < 14; i++) pathPts.push(new V3());
  const frontP = new V3(), spoolP = new V3(), spoolRest = new V3();
  let spoolInit = false;
  function spoolWorld(x, y, D, out) {
    const th = Math.tan(camera.fov * PI / 360);
    out.set(x * th * camera.aspect * D, y * th * D, -D).applyMatrix4(camera.matrixWorld);
    return out;
  }
  function updateThread(dt, t) {
    // 指のところへ糸巻きが来る。離すと右下でふわふわ待つ
    let sx, sy;
    if (st.drag && st.phase === 'pull') { sx = st.px; sy = st.py + 0.12; }
    else if (st.phase === 'intro') { sx = 0.84; sy = -0.74 + 0.03 * sin(t * 1.3); }
    else if (st.phase === 'pull') { sx = 0.62 + 0.12 * sin(t * 0.9); sy = -0.58 + 0.1 * sin(t * 1.3 + 1); }
    else { sx = 0.8; sy = -0.72 + 0.03 * sin(t * 1.1); }
    const D = st.phase === 'dress' || st.phase === 'finale' ? 2.6 : 3.0;
    spoolWorld(sx, sy, D, spoolRest);
    if (!spoolInit) { spoolP.copy(spoolRest); spoolInit = true; }
    const k = st.drag ? 18 : 5;
    spoolP.lerp(spoolRest, 1 - Math.exp(-dt * k));
    thread.spool.position.copy(spoolP);
    thread.spool.quaternion.copy(camera.quaternion);
    thread.spool.rotateY(0.5); thread.spool.rotateZ(0.25); thread.spool.scale.setScalar(0.78);
    thread.spin.rotation.x -= st.windV * dt * 14;
    thread.amount = st.wound;
    const showThread = st.phase !== 'dress' && !(st.phase === 'finale' && st.finT > 3.4);
    thread.tube.visible = showThread;
    if (!showThread) return;
    // 姫の裾 → 床のふち → 壁をつたって → ほどけ目 → 糸巻き
    frontPoint(min(st.S, TW.ROWS - 0.001), frontP);
    const hemA = 0.25;
    pathPts[0].set(sin(hemA) * 0.6, TW.H + 0.03, cos(hemA) * 0.6);
    pathPts[1].set(sin(hemA) * 1.2, TW.H + 0.025, cos(hemA) * 1.2);
    pathPts[2].set(sin(hemA) * (TW.R0 + 0.1), TW.H + 0.02, cos(hemA) * (TW.R0 + 0.1));
    const fa = atan2(frontP.x, frontP.z), fy = frontP.y;
    for (let i = 0; i < 6; i++) {
      const q = (i + 1) / 7, a = lerp(hemA, fa, q), y = lerp(TW.H - 0.06, fy, Math.pow(q, 0.8));
      const r = wallR(y) + 0.035 + 0.02 * sin(q * 9 + t * 1.5);
      pathPts[3 + i].set(r * sin(a), y, r * cos(a));
    }
    pathPts[9].copy(frontP);
    // たるみ：引いていないと垂れる
    const slack = lerp(0.55, 0.06, st.tug);
    const sw = sin(t * 1.7) * 0.08 * (1 - st.tug);
    for (let i = 0; i < 3; i++) {
      const q = (i + 1) / 4;
      pathPts[10 + i].lerpVectors(frontP, spoolP, q);
      pathPts[10 + i].y -= sin(q * PI) * slack * (0.4 + 0.25 * frontP.distanceTo(spoolP) * 0.3);
      pathPts[10 + i].x += sw * sin(q * PI);
    }
    pathPts[13].copy(spoolP);
    thread.setPath(pathPts, thread.radius, camera.position);
  }

  // ---------- 進行 ----------
  function advance(dt, t) {
    st.t += dt; st.pt += dt; st.idle += dt;
    const ph = st.phase;
    let dS = 0;
    if (ph === 'intro') {
      if (st.pt > 3.6) { st.phase = 'pull'; st.pt = 0; st.idle = 0; }
    } else if (ph === 'pull') {
      // 指で引いたぶん＋放っておいても少しずつ。時間切れが近づくと自然に速まる
      const used = st.t, left = max(0.5, PULL_LIMIT - used);
      const need = (PULL_ROWS - st.S) / left;
      const auto = max(0.035, need * smoothstep(PULL_LIMIT - 26, PULL_LIMIT - 8, used) * 1.35);
      const take = st.Sv * min(1, dt * 7); st.Sv -= take;
      dS = take + auto * dt;
      st.S = min(PULL_ROWS, st.S + dS);
      if (st.S >= PULL_ROWS - 1e-4) { st.phase = 'finale'; st.finT = 0; tower.release(); princess.surprise(1); princess.setPose('cheek'); }
    } else if (ph === 'finale') {
      st.finT += dt;
      // 残りが上から下まで一気に走る
      const k = smoothstep(0.15, 2.7, st.finT);
      const S2 = PULL_ROWS + (TW.ROWS - PULL_ROWS) * k * 1.0001;
      dS = max(0, min(TW.ROWS, S2) - st.S); st.S = min(TW.ROWS, max(st.S, S2));
      if (st.finT > 1.3) princess.setPose('cheer');
      if (st.finT > 2.2 && st.finT - dt <= 2.2) princess.joy(1);
      if (st.finT > 3.0) princess.body.skirt.visible = false;
      if (st.finT > 10) { st.phase = 'dress'; st.dressT = 0; st.idle = 0; princess.setPose('open'); st.autoSpinT = 1.2; }
    } else {
      st.dressT += dt;
      // 放っておいても、ときどき自分でくるりと回る
      st.autoSpinT -= dt;
      if (st.autoSpinT <= 0 && !st.drag) { twirl(1); st.autoSpinT = 9 + 5 * noise1(t * 0.3); st.idle = max(st.idle, 3); }
    }
    st.windV = damp(st.windV, dS / max(dt, 1e-3), 8, dt);
    st.wound += dS;
    st.tug = max(0, st.tug - dt * 1.6); if (ph === 'finale' && st.finT < 3) st.tug = 1;
    // 行がひとつほどけるたび、姫がよろこぶ
    const row = floor(st.S);
    if (row > st.row) { st.row = row; if (ph === 'pull') { princess.joy(0.45); if (row % 3 === 0) princess.setPose(row % 6 === 0 ? 'chest' : 'clasp'); } }
    // 糸くず
    if (dS > 0) {
      const n = min(6, Math.ceil(dS * (ph === 'finale' ? 9 : 34) * (0.5 + Math.random())));
      frontPoint(min(st.S, TW.ROWS - 0.001), tmpV);
      if (ph === 'finale') { const a = Math.random() * 6.28, y = TW.H * (1 - st.S / TW.ROWS); tmpV.set(wallR(y) * sin(a), y, wallR(y) * cos(a)); }
      thread.emit(tmpV, n, ph === 'finale' ? 1.2 : 0.35, ph === 'finale' ? 1.5 : 0.7);
    }
    // 回転（ドレス）
    {
      const k = 5.2, c = 3.4;
      st.spinV += ((st.spinGoal - st.spin) * k - st.spinV * c) * dt;
      st.spinV = clamp(st.spinV, -3.2, 3.2);
      st.spin += st.spinV * dt;
      princess.root.rotation.y = st.spin; tower.spin = st.spin;
      if (Math.abs(st.spinV) > 0.9 && st.waveT > 8.5) st.waveT = 0;
      st.waveT += dt;
      const turns = floor(Math.abs(st.spin) / (PI * 2) + 0.15);
      if (turns > st.turns) st.turns = turns;
    }
    // 街の灯り：ほどけた分・ドレスになった分・回った分だけ増えて残る
    const lightGoal = clamp(0.22 + 0.028 * min(st.S, PULL_ROWS) + (ph === 'finale' ? 0.2 * smoothstep(2, 8, st.finT) : 0) + (ph === 'dress' ? 0.2 : 0) + 0.11 * st.turns, 0, 1);
    st.light = max(st.light, lightGoal);
    env.uLight.value = st.light;
    const lv = env.lamps;
    tower.U.uLamps.value.forEach((v, i) => { const l = lv[i]; if (l) v.w = (l.low ? 1.5 : 2.4) * smoothstep(0.1, 1, st.light) * (0.9 + 0.1 * sin(t * 3.1 + i * 2.4)); });
    tower.setS(st.S);
  }

  function updateLook(dt, t) {
    const ps = princess.state, ph = st.phase;
    // ふだんはこちらを見て、ときどきほどけ目や糸巻きを目で追う
    const g = noise1(t * 0.21 + 7);
    if (ph === 'pull' && (st.drag || g > 0.62)) { frontPoint(st.S, tmpV2); tmpV2.lerp(spoolP, 0.45); ps.look.lerp(tmpV2, 1 - Math.exp(-dt * 4)); }
    else if (ph === 'finale' && st.finT < 6) { tmpV2.set(1.5 * sin(t * 1.3), lerp(9, 3, smoothstep(0.3, 3, st.finT)), 6); ps.look.lerp(tmpV2, 1 - Math.exp(-dt * 4)); }
    else ps.look.lerp(camera.position, 1 - Math.exp(-dt * 3));
    if (ph === 'dress') { ps.lookW = 1 - smoothstep(0.6, 1.6, Math.abs(st.spinV)); if (Math.abs(st.spinV) > 0.5) ps.smileT = max(ps.smileT, 0.9); }
    if (ph === 'intro') { if (st.pt > 1.2 && st.pt - dt <= 1.2) { princess.setPose('clasp', 'wave'); princess.joy(0.5); } if (st.pt > 3.0 && st.pt - dt <= 3.0) princess.setPose('clasp'); }
  }

  const game = {
    princess, tower, env, thread, st, cam,
    setView(px, py, pz, tx, ty, tz, fov) { cam.manual = true; cam.pos.set(px, py, pz); cam.tgt.set(tx, ty, tz); if (fov) cam.fov = fov; },
    autoView() { cam.manual = false; },
    update(dt) {
      const t = G.time;
      dt = min(dt, 0.05);
      advance(dt, t);
      if (!cam.manual) {
        camGoal(t);
        const k = 1 - Math.exp(-dt * goal.k);
        cam.pos.lerp(goal.pos, k); cam.tgt.lerp(goal.tgt, min(1, k * 1.15)); cam.fov += (goal.fov - cam.fov) * k;
      }
      camera.position.copy(cam.pos); camera.lookAt(cam.tgt);
      if (Math.abs(camera.fov - cam.fov) > 1e-3) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
      camera.updateMatrixWorld(true);
      // 光はいつもゆっくり揺らぐ（雲の切れ間・月あかり）
      key.intensity = 2.2 * (1 + 0.07 * sin(t * 0.23) + 0.03 * sin(t * 0.71 + 1));
      rim.intensity = 1.25 * (1 + 0.12 * sin(t * 0.17 + 2));
      hemi.intensity = 0.62 + 0.05 * sin(t * 0.11 + 4) + 0.1 * (st.light - 0.25);
      G.post.uniforms.exposure && (G.post.uniforms.exposure.value = 1 + 0.03 * sin(t * 0.09));
      updateLook(dt, t);
      princess.update(dt, t);
      tower.update(dt, t);
      updateThread(dt, t);
      thread.update(dt, t);
      env.update(dt, t);
    },
  };
  return game;
}

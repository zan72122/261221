// p06 entry: one scene, the night stage of the palace.
import { Engine } from './engine.js';
import * as core from './core.js';
import { buildStage } from './stage.js';
import { buildKing } from './king.js';
import { buildPrincess } from './pr/princess.js';
import { Dancer } from './pr/dance.js';
import { Game } from './game.js';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
// tablets: smaller first shadow map and a gentler pixel ratio (the engine still scales resolution dynamically)
const lowMem = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.maxTouchPoints > 1);
const engine = new Engine(canvas, { paused: q.get('paused') === '1', maxPixelRatio: +(q.get('dpr') || (lowMem ? 1.5 : 2)), shadow: { size0: +(q.get('sm') || (lowMem ? 2048 : 4096)), sizeN: +(q.get('sn') || 2048) } });
const tick = () => new Promise((r) => setTimeout(r, 0));

async function boot() {
  const stage = buildStage(engine);
  await tick();
  const king = await buildKing(engine);
  await tick();
  const pr = await buildPrincess(engine);
  engine.scene.add(pr.rig.root);
  const dancer = new Dancer(pr);
  const game = new Game(engine, { stage, king, pr, dancer });
  engine.post.exposure = +(q.get('exp') || 1.0);
  engine.add((dt, t) => {
    stage.update(dt, t);
    king.update(dt, t);
    dancer.update(dt, t);
    pr.rig.root.updateMatrixWorld(true);
    if (pr.hair) pr.hair.update(dt, t);
    if (pr.tutu) pr.tutu.update(dt, t);
    game.update(dt, t);
  });
  window.P06 = { engine, core, THREE: core.THREE, stage, king, pr, dancer, game, advance: (s, step) => engine.advance(s, step || 1 / 30), frame: () => engine.frame(0) };
  // warm up a few frames (shader compilation) behind the veil
  engine.frame(1 / 60);
  await tick();
  engine.frame(1 / 60);
  window.__ready = true;
  const veil = document.getElementById('veil'); if (veil) veil.classList.add('gone');
  engine.start();
}
boot().catch((e) => { console.error('boot failed: ' + (e && e.stack || e)); window.__ready = true; });

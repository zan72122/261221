// 場面の組み立てと進行
import { THREE, G } from './gl.js';
import { buildRoom, ROOM } from './room.js';
import { buildSky } from './sky.js';
import { buildPrincess } from './princess/princess.js';
import { Life } from './princess/life.js';
import { Locks } from './locks.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export class Game {
  constructor({ renderer, post, shadow, qs, dev }) {
    this.r = renderer; this.post = post; this.shadow = shadow; this.qs = qs; this.dev = dev;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 4 / 3, 0.03, 900);
    this.t = 0; this.devRun = !dev;
  }
  async init() {
    const S = this.scene;
    this.sky = buildSky(); S.add(this.sky.group);
    this.room = buildRoom(); S.add(this.room.group);
    this.princess = await buildPrincess({ base: './', quality: +(this.qs.get('hq') || 1) });
    const P = this.princess;
    P.root.position.set(0.28, 0.46 + 0.62, -0.12);
    P.root.rotation.y = -0.22;
    S.add(P.root);
    this.life = new Life(P);
    P.root.updateMatrixWorld();
    this.locks = new Locks(P); S.add(this.locks.mesh);
    const st = this.qs.get('lam'); if (st !== null) { this.locks.lam.fill(+st); this.locks.lamT.fill(+st); }
    if (this.qs.has('flow')) { this.locks.flow = this.locks.flowT = 1; this.locks.front = 30; }
    this.camPos = new THREE.Vector3(-1.45, 1.12, 1.25); this.camTgt = new THREE.Vector3(0.12, 0.86, -0.05);
    // 光
    G.uSunDir.value.set(0.80, 0.48, -0.36).normalize();
    G.uSunCol.value.setRGB(3.6, 3.0, 2.2);
    G.uKeyDir.value.set(-0.55, 0.35, 0.76).normalize();
    G.uKeyCol.value.setRGB(0.62, 0.56, 0.50);
    G.uAmbSky.value.setRGB(0.26, 0.27, 0.30); G.uAmbGnd.value.setRGB(0.22, 0.15, 0.10); G.uAmbWin.value.setRGB(0.10, 0.12, 0.15);
    G.uBouncePos.value.set(-0.2, 0.05, 0.6); G.uBounceCol.value.setRGB(0.55, 0.36, 0.20);
    this.shadow.fit(new THREE.Vector3(0.1, 0.8, -0.05), 1.7, 12);
  }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  update(dt) {
    this.t += dt; G.uTime.value = this.t;
    this.life.look.set(this.camera.position.x, this.camera.position.y, this.camera.position.z);
    this.life.update(dt);
    this.princess.body.update(dt, this.t);
    this.locks.update(dt, this.t);
  }
  render() {
    const c = this.camera;
    const ov = this.qs.get('cam');
    if (ov) { const v = ov.split(',').map(Number); c.position.set(v[0], v[1], v[2]); c.lookAt(v[3], v[4], v[5]); if (v[6]) { c.fov = v[6]; c.updateProjectionMatrix(); } }
    else { c.position.copy(this.camPos); c.lookAt(this.camTgt); }
    c.updateMatrixWorld();
    this.shadow.render(this.scene);
    this.post.render(this.scene, c);
  }
  devApi() {
    const g = this;
    return {
      run: (on = true) => { g.devRun = on; },
      advance: (sec, step = 1 / 30) => { for (let t = 0; t < sec; t += step) g.update(step); g.render(); return g.info(); },
      info: () => g.info(),
      game: g,
    };
  }
  info() { return { t: +this.t.toFixed(2) }; }
}

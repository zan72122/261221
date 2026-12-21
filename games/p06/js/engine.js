// Renderer + frame pipeline (updaters -> orb shadow maps -> moon shadow map -> HDR scene -> post).
import { THREE, G, Shadows, NUM_ORB, L_MAIN } from './core.js';
import { Post } from './post.js';

export class Engine {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false });
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.autoClear = true;
    renderer.sortObjects = true;
    renderer.setClearColor(0x000000, 1);
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 4 / 3, 0.05, 80);
    this.camera.position.set(0, 1.7, 8.6);
    this.camera.lookAt(0, 1.9, -1);
    this.post = new Post(renderer);
    this.shadows = new Shadows(renderer, this.scene, opts.shadow || {});
    this.updaters = [];
    this.preShadow = null; this.postShadow = null;
    this.time = 0; this.frameNo = 0;
    this.maxPixelRatio = opts.maxPixelRatio || 2;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    this.scale = 1;        // dynamic resolution scale (0.5..1)
    this.fade = 1;
    this.paused = !!opts.paused;
    this.bg = new THREE.Color(0x05060d);
    this._acc = 0; this._n = 0; this._last = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.cssW = w; this.cssH = h;
    const pr = this.pixelRatio * this.scale;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.floor(w * pr), Math.floor(h * pr), false);
    this.post.setSize(Math.floor(w * pr), Math.floor(h * pr));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  add(fn) { this.updaters.push(fn); return fn; }

  frame(dt) {
    this.time += dt; this.frameNo++;
    G.uTime.value = this.time;
    for (const u of this.updaters) u(dt, this.time);
    const r = this.renderer;
    this.scene.updateMatrixWorld();
    // --- shadow maps ---
    if (this.preShadow) { this.preShadow(); this.scene.updateMatrixWorld(); }
    // the main light's map is redrawn every frame; the two extra lights of the split and the moon take turns
    // (nothing moves fast enough for a one-frame-old map to show), which keeps the geometry load flat on a tablet
    const n = Math.min(G.uOrbCount.value, NUM_ORB);
    const all = this.fullShadows || this.frameNo < 6 || n !== this._lastN; this._lastN = n;
    for (let i = 0; i < n; i++) {
      if (!all && i > 0 && ((this.frameNo + i) & 1)) continue;
      this.shadows.fitOrb(i, G.uOrbPos.value[i]); this.shadows.renderOrb(i);
    }
    if (this.postShadow) { this.postShadow(); this.scene.updateMatrixWorld(); }
    const mc = G.uMoonCol.value;
    if (mc.x + mc.y + mc.z > 1e-4 && (all || (this.frameNo & 1) === 0)) this.shadows.renderMoon();
    // --- main ---
    this.camera.layers.set(L_MAIN);
    r.setRenderTarget(this.post.rtScene);
    r.setClearColor(this.bg, 1);
    r.clear(true, true, false);
    r.render(this.scene, this.camera);
    this.post.finish(this.time, this.fade);
  }

  start() {
    const loop = (ms) => {
      requestAnimationFrame(loop);
      if (this.paused) return;
      const now = ms * 0.001;
      let dt = this._last ? now - this._last : 1 / 60;
      this._last = now;
      const raw = dt;
      dt = Math.min(dt, 1 / 20);
      this.frame(dt);
      // dynamic resolution: keep it smooth on the tablet
      this._acc += raw; this._n++;
      if (this._n >= 40) {
        const avg = this._acc / this._n; this._acc = 0; this._n = 0;
        let s = this.scale;
        if (avg > 1 / 40) s = Math.max(0.5, s * 0.88); else if (avg < 1 / 57 && s < 1) s = Math.min(1, s * 1.06);
        if (Math.abs(s - this.scale) > 0.01) { this.scale = s; this.resize(); }
        this.avgFrame = avg;
      }
    };
    requestAnimationFrame(loop);
  }

  // deterministic stepping for tests / screenshots
  advance(seconds, step = 1 / 30, renderEvery = 0) {
    const n = Math.max(1, Math.round(seconds / step));
    for (let i = 0; i < n; i++) {
      const last = i === n - 1;
      if (last || (renderEvery && i % renderEvery === 0)) { this.fullShadows = true; this.frame(step); this.fullShadows = false; }
      else { this.time += step; this.frameNo++; G.uTime.value = this.time; for (const u of this.updaters) u(step, this.time); }
    }
  }
}

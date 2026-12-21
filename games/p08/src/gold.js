// 金つぎ: ひびの網に沿って溶けた金が流れ、白→橙→赤と光りながら冷えて、鏡のような金の線になる
import { THREE, makeMat, U } from './gl.js';
import { WIN } from './world.js';
import { nearestOnEdge, pointOnEdge } from './fracture.js';
import { lerp, clamp } from './util.js';

const STEP = 0.0065;      // 金の玉の輪の間隔
const NS = 9;             // 断面の頂点数
const FAR = 1e8;

export function goldMaterial() {
  return makeMat({
    name: 'gold', shadow: false, doubleSided: true,
    uniforms: { uPass: { value: 0 }, uCool: { value: 3.2 } },
    vertHead: /* glsl */`attribute float aFill; attribute vec2 aBead; uniform float uCool; varying float vAge; varying vec2 vBead;`,
    vert: /* glsl */`
      float age = uTime - aFill; vAge = age; vBead = aBead;
      float hot = exp(-max(age, 0.0) / uCool);
      // 流れの先はぷっくりふくらみ、溶けているあいだは表面がゆれる
      float bulge = 0.0016 * exp(-max(age, 0.0) * 2.2) + 0.00045 * hot * sin(uTime * 6.0 + position.x * 310.0 + position.y * 270.0);
      P += N * bulge * step(0.0, age);
    `,
    fragHead: /* glsl */`uniform float uPass, uCool; varying float vAge; varying vec2 vBead;`,
    frag: /* glsl */`
      if (vAge < 0.0) discard;
      if (uPass > 0.5) { col = vec3(0.0); }
      else {
        float T = exp(-vAge / uCool);                 // 熱さ 1 → 0
        float melt = smoothstep(0.20, 0.85, T);
        // 溶けた金のゆらぎ / 冷えた金のわずかな槌目
        vec3 wob = vec3(vnoise3(vWP * 260.0 + uTime * 1.6), vnoise3(vWP * 260.0 + 9.0 - uTime * 1.3), vnoise3(vWP * 260.0 + 17.0)) - 0.5;
        vec3 ham = vec3(vnoise3(vWP * 95.0), vnoise3(vWP * 95.0 + 5.0), vnoise3(vWP * 95.0 + 11.0)) - 0.5;
        vec3 Nn = normalize(N + wob * 0.55 * melt + ham * 0.075 * (1.0 - melt));
        Surf s; s.P = vWP; s.N = Nn; s.V = V; s.albedo = vec3(1.0, 0.77, 0.33); s.rough = mix(0.085, 0.30, melt); s.metal = 1.0; s.wrap = vec3(0.0); s.ao = 1.0; s.specK = 1.0;
        vec3 lit = shade(s);
        // 鏡面: まわりの映りこみを強める
        vec3 Rf = reflect(-V, Nn);
        vec3 env = textureCubeLodEXT_(uEnv, Rf, 0.0) * uEnvGain;
        float el = dot(env, vec3(0.3, 0.6, 0.1));
        lit += env * (0.35 + 1.5 * smoothstep(0.05, 0.9, el)) * s.albedo * 0.75 * (1.0 - melt);   // 明るいところほど強く映す（鏡の金らしい明暗の差）
        // 玉のふちは、となりの光るガラスの色をひろう
        float side = pow(1.0 - clamp(abs(Nn.z), 0.0, 1.0), 1.6);
        lit += min(uWinCol, vec3(3.0)) * s.albedo * 0.16 * side * (1.0 - melt);
        // 見る向きで走る細いきらめき
        float gl = pow(max(dot(Nn, normalize(V + vec3(0.25, 0.55, 0.35))), 0.0), 90.0);
        lit += vec3(1.0, 0.90, 0.66) * gl * 1.6 * (1.0 - melt);
        vec3 glow = mix(vec3(1.0, 0.10, 0.015), vec3(1.0, 0.42, 0.07), smoothstep(0.12, 0.45, T));
        glow = mix(glow, vec3(1.0, 0.82, 0.50), smoothstep(0.62, 0.97, T));
        float inten = pow(T, 1.7) * 5.5 * (0.85 + 0.3 * vnoise3(vWP * 90.0 + uTime * 2.0));
        col = lit * (1.0 - 0.7 * melt) + glow * inten;
      }
    `,
  });
}

export class Gold {
  constructor(group, fr, mat) {
    this.fr = fr; this.mat = mat;
    const pos = [], nrm = [], fill = [], bead = [], idx = [];
    const zb = WIN.T / 2 - 0.0012;
    this.E = fr.edges.map((e) => {
      const n = Math.max(2, Math.ceil(e.len / STEP) + 1), base = pos.length / 3;
      const w = (e.kind === 'hair' ? 0.0056 : 0.0098) * 0.5, hgt = e.kind === 'hair' ? 0.0026 : 0.0042;
      const p = [0, 0], p2 = [0, 0], rnd = Math.random();
      for (let k = 0; k < n; k++) {
        const s = (k / (n - 1)) * e.len;
        pointOnEdge(e, s, p); pointOnEdge(e, Math.min(e.len, s + 0.002), p2);
        let tx = p2[0] - p[0], ty = p2[1] - p[1];
        if (s + 0.002 > e.len) { pointOnEdge(e, s - 0.002, p2); tx = p[0] - p2[0]; ty = p[1] - p2[1]; }
        const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const bx = -ty, by = tx;
        // 太さのむら（手仕事の金の線）
        const ww = w * (0.82 + 0.36 * Math.sin(s * 70 + rnd * 20) * Math.sin(s * 23 + rnd * 7) + 0.12 * Math.sin(s * 190 + rnd * 3));
        const taper = e.kind === 'hair' ? Math.min(1, (e.len - s) / 0.03 + 0.25) : 1;
        for (let q = 0; q < NS; q++) {
          const a = (q / (NS - 1)) * Math.PI, c = Math.cos(a), sn = Math.sin(a);
          pos.push(p[0] + bx * c * ww * taper, p[1] + by * c * ww * taper, zb + sn * hgt * taper);
          const nx = bx * c * hgt, ny = by * c * hgt, nz = sn * ww, nl = Math.hypot(nx, ny, nz) || 1;
          nrm.push(nx / nl, ny / nl, nz / nl); fill.push(FAR); bead.push(c, rnd);
        }
        if (k < n - 1) for (let q = 0; q < NS - 1; q++) { const a0 = base + k * NS + q, a1 = a0 + 1, b0 = a0 + NS, b1 = b0 + 1; idx.push(a0, b1, b0, a0, a1, b1); }
      }
      return { e, n, base, t: new Float32Array(n).fill(FAR), c: new Uint8Array(n), done: 0, full: false };
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    this.aFill = new THREE.Float32BufferAttribute(fill, 1); this.aFill.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFill', this.aFill);
    g.setAttribute('aBead', new THREE.Float32BufferAttribute(bead, 2));
    g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.layers.enable(3);
    this.mesh.name = 'gold';
    group.add(this.mesh);
    this.fronts = [];
    this.totalRings = this.E.reduce((a, x) => a + x.n, 0); this.doneRings = 0;
    this.nodeHot = new Uint8Array(fr.nodes.length);
    this.hot = [];           // いま流れている先頭の位置（光らせる用）
    this.dirty = false;
  }

  dispose(group) { group.remove(this.mesh); this.mesh.geometry.dispose(); }
  get progress() { return this.doneRings / this.totalRings; }
  get complete() { return this.doneRings >= this.totalRings; }

  _mark(E, k, time) {
    if (E.c[k]) return false;
    E.c[k] = 1;
    const t = Math.min(E.t[k], time);
    E.t[k] = t; for (let q = 0; q < NS; q++) this.aFill.array[E.base + k * NS + q] = t;
    E.done++; this.doneRings++; if (E.done >= E.n) E.full = true;
    this.dirty = true; return true;
  }
  _filled(E, k) { return E.c[k] === 1; }

  // 点（窓の面の座標）の近くのひびに火を入れる。半径 rad 以内でいちばん近い辺から流しはじめる
  ignite(x, y, rad, time) {
    let n = 0;
    for (const E of this.E) {
      if (E.full) continue;
      const r = nearestOnEdge(E.e, x, y);
      if (r.d > rad) continue;
      const k = Math.round((r.s / E.e.len) * (E.n - 1));
      if (this._filled(E, k, time)) continue;
      this._mark(E, k, time);
      this.fronts.push({ E, k: k, f: 0, dir: 1, v: 0.16 }, { E, k: k, f: 0, dir: -1, v: 0.16 });
      n++;
    }
    return n;
  }
  // 節から、つながる辺へ流しこむ
  _spill(nodeId, time, fromE) {
    if (this.nodeHot[nodeId]) return; this.nodeHot[nodeId] = 1;
    for (const eid of this.fr.nodes[nodeId].edges) {
      const E = this.E[eid]; if (E === fromE || E.full) continue;
      const atA = E.e.a === nodeId, k = atA ? 0 : E.n - 1;
      if (this._filled(E, k, time)) continue;
      this._mark(E, k, time);
      this.fronts.push({ E, k, f: 0, dir: atA ? 1 : -1, v: 0.05 });
    }
  }

  // tip: 毛先の位置（窓の面の座標, null 可）。近くの流れは速く、遠くはゆっくり自分で広がる
  update(time, dt, tip, vSlow = 0.020, vFast = 0.24) {
    this.hot.length = 0;
    const p = [0, 0];
    for (let i = this.fronts.length - 1; i >= 0; i--) {
      const fnt = this.fronts[i], E = fnt.E;
      const s = (fnt.k / (E.n - 1)) * E.e.len;
      pointOnEdge(E.e, s, p);
      let target = vSlow;
      if (tip) { const d = Math.hypot(p[0] - tip[0], p[1] - tip[1]); target = lerp(vFast, vSlow, clamp((d - 0.05) / 0.16, 0, 1)); }
      fnt.v += (target - fnt.v) * Math.min(1, dt * 5);
      const ringLen = E.e.len / (E.n - 1);
      fnt.f += (fnt.v * dt) / ringLen;
      let dead = false;
      while (fnt.f >= 1 && !dead) {
        fnt.f -= 1; const nk = fnt.k + fnt.dir;
        if (nk < 0 || nk >= E.n) { this._spill(nk < 0 ? E.e.a : E.e.b, time, E); dead = true; break; }
        if (this._filled(E, nk, time)) { dead = true; break; }
        this._mark(E, nk, time); fnt.k = nk;
      }
      if (!dead) {
        // 次の輪に「もうすぐ届く時刻」を入れて、先頭がなめらかに進むようにする
        const nk = fnt.k + fnt.dir;
        if (nk >= 0 && nk < E.n) {
          if (!this._filled(E, nk, time)) { const eta = time + ((1 - fnt.f) * ringLen) / Math.max(1e-4, fnt.v); E.t[nk] = eta; for (let q = 0; q < NS; q++) this.aFill.array[E.base + nk * NS + q] = eta; this.dirty = true; }
          else dead = true;
        } else if (fnt.f > 0.999) { this._spill(nk < 0 ? E.e.a : E.e.b, time, E); dead = true; }
        this.hot.push([p[0], p[1], fnt.v]);
      }
      if (dead) this.fronts.splice(i, 1);
    }
    // 予約していた輪で時刻が来たものを数える
    if (this.dirty) { this.aFill.needsUpdate = true; this.dirty = false; return true; }
    return this.fronts.length > 0;
  }

  // すべて冷えた金にする（前の夜のぶんを作り直すとき）
  fillAll(time) { for (const E of this.E) for (let k = 0; k < E.n; k++) this._mark(E, k, time); this.aFill.needsUpdate = true; this.fronts.length = 0; }
  // まだ金の入っていない辺の上の点（自動でなぞるとき用）
  nextTarget(x, y) {
    let best = null, bd = 1e9;
    for (const E of this.E) {
      if (E.full) continue;
      for (let k = 0; k < E.n; k += 3) if (!E.c[k]) { const p = pointOnEdge(E.e, (k / (E.n - 1)) * E.e.len, [0, 0]); const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = p; } }
    }
    return best;
  }
}

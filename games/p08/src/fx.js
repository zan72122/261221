// 小さな立体の粒: きらめき（八面体）と、光の中にただようほこり
import { THREE, makeMat } from './gl.js';
import { rng } from './util.js';

export class Sparks {
  constructor(scene, n = 260) {
    this.n = n;
    const mat = makeMat({ name: 'spark', shadow: false, noLight: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      frag: `float f = 0.35 + 0.65 * pow(abs(dot(N, V)), 2.0); col = vICol * f; alpha = 1.0;` });
    this.mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), mat, n);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.mesh.frustumCulled = false; scene.add(this.mesh);
    this.p = []; for (let i = 0; i < n; i++) this.p.push({ life: 0, max: 1, pos: new THREE.Vector3(), vel: new THREE.Vector3(), col: new THREE.Color(), size: 0.004, g: 0, spin: 0, ax: new THREE.Vector3(0, 1, 0), drag: 1 });
    this.next = 0; this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this.R = rng(99);
    this.update(0, 0);
  }
  emit(pos, vel, col, life, size, g = 0.6, drag = 1.2) {
    const p = this.p[this.next]; this.next = (this.next + 1) % this.n;
    p.pos.copy(pos); p.vel.copy(vel); p.col.copy(col); p.life = p.max = life; p.size = size; p.g = g; p.drag = drag;
    p.ax.set(this.R.range(-1, 1), this.R.range(-1, 1), this.R.range(-1, 1)).normalize(); p.spin = this.R.range(3, 9);
  }
  // 点のまわりにぱっと散らす
  burst(pos, n, speed, col, life = 0.9, size = 0.006, up = 0.5, g = 0.9) {
    const v = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      v.set(this.R.range(-1, 1), this.R.range(-1, 1) + up, this.R.range(-1, 1)).normalize().multiplyScalar(speed * this.R.range(0.35, 1));
      c.copy(col).multiplyScalar(this.R.range(0.6, 1.4));
      this.emit(pos, v, c, life * this.R.range(0.6, 1.2), size * this.R.range(0.5, 1.3), g);
    }
  }
  update(time, dt) {
    const m = this.mesh, ic = m.instanceColor;
    for (let i = 0; i < this.n; i++) {
      const p = this.p[i];
      if (p.life > 0) {
        p.life -= dt; p.vel.y -= p.g * dt; p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt)); p.pos.addScaledVector(p.vel, dt);
        const k = Math.max(0, p.life / p.max), tw = 0.6 + 0.4 * Math.sin(time * 25 + i);
        this._q.setFromAxisAngle(p.ax, time * p.spin + i);
        const s = p.size * Math.min(1, k * 2.5) * tw; this._s.set(s, s * 1.6, s);
        this._m.compose(p.pos, this._q, this._s); m.setMatrixAt(i, this._m);
        ic.setXYZ(i, p.col.r * k, p.col.g * k, p.col.b * k);
      } else { this._s.set(0, 0, 0); this._m.compose(p.pos, this._q, this._s); m.setMatrixAt(i, this._m); }
    }
    m.instanceMatrix.needsUpdate = true; ic.needsUpdate = true;
  }
}

// 部屋にただようほこり。窓の光の中にいるときだけ色づいて見える
export function buildMotes(scene, box, n = 150) {
  const R = rng(4242);
  const mat = makeMat({
    name: 'mote', shadow: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,   // 光っているときだけ見える（暗いほこりは見せない）
    vertHead: `attribute vec4 aMote;`,
    vert: /* glsl */`
      // その場でゆっくりただよう（頂点シェーダで動かす）
      vec3 o = vec3(MM[3][0], MM[3][1], MM[3][2]);
      float ph = aMote.x * 6.283;
      vec3 drift = vec3(sin(uTime * 0.21 * aMote.y + ph), sin(uTime * 0.17 * aMote.z + ph * 1.7) * 0.6 + 0.08 * sin(uTime * 0.05 + ph), cos(uTime * 0.19 * aMote.w + ph * 2.3)) * 0.11;
      MM[3][0] += drift.x; MM[3][1] += drift.y; MM[3][2] += drift.z;
    `,
    frag: /* glsl */`
      vec3 l = winLight(vWP);
      for (int i = 0; i < NPL; i++) { vec3 d = uPLPos[i] - vWP; float d2 = dot(d, d); float r = uPLCol[i].a; float att = 1.0 / (1.0 + d2 / (r * r)); l += uPLCol[i].rgb * att * att * 0.25; }
      col = l * 2.6 * (0.5 + 0.5 * abs(dot(N, V))) + (uAmbTop + uAmbBot) * 0.12;
      col *= smoothstep(0.35, 0.9, length(vWP - cameraPosition));   // カメラのすぐ前では消す（顔のアップにかぶらない）
      alpha = 1.0;
    `,
  });
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.OctahedronGeometry(1, 0));
  const am = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { am[i * 4] = R(); am[i * 4 + 1] = R.range(0.5, 1.5); am[i * 4 + 2] = R.range(0.5, 1.5); am[i * 4 + 3] = R.range(0.5, 1.5); }
  g.setAttribute('aMote', new THREE.InstancedBufferAttribute(am, 4));
  const mesh = new THREE.InstancedMesh(g, mat, n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  for (let i = 0; i < n; i++) {
    p.set(R.range(box[0], box[3]), R.range(box[1], box[4]), R.range(box[2], box[5]));
    e.set(R.range(0, 6), R.range(0, 6), R.range(0, 6)); q.setFromEuler(e);
    const sz = R.range(0.0012, 0.0032); s.set(sz, sz, sz);
    m.compose(p, q, s); mesh.setMatrixAt(i, m);
  }
  mesh.frustumCulled = false; scene.add(mesh);
  return mesh;
}

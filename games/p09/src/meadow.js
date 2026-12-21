// 塔の下の草原: もつれ風でねじれた草（灰色がかった緑）が、髪の毛先が触れるとほどけてまっすぐな緑にもどり、花が咲く。
// 咲いた花は残る（保存される）。草も花も立体（草は折り目のある細い葉、花は花びら・がく・茎）
import { THREE, makeMat, GLSL_COMMON, rng } from './gl.js';
import { ROOM } from './room.js';
import { newPathOut } from './path.js';

export const NBLADE = 3600, NFLOWER = 520;
const FLOWER_COLS = [[1.0, 0.45, 0.66], [1.0, 0.86, 0.30], [0.62, 0.52, 1.0], [1.0, 1.0, 1.0], [0.46, 0.74, 1.0], [1.0, 0.60, 0.30]];

function bladeGeometry() {
  const N = 6, pos = [], idx = [];
  for (let i = 0; i <= N; i++) { const t = i / N; for (const x of [-1, 0, 1]) pos.push(x, t, x === 0 ? 1 : 0); }
  for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) { const a = i * 3 + k, b = a + 3; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}
// 花: 茎(kind 0) + がく(1) + 花びら6枚(2) + まんなか(3)。花びらは開く角度を頂点で持つ
function flowerGeometry() {
  const pos = [], nrm = [], kind = [], pet = [], idx = [];
  const add = (g, k, petalA = 0) => {
    const base = pos.length / 3, P = g.attributes.position.array, Nn = g.attributes.normal.array;
    for (let i = 0; i < P.length / 3; i++) { pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); nrm.push(Nn[i * 3], Nn[i * 3 + 1], Nn[i * 3 + 2]); kind.push(k); pet.push(petalA); }
    for (const v of g.index.array) idx.push(base + v);
  };
  const stem = new THREE.CylinderGeometry(0.006, 0.008, 1, 6, 4, true); stem.translate(0, 0.5, 0); add(stem, 0);
  const cal = new THREE.SphereGeometry(0.010, 10, 6, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5); add(cal, 1);
  for (let k = 0; k < 6; k++) {
    const p = new THREE.SphereGeometry(1, 10, 6); p.scale(0.011, 0.0025, 0.022); p.translate(0, 0, 0.020);
    add(p, 2, (k / 6) * Math.PI * 2);
  }
  const c = new THREE.SphereGeometry(0.008, 12, 8); c.scale(1, 0.6, 1); add(c, 3);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1)); g.setAttribute('aPet', new THREE.Float32BufferAttribute(pet, 1)); g.setIndex(idx);
  return g;
}

const GROUND_VS = `varying vec3 vW; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;

export class Meadow {
  constructor() {
    const g = ROOM.ground, R = rng(77);
    this.group = new THREE.Group();
    this.uBloomR = { value: 0 };
    // 地面（塔のまわり）: 草の色のむら、塔の根もとの影、遠くはかすむ
    const ground = new THREE.Mesh(new THREE.CircleGeometry(78, 96).rotateX(-Math.PI / 2).translate(ROOM.c.x, g, ROOM.c.z), makeMat({
      uniforms: { uRC: { value: ROOM.c }, uBloomR: this.uBloomR },
      vertexShader: GROUND_VS,
      fragmentShader: /* glsl */`${GLSL_COMMON} uniform vec3 uRC; uniform float uBloomR; varying vec3 vW;
        void main(){
          vec2 q = vW.xz; float r = length(q - uRC.xz);
          float n = fbm2(q * 0.35), n2 = vnoise2(q * 3.0);
          vec3 dull = mix(vec3(0.30, 0.34, 0.20), vec3(0.40, 0.42, 0.26), n);
          vec3 lush = mix(vec3(0.24, 0.50, 0.14), vec3(0.42, 0.62, 0.18), n);
          vec3 alb = mix(dull, lush, uBloomR) * (0.85 + 0.25 * n2);
          vec3 nn = vec3(0.0, 1.0, 0.0);
          float sh = sunShadow(vW, nn, 2.0);
          float base = smoothstep(${(ROOM.rOut).toFixed(2)}, ${(ROOM.rOut + 1.2).toFixed(2)}, r);
          vec3 c = alb * (uSunCol * saturate(dot(nn, uSunDir)) * 0.55 * sh + ambientLight(nn) * 1.1) * mix(0.55, 1.0, base);
          float far = saturate((r - 12.0) / 60.0);
          c = mix(c, vec3(0.74, 0.80, 0.80), far * 0.6);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    ground.userData.noShadow = true;
    this.group.add(ground);
    // 草の葉: 窓の下の扇形
    const bg = bladeGeometry();
    const iA = new Float32Array(NBLADE * 4), iB = new Float32Array(NBLADE * 4);
    this.blades = [];
    const ax = ROOM.winPhi;
    for (let i = 0; i < NBLADE; i++) {
      const a = ax + (R() - 0.5) * 2.2, rr = ROOM.rOut + 0.15 + Math.pow(R(), 0.8) * 7.5;
      const x = ROOM.c.x + Math.sin(a) * rr, z = ROOM.c.z + Math.cos(a) * rr;
      iA.set([x, z, R() * Math.PI * 2, 0.16 + 0.20 * R()], i * 4);
      iB.set([1e5, R(), R(), R()], i * 4);
      this.blades.push({ x, z, done: false });
    }
    bg.setAttribute('iA', new THREE.InstancedBufferAttribute(iA, 4)); bg.setAttribute('iB', new THREE.InstancedBufferAttribute(iB, 4)); bg.instanceCount = NBLADE;
    this.bladeB = iB; this.bladeGeo = bg;
    const bladeMat = makeMat({
      side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        ${GLSL_COMMON}
        attribute vec4 iA, iB; varying vec3 vN, vW; varying float vT, vK, vS;
        void main(){
          float t = position.y, x = position.x;
          float k = smoothstep(iB.x, iB.x + 1.8, uTime);          // ほどけ具合
          float h = iA.w * mix(0.62, 1.0, k);
          float w = 0.011 * (1.0 - t * 0.85) * mix(0.8, 1.0, k);
          // もつれ: 葉がねじれて、横へ倒れてまるまる。ほどけるとまっすぐ、風でゆれる
          float tw = (1.0 - k) * (4.5 + 3.0 * iB.y) * t;
          float c = cos(tw), s = sin(tw);
          vec3 lp = vec3(x * w * c - position.z * 0.004 * s, t * h, x * w * s + position.z * 0.004 * c);
          float bend = mix(1.3 + iB.z, 0.25 + 0.2 * iB.z, k) * t * t;
          float curl = (1.0 - k) * sin(t * 6.0 + iB.w * 6.0) * 0.04 * t;
          float ya = iA.z, cy = cos(ya), sy = sin(ya);
          vec3 lean = vec3(cy, 0.0, sy);
          float sway = sin(uTime * 1.6 + iA.x * 0.9 + iA.y * 0.7) * 0.06 * t * t * (0.4 + k);
          vec3 p = vec3(iA.x, ${ROOM.ground.toFixed(3)}, iA.y);
          vec3 dirS = vec3(-sy, 0.0, cy);
          p += dirS * lp.x + vec3(0.0, lp.y, 0.0) + lean * (lp.z + bend * h * 0.8 + curl + sway * h) ;
          p.y -= bend * h * 0.35;
          vec3 n = normalize(cross(vec3(0.0, 1.0, 0.0) + lean * bend, dirS) + vec3(0.0, 0.3, 0.0));
          vW = p; vN = n; vT = t; vK = k; vS = iB.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        ${GLSL_COMMON}
        varying vec3 vN, vW; varying float vT, vK, vS;
        void main(){
          vec3 n = normalize(vN), v = normalize(cameraPosition - vW); if (dot(n, v) < 0.0) n = -n;
          vec3 dull = mix(vec3(0.36, 0.38, 0.24), vec3(0.46, 0.44, 0.30), vS);
          vec3 lush = mix(vec3(0.22, 0.56, 0.12), vec3(0.50, 0.74, 0.16), vS);
          vec3 alb = mix(dull, lush, vK) * mix(0.45, 1.0, vT);
          float sh = sunShadow(vW, n, 2.0);
          vec3 c = alb * (uSunCol * saturate(dot(n, uSunDir) * 0.6 + 0.4) * 0.5 * sh + ambientLight(n));
          c += alb * uSunCol * 0.35 * pow(saturate(dot(-v, uSunDir)), 3.0) * vT * sh;     // 透ける光
          c += vec3(1.0, 0.95, 0.7) * pow(saturate(dot(reflect(-v, n), uSunDir)), 30.0) * 0.25 * vK * sh;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.bladeMesh = new THREE.Mesh(bg, bladeMat); this.bladeMesh.frustumCulled = false; this.bladeMesh.userData.noShadow = true;
    this.group.add(this.bladeMesh);
    // 花
    const fg = flowerGeometry();
    const fA = new Float32Array(NFLOWER * 4), fB = new Float32Array(NFLOWER * 4), fC = new Float32Array(NFLOWER * 4);
    this.flowers = [];
    for (let i = 0; i < NFLOWER; i++) {
      const a = ax + (R() - 0.5) * 2.1, rr = ROOM.rOut + 0.3 + Math.pow(R(), 0.85) * 7.2;
      const x = ROOM.c.x + Math.sin(a) * rr, z = ROOM.c.z + Math.cos(a) * rr;
      const col = FLOWER_COLS[Math.floor(R() * FLOWER_COLS.length)];
      fA.set([x, z, 0.20 + 0.18 * R(), 1e5], i * 4);
      fB.set([col[0], col[1], col[2], 3.0 + 1.6 * R()], i * 4);
      fC.set([R() * Math.PI * 2, R(), R(), 0], i * 4);
      this.flowers.push({ x, z, done: false });
    }
    fg.setAttribute('iA', new THREE.InstancedBufferAttribute(fA, 4)); fg.setAttribute('iB', new THREE.InstancedBufferAttribute(fB, 4)); fg.setAttribute('iC', new THREE.InstancedBufferAttribute(fC, 4));
    fg.instanceCount = NFLOWER;
    this.flowerA = fA; this.flowerGeo = fg;
    const flowerMat = makeMat({
      vertexShader: /* glsl */`
        ${GLSL_COMMON}
        attribute vec4 iA, iB, iC; attribute float aKind, aPet;
        varying vec3 vN, vW, vC; varying float vKind, vOpen;
        void main(){
          float age = uTime - iA.w;
          float grow = smoothstep(0.0, 1.2, age), open = smoothstep(0.7, 2.2, age);
          float pop = 1.0 + 0.25 * sin(clamp((age - 0.7) / 1.5, 0.0, 1.0) * 3.14159);
          float H = iA.z * grow;
          vec3 base = vec3(iA.x, ${ROOM.ground.toFixed(3)}, iA.y);
          float sway = sin(uTime * 1.4 + iA.x * 1.3 + iA.y) * 0.02;
          vec3 top = base + vec3(sway, H, sway * 0.6);
          vec3 p, n = normal;
          float sc = iB.w * grow * pop;
          if (aKind < 0.5) {             // 茎
            p = base + vec3(position.x, 0.0, position.z) + vec3(sway * position.y * position.y, position.y * H, sway * 0.6 * position.y * position.y);
          } else {
            vec3 lp = position;
            if (aKind > 1.5 && aKind < 2.5) {
              // 花びら: つぼみ（上を向いて閉じる）→ ひらく
              float tilt = mix(1.35, 0.18 + 0.12 * iC.y, open);
              float cx = cos(tilt), sx = sin(tilt);
              lp = vec3(lp.x, lp.y * cx + lp.z * sx, -lp.y * sx + lp.z * cx);
              n = vec3(n.x, n.y * cx + n.z * sx, -n.y * sx + n.z * cx);
              float a = aPet + iC.x, ca = cos(a), sa = sin(a);
              lp = vec3(lp.x * ca + lp.z * sa, lp.y, -lp.x * sa + lp.z * ca);
              n = vec3(n.x * ca + n.z * sa, n.y, -n.x * sa + n.z * ca);
            }
            p = top + lp * sc;
          }
          vW = p; vN = n; vKind = aKind; vC = iB.rgb; vOpen = open;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0) * step(0.0, age) + vec4(0.0, 0.0, -2.0, 1.0) * (1.0 - step(0.0, age));
        }`,
      fragmentShader: /* glsl */`
        ${GLSL_COMMON}
        varying vec3 vN, vW, vC; varying float vKind, vOpen;
        void main(){
          vec3 n = normalize(vN), v = normalize(cameraPosition - vW); if (dot(n, v) < 0.0) n = -n;
          vec3 alb = vKind < 1.5 ? vec3(0.25, 0.52, 0.14) : vKind < 2.5 ? mix(vec3(0.45, 0.70, 0.30), vC, vOpen) : vec3(1.0, 0.80, 0.25);
          float sh = sunShadow(vW, n, 2.0);
          vec3 c = alb * (uSunCol * saturate(dot(n, uSunDir) * 0.6 + 0.4) * 0.55 * sh + ambientLight(n) * 1.1);
          if (vKind > 1.5 && vKind < 2.5) c += alb * uSunCol * 0.4 * pow(saturate(dot(-v, uSunDir)), 2.0) * sh;   // 花びらが透ける
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.flowerMesh = new THREE.Mesh(fg, flowerMat); this.flowerMesh.frustumCulled = false; this.flowerMesh.userData.noShadow = true;
    this.group.add(this.flowerMesh);
    this.o = newPathOut();
    this.nBloom = 0;
  }
  // 地面の道すじ（毛先が通る）に、草と花の位置を写す: w（道にそった距離）と lat（横のずれ）
  mapPath(path, s0) {
    const o = this.o, pts = [];
    for (let s = s0; s <= path.length; s += 0.05) { path.eval(s, o); pts.push([s, o.p.x, o.p.z, o.s.x, o.s.z]); }
    const map = (e) => {
      let best = 1e9, bw = 0, bl = 0;
      for (const [s, x, z, sx, sz] of pts) { const dx = e.x - x, dz = e.z - z, d = dx * dx + dz * dz; if (d < best) { best = d; bw = s; bl = dx * sx + dz * sz; } }
      e.w = bw; e.lat = bl; e.far = Math.sqrt(best);
    };
    this.blades.forEach(map); this.flowers.forEach(map);
    this.s0 = s0;
  }
  // 毛先の位置（道にそった距離 front）まで、毛の広がり fanW(w) の内側を咲かせる
  touch(front, fanW, time) {
    let ch = 0, chF = 0;
    for (let i = 0; i < this.blades.length; i++) {
      const e = this.blades[i]; if (e.done || e.w > front) continue;
      if (Math.abs(e.lat) < fanW(e.w) + 0.25 && (e.w < this.s0 + 0.2 ? e.far < 1.0 : true)) { e.done = true; this.bladeB[i * 4] = time + Math.random() * 0.5; ch++; }
    }
    for (let i = 0; i < this.flowers.length; i++) {
      const e = this.flowers[i]; if (e.done || e.w > front) continue;
      if (Math.abs(e.lat) < fanW(e.w) + 0.15) { e.done = true; this.flowerA[i * 4 + 3] = time + 0.3 + Math.random() * 1.2; chF++; this.nBloom++; }
    }
    if (ch) this.bladeGeo.attributes.iB.needsUpdate = true;
    if (chF) this.flowerGeo.attributes.iA.needsUpdate = true;
    this.uBloomR.value = Math.min(1, this.nBloom / 220);
    return chF;
  }
  // もつれ風: まだ花のない草はまたねじれる（咲いた花と、そのまわりの草は残る）
  tangleAgain() {
    for (let i = 0; i < this.blades.length; i++) { const e = this.blades[i]; if (!e.done) continue; let keep = false; for (const f of this.flowers) if (f.done && (f.x - e.x) ** 2 + (f.z - e.z) ** 2 < 0.09) { keep = true; break; } if (!keep) { e.done = false; this.bladeB[i * 4] = 1e5; } }
    this.bladeGeo.attributes.iB.needsUpdate = true;
  }
  // 保存: 咲いた花の番号
  save() { const a = []; this.flowers.forEach((f, i) => { if (f.done) a.push(i); }); return a; }
  load(list, time) {
    for (const i of list || []) {
      const f = this.flowers[i]; if (!f || f.done) continue; f.done = true; this.flowerA[i * 4 + 3] = time - 10; this.nBloom++;
      this.blades.forEach((e, j) => { if (!e.done && (f.x - e.x) ** 2 + (f.z - e.z) ** 2 < 0.09) { e.done = true; this.bladeB[j * 4] = time - 10; } });
    }
    this.flowerGeo.attributes.iA.needsUpdate = true; this.bladeGeo.attributes.iB.needsUpdate = true;
    this.uBloomR.value = Math.min(1, this.nBloom / 220);
  }
}

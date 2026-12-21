// env_tree.js — 雲海から伸びる巨木の枝（5本）: 節くれだった幹・小枝・立体の花と葉・舞う花びら / 小塔の蔦の葉と花
import { THREE, atmo, LAYOUT, surf, GLSL, patchStd, mulberry32, clamp, lerp, smoothstep } from './core.js';
import { Geo, tube, icoSphere } from './env_geo.js';
import { SEA_GLSL, CLOUD_SINK_GLSL } from './env_clouds.js';

const V3 = THREE.Vector3;
const C = (hex) => new THREE.Color(hex);
const UP = new V3(0, 1, 0);
const R_TIP = 0.165;        // 枝先（髪を掛ける所）の半径 → 直径0.33m

export function createTree(G, group, clouds, tower) {
  const rnd = mulberry32(8128);
  const rr = (a, b) => a + (b - a) * rnd();
  const rdir = () => { const y = rr(-1, 1), a = rr(0, Math.PI * 2), s = Math.sqrt(1 - y * y); return new V3(Math.cos(a) * s, y, Math.sin(a) * s); };
  // Σ からの符号つき距離（+ がカメラ側）
  const sdSigma = (p) => { const ox = p.x - surf.Q.x, oz = p.z - surf.Q.z; return ox * surf.n.x + oz * surf.n.z - surf.w(ox * surf.d.x + oz * surf.d.z); };
  const bez = (a, b, c, d, t) => { const s = 1 - t; return new V3().addScaledVector(a, s * s * s).addScaledVector(b, 3 * s * s * t).addScaledVector(c, 3 * s * t * t).addScaledVector(d, t * t * t); };
  const basisM = (p, z, size, spin, sx = 1) => {      // +z を法線 z に向ける
    const x = new V3().crossVectors(Math.abs(z.y) < 0.95 ? UP : new V3(1, 0, 0), z).normalize(), y = new V3().crossVectors(z, x);
    const cs = Math.cos(spin), sn = Math.sin(spin), X = x.clone().multiplyScalar(cs).addScaledVector(y, sn), Y = new V3().crossVectors(z, X);
    return new THREE.Matrix4().makeBasis(X.multiplyScalar(size * sx), Y.multiplyScalar(size), z.clone().multiplyScalar(size)).setPosition(p);
  };
  const leafM = (p, axis, size, wide = 1) => {        // +y を葉の長さ方向 axis に向ける
    const r = rdir(), z = r.addScaledVector(axis, -r.dot(axis)).normalize(), x = new V3().crossVectors(axis, z);
    return new THREE.Matrix4().makeBasis(x.multiplyScalar(size * wide), axis.clone().multiplyScalar(size), z.multiplyScalar(size)).setPosition(p);
  };

  // ---------------------------------------------------------------- 揺れ（shake）の共有ユニフォーム
  const shakeV = []; for (let k = 0; k < 6; k++) shakeV.push(new V3());
  const tu = { uShakeV: { value: shakeV }, uShakeE: { value: [0, 0, 0, 0, 0, 0] } };

  const gWood = new Geo();
  const blossoms = [], leaves = [], cores = [];
  const limbs = [];
  const barkA = C('#4a352d'), barkB = C('#6e4d42'), barkT = new THREE.Color();
  const barkCol = (t) => barkT.copy(barkA).lerp(barkB, clamp(t, 0, 1)).clone();
  const _t = new V3();
  const setFlex = (start, limb) => { for (let k = start; k < gWood.count; k++) { gWood.uv[k * 2] = limb.id; gWood.uv[k * 2 + 1] = limb.flex(_t.set(gWood.p[k * 3], gWood.p[k * 3 + 1], gWood.p[k * 3 + 2])); } };

  const petalTints = ['#ffd9e6', '#ffc4d9', '#ffb3cf', '#ffe9f0', '#ffa9c8'].map(C);
  const coreTints = ['#f08db0', '#ec7ea6', '#f49cbb', '#e56f9b'].map(C);
  const leafTints = ['#8fae4e', '#a9b85a', '#b98f55', '#7da14a'].map(C);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
  const vary = (c, v = 0.08) => { const o = c.clone(), k = 1 + rr(-v, v); o.r *= k; o.g *= k; o.b *= k; return o; };

  // 花のかたまり（芯の丸い塊 + 表面の立体の花 + 葉）
  function addCluster(limb, c0, R) {
    const c = c0.clone();
    const s = sdSigma(c) + R;                       // Σ より手前(コース側)へ出さない
    if (s > -0.3) c.addScaledVector(surf.n, -(s + 0.3));
    const dA = c.distanceTo(limb.A);                // 枝先のまわりは空けておく（髪を巻く所）
    if (dA < R + 1.05) R = dA - 1.05;
    if (R < 0.3) return;
    const sy = rr(0.72, 0.86), ph = rr(0, 6.28), fx = limb.flex(c), bid = limb.id;
    cores.push({ m: new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromAxisAngle(UP, rr(0, 6.28)), new V3(R, R * sy, R)), c: vary(pick(coreTints), 0.06), sw: [ph, bid, 1, fx] });
    limb.clusters.push({ c, R });
    const nB = Math.round(7 + R * 12);
    for (let i = 0; i < nB; i++) {
      const d = rdir(); if (d.y < -0.3) d.y *= -0.6; d.normalize();
      const p = new V3(c.x + d.x * R, c.y + d.y * R * sy, c.z + d.z * R);
      const nrm = new V3(d.x, d.y / sy, d.z).normalize().addScaledVector(rdir(), 0.3).normalize();
      blossoms.push({ m: basisM(p, nrm, rr(0.3, 0.45), rr(0, 6.28)), c: vary(pick(petalTints), 0.05), sw: [ph + rr(-0.6, 0.6), bid, 1, fx] });
    }
    const nL = 4 + (rnd() < 0.5 ? 1 : 0);
    for (let i = 0; i < nL; i++) {
      const d = rdir(); d.y = -Math.abs(d.y) * 0.7 - 0.05; d.normalize();
      const p = new V3(c.x + d.x * R * 0.86, c.y + d.y * R * sy * 0.86, c.z + d.z * R * 0.86);
      leaves.push({ m: leafM(p, d.clone().addScaledVector(UP, -0.35).normalize(), rr(0.34, 0.5), 1), c: vary(pick(leafTints), 0.1), sw: [ph + rr(-0.6, 0.6), bid, 1.3, fx] });
    }
  }
  function addLoose(limb, p, n) {
    if (p.distanceTo(limb.A) < 0.95 || sdSigma(p) > -0.35) return;
    const fx = limb.flex(p), ph = rr(0, 6.28);
    for (let i = 0; i < n; i++) {
      const q = p.clone().addScaledVector(rdir(), rr(0.04, 0.16));
      if (rnd() < 0.6) blossoms.push({ m: basisM(q, rdir().addScaledVector(UP, 0.8).normalize(), rr(0.24, 0.36), rr(0, 6.28)), c: vary(pick(petalTints), 0.05), sw: [ph + i, limb.id, 1, fx] });
      else leaves.push({ m: leafM(q, rdir().addScaledVector(UP, 0.2).normalize(), rr(0.28, 0.42)), c: vary(pick(leafTints), 0.1), sw: [ph + i, limb.id, 1.3, fx] });
    }
  }

  // 小枝 → 細枝 → 花のかたまり
  function buildSub(limb, P0, dir, L, r0, big) {
    const n = 11, pts = [], perp = new V3().crossVectors(dir, UP); if (perp.lengthSq() < 1e-3) perp.set(1, 0, 0); perp.normalize();
    const wa = rr(0.05, 0.1) * L, wf = rr(4, 7), wp = rr(0, 6.28), rEnd = 0.035, rAt = (t) => lerp(r0, rEnd, Math.pow(t, 0.8));
    for (let k = 0; k <= n; k++) { const t = k / n; pts.push(P0.clone().addScaledVector(dir, L * t).addScaledVector(UP, 0.24 * L * t * t).addScaledVector(perp, wa * Math.sin(t * wf + wp) * t)); }
    let start = gWood.count;
    tube(gWood, pts, (t, a) => rAt(t) * (1 + 0.09 * Math.sin(a * 3 + t * 13 + wp)), 7, (t) => barkCol(0.45 + 0.5 * t), { capEnd: true });
    setFlex(start, limb);
    const nT = big ? 3 : 2 + (rnd() < 0.35 ? 1 : 0);
    for (let q = 0; q < nT; q++) {
      const t = lerp(0.42, 0.9, (q + rr(0.2, 0.8)) / nT), k = clamp(Math.round(t * n), 1, n - 1);
      const tg = pts[k + 1].clone().sub(pts[k - 1]).normalize();
      const d2 = rdir(); d2.addScaledVector(tg, -d2.dot(tg)).normalize().addScaledVector(UP, 0.6).addScaledVector(tg, 0.5).normalize();
      const L2 = rr(0.7, 1.3) * (big ? 1.2 : 1), tp = [];
      for (let i = 0; i <= 5; i++) { const tt = i / 5; tp.push(pts[k].clone().addScaledVector(d2, L2 * tt).addScaledVector(UP, 0.2 * L2 * tt * tt)); }
      const rt0 = Math.min(rAt(t) * 0.65, 0.075);
      start = gWood.count;
      tube(gWood, tp, (tt) => lerp(rt0, 0.016, tt), 5, () => barkCol(1), { capEnd: true });
      setFlex(start, limb);
      addCluster(limb, tp[5], rr(0.42, 0.62) * (big ? 1.2 : 1));
      addLoose(limb, tp[2 + Math.floor(rnd() * 2)], 3);
    }
    addCluster(limb, pts[n], big ? rr(0.82, 1.02) : rr(0.58, 0.8));
    addLoose(limb, pts[7], 2);
  }

  // ---------------------------------------------------------------- 5本の大枝
  const SPEC = LAYOUT.branches || [[4, -1.5], [13, 2.5], [21, -3.0], [30, 3.5], [38, 0.5]];
  const SIDE = [1, -1, 1, -1, 1];
  const BASE_Y = LAYOUT.cloudTop - 2.8;
  SPEC.forEach(([u, y], id) => {
    const A = surf.point(u, y), dw = surf.dw(u);
    const T = new V3().copy(surf.d).addScaledVector(surf.n, dw).normalize();
    const N = new V3().copy(surf.n).addScaledVector(surf.d, -dw).normalize();
    const H = y - BASE_Y, side = SIDE[id];
    const B = A.clone().addScaledVector(N, -(3.0 + 0.36 * H)).addScaledVector(T, side * (1.2 + 0.22 * H)); B.y = BASE_Y;
    const DA = N.clone().multiplyScalar(0.95).addScaledVector(UP, -0.14).addScaledVector(T, -side * 0.2).normalize();
    const P1 = B.clone().addScaledVector(UP, H * 0.64).addScaledVector(T, -side * 0.9).addScaledVector(N, -0.9);
    const P2 = A.clone().addScaledVector(DA, -(1.8 + 0.28 * H));
    const limb = { id, A, B, T, N, clusters: [], L: A.distanceTo(B), x: 0, v: 0, e: 0, emit: 0, sdir: new V3(rr(-0.4, 0.4), 1, rr(-0.4, 0.4)).normalize() };
    limb.flex = (p) => { const f = clamp(p.distanceTo(B) / limb.L, 0, 1.25); return f * f; };
    limbs.push(limb);

    // 幹の中心線: ベジエ + うねり（両端では0）→ 先端は上へ巻くかぎ
    const NS = 36, pts = [], rad = [], amp = [];
    const w1 = rr(0.3, 0.55), w2 = rr(0.2, 0.4), f1 = rr(5.5, 8), f2 = rr(9, 13), ph1 = rr(0, 6.28), ph2 = rr(0, 6.28);
    const rBase = 0.62 + 0.035 * H;
    for (let k = 0; k <= NS; k++) {
      const s = k / NS, e = Math.sin(Math.PI * s) * (1 - 0.35 * s), p = bez(B, P1, P2, A, s);
      p.addScaledVector(T, w1 * e * Math.sin(s * f1 + ph1)).addScaledVector(N, w2 * e * Math.sin(s * f2 + ph2)).addScaledVector(UP, 0.25 * e * Math.sin(s * f2 * 0.8 + ph1));
      pts.push(p); rad.push(lerp(rBase, R_TIP, Math.pow(s, 0.72)) + 0.45 * Math.exp(-s * 16)); amp.push(1 - 0.8 * smoothstep(0.8, 0.95, s));
    }
    const dirA = pts[NS].clone().sub(pts[NS - 1]).normalize();
    const axis = new V3().crossVectors(dirA, UP).normalize(), dcur = dirA.clone(), pc = A.clone(), HK = 14;
    for (let k = 1; k <= HK; k++) {
      if (k > 4) dcur.applyAxisAngle(axis, 15 * Math.PI / 180);
      pc.addScaledVector(dcur, 0.085); pts.push(pc.clone()); rad.push(lerp(R_TIP, 0.07, Math.pow(k / HK, 1.2))); amp.push(0.2);
    }
    const nP = pts.length;
    let start = gWood.count;
    tube(gWood, pts, (t, a) => { const k = Math.round(t * (nP - 1)), s = k / NS; return rad[k] * (1 + amp[k] * (0.09 * Math.sin(a * 2 + s * 9 + ph1) + 0.06 * Math.sin(a * 5 - s * 21 + ph2) + 0.045 * Math.sin(a * 3 + s * 40))); }, 12, (t) => barkCol(t * 0.8), { capEnd: true });
    setFlex(start, limb);
    limb.dir = dirA; limb.tipEnd = pts[nP - 1].clone();
    // かぎの先の小さな花
    for (let i = 0; i < 2; i++) blossoms.push({ m: basisM(limb.tipEnd.clone().addScaledVector(rdir(), 0.07).addScaledVector(UP, 0.06), rdir().addScaledVector(UP, 1.2).addScaledVector(N, 0.5).normalize(), rr(0.2, 0.26), rr(0, 6.28)), c: vary(pick(petalTints), 0.05), sw: [rr(0, 6), id, 0.6, limb.flex(limb.tipEnd)] });
    leaves.push({ m: leafM(limb.tipEnd.clone(), rdir().addScaledVector(UP, 0.6).normalize(), 0.26), c: vary(pick(leafTints), 0.1), sw: [rr(0, 6), id, 1.0, limb.flex(limb.tipEnd)] });

    // 小枝
    const arc = [0]; for (let k = 1; k <= NS; k++) arc.push(arc[k - 1] + pts[k].distanceTo(pts[k - 1]));
    const nSub = H > 9 ? 7 : 6;
    for (let j = 0; j < nSub; j++) {
      let k = Math.round(lerp(0.3, 0.87, (j + rr(0.15, 0.85)) / nSub) * NS);
      while (k > 3 && arc[NS] - arc[k] < 1.9) k--;
      const sA = k / NS, Tm = pts[k + 1].clone().sub(pts[k - 1]).normalize();
      const e1 = UP.clone().addScaledVector(Tm, -UP.dot(Tm)); if (e1.lengthSq() < 0.05) e1.copy(N).negate().addScaledVector(Tm, N.dot(Tm)); e1.normalize();
      const e2 = new V3().crossVectors(Tm, e1), phi = j * 2.4 + rr(-0.5, 0.5), big = j === nSub - 3;
      const dir = e1.clone().multiplyScalar(Math.cos(phi)).addScaledVector(e2, Math.sin(phi)).addScaledVector(UP, big ? 1.3 : 0.55).addScaledVector(Tm, 0.3).addScaledVector(N, -0.3).normalize();
      const L = (big ? 4.2 : lerp(3.3, 1.9, sA)) * rr(0.85, 1.15) * (0.75 + 0.03 * H);
      const end = pts[k].clone().addScaledVector(dir, L).addScaledVector(UP, 0.24 * L);
      if (sdSigma(end) > -1.0) dir.addScaledVector(N, -2 * Math.max(0, dir.dot(N)) - 0.45).normalize();
      buildSub(limb, pts[k], dir, L, Math.min(rad[k] * 0.5, 0.27), big);
    }
    // 根元を雲で包む
    let kc = 0; while (kc < NS && pts[kc].y < LAYOUT.cloudTop + 0.2) kc++;
    clouds.addSkirt(pts[kc].x + rr(-0.5, 0.5), pts[kc].z + rr(-0.5, 0.5), rr(2.3, 2.9));
    clouds.addSkirt(pts[kc].x + rr(-2.2, 2.2), pts[kc].z + rr(-2.2, 2.2), rr(1.4, 1.9));
  });

  // ---------------------------------------------------------------- 小塔の蔦の葉と花
  {
    const ivyGreens = ['#4f7a3a', '#5f8a42', '#6f9648', '#44703a'].map(C), ivyFlowers = [['#ff8fb8', '#ffb0cc'], ['#fff1c9', '#ffe2a6']];
    for (const s of tower.ivy || []) {
      const ph = rr(0, 6.28);
      if (s.flower) blossoms.push({ m: basisM(s.p.clone().addScaledVector(s.n, 0.03), s.n, s.s * 1.7, rr(0, 6.28)), c: C(ivyFlowers[s.tint % 2][rnd() < 0.5 ? 0 : 1]), sw: [ph, 5, 0.25, 0] });
      else {
        const down = new V3(rr(-0.7, 0.7), -1, rr(-0.7, 0.7)).normalize(); down.addScaledVector(s.n, -down.dot(s.n)).normalize();
        const x = new V3().crossVectors(down, s.n), sz = s.s * 1.5;
        leaves.push({ m: new THREE.Matrix4().makeBasis(x.multiplyScalar(sz * 1.45), down.multiplyScalar(sz), s.n.clone().multiplyScalar(sz)).setPosition(s.p), c: vary(pick(ivyGreens), 0.12), sw: [ph, 5, 0.3, 0] });
      }
    }
  }

  // ---------------------------------------------------------------- 形: 花・葉・花びら・芯
  const mkGeo = (verts, cols, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts.flat(), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols.flatMap(c => [c.r, c.g, c.b]), 3));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const blossomGeo = (() => {     // 5弁の立体の花（直径1, +z が表）。花びらは中脈で折れた椀形
    const v = [], c = [], ix = [], cBase = C('#f0588c'), cSide = C('#ffe1ea'), cTip = C('#fff4f7'), cEye = C('#ffd45e'), cRing = C('#e8477c');
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2, k = v.length, p = (ang, r, z) => [Math.cos(ang) * r, Math.sin(ang) * r, z];
      v.push(p(a, 0.06, 0.0), p(a + 0.47, 0.38, 0.14), p(a, 0.5, 0.11), p(a - 0.47, 0.38, 0.14));
      c.push(cBase, cSide, cTip, cSide);
      ix.push(k, k + 3, k + 2, k, k + 2, k + 1);
    }
    const k0 = v.length; v.push([0, 0, 0.1]); c.push(cEye);
    for (let i = 0; i < 5; i++) { const a = (i + 0.5) / 5 * Math.PI * 2; v.push([Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0.015]); c.push(cRing); }
    for (let i = 0; i < 5; i++) ix.push(k0, k0 + 1 + i, k0 + 1 + (i + 1) % 5);
    return mkGeo(v, c, ix);
  })();
  const leafGeo = mkGeo([[0, 0, 0], [0.2, 0.42, 0.07], [0, 1, 0.03], [-0.2, 0.42, 0.07]], [C('#c9d4b0'), C('#ffffff'), C('#f4f7d8'), C('#ffffff')], [0, 1, 2, 0, 2, 3]);
  const petalGeo = mkGeo([[0, -0.5, 0], [0.32, 0.05, 0.1], [0, 0.5, 0.02], [-0.32, 0.05, 0.1]], [C('#f596b6'), C('#ffe4ec'), C('#fff3f6'), C('#ffe4ec')], [0, 1, 2, 0, 2, 3]);
  const coreGeo = icoSphere(1);

  // ---------------------------------------------------------------- マテリアル
  const swayHead = /* glsl */`
    int bi = int(aSw.y + 0.5);
    vec3 ip = instanceMatrix[3].xyz;
    float ph = aSw.x + dot(ip, vec3(0.37, 0.21, 0.29));
    float wl = length(uWind), se = uShakeE[bi];
    vec3 off = vec3(sin(uTime*1.1+ph)*0.6 + sin(uTime*2.3+ph*1.7)*0.3, sin(uTime*1.7+ph*1.3)*0.4, cos(uTime*0.9+ph*0.8)*0.5) * (0.03 + 0.02*wl) * aSw.z;
    off += uWind * (0.5 + 0.5*sin(uTime*0.6 + ph*0.3)) * 0.035 * aSw.z;
    off += vec3(sin(uTime*23.0+ph*5.0), cos(uTime*19.0+ph*3.0), sin(uTime*17.0+ph*4.0)) * 0.07 * se * aSw.z;
    off += uShakeV[bi] * aSw.w;`;
  const swayPars = 'attribute vec4 aSw;\nuniform vec3 uShakeV[6];\nuniform float uShakeE[6];\n';
  const flutter = /* glsl */`transformed.z += sin(uTime*(2.6+3.0*se) + ph*2.0 + position.x*7.0) * (0.04 + 0.1*se) * dot(position.xy, position.xy) * 4.0;`;
  const softLit = 'gl_FragColor.rgb += diffuseColor.rgb * (uAmbSky*0.16 + uSunCol*0.035);';   // 花びらの透け
  const barkMat = patchStd(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), {
    uniforms: { ...clouds.cu, ...tu },
    vertPars: 'uniform vec3 uShakeV[6];\n',
    vertPos: 'transformed += uShakeV[int(uv.x + 0.5)] * uv.y;',
    fragPars: GLSL.noise + SEA_GLSL + CLOUD_SINK_GLSL,
    fragDiffuse: /* glsl */`{ vec3 q = vec3(vAtmoWP.x*7.0, vAtmoWP.y*1.3, vAtmoWP.z*7.0); float n = vnoise(q) + 0.5*vnoise(q*2.3);
      diffuseColor.rgb *= 0.62 + 0.55*n; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36,0.42,0.2), smoothstep(0.62, 0.9, vnoise(vAtmoWP*1.7))*0.35); }`,
    fragNormal: /* glsl */`{ vec3 q = vec3(vAtmoWP.x*7.0, vAtmoWP.y*1.3, vAtmoWP.z*7.0); const float e = 0.1; float n0 = vnoise(q)+0.5*vnoise(q*2.3);
      vec3 gw = vec3(vnoise(q+vec3(e,0,0))+0.5*vnoise((q+vec3(e,0,0))*2.3)-n0, 0.0, vnoise(q+vec3(0,0,e))+0.5*vnoise((q+vec3(0,0,e))*2.3)-n0)/e;
      normal = normalize(normal - (viewMatrix*vec4(gw, 0.0)).xyz*0.22); }`,
    fragFinal: 'gl_FragColor.rgb = cloudSink(gl_FragColor.rgb, vAtmoWP);',
  });
  const blossomMat = patchStd(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, side: THREE.DoubleSide }), {
    uniforms: tu, vertPars: swayPars, vertPos: `{ ${swayHead}\n transformed += inverse(mat3(instanceMatrix)) * off;\n ${flutter} }`, fragFinal: softLit,
  });
  const leafMat = patchStd(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, side: THREE.DoubleSide }), {
    uniforms: tu, vertPars: swayPars, vertPos: `{ ${swayHead}\n transformed += inverse(mat3(instanceMatrix)) * off;\n ${flutter} }`, fragFinal: 'gl_FragColor.rgb += diffuseColor.rgb * uAmbSky*0.1;',
  });
  const coreMat = patchStd(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), {
    uniforms: tu, vertPars: swayPars + GLSL.noise,
    vertPos: `{ ${swayHead}\n transformed += normal * (vnoise((instanceMatrix*vec4(position, 1.0)).xyz*1.5) - 0.5) * 0.36;\n transformed += inverse(mat3(instanceMatrix)) * off; }`,
    fragPars: GLSL.noise + /* glsl */`
      vec3 gCellR; float gCellD;
      void cellN(vec3 p){ vec3 ip = floor(p), fp = fract(p); float md = 9.0; vec3 mr = vec3(0.0);
        for (int k=-1;k<=1;k++) for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){ vec3 g = vec3(float(i),float(j),float(k)); vec3 r = g + hash33(ip+g) - fp; float d = dot(r,r); if (d < md){ md = d; mr = r; } }
        gCellR = mr; gCellD = sqrt(md); }`,
    fragDiffuse: /* glsl */`{ cellN(vAtmoWP*5.2); float n = vnoise(vAtmoWP*2.1); vec3 base = diffuseColor.rgb;
      float fl = smoothstep(0.8, 0.12, gCellD);
      diffuseColor.rgb = mix(base*vec3(0.8,0.7,0.76), mix(base*1.06, vec3(1.0,0.9,0.93), 0.34), fl);
      diffuseColor.rgb *= 0.86 + 0.28*n; }`,
    fragNormal: 'normal = normalize(normal - (viewMatrix*vec4(gCellR, 0.0)).xyz * 0.85 * smoothstep(0.85, 0.2, gCellD));',
    fragFinal: softLit,
  });
  const petalMat = patchStd(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, side: THREE.DoubleSide }), { fragFinal: softLit });

  // ---------------------------------------------------------------- メッシュ化
  const wood = new THREE.Mesh(gWood.build(), barkMat); wood.frustumCulled = false; group.add(wood);
  const mkInst = (geo, mat, list) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length), sw = new Float32Array(list.length * 4);
    list.forEach((o, k) => { im.setMatrixAt(k, o.m); im.setColorAt(k, o.c); sw.set(o.sw, k * 4); });
    im.geometry.setAttribute('aSw', new THREE.InstancedBufferAttribute(sw, 4));
    im.frustumCulled = false; group.add(im); return im;
  };
  mkInst(coreGeo, coreMat, cores); mkInst(blossomGeo, blossomMat, blossoms); mkInst(leafGeo, leafMat, leaves);

  // ---------------------------------------------------------------- 舞う花びら（CPUで動かす立体の花びら）
  const PN = 300, pet = [];
  for (let k = 0; k < PN; k++) pet.push({ on: false, p: new V3(), v: new V3(), ph: 0, age: 0, st: 0, size: 0.16, sx: 0, sy: 0, near: false, rest: 0, life: 10, fall: 0.7 });
  const petals = new THREE.InstancedMesh(petalGeo, petalMat, PN);
  petals.instanceMatrix.setUsage(THREE.DynamicDrawUsage); petals.frustumCulled = false;
  const mZero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let k = 0; k < PN; k++) { petals.setMatrixAt(k, mZero); petals.setColorAt(k, vary(pick(petalTints), 0.05)); }
  group.add(petals);
  let cursor = 0;
  function spawnPetal(p, v, size, near) {
    let q = null;
    for (let k = 0; k < PN; k++) { const c = pet[(cursor + k) % PN]; if (!c.on) { q = c; cursor = (cursor + k + 1) % PN; break; } }
    if (!q) { q = pet[cursor]; cursor = (cursor + 1) % PN; }
    q.on = true; q.p.copy(p); q.v.copy(v); q.ph = rr(0, 6.28); q.age = 0; q.st = 0; q.size = size; q.near = near; q.rest = 0;
    q.sx = rr(2, 5) * (rnd() < 0.5 ? -1 : 1); q.sy = rr(1.5, 4); q.life = rr(11, 19); q.fall = near ? rr(0.26, 0.38) : rr(0.55, 0.85);
  }
  function emitFrom(limb, burst) {
    const cl = limb.clusters[Math.floor(rnd() * limb.clusters.length) % limb.clusters.length]; if (!cl) return;
    const d = rdir(); d.y = Math.abs(d.y) * 0.6 - 0.15; d.normalize();
    spawnPetal(_t.copy(cl.c).addScaledVector(d, cl.R * 0.95), d.multiplyScalar(rr(0.2, 0.9) * burst).addScaledVector(G.wind, 0.2), rr(0.15, 0.21), false);
  }
  function shake(id, strength = 1) {
    const L = limbs[id]; if (!L) return;
    const s = clamp(strength, 0, 2.5);
    L.v += 1.6 * s; L.e = Math.min(1.5, L.e + s);
    const n = Math.round(16 + 26 * s);
    for (let k = 0; k < n; k++) emitFrom(L, 1.2 + 0.8 * s);
  }

  const TC = LAYOUT.terraceCenter, _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _s = new V3();
  let idleFar = 0.3, idleNear = 0.5;
  function update(dt) {
    dt = Math.min(dt, 0.1);
    // 枝の揺れ（減衰ばね）
    const W = 13, Z = 0.11, sub = Math.max(1, Math.ceil(dt / 0.02)), h = dt / sub;
    for (const L of limbs) {
      if (Math.abs(L.x) > 1e-5 || Math.abs(L.v) > 1e-4) for (let k = 0; k < sub; k++) { L.v += (-W * W * L.x - 2 * Z * W * L.v) * h; L.x += L.v * h; }
      L.e *= Math.exp(-dt * 0.8); if (L.e < 0.002) L.e = 0;
      shakeV[L.id].copy(L.sdir).multiplyScalar(L.x);
      tu.uShakeE.value[L.id] = Math.min(L.e, 1);
      L.emit += L.e * 13 * dt; while (L.emit > 1) { L.emit -= 1; emitFrom(L, 0.8); }
    }
    // 何もしなくても花びらは舞う
    idleFar -= dt; if (idleFar < 0) { idleFar = rr(0.3, 0.6); emitFrom(limbs[Math.floor(rnd() * 5) % 5], 0.5); }
    idleNear -= dt;
    if (idleNear < 0) {
      idleNear = rr(1.0, 1.9);
      const wl = Math.hypot(G.wind.x, G.wind.z) || 1, wx = G.wind.x / wl, wz = G.wind.z / wl, lat = rr(-2.2, 2.6), back = rr(5.2, 7);
      spawnPetal(_t.set(TC.x - wx * back - wz * lat, rr(1.5, 4.2), TC.z - wz * back + wx * lat - 0.9), _s.set(G.wind.x * 0.5, -0.2, G.wind.z * 0.5), rr(0.045, 0.062), true);
    }
    const wx = G.wind.x, wz = G.wind.z, slot = tower.slot;
    for (let k = 0; k < PN; k++) {
      const q = pet[k]; if (!q.on) continue;
      q.age += dt;
      let sc = Math.min(1, q.age * 4);
      if (q.st === 0) {
        const fl = Math.sin(q.age * 2.1 + q.ph), fl2 = Math.cos(q.age * 1.7 + q.ph * 1.3), a = Math.min(1, dt * 1.6);
        q.v.x += (wx * 0.55 + fl * 0.45 - q.v.x) * a; q.v.z += (wz * 0.55 + fl2 * 0.45 - q.v.z) * a; q.v.y += (-q.fall * (0.75 + 0.5 * fl * fl) - q.v.y) * a;
        q.p.addScaledVector(q.v, dt);
        if (q.near) {
          const dx = q.p.x + 2.6, dz = q.p.z + 2.6, d = Math.hypot(dx, dz);        // 小塔はよける
          if (d < 1.5 && q.p.y < 2.6) { q.p.x = -2.6 + dx / d * 1.5; q.p.z = -2.6 + dz / d * 1.5; }
          if (q.p.y < 0.015 && q.p.y > -0.3 && Math.hypot(q.p.x - TC.x, q.p.z - TC.z) < 2.95 && !slot.inSlot(q.p.x, q.p.z, 0.1)) { q.p.y = 0.015; q.st = 2; q.life *= 0.7; }
        }
        if (q.st === 0 && q.p.y < LAYOUT.cloudTop + 2.2) {
          const cy = clouds.cloudY(q.p.x, q.p.z);
          if (q.p.y < cy + 0.06) { q.st = 1; q.p.y = cy + 0.06; }
        }
        _e.set(q.age * q.sx + q.ph, q.age * q.sy, q.ph);
      } else {
        q.rest += dt;
        if (q.st === 1) {
          q.p.x += wx * 0.11 * dt; q.p.z += wz * 0.11 * dt;
          q.p.y += (clouds.cloudY(q.p.x, q.p.z) + 0.05 - q.p.y) * Math.min(1, dt * 5);
        }
        sc = Math.min(1, (q.life - q.rest) / 2.5);
        if (sc <= 0) { q.on = false; petals.setMatrixAt(k, mZero); continue; }
        _e.set(-Math.PI / 2 + 0.2 * Math.sin(q.ph * 3 + q.rest * 0.7), q.ph + q.rest * 0.15, 0);
      }
      _q.setFromEuler(_e); _s.setScalar(q.size * sc);
      petals.setMatrixAt(k, _m.compose(q.p, _q, _s));
    }
    petals.instanceMatrix.needsUpdate = true;
  }

  const anchors = limbs.map((L) => ({ id: L.id, u: SPEC[L.id][0], y: SPEC[L.id][1], pos: L.A.clone(), radius: 1.8, kind: 'branch', dir: L.dir.clone(), r: R_TIP }));
  // 最初から少し花びらが舞っている
  for (let k = 0; k < 60; k++) { const L = limbs[k % 5]; emitFrom(L, 0.5); }
  for (let k = 0; k < 150; k++) update(0.1);
  return {
    anchors, shake, update,
    triangles: gWood.triangles + cores.length * 80 + blossoms.length * 15 + leaves.length * 2 + PN * 2,
    counts: { cores: cores.length, blossoms: blossoms.length, leaves: leaves.length, wood: gWood.triangles },
  };
}

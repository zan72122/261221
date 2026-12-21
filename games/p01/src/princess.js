// The princess: skinned bust, eyes, lashes, hair, braid, dress, tiara + idle life (breath, blink, gaze).
import * as THREE from '../lib/three.min.js';
import { loadBin } from './binload.js';
import { U, makeSkinMaterial, makeHairMaterial, makeEyeMaterial, makeDressMaterial, makeBreathingStandard } from './materials.js';

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

export async function createPrincess(base) {
  const [head, hair, dress] = await Promise.all([loadBin(base + 'assets/head.bin'), loadBin(base + 'assets/hair.bin'), loadBin(base + 'assets/dress.bin')]);
  const P = head.meta.P;
  const group = new THREE.Group();

  // ------------------------------------------------------------ skeleton
  const bRoot = new THREE.Bone(), bNeckA = new THREE.Bone(), bNeckB = new THREE.Bone(), bHead = new THREE.Bone();
  const pA = V3(P.neckPivotA), pB = V3(P.neckPivotB), pH = V3(P.headPivot);
  bNeckA.position.copy(pA); bNeckB.position.copy(pB).sub(pA); bHead.position.copy(pH).sub(pB);
  bRoot.add(bNeckA); bNeckA.add(bNeckB); bNeckB.add(bHead);
  group.add(bRoot);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([bRoot, bNeckA, bNeckB, bHead]);
  const headSpace = new THREE.Group(); headSpace.position.copy(pH).negate(); bHead.add(headSpace);

  // ------------------------------------------------------------ skin
  const hb = head.buffers;
  const nv = hb.position.length / 3;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(hb.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(hb.normal, 3, true));
  const si = new Uint16Array(nv * 4); for (let i = 0; i < nv; i++) { si[i * 4 + 1] = 1; si[i * 4 + 2] = 2; si[i * 4 + 3] = 3; }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(hb.skinWeight, 4, true));
  geo.setAttribute('maskA', new THREE.BufferAttribute(hb.maskA, 4, true));
  geo.setAttribute('maskB', new THREE.BufferAttribute(hb.maskB, 4, true));
  geo.setIndex(new THREE.BufferAttribute(hb.index, 1));
  const morphNames = head.meta.morphs;
  geo.morphAttributes.position = []; geo.morphAttributes.normal = [];
  for (const m of morphNames) {
    const idx = hb['m_' + m + '_idx'], dp = hb['m_' + m + '_dp'], dn = hb['m_' + m + '_dn'];
    const fp = new Float32Array(nv * 3), fn = new Float32Array(nv * 3);
    for (let k = 0; k < idx.length; k++) { const v = idx[k] * 3; fp[v] = dp[k * 3]; fp[v + 1] = dp[k * 3 + 1]; fp[v + 2] = dp[k * 3 + 2]; fn[v] = dn[k * 3] * 2 / 127; fn[v + 1] = dn[k * 3 + 1] * 2 / 127; fn[v + 2] = dn[k * 3 + 2] * 2 / 127; }
    geo.morphAttributes.position.push(new THREE.BufferAttribute(fp, 3));
    geo.morphAttributes.normal.push(new THREE.BufferAttribute(fn, 3));
  }
  geo.morphTargetsRelative = true;
  const skinMat = makeSkinMaterial();
  const skin = new THREE.SkinnedMesh(geo, skinMat);
  skin.frustumCulled = false; skin.castShadow = true; skin.receiveShadow = true;
  group.add(skin); skin.bind(skeleton, new THREE.Matrix4());
  const MI = {}; morphNames.forEach((n, i) => MI[n] = i);
  skin.morphTargetInfluences = morphNames.map(() => 0);

  // ------------------------------------------------------------ eyes
  const eyes = [];
  const IRIS = P.irisR * 1.15;
  const eyeGeo = makeEyeGeometry(P.eye.R, IRIS);
  for (const side of [1, -1]) {
    const F = side > 0 ? head.meta.eyeL : head.meta.eyeR;
    const socket = new THREE.Group();
    const r = V3(F.r).multiplyScalar(side), u = V3(F.u), f = V3(F.f);
    socket.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, u, f));
    socket.position.copy(V3(F.c));
    headSpace.add(socket);
    const mat = makeEyeMaterial(IRIS, P.eye.R);
    mat.userData.uniforms.uLidOpen.value.set(head.meta.lid.up0, head.meta.lid.lo0, 0, 0);
    const ball = new THREE.Mesh(eyeGeo, mat);
    ball.receiveShadow = false;
    socket.add(ball);
    eyes.push({ side, socket, ball, mat, yaw: 0, pitch: 0 });
  }

  // ------------------------------------------------------------ lashes
  {
    const lg = new THREE.BufferGeometry();
    const lp = hb.lash_position, ln = hb.lash_normal, ld = hb.lash_dp, ls = hb.lash_side;
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    lg.setAttribute('normal', new THREE.BufferAttribute(ln, 3, true));
    lg.setIndex(new THREE.BufferAttribute(hb.lash_index, 1));
    const n = lp.length / 3, dL = new Float32Array(n * 3), dR = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const t = ls[i] === 0 ? dL : dR; t[i * 3] = ld[i * 3]; t[i * 3 + 1] = ld[i * 3 + 1]; t[i * 3 + 2] = ld[i * 3 + 2]; }
    lg.morphAttributes.position = [new THREE.BufferAttribute(dL, 3), new THREE.BufferAttribute(dR, 3)];
    lg.morphTargetsRelative = true;
    var lashes = new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ color: 0x1a0e08, roughness: 0.55 }));
    lashes.morphTargetInfluences = [0, 0];
    lashes.frustumCulled = false;
    headSpace.add(lashes);
  }

  // ------------------------------------------------------------ hair
  const hbuf = hair.buffers;
  const hairGeo = (part) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(hbuf[part + '_position'], 3));
    g.setAttribute('normal', new THREE.BufferAttribute(hbuf[part + '_normal'], 3, true));
    g.setAttribute('htangent', new THREE.BufferAttribute(hbuf[part + '_tangent'], 3, true));
    g.setAttribute('hcoord', new THREE.BufferAttribute(hbuf[part + '_hcoord'], 4));
    g.setIndex(new THREE.BufferAttribute(hbuf[part + '_index'], 1));
    return g;
  };
  const cap = new THREE.Mesh(hairGeo('cap'), makeHairMaterial(0)); cap.castShadow = true; cap.receiveShadow = true; cap.frustumCulled = false;
  const locks = new THREE.Mesh(hairGeo('lock'), makeHairMaterial(1)); locks.castShadow = true; locks.receiveShadow = true; locks.frustumCulled = false;
  headSpace.add(cap, locks);
  // braid (skinned: head at the bun -> chest further down)
  const braidW = (t) => {
    const wh = 1 - smooth(0.0, 0.11, t), wr = smooth(0.07, 0.24, t);
    const rest = Math.max(1 - wh - wr, 0);
    return [wr, rest * 0.5, rest * 0.5, wh];
  };
  const bg = hairGeo('braid');
  {
    const hc = hbuf.braid_hcoord, n = hc.length / 4;
    const bi = new Uint16Array(n * 4), bw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const w = braidW(hc[i * 4 + 1]); bi[i * 4 + 1] = 1; bi[i * 4 + 2] = 2; bi[i * 4 + 3] = 3; bw.set(w, i * 4); }
    bg.setAttribute('skinIndex', new THREE.BufferAttribute(bi, 4)); bg.setAttribute('skinWeight', new THREE.BufferAttribute(bw, 4));
  }
  const braid = new THREE.SkinnedMesh(bg, makeHairMaterial(2)); braid.frustumCulled = false; braid.castShadow = true; braid.receiveShadow = true;
  group.add(braid); braid.bind(skeleton, new THREE.Matrix4());

  // ------------------------------------------------------------ flowers in the hair / braid (true 3D petals, skinned like the braid)
  {
    const fl = hbuf.flowers, nf = fl.length / 8;
    const pos = [], nrm = [], col = [], idx = [], sw = [], hc = [], tg = [];
    const petalCols = [[1.0, 0.95, 0.98], [1.0, 0.66, 0.80], [0.78, 0.66, 1.0], [1.0, 0.86, 0.55], [0.72, 0.90, 1.0]];
    for (let f = 0; f < nf; f++) {
      const c = new THREE.Vector3(fl[f * 8], fl[f * 8 + 1], fl[f * 8 + 2]), n = new THREE.Vector3(fl[f * 8 + 3], fl[f * 8 + 4], fl[f * 8 + 5]).normalize();
      const t = fl[f * 8 + 6], rnd = fl[f * 8 + 7];
      const a = new THREE.Vector3(0, 1, 0).cross(n); if (a.lengthSq() < 0.01) a.set(1, 0, 0); a.normalize();
      const b = n.clone().cross(a);
      const size = 0.052 + 0.03 * rnd, pc = petalCols[Math.floor(rnd * 4.99)], NP = 5;
      const w = t < 0 ? [0, 0, 0, 1] : braidW(t);
      const push = (p, nn, cc) => { pos.push(p.x, p.y, p.z); nrm.push(nn.x, nn.y, nn.z); col.push(cc[0], cc[1], cc[2]); sw.push(...w); hc.push(rnd * 50, Math.max(t, 0), 3, 1); tg.push(a.x, a.y, a.z); return pos.length / 3 - 1; };
      for (let k = 0; k < NP; k++) {
        const an = k / NP * Math.PI * 2 + rnd * 6;
        const dir = a.clone().multiplyScalar(Math.cos(an)).addScaledVector(b, Math.sin(an));
        const sd = n.clone().cross(dir);
        // petal: 3x3 grid, cupped
        const gi = [];
        for (let iu = 0; iu <= 3; iu++) for (let iv = -1; iv <= 1; iv++) {
          const uu = iu / 3, wv = iv * Math.sin(uu * Math.PI * 0.9 + 0.25) * 0.42;
          const p = c.clone().addScaledVector(dir, size * (0.12 + uu * 0.95)).addScaledVector(sd, size * wv).addScaledVector(n, size * (0.10 + 0.45 * uu * uu - 0.12 * Math.abs(iv)) + 0.004);
          const nn = n.clone().multiplyScalar(0.8).addScaledVector(dir, -0.6 * uu).addScaledVector(sd, -0.3 * iv).normalize();
          const shade = 0.82 + 0.18 * uu;
          gi.push(push(p, nn, [pc[0] * shade, pc[1] * shade, pc[2] * shade]));
        }
        for (let iu = 0; iu < 3; iu++) for (let iv = 0; iv < 2; iv++) { const i0 = gi[iu * 3 + iv], i1 = gi[iu * 3 + iv + 1], j0 = gi[(iu + 1) * 3 + iv], j1 = gi[(iu + 1) * 3 + iv + 1]; idx.push(i0, j0, i1, i1, j0, j1); }
      }
      // centre
      const ci = push(c.clone().addScaledVector(n, size * 0.30), n, [1.0, 0.80, 0.25]);
      const ring = [];
      for (let k = 0; k < 6; k++) { const an = k / 6 * Math.PI * 2; const dir = a.clone().multiplyScalar(Math.cos(an)).addScaledVector(b, Math.sin(an)); ring.push(push(c.clone().addScaledVector(dir, size * 0.2).addScaledVector(n, size * 0.12), dir.clone().addScaledVector(n, 0.6).normalize(), [0.95, 0.62, 0.15])); }
      for (let k = 0; k < 6; k++) idx.push(ci, ring[k], ring[(k + 1) % 6]);
    }
    const fg = new THREE.BufferGeometry();
    const nvf = pos.length / 3;
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fg.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); fg.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const fi = new Uint16Array(nvf * 4); for (let i = 0; i < nvf; i++) { fi[i * 4 + 1] = 1; fi[i * 4 + 2] = 2; fi[i * 4 + 3] = 3; }
    fg.setAttribute('skinIndex', new THREE.BufferAttribute(fi, 4));
    fg.setAttribute('hcoord', new THREE.Float32BufferAttribute(hc, 4)); fg.setAttribute('htangent', new THREE.Float32BufferAttribute(tg, 3));
    fg.setIndex(idx);
    const fm = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, sheen: 0.6, sheenColor: new THREE.Color(1, 0.9, 0.95) });
    fm.userData.key = 'p01flower';
    fm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 hcoord; uniform vec3 uSway; uniform float uTime; uniform float uGust; uniform float uBreath;
vec3 p01Breath(vec3 p){ float chest = smoothstep(-1.55, -2.4, p.y); vec3 o = p; o.x *= 1.0 + 0.012 * chest * uBreath; o.y += (0.030 * chest * smoothstep(-3.5, -2.2, p.y) + 0.012 * chest) * uBreath; o.z += 0.045 * chest * smoothstep(-0.6, 0.3, p.z) * uBreath; return o; }`)
        .replace('#include <begin_vertex>', `vec3 transformed = position; { float bt = hcoord.y; transformed = mix(transformed, p01Breath(transformed), smoothstep(0.2, 0.4, bt)); float free = smoothstep(0.30, 1.0, bt);
  transformed += uSway * free * free; transformed.x += sin(uTime * 1.3 + bt * 5.0) * 0.012 * free * (1.0 + uGust); transformed.z += cos(uTime * 1.1 + bt * 4.0) * 0.010 * free * (1.0 + uGust); }`);
    };
    fm.customProgramCacheKey = () => 'p01flower';
    const flowers = new THREE.SkinnedMesh(fg, fm); flowers.frustumCulled = false; flowers.castShadow = true;
    group.add(flowers); flowers.bind(skeleton, new THREE.Matrix4());
  }

  // ------------------------------------------------------------ tiara
  {
    const tp = hbuf.tiara, n = tp.length / 6;
    const gold = new THREE.MeshPhysicalMaterial({ color: 0xffc860, metalness: 1.0, roughness: 0.22, envMapIntensity: 1.4 });
    const pts = [], nrms = [];
    for (let i = 0; i < n; i++) { pts.push(new THREE.Vector3(tp[i * 6], tp[i * 6 + 1], tp[i * 6 + 2])); nrms.push(new THREE.Vector3(tp[i * 6 + 3], tp[i * 6 + 4], tp[i * 6 + 5]).normalize()); }
    const curve = new THREE.CatmullRomCurve3(pts);
    const band = new THREE.Mesh(new THREE.TubeGeometry(curve, 96, 0.017, 8, false), gold); band.castShadow = true;
    headSpace.add(band);
    const gemMat = (c) => new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.0, roughness: 0.05, transmission: 0.0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2, emissive: new THREE.Color(c).multiplyScalar(0.25), flatShading: true });
    const heights = [0.07, 0.10, 0.085, 0.14, 0.11, 0.21, 0.11, 0.14, 0.085, 0.10, 0.07];
    const cols = [0xff7fb5, 0x9fd8ff, 0xc9a0ff, 0xff7fb5, 0x9fd8ff, 0xd8b4ff, 0x9fd8ff, 0xff7fb5, 0xc9a0ff, 0x9fd8ff, 0xff7fb5];
    const at = (fi) => { const i0 = Math.min(Math.floor(fi), n - 2); return pts[i0].clone().lerp(pts[i0 + 1], fi - i0); };
    const NK = heights.length, step = (n - 1) / (NK + 1);
    for (let k = 0; k < NK; k++) {
      const fi = (k + 1) * step, i0 = Math.floor(fi);
      const p = at(fi), nn = nrms[i0];
      const tan = pts[Math.min(i0 + 1, n - 1)].clone().sub(pts[Math.max(i0 - 1, 0)]).normalize();
      const upv = tan.clone().cross(nn).normalize(); if (upv.y < 0) upv.negate();
      const out = nn.clone().multiplyScalar(0.55).addScaledVector(upv, 0.84).normalize();
      const h = heights[k];
      // pointed arch from the band on either side of the anchor up to the jewel
      const a0 = at(fi - step * 0.5), a1 = at(fi + step * 0.5), top = p.clone().addScaledVector(out, h);
      const arch = new THREE.CatmullRomCurve3([a0, a0.clone().lerp(top, 0.55).addScaledVector(out, h * 0.18), top, a1.clone().lerp(top, 0.55).addScaledVector(out, h * 0.18), a1]);
      const am = new THREE.Mesh(new THREE.TubeGeometry(arch, 20, 0.0095, 6, false), gold); am.castShadow = true; headSpace.add(am);
      const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(k === 5 ? 0.04 : 0.024, 0), gemMat(cols[k]));
      jewel.position.copy(top).addScaledVector(out, k === 5 ? 0.03 : 0.016); jewel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out); jewel.scale.set(0.8, 1.25, 0.8);
      headSpace.add(jewel);
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), gold); bead.position.copy(a0); headSpace.add(bead);
    }
    const band2 = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q, i) => q.clone().addScaledVector(nrms[i], 0.004).add(new THREE.Vector3(0, 0.02, 0.018)))), 96, 0.008, 6, false), gold); headSpace.add(band2);
  }

  // ------------------------------------------------------------ dress
  {
    const db = dress.buffers;
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(db.position, 3));
    dg.setAttribute('normal', new THREE.BufferAttribute(db.normal, 3, true));
    dg.setAttribute('dmask', new THREE.BufferAttribute(db.dmask, 4, true));
    dg.setIndex(new THREE.BufferAttribute(db.index, 1));
    const dm = new THREE.Mesh(dg, makeDressMaterial()); dm.castShadow = true; dm.receiveShadow = true; dm.frustumCulled = false;
    bRoot.add(dm);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(db.lace_position, 3));
    lg.setAttribute('normal', new THREE.BufferAttribute(db.lace_normal, 3, true));
    lg.setIndex(new THREE.BufferAttribute(db.lace_index, 1));
    const lm = new THREE.Mesh(lg, makeBreathingStandard({ color: 0xff8fc0, roughness: 0.35, sheen: 1, sheenColor: new THREE.Color(1, 0.8, 0.9) })); lm.castShadow = true; lm.frustumCulled = false;
    bRoot.add(lm);
  }

  // ------------------------------------------------------------ ear anchors (earring attachment)
  const ear = head.meta.ear;
  const earAnchorL = new THREE.Object3D(); earAnchorL.position.copy(V3(ear.p)); headSpace.add(earAnchorL);
  const earAnchorR = new THREE.Object3D(); earAnchorR.position.set(-ear.p[0], ear.p[1], ear.p[2]); headSpace.add(earAnchorR);

  // ------------------------------------------------------------ animation state
  const st = {
    yaw: 0, pitch: 0, roll: 0, tyaw: 0, tpitch: 0, troll: 0, vyaw: 0, vpitch: 0, vroll: 0,
    blink: 0, blinkT: 1.5 + Math.random() * 2, blinkPhase: -1, wink: 0,
    smile: 0.25, tsmile: 0.25, brow: 0, tbrow: 0,
    gaze: new THREE.Vector3(0, 0, 8), gazeCur: new THREE.Vector3(0, 0, 8), sacT: 1, sacOff: new THREE.Vector2(),
    lookEarring: 0, breathPhase: 0, sway: new THREE.Vector3(), swayV: new THREE.Vector3(), prevHead: new THREE.Vector3(), prevSet: false,
    blush: 0, pupil: 0.42,
  };
  const q = new THREE.Quaternion(), e = new THREE.Euler(), tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), m4 = new THREE.Matrix4(), m3 = new THREE.Matrix3();
  const braidProbe = new THREE.Vector3(-0.8, -1.3, -0.5);

  function setBone(b, yaw, pitch, roll, w) { e.set(pitch * w, yaw * w, roll * w, 'YXZ'); b.quaternion.setFromEuler(e); }

  function update(dt, t, camWorld) {
    // --- head pose spring (slightly under-damped for life)
    const k = 46, c = 11.5;
    for (const ax of ['yaw', 'pitch', 'roll']) {
      const v = 'v' + ax, tg = 't' + ax;
      st[v] += ((st[tg] - st[ax]) * k - st[v] * c) * dt; st[ax] += st[v] * dt;
    }
    // idle micro motion
    const iy = Math.sin(t * 0.43) * 0.022 + Math.sin(t * 0.91 + 1.3) * 0.010, ip = Math.sin(t * 0.37 + 0.6) * 0.014 + Math.sin(t * 1.3) * 0.004, ir = Math.sin(t * 0.29 + 2.0) * 0.012;
    const yaw = st.yaw + iy, pitch = st.pitch + ip, roll = st.roll + ir;
    setBone(bRoot, yaw, pitch * 0.3, roll * 0.4, 0.10);
    bRoot.position.y = Math.sin(st.breathPhase) * 0.004;
    setBone(bNeckA, yaw, pitch, roll, 0.20);
    setBone(bNeckB, yaw, pitch, roll, 0.26);
    setBone(bHead, yaw, pitch, roll, 0.44);
    // --- breathing
    st.breathPhase += dt * (Math.PI * 2 / 4.4);
    U.uBreath.value = 0.5 + 0.5 * Math.sin(st.breathPhase) + 0.08 * Math.sin(st.breathPhase * 2.0 + 0.5);
    // --- blink
    st.blinkT -= dt;
    if (st.blinkT <= 0 && st.blinkPhase < 0) { st.blinkPhase = 0; st.blinkT = 2.2 + Math.random() * 3.6; if (Math.random() < 0.18) st.blinkT = 0.32; }
    if (st.blinkPhase >= 0) {
      st.blinkPhase += dt / 0.17;
      const p = st.blinkPhase;
      st.blink = p < 0.38 ? smooth(0, 0.38, p) : 1 - smooth(0.38, 1.0, p);
      if (p >= 1) { st.blinkPhase = -1; st.blink = 0; }
    }
    // --- expression
    st.smile += (st.tsmile - st.smile) * Math.min(dt * 4, 1); st.brow += (st.tbrow - st.brow) * Math.min(dt * 5, 1);
    st.blush += ((st.tsmile > 0.6 ? 1 : 0.2) - st.blush) * Math.min(dt * 1.2, 1); U.uBlush.value = st.blush;
    const sm = st.smile, squint = Math.max(sm - 0.45, 0) * 0.28;
    const infl = skin.morphTargetInfluences;
    const relax = 0.15 - 0.07 * st.brow;
    infl[MI.blinkL] = Math.min(relax + (1 - relax) * Math.min(st.blink + st.wink, 1) + squint, 1); infl[MI.blinkR] = Math.min(relax + (1 - relax) * st.blink + squint, 1);
    infl[MI.smile] = sm; infl[MI.brow] = st.brow;
    lashes.morphTargetInfluences[0] = infl[MI.blinkL]; lashes.morphTargetInfluences[1] = infl[MI.blinkR];

    group.updateMatrixWorld(true);
    // --- gaze: toward the mirror (camera) with saccades; sometimes toward the earring
    st.sacT -= dt;
    if (st.sacT <= 0) { st.sacT = 0.7 + Math.random() * 2.4; st.sacOff.set((Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.5); if (Math.random() < 0.25) st.sacOff.multiplyScalar(2.2); }
    tmpV.copy(st.gaze); tmpV.x += st.sacOff.x; tmpV.y += st.sacOff.y;
    st.gazeCur.lerp(tmpV, Math.min(dt * 14, 1));
    for (const ey of eyes) {
      // gaze target in socket space
      m4.copy(ey.socket.matrixWorld).invert();
      tmpV2.copy(st.gazeCur).applyMatrix4(m4).normalize();
      let gy = Math.atan2(tmpV2.x, tmpV2.z), gp = Math.asin(Math.max(-1, Math.min(1, tmpV2.y)));
      gy = Math.max(-0.50, Math.min(0.50, gy)); gp = Math.max(-0.30, Math.min(0.34, gp));
      ey.yaw = gy; ey.pitch = gp;
      e.set(-gp, gy, 0, 'YXZ'); ey.ball.quaternion.setFromEuler(e);
      m3.setFromMatrix4(m4.makeRotationFromQuaternion(ey.ball.quaternion)); ey.mat.userData.uniforms.uEyeRot.value.copy(m3);
      ey.mat.userData.uniforms.uPupil.value = st.pupil;
    }
    // --- hair / sleeve lag: spring following the head's linear motion at the braid
    tmpV.copy(braidProbe).applyMatrix4(bRoot.matrixWorld);
    bHead.getWorldPosition(tmpV2); tmpV.lerp(tmpV2, 0.35);
    if (!st.prevSet) { st.prevHead.copy(tmpV); st.prevSet = true; }
    const vel = tmpV2.copy(tmpV).sub(st.prevHead).divideScalar(Math.max(dt, 1e-3)); st.prevHead.copy(tmpV);
    // sway target = -velocity (lag), spring back
    st.swayV.addScaledVector(st.sway, -38 * dt).addScaledVector(st.swayV, -5.0 * dt).addScaledVector(vel, -0.9 * dt * 10);
    st.sway.addScaledVector(st.swayV, dt);
    st.sway.clampLength(0, 0.35);
    U.uSway.value.copy(st.sway);
  }

  return {
    group, skin, bRoot, bHead, headSpace, earAnchorL, earAnchorR, st, update, P, meta: head.meta, eyes, materials: { skinMat },
    setPose(yaw, pitch, roll) { st.tyaw = yaw; st.tpitch = pitch; st.troll = roll; },
  };
}

function makeEyeGeometry(R, irisR) {
  const g = new THREE.SphereGeometry(R, 72, 48);
  g.rotateX(Math.PI / 2);          // pole -> +Z (forward)
  const p = g.attributes.position, n = g.attributes.normal;
  const aI = Math.asin(irisR / R);
  const h = (a) => { const x = Math.min(Math.max((aI * 1.25 - a) / (aI * 1.25), 0), 1); return 0.014 * x * x * (3 - 2 * x); };
  const v = new THREE.Vector3(), d = new THREE.Vector3(), tan = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); d.copy(v).normalize();
    const a = Math.acos(Math.min(Math.max(d.z, -1), 1));
    const hh = h(a), dh = (h(a + 0.002) - h(a - 0.002)) / 0.004;
    // tangent in the direction of increasing angle from the pole
    tan.set(d.x, d.y, 0); if (tan.lengthSq() < 1e-8) tan.set(1, 0, 0); tan.normalize().multiplyScalar(Math.cos(a)); tan.z = -Math.sin(a);
    v.copy(d).multiplyScalar(R * 0.994 + hh);
    p.setXYZ(i, v.x, v.y, v.z);
    d.multiplyScalar(R + hh).addScaledVector(tan, -dh).normalize();
    n.setXYZ(i, d.x, d.y, d.z);
  }
  return g;
}

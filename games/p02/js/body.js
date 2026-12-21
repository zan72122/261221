// body.js — 姫の体: 骨格(IK でポーズを解く) / 腕と手 / 身ごろ・袖 / ブルマ・脚・靴 / スカート(PBDの布)・リボン
// 座標: root の原点 = 骨盤の真下の接地面（立ち=床, 座り=座面）, +y 上, +z 体の正面, +x 姫の左。
// 骨は「基準姿勢 → 現在姿勢」の変換行列をそのまま持つ（root の直下に平らに並ぶ）。chest の局所座標は頭の座標系と一致する。
import { THREE, G, patchStd, clamp, lerp, damp, sat, smoothstep, noise1, DEG } from './core.js';
import { makeSkinMaterial } from './head.js';
import { createSkirt, createRibbons } from './body_cloth.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4;
const NC = 5, NS = 25;      // 中央の骨の数, 片側の骨の数

// ------------------------------------------------------------ 読み込み（P02B + スキンの重み, 左右の鏡映）
async function loadBody(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf), jl = dv.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl))), base = 8 + jl, P = meta.params, off = P.rootOff;
  const geos = {}; let tris = 0;
  for (const [name, m] of Object.entries(meta.meshes)) {
    const pq = new Uint16Array(buf, base + m.pos, m.nv * 4), nq = new Int16Array(buf, base + m.nrm, m.nv * 4);
    const cq = new Uint8Array(buf, base + m.col, m.nv * 4), eq = new Uint8Array(buf, base + m.ext, m.nv * 4);
    const bi = new Uint8Array(buf, base + m.bi, m.nv * 4), bw = new Uint8Array(buf, base + m.bw, m.nv * 4);
    const ix = new Uint32Array(buf.slice(base + m.idx, base + m.idx + m.ni * 4));
    const K = m.mirror ? 2 : 1, nv = m.nv * K;
    const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3), ext = new Float32Array(nv * 4), si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4), idx = new Uint32Array(m.ni * K);
    for (let v = 0; v < m.nv; v++) {
      for (let k = 0; k < 3; k++) {
        pos[v * 3 + k] = (m.min[k] + pq[v * 4 + k] / 65535 * (m.max[k] - m.min[k])) * 0.01 + off[k];
        nrm[v * 3 + k] = nq[v * 4 + k] / 32767;
        const c = cq[v * 4 + k] / 255; col[v * 3 + k] = c < 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      }
      ext[v * 4] = eq[v * 4] / 255; ext[v * 4 + 1] = eq[v * 4 + 1] / 255; ext[v * 4 + 2] = eq[v * 4 + 2] / 255; ext[v * 4 + 3] = cq[v * 4 + 3] / 255;
      for (let k = 0; k < 4; k++) { si[v * 4 + k] = bi[v * 4 + k]; sw[v * 4 + k] = bw[v * 4 + k] / 255; }
      if (K === 2) {
        const w = v + m.nv;
        pos[w * 3] = -pos[v * 3]; pos[w * 3 + 1] = pos[v * 3 + 1]; pos[w * 3 + 2] = pos[v * 3 + 2];
        nrm[w * 3] = -nrm[v * 3]; nrm[w * 3 + 1] = nrm[v * 3 + 1]; nrm[w * 3 + 2] = nrm[v * 3 + 2];
        for (let k = 0; k < 3; k++) col[w * 3 + k] = col[v * 3 + k];
        for (let k = 0; k < 4; k++) { ext[w * 4 + k] = ext[v * 4 + k]; const b = bi[v * 4 + k]; si[w * 4 + k] = b >= NC + NS ? b - NS : b >= NC ? b + NS : b; sw[w * 4 + k] = sw[v * 4 + k]; }
      }
    }
    idx.set(ix);
    if (K === 2) for (let t = 0; t < m.ni; t += 3) { idx[m.ni + t] = ix[t] + m.nv; idx[m.ni + t + 1] = ix[t + 2] + m.nv; idx[m.ni + t + 2] = ix[t + 1] + m.nv; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aExt', new THREE.BufferAttribute(ext, 4));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new V3(0, 0.6, 0), 2);
    geos[name] = g; tris += idx.length / 3;
  }
  return { geos, P, tris };
}

// ------------------------------------------------------------ 布・小物のマテリアル
// 頂点: color=色, aExt = (AO, 金属, 種類, つや)
function makeClothMaterial(o = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.7, metalness: 0, side: o.side ?? THREE.FrontSide,
    sheen: o.sheen ?? 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(o.sheenColor ?? 0xffffff), envMapIntensity: 0.8,
  });
  patchStd(mat, {
    vertPars: /* glsl */`attribute vec4 aExt; varying vec4 vExt; varying vec3 vRest;`,
    vertNormal: /* glsl */`vExt = aExt; vRest = position;`,
    fragPars: /* glsl */`varying vec4 vExt; varying vec3 vRest; float gMetal = 0.0; float gGloss = 0.0;`,
    fragDiffuse: (o.bodice ? /* glsl */`{
      // 身ごろの柄は基準姿勢の位置から描く（頂点色だと境目がにじむ）: 前中心の飾り布・金の筋・腰の帯
      float yh = vRest.y - ${o.eyeH.toFixed(4)}; float ax = abs(vRest.x); float zz = vRest.z - 0.02;
      vec3 base = vec3(0.198, 0.115, 0.553); gMetal = 0.0; gGloss = 0.42;
      float aa = fwidth(vRest.x) + fwidth(vRest.y) + 1e-5;
      float sash = max(1.0 - smoothstep(0.0204-aa, 0.0204+aa, abs(yh + 0.434)), step(0.25, vExt.z));
      if (zz > -0.01) {
        float pw = mix(0.021, 0.040, clamp((yh + 0.414)/${(0.414 + (o.neckY ?? -0.232)).toFixed(4)}, 0.0, 1.0));
        float inP = 1.0 - smoothstep(pw-aa, pw+aa, ax);
        base = mix(base, vec3(0.42, 0.30, 0.80), inP);
        // 飾り布の細い斜め格子
        vec2 g = vec2(ax + yh, ax - yh)*110.0; float lat = max(1.0 - smoothstep(0.03, 0.03 + fwidth(g.x)*1.5, abs(fract(g.x)-0.5)), 1.0 - smoothstep(0.03, 0.03 + fwidth(g.y)*1.5, abs(fract(g.y)-0.5)));
        base = mix(base, vec3(0.56, 0.44, 0.90), lat*inP*0.55);
        float line = 1.0 - smoothstep(0.0012-aa, 0.0012+aa, abs(ax - pw));
        base = mix(base, vec3(0.955, 0.54, 0.09), line); gMetal = line*0.85; gGloss = mix(gGloss, 0.8, line);
      }
      float edge = smoothstep(0.012, 0.0195, abs(yh + 0.434));
      vec3 satin = mix(vec3(0.934, 0.604, 0.155), vec3(0.78, 0.42, 0.08), edge*0.5*(1.0 - step(0.25, vExt.z)));
      base = mix(base, satin, sash); gMetal = mix(gMetal, 0.45, sash); gGloss = mix(gGloss, 0.72, sash);
      diffuseColor.rgb = base;
    }` : /* glsl */`gMetal = vExt.y; gGloss = vExt.w;`) + /* glsl */`
      diffuseColor.rgb *= mix(vec3(0.50, 0.44, 0.52), vec3(1.0), vExt.x);`,
    fragNormal: /* glsl */`{
      // 織りの細かな筋（遠くでは消える）
      vec3 q = vRest*900.0; float fw = max(fwidth(q.x)+fwidth(q.y)+fwidth(q.z), 1e-3);
      float weave = (sin(q.x+q.z)*sin(q.y*1.3))*clamp(1.0-fw*0.45, 0.0, 1.0)*(1.0-gMetal);
      roughnessFactor = clamp(mix(0.80, 0.20, gGloss) + weave*0.06, 0.05, 1.0);
      metalnessFactor = gMetal*0.75;
    }`,
  });
  return mat;
}

// ------------------------------------------------------------ 手の形（度）: 指ごと [付け根, 第2, 第1], 開き, 親指の対向
const SHAPES = {
  open: { c: [[-4, 4, 4], [3, 5, 3], [3, 5, 3], [3, 5, 3], [4, 6, 4]], spread: 1.0, opp: 0 },
  relax: { c: [[6, 12, 12], [16, 22, 12], [22, 28, 16], [28, 32, 18], [32, 34, 20]], spread: 0.25, opp: 8 },
  grip: { c: [[16, 34, 44], [64, 84, 56], [66, 86, 58], [68, 86, 58], [70, 84, 56]], spread: 0, opp: 30 },
};
const SPREAD = [12, 5, 0, -5, -11];

// ------------------------------------------------------------ ポーズ
// pelvis: [x,y,z, pitch,yaw,roll]  spine: 3関節 × [pitch,yaw,roll]（pitch>0 = 前へ倒す）
// 腕: sp = どの骨に付いた点か('root'|'pelvis'|'spine1'|'chest'), wrist/pole/palm/fing は基準(立ち姿)座標で書く
// 脚: ankle は root 座標
// 座りの寸法（root 座標 = 座面の中央）。createBody の opts.foot / opts.handle（そりの SLED.foot / SLED.handle と同じ形）で差し替えられる
const SIT = { fy: -0.12, fz: 0.30, hx: 0.14, hy: 0.16, hz: 0.30 };
const sitLeg = (s, px = 0, pz = 0.30) => ({ ankle: [s * 0.054, SIT.fy + 0.062, SIT.fz - 0.025], pole: [s * px, 1, pz], toe: [s * 0.08, -0.22, 1], up: [0, 1, 0.25] });
const sitGrip = (s, px, py, pz) => ({ sp: 'root', wrist: [s * (SIT.hx + 0.010), SIT.hy + 0.018, SIT.hz - 0.048], pole: [s * px, py, pz], palm: [0, -1, 0.12], fing: [0, -0.12, 1], hand: 'grip' });
const POSES = {
  stand: () => ({
    pelvis: [0.012, 0.712, 0.0, 0.0, 0.0, 0.045], spine: [0.0, 0, -0.030, -0.02, 0, -0.022, 0.0, 0, -0.008],
    legL: { ankle: [0.066, 0.06, -0.006], pole: [0.10, 0, 1], toe: [0.10, 0, 1], up: [0, 1, 0] },
    legR: { ankle: [-0.088, 0.06, 0.045], pole: [-0.25, 0, 1], toe: [-0.28, 0, 1], up: [0, 1, 0] },
    armL: { sp: 'spine1', wrist: [0.060, 0.800, 0.112], pole: [0.8, -0.5, -0.45], palm: [-0.15, 0.25, -0.95], fing: [-0.80, -0.56, 0.20], hand: 'relax' },
    armR: { sp: 'spine1', wrist: [-0.046, 0.790, 0.126], pole: [-0.8, -0.5, -0.45], palm: [0.15, 0.25, -0.95], fing: [0.80, -0.56, 0.20], hand: 'relax' },
    skirt: 1,
  }),
  conduct: () => ({
    pelvis: [0.010, 0.712, 0.0, 0.0, 0.10, 0.035], spine: [0.0, 0.06, -0.02, -0.03, 0.07, -0.015, -0.02, 0.06, 0],
    legL: { ankle: [0.070, 0.06, 0.0], pole: [0.12, 0, 1], toe: [0.14, 0, 1], up: [0, 1, 0] },
    legR: { ankle: [-0.085, 0.06, 0.02], pole: [-0.22, 0, 1], toe: [-0.24, 0, 1], up: [0, 1, 0] },
    armL: { sp: 'chest', wrist: [0.31, 1.10, 0.20], pole: [0.5, -0.8, -0.35], palm: [0.25, -0.35, 0.9], fing: [0.55, 0.65, 0.45], hand: 'open' },
    armR: { sp: 'spine1', wrist: [-0.030, 0.800, 0.122], pole: [-0.8, -0.5, -0.45], palm: [0.15, 0.25, -0.95], fing: [0.80, -0.50, 0.25], hand: 'relax' },
    skirt: 1,
  }),
  wave: (t) => {
    const s = Math.sin(t * 7.2), c = Math.cos(t * 7.2);
    return {
      pelvis: [0.012, 0.712, 0.0, 0.0, -0.05, 0.04], spine: [0.0, -0.02, -0.03, -0.02, -0.03, -0.02, -0.01, -0.03, 0.02],
      legL: { ankle: [0.066, 0.06, -0.006], pole: [0.10, 0, 1], toe: [0.10, 0, 1], up: [0, 1, 0] },
      legR: { ankle: [-0.088, 0.06, 0.045], pole: [-0.25, 0, 1], toe: [-0.28, 0, 1], up: [0, 1, 0] },
      armL: { sp: 'spine1', wrist: [0.030, 0.800, 0.118], pole: [0.8, -0.5, -0.45], palm: [-0.15, 0.25, -0.95], fing: [-0.80, -0.50, 0.25], hand: 'relax' },
      armR: { sp: 'chest', wrist: [-0.235 - 0.055 * s, 1.235 - 0.012 * Math.abs(s), 0.115], pole: [-0.75, -0.65, -0.1], palm: [0.0, -0.05, 1], fing: [-0.25 * s - 0.1, 1, 0.08], hand: 'open' },
      skirt: 1,
    };
  },
  sit: () => ({
    pelvis: [0, 0.09, -0.03, -0.24, 0, 0], spine: [0.20, 0, 0, 0.16, 0, 0, 0.06, 0, 0],
    legL: sitLeg(1), legR: sitLeg(-1),
    armL: sitGrip(1, 0.75, -0.6, -0.3), armR: sitGrip(-1, 0.75, -0.6, -0.3),
    skirt: 0.12,
  }),
  sitLean: () => ({
    pelvis: [0, 0.092, -0.05, -0.02, 0, 0], spine: [0.22, 0, 0, 0.20, 0, 0, 0.12, 0, 0],
    legL: sitLeg(1, 0.02, 0.25), legR: sitLeg(-1, 0.02, 0.25),
    armL: sitGrip(1, 0.9, -0.2, -0.35), armR: sitGrip(-1, 0.9, -0.2, -0.35),
    skirt: 0.12,
  }),
  // 座りのばんざい: 脚は sit と同じ（足は足置きの上）。胸を少し反らせ、両腕を上へ
  sitCheer: (t) => {
    const k = 0.012 * Math.sin(t * 5.0);
    return {
      pelvis: [0, 0.09, -0.03, -0.26, 0, 0], spine: [0.12, 0, 0, 0.02, 0, 0, -0.08, 0, 0],
      legL: sitLeg(1), legR: sitLeg(-1),
      armL: { sp: 'chest', wrist: [0.25 + k, 1.325, 0.02], pole: [0.9, -0.5, -0.25], palm: [-0.1, 0.1, 1], fing: [0.28, 1, 0.05], hand: 'open' },
      armR: { sp: 'chest', wrist: [-0.25 + k, 1.325, 0.02], pole: [-0.9, -0.5, -0.25], palm: [0.1, 0.1, 1], fing: [-0.28, 1, 0.05], hand: 'open' },
      skirt: 0.12,
    };
  },
  // 座ったまま両手を前の上へ伸ばす（脚は sit と同じ）
  sitReach: () => ({
    pelvis: [0, 0.09, -0.03, -0.20, 0, 0], spine: [0.18, 0, 0, 0.10, 0, 0, 0.02, 0, 0],
    legL: sitLeg(1), legR: sitLeg(-1),
    armL: { sp: 'chest', wrist: [0.215, 1.265, 0.225], pole: [0.7, -0.7, -0.2], palm: [0.15, 0.45, 0.88], fing: [0.25, 0.78, 0.58], hand: 'open' },
    armR: { sp: 'chest', wrist: [-0.215, 1.265, 0.225], pole: [-0.7, -0.7, -0.2], palm: [-0.15, 0.45, 0.88], fing: [-0.25, 0.78, 0.58], hand: 'open' },
    skirt: 0.12,
  }),
};

// ------------------------------------------------------------ 本体
export async function createBody(Gc, shared = {}, opts = {}) {
  { // 座りの寸法の差し替え（配列 [x,y,z] でも Vector3 でも可）
    const v3 = (v) => (Array.isArray(v) ? v : [v.x, v.y, v.z]);
    if (opts.foot) { const f = v3(opts.foot); SIT.fy = f[1]; SIT.fz = f[2]; }
    if (opts.handle) { const h = v3(opts.handle); SIT.hx = Math.abs(h[0]); SIT.hy = h[1]; SIT.hz = h[2]; }
  }
  const { geos, P, tris: bakedTris } = await loadBody(opts.url || new URL('../assets/body.bin', import.meta.url).href);
  shared.uHairGlow = shared.uHairGlow || { value: new THREE.Color(1.0, 0.78, 0.36) };
  const root = new THREE.Group(); root.name = 'body';
  // ---- 骨
  const names = P.bones.map((b) => b.name), I = Object.fromEntries(names.map((n, i) => [n, i])), NB = names.length;
  const rest = P.bones.map((b) => new V3(...b.p));
  const bq = rest.map(() => new Q4()), bp = rest.map((r) => r.clone());
  const boneObj = names.map((n) => { const b = new THREE.Bone(); b.name = n; b.matrixAutoUpdate = false; root.add(b); return b; });
  const skeleton = new THREE.Skeleton(boneObj, boneObj.map(() => new M4()));
  const chest = new THREE.Group(); chest.name = 'chest'; chest.position.set(...P.rootOff); boneObj[I.chest].add(chest);
  // 関節の位置を示す目印（位置=関節, 向き=その骨の回転）
  const jointObj = {};
  const mkJoint = (key, bone) => { const o = new THREE.Group(); o.name = key; o.matrixAutoUpdate = false; root.add(o); jointObj[key] = { o, b: I[bone] }; return o; };
  const bones = { pelvis: mkJoint('pelvis', 'pelvis'), chest };
  for (const s of ['L', 'R']) {
    bones['shoulder' + s] = mkJoint('shoulder' + s, 'upperArm' + s); bones['elbow' + s] = mkJoint('elbow' + s, 'foreArm' + s); bones['wrist' + s] = mkJoint('wrist' + s, 'hand' + s);
    bones['hip' + s] = mkJoint('hip' + s, 'thigh' + s); bones['knee' + s] = mkJoint('knee' + s, 'shin' + s); bones['ankle' + s] = mkJoint('ankle' + s, 'foot' + s);
  }
  // ---- メッシュ
  const skinMat = makeSkinMaterial(shared, true);
  const dressMat = makeClothMaterial({ sheen: 0.7, sheenColor: 0xd8c8ff }), bodiceMat = makeClothMaterial({ sheen: 0.7, sheenColor: 0xd8c8ff, bodice: true, eyeH: P.eyeH, neckY: P.neck ? P.neck.yF : -0.232 }), whiteMat = makeClothMaterial({ sheen: 0.5, sheenColor: 0xffffff });
  const meshes = {};
  const addSkinned = (name, mat) => { const m = new THREE.SkinnedMesh(geos[name], mat); m.name = name; m.bind(skeleton, new M4()); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; root.add(m); meshes[name] = m; return m; };
  addSkinned('arm', skinMat); addSkinned('sleeve', dressMat); addSkinned('bodice', bodiceMat); addSkinned('bloomers', whiteMat); addSkinned('leg', whiteMat);
  let tris = bakedTris;
  // 真珠のボタンと襟ぐりの金の縁
  const pearlMat = patchStd(new THREE.MeshPhysicalMaterial({ color: 0xfff6ee, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.15, sheen: 0.6, sheenColor: new THREE.Color(0xffd8e8), iridescence: 0.5, iridescenceIOR: 1.6 }));
  const goldMat = patchStd(new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#f7c459'), roughness: 0.32, metalness: 0.75, clearcoat: 0.3 }));
  if (P.buttons) {
    const sg = new THREE.SphereGeometry(0.0066, 22, 14);
    for (const b of P.buttons) { const m = new THREE.Mesh(sg, pearlMat); m.position.set(...b); m.castShadow = true; boneObj[I.breath].add(m); tris += 22 * 13 * 2; }
  }
  if (P.neckline) {
    const curve = new THREE.CatmullRomCurve3(P.neckline.map((p) => new V3(...p)), true, 'catmullrom', 0.35);
    const tg = new THREE.TubeGeometry(curve, 260, 0.0031, 7, true); const m = new THREE.Mesh(tg, goldMat); m.castShadow = true; boneObj[I.chest].add(m); tris += 260 * 7 * 2;
  }
  // スカートとリボン
  const skirt = createSkirt(P); root.add(skirt.group); tris += skirt.tris;
  const ribbons = createRibbons(dressMat); root.add(ribbons.mesh); tris += ribbons.tris;

  // ---- 寸法と基準の基底
  const Jn = P.joints, sideSign = { L: 1, R: -1 };
  const mir = (p, s) => new V3(p[0] * s, p[1], p[2]);
  const L1A = P.len.upper, L2A = P.len.fore, L1L = P.len.thigh, L2L = P.len.shin;
  const _x = new V3(), _y = new V3(), _z = new V3(), _mb = new M4();
  const basisQ = (out, x, y) => { _y.copy(y).addScaledVector(x, -x.dot(y)).normalize(); _z.crossVectors(x, _y); _mb.makeBasis(x, _y, _z); return out.setFromRotationMatrix(_mb); };
  const R = {};   // 片側ごとの基準
  for (const s of ['L', 'R']) {
    const sg = sideSign[s], a = new V3(P.dA[0] * sg, P.dA[1], 0), h = new V3().crossVectors(a, new V3(0, 0, 1)).normalize(), n = h.clone().multiplyScalar(sg);
    const hip = mir(Jn.hip, sg), knee = mir(Jn.knee, sg), ankle = mir(Jn.ankle, sg);
    const d1 = knee.clone().sub(hip).normalize(), d2 = ankle.clone().sub(knee).normalize();
    R[s] = {
      sg, a, h, n,
      armInv: basisQ(new Q4(), a, h).invert(), handInv: basisQ(new Q4(), a, n).invert(),
      thighInv: basisQ(new Q4(), d1, new V3(1, 0, 0)).invert(), shinInv: basisQ(new Q4(), d2, new V3(1, 0, 0)).invert(),
      footInv: basisQ(new Q4(), new V3(0, 0, 1), new V3(0, 1, 0)).invert(),
      sh: mir(Jn.shoulder, sg), el: mir(Jn.elbow, sg), wr: mir(Jn.wrist, sg), hip, knee, ankle, palm: mir(P.palm, sg),
      fingers: P.fingers.map((f) => ({
        j: f.joints.map((p) => mir(p, sg)), axis: new V3(f.axis[0], f.axis[1] * sg, f.axis[2] * sg),
        b: [I[f.name + '1' + s], I[f.name + '2' + s], I[f.name + '3' + s]],
      })),
      nAxis: new V3(P.nA[0], P.nA[1] * sg, P.nA[2] * sg), aAxis: new V3(P.dA[0], P.dA[1] * sg, 0),
      // 状態
      arm: { qu: new Q4(), qf: new Q4(), qt: new Q4(), qh: new Q4() }, leg: { qt: new Q4(), qs: new Q4(), qf: new Q4() },
      snapArm: { qu: new Q4(), qf: new Q4(), qt: new Q4(), qh: new Q4() }, snapLeg: { qt: new Q4(), qs: new Q4(), qf: new Q4() },
      aim: { target: null, w: 0, wT: 0, q: { qu: new Q4(), qf: new Q4(), qt: new Q4(), qh: new Q4() } },
      curl: new Float32Array(17), curlInit: false, shape: 'relax',
      sway: new V3(), swayV: new V3(), shPrev: new V3(), shVel: new V3(), shInit: false,
    };
  }
  // ---- ポーズの状態
  const st = {
    time: 0, pose: 'stand', blend: 1, dur: 0.5,
    torso: new Float32Array(15), snapTorso: new Float32Array(15), skirtShape: 1, snapSkirt: 1,
    rootPrev: new V3(), rootVel: new V3(), rootAcc: new V3(), rootInit: false, breath: 0,
  };
  const _e = new THREE.Euler(), _q = new Q4(), _q2 = new Q4(), _v = new V3(), _v2 = new V3(), _v3 = new V3(), _v4 = new V3(), _v5 = new V3();
  const xf = (b, v, out) => out.copy(v).sub(rest[b]).applyQuaternion(bq[b]).add(bp[b]);           // 基準座標の点 → 現在(root座標)
  const chain = (i, par, pitch, yaw, roll) => { _e.set(pitch, yaw, roll, 'YXZ'); bq[i].copy(bq[par]).multiply(_q.setFromEuler(_e)); bp[i].copy(rest[i]).sub(rest[par]).applyQuaternion(bq[par]).add(bp[par]); };

  function solveTorso(T) {
    _e.set(T[3], T[4], T[5], 'YXZ'); bq[I.pelvis].setFromEuler(_e); bp[I.pelvis].set(T[0], T[1], T[2]);
    chain(I.spine1, I.pelvis, T[6], T[7], T[8]); chain(I.spine2, I.spine1, T[9], T[10], T[11]); chain(I.chest, I.spine2, T[12], T[13], T[14]);
    bq[I.breath].copy(bq[I.chest]); bp[I.breath].set(0, 0.0012 * st.breath, 0.0034 * st.breath).applyQuaternion(bq[I.chest]).add(bp[I.chest]);
  }
  // 2本の骨の IK。戻り: o.u1, o.u2, o.hw
  const ik = { u1: new V3(), u2: new V3(), hw: new V3(), dir: new V3(), pp: new V3(), E: new V3() };
  function ik2(S, W, pole, l1, l2) {
    ik.dir.copy(W).sub(S); let d = ik.dir.length(); if (d < 1e-5) { ik.dir.set(0, -1, 0); d = 1e-5; }
    ik.dir.multiplyScalar(1 / d); d = clamp(d, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.9985);
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    ik.pp.copy(pole).addScaledVector(ik.dir, -pole.dot(ik.dir)); if (ik.pp.lengthSq() < 1e-8) ik.pp.set(ik.dir.y, -ik.dir.x, 0.3).addScaledVector(ik.dir, -ik.pp.dot(ik.dir)); ik.pp.normalize();
    ik.E.copy(S).addScaledVector(ik.dir, a).addScaledVector(ik.pp, h);
    ik.u1.copy(ik.E).sub(S).multiplyScalar(1 / l1);
    ik.u2.copy(S).addScaledVector(ik.dir, d).sub(ik.E).multiplyScalar(1 / l2);
    ik.hw.crossVectors(ik.pp, ik.dir).normalize();
  }
  const spaceBone = (sp) => sp === 'root' ? -1 : I[sp];
  const _S = new V3(), _W = new V3(), _pole = new V3(), _palm = new V3(), _fing = new V3(), _al = new V3(), _n = new V3(), _nt = new V3();
  function shoulderPos(s, out) { const r = R[s]; xf(I.chest, r.sh, out); out.y += 0.0028 * st.breath; return out; }
  function solveArm(s, spec, out) {
    const r = R[s], b = spaceBone(spec.sp);
    shoulderPos(s, _S);
    _W.set(spec.wrist[0], spec.wrist[1], spec.wrist[2]); _pole.set(spec.pole[0], spec.pole[1], spec.pole[2]); _palm.set(spec.palm[0], spec.palm[1], spec.palm[2]);
    const hasF = !!spec.fing; if (hasF) _fing.set(spec.fing[0], spec.fing[1], spec.fing[2]);
    if (b >= 0) { xf(b, _W, _W); _pole.applyQuaternion(bq[b]); _palm.applyQuaternion(bq[b]); if (hasF) _fing.applyQuaternion(bq[b]); }
    ik2(_S, _W, _pole, L1A, L2A);
    basisQ(out.qu, ik.u1, ik.hw).multiply(r.armInv);
    basisQ(out.qf, ik.u2, ik.hw).multiply(r.armInv);
    // 手: 指の向きは前腕から 70°まで
    if (hasF) { _al.copy(_fing).normalize(); const c = _al.dot(ik.u2), lim = Math.cos(70 * DEG); if (c < lim) { _v.copy(_al).addScaledVector(ik.u2, -c).normalize(); _al.copy(ik.u2).multiplyScalar(lim).addScaledVector(_v, Math.sin(70 * DEG)); } } else _al.copy(ik.u2);
    _n.copy(_palm).addScaledVector(_al, -_palm.dot(_al)); if (_n.lengthSq() < 1e-6) _n.copy(ik.hw).multiplyScalar(r.sg); _n.normalize();
    basisQ(out.qh, _al, _n).multiply(r.handInv);
    // 前腕のひねり: 手のひらの向きの 6 割を前腕の手首側が受け持つ
    _nt.copy(_n).addScaledVector(ik.u2, -_n.dot(ik.u2)).normalize().multiplyScalar(r.sg);
    const dd = _nt.dot(ik.hw), k = dd < -0.5 ? 0.25 : 0.6;
    _nt.multiplyScalar(k).addScaledVector(ik.hw, 1 - k); if (_nt.lengthSq() < 1e-6) _nt.copy(ik.hw); _nt.normalize();
    basisQ(out.qt, ik.u2, _nt).multiply(r.armInv);
  }
  function solveLeg(s, spec, out) {
    const r = R[s];
    xf(I.pelvis, r.hip, _S); _W.set(spec.ankle[0], spec.ankle[1], spec.ankle[2]); _pole.set(spec.pole[0], spec.pole[1], spec.pole[2]);
    ik2(_S, _W, _pole, L1L, L2L);
    basisQ(out.qt, ik.u1, ik.hw).multiply(r.thighInv);
    basisQ(out.qs, ik.u2, ik.hw).multiply(r.shinInv);
    _al.set(spec.toe[0], spec.toe[1], spec.toe[2]).normalize(); _n.set(spec.up[0], spec.up[1], spec.up[2]);
    basisQ(out.qf, _al, _n).multiply(r.footInv);
  }
  const slerp4 = (dst, a, b, w, keys) => { for (const k of keys) dst[k].copy(a[k]).slerp(b[k], w); };
  const AK = ['qu', 'qf', 'qt', 'qh'], LK = ['qt', 'qs', 'qf'];
  const tmpArm = { qu: new Q4(), qf: new Q4(), qt: new Q4(), qh: new Q4() }, tmpLeg = { qt: new Q4(), qs: new Q4(), qf: new Q4() };
  const _aimSpec = { sp: 'root', wrist: [0, 0, 0], pole: [0, 0, 0], palm: [0, 0, 0], fing: [0, 0, 0], hand: 'open' };
  const _inv = new M4(), _rootQ = new Q4(), _rootP = new V3(), _rootS = new V3(), _rot3 = new THREE.Matrix3(), _rot3i = new THREE.Matrix3(), _m4 = new M4();

  function applyLimbs(s) {
    const r = R[s], sfx = s;
    // 腕
    const iu = I['upperArm' + sfx], ie = I['elbow' + sfx], ifo = I['foreArm' + sfx], it = I['foreTwist' + sfx], ih = I['hand' + sfx], isl = I['sleeve' + sfx];
    shoulderPos(s, bp[iu]); bq[iu].copy(r.arm.qu);
    bp[ie].copy(r.el).sub(r.sh).applyQuaternion(r.arm.qu).add(bp[iu]); bp[ifo].copy(bp[ie]); bp[it].copy(bp[ie]);
    bq[ifo].copy(r.arm.qf); bq[it].copy(r.arm.qt); bq[ie].copy(r.arm.qu).slerp(r.arm.qf, 0.5);
    bp[ih].copy(r.wr).sub(r.el).applyQuaternion(r.arm.qf).add(bp[ie]); bq[ih].copy(r.arm.qh);
    bq[isl].copy(r.arm.qu); bp[isl].copy(bp[iu]).add(r.sway);
    // 指
    const c = r.curl;
    for (let f = 0; f < 5; f++) {
      const F = r.fingers[f];
      _q.setFromAxisAngle(r.nAxis, SPREAD[f] * c[15] * DEG);
      if (f === 0) _q.premultiply(_q2.setFromAxisAngle(r.aAxis, c[16] * DEG));
      bq[F.b[0]].copy(bq[ih]).multiply(_q).multiply(_q2.setFromAxisAngle(F.axis, c[f * 3] * DEG));
      bp[F.b[0]].copy(F.j[0]).sub(r.wr).applyQuaternion(bq[ih]).add(bp[ih]);
      bq[F.b[1]].copy(bq[F.b[0]]).multiply(_q2.setFromAxisAngle(F.axis, c[f * 3 + 1] * DEG));
      bp[F.b[1]].copy(F.j[1]).sub(F.j[0]).applyQuaternion(bq[F.b[0]]).add(bp[F.b[0]]);
      bq[F.b[2]].copy(bq[F.b[1]]).multiply(_q2.setFromAxisAngle(F.axis, c[f * 3 + 2] * DEG));
      bp[F.b[2]].copy(F.j[2]).sub(F.j[1]).applyQuaternion(bq[F.b[1]]).add(bp[F.b[1]]);
    }
    // 脚
    const ith = I['thigh' + sfx], ik_ = I['knee' + sfx], ish = I['shin' + sfx], ift = I['foot' + sfx];
    xf(I.pelvis, r.hip, bp[ith]); bq[ith].copy(r.leg.qt);
    bp[ik_].copy(r.knee).sub(r.hip).applyQuaternion(r.leg.qt).add(bp[ith]); bp[ish].copy(bp[ik_]);
    bq[ish].copy(r.leg.qs); bq[ik_].copy(r.leg.qt).slerp(r.leg.qs, 0.5);
    bp[ift].copy(r.ankle).sub(r.knee).applyQuaternion(r.leg.qs).add(bp[ik_]); bq[ift].copy(r.leg.qf);
  }
  function writeBones() {
    for (let i = 0; i < NB; i++) {
      const m = boneObj[i].matrix; m.makeRotationFromQuaternion(bq[i]);
      _v.copy(rest[i]).applyQuaternion(bq[i]); m.setPosition(bp[i].x - _v.x, bp[i].y - _v.y, bp[i].z - _v.z);
      boneObj[i].matrixWorldNeedsUpdate = true;
    }
    for (const k in jointObj) { const j = jointObj[k]; j.o.matrix.makeRotationFromQuaternion(bq[j.b]).setPosition(bp[j.b]); j.o.matrixWorldNeedsUpdate = true; }
  }

  // ---- 当たり（髪用: 世界座標のカプセル）
  const caps = [];
  const capDefs = [['pelvis', 'chest', 0.095], ['chest', null, 0.085], ['upperArmL', 'upperArmR', 0.055], ['upperArmL', 'foreArmL', 0.037], ['foreArmL', 'handL', 0.032], ['upperArmR', 'foreArmR', 0.037], ['foreArmR', 'handR', 0.032], ['thighL', 'shinL', 0.066], ['thighR', 'shinR', 0.066]];
  for (const d of capDefs) caps.push({ a: new V3(), b: new V3(), r: d[2] });
  const neckBase = new V3(0, P.joints.shoulder[1] + 0.03, P.joints.shoulder[2] + 0.005);
  function updateCaps() {
    capDefs.forEach((d, i) => {
      const c = caps[i]; c.a.copy(bp[I[d[0]]]); if (d[1]) c.b.copy(bp[I[d[1]]]); else xf(I.chest, neckBase, c.b);
      c.a.applyMatrix4(root.matrixWorld); c.b.applyMatrix4(root.matrixWorld);
    });
  }
  // ---- 布の当たり（計算座標 = 世界の向き, 原点は root）
  const clothCols = [], ccPool = [];
  const cc = (i) => ccPool[i] || (ccPool[i] = { t: 0, a: [0, 0, 0], b: [0, 0, 0], c: [0, 0, 0], p: [0, 0, 0], n: [0, 1, 0], r: 0 });
  const _v5b = new V3();
  const toSim = (v, arr) => { _v5.copy(v).applyQuaternion(_rootQ); arr[0] = _v5.x; arr[1] = _v5.y; arr[2] = _v5.z; };
  const bodyCapDefs = [['pelvis', 'spine1', 0.086], ['thighL', 'thighR', 0.096], ['thighL', 'shinL', 0.068], ['thighR', 'shinR', 0.068], ['shinL', 'footL', 0.047], ['shinR', 'footR', 0.047]];
  const footTip = new V3(0, -0.035, 0.11);
  // k: 脚の位置の補間（0=骨盤に対して立ち姿のままの脚, 1=今の脚）。置き直しの時だけ 1 未満を使う
  const _jp = {};
  function jointPos(name, k) {
    const o = _jp[name] || (_jp[name] = new V3()); o.copy(bp[I[name]]);
    if (k < 1 && /^(shin|foot)/.test(name)) { xf(I.pelvis, rest[I[name]], _v4); o.lerpVectors(_v4, o, k); }
    return o;
  }
  // 順番が大事: 後ろの当たりほど優先される（手 → 胴と脚 → 座面など外の物）。手と膝に挟まれた布は、膝の外側に残る
  let armLift = 0;       // 座る動きの間、腕の当たりを上から降ろす量
  function buildClothColliders(ctx, k = 1) {
    clothCols.length = 0; let n = 0;
    // 置き直しの終わりごろ、腕は上から降りてくる（布は手の下・内側に収まる）
    if (k > 0.55) for (const s of ['L', 'R']) {
      const up = k < 1 ? (1 - smoothstep(0.55, 1, k)) * 0.3 : armLift;
      const c = cc(n++); c.t = 0; toSim(bp[I['foreArm' + s]], c.a); toSim(bp[I['hand' + s]], c.b); c.a[1] += up; c.b[1] += up; c.r = 0.031; clothCols.push(c);
      const h = cc(n++); h.t = 2; xf(I['hand' + s], R[s].palm, _v4); toSim(_v4, h.c); h.c[1] += up; h.r = 0.037; clothCols.push(h);
    }
    for (const d of bodyCapDefs) { const c = cc(n++); c.t = 0; toSim(jointPos(d[0], k), c.a); toSim(jointPos(d[1], k), c.b); c.r = d[2]; clothCols.push(c); }
    // 両ももの間・両すねの間のすき間をふさぐ（膝をそろえている時。布が間へ引き込まれて脚を抜けるのを防ぐ）
    for (const d of [['thighL', 'thighR', 'shinL', 'shinR', 0.058, 0.2], ['shinL', 'shinR', 'footL', 'footR', 0.04, 0.17]]) {
      const a0 = jointPos(d[0], k), a1 = jointPos(d[1], k), b0 = jointPos(d[2], k), b1 = jointPos(d[3], k);
      if (b0.distanceTo(b1) > d[5]) continue;
      const c = cc(n++); c.t = 0; _v4.copy(a0).add(a1).multiplyScalar(0.5); toSim(_v4, c.a); _v4.copy(b0).add(b1).multiplyScalar(0.5); toSim(_v4, c.b); c.r = d[4]; clothCols.push(c);
    }
    for (const s of ['L', 'R']) {
      // 膝がしら（曲げるほど関節の中心より外へ張り出す）
      const hp = jointPos('thigh' + s, k), kn = jointPos('shin' + s, k), an = jointPos('foot' + s, k);
      _v4.copy(kn).sub(hp).normalize(); _v5b.copy(an).sub(kn).normalize(); _v4.sub(_v5b); const bend = Math.min(1, _v4.length() / 1.414); if (bend > 1e-4) _v4.normalize();
      _v4.multiplyScalar(0.016 * bend).add(kn); const c = cc(n++); c.t = 2; toSim(_v4, c.c); c.r = 0.066 + 0.008 * bend; clothCols.push(c);
      if (k >= 1) { const f = cc(n++); f.t = 0; toSim(bp[I['foot' + s]], f.a); _v4.copy(footTip).applyQuaternion(bq[I['foot' + s]]).add(bp[I['foot' + s]]); toSim(_v4, f.b); f.r = 0.04; clothCols.push(f); }
    }
    if (ctx.colliders) for (const o of ctx.colliders) {
      const c = cc(n++);
      const w2s = (v, arr) => { arr[0] = v.x - _rootP.x; arr[1] = v.y - _rootP.y; arr[2] = v.z - _rootP.z; };
      // 置き直しの間は、座面や床が下からせり上がってくる（腰を下ろす動きの代わり）
      const low = (1 - k) * 0.62, lower = (arr, nn) => { arr[0] -= nn.x * low; arr[1] -= nn.y * low; arr[2] -= nn.z * low; };
      if (o.type === 'plane') { c.t = 1; w2s(o.p, c.p); lower(c.p, o.n); c.n[0] = o.n.x; c.n[1] = o.n.y; c.n[2] = o.n.z; }
      else if (o.type === 'disc') { c.t = 3; w2s(o.c, c.c); lower(c.c, o.n); c.n[0] = o.n.x; c.n[1] = o.n.y; c.n[2] = o.n.z; c.r = o.r; }
      else if (o.type === 'sphere') { c.t = 2; w2s(o.c, c.c); c.r = o.r; }
      else if (o.type === 'capsule') { c.t = 0; w2s(o.a, c.a); w2s(o.b, c.b); c.r = o.r; }
      else { n--; continue; }
      clothCols.push(c);
    }
    return clothCols;
  }
  const simXf = (b) => {       // 基準座標 → 計算座標（骨 b に付いた点）
    const q = _q.copy(_rootQ).multiply(bq[b]), e = _m4.makeRotationFromQuaternion(q).elements;
    _v.copy(rest[b]).applyQuaternion(q); _v2.copy(bp[b]).applyQuaternion(_rootQ).sub(_v);
    const m = [e[0], e[4], e[8], _v2.x, e[1], e[5], e[9], _v2.y, e[2], e[6], e[10], _v2.z];
    return (src, so, dst, d) => { const x = src[so], y = src[so + 1], z = src[so + 2]; dst[d] = m[0] * x + m[1] * y + m[2] * z + m[3]; dst[d + 1] = m[4] * x + m[5] * y + m[6] * z + m[7]; dst[d + 2] = m[8] * x + m[9] * y + m[10] * z + m[11]; };
  };
  const knot = new V3(...(P.bowKnot || [0, 0.79, -0.085])), _ra = [[0, 0, 0], [0, 0, 0]], _rd = [[0, 0, 0], [0, 0, 0]];
  const env = { xfTop: null, xfBody: null, raiseL: 0, raiseR: 0, gravity: [0, -9.8, 0], wind: [0, 0, 0], shape: 1, colliders: clothCols, time: 0, guard: { p: [0, 0, 0], n: [0, 0, 1], w: 0 },
    lap: { o: [0, 0, 0], a: [0, 0, 1], u: [1, 0, 0], n: [0, 1, 0], sd: [0, -1, 0], la: 0.3, hw0: 0.1, hw1: 0.12, r: 0.062, w: 0 } };

  const api = {
    root, chest, bones, eyeHeight: P.eyeH, poseNames: Object.keys(POSES), meshes, skeleton, skirt, P, tris, st, rig: R, _clothCols: clothCols,
    setPose(name, time = 0.5) {
      if (!POSES[name] || name === st.pose) return;
      st.snapTorso.set(st.torso); st.snapSkirt = st.skirtShape;
      for (const s of ['L', 'R']) { slerp4(R[s].snapArm, R[s].arm, R[s].arm, 0, AK); slerp4(R[s].snapLeg, R[s].leg, R[s].leg, 0, LK); }
      st.pose = name; st.blend = time <= 0 ? 1 : 0; st.dur = Math.max(time, 1e-3);
    },
    // 腕をその点（世界座標）へ伸ばす。target=null で解除
    aimArm(side, worldTarget, weight = 1) { const a = R[side].aim; if (worldTarget) { (a.target || (a.target = new V3())).copy(worldTarget); a.wT = weight; } else a.wT = 0; },
    handPos(side, out = new V3()) { const r = R[side]; return xf(I['hand' + side], r.palm, out).applyMatrix4(root.matrixWorld); },
    colliders() { return caps; },
    // 布をいまの姿勢に合わせて置き直す（場面の切り替え直後など）
    resetCloth() { skirtNeedsReset = true; ribbons.reset(); },
    update(dt, ctx = {}) {
      dt = Math.min(Math.max(dt, 0), 0.1); st.time += dt; const t = st.time;
      root.updateWorldMatrix(true, false);
      root.matrixWorld.decompose(_rootP, _rootQ, _rootS);
      st.breath = 0.5 - 0.5 * Math.cos(t * Math.PI * 2 / 3.8);
      // ---- 胴: 目標ポーズ + 手続きのゆらぎ
      const B = POSES[st.pose](t), T = st.torso, sitting = B.pelvis[1] < 0.4;
      if (st.blend < 1) st.blend = Math.min(1, st.blend + dt / st.dur);
      const w = st.blend * st.blend * st.blend * (st.blend * (st.blend * 6 - 15) + 10);
      for (let i = 0; i < 6; i++) T[i] = lerp(st.snapTorso[i], B.pelvis[i], w);
      for (let i = 0; i < 9; i++) T[6 + i] = lerp(st.snapTorso[6 + i], B.spine[i], w);
      st.skirtShape = lerp(st.snapSkirt, B.skirt, w);
      const tt = _torso; tt.set(T);
      const sw = sitting ? 0.35 : 1, s1 = Math.sin(t * 0.52), s2 = Math.sin(t * 0.33 + 1.3), br = st.breath;
      tt[0] += 0.0045 * s1 * sw; tt[5] += 0.007 * s1 * sw; tt[8] -= 0.005 * s1 * sw; tt[4] += 0.012 * s2 * sw; tt[13] += 0.014 * Math.sin(t * 0.27 + 0.5);
      tt[1] += 0.0012 * br; tt[9] -= 0.006 * br; tt[12] -= 0.010 * br; tt[14] += 0.004 * s2;
      solveTorso(tt);
      // ---- 腕と脚
      for (const s of ['L', 'R']) {
        const r = R[s];
        solveArm(s, B['arm' + s], tmpArm); slerp4(r.arm, r.snapArm, tmpArm, w, AK);
        // 伸ばす手（なぞり中）
        const a = r.aim; a.w = damp(a.w, a.wT, 7, dt);
        if (a.w > 0.002 && a.target) {
          shoulderPos(s, _S); _inv.copy(root.matrixWorld).invert(); _v3.copy(a.target).applyMatrix4(_inv);
          _v2.copy(_v3).sub(_S); const d = _v2.length() || 1; _v2.multiplyScalar(1 / d);
          const reach = Math.min(Math.max(d - 0.05, 0.2), (L1A + L2A) * 0.94);
          _v3.copy(_S).addScaledVector(_v2, reach);
          _aimSpec.wrist[0] = _v3.x; _aimSpec.wrist[1] = _v3.y; _aimSpec.wrist[2] = _v3.z;
          _aimSpec.pole[0] = r.sg * 0.55; _aimSpec.pole[1] = -0.8; _aimSpec.pole[2] = -0.3;
          _aimSpec.palm[0] = _v2.x; _aimSpec.palm[1] = _v2.y - 0.3; _aimSpec.palm[2] = _v2.z;
          _aimSpec.fing[0] = _v2.x * 0.75; _aimSpec.fing[1] = _v2.y * 0.75 + 0.66; _aimSpec.fing[2] = _v2.z * 0.75;
          solveArm(s, _aimSpec, a.q); slerp4(r.arm, r.arm, a.q, a.w, AK);
        }
        solveLeg(s, B['leg' + s], tmpLeg); slerp4(r.leg, r.snapLeg, tmpLeg, w, LK);
        // 指: 形へなめらかに + わずかな動き
        const shp = SHAPES[a.w > 0.5 ? 'open' : B['arm' + s].hand] || SHAPES.relax, c = r.curl, kk = r.curlInit ? 1 - Math.exp(-9 * dt) : 1; r.curlInit = true;
        for (let f = 0; f < 5; f++) for (let j = 0; j < 3; j++) {
          const idle = shp === SHAPES.grip ? 0.8 : 3.2;
          const tg = shp.c[f][j] + idle * noise1(t * 0.55 + f * 3.1 + j * 1.7 + (s === 'L' ? 0 : 9.3));
          c[f * 3 + j] += (tg - c[f * 3 + j]) * kk;
        }
        c[15] += (shp.spread - c[15]) * kk; c[16] += (shp.opp - c[16]) * kk;
        // 袖のふくらみの揺れ（肩の加速度と風で遅れて動く）
        shoulderPos(s, _v).applyQuaternion(_rootQ).add(_rootP);
        if (!r.shInit) { r.shPrev.copy(_v); r.shInit = true; }
        _v2.copy(_v).sub(r.shPrev).multiplyScalar(dt > 0 ? 1 / dt : 0); r.shPrev.copy(_v);
        if (_v2.lengthSq() > 900) _v2.set(0, 0, 0);
        _v3.copy(_v2).sub(r.shVel); r.shVel.copy(_v2);       // 速度の変化
        if (dt > 0) {
          const wv = ctx.wind || Gc.wind; _v4.set(wv.x, wv.y, wv.z).sub(_v2).multiplyScalar(0.012 * (1 + 0.5 * Math.sin(t * 9 + r.sg)));
          _v3.multiplyScalar(-0.5).add(_v4.multiplyScalar(dt * 60)); _v3.applyQuaternion(_q.copy(_rootQ).invert());
          r.swayV.addScaledVector(_v3, 0.02).addScaledVector(r.sway, -220 * dt).multiplyScalar(Math.exp(-9 * dt));
          r.sway.addScaledVector(r.swayV, dt); const sl = r.sway.length(); if (sl > 0.012) r.sway.multiplyScalar(0.012 / sl);
        }
        applyLimbs(s);
      }
      writeBones();
      // ---- 布
      if (!st.rootInit) { st.rootPrev.copy(_rootP); st.rootInit = true; }
      _v.copy(_rootP).sub(st.rootPrev); st.rootPrev.copy(_rootP);
      const jump = _v.length() > 2.0;
      if (dt > 0 && !jump) { _v.multiplyScalar(1 / dt); _v2.copy(_v).sub(st.rootVel).multiplyScalar(1 / dt); st.rootVel.copy(_v); st.rootAcc.lerp(_v2, 0.35); const al = st.rootAcc.length(); if (al > 40) st.rootAcc.multiplyScalar(40 / al); } else st.rootAcc.multiplyScalar(0);
      const wv = ctx.wind || Gc.wind, vv = ctx.vel || st.rootVel;
      env.wind[0] = wv.x - vv.x; env.wind[1] = wv.y - vv.y; env.wind[2] = wv.z - vv.z;
      env.gravity[0] = -st.rootAcc.x; env.gravity[1] = -9.8 - st.rootAcc.y; env.gravity[2] = -st.rootAcc.z;
      env.shape = st.skirtShape; env.time = t;
      env.xfTop = simXf(I.spine1); env.xfBody = simXf(I.pelvis);
      // 太ももの上がり具合（骨盤に対する角度 25°→70° で 0→1）
      for (const s of ['L', 'R']) { const a = 2 * Math.acos(Math.min(1, Math.abs(_q.copy(bq[I.pelvis]).invert().multiply(bq[I['thigh' + s]]).w))); env['raise' + s] = smoothstep(25 * DEG, 70 * DEG, a); }
      { // すねの前面（両膝の中点を通り、すねの向きに沿う面）
        const kl = bp[I.shinL], kr = bp[I.shinR];
        _v.copy(bp[I.footL]).sub(kl).add(bp[I.footR]).sub(kr).normalize(); toSim(_v, env.lap.sd); _v2.copy(kl).sub(kr); _v3.crossVectors(_v, _v2).normalize();
        _v4.copy(kl).add(kr).multiplyScalar(0.5); toSim(_v4, env.guard.p); toSim(_v3, env.guard.n); env.guard.w = Math.min(env.raiseL, env.raiseR);
        // ひざの面（両ももの軸を通る面。法線は上・前側）
        const hl = bp[I.thighL], hr = bp[I.thighR], lp = env.lap;
        _v.copy(hl).add(hr).multiplyScalar(0.5); toSim(_v, lp.o); _v2.copy(_v4).sub(_v); lp.la = _v2.length() || 1e-3; _v2.multiplyScalar(1 / lp.la); toSim(_v2, lp.a);
        _v3.copy(hl).sub(hr); lp.hw0 = _v3.length() * 0.5 + 0.034; _v3.addScaledVector(_v2, -_v3.dot(_v2)).normalize(); toSim(_v3, lp.u);
        _v.crossVectors(_v2, _v3).normalize(); toSim(_v, lp.n); lp.hw1 = kl.distanceTo(kr) * 0.5 + 0.034; lp.w = env.guard.w; }
      if (skirtNeedsReset && ctx._init) skirt.reset(env);
      else if (skirtNeedsReset) {
        // 置き直し: 立ち姿の脚から今の脚へ動かしながら数十歩だけ進め、脚の上に正しく掛ける
        buildClothColliders(ctx, 0); skirt.reset(env);
        const w0 = env.wind.slice(), g0 = env.gravity.slice(), gw0 = env.guard.w, lw0 = env.lap.w; env.guard.w = 0; env.mu = 0; env.cdamp = 0.55; env.wind.fill(0); env.gravity[0] = 0; env.gravity[1] = -9.8; env.gravity[2] = 0;
        for (let i = 0; i < 70; i++) { const k = i / 50 >= 1 ? 1 : smoothstep(0, 1, i / 50) * 0.999; env.lap.w = lw0 * smoothstep(0.75, 1, k); buildClothColliders(ctx, k); skirt.step(1 / 60, env); }
        env.wind[0] = w0[0]; env.wind[1] = w0[1]; env.wind[2] = w0[2]; env.gravity[0] = g0[0]; env.gravity[1] = g0[1]; env.gravity[2] = g0[2];
        env.guard.w = gw0; env.cdamp = 0.8; st.still = 0.4; skirtNeedsReset = false;
      }
      // 摩擦は、姿勢が落ち着いてから効かせる（動いている脚に布が貼り付いて突き抜けるのを防ぐ）
      st.still = st.blend < 1 ? 0 : Math.min(1, (st.still || 0) + dt); env.mu = 0.85 * smoothstep(0.3, 0.9, st.still);
      armLift = sitting && st.blend < 1 ? (1 - smoothstep(0.5, 1, st.blend)) * 0.3 : 0;
      buildClothColliders(ctx, 1);
      if (dt > 0) skirt.step(dt, env);
      _rot3.setFromMatrix4(_m4.makeRotationFromQuaternion(_rootQ)); _rot3i.copy(_rot3).transpose();
      skirt.write(_rot3i);
      // リボン
      for (let k = 0; k < 2; k++) {
        const sx = k === 0 ? 1 : -1; _v.set(knot.x + sx * 0.008, knot.y - 0.008, knot.z); xf(I.spine1, _v, _v).applyQuaternion(_rootQ); _ra[k][0] = _v.x; _ra[k][1] = _v.y; _ra[k][2] = _v.z;
        _v.set(sx * 0.55, -0.2, -0.8).normalize().applyQuaternion(bq[I.spine1]).applyQuaternion(_rootQ); _rd[k][0] = _v.x; _rd[k][1] = _v.y; _rd[k][2] = _v.z;
      }
      _v.set(0, 0, -1).applyQuaternion(bq[I.spine1]).applyQuaternion(_rootQ); ribbons.setOut([_v.x, _v.y, _v.z]);
      if (dt > 0) ribbons.step(dt, _ra, _rd, env, skirt);
      ribbons.write(_rot3i);
      root.updateMatrixWorld(true);
      updateCaps();
    },
  };
  let skirtNeedsReset = true;
  const _torso = new Float32Array(15);
  // 初期姿勢
  { const B = POSES.stand(0); for (let i = 0; i < 6; i++) st.torso[i] = B.pelvis[i]; for (let i = 0; i < 9; i++) st.torso[6 + i] = B.spine[i]; st.snapTorso.set(st.torso); solveTorso(st.torso); for (const s of ['L', 'R']) { solveArm(s, B['arm' + s], R[s].arm); solveLeg(s, B['leg' + s], R[s].leg); slerp4(R[s].snapArm, R[s].arm, R[s].arm, 0, AK); slerp4(R[s].snapLeg, R[s].leg, R[s].leg, 0, LK); } }
  if (opts.pose && POSES[opts.pose]) { st.pose = opts.pose; st.blend = 1; }
  api.update(0, { _init: true });      // 布の置き直しは、当たり(ctx.colliders)が分かる最初の update で行う
  return api;
}

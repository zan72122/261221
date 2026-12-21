// 体とドレス: 胸もとの肌・身頃・えり/腰/首の飾り・袖・腕（2 ボーン IK）・手（指つき）・スカート・背のリボン・ティアラ
// 座標はすべて「頭ローカル」（headSpace の子）。スカートだけ姫ローカル（group の子）で、ひねりは高さの重みで。
import * as THREE from '../../lib/three.module.js';
import { decodePos } from './binload.js';
import { makeSkinMaterial } from './skin.js';
import { makeClothMaterial, COL } from './cloth.js';
import { FD } from './facedef.js';
import { BD } from './bodydef.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const normAttr = (arr, n) => new THREE.BufferAttribute(arr, n, true);
const DEG = Math.PI / 180;
export const HAND_S = 0.80;

function bakedGeometry(t) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(decodePos(t.pos, t.min, t.max), 3));
  g.setAttribute('normal', normAttr(t.nor, 3));
  g.setAttribute('aMask', normAttr(t.mask, 4));
  g.setIndex(new THREE.BufferAttribute(t.idx, 1));
  return g;
}

// ---- 手続きメッシュの寄せ集め（position / normal / aC）
class Builder {
  constructor() { this.pos = []; this.nor = []; this.c = []; this.idx = []; }
  get n() { return this.pos.length / 3; }
  // THREE の形を行列つきで足す（非一様スケールでも法線は逆転置で）
  add(geom, m, c) {
    const base = this.n, p = geom.attributes.position, nn = geom.attributes.normal;
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nn, i).applyMatrix3(nm).normalize(); this.nor.push(v.x, v.y, v.z);
      this.c.push(c[0], c[1], c[2], c[3]);
    }
    const ix = geom.index.array; for (let i = 0; i < ix.length; i++) this.idx.push(base + ix[i]);
    geom.dispose();
    return this;
  }
  // 閉じた曲線に沿う帯（断面は楕円: 上下 hy・外向き hz）。center は輪の中心（外向きを決める）
  ring(curve, center, hy, hz, sides, cf) {
    const n = curve.length / 3, base = this.n;
    const P = (i) => { const k = ((i % n) + n) % n; return V(curve[k * 3], curve[k * 3 + 1], curve[k * 3 + 2]); };
    let flip = false;
    for (let i = 0; i < n; i++) {
      const p = P(i), t = P(i + 1).sub(P(i - 1)).normalize();
      const o = p.clone().sub(center); o.addScaledVector(t, -o.dot(t)); o.y *= 0.2; o.normalize();
      const u = new THREE.Vector3().crossVectors(o, t).normalize(); if (u.y < 0) { u.negate(); if (i === 0) flip = true; }
      for (let s = 0; s < sides; s++) {
        const a = s / sides * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
        this.pos.push(p.x + u.x * hy * cs + o.x * hz * (sn + 0.6), p.y + u.y * hy * cs + o.y * hz * (sn + 0.6), p.z + u.z * hy * cs + o.z * hz * (sn + 0.6));
        const nx = u.x * cs / hy + o.x * sn / hz, ny = u.y * cs / hy + o.y * sn / hz, nz = u.z * cs / hy + o.z * sn / hz, l = Math.hypot(nx, ny, nz);
        this.nor.push(nx / l, ny / l, nz / l);
        const c = cf(cs, i / n); this.c.push(c[0], c[1], c[2], c[3]);
      }
    }
    for (let i = 0; i < n; i++) for (let s = 0; s < sides; s++) {
      const a = base + i * sides + s, b = base + i * sides + (s + 1) % sides, c = base + ((i + 1) % n) * sides + s, d = base + ((i + 1) % n) * sides + (s + 1) % sides;
      if (flip) this.idx.push(a, d, b, a, c, d); else this.idx.push(a, b, d, a, d, c);
    }
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aC', new THREE.Float32BufferAttribute(this.c, 4));
    g.setIndex(this.idx);
    return g;
  }
}
const TRS = (px, py, pz, sx = 1, sy = sx, sz = sx, q = null) => new THREE.Matrix4().compose(V(px, py, pz), q || new THREE.Quaternion(), V(sx, sy, sz));

// ---- 腕（肩→ひじ→手首の筒。毎フレーム作り直す）
function makeLimb(mat) {
  const R = 22, S = 12, nv = (R + 1) * S;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), mask = new Uint8Array(nv * 4);
  for (let i = 0; i < nv; i++) { mask[i * 4 + 1] = 235; mask[i * 4 + 3] = 255; }
  const idx = [];
  for (let i = 0; i < R; i++) for (let s = 0; s < S; s++) { const a = i * S + s, b = i * S + (s + 1) % S, c = a + S, d = b + S; idx.push(a, b, d, a, d, c); }
  const g = new THREE.BufferGeometry();
  const aP = new THREE.BufferAttribute(pos, 3), aN = new THREE.BufferAttribute(nor, 3);
  aP.setUsage(THREE.DynamicDrawUsage); aN.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', aP); g.setAttribute('normal', aN); g.setAttribute('aMask', normAttr(mask, 4)); g.setIndex(idx);
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false;
  const cen = new Float32Array((R + 1) * 3);
  const [r0, r1, r2] = BD.rArm;
  const rad = (s) => (s < 0.5 ? r0 + (r1 - r0) * (s * 2) + 0.0015 * Math.sin(Math.PI * s * 2)
    : r1 + (r2 - r1) * Math.pow((s - 0.5) * 2, 1.3) + 0.0032 * Math.sin(Math.PI * Math.min((s - 0.5) * 2.6, 1)) * (1 - (s - 0.5) * 2));
  const pl = (s, A, B, C, o, k) => { // 折れ線上の点
    const t = Math.min(Math.max(s, 0), 1);
    if (t < 0.5) { const u = t * 2; o[k] = A.x + (B.x - A.x) * u; o[k + 1] = A.y + (B.y - A.y) * u; o[k + 2] = A.z + (B.z - A.z) * u; }
    else { const u = (t - 0.5) * 2; o[k] = B.x + (C.x - B.x) * u; o[k + 1] = B.y + (C.y - B.y) * u; o[k + 2] = B.z + (C.z - B.z) * u; }
  };
  const t3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  function update(A, B, C) {
    for (let i = 0; i <= R; i++) {
      const s = i / R, d = 0.07 * Math.min(1, s * 6, (1 - s) * 6);
      pl(s - d, A, B, C, t3, 0); pl(s, A, B, C, t3, 3); pl(s + d, A, B, C, t3, 6);
      cen[i * 3] = 0.25 * t3[0] + 0.5 * t3[3] + 0.25 * t3[6]; cen[i * 3 + 1] = 0.25 * t3[1] + 0.5 * t3[4] + 0.25 * t3[7]; cen[i * 3 + 2] = 0.25 * t3[2] + 0.5 * t3[5] + 0.25 * t3[8];
    }
    let ux = 0, uy = 0, uz = 1;
    for (let i = 0; i <= R; i++) {
      const a = Math.max(i - 1, 0), b = Math.min(i + 1, R);
      let tx = cen[b * 3] - cen[a * 3], ty = cen[b * 3 + 1] - cen[a * 3 + 1], tz = cen[b * 3 + 2] - cen[a * 3 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const dd = ux * tx + uy * ty + uz * tz; ux -= dd * tx; uy -= dd * ty; uz -= dd * tz;
      const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      const r = rad(i / R) * (i >= R - 2 ? (i === R ? 0.55 : i === R - 1 ? 0.88 : 0.98) : 1);
      for (let s = 0; s < S; s++) {
        const an = s / S * Math.PI * 2, cs = Math.cos(an), sn = Math.sin(an), o = (i * S + s) * 3;
        const nx = ux * cs + vx * sn, ny = uy * cs + vy * sn, nz = uz * cs + vz * sn;
        pos[o] = cen[i * 3] + nx * r; pos[o + 1] = cen[i * 3 + 1] + ny * r; pos[o + 2] = cen[i * 3 + 2] + nz * r;
        nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
      }
    }
    aP.needsUpdate = true; aN.needsUpdate = true;
  }
  return { mesh, update, vertexCount: nv };
}

// ---- 手（手のひら＋指 4 本×3 節＋親指 3 節。節ごとの行列でシェーダが動かす）
const FINGERS = [
  { b: [0.0235, 0.088, 0], L: [0.036, 0.022, 0.019], r: 1.00, sp: -6 },
  { b: [0.0078, 0.094, 0], L: [0.040, 0.025, 0.020], r: 1.00, sp: -1 },
  { b: [-0.0080, 0.090, 0], L: [0.037, 0.023, 0.019], r: 0.95, sp: 5 },
  { b: [-0.0230, 0.080, 0], L: [0.028, 0.017, 0.016], r: 0.82, sp: 11 },
];
const FR = [0.0068, 0.0061, 0.0055];
const THUMB = { b: [0.0260, 0.022, -0.006], L: [0.032, 0.027, 0.022], r: [0.0086, 0.0075, 0.0066] };
function makeHand(mir, faceU) {
  const pos = [], nor = [], bone = [], mask = [], idx = [];
  const add = (geom, bi, sc) => {
    const base = pos.length / 3, p = geom.attributes.position, nn = geom.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = nn.getX(i), ny = nn.getY(i), nz = nn.getZ(i);
      if (sc) { x = x * sc[0] + sc[3]; y = y * sc[1] + sc[4]; z = z * sc[2] + sc[5]; nx /= sc[0]; ny /= sc[1]; nz /= sc[2]; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; }
      pos.push(x * mir, y, z); nor.push(nx * mir, ny, nz); bone.push(bi); mask.push(0, 235, 0, 255);
    }
    const ix = geom.index.array;
    for (let i = 0; i < ix.length; i += 3) { if (mir > 0) idx.push(base + ix[i], base + ix[i + 1], base + ix[i + 2]); else idx.push(base + ix[i], base + ix[i + 2], base + ix[i + 1]); }
    geom.dispose();
  };
  add(new THREE.SphereGeometry(1, 16, 12), 0, [0.0330, 0.0470, 0.0120, 0, 0.046, 0]);
  add(new THREE.SphereGeometry(1, 12, 8), 0, [0.0215, 0.0310, 0.0150, 0, 0.010, 0]);   // 手首〜手のひらの付け根（球に見えないよう平たく長く）
  add(new THREE.SphereGeometry(1, 10, 8), 0, [0.0150, 0.0240, 0.0120, 0.022, 0.030, -0.004]);   // 親指の付け根のふくらみ
  const cap = (r, L) => { const g = new THREE.CapsuleGeometry(r, L, 4, 8); g.translate(0, L / 2, 0); return g; };
  FINGERS.forEach((f, fi) => f.L.forEach((L, j) => add(cap(FR[j] * f.r, L), 1 + fi * 3 + j)));
  THUMB.L.forEach((L, j) => add(cap(THUMB.r[j], L), 13 + j));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aBone', new THREE.Float32BufferAttribute(bone, 1));
  g.setAttribute('aMask', normAttr(new Uint8Array(mask), 4));
  g.setIndex(idx);
  const mat = makeSkinMaterial(faceU, { face: false, bones: 16 });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false;
  const bones = mat.uniforms.uBones.value;
  const m = new THREE.Matrix4(), r = new THREE.Matrix4(), tm = new THREE.Matrix4();
  // 親指の枠
  const tY = V(mir * 0.72, 0.50, -0.40).normalize(), tZh = V(mir * 0.55, -0.25, 0.80);
  const tZ = tZh.clone().addScaledVector(tY, -tZh.dot(tY)).normalize(), tX = new THREE.Vector3().crossVectors(tY, tZ);
  const thumbBase = new THREE.Matrix4().makeBasis(tX, tY, tZ).setPosition(THUMB.b[0] * mir, THUMB.b[1], THUMB.b[2]);
  // M: 手の枠（原点=手首、Y=指先の向き、Z=手の甲の向き）。curl: 0 開く〜1 握る（指 4 本ぶんの配列か数）
  function setPose(M, curl, thumb, spread = 1) {
    bones[0].copy(M);
    for (let fi = 0; fi < 4; fi++) {
      const f = FINGERS[fi], c = typeof curl === 'number' ? curl : curl[fi];
      m.copy(M).multiply(tm.makeTranslation(f.b[0] * mir, f.b[1], f.b[2])).multiply(r.makeRotationZ(mir * f.sp * spread * DEG));
      const ang = [0.10 + 1.25 * c, 0.14 + 1.45 * c, 0.08 + 0.95 * c];
      for (let j = 0; j < 3; j++) {
        m.multiply(r.makeRotationX(-ang[j]));
        bones[1 + fi * 3 + j].copy(m);
        m.multiply(tm.makeTranslation(0, f.L[j], 0));
      }
    }
    m.copy(M).multiply(thumbBase);
    const ta = [0.10 + 0.55 * thumb, 0.18 + 0.75 * thumb, 0.12 + 0.60 * thumb];
    for (let j = 0; j < 3; j++) {
      m.multiply(r.makeRotationX(-ta[j]));
      bones[13 + j].copy(m);
      m.multiply(tm.makeTranslation(0, THUMB.L[j], 0));
    }
  }
  return { mesh, setPose, vertexCount: pos.length / 3 };
}

// 2 ボーン IK: 肩 S・手首の目標 W・ひじの向き pole → ひじ E（W は届く範囲へ寄せる）
const _d = new THREE.Vector3(), _p = new THREE.Vector3();
function solveArm(S, W, pole, a, b, E) {
  _d.subVectors(W, S); let d = _d.length();
  const dmax = (a + b) * 0.985, dmin = Math.abs(a - b) + 0.02;
  if (d > dmax) { W.copy(S).addScaledVector(_d, dmax / d); d = dmax; } else if (d < dmin) { W.copy(S).addScaledVector(_d, dmin / Math.max(d, 1e-5)); d = dmin; }
  _d.subVectors(W, S).divideScalar(d);
  const ca = (a * a + d * d - b * b) / (2 * a * d), sa = Math.sqrt(Math.max(1 - ca * ca, 0));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  E.copy(S).addScaledVector(_d, a * ca).addScaledVector(_p, a * sa);
}

export function buildBody(bodyBin, hairBin, faceU, bodyU) {
  const out = { upper: [], lower: [], headRigid: [], vertexCount: 0 };
  // ---- 胸もとの肌と身頃
  const bust = new THREE.Mesh(bakedGeometry(bodyBin.bust), makeSkinMaterial(faceU, { face: false, breath: bodyU.uBreath }));
  const bodice = new THREE.Mesh(bakedGeometry(bodyBin.bodice), makeClothMaterial(bodyU, { mode: 'bodice', colA: COL.rose, colB: COL.roseDeep, rough: 0.42, spec: 0.16 }));
  bust.frustumCulled = bodice.frustumCulled = false;
  out.upper.push(bust, bodice); out.vertexCount += bodyBin.bust.n + bodyBin.bodice.n;

  // ---- 飾り（えりの金の縁・腰の帯・首のリボンと飾り）
  const cv = bodyBin.curves;
  const wc = cv.waist; let wrx = 0, wz0 = 1, wz1 = -1;
  for (let i = 0; i < wc.length; i += 3) { wrx = Math.max(wrx, wc[i]); wz0 = Math.min(wz0, wc[i + 2]); wz1 = Math.max(wz1, wc[i + 2]); }
  const waistC = V(0, BD.waistY, (wz0 + wz1) / 2), wrz = (wz1 - wz0) / 2;
  const tb = new Builder();
  tb.ring(cv.neck, V(0, -0.24, -0.025), 0.0030, 0.0024, 8, () => [0, 1, 0, 1]);
  tb.ring(cv.waist, waistC, 0.0170, 0.0036, 10, (cs) => [1, Math.abs(cs) > 0.80 ? 1 : 0, 0, 1]);
  tb.ring(cv.choker, V(0, FD.cutY, -0.025), 0.0050, 0.0012, 6, () => [1, 0, 0, 1]);
  // 首の飾り（金の台と緑の石は別マテリアル）
  let cf = 0; for (let i = 0; i < cv.choker.length; i += 3) if (cv.choker[i + 2] > cv.choker[cf + 2]) cf = i;
  const pend = V(cv.choker[cf], cv.choker[cf + 1] - 0.004, cv.choker[cf + 2] + 0.0015);
  tb.add(new THREE.SphereGeometry(1, 12, 8), TRS(pend.x, pend.y, pend.z, 0.0062, 0.0072, 0.0030), [0, 1, 0, 1]);
  // 腰の帯の正面の留め具
  let wf = 0; for (let i = 0; i < wc.length; i += 3) if (wc[i + 2] > wc[wf + 2]) wf = i;
  tb.add(new THREE.SphereGeometry(1, 12, 8), TRS(wc[wf], wc[wf + 1], wc[wf + 2] + 0.003, 0.011, 0.013, 0.005), [0, 1, 0, 1]);
  const trimMat = makeClothMaterial(bodyU, { colA: COL.rose, colB: COL.roseDeep, rough: 0.40, spec: 0.22, side: THREE.DoubleSide });
  const trims = new THREE.Mesh(tb.geometry(), trimMat); trims.frustumCulled = false;
  out.upper.push(trims); out.vertexCount += tb.n;
  const gb = new Builder();
  gb.add(new THREE.SphereGeometry(1, 12, 8), TRS(pend.x, pend.y, pend.z + 0.0022, 0.0040, 0.0050, 0.0026), [0, 0, 0, 1]);
  gb.add(new THREE.SphereGeometry(1, 12, 8), TRS(wc[wf], wc[wf + 1], wc[wf + 2] + 0.0065, 0.0065, 0.0080, 0.0035), [0, 0, 0, 1]);
  const gemMat = makeClothMaterial(bodyU, { colA: COL.gem, rough: 0.16, spec: 1.6, sheen: 0.3 });
  const gems = new THREE.Mesh(gb.geometry(), gemMat); gems.frustumCulled = false;
  out.upper.push(gems); out.vertexCount += gb.n;

  // ---- ティアラ（頭と一緒に動く）
  {
    const T = hairBin.tiara, n = T.length / 6, b = new Builder(), g2 = new Builder();
    const up = new THREE.Vector3(), q = new THREE.Quaternion(), Y = V(0, 1, 0);
    const P = (i) => V(T[i * 6], T[i * 6 + 1], T[i * 6 + 2]), N = (i) => V(T[i * 6 + 3], T[i * 6 + 4], T[i * 6 + 5]);
    for (let i = 0; i < n - 1; i++) {      // 土台の帯（短い筒をつなぐ）
      const a = P(i).addScaledVector(N(i), 0.0016), c = P(i + 1).addScaledVector(N(i + 1), 0.0016), d = c.clone().sub(a), len = d.length();
      q.setFromUnitVectors(Y, d.normalize());
      b.add(new THREE.CylinderGeometry(0.0019, 0.0019, len * 1.15, 6, 1), new THREE.Matrix4().compose(a.add(c).multiplyScalar(0.5), q, V(1, 1, 1.5)), [0, 1, 0, 1]);
    }
    const spikes = [[16, 0.030], [12, 0.019], [20, 0.019], [8, 0.012], [24, 0.012]];
    for (const [i, h] of spikes) {
      const p = P(i), nn = N(i), tg = P(i + 1).sub(P(i - 1)).normalize();
      up.crossVectors(tg, nn).normalize(); if (up.y < 0) up.negate();
      up.addScaledVector(nn, 0.35).normalize();                     // 少し外へ反らせる
      q.setFromUnitVectors(Y, up);
      const base = p.clone().addScaledVector(nn, 0.0018);
      b.add(new THREE.ConeGeometry(h * 0.30, h, 4, 1), new THREE.Matrix4().compose(base.clone().addScaledVector(up, h * 0.5), q, V(1, 1, 0.45)), [0, 1, 0, 1]);
      b.add(new THREE.SphereGeometry(h * 0.115, 8, 6), TRS(base.x + up.x * h, base.y + up.y * h, base.z + up.z * h), [0, 1, 0, 1]);
      const gp = base.clone().addScaledVector(up, h * 0.30).addScaledVector(nn, 0.0012);
      g2.add(new THREE.SphereGeometry(1, 8, 6), new THREE.Matrix4().compose(gp, q, V(h * 0.10, h * 0.16, h * 0.07)), [0, 0, 0, 1]);
    }
    const tiara = new THREE.Mesh(b.geometry(), makeClothMaterial(bodyU, { colA: COL.gold, rough: 0.3, spec: 0.9 }));
    const tg = new THREE.Mesh(g2.geometry(), gemMat);
    tiara.frustumCulled = tg.frustumCulled = false;
    out.headRigid.push(tiara, tg); out.vertexCount += b.n + g2.n;
  }

  // ---- 袖（ふくらんだ短い袖。肩に置いて上腕の向きへ傾ける）
  const sleeves = [];
  {
    const NS = 14, NA = 28, len = 0.112;
    const prof = (s) => 0.0345 + 0.0300 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.80)), 0.85) + 0.004 * (1 - s);
    for (const side of [1, -1]) {
      const b = new Builder();
      for (let i = 0; i <= NS; i++) for (let j = 0; j <= NA; j++) {
        const s = i / NS, a = j / NA * Math.PI * 2;
        const R = (ss, aa) => prof(ss) * (1 + 0.045 * Math.sin(aa * 9) * Math.sin(Math.PI * ss));
        const pt = (ss, aa) => V(Math.cos(aa) * R(ss, aa), 0.012 - ss * len, Math.sin(aa) * R(ss, aa));
        const p = pt(s, a), ds = pt(Math.min(s + 0.01, 1), a).sub(pt(Math.max(s - 0.01, 0), a)), da = pt(s, a + 0.02).sub(pt(s, a - 0.02));
        const nn = new THREE.Vector3().crossVectors(ds, da).normalize();
        b.pos.push(p.x, p.y, p.z); b.nor.push(nn.x, nn.y, nn.z); b.c.push(0.25 + 0.5 * s, s > 0.93 ? 1 : 0, 0, 0.75 + 0.25 * Math.sin(Math.PI * s));
      }
      for (let i = 0; i < NS; i++) for (let j = 0; j < NA; j++) { const a = i * (NA + 1) + j, c = a + NA + 1; b.idx.push(a, a + 1, c + 1, a, c + 1, c); }
      b.add(new THREE.TorusGeometry(0.0352, 0.0040, 6, 24), new THREE.Matrix4().compose(V(0, 0.012 - len, 0), new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2), V(1, 1, 1)), [0, 1, 0, 1]);
      const m = new THREE.Mesh(b.geometry(), makeClothMaterial(bodyU, { colA: [0.84, 0.70, 0.69], colB: COL.rose, rough: 0.5, spec: 0.12, side: THREE.DoubleSide }));
      m.frustumCulled = false; m.position.set(BD.shoulder[0] * side, BD.shoulder[1], BD.shoulder[2]);
      sleeves.push(m); out.upper.push(m); out.vertexCount += b.n;
    }
  }

  // ---- 腕と手
  const armMat = makeSkinMaterial(faceU, { face: false });
  const arms = [1, -1].map((side) => {
    const limb = makeLimb(armMat), hand = makeHand(side, faceU);
    out.upper.push(limb.mesh, hand.mesh); out.vertexCount += limb.vertexCount + hand.vertexCount;
    return { side, limb, hand, S: V(BD.shoulder[0] * side, BD.shoulder[1], BD.shoulder[2]), E: V(0, 0, 0), W: V(0, 0, 0),
      pos: V(BD.shoulder[0] * side, -0.5, 0.1), Y: V(0, -1, 0), Z: V(side, 0, 0), curl: 0.3, thumb: 0.3, init: false };
  });

  // ---- 背中のリボン（輪 2 つ＋結び目＋風になびく尾 2 本）
  {
    let wb = 0; for (let i = 0; i < wc.length; i += 3) if (wc[i + 2] < wc[wb + 2]) wb = i;
    const A = V(0, BD.waistY + 0.004, wc[wb + 2] - 0.010);
    const b = new Builder();
    for (const k of [1, -1]) {             // 輪
      const N = 20, W = 0.026;
      const base = b.n;
      for (let i = 0; i <= N; i++) {
        const a = i / N * Math.PI * 2;
        const cx = k * (0.012 + 0.050 * (1 - Math.cos(a)) * 0.5 * 1.6), cy = 0.030 * Math.sin(a) + 0.012 * (1 - Math.cos(a)) * 0.5, cz = -0.012 - 0.018 * Math.sin(a * 0.5);
        const tx = k * 0.040 * Math.sin(a), ty = 0.030 * Math.cos(a), tl = Math.hypot(tx, ty) || 1;
        const nx = ty / tl * k, ny = -tx / tl * k;
        for (const s of [-1, 1]) { b.pos.push(A.x + cx, A.y + cy, A.z + cz + s * W * (0.55 + 0.45 * Math.sin(a * 0.5))); b.nor.push(nx, ny, 0); b.c.push(0.6, Math.abs(s) > 0.5 ? 0.0 : 0, 0, 0.8); }
      }
      for (let i = 0; i < N; i++) { const a = base + i * 2; b.idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    }
    b.add(new THREE.SphereGeometry(1, 10, 8), TRS(A.x, A.y + 0.002, A.z - 0.016, 0.014, 0.016, 0.014), [0.8, 0, 0, 1]);
    const bow = new THREE.Mesh(b.geometry(), makeClothMaterial(bodyU, { colA: COL.rose, colB: COL.roseDeep, rough: 0.4, spec: 0.2, side: THREE.DoubleSide }));
    bow.frustumCulled = false; out.upper.push(bow); out.vertexCount += b.n;
    bodyU.uRibA.value.copy(A).add(V(0, -0.004, -0.018));
    // 尾: position = (u, s, k)
    const NU = 40, pos = [], idx = [];
    for (const k of [1, -1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= NU; i++) for (const s of [-1, 0, 1]) pos.push(i / NU, s, k);
      for (let i = 0; i < NU; i++) for (let s = 0; s < 2; s++) { const a = base + i * 3 + s; idx.push(a, a + 1, a + 4, a, a + 4, a + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const tails = new THREE.Mesh(g, makeClothMaterial(bodyU, { mode: 'ribbon', colA: COL.rose, colB: COL.roseDeep, rough: 0.4, spec: 0.2, rib: [0.62, 0.024], side: THREE.DoubleSide }));
    tails.frustumCulled = false; out.upper.push(tails); out.vertexCount += pos.length / 3;
  }

  // ---- スカート（姫ローカル。下の真珠色＋前あきの上スカート）
  {
    const wy = FD.HEAD_Y + BD.waistY;
    bodyU.uSkirt.value.set(wrx + 0.002, wrz + 0.002, wy + 0.004, wy - 0.008);
    bodyU.uSkirt2.value.set(FD.HEAD_Z + waistC.z, BD.hemR, 0, 1);
    const grid = (NU, NV, a0, a1) => {
      const pos = [], idx = [];
      for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) pos.push(a0 + (a1 - a0) * i / NU, Math.pow(j / NV, 0.9), 0);
      for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      return g;
    };
    const under = new THREE.Mesh(grid(160, 44, 0, Math.PI * 2), makeClothMaterial(bodyU, { mode: 'skirt', colA: COL.pearl, colB: [0.84, 0.70, 0.68], rough: 0.50, spec: 0.14, layer: [0, 1, 0, 0], side: THREE.DoubleSide }));
    const over = new THREE.Mesh(grid(132, 30, 0.36, Math.PI * 2 - 0.36), makeClothMaterial(bodyU, { mode: 'skirt', colA: COL.rose, colB: [0.86, 0.60, 0.60], rough: 0.42, spec: 0.18, layer: [0.012, 0.60, 0.05, 1], side: THREE.DoubleSide }));
    under.frustumCulled = over.frustumCulled = false;
    out.lower.push(under, over); out.vertexCount += 161 * 45 + 133 * 31;
  }

  // ---- 動き
  const fw = { pos: V(0, 0, 0), Y: V(0, 1, 0), Z: V(0, 0, 1), curl: 0, thumb: 0 };
  const _a = V(0, 0, 0), _b = V(0, 0, 0), _c = V(0, 0, 0), _x = V(0, 0, 0), _pole = V(0, 0, 0), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
  const DOWN = V(0, -1, 0);
  // 束を握る手の枠: 束の中心 c・向き ax・半径 R → 手首の位置と手の向き
  function grip(side, c, ax, R, o) {
    _a.set(-side * 0.75, 0.10, -0.65); _a.addScaledVector(ax, -_a.dot(ax)).normalize();      // 手のひら→束
    _b.crossVectors(_a, ax); if (_b.z < 0) _b.negate(); _b.normalize();                       // 指の向き
    o.Z.copy(_a).negate(); o.Y.copy(_b);
    o.pos.copy(c).addScaledVector(_a, -(R + 0.004)).addScaledVector(_b, -0.050 * HAND_S).addScaledVector(o.Z, 0.0135 * HAND_S);
  }
  function mixPose(arm, o, w) { arm.tp.lerp(o.pos, w); arm.tY.lerp(o.Y, w); arm.tZ.lerp(o.Z, w); arm.tcurl += (o.curl - arm.tcurl) * w; arm.tthumb += (o.thumb - arm.tthumb) * w; }
  for (const a of arms) { a.tp = V(0, 0, 0); a.tY = V(0, 1, 0); a.tZ = V(0, 0, 1); a.tcurl = 0; a.tthumb = 0; }
  // st: { dt, t, charge, awe, wave, waveSide(+1 左 / -1 右), aim: 振る先（頭ローカルの水平の向き）, ropeAt(f, pos, tan), ropeR }
  function update(st) {
    const { dt, t, charge, awe, wave } = st;
    for (const arm of arms) {
      const side = arm.side;
      // ふだん: 腰の前で髪の束をそっと持つ → ためるとき: 胸の前で両手で握る
      const f = side > 0 ? 5.50 + (3.45 - 5.50) * charge : 6.50 + (4.25 - 6.50) * charge;
      st.ropeAt(f, _c, _x);
      grip(side, _c, _x, st.ropeR(f), fw);
      arm.tp.copy(fw.pos); arm.tY.copy(fw.Y); arm.tZ.copy(fw.Z); arm.tcurl = 0.50 + 0.14 * charge; arm.tthumb = 0.55 + 0.2 * charge;
      // 見上げて喜ぶ: 胸の前で手を合わせる
      if (awe > 0.001) {
        fw.pos.set(side * 0.040, -0.292 + 0.012 * Math.sin(t * 2.1), 0.108); fw.Y.set(-side * 0.42, 0.80, 0.30).normalize(); fw.Z.set(side * 0.85, 0.10, 0.45).normalize(); fw.curl = 0.30; fw.thumb = 0.25;
        mixPose(arm, fw, awe);
      }
      // 手を振る
      const ww = wave * (st.waveSide === side ? 1 : 0);
      if (ww > 0.001) {
        const sw = Math.sin(t * 7.5);
        fw.pos.copy(arm.S).add(_a.set(side * (0.135 + 0.13 * Math.max(side * st.aim.x, 0)) + 0.070 * sw, 0.270 + 0.012 * Math.cos(t * 7.5), 0.050 + st.aim.z * 0.13));
        fw.Y.set(0.42 * sw + side * 0.08, 1, 0.05).normalize(); fw.Z.set(-st.aim.x * 0.6, 0.05, -0.55 - st.aim.z * 0.45).normalize(); fw.curl = 0.06; fw.thumb = 0.05;
        mixPose(arm, fw, ww);
      }
      // なめらかに追う
      const k = arm.init ? 1 - Math.exp(-dt / 0.085) : 1; arm.init = true;
      arm.pos.lerp(arm.tp, k); arm.Y.lerp(arm.tY, k).normalize(); arm.Z.lerp(arm.tZ, k).normalize();
      arm.curl += (arm.tcurl - arm.curl) * k; arm.thumb += (arm.tthumb - arm.thumb) * k;
      // IK
      arm.W.copy(arm.pos);
      _pole.set(side * 0.75, -0.50, -0.45).lerp(_a.set(side * 0.9, -0.35, -0.15), ww);
      solveArm(arm.S, arm.W, _pole, BD.upperArm, BD.foreArm, arm.E);
      arm.limb.update(arm.S, arm.E, arm.W);
      // 手の枠（Y を手首→の向きに少し寄せて手首の折れをやわらげる）
      _a.subVectors(arm.W, arm.E).normalize();
      _b.copy(arm.Y).addScaledVector(_a, 0.25).normalize();
      _x.crossVectors(_b, arm.Z).normalize(); _c.crossVectors(_x, _b).normalize();
      _m.makeBasis(_x, _b, _c).scale(_a.set(HAND_S, HAND_S, HAND_S)).setPosition(arm.W);
      arm.hand.setPose(_m, arm.curl, arm.thumb, 1 - arm.curl * 0.6);
      // 袖
      _a.subVectors(arm.E, arm.S).normalize().lerp(DOWN, 0.30).normalize();
      sleeves[side > 0 ? 0 : 1].quaternion.setFromUnitVectors(DOWN, _a);
    }
  }
  out.update = update; out.arms = arms;
  return out;
}

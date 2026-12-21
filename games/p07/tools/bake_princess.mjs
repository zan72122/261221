// 姫のメッシュを焼く:  node tools/bake_princess.mjs [--h=0.001] [--only=head,bust,hair] [--out=assets]
//   assets/princess_head.bin  … 頭〜首（細かい）＋眉・まつ毛
//   assets/princess_body.bin  … 胸もとの肌・身頃・曲線（えり・首飾り・ウエスト）
//   assets/princess_hair.bin  … 髪の下地（キャップ）とガイド曲線
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { surfaceNets, refine, normals, clip, bakeAO, grad } from './sculpt/mesher.mjs';
import { figure, lipDist } from './sculpt/figure.mjs';
import { hairH } from './sculpt/hairdef.mjs';
import { Packer, quantPos, quantNor, quantU8 } from './sculpt/pack.mjs';
import { FD, eyeAngles, lidS, lidUpper, lidLower, lidOpen, eyePoint, browAt, D2R } from '../src/princess/facedef.js';
import { sstep, clamp } from './sculpt/sdf.mjs';
import { bakeHair } from './sculpt/hair.mjs';
import { bakeBody } from './sculpt/bodybake.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = +opt('h', 0.001);
const only = opt('only', 'head,body,hair').split(',');
const outDir = path.resolve(here, '..', opt('out', 'assets'));
const E = FD.eye;
const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);

// ---------- 頭
function bakeHead() {
  const b = [-0.098, FD.cutY - 0.004, -0.122, 0.098, 0.134, 0.116];
  let m = surfaceNets(figure, b, H, { lip: 2.6 });
  log('head nets', m.pos.length / 3, 'verts', m.idx.length / 3, 'tris', 'evals', m.evals);
  refine(figure, m.pos, 3);
  m = clip(m, (x, y, z) => y > FD.cutY - 0.0022 && !(hairH(x, y, z) > 0.014 && figure(x, y + 0.004, z) < 0.05));
  log('head clipped', m.pos.length / 3, 'verts');
  const nor = normals(figure, m.pos, 0.00030);
  const ao = bakeAO(figure, m.pos, nor);
  const nv = m.pos.length / 3;
  const mask = new Uint8Array(nv * 4), lid = new Uint8Array(nv * 4);
  for (let i = 0; i < nv; i++) {
    const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2];
    const nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2];
    // 唇
    let lipM = 0;
    if (z > 0.06 && y < -0.05 && y > -0.085) { const ld = lipDist(x, y, z); lipM = 1 - sstep(-0.0002, 0.0011, ld); }
    // 薄さ（耳・小鼻・まぶた）
    const t = figure(x - nx * 0.005, y - ny * 0.005, z - nz * 0.005);
    const ax = Math.abs(x);
    const thinW = Math.max(sstep(0.060, 0.068, ax), Math.exp(-(((ax - 0.0085) / 0.006) ** 2 + ((y + 0.0425) / 0.006) ** 2 + ((z - 0.087) / 0.007) ** 2)));
    const thin = clamp(1 + t / 0.005, 0, 1) * thinW;
    mask[i * 4] = Math.round(lipM * 255); mask[i * 4 + 1] = Math.round(clamp(ao[i], 0, 1) * 255); mask[i * 4 + 2] = Math.round(thin * 255); mask[i * 4 + 3] = 255;
    // まぶた
    if (z > 0.035 && Math.abs(y - E.y) < 0.04) {
      const an = eyeAngles(Math.abs(x), y, z);
      if (an.r < E.R + 0.014 && an.r > E.R - 0.004) {
        const s = lidS(an.th), sc = clamp(s, 0, 1);
        const U = lidUpper(sc), Lo = lidLower(sc), T = Math.max(U - Lo, 0);
        const wS = sstep(-0.10, 0.05, s) * sstep(1.10, 0.95, s);
        const rad = 1 - sstep(E.R + 0.006, E.R + 0.014, an.r);
        const mid = (U + Lo) * 0.5;
        if (an.ph >= mid) {
          const wU = 1 - sstep(0.0, 0.46, an.ph - U);
          lid[i * 4] = Math.round(clamp(wU * wS * rad * T * 0.94 / 1.0, 0, 1) * 255);
        } else {
          const wL = 1 - sstep(0.0, 0.34, Lo - an.ph);
          lid[i * 4 + 1] = Math.round(clamp(wL * wS * rad * T / 1.0, 0, 1) * 255);
        }
      }
    }
  }
  return { pos: m.pos, nor, idx: m.idx, mask, lid };
}

// ---------- 表面へ落とす（+z 側から -z へ）
function surfZ(x, y, z0 = 0.125) {
  let z = z0, d = figure(x, y, z);
  for (let i = 0; i < 80 && d > 0.00005; i++) { z -= Math.max(d * 0.7, 0.00005); d = figure(x, y, z); }
  return z;
}
function surfNormal(x, y, z) { const g = grad(figure, x, y, z, 0.0004, [0, 0, 0]); const l = Math.hypot(...g) || 1; return [g[0] / l, g[1] / l, g[2] / l]; }

// 先細りの毛（三角柱〜四角柱）を追加する
function addHairTube(out, pts, r0, sides, extra) {
  const n = pts.length, base = out.pos.length / 3;
  let ux = 0, uy = 1, uz = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(i - 1, 0)], c = pts[Math.min(i + 1, n - 1)];
    let tx = c[0] - a[0], ty = c[1] - a[1], tz = c[2] - a[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    // 基準ベクトルを接線に直交化
    let d = ux * tx + uy * ty + uz * tz; ux -= d * tx; uy -= d * ty; uz -= d * tz; let l = Math.hypot(ux, uy, uz);
    if (l < 1e-4) { ux = 1; uy = 0; uz = 0; d = tx; ux -= d * tx; uy -= d * ty; uz -= d * tz; l = Math.hypot(ux, uy, uz); }
    ux /= l; uy /= l; uz /= l;
    const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
    const u = i / (n - 1), r = r0 * (1 - 0.92 * Math.pow(u, 1.6));
    for (let s = 0; s < sides; s++) {
      const ang = s / sides * Math.PI * 2, cs = Math.cos(ang), sn = Math.sin(ang);
      const nx = ux * cs + vx * sn, ny = uy * cs + vy * sn, nz = uz * cs + vz * sn;
      out.pos.push(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r);
      out.nor.push(nx, ny, nz);
      out.tan.push(tx, ty, tz);
      out.ex.push(u, extra[0], extra[1], extra[2]);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
    const a = base + i * sides + s, b2 = base + i * sides + (s + 1) % sides, c = a + sides, d2 = b2 + sides;
    out.idx.push(a, b2, d2, a, d2, c);
  }
}
const newTubes = () => ({ pos: [], nor: [], tan: [], ex: [], idx: [] });

// ---------- 眉（1 本ずつの毛。肌の上の位置は SDF から）
function bakeBrows() {
  const out = newTubes();
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let side = -1; side <= 1; side += 2) {
    const N = 300;
    for (let i = 0; i < N; i++) {
      const t = Math.pow(rnd(), 0.9), [bx, by, th] = browAt(t);
      const off = (rnd() - 0.5) * th * 0.92;
      const x0 = bx, y0 = by + off;
      // 毛の向き: 眉頭は上向き、中ほどは外上、尻は外下
      const dirAng = (t < 0.18 ? 70 - t / 0.18 * 38 : t < 0.6 ? 32 - (t - 0.18) / 0.42 * 22 : 10 - (t - 0.6) / 0.4 * 30) * D2R + (rnd() - 0.5) * 0.35 - off / th * 0.5;
      const len = (0.0052 + rnd() * 0.0030) * (t > 0.8 ? 0.75 : 1);
      const pts = [];
      let x = x0, y = y0;
      const nseg = 4;
      for (let k = 0; k <= nseg; k++) {
        const u = k / nseg;
        const z = surfZ(x, y);
        const lift = 0.00025 + 0.0006 * Math.sin(u * Math.PI * 0.75);
        const n = surfNormal(x, y, z);
        pts.push([side * (x + n[0] * lift), y + n[1] * lift, z + n[2] * lift]);
        const a = dirAng - u * 0.25;
        x += Math.cos(a) * len / nseg; y += Math.sin(a) * len / nseg;
      }
      addHairTube(out, pts, 0.00030 + rnd() * 0.00010, 3, [rnd(), 0, 0]);
    }
  }
  return out;
}

// ---------- まつ毛（上まぶたのふちから。ex = [u, 乱数, まぶたの移動角(上)/1rad, まぶたの移動角(下)]）
function bakeLashes() {
  const out = newTubes();
  let seed = 99;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let side = -1; side <= 1; side += 2) {
    const NU = 92;
    for (let i = 0; i < NU; i++) {
      const s = 0.07 + 0.95 * (i + rnd() * 0.6) / NU;
      const sc = Math.min(s, 1.0);
      const th = E.thIn + (E.thOut - E.thIn) * sc;
      const U = lidUpper(sc), Lo = lidLower(sc);
      const rootR = E.R + E.lidT * 0.9;
      const root = eyePoint(th, U + 0.012, rootR);
      // 外向きの法線（眼球中心から）と、上・外への流れ
      const n = [root[0] - E.x, root[1] - E.y, root[2] - E.z]; const nl = Math.hypot(...n); n[0] /= nl; n[1] /= nl; n[2] /= nl;
      const outw = (sc - 0.35) * 1.5 + (s > 1 ? 0.5 : 0);     // 目尻ほど外へ
      const len = (0.0038 + 0.0036 * Math.pow(sc, 1.3)) * (0.85 + rnd() * 0.3) * (sc < 0.12 ? 0.6 : 1);
      const pts = [];
      const nseg = 6;
      for (let k = 0; k <= nseg; k++) {
        const u = k / nseg;
        // 根元は前へ出て、先は上へ反る
        const fwd = len * (u * 0.95 - 0.28 * u * u), up = len * (0.10 * u + 0.62 * u * u), sidew = len * outw * (0.25 * u + 0.25 * u * u);
        pts.push([side * (root[0] + n[0] * fwd + sidew), root[1] + n[1] * fwd + up - 0.0002, root[2] + n[2] * fwd - sidew * 0.25]);
      }
      const T = Math.max(U - Lo, 0) * 0.94;
      addHairTube(out, pts, 0.00040 + rnd() * 0.00016, 3, [rnd(), T, 0]);
    }
    // 下まつ毛（目尻側に少しだけ）
    const NL = 11;
    for (let i = 0; i < NL; i++) {
      const sc = 0.60 + 0.38 * (i + rnd() * 0.6) / NL;
      const th = E.thIn + (E.thOut - E.thIn) * sc;
      const Lo = lidLower(sc), U = lidUpper(sc);
      const root = eyePoint(th, Lo - 0.004, E.R + E.lidT * 0.9);
      const n = [root[0] - E.x, root[1] - E.y, root[2] - E.z]; const nl = Math.hypot(...n); n[0] /= nl; n[1] /= nl; n[2] /= nl;
      const len = 0.0015 + rnd() * 0.0008, outw = (sc - 0.3) * 1.2;
      const pts = [];
      for (let k = 0; k <= 3; k++) { const u = k / 3; pts.push([side * (root[0] + n[0] * len * u * 0.8 + len * outw * 0.3 * u), root[1] + n[1] * len * u * 0.8 - len * 0.45 * u * u, root[2] + n[2] * len * u * 0.8]); }
      addHairTube(out, pts, 0.00022, 3, [rnd(), 0, Math.max(U - Lo, 0)]);
    }
  }
  return out;
}

function packTubes(pk, t) {
  const pos = new Float32Array(t.pos), qp = quantPos(pos);
  const nv = pos.length / 3;
  const ex = new Uint8Array(nv * 4);
  for (let i = 0; i < nv * 4; i++) ex[i] = Math.round(clamp(t.ex[i], 0, 1) * 255);
  return { n: nv, pos: pk.arr(qp.q), min: qp.min, max: qp.max, nor: pk.arr(quantNor(new Float32Array(t.nor))), tan: pk.arr(quantNor(new Float32Array(t.tan))), ex: pk.arr(ex), idx: pk.arr(nv > 65535 ? new Uint32Array(t.idx) : new Uint16Array(t.idx)) };
}

if (only.includes('head')) {
  const pk = new Packer();
  const hd = bakeHead();
  const qp = quantPos(hd.pos);
  const brows = bakeBrows(); log('brows', brows.pos.length / 3);
  const lashes = bakeLashes(); log('lashes', lashes.pos.length / 3);
  const tree = {
    h: H,
    head: { n: hd.pos.length / 3, pos: pk.arr(qp.q), min: qp.min, max: qp.max, nor: pk.arr(quantNor(hd.nor)), mask: pk.arr(hd.mask), lid: pk.arr(hd.lid), idx: pk.arr(hd.idx) },
    brows: packTubes(pk, brows), lashes: packTubes(pk, lashes),
  };
  const sz = pk.write(path.join(outDir, 'princess_head.bin'), tree);
  log('wrote princess_head.bin', (sz / 1e6).toFixed(2), 'MB');
}
if (only.includes('body')) {
  const sz = bakeBody(path.join(outDir, 'princess_body.bin'), log);
  log('wrote princess_body.bin', (sz / 1e6).toFixed(2), 'MB');
}
if (only.includes('hair')) {
  const sz = bakeHair(path.join(outDir, 'princess_hair.bin'), log);
  log('wrote princess_hair.bin', (sz / 1e6).toFixed(2), 'MB');
}

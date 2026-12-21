// サーフェスネット（ブロック単位の狭帯域評価つき）→ ニュートン法で等値面へ投影 → 勾配から法線
export function surfaceNets(f, b, h, opts = {}) {
  const nx = Math.ceil((b[3] - b[0]) / h) + 1, ny = Math.ceil((b[4] - b[1]) / h) + 1, nz = Math.ceil((b[5] - b[2]) / h) + 1;
  const vals = new Float32Array(nx * ny * nz);
  const B = 8, lip = opts.lip || 1.7;
  const bx = Math.ceil(nx / B), by = Math.ceil(ny / B), bz = Math.ceil(nz / B);
  const active = new Uint8Array(bx * by * bz);
  const halfDiag = B * h * 0.5 * Math.sqrt(3) * lip;
  let evals = 0;
  for (let kb = 0; kb < bz; kb++) for (let jb = 0; jb < by; jb++) for (let ib = 0; ib < bx; ib++) {
    const cx = b[0] + (ib * B + B * 0.5) * h, cy = b[1] + (jb * B + B * 0.5) * h, cz = b[2] + (kb * B + B * 0.5) * h;
    const v = f(cx, cy, cz); evals++;
    const i1 = Math.min(ib * B + B, nx), j1 = Math.min(jb * B + B, ny), k1 = Math.min(kb * B + B, nz);
    if (Math.abs(v) < halfDiag) {
      active[ib + bx * (jb + by * kb)] = 1;
      for (let k = kb * B; k < k1; k++) for (let j = jb * B; j < j1; j++) {
        let o = ib * B + nx * (j + ny * k);
        for (let i = ib * B; i < i1; i++, o++) { vals[o] = f(b[0] + i * h, b[1] + j * h, b[2] + k * h); evals++; }
      }
    } else {
      for (let k = kb * B; k < k1; k++) for (let j = jb * B; j < j1; j++) {
        let o = ib * B + nx * (j + ny * k);
        for (let i = ib * B; i < i1; i++, o++) vals[o] = v;
      }
    }
  }
  const cnx = nx - 1, cny = ny - 1, cnz = nz - 1;
  const vid = new Int32Array(cnx * cny * cnz).fill(-1);
  const pos = [];
  const sx = 1, sy = nx, sz = nx * ny;
  const cornerOff = [0, sx, sy, sx + sy, sz, sx + sz, sy + sz, sx + sy + sz];
  const cpos = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float64Array(8);
  // ブロックの境界をまたぐセルも拾うため、アクティブなブロックとその手前のセルを見る
  for (let k = 0; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) {
    // 8 隅のどれかがアクティブなブロックに入っていなければ飛ばす（符号は一定）
    const ib0 = (i / B) | 0, jb0 = (j / B) | 0, kb0 = (k / B) | 0;
    const ib1 = ((i + 1) / B) | 0, jb1 = ((j + 1) / B) | 0, kb1 = ((k + 1) / B) | 0;
    if (!(active[ib0 + bx * (jb0 + by * kb0)] | active[ib1 + bx * (jb0 + by * kb0)] | active[ib0 + bx * (jb1 + by * kb0)] | active[ib1 + bx * (jb1 + by * kb0)]
      | active[ib0 + bx * (jb0 + by * kb1)] | active[ib1 + bx * (jb0 + by * kb1)] | active[ib0 + bx * (jb1 + by * kb1)] | active[ib1 + bx * (jb1 + by * kb1)])) continue;
    const o = i + nx * (j + ny * k);
    let mask = 0;
    for (let c = 0; c < 8; c++) { const v = vals[o + cornerOff[c]]; cv[c] = v; if (v < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let px = 0, py = 0, pz = 0, n = 0;
    for (let e = 0; e < 12; e++) {
      const a = edges[e][0], c = edges[e][1];
      const va = cv[a], vc = cv[c];
      if ((va < 0) === (vc < 0)) continue;
      const t = va / (va - vc);
      px += cpos[a][0] + (cpos[c][0] - cpos[a][0]) * t; py += cpos[a][1] + (cpos[c][1] - cpos[a][1]) * t; pz += cpos[a][2] + (cpos[c][2] - cpos[a][2]) * t; n++;
    }
    vid[i + cnx * (j + cny * k)] = pos.length / 3;
    pos.push(b[0] + (i + px / n) * h, b[1] + (j + py / n) * h, b[2] + (k + pz / n) * h);
  }
  const idx = [];
  const C = (i, j, k) => vid[i + cnx * (j + cny * k)];
  for (let k = 1; k < cnz; k++) for (let j = 1; j < cny; j++) for (let i = 1; i < cnx; i++) {
    const o = i + nx * (j + ny * k);
    const v0 = vals[o] < 0;
    // x 方向の辺
    if ((vals[o + sx] < 0) !== v0) {
      const a = C(i, j - 1, k - 1), bb = C(i, j, k - 1), c = C(i, j, k), d = C(i, j - 1, k);
      if (a >= 0 && bb >= 0 && c >= 0 && d >= 0) { if (v0) idx.push(a, bb, c, a, c, d); else idx.push(a, c, bb, a, d, c); }
    }
    if ((vals[o + sy] < 0) !== v0) {
      const a = C(i - 1, j, k - 1), bb = C(i, j, k - 1), c = C(i, j, k), d = C(i - 1, j, k);
      if (a >= 0 && bb >= 0 && c >= 0 && d >= 0) { if (v0) idx.push(a, c, bb, a, d, c); else idx.push(a, bb, c, a, c, d); }
    }
    if ((vals[o + sz] < 0) !== v0) {
      const a = C(i - 1, j - 1, k), bb = C(i, j - 1, k), c = C(i, j, k), d = C(i - 1, j, k);
      if (a >= 0 && bb >= 0 && c >= 0 && d >= 0) { if (v0) idx.push(a, bb, c, a, c, d); else idx.push(a, c, bb, a, d, c); }
    }
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx), evals };
}

export function grad(f, x, y, z, e, out) {
  out[0] = f(x + e, y, z) - f(x - e, y, z); out[1] = f(x, y + e, z) - f(x, y - e, z); out[2] = f(x, y, z + e) - f(x, y, z - e);
  const s = 1 / (2 * e); out[0] *= s; out[1] *= s; out[2] *= s; return out;
}

export function refine(f, pos, iters = 3, e = 0.0003) {
  const g = [0, 0, 0];
  for (let i = 0; i < pos.length; i += 3) {
    let x = pos[i], y = pos[i + 1], z = pos[i + 2];
    for (let it = 0; it < iters; it++) {
      const d = f(x, y, z); grad(f, x, y, z, e, g);
      const l2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2];
      if (l2 < 1e-6) break;
      const s = Math.max(-0.0012, Math.min(0.0012, d / l2 * 0.9));
      x -= g[0] * s; y -= g[1] * s; z -= g[2] * s;
    }
    pos[i] = x; pos[i + 1] = y; pos[i + 2] = z;
  }
}

export function normals(f, pos, e = 0.00035) {
  const nor = new Float32Array(pos.length), g = [0, 0, 0];
  for (let i = 0; i < pos.length; i += 3) {
    grad(f, pos[i], pos[i + 1], pos[i + 2], e, g);
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    nor[i] = g[0] / l; nor[i + 1] = g[1] / l; nor[i + 2] = g[2] / l;
  }
  return nor;
}

// keep(x,y,z)=false の頂点を含む三角形を捨てて詰める。attrs は {name: {a: TypedArray, n: 要素数}}
export function clip(mesh, keep) {
  const { pos, idx } = mesh;
  const nv = pos.length / 3, ok = new Uint8Array(nv);
  for (let i = 0; i < nv; i++) ok[i] = keep(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) ? 1 : 0;
  const used = new Uint8Array(nv), tri = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    if (ok[a] && ok[b] && ok[c]) { tri.push(a, b, c); used[a] = used[b] = used[c] = 1; }
  }
  const map = new Int32Array(nv).fill(-1); let n = 0;
  for (let i = 0; i < nv; i++) if (used[i]) map[i] = n++;
  const np = new Float32Array(n * 3);
  for (let i = 0; i < nv; i++) if (map[i] >= 0) { np[map[i] * 3] = pos[i * 3]; np[map[i] * 3 + 1] = pos[i * 3 + 1]; np[map[i] * 3 + 2] = pos[i * 3 + 2]; }
  const ni = new Uint32Array(tri.length);
  for (let i = 0; i < tri.length; i++) ni[i] = map[tri[i]];
  return { pos: np, idx: ni };
}

// SDF を法線方向に数点たどる簡易 AO（0=暗い, 1=開けている）
export function bakeAO(f, pos, nor, dists = [0.0025, 0.006, 0.012, 0.024], wts = [0.35, 0.3, 0.22, 0.13]) {
  const n = pos.length / 3, ao = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let occ = 0;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2];
    for (let k = 0; k < dists.length; k++) {
      const h = dists[k], d = f(x + nx * h, y + ny * h, z + nz * h);
      occ += wts[k] * Math.max(0, Math.min(1, (h - d) / h));
    }
    ao[i] = 1 - occ;
  }
  return ao;
}

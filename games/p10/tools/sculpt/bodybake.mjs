// 胸もとの肌・身頃・えりや腰の曲線を焼く
import { surfaceNets, refine, normals, clip, bakeAO } from './mesher.mjs';
import { figure } from './figure.mjs';
import { smax } from './sdf.mjs';
import { Packer, quantPos, quantNor } from './pack.mjs';
import { FD } from '../../src/princess/facedef.js';
import { BD, necklineY } from '../../src/princess/bodydef.js';

const bodice = (x, y, z) => smax(smax(figure(x, y, z) - BD.cloth, y - necklineY(Math.abs(x), z), 0.0016), BD.bodiceBottom - y, 0.001);

function packMesh(pk, m, f, aoScale = 1) {
  const nor = normals(f, m.pos, 0.0005);
  const ao = bakeAO(f, m.pos, nor);
  const nv = m.pos.length / 3, mask = new Uint8Array(nv * 4);
  for (let i = 0; i < nv; i++) { mask[i * 4 + 1] = Math.round(Math.min(Math.max(ao[i] * aoScale, 0), 1) * 255); mask[i * 4 + 3] = 255; }
  const qp = quantPos(m.pos);
  return { n: nv, pos: pk.arr(qp.q), min: qp.min, max: qp.max, nor: pk.arr(quantNor(nor)), mask: pk.arr(mask), idx: pk.arr(nv > 65535 ? m.idx : new Uint16Array(m.idx)) };
}
// 高さ yf(x,z) の水平に近い輪を、体の表面（+off）に沿ってたどる
function ring(yf, off, n, cz = -0.026) {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, cx = Math.sin(a), sz = Math.cos(a);
    let r = 0.30, x = 0, y = yf(0.1, 0), z = 0;
    for (let it = 0; it < 4; it++) {
      r = 0.30;
      for (let k = 0; k < 300; k++) {
        x = cx * r; z = cz + sz * r;
        const d = figure(x, y, z) - off; if (d < 0.00005) break; r -= Math.max(d * 0.8, 0.00005);
      }
      y = yf(Math.abs(x), z);
    }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
  return out;
}

export function bakeBody(file, log) {
  const pk = new Packer();
  // 胸もとの肌
  let m = surfaceNets(figure, [-0.17, -0.285, -0.125, 0.17, FD.cutY + 0.006, 0.09], 0.0025, { lip: 2.2 });
  refine(figure, m.pos, 3);
  m = clip(m, (x, y, z) => y < FD.cutY + 0.0032 && y > necklineY(Math.abs(x), z) - 0.014);
  log('bust', m.pos.length / 3, 'verts');
  const bust = packMesh(pk, m, figure);
  // 身頃
  let b = surfaceNets(bodice, [-0.17, BD.bodiceBottom - 0.006, -0.135, 0.17, -0.195, 0.095], 0.0030, { lip: 2.2 });
  refine(bodice, b.pos, 3);
  b = clip(b, (x, y, z) => figure(x, y, z) > -0.0015 && y > BD.bodiceBottom + 0.0005);
  log('bodice', b.pos.length / 3, 'verts');
  const bod = packMesh(pk, b, bodice);
  const wc = ring(() => BD.waistY, BD.cloth + 0.001, 96);
  let mx = 0, z0 = 1, z1 = -1; for (let i = 0; i < 96; i++) { mx = Math.max(mx, wc[i * 3]); z0 = Math.min(z0, wc[i * 3 + 2]); z1 = Math.max(z1, wc[i * 3 + 2]); }
  log('waist rx', mx.toFixed(4), 'z', z0.toFixed(4), z1.toFixed(4));
  const tree = {
    bust, bodice: bod,
    curves: {
      neck: pk.arr(ring((ax, z) => necklineY(ax, z) + 0.0002, BD.cloth + 0.0006, 128)),
      waist: pk.arr(ring(() => BD.waistY, BD.cloth + 0.001, 96)),
      choker: pk.arr(ring(() => FD.cutY + 0.0005, 0.0006, 72, -0.026)),
    },
  };
  return pk.write(file, tree);
}

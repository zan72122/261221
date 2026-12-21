// Princess body: baked implicit body + hands, costume painted in rest space (bodice, puff sleeves, tights, pointe shoes),
// plus a choker and pearl bracelets that sit on the mesh seams.
import { THREE, makeMat, GLSL_BRDF_STD, lin, setCast } from '../core.js';
import { loadBin } from '../assets.js';
import { SKIN_BRDF, PU } from './head.js';
import { J, BONES, BI, ARM_DIR } from './skel.js';

const ren = (src, pre) => src.replace(/\bevalLightCheap\b/g, pre + 'Cheap').replace(/\bevalLight\b/g, pre + 'Light').replace(/\bevalAmbient\b/g, pre + 'Ambient');
export const BODY_BRDF = /* glsl */`
${ren(SKIN_BRDF, 'skin')}
${ren(GLSL_BRDF_STD, 'std')}
vec3 evalLight(Surf s, vec3 L, vec3 V, vec3 rad){ return s.x.w > 0.5 ? skinLight(s, L, V, rad) : stdLight(s, L, V, rad); }
vec3 evalLightCheap(Surf s, vec3 L, vec3 V, vec3 rad){ return s.x.w > 0.5 ? skinCheap(s, L, V, rad) : stdCheap(s, L, V, rad); }
vec3 evalAmbient(Surf s, vec3 V){ return s.x.w > 0.5 ? skinAmbient(s, V) : stdAmbient(s, V) + s.albedo * uFillCol * 0.5 * s.ao; }
`;
const f3 = (a) => `vec3(${a.map((v) => v.toFixed(5)).join(', ')})`;

function bodyMat(isHand) {
  return makeMat({
    name: isHand ? 'hand' : 'body', shq: 1, shFloor: 0.18, brdf: BODY_BRDF,
    uniforms: { uFillCol: PU.uFillCol },
    defines: isHand ? { IS_HAND: 1 } : {},
    vertPars: `attribute float aAO; attribute float aNail; varying float vAO; varying float vNail; varying vec3 vRN;`,
    vertMain: `vAO = aAO; vNail = aNail; vRN = normal;`,
    fragPars: /* glsl */`
      varying float vAO; varying float vNail; varying vec3 vRN;
      const vec3 SH = ${f3(J.shoulder)}; const vec3 ADIR = ${f3(ARM_DIR)};
      const vec3 SLC = ${f3([J.shoulder[0] + ARM_DIR[0] * 0.060, J.shoulder[1] + ARM_DIR[1] * 0.060 + 0.004, J.shoulder[2]])};
      float band(float d, float w){ return 1.0 - smoothstep(w - 0.0012, w + 0.0012, abs(d)); }
    `,
    surface: /* glsl */`
      vec3 p = vOP; float ax = abs(p.x);
      vec3 skin = vec3(0.905, 0.640, 0.520);
      float mott = vnoise3(p * 900.0) * 0.5 + vnoise3(p * 260.0) * 0.5;
      skin *= 0.965 + 0.07 * mott;
      vec3 col = skin; float isSkin = 1.0; float rough = 0.45; float spec = 1.0; vec3 sheen = vec3(0.10, 0.085, 0.075); float metal = 0.0;
      vec3 emis = vec3(0.0);
      #ifdef IS_HAND
        // knuckle & fingertip warmth, glossy nails
        col = mix(col, vec3(0.93, 0.50, 0.46), 0.22 * (1.0 - vAO));
        col = mix(col, vec3(0.96, 0.66, 0.66), vNail * 0.8);
        float nailG = vNail;
      #else
        float nailG = 0.0;
        // ---------- regions in rest space ----------
        vec3 q = vec3(ax, p.y, p.z);
        float sArm = dot(q - SH, ADIR);
        vec3 ar = q - SH - ADIR * sArm; float dArm = length(ar);
        float onArm = smoothstep(0.012, 0.03, sArm) * (1.0 - smoothstep(0.050, 0.062, dArm)) * step(0.12, ax);
        // puff sleeve
        vec3 sq = q - SLC; float su = dot(sq, ADIR); vec3 sv = sq - ADIR * su;
        float sl = length(vec3(su / 0.060, length(sv.xy) / 0.068, sv.z / 0.066));
        float sleeve = 1.0 - smoothstep(0.985, 1.02, sl);
        // neckline: sweetheart in front, straight and a little higher at the back
        float nf = 1.2575 + 0.024 * smoothstep(0.0, 0.052, ax) - 0.004 * smoothstep(0.06, 0.12, ax);
        float nb = 1.262;
        float yN = mix(nb, nf, smoothstep(-0.03, 0.02, p.z)) + 0.035 * smoothstep(0.105, 0.14, ax);
        float torso = (1.0 - onArm) * step(0.80, p.y);
        float bod = torso * (1.0 - smoothstep(yN - 0.0012, yN + 0.0012, p.y));
        // leg line (hidden under the tutu)
        float legLine = 0.845 + 0.11 * smoothstep(0.015, 0.14, ax);
        float tights = 1.0 - smoothstep(legLine - 0.002, legLine + 0.002, p.y);
        bod *= 1.0 - tights * step(p.y, 0.97);
        // shoes
        float throat = step(0.070, p.z) + step(p.y, 0.047 + 0.022 * smoothstep(-0.025, -0.06, p.z));
        float shoe = step(p.y, 0.075) * min(throat, 1.0) * tights;
        // crossed ribbons around the ankle
        float phi = atan(ax - ${J.ankle[0].toFixed(4)}, p.z + 0.012);
        float rb = max(band(p.y - (0.122 + 0.030 * sin(phi)), 0.0085), band(p.y - (0.122 - 0.030 * sin(phi)), 0.0085));
        rb = max(rb, band(p.y - 0.164, 0.007)) * step(0.07, p.y) * step(p.y, 0.19) * tights;
        // ---------- colours ----------
        vec3 lilac = vec3(0.385, 0.205, 0.640);
        vec3 pink = vec3(0.900, 0.470, 0.640);
        vec3 gold = vec3(1.0, 0.72, 0.30);
        // bodice: satin with fine weave, a pink front panel with ribbon lacing, gold piping
        float panelW = 0.026 + 0.050 * smoothstep(0.98, 1.27, p.y);
        float panel = (1.0 - smoothstep(panelW - 0.001, panelW + 0.001, ax)) * step(0.0, p.z);
        vec3 bcol = mix(lilac, vec3(0.94, 0.66, 0.80), panel);
        float lx = p.x / max(panelW, 1e-3);
        float ly = (p.y - 1.0) / 0.034;
        float lace1 = band(fract(ly + lx * 0.5) - 0.5, 0.085), lace2 = band(fract(ly - lx * 0.5) - 0.5, 0.085);
        float lacing = max(lace1, lace2) * panel * step(p.y, yN - 0.016) * step(0.985, p.y);
        bcol = mix(bcol, vec3(0.78, 0.22, 0.50), lacing);
        float piping = max(band(ax - panelW, 0.0028) * step(0.0, p.z), band(p.y - (yN - 0.004), 0.0042)) * torso;
        // brocade: tiny gold motifs on the lilac
        vec2 bc = vec2(atan(p.x, p.z + 0.02) * 0.11, p.y) * 46.0; vec2 bi = floor(bc); vec2 bf = fract(bc) - 0.5;
        if (mod(bi.y, 2.0) > 0.5) bf.x = fract(bc.x + 0.5) - 0.5;
        float motif = (1.0 - smoothstep(0.10, 0.16, length(bf) - 0.07 * cos(atan(bf.y, bf.x) * 4.0))) * (1.0 - panel);
        float weave = 0.5 + 0.5 * sin(p.y * 2600.0) * sin(atan(p.x, p.z) * 420.0);
        if (bod > 0.0) {
          col = mix(col, bcol * (0.93 + 0.07 * weave), bod); isSkin = 1.0 - step(0.5, bod);
          rough = 0.36; spec = 1.2; sheen = vec3(0.20, 0.14, 0.26);
          float g = max(piping, motif * 0.9) * bod;
          col = mix(col, gold, g); metal = g; rough = mix(rough, 0.30, g);
          emis += gold * motif * bod * 0.03 * step(0.985, hash21(bi + floor(uTime * 3.0)));
        }
        if (sleeve > 0.0) {
          float ang = atan(sv.z, length(sv.xy) * sign(sv.y + sv.x));
          float stripe = smoothstep(-0.2, 0.2, sin(atan(sv.z, sv.y * ADIR.x - sv.x * ADIR.y) * 9.0));
          vec3 scol = mix(vec3(0.96, 0.70, 0.82), vec3(0.50, 0.30, 0.74), stripe * 0.75);
          float cuff = band(su - 0.052, 0.006);
          scol = mix(scol, gold, cuff);
          col = mix(col, scol, sleeve); isSkin *= 1.0 - step(0.5, sleeve); rough = 0.42; sheen = vec3(0.22, 0.16, 0.22); metal = max(metal * (1.0 - sleeve), cuff * sleeve);
        }
        if (tights > 0.0) {
          vec3 tcol = vec3(0.93, 0.70, 0.70);
          tcol = mix(tcol, vec3(0.90, 0.47, 0.52), max(shoe, rb));
          col = mix(col, tcol, tights); isSkin *= 1.0 - step(0.5, tights);
          rough = mix(0.55, 0.27, max(shoe, rb)); spec = mix(0.6, 1.3, max(shoe, rb)); sheen = mix(vec3(0.30, 0.22, 0.22), vec3(0.25, 0.12, 0.14), shoe);
          metal = 0.0;
        }
      #endif
      s.albedo = col; s.rough = mix(rough, 0.22, nailG); s.spec = spec; s.metal = metal; s.sheen = sheen * mix(1.0, 1.0, isSkin);
      s.ao = mix(0.40, 1.0, vAO); s.emissive = emis;
      s.x = vec4(nailG * 0.8, 0.0, mix(0.3, 1.0, vAO), isSkin);
      if (isSkin < 0.5) s.wrap = 0.25;
    `,
  });
}

function mirrorBoneIndex(i) {
  const n = BONES[i].name;
  return /L$/.test(n) ? BI[n.replace(/L$/, 'R')] : i;
}

export async function buildBody(rig, url = 'assets/body.bin') {
  const bin = await loadBin(url);
  const meshes = [];
  const mkGeo = (pos, nrm, idx, si, sw, ao, nail, mirror) => {
    const n = pos.length / 3;
    const P = new Float32Array(pos), N = new Float32Array(n * 3), SI = new Uint8Array(si), SW = new Float32Array(n * 4), AO = new Float32Array(n), NA = new Float32Array(n);
    for (let v = 0; v < n; v++) {
      for (let c = 0; c < 3; c++) N[v * 3 + c] = nrm[v * 3 + c] / 127;
      for (let c = 0; c < 4; c++) SW[v * 4 + c] = sw[v * 4 + c] / 255;
      AO[v] = ao[v] / 255; NA[v] = nail ? nail[v] / 255 : 0;
      if (mirror) { P[v * 3] = -P[v * 3]; N[v * 3] = -N[v * 3]; for (let c = 0; c < 4; c++) SI[v * 4 + c] = mirrorBoneIndex(si[v * 4 + c]); }
    }
    let I = new Uint32Array(idx);
    if (mirror) for (let t = 0; t < I.length; t += 3) { const a = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = a; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
    g.setAttribute('aAO', new THREE.BufferAttribute(AO, 1)); g.setAttribute('aNail', new THREE.BufferAttribute(NA, 1));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 3);
    return g;
  };
  const add = (geo, mat) => { const m = new THREE.SkinnedMesh(geo, mat); m.frustumCulled = false; setCast(m, { moon: true }); rig.root.add(m); m.bind(rig.skeleton, new THREE.Matrix4()); meshes.push(m); return m; };
  const bm = bodyMat(false), hm = bodyMat(true);
  const body = add(mkGeo(bin.pos, bin.nrm, bin.idx, bin.si, bin.sw, bin.ao, null, false), bm);
  const handL = add(mkGeo(bin.hpos, bin.hnrm, bin.hidx, bin.hsi, bin.hsw, bin.hao, bin.hnail, false), hm);
  const handR = add(mkGeo(bin.hpos, bin.hnrm, bin.hidx, bin.hsi, bin.hsw, bin.hao, bin.hnail, true), hm);

  // ---- accessories: choker with a heart gem, pearl bracelets (they also cover the mesh seams)
  const jewel = makeMat({
    name: 'jewel', shq: 1,
    vertPars: `attribute vec3 aCol; varying vec3 vCol; attribute float aGem; varying float vGem;`, vertMain: `vCol = aCol; vGem = aGem;`,
    fragPars: `varying vec3 vCol; varying float vGem;`,
    surface: `s.albedo = vCol; s.rough = mix(0.30, 0.12, vGem); s.metal = vGem > 1.5 ? 1.0 : 0.0; s.spec = 1.4; s.sheen = vCol * 0.3 * step(vGem, 0.5);
      if (vGem > 0.5 && vGem < 1.5) { float f = pow(1.0 - max(dot(s.N, V), 0.0), 2.0); s.emissive = vCol * (0.10 + 0.5 * f) * (0.8 + 0.2 * sin(uTime * 3.0 + vWP.x * 40.0)); }`,
  });
  const parts = [];
  const push = (g, col, gem, boneA, boneB, wB) => {
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3), gm = new Float32Array(n), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) { c[v * 3] = col.x; c[v * 3 + 1] = col.y; c[v * 3 + 2] = col.z; gm[v] = gem; si[v * 4] = boneA; si[v * 4 + 1] = boneB; sw[v * 4] = 1 - wB; sw[v * 4 + 1] = wB; }
    g.setAttribute('aCol', new THREE.BufferAttribute(c, 3)); g.setAttribute('aGem', new THREE.BufferAttribute(gm, 1));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    if (g.attributes.uv) g.deleteAttribute('uv');
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  // choker: ribbon band following the neck's slightly elliptic section
  {
    const y = 1.360, zc = -0.0190;
    const band = new THREE.CylinderGeometry(0.0380, 0.0384, 0.015, 48, 1, true);
    band.scale(0.955, 1, 1.0); band.rotateX(0.12); band.translate(0, y, zc);
    push(band, lin(0x7a3fb0, 1), 0, BI.neck, BI.head, 0.0);
    for (const sy of [-0.0075, 0.0075]) { const t = new THREE.TorusGeometry(0.0383, 0.0015, 6, 48); t.rotateX(Math.PI / 2 + 0.12); t.scale(0.955, 1, 1); t.translate(0, y + sy, zc - sy * 0.12); push(t, lin(0xffc860, 1), 2, BI.neck, BI.head, 0.0); }
    const gem = new THREE.SphereGeometry(0.0085, 14, 10); gem.scale(1, 1.15, 0.6); gem.translate(0, y - 0.003, zc + 0.0392);
    push(gem, lin(0xff5fa8, 1), 1, BI.neck, BI.head, 0.0);
    const rim = new THREE.TorusGeometry(0.0092, 0.0016, 6, 20); rim.scale(1, 1.15, 1); rim.translate(0, y - 0.003, zc + 0.0392); push(rim, lin(0xffc860, 1), 2, BI.neck, BI.head, 0.0);
  }
  // pearl bracelets at the wrists
  for (const sg of [1, -1]) {
    const sfx = sg > 0 ? 'L' : 'R';
    const W = new THREE.Vector3(J.wrist[0] * sg, J.wrist[1], J.wrist[2]); const d = new THREE.Vector3(ARM_DIR[0] * sg, ARM_DIR[1], ARM_DIR[2]);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    const N = 15, R = 0.0235;
    for (let k = 0; k < N; k++) {
      const a = k / N * Math.PI * 2;
      const g = new THREE.SphereGeometry(0.0050, 8, 6);
      g.translate(Math.cos(a) * R, 0, Math.sin(a) * R * 0.86); g.applyQuaternion(q); g.translate(W.x - d.x * 0.006, W.y - d.y * 0.006, W.z);
      push(g, lin(0xfff4ea, 1), 0, BI['foreArm' + sfx], BI['hand' + sfx], 0.5);
    }
  }
  const merged = mergeGeos(parts);
  const acc = new THREE.SkinnedMesh(merged, jewel); acc.frustumCulled = false; setCast(acc, {}); rig.root.add(acc); acc.bind(rig.skeleton, new THREE.Matrix4()); meshes.push(acc);
  return { body, handL, handR, acc, meshes };
}

export function mergeGeos(list) {
  const names = Object.keys(list[0].attributes);
  let total = 0; for (const g of list) total += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const nm of names) {
    const a0 = list[0].attributes[nm]; const arr = new a0.array.constructor(total * a0.itemSize);
    let o = 0; for (const g of list) { arr.set(g.attributes[nm].array, o); o += g.attributes[nm].array.length; }
    out.setAttribute(nm, new THREE.BufferAttribute(arr, a0.itemSize, a0.normalized));
  }
  out.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 3);
  return out;
}

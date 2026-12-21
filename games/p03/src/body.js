// 体：胴（ベルベットの身頃）・腕と手・ふくらんだ袖・自前のスカート・ティアラ
import * as THREE from '../lib/three.module.js';
import { meshSDF, smin, smax, sph, ell, cap, rbox } from './sdf.js';
import { TubeBatch } from './strands.js';
import { satin, velvet, organza, lace } from './fabric.js';
import { GLSL_NOISE } from './util.js';
const { abs, min, max, exp, sin, cos, PI, hypot } = Math;
const sstep = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

export const FLOOR_Y = -5.44;      // 頭単位での床の高さ
export const WAIST_Y = -1.84;

// 骨の位置（頭単位）
export const JOINT = {
  hips: [0, -2.0, -0.03], chest: [0, -1.25, -0.05], neck: [0, -0.78, -0.12], head: [0, -0.36, -0.06],
  armL: [0.47, -0.93, -0.1], foreL: [0.5, -1.9, -0.09], handL: [0.5, -2.78, -0.07],
  armR: [-0.47, -0.93, -0.1], foreR: [-0.5, -1.9, -0.09], handR: [-0.5, -2.78, -0.07],
};

export function torsoSDF(x, y, z) {
  const ax = abs(x);
  let d = ell(x, y + 1.2, z + 0.05, 0.375, 0.43, 0.24);
  d = smin(d, sph(ax - 0.16, y + 1.27, z - 0.1, 0.135), 0.11);
  d = smin(d, ell(x, y + 1.8, z + 0.04, 0.25, 0.3, 0.185), 0.16);
  d = smin(d, ell(x, y + 2.3, z + 0.05, 0.36, 0.35, 0.27), 0.2);
  return d;
}
const necklineY = (x, z) => {
  const ax = abs(x);
  const front = -1.1 - 0.075 * exp(-(x * x) / 0.0064) + 0.055 * sstep(0.18, 0.4, ax);
  return front + (-1.0 - front) * (1 - sstep(-0.16, 0.04, z));
};
const waistY = (x, z) => WAIST_Y - 0.085 * exp(-(x * x) / 0.02) * sstep(0, 0.1, z);
function bodiceSDF(x, y, z) {
  let d = torsoSDF(x, y, z) - 0.014;
  d = smax(d, y - necklineY(x, z), 0.012);
  d = smax(d, waistY(x, z) - y, 0.012);
  return d;
}

function handSDF(x, y, z) {
  // 左手（+X）。手のひらは体側(-X)を向き、指は下、親指は前(+Z)
  let d = rbox(x - 0.5, y + 2.925, z + 0.07, 0.014, 0.1, 0.066, 0.024);
  const fz = [0.066, 0.022, -0.022, -0.063], fl = [0.25, 0.285, 0.262, 0.2], fr = [0.0215, 0.022, 0.021, 0.0185];
  for (let i = 0; i < 4; i++) {
    const zc = -0.07 + fz[i] * 1.0, L = fl[i] / 3, r = fr[i];
    const spread = fz[i] * 0.25;
    let px = 0.5, py = -3.02, pz = zc, ang = 0.1;
    for (let s = 0; s < 3; s++) {
      const nx = px - sin(ang) * L, ny = py - cos(ang) * L, nz = pz + spread * 0.33;
      d = smin(d, cap(x, y, z, px, py, pz, nx, ny, nz, r * (1 - s * 0.09), r * (1 - (s + 1) * 0.09)), 0.012);
      px = nx; py = ny; pz = nz; ang += 0.22 + i * 0.03;
    }
  }
  d = smin(d, cap(x, y, z, 0.488, -2.86, 0.0, 0.47, -2.965, 0.052, 0.028, 0.023), 0.02);
  d = smin(d, cap(x, y, z, 0.47, -2.965, 0.052, 0.455, -3.06, 0.074, 0.023, 0.017), 0.012);
  return d;
}
function armSDF(x, y, z) {
  let d = cap(x, y, z, 0.47, -0.93, -0.1, 0.5, -1.9, -0.09, 0.1, 0.074);
  d = smin(d, cap(x, y, z, 0.5, -1.9, -0.09, 0.5, -2.78, -0.07, 0.072, 0.046), 0.05);
  d = smin(d, handSDF(x, y, z), 0.03);
  return d;
}

function skinAttrs(geo, n) {
  geo.setAttribute('aSkin', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  geo.setAttribute('aLid', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aSmile', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
}
function setSkin(geo, fn) {
  const p = geo.attributes.position, n = p.count;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const o = [];
  for (let i = 0; i < n; i++) {
    o.length = 0; fn(p.getX(i), p.getY(i), p.getZ(i), o);
    let s = 0; for (let k = 0; k < o.length; k += 2) s += o[k + 1];
    for (let k = 0; k < 4; k++) { si[i * 4 + k] = o[k * 2] || 0; sw[i * 4 + k] = (o[k * 2 + 1] || 0) / (s || 1); }
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
}

export function buildSkeleton() {
  const B = {}, list = [];
  const mk = (name, parent) => {
    const b = new THREE.Bone(); b.name = name;
    const p = JOINT[name], q = parent ? JOINT[parent] : [0, 0, 0];
    b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (parent) B[parent].add(b);
    B[name] = b; b.userData.index = list.length; list.push(b);
    return b;
  };
  mk('hips'); mk('chest', 'hips'); mk('neck', 'chest'); mk('head', 'neck');
  mk('armL', 'chest'); mk('foreL', 'armL'); mk('handL', 'foreL');
  mk('armR', 'chest'); mk('foreR', 'armR'); mk('handR', 'foreR');
  return { B, list };
}
const BI = { hips: 0, chest: 1, neck: 2, head: 3, armL: 4, foreL: 5, handL: 6, armR: 7, foreR: 8, handR: 9 };

// 頭〜胸元メッシュの重み
export function bustWeights(x, y, z, o) {
  const q = y + 0.35 * z;
  const wh = sstep(-0.6, -0.4, q);
  const wn = (1 - wh) * sstep(-0.98, -0.72, y);
  const wc = 1 - wh - wn;
  o.push(BI.head, wh, BI.neck, wn, BI.chest, wc);
}

export function buildBody(ctx) {
  const { makeSkinMaterial, U, uTime } = ctx;
  const out = { meshes: [] };
  const gold = new THREE.MeshStandardMaterial({ color: 0xffc04a, metalness: 1, roughness: 0.28, envMapIntensity: 1.4 });
  out.gold = gold;

  // ---- 身頃（ベルベット）----
  {
    const m = meshSDF(bodiceSDF, [-0.46, -2.0, -0.36, 0.46, -0.96, 0.3], 0.0105);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
    g.setIndex(new THREE.BufferAttribute(m.index, 1));
    setSkin(g, (x, y, z, o) => { const w = sstep(-1.8, -1.35, y); o.push(BI.chest, w, BI.hips, 1 - w); });
    const mat = velvet(0x7a2f86, { napScale: 9 });
    const mesh = new THREE.SkinnedMesh(g, mat);
    out.bodice = mesh; out.meshes.push(mesh);
  }
  // 身頃の表面 z を探す
  const surfZ = (x, y) => { let a = -0.05, b = 0.4; for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (torsoSDF(x, y, m) - 0.014 < 0) a = m; else b = m; } return (a + b) / 2; };
  const surfR = (y, th, pad) => { // 軸(0,y,-0.05)から角度 th の方向の表面
    let a = 0.02, b = 0.7; const sx = sin(th), cz = cos(th);
    for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (torsoSDF(sx * m, y, -0.05 + cz * m) - pad < 0) a = m; else b = m; }
    const r = (a + b) / 2; return [sx * r, y, -0.05 + cz * r];
  };
  // ---- 金の飾り：編み上げ・襟ぐりのパイピング・腰のサッシュ ----
  {
    const tb = new TubeBatch();
    const rr = () => [0.0075, 0.0075];
    for (let i = 0; i < 5; i++) {
      const y0 = -1.26 - i * 0.105, y1 = y0 - 0.105, w0 = 0.058 - i * 0.004, w1 = 0.058 - (i + 1) * 0.004;
      for (const s of [-1, 1]) {
        const pts = [];
        for (let k = 0; k <= 6; k++) { const t = k / 6, x = s * (w0 + (-w1 - w0) * t), y = y0 + (y1 - y0) * t; pts.push([x, y, surfZ(x, y) + 0.008 + 0.006 * sin(t * PI) * (s > 0 ? 1 : 0.2)]); }
        tb.add(pts, rr, 6);
      }
    }
    // 襟ぐり
    const ring = (yf, pad, ra, rb, n = 72) => {
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const th = (k / n) * PI * 2; let p = surfR(-1.1, th, pad);
        for (let it = 0; it < 3; it++) p = surfR(yf(p[0], p[2]), th, pad);
        pts.push(p);
      }
      tb.add(pts, () => [ra, rb], 6, { hint: (t, i) => [pts[i][0], 0, pts[i][2] + 0.05] });
    };
    ring((x, z) => necklineY(x, z) - 0.004, 0.02, 0.012, 0.008);
    const g = tb.build();
    setSkin(g, (x, y, z, o) => { const w = sstep(-1.8, -1.35, y); o.push(BI.chest, w, BI.hips, 1 - w); });
    const mesh = new THREE.SkinnedMesh(g, gold);
    out.trim = mesh; out.meshes.push(mesh);
    // サッシュ（サテンの帯）
    const tb2 = new TubeBatch();
    const pts = [];
    for (let k = 0; k <= 72; k++) { const th = (k / 72) * PI * 2; let p = surfR(WAIST_Y, th, 0.026); for (let it = 0; it < 3; it++) p = surfR(waistY(p[0], p[2]) + 0.03, th, 0.026); pts.push(p); }
    tb2.add(pts, () => [0.05, 0.012], 8, { hint: (t, i) => [pts[i][0], 0, pts[i][2] + 0.05] });
    const g2 = tb2.build();
    setSkin(g2, (x, y, z, o) => { o.push(BI.hips, 1); });
    const sash = new THREE.SkinnedMesh(g2, satin(0xffd27a, { roughness: 0.3 }));
    out.sash = sash; out.meshes.push(sash);
  }
  // ---- 腕と手（肌）----
  {
    const m = meshSDF(armSDF, [0.33, -3.36, -0.24, 0.64, -0.8, 0.14], 0.0068);
    const n = m.position.length / 3;
    for (const side of [1, -1]) {
      const pos = new Float32Array(m.position), nor = new Float32Array(m.normal);
      let idx = m.index;
      if (side < 0) {
        for (let i = 0; i < n; i++) { pos[i * 3] *= -1; nor[i * 3] *= -1; }
        idx = new Uint32Array(m.index.length);
        for (let i = 0; i < idx.length; i += 3) { idx[i] = m.index[i]; idx[i + 1] = m.index[i + 2]; idx[i + 2] = m.index[i + 1]; }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      skinAttrs(g, n);
      // ひじ・指先・関節に赤み
      const aS = g.attributes.aSkin;
      for (let i = 0; i < n; i++) {
        const y = pos[i * 3 + 1];
        aS.setY(i, 0.5 * exp(-((y + 1.9) ** 2) / 0.012) + 0.55 * sstep(-3.12, -3.28, y) + 0.3 * exp(-((y + 3.03) ** 2) / 0.002));
      }
      const a = side > 0 ? BI.armL : BI.armR, f = side > 0 ? BI.foreL : BI.foreR, h = side > 0 ? BI.handL : BI.handR;
      setSkin(g, (x, y, z, o) => { const wf = sstep(-1.8, -2.0, y), wh = sstep(-2.71, -2.85, y); o.push(a, 1 - wf, f, wf * (1 - wh), h, wh); });
      const mesh = new THREE.SkinnedMesh(g, makeSkinMaterial(U));
      out.meshes.push(mesh);
      if (side > 0) out.armL = mesh; else out.armR = mesh;
    }
  }
  // ---- ふくらんだ袖（オーガンジーにサテンの縞）----
  {
    const g = new THREE.SphereGeometry(1, 48, 28, 0, PI * 2, 0, PI * 0.86);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const ph = Math.atan2(z, x), th = Math.acos(max(-1, min(1, y)));
      const gather = 1 + 0.055 * sin(ph * 12) * sin(th) * sin(th) + 0.025 * sin(ph * 31 + 1.3) * sin(th);
      const pinch = 1 - 0.42 * sstep(PI * 0.62, PI * 0.86, th);      // 袖口をしぼる
      const rx = 0.2 * gather * pinch, ry = 0.175, rz = 0.2 * gather * pinch;
      p.setXYZ(i, x * rx, y * ry - 0.055, z * rz);
    }
    g.computeVertexNormals();
    const extend = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('float oA =', `
        float stripe = smoothstep(.55, .7, abs(sin(vFuv.x * 6.2832 * 6.)));
        float oA0 =`).replace('diffuseColor.a = clamp(oA + glint, 0., .95);', `
        float oA = mix(oA0, .93, stripe * .9);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .25, .62), stripe * .75);
        diffuseColor.a = clamp(oA + glint, 0., .97);`);
    };
    out.sleeveGeo = g;
    out.sleeveMat = organza(0xffc7e2, { uTime, opacity: 0.3, weave: 260, glint: 120, extend });
    // 袖口のリボン
    out.cuffGeo = new THREE.TorusGeometry(0.108, 0.02, 10, 32);
    out.cuffGeo.rotateX(PI / 2);
    out.cuffMat = satin(0xffd27a, { roughness: 0.3 });
  }
  // ---- 自前のスカート（サテンのベル型。ひだは頂点シェーダで揺らす）----
  {
    const NU = 128, NV = 56;
    const g = new THREE.PlaneGeometry(1, 1, NU, NV);
    const mat = satin(0xff8fb9, { roughness: 0.36, anisotropy: 0.5 });
    const SU = { uSkirtSway: { value: new THREE.Vector3() }, uSkirtTwist: { value: 0 }, uTime };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, SU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uSkirtSway; uniform float uSkirtTwist; uniform float uTime;
          varying float vSv;
          vec3 skirtP(float a, float v) {
            float y = ${WAIST_Y.toFixed(3)} + .03 - v * ${(WAIST_Y + 0.03 - FLOOR_Y - 0.02).toFixed(3)};
            float bell = mix(pow(sin(min(v * 1.1, 1.) * 1.5708), 1.05), v, .25);
            float r = .262 + 1.9 * bell;
            float pl = sin(a * 16. + sin(a * 3.) * 1.2 + uTime * .5 * v) * .5 + sin(a * 7. + 1.3 - uTime * .31 * v) * .5;
            r += pl * (.02 + .16 * v * v) + sin(a * 41.) * .012 * v;
            float aa = a + uSkirtTwist * v * v;
            vec2 e = mix(vec2(1., .74), vec2(1.), smoothstep(0., .3, v));
            vec3 p = vec3(sin(aa) * r * e.x, y, cos(aa) * r * e.y - .04 * (1. - v));
            p.xz += uSkirtSway.xz * v * v;
            // 裾を床に寝かせる
            float lay = smoothstep(.9, 1., v);
            p.y += lay * .02;
            return p;
          }`)
        .replace('#include <beginnormal_vertex>', `
          float sa = uv.x * 6.2831853, sv = 1. - uv.y;
          vec3 sp0 = skirtP(sa, sv);
          vec3 sdu = skirtP(sa + .004, sv) - sp0, sdv = skirtP(sa, sv + .004) - sp0;
          vec3 objectNormal = normalize(cross(sdv, sdu));
          #ifdef USE_TANGENT
            vec3 objectTangent = normalize(sdv);
          #endif`)
        .replace('#include <begin_vertex>', `vec3 transformed = sp0; vSv = sv;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vSv;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= mix(.82, 1.06, smoothstep(0., .6, vSv));`);
    };
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    out.skirt = mesh; out.skirtU = SU;
  }
  return out;
}

// ---- ティアラ ----
export function buildTiara(shellFn, gold) {
  const group = new THREE.Group();
  const tb = new TubeBatch();
  const arc = [];
  for (let i = 0; i <= 28; i++) {
    const a = (-0.62 + (i / 28) * 1.24);
    const d = [sin(a) * 0.72, 0.83, 0.42 - 0.1 * cos(a)];
    const l = hypot(d[0], d[1], d[2]);
    arc.push(shellFn([d[0] / l, d[1] / l, d[2] / l], 0.075));
  }
  tb.add(arc, () => [0.014, 0.008], 6, { hint: (t, i) => [arc[i][0], arc[i][1] - 0.1, arc[i][2] + 0.05] });
  const gems = [];
  const peaks = [[4, 0.055], [9, 0.085], [14, 0.13], [19, 0.085], [24, 0.055]];
  for (const [k, hgt] of peaks) {
    const p = arc[k], up = [0, 1, 0.22];
    const top = [p[0] * 1.02, p[1] + hgt, p[2] + hgt * 0.22];
    const l = arc[k - 3], r = arc[k + 3];
    tb.add([l, [(l[0] + top[0]) / 2, (l[1] + top[1]) / 2 + 0.01, (l[2] + top[2]) / 2], top], (t) => [0.009 - 0.004 * t, 0.006], 5);
    tb.add([r, [(r[0] + top[0]) / 2, (r[1] + top[1]) / 2 + 0.01, (r[2] + top[2]) / 2], top], (t) => [0.009 - 0.004 * t, 0.006], 5);
    gems.push([top[0], top[1] + 0.008, top[2] + 0.004, hgt > 0.1 ? 0.024 : 0.015]);
    gems.push([p[0], p[1] + 0.006, p[2] + 0.012, 0.011]);
  }
  group.add(new THREE.Mesh(tb.build(), gold));
  const gemMat = new THREE.MeshPhysicalMaterial({ color: 0xff5fa8, roughness: 0.08, metalness: 0, clearcoat: 1, emissive: 0xff2f88, emissiveIntensity: 0.55, envMapIntensity: 2 });
  const gemMat2 = new THREE.MeshPhysicalMaterial({ color: 0x9fe8ff, roughness: 0.08, clearcoat: 1, emissive: 0x4fb8ff, emissiveIntensity: 0.5, envMapIntensity: 2 });
  gems.forEach((gq, i) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(gq[3], 1), i % 2 ? gemMat2 : gemMat);
    m.position.set(gq[0], gq[1], gq[2]); group.add(m);
  });
  return group;
}

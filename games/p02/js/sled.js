// sled.js — 真珠のそり。原点=座面の中央（姫の root が載る点）。+z 前、+y 上。
// 三つ編み(半径 R)の中心は原点の真下 BELOW m。両脇の金のレールが三つ編みをまたぐ。
import { THREE, patchStd, mulberry32, TAU } from './core.js';

export const SLED = { below: 0.27, foot: new THREE.Vector3(0, -0.12, 0.30), handle: new THREE.Vector3(0.14, 0.16, 0.30) };

function loft(rings, closed = false) {   // rings: [[x,y,z]...] の配列（各リング同じ点数）→ 面
  const n = rings.length, m = rings[0].length, pos = [], idx = [];
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < (closed ? m : m - 1); j++) {
    const a = i * m + j, b = i * m + (j + 1) % m, c = a + m, d = b + m; idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function createSled() {
  const group = new THREE.Group(); group.name = 'sled';
  const pearl = patchStd(new THREE.MeshPhysicalMaterial({
    color: 0xfff3ec, roughness: 0.2, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.12,
    iridescence: 1, iridescenceIOR: 1.55, sheen: 0.6, sheenColor: new THREE.Color(1, 0.8, 0.9), sheenRoughness: 0.3, envMapIntensity: 1.3,
  }), {
    fragPars: /* glsl */`uniform float uMagic;`,
    fragEmissive: /* glsl */`{ vec3 Vv = normalize(vViewPosition); float fr = pow(1.0 - clamp(dot(normal, Vv), 0.0, 1.0), 2.5);
      totalEmissiveRadiance += (vec3(1.0, 0.72, 0.85)*fr*0.22 + vec3(0.6, 0.85, 1.0)*fr*fr*0.18)*(uAmbSky + uSunCol*0.25); }`,
  });
  const pearlIn = patchStd(new THREE.MeshPhysicalMaterial({ color: 0xffd9e6, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2, iridescence: 0.8, iridescenceIOR: 1.5, side: THREE.DoubleSide, envMapIntensity: 1.0 }));
  const gold = patchStd(new THREE.MeshStandardMaterial({ color: 0xffc45a, roughness: 0.26, metalness: 1.0, envMapIntensity: 1.4 }));
  const velvet = patchStd(new THREE.MeshPhysicalMaterial({ color: 0xd9577f, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(1, 0.6, 0.75), sheenRoughness: 0.5 }));
  const add = (g, m, cast = true) => { const me = new THREE.Mesh(g, m); me.castShadow = cast; me.receiveShadow = true; group.add(me); return me; };

  // ---- 貝がらの舟（外側と内側の二重。厚みあり）
  const Z0 = -0.36, Z1 = 0.46, NZ = 44, NA = 30;
  const half = (z) => { const t = (z - 0.03) / 0.42; return 0.215 * Math.pow(Math.max(0, 1 - t * t), 0.42) + 0.004; };
  const depth = (z) => 0.105 + 0.03 * Math.cos((z - 0.05) * 3.2);
  const rimY = (z) => 0.035 + 0.11 * Math.pow(Math.max(0, (z - 0.2) / 0.26), 2.2) + 0.075 * Math.pow(Math.max(0, (-z - 0.12) / 0.24), 2);   // 前後で反り上がる
  const ring = (z, inset) => {
    const w = Math.max(0.004, half(z) - inset), dp = depth(z) - inset * 0.8, ry = rimY(z), r = [];
    for (let j = 0; j <= NA; j++) {
      const a = -Math.PI / 2 + (j / NA) * Math.PI, s = Math.sin(a), c = Math.cos(a);   // 左の縁 → 底 → 右の縁
      const rib = 1 + 0.035 * Math.cos(s * 9.0) * (inset > 0 ? 0 : 1);                 // 貝のひだ
      r.push([s * w * rib, ry - 0.045 - Math.pow(c, 0.75) * dp * rib, z]);
    }
    return r;
  };
  const outer = [], inner = [];
  for (let i = 0; i <= NZ; i++) { const z = Z0 + (Z1 - Z0) * i / NZ; outer.push(ring(z, 0)); inner.push(ring(z, 0.016).reverse()); }
  add(loft(outer), pearl); add(loft(inner), pearlIn, false);
  // 縁の丸み（金の縁取り）
  {
    const pts = [];
    for (let s = -1; s <= 1; s += 2) { const side = []; for (let i = 0; i <= NZ; i++) { const z = Z0 + (Z1 - Z0) * i / NZ; side.push(new THREE.Vector3(s * (half(z) - 0.006), rimY(z) - 0.043, z)); } pts.push(side); }
    for (const side of pts) add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(side), 60, 0.0105, 8), gold);
  }
  // ---- 座面のクッション
  {
    const g = new THREE.SphereGeometry(1, 28, 16); g.scale(0.165, 0.045, 0.2); g.translate(0, -0.04, -0.02);
    add(g, velvet);
  }
  // ---- 背もたれ（ほたて貝。うねのある扇。厚みあり・金の縁）
  {
    const NR = 20, NF = 78, R0 = 0.235, SPAN = 1.12, RIBS = 11, TILT = 0.24;
    const edge = (a) => R0 * (1 - 0.16 * Math.pow(Math.abs(a) / SPAN, 2.4));
    const P = (a, t, off) => {
      const ph = a / SPAN * RIBS * Math.PI * 0.5, rib = Math.cos(ph * 2);                 // うね
      const rr = edge(a) * t * (1 + 0.022 * rib * t);
      const x = Math.sin(a) * rr * 0.92, y = Math.cos(a) * rr;
      let z = 0.62 * x * x - 0.5 * y * y * t + 0.0075 * rib * t * (0.35 + 0.65 * t) + off;   // 背を包む向きに湾曲、上は後ろへ反る
      const c = Math.cos(TILT), s = Math.sin(TILT);
      return [x, -0.035 + y * c + z * s, -0.265 - y * s + z * c];
    };
    const mk = (off, flip) => { const rings = []; for (let i = 0; i <= NR; i++) { const t = 0.06 + 0.94 * i / NR, r = []; for (let j = 0; j <= NF; j++) r.push(P((j / NF - 0.5) * 2 * SPAN, t, off)); rings.push(flip ? r.reverse() : r); } return loft(rings); };
    add(mk(0.007, false), pearlIn, false); add(mk(-0.007, true), pearl);
    const rim = []; for (let j = 0; j <= NF; j++) { const p = P((j / NF - 0.5) * 2 * SPAN, 1, 0); rim.push(new THREE.Vector3(p[0], p[1], p[2])); }
    const b0 = P(-SPAN, 0.06, 0), b1 = P(SPAN, 0.06, 0); rim.unshift(new THREE.Vector3(b0[0], b0[1], b0[2])); rim.push(new THREE.Vector3(b1[0], b1[1], b1[2]));
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim), 140, 0.0085, 8), gold);
    const hub = add(new THREE.SphereGeometry(0.03, 20, 14), gold); const h = P(0, 0.06, 0); hub.position.set(h[0], h[1], h[2] - 0.004); hub.scale.set(1.5, 0.8, 0.7);
  }
  // ---- 渦巻きの舳先と大きな真珠
  {
    const pts = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * 4.6, r = 0.085 * (1 - t * 0.78); pts.push(new THREE.Vector3(0, 0.215 + Math.sin(a - 1.2) * r, 0.50 - Math.cos(a - 1.2) * r)); }
    pts.unshift(new THREE.Vector3(0, 0.105, 0.455)); pts.unshift(new THREE.Vector3(0, 0.03, 0.42));
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.017, 10), gold);
    const p = add(new THREE.SphereGeometry(0.036, 28, 20), pearl); p.position.set(0, 0.213, 0.492);
  }
  // ---- 取っ手（金の弧と真珠の握り）
  {
    const H = SLED.handle, pts = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24, a = (t - 0.5) * Math.PI; pts.push(new THREE.Vector3(Math.sin(a) * 0.20, 0.03 + Math.cos(a) * (H.y - 0.03) * 1.0, H.z + 0.02 * Math.cos(a))); }
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.011, 8), gold);
    for (const s of [1, -1]) { const k = add(new THREE.SphereGeometry(0.024, 20, 14), pearl); k.position.set(s * H.x, H.y - 0.022, H.z + 0.012); }
  }
  // ---- 足置き
  {
    const g = new THREE.CylinderGeometry(0.014, 0.014, 0.30, 12); g.rotateZ(Math.PI / 2); g.translate(0, SLED.foot.y - 0.02, SLED.foot.z + 0.02);
    add(g, gold);
  }
  // ---- レール（三つ編みをまたぐ2本）と支柱、真珠のころ
  {
    const R = SLED.below;
    for (const s of [1, -1]) {
      const pts = [];
      for (let i = 0; i <= 30; i++) { const t = i / 30, z = -0.40 + 0.86 * t; pts.push(new THREE.Vector3(s * (0.185 - 0.03 * Math.pow(Math.max(0, t - 0.75) / 0.25, 2)), -R + 0.035 + 0.16 * Math.pow(Math.max(0, t - 0.72) / 0.28, 2.2) + 0.05 * Math.pow(Math.max(0, 0.12 - t) / 0.12, 2), z)); }
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.013, 8), gold);
      for (const z of [-0.24, 0.02, 0.26]) {
        const a = new THREE.Vector3(s * 0.185, -R + 0.04, z), b = new THREE.Vector3(s * (half(z) * 0.82), rimY(z) - 0.1, z);
        add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a, a.clone().lerp(b, 0.5).add(new THREE.Vector3(s * 0.02, 0, 0)), b]), 10, 0.008, 6), gold);
      }
    }
  }
  // 真珠の粒（縁とレールに並ぶ）: インスタンス
  {
    const list = [];
    for (let i = 0; i <= 26; i++) { const z = Z0 + 0.04 + (Z1 - Z0 - 0.1) * i / 26; for (const s of [1, -1]) list.push([s * (half(z) + 0.004), rimY(z) - 0.032, z, 0.0095]); }
    for (let i = 0; i < 7; i++) for (const s of [1, -1]) list.push([s * 0.185, -SLED.below + 0.018, -0.3 + i * 0.1, 0.017]);   // ころ
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), pearl, list.length); const m4 = new THREE.Matrix4();
    list.forEach((p, i) => { m4.makeScale(p[3], p[3], p[3]); m4.setPosition(p[0], p[1], p[2]); im.setMatrixAt(i, m4); });
    im.castShadow = true; group.add(im);
  }
  return { group, pearl, gold, tris() { let n = 0; group.traverse((o) => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); }); return n; } };
}

// 確認ページ用
export async function devCreate(G, scene) { const s = createSled(); scene.add(s.group); console.log('sled tris', s.tris()); return { obj: s, center: [0, 0, 0.05], dist: 1.6 }; }

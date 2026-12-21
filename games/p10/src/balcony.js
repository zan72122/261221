// 塔とバルコニー: 石積みの円塔の壁（姫の背中側）・敷石の床・手すり（台・ろくろ挽きの小柱・笠石・親柱）・つるばら・親柱のランタン
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { GLSL_WORLD, worldUniforms, Builder, TRS, QY, QX, QZ } from './world.js';

const DEG = Math.PI / 180;
function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

// 素材番号（aM.x）: 0 塔の石積み, 1 床の敷石, 2 彫った石, 3 鉄, 4 葉, 5 ばらの花びら, 6 ランタンのガラス（発光）, 7 金
const FRAG = /* glsl */`
precision highp float;
${GLSL_WORLD}
uniform vec3 uTowerC; uniform float uTowerR; uniform float uLantern;
varying vec3 vWPos; varying vec3 vWNor; varying vec4 vC; varying vec4 vM;
void main(){
  vec3 V = normalize(cameraPosition - vWPos);
  vec3 N = normalize(vWNor); if (dot(N, V) < 0.0) N = -N;
  vec3 P = vWPos;
  float id = vM.x;
  vec3 alb = vC.rgb; float ao = vC.a; float rough = 0.8, spec = 0.05;
  vec3 emis = vec3(0.0);
  if (id < 0.5) {
    // 塔の石積み（円筒の展開座標で段ちがいの切石）
    vec2 d = P.xz - uTowerC.xz; float ph = atan(d.y, d.x);
    vec2 uv = vec2(ph * uTowerR / 0.36, P.y / 0.21);
    float row = floor(uv.y); uv.x += mod(row, 2.0) * 0.5 + wh3(vec3(row, 1.0, 2.0)) * 0.3;
    vec2 cell = floor(uv), f = fract(uv);
    float h = wh3(vec3(cell, 5.0));
    vec2 e = min(f, 1.0 - f) * vec2(0.36, 0.21);
    float edge = min(e.x, e.y);
    float mortar = 1.0 - smoothstep(0.004, 0.011, edge);
    float bev = 1.0 - smoothstep(0.0, 0.03, edge);
    vec3 st = mix(vec3(0.62, 0.53, 0.44), vec3(0.80, 0.70, 0.58), h) * (0.92 + 0.16 * wh3(vec3(cell, 2.0)));
    st *= 0.86 + 0.26 * wf3(P * 6.0) ;
    st = mix(st, st * vec3(0.80, 0.84, 0.72), smoothstep(0.55, 0.85, wf3(P * 1.3 + 4.0)) * 0.6);   // 苔とよごれ
    alb = mix(st, vec3(0.55, 0.49, 0.43), mortar);
    // 目地の陰影（法線を目地へ向けて傾ける）
    vec2 g = vec2(f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0);
    vec3 tU = normalize(vec3(-d.y, 0.0, d.x)), tV = vec3(0.0, 1.0, 0.0);
    float wx = 1.0 - smoothstep(0.0, 0.035, e.x), wy = 1.0 - smoothstep(0.0, 0.035, e.y);
    N = normalize(N + (tU * g.x * wx + tV * g.y * wy) * 0.55 * (1.0 - mortar));
    ao *= 1.0 - 0.45 * mortar;
    N = normalize(N + (vec3(wn3(P * 40.0), wn3(P * 40.0 + 3.0), wn3(P * 40.0 + 7.0)) - 0.5) * 0.18);
  } else if (id < 1.5) {
    // 床の敷石（正方形を少しずつずらして）
    vec2 uv = P.xz / 0.52; float row = floor(uv.y); uv.x += mod(row, 2.0) * 0.5;
    vec2 cell = floor(uv), f = fract(uv);
    float h = wh3(vec3(cell, 9.0));
    vec2 e = min(f, 1.0 - f) * 0.52; float edge = min(e.x, e.y);
    float mortar = 1.0 - smoothstep(0.005, 0.014, edge);
    vec3 st = mix(vec3(0.60, 0.52, 0.45), vec3(0.74, 0.64, 0.54), h) * (0.88 + 0.22 * wf3(vec3(P.xz * 5.0, 1.0)));
    alb = mix(st, vec3(0.34, 0.30, 0.27), mortar);
    vec2 g = vec2(f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0);
    float wx = 1.0 - smoothstep(0.0, 0.03, e.x), wy = 1.0 - smoothstep(0.0, 0.03, e.y);
    N = normalize(N + vec3(g.x * wx, 0.0, g.y * wy) * 0.5 * (1.0 - mortar));
    ao *= 1.0 - 0.4 * mortar;
    rough = 0.6; spec = 0.10;
  } else if (id < 2.5) {
    // 彫った石（手すり）: 少しのむらと苔
    alb *= 0.86 + 0.24 * wf3(P * 9.0);
    alb = mix(alb, alb * vec3(0.78, 0.84, 0.70), smoothstep(0.62, 0.9, wf3(P * 2.2 + 1.0)) * 0.5 * (1.0 - wsat(N.y)));
    N = normalize(N + (vec3(wn3(P * 60.0), wn3(P * 60.0 + 3.0), wn3(P * 60.0 + 7.0)) - 0.5) * 0.12);
    spec = 0.06;
  } else if (id < 3.5) {
    rough = 0.45; spec = 0.6;  // 鉄
  } else if (id < 4.5) {
    // 葉: 表は少しつや、裏まで透ける
    alb *= 0.85 + 0.3 * vM.y;
    rough = 0.5; spec = 0.25;
    emis += alb * uSunCol * wsat(-dot(N, uSunDir)) * 0.25;
  } else if (id < 5.5) {
    alb *= 0.9 + 0.2 * vM.y; rough = 0.6; spec = 0.08;
    emis += alb * uSunCol * wsat(-dot(N, uSunDir)) * 0.35;   // 花びらの透け
  } else if (id < 6.5) {
    emis = vec3(1.0, 0.62, 0.26) * (0.25 + 7.0 * uLantern * (0.92 + 0.08 * sin(uTime * 9.0 + sin(uTime * 23.0))));
    alb = vec3(0.3, 0.25, 0.2); rough = 0.1; spec = 1.0;
  } else {
    rough = 0.3; spec = 1.0; alb = vec3(0.85, 0.62, 0.25);
  }
  vec3 col = wShade(P, N, V, alb, rough, spec, ao, 1.0) + emis;
  // ランタンの火が近くを照らす
  vec3 lp = vec3(${L.BAL_C.x.toFixed(3)}, 1.42, ${L.BAL_C.z.toFixed(3)});
  gl_FragColor = vec4(col, 1.0);
}`;

const VERT = /* glsl */`
attribute vec4 aC; attribute vec4 aM;
varying vec3 vWPos; varying vec3 vWNor; varying vec4 vC; varying vec4 vM;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWPos = w.xyz; vWNor = mat3(modelMatrix) * normal; vC = aC; vM = aM;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export function makeWorldMaterial(extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms: worldUniforms({ uTowerC: { value: L.TOWER_C.clone() }, uTowerR: { value: L.TOWER_R }, uLantern: { value: 0 }, ...extra }),
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
  });
}

// 手すりの小柱（ろくろ挽き）の断面 [半径, 高さ]
const BAL_PROF = [[0.0, 0.0], [0.050, 0.0], [0.050, 0.030], [0.040, 0.045], [0.036, 0.060], [0.030, 0.085], [0.034, 0.120], [0.052, 0.200], [0.062, 0.270], [0.058, 0.320],
  [0.044, 0.370], [0.030, 0.420], [0.025, 0.455], [0.034, 0.475], [0.042, 0.495], [0.032, 0.515], [0.035, 0.545], [0.048, 0.575], [0.050, 0.600], [0.0, 0.600]];

export function buildBalcony() {
  const group = new THREE.Group();
  const B = new Builder();
  const stone = [0.78, 0.70, 0.60, 1];
  const C = L.BAL_C, R = L.BAL_R, TC = L.TOWER_C, TR = L.TOWER_R;
  const railP = (th, r = R) => [C.x + r * Math.sin(th), C.z - r * Math.cos(th)];

  // ---- 塔の壁（円筒の一部。手すりの付け根から、カメラの左の外まで）
  {
    const a0 = -25 * DEG, a1 = 95 * DEG;
    B.grid(120, 30, (u, v) => {
      const a = a0 + (a1 - a0) * u, y = -0.3 + 7.5 * v;
      return [TC.x + TR * Math.cos(a), y, TC.z + TR * Math.sin(a)];
    }, (u, v, p) => [1, 1, 1, Math.min(1, 0.55 + 0.45 * Math.min(1, p[1] / 0.35))], [0, 0, 0, 0], true);
    // 壁の足もとの帯石
    B.grid(120, 3, (u, v) => {
      const a = a0 + (a1 - a0) * u, r = TR + 0.06 * Math.sin(v * Math.PI), y = v * 0.16;
      return [TC.x + r * Math.cos(a), y, TC.z + r * Math.sin(a)];
    }, [0.66, 0.58, 0.50, 0.75], [2, 0, 0, 0], true);
  }
  // ---- 床（敷石）。円の中心から手すりの外まで
  {
    B.grid(96, 24, (u, v) => {
      const th = -100 * DEG + 200 * DEG * u, r = (R + 0.16) * Math.sqrt(v);
      const [x, z] = railP(th, r); return [x, 0, z];
    }, (u, v, p) => {
      const dT = Math.hypot(p[0] - TC.x, p[2] - TC.z) - TR;
      const dr = R - Math.hypot(p[0] - C.x, p[2] - C.z);
      return [1, 1, 1, Math.min(1, 0.55 + 0.45 * Math.min(1, dT / 0.6)) * Math.min(1, 0.6 + 0.4 * Math.min(1, dr / 0.35))];
    }, [1, 0, 0, 0]);
  }
  // ---- 手すり
  const th0 = -33 * DEG, th1 = 70 * DEG;
  {
    // 台（下の帯）と笠石: 断面を弧に沿って押し出す
    const sweep = (prof, c, ao = 1) => {
      const n = prof.length, NU = 140, base = B.n;
      for (let j = 0; j < n; j++) {
        const [dr, y] = prof[j];
        const pa = prof[Math.max(j - 1, 0)], pb = prof[Math.min(j + 1, n - 1)];
        let tr = pb[0] - pa[0], ty = pb[1] - pa[1]; const tl = Math.hypot(tr, ty) || 1; tr /= tl; ty /= tl;
        const nr = ty, ny = -tr;                        // 断面の外向き（内側→上→外側の順なので右手側）
        for (let i = 0; i <= NU; i++) {
          const th = th0 + (th1 - th0) * i / NU; const [x, z] = railP(th, R + dr);
          B.pos.push(x, y, z);
          B.nor.push(nr * Math.sin(th), ny, -nr * Math.cos(th));
          B.c.push(c[0], c[1], c[2], ao * (0.8 + 0.2 * j / (n - 1))); B.m.push(2, 0, 0, 0);
        }
      }
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < NU; i++) {
        const a = base + j * (NU + 1) + i, b = a + 1, cc = a + NU + 1, d = cc + 1;
        B.idx.push(a, b, cc, b, d, cc);
      }
    };
    // 台: 内側 → 上 → 外側
    sweep([[-0.13, 0.0], [-0.13, 0.11], [-0.115, 0.135], [-0.10, 0.145], [0.10, 0.145], [0.115, 0.135], [0.13, 0.11], [0.13, -0.6]], stone, 0.85);
    // 笠石
    sweep([[-0.135, 0.745], [-0.150, 0.765], [-0.150, 0.80], [-0.140, 0.825], [-0.125, 0.835], [0.125, 0.835], [0.140, 0.825], [0.150, 0.80], [0.150, 0.765], [0.135, 0.745], [-0.135, 0.745]], stone, 1.0);
    // 小柱
    const lathe = new THREE.LatheGeometry(BAL_PROF.map(([r, y]) => new THREE.Vector2(r, y)), 18);
    const arc = (th1 - th0) * R, nb = Math.floor(arc / 0.19);
    for (let i = 0; i < nb; i++) {
      const th = th0 + (th1 - th0) * (i + 0.5) / nb;
      if (Math.abs(((th - th0) / (th1 - th0)) * 7 - Math.round(((th - th0) / (th1 - th0)) * 7)) < 0.09) continue;   // 親柱の所はあける
      const [x, z] = railP(th);
      B.add(lathe.clone(), TRS(x, 0.145, z), [0.80, 0.72, 0.62, 1], [2, 0, 0, 0]);
    }
    lathe.dispose();
    // 親柱（角柱＋頂部の玉）
    for (let k = 0; k <= 7; k++) {
      const th = th0 + (th1 - th0) * k / 7, [x, z] = railP(th);
      const q = QY(-th);
      B.add(new THREE.BoxGeometry(0.22, 0.62, 0.22), TRS(x, 0.145 + 0.31, z, 1, 1, 1, q), [0.76, 0.68, 0.58, 0.95], [2, 0, 0, 0]);
      B.add(new THREE.BoxGeometry(0.30, 0.05, 0.30), TRS(x, 0.86, z, 1, 1, 1, q), stone, [2, 0, 0, 0]);
      if (k !== 2) {
        B.add(new THREE.CylinderGeometry(0.07, 0.10, 0.06, 16), TRS(x, 0.91, z), stone, [2, 0, 0, 0]);
        B.add(new THREE.SphereGeometry(0.085, 18, 12), TRS(x, 1.01, z), stone, [2, 0, 0, 0]);
      }
    }
  }
  // ---- ランタン（手すりの付け根の親柱の上）
  const lanternPos = new THREE.Vector3();
  {
    const th = th0 + (th1 - th0) * 2 / 7, [x, z] = railP(th);
    const y0 = 0.885;
    lanternPos.set(x, y0 + 0.27, z);
    const iron = [0.10, 0.09, 0.09, 1];
    B.add(new THREE.CylinderGeometry(0.075, 0.09, 0.03, 6), TRS(x, y0 + 0.015, z), iron, [3, 0, 0, 0]);
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * Math.PI * 2 + Math.PI / 6;
      B.add(new THREE.CylinderGeometry(0.006, 0.006, 0.26, 5), TRS(x + Math.cos(a) * 0.075, y0 + 0.16, z + Math.sin(a) * 0.075), iron, [3, 0, 0, 0]);
    }
    B.add(new THREE.CylinderGeometry(0.068, 0.068, 0.24, 6, 1, true), TRS(x, y0 + 0.16, z), [1, 1, 1, 1], [6, 0, 0, 0]);
    B.add(new THREE.ConeGeometry(0.11, 0.12, 6), TRS(x, y0 + 0.35, z), iron, [3, 0, 0, 0]);
    B.add(new THREE.TorusGeometry(0.025, 0.006, 6, 14), TRS(x, y0 + 0.43, z), iron, [3, 0, 0, 0]);
  }
  // ---- つるばら（塔の壁から手すりの付け根へ）
  {
    let sd = 11;
    const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    const wallPt = (a, y, off) => [TC.x + (TR + off) * Math.cos(a), y, TC.z + (TR + off) * Math.sin(a)];
    const aJ = Math.atan2(-1.73 - TC.z, -1.16 - TC.x);
    const leaf = new THREE.SphereGeometry(1, 7, 5);
    const pet = new THREE.SphereGeometry(1, 8, 6);
    const stems = [];
    // 茎（壁をはう曲線）
    for (let s = 0; s < 5; s++) {
      const pts = [];
      let a = aJ + 0.02 + rnd() * 0.05, y = 0.05;
      for (let i = 0; i < 18; i++) { pts.push(new THREE.Vector3(...wallPt(a, y, 0.03 + 0.03 * rnd()))); a += 0.012 + rnd() * 0.02 + s * 0.004; y += 0.11 + rnd() * 0.08; }
      const curve = new THREE.CatmullRomCurve3(pts);
      B.add(new THREE.TubeGeometry(curve, 48, 0.006, 5), null, [0.20, 0.28, 0.12, 0.8], [4, 0.2, 0, 0]);
      stems.push(curve);
    }
    // 手すりにからむ茎
    {
      const pts = []; for (let i = 0; i < 10; i++) { const th = th0 + i * 0.035; const [x, z] = railP(th, R - 0.12 + 0.02 * Math.sin(i * 2)); pts.push(new THREE.Vector3(x, 0.84 + 0.03 * Math.sin(i * 1.7), z)); }
      const curve = new THREE.CatmullRomCurve3(pts); B.add(new THREE.TubeGeometry(curve, 40, 0.006, 5), null, [0.20, 0.28, 0.12, 0.8], [4, 0.2, 0, 0]); stems.push(curve);
    }
    const nrm = new THREE.Vector3(), tmp = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();
    for (const curve of stems) {
      for (let i = 0; i < 26; i++) {
        const u = (i + rnd()) / 26, p = curve.getPoint(u);
        // 葉
        nrm.set(rnd() - 0.5, rnd() - 0.2, rnd() - 0.5).normalize();
        q.setFromUnitVectors(tmp.set(0, 1, 0), nrm);
        const s = 0.022 + rnd() * 0.014;
        const g = leaf.clone(); g.scale(s, 0.0035, s * 0.6); g.translate(0, 0, s * 0.6);
        B.add(g, m.compose(p, q, tmp.set(1, 1, 1)), [0.16, 0.34, 0.12, 0.9], [4, rnd(), 0, 0]);
        // 花
        if (rnd() < 0.42) {
          const fp = p.clone().add(nrm.clone().multiplyScalar(0.02));
          const rs = 0.026 + rnd() * 0.016;
          const hue = rnd();
          const col = hue < 0.5 ? [0.95, 0.52, 0.62, 1] : hue < 0.8 ? [0.98, 0.72, 0.76, 1] : [0.96, 0.86, 0.80, 1];
          const fq = new THREE.Quaternion().setFromUnitVectors(tmp.set(0, 1, 0), nrm.clone().add(new THREE.Vector3(0.3, 0.2, 0.6)).normalize());
          for (let k = 0; k < 9; k++) {
            const ring = k < 5 ? 1 : k < 8 ? 0.62 : 0.25, a = k * 2.399;
            const pg = pet.clone(); pg.scale(rs * 0.55 * ring + 0.006, rs * 0.30 * (0.6 + ring * 0.5), rs * 0.48 * ring + 0.005);
            pg.rotateX(-0.9 + 0.7 * (1 - ring)); pg.translate(0, rs * 0.25 * (1 - ring) + 0.004, rs * 0.42 * ring);
            pg.rotateY(a);
            B.add(pg, m.compose(fp, fq, tmp.set(1, 1, 1)), col.map((c, j) => j < 3 ? c * (0.85 + 0.15 * ring) : 1), [5, rnd(), 0, 0]);
          }
        }
      }
    }
    leaf.dispose(); pet.dispose();
  }
  const mat = makeWorldMaterial();
  const mesh = new THREE.Mesh(B.geometry(), mat);
  group.add(mesh);
  return { group, mat, lanternPos, railP, th0, th1 };
}

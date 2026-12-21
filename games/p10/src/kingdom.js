// 王国: 塔の下の谷と、向かいの丘をのぼる家並み・丘の上の城・右へ流れる川・畑と木々・遠い山。
// 家の窓は 1 つずつ灯る（uHouseT[家] = 灯りはじめてからの秒数、-1 で消えている）。街灯は鎖のように順に灯る（uLampChain）。
// 夕日の影は太陽からの深度マップで落とす（shadow.render を時々呼ぶ）。
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { GLSL_WORLD, worldUniforms, Builder, TRS, QY, QX, QZ } from './world.js';

const DEG = Math.PI / 180;
export const MAIN_YAW = -11 * DEG;
const FX = Math.sin(MAIN_YAW), FZ = -Math.cos(MAIN_YAW), RX = Math.cos(MAIN_YAW), RZ = Math.sin(MAIN_YAW);
export const toXZ = (d, w) => [FX * d + RX * w, FZ * d + RZ * w];
export const toDW = (x, z) => [x * FX + z * FZ, x * RX + z * RZ];
const G = L.GROUND_Y;
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function vn(x, y) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; const a = hash(i * 57 + j * 131), b = hash(i * 57 + 57 + j * 131), c = hash(i * 57 + (j + 1) * 131), d = hash(i * 57 + 57 + (j + 1) * 131); const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v); return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv; }
function fbm(x, y) { return 0.55 * vn(x, y) + 0.28 * vn(x * 2.1 + 3, y * 2.1 + 7) + 0.17 * vn(x * 4.3 + 11, y * 4.3 + 5); }

// 川の中心線（d → w）
export const riverW = (d) => 24 + 0.42 * Math.max(0, d - 40) + 8 * Math.sin(d * 0.018);
// 地形の高さ
export function terrainH(x, z) {
  const [d, w] = toDW(x, z);
  let h = G + 0.6 * (fbm(x * 0.03, z * 0.03) - 0.5);
  // 谷（塔の足もと）
  h -= 1.6 * Math.exp(-(((d - 44) / 12) ** 2));
  // 町の丘: 川の左側をのぼる
  const rw = riverW(d), left = sst(rw - 6, rw - 40, w);
  const s = sst(46, 90, d);
  h += left * s * (d - 46) * 0.040 * (1 + 0.15 * Math.sin(w * 0.03));
  // 城の丘
  h += 7 * Math.exp(-(((d - 330) / 50) ** 2 + ((w + 30) / 70) ** 2));
  // 川の右: ゆるい野原と遠い丘
  const right = sst(rw + 8, rw + 30, w);
  h += right * (1.5 * fbm(x * 0.012 + 5, z * 0.012) + Math.max(0, d - 150) * 0.03);
  // 川床
  const rd = Math.abs(w - rw);
  h = Math.min(h, G - 1.3 + Math.max(0, rd - 5) * 0.35);
  // 遠くの縁は山へつなぐ
  h += sst(420, 700, d) * (d - 420) * 0.12;
  return h;
}

// ---- 陰影
const FRAG = /* glsl */`
precision highp float;
${GLSL_WORLD}
uniform float uHouseT[64];
uniform float uLampChain;
uniform sampler2D uShadow; uniform mat4 uShadowM; uniform float uShadowOn;
varying vec3 vWPos; varying vec3 vWNor; varying vec4 vC; varying vec4 vM;
float shadowAt(vec3 P, vec3 N){
  if (uShadowOn < 0.5) return 1.0;
  vec4 s = uShadowM * vec4(P + N * 0.25, 1.0); vec3 c = s.xyz / s.w * 0.5 + 0.5;
  if (c.x < 0.0 || c.y < 0.0 || c.x > 1.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  float sum = 0.0; vec2 px = vec2(1.0 / 2048.0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) sum += step(c.z - 0.0008, texture2D(uShadow, c.xy + vec2(float(i), float(j)) * px * 1.2).r);
  return sum / 9.0;
}
float litOf(float h, float order){
  float t = uHouseT[int(h + 0.5)];
  return t < 0.0 ? 0.0 : smoothstep(order * 0.45, order * 0.45 + 0.35, t);
}
void main(){
  vec3 V = normalize(cameraPosition - vWPos);
  vec3 N = normalize(vWNor); if (dot(N, V) < 0.0) N = -N;
  vec3 P = vWPos; float id = vM.x;
  vec3 alb = vC.rgb; float ao = vC.a; float rough = 0.85, spec = 0.04;
  vec3 emis = vec3(0.0);
  float sv = shadowAt(P, normalize(vWNor));
  if (id < 0.5) {
    // 地面: 草・畑のむら
    float n = wf3(vec3(P.xz * 0.08, 0.0)), n2 = wn3(vec3(P.xz * 0.9, 1.0));
    alb *= 0.82 + 0.3 * n + 0.08 * n2;
  } else if (id < 1.5) {
    // 漆喰の壁: むらと下のよごれ
    alb *= 0.90 + 0.14 * wn3(P * 1.7) ;
    float hi = vM.y;
    float tl = uHouseT[int(hi + 0.5)];
    float glow = tl < 0.0 ? 0.0 : smoothstep(0.0, 1.0, tl) * (0.30 + 0.70 * uNight);
    emis += alb * vec3(1.0, 0.55, 0.22) * glow * 0.10;
    emis += vec3(1.0, 0.75, 0.40) * (tl < 0.0 ? 0.0 : exp(-tl * 1.6) * smoothstep(0.0, 0.15, tl)) * 0.35;   // 灯った瞬間のふわっとした光
  } else if (id < 2.5) {
    // 瓦: 段の縞
    float st = fract(vM.z * 4.5);
    alb *= 0.78 + 0.30 * smoothstep(0.0, 0.25, st) * (0.9 + 0.2 * wh3(floor(vec3(P.xz * 2.0, vM.z * 4.5))));
    ao *= 0.75 + 0.25 * smoothstep(0.0, 0.3, st);
    spec = 0.12; rough = 0.5;
  } else if (id < 3.5) {
    // 窓ガラス
    float lit = litOf(vM.y, vM.z);
    float fl = 0.88 + 0.12 * sin(uTime * (2.0 + 3.0 * vM.w) + vM.w * 40.0) * sin(uTime * 1.3 + vM.w * 17.0);
    vec3 R = reflect(-V, N);
    vec3 refl = skyColor(normalize(vec3(R.x, abs(R.y) + 0.02, R.z)), 0.0, 0.0) * 0.35;
    alb = vec3(0.05, 0.05, 0.07);
    vec3 warm = mix(vec3(1.0, 0.62, 0.26), vec3(1.0, 0.78, 0.45), vM.w);
    emis += refl * (1.0 - lit) + warm * lit * fl * (2.2 + 2.6 * uNight);
    spec = 0.6; rough = 0.15;
  } else if (id < 4.5) {
    // 木の葉
    alb *= 0.75 + 0.4 * wn3(P * 1.3);
    emis += alb * uSunCol * 0.06 * wsat(-dot(N, uSunDir));
  } else if (id < 5.5) {
    // 街灯の火
    float on = smoothstep(vM.y, vM.y + 0.03, uLampChain);
    alb = vec3(0.1);
    emis += vec3(1.0, 0.70, 0.35) * on * (3.0 + 2.0 * uNight) * (0.92 + 0.08 * sin(uTime * 7.0 + vM.z * 30.0));
  } else if (id < 6.5) {
    // 川: 空の映りこみ
    vec3 Nw = normalize(vec3((wn3(vec3(P.xz * 0.6, uTime * 0.3)) - 0.5) * 0.08, 1.0, (wn3(vec3(P.xz * 0.6 + 7.0, uTime * 0.3)) - 0.5) * 0.08));
    vec3 R = reflect(-V, Nw);
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(Nw, V), 0.0), 5.0);
    vec3 refl = skyColor(normalize(vec3(R.x, max(R.y, 0.01), R.z)), 1.0, 1.0);
    vec3 col = vec3(0.02, 0.04, 0.05) * (ambientIrr(vec3(0,1,0)) * 2.0) + refl * mix(0.25, 1.0, fres);
    col += vec3(0.9, 0.55, 0.25) * uTownGlow * 0.05;
    gl_FragColor = vec4(aerial(col, P), 1.0);
    return;
  } else if (id < 7.5) {
    // 木の幹・扉・木組み
    alb *= 0.85 + 0.25 * wn3(P * 3.0);
  } else {
    // 城の石
    alb *= 0.86 + 0.2 * wn3(P * 0.9);
  }
  vec3 col = wShade(P, N, V, alb, rough, spec, ao, sv) + emis;
  // 灯った家の近くの地面と壁をあたためる（夜ほど）
  gl_FragColor = vec4(aerial(col, P), 1.0);
}`;
const VERT = /* glsl */`
attribute vec4 aC; attribute vec4 aM;
varying vec3 vWPos; varying vec3 vWNor; varying vec4 vC; varying vec4 vM;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWPos = w.xyz; vWNor = mat3(modelMatrix) * normal; vC = aC; vM = aM;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// ---- 家を 1 軒組み立てる（ローカル: 原点=正面の地面の中心、+Z=正面（塔の方）、+X=通りに沿う）
const WALLS = [[0.93, 0.86, 0.74], [0.95, 0.80, 0.74], [0.94, 0.90, 0.72], [0.88, 0.84, 0.80], [0.96, 0.88, 0.80], [0.86, 0.78, 0.66]];
const ROOFS = [[0.62, 0.26, 0.16], [0.70, 0.34, 0.20], [0.36, 0.38, 0.50], [0.55, 0.22, 0.20], [0.66, 0.40, 0.24], [0.30, 0.42, 0.52]];
function buildHouse(B, hi, ox, oy, oz, yaw, r, windowsOut) {
  const w = 5.0 + r() * 3.5, dp = 4.6 + r() * 2.6, floors = r() < 0.55 ? 2 : (r() < 0.6 ? 1 : 3), fh = 2.7;
  const hw = floors * fh + 0.5, pitch = (32 + r() * 14) * DEG, over = 0.35;
  const rh = Math.tan(pitch) * (dp / 2 + over);
  const wallC = WALLS[Math.floor(r() * WALLS.length)], roofC = ROOFS[Math.floor(r() * ROOFS.length)];
  const q = QY(yaw), M = new THREE.Matrix4().compose(new THREE.Vector3(ox, oy, oz), q, new THREE.Vector3(1, 1, 1));
  const at = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(M);
  const add = (g, lx, ly, lz, c, m, rq = null, sx = 1, sy = 1, sz = 1) => {
    const lm = new THREE.Matrix4().compose(new THREE.Vector3(lx, ly, lz), rq || new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
    B.add(g, M.clone().multiply(lm), c, m);
  };
  const wc = [...wallC, 1];
  // 壁（地面の下へ少しのばす）＋妻壁の三角
  add(new THREE.BoxGeometry(w, hw + 3, dp), 0, (hw - 3) / 2, -dp / 2, wc, [1, hi, 0, 0]);
  const tri = new THREE.Shape(); tri.moveTo(-dp / 2, 0); tri.lineTo(dp / 2, 0); tri.lineTo(0, Math.tan(pitch) * dp / 2); tri.lineTo(-dp / 2, 0);
  const gab = new THREE.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false });
  add(gab, -w / 2, hw, -dp / 2, wc, [1, hi, 0, 0], QY(Math.PI / 2));
  // 屋根（2 枚の板）
  const slab = Math.hypot(dp / 2 + over, rh);
  for (const s of [1, -1]) {
    const g = new THREE.BoxGeometry(w + over * 2, 0.22, slab);
    // 瓦の縞のための座標: aM.z = 斜面に沿った距離
    const pos = g.attributes.position; const zz = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) zz[i] = pos.getZ(i) + slab / 2;
    const rq = QX(s * pitch);
    const cy = hw - Math.tan(pitch) * over + rh / 2 + 0.08, cz = -dp / 2 + s * (dp / 2 + over) / 2;
    const base = B.n;
    add(g, 0, cy, cz, [...roofC, 1], [2, hi, 0, 0], rq);
    for (let i = 0; i < pos.count; i++) B.m[(base + i) * 4 + 2] = s > 0 ? slab - zz[i] : zz[i];
  }
  // 煙突
  if (r() < 0.7) add(new THREE.BoxGeometry(0.6, 1.6, 0.6), (r() - 0.5) * w * 0.6, hw + rh * 0.6, -dp / 2 - dp * 0.18, [0.62, 0.42, 0.34, 1], [8, 0, 0, 0]);
  // 窓（正面と妻側）
  let order = 0;
  const win = (lx, ly, lz, ry, ww, wh) => {
    const rq = QY(ry);
    add(new THREE.BoxGeometry(ww + 0.22, wh + 0.22, 0.16), lx, ly, lz, [0.40, 0.28, 0.20, 1], [7, 0, 0, 0], rq);     // 枠
    add(new THREE.BoxGeometry(ww, wh, 0.12), lx, ly, lz, [1, 1, 1, 1], [3, hi, order, r()], rq);
    if (r() < 0.5) add(new THREE.BoxGeometry(ww + 0.3, 0.12, 0.35), lx, ly - wh / 2 - 0.08, lz, [0.75, 0.72, 0.66, 1], [8, 0, 0, 0], rq);   // 窓台
    const p = at(lx, ly, lz); windowsOut.push({ house: hi, order, pos: p });
    order++;
  };
  const cols = Math.max(2, Math.round(w / 2.2));
  for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) {
    const x = -w / 2 + w * (c + 0.5) / cols;
    if (f === 0 && c === Math.floor(cols / 2)) {
      // 扉
      add(new THREE.BoxGeometry(1.0, 1.9, 0.14), x, 0.95, 0.0, [0.42, 0.26, 0.16, 1], [7, 0, 0, 0]);
      continue;
    }
    win(x, f * fh + 1.55, 0.0, 0, 0.75, 1.05);
  }
  if (r() < 0.6) win(-w / 2, hw + 0.9, -dp / 2, -Math.PI / 2, 0.6, 0.8);
  if (r() < 0.5) win(w / 2, (floors - 1) * fh + 1.55, -dp / 2, Math.PI / 2, 0.7, 0.95);
  // 丸い塔をもつ家
  if (r() < 0.18) {
    const tr = 1.3 + r() * 0.5, th = hw + 2.5 + r() * 2, tx = (r() < 0.5 ? -1 : 1) * (w / 2 + tr * 0.6);
    add(new THREE.CylinderGeometry(tr, tr, th + 3, 18), tx, (th - 3) / 2, -tr * 0.9, wc, [1, hi, 0, 0]);
    add(new THREE.ConeGeometry(tr * 1.25, tr * 2.6, 18), tx, th + tr * 1.3, -tr * 0.9, [...roofC, 1], [2, hi, 0, 0]);
    win(tx, th - 1.4, -tr * 0.9 + tr, 0, 0.55, 0.85);
  }
  return { w, dp, hw, rh, windows: order };
}

export function buildKingdom() {
  const group = new THREE.Group();
  const B = new Builder();
  let sd = 7;
  const r = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };

  // ---- 地形
  {
    const ND = 150, NW = 120;
    const grid = (d0, d1, w0, w1, nd, nw) => B.grid(nw, nd, (u, v) => {
      const d = d0 + (d1 - d0) * Math.pow(v, 1.6), w = (w0 + (w1 - w0) * u) * (0.35 + 0.65 * d / d1);
      const [x, z] = toXZ(d, w); return [x, terrainH(x, z), z];
    }, (u, v, p) => {
      const [d, w] = toDW(p[0], p[2]);
      const rw = riverW(d);
      // 畑のつぎはぎ（川の右）と草地（町の丘）
      const field = Math.floor((d + 1000) / 26) * 7 + Math.floor((w + 1000) / 34);
      const right = sst(rw + 8, rw + 22, w);
      let c = [0.38, 0.44, 0.18];
      if (right > 0.5) { const k = hash(field); c = k < 0.3 ? [0.62, 0.52, 0.22] : k < 0.6 ? [0.40, 0.50, 0.18] : k < 0.8 ? [0.52, 0.48, 0.20] : [0.34, 0.40, 0.16]; }
      const bank = Math.exp(-(((w - rw) / 9) ** 2));
      c = c.map((x, i) => x + ([0.45, 0.40, 0.30][i] - x) * bank * 0.6);
      return [...c, 1];
    }, [0, 0, 0, 0], false);
    grid(22, 900, -900, 900, ND, NW);
  }
  // ---- 川（水面）
  {
    B.grid(4, 160, (u, v) => {
      const d = 30 + 600 * Math.pow(v, 1.5), w = riverW(d) + (u - 0.5) * (8 + d * 0.02);
      const [x, z] = toXZ(d, w); return [x, G - 1.0, z];
    }, [0.1, 0.1, 0.1, 1], [6, 0, 0, 0]);
  }
  // ---- 家並み（丘をのぼる段）
  const houses = [], windows = [];
  const rows = [78, 94, 111, 129, 148, 168, 190, 214, 240];
  let hi = 0;
  for (const d0 of rows) {
    let w = -0.26 * d0 - 6 + r() * 6;
    const wEnd = Math.min(0.24 * d0 + 8, riverW(d0) - 9);
    while (w < wEnd && hi < 62) {
      const d = d0 + (r() - 0.5) * 4;
      const [x, z] = toXZ(d, w);
      const y = terrainH(x, z) - 0.2;
      // 塔の方を向く（少しずつずらす）
      const yaw = Math.atan2(-x, -z) + Math.PI + (r() - 0.5) * 0.35;
      const yawFace = Math.atan2(0.45 - x, 0.6 - z) + (r() - 0.5) * 0.3;
      const info = buildHouse(B, hi, x, y, z, yawFace, r, windows);
      houses.push({ i: hi, pos: new THREE.Vector3(x, y + info.hw * 0.6, z), top: new THREE.Vector3(x, y + info.hw + info.rh, z), d, w, nWin: info.windows, t: -1, lit: false });
      hi++;
      w += info.w + 2.5 + r() * 5 + (r() < 0.15 ? 8 : 0);
    }
  }
  // ---- 城（丘の上）。家の番号 63
  const castle = { i: 63, pos: null, top: null, nWin: 0 };
  {
    const [cx, cz] = toXZ(330, -34); const cy = terrainH(cx, cz) - 0.5;
    const yaw = Math.atan2(0.45 - cx, 0.6 - cz);
    const q = QY(yaw), M = new THREE.Matrix4().compose(new THREE.Vector3(cx, cy, cz), q, new THREE.Vector3(1, 1, 1));
    const add = (g, lx, ly, lz, c, m, rq = null) => B.add(g, M.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(lx, ly, lz), rq || new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))), c, m);
    const stoneC = [0.86, 0.80, 0.74, 1], roofC = [0.36, 0.40, 0.58, 1];
    add(new THREE.BoxGeometry(26, 14, 16), 0, 7 - 2, -8, stoneC, [8, 0, 0, 0]);   // 本丸
    add(new THREE.BoxGeometry(50, 7, 30), 0, 3.5 - 2, -10, [0.80, 0.74, 0.68, 1], [8, 0, 0, 0]);   // 城壁
    const towers = [[-14, 0, 5, 24], [14, 0, 5, 24], [-24, -22, 4, 17], [24, -22, 4, 17], [-24, 4, 3.6, 14], [24, 4, 3.6, 14], [0, -8, 6.5, 32], [-6, -14, 3, 27]];
    let ord = 0;
    for (const [tx, tz, tr, th] of towers) {
      add(new THREE.CylinderGeometry(tr, tr * 1.05, th + 2, 22), tx, th / 2 - 1, tz, stoneC, [8, 0, 0, 0]);
      add(new THREE.ConeGeometry(tr * 1.25, tr * 3.0, 22), tx, th + tr * 1.5, tz, roofC, [2, 63, 0, 0]);
      for (let k = 0; k < 3; k++) {
        const wy = th - 3 - k * 4.5; if (wy < 6) break;
        add(new THREE.BoxGeometry(0.9, 1.6, 0.3), tx, wy, tz + tr, [1, 1, 1, 1], [3, 63, ord++, r()]);
      }
    }
    for (let k = 0; k < 6; k++) for (let f = 0; f < 2; f++) add(new THREE.BoxGeometry(1.2, 2.0, 0.3), -10 + k * 4, 6 + f * 4.2, 0.05, [1, 1, 1, 1], [3, 63, ord++, r()]);
    castle.pos = new THREE.Vector3(cx, cy + 12, cz); castle.top = new THREE.Vector3(cx, cy + 40, cz); castle.nWin = ord;
  }
  // ---- 街灯（段の通りにそって。塔の足もとから町へ、鎖の順番 = 近い順）
  const lamps = [];
  {
    const pts = [];
    // 塔の足もとから谷の橋をわたり、段をジグザグにのぼる道
    for (let k = 0; k < rows.length; k++) {
      const d = rows[k] + 7;
      const wa = -0.24 * d, wb = Math.min(0.18 * d, riverW(d) - 12);
      const n = 4 + Math.floor(d / 40);
      for (let j = 0; j < n; j++) { const u = (j + 0.5) / n; pts.push([d, k % 2 ? wb + (wa - wb) * u : wa + (wb - wa) * u]); }
    }
    pts.forEach(([d, w], j) => {
      const [x, z] = toXZ(d, w); const y = terrainH(x, z);
      B.add(new THREE.CylinderGeometry(0.08, 0.12, 3.2, 5), TRS(x, y + 1.6, z), [0.12, 0.10, 0.10, 1], [7, 0, 0, 0]);
      const s = j / (pts.length - 1);
      B.add(new THREE.SphereGeometry(0.32, 10, 7), TRS(x, y + 3.35, z), [1, 1, 1, 1], [5, s * 0.98, r(), 0]);
      lamps.push({ pos: new THREE.Vector3(x, y + 3.35, z), s });
    });
  }
  // ---- 木（丘・川辺・野原）
  {
    const can = new THREE.IcosahedronGeometry(1, 2), trunk = new THREE.CylinderGeometry(0.18, 0.26, 1, 5);
    const place = (x, z, kind) => {
      const y = terrainH(x, z);
      const hgt = kind ? 7 + r() * 4 : 4 + r() * 3, rad = kind ? 1.4 + r() * 0.5 : 2.0 + r() * 1.4;
      B.add(trunk.clone(), TRS(x, y + hgt * 0.25, z, 1, hgt * 0.5, 1), [0.30, 0.22, 0.16, 1], [7, 0, 0, 0]);
      const g = can.clone(); const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const k = 1 + 0.18 * Math.sin(p.getX(i) * 5 + x) * Math.sin(p.getY(i) * 4 + z); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
      g.computeVertexNormals();
      const green = kind ? [0.16, 0.26, 0.12] : [0.24 + r() * 0.08, 0.34 + r() * 0.06, 0.13];
      B.add(g, TRS(x, y + hgt * (kind ? 0.55 : 0.62), z, rad, kind ? hgt * 0.48 : rad * 0.85, rad), [...green, 0.9], [4, 0, 0, 0]);
    };
    for (let i = 0; i < 260; i++) {
      const d = 40 + Math.pow(r(), 0.8) * 360, rw = riverW(d);
      let w = (r() - 0.45) * d * 1.1;
      const near = houses.some((h) => Math.abs(h.d - d) < 6 && Math.abs(h.w - w) < 6);
      if (near || Math.abs(w - rw) < 6) continue;
      const [x, z] = toXZ(d, w);
      place(x, z, r() < 0.3);
    }
    can.dispose(); trunk.dispose();
  }
  // ---- 遠い山（地平の上の青いかげ）
  {
    B.grid(260, 3, (u, v) => {
      const a = MAIN_YAW + (u - 0.5) * 200 * DEG, R = 1300 - v * 200;
      const hh = 40 + 70 * fbm(u * 9, 1) + 55 * Math.max(0, Math.sin(u * 13 + 1.3)) ** 2;
      const y = v < 0.34 ? G - 20 : v < 0.67 ? G + hh * 0.75 : G + hh;
      return [Math.sin(a) * R, y, -Math.cos(a) * R];
    }, [0.42, 0.44, 0.52, 1], [0, 0, 0, 0], false);
  }
  const geo = B.geometry();
  const mat = new THREE.ShaderMaterial({
    uniforms: worldUniforms({
      uHouseT: { value: new Array(64).fill(-1) }, uLampChain: { value: 0 },
      uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 },
    }),
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
  group.add(mesh);

  // ---- 夕日の影（太陽から見た深度）
  const shadow = (() => {
    const rt = new THREE.WebGLRenderTarget(2048, 2048, { depthBuffer: true });
    rt.depthTexture = new THREE.DepthTexture(2048, 2048); rt.depthTexture.type = THREE.UnsignedIntType;
    const cam = new THREE.OrthographicCamera(-230, 230, 150, -150, 1, 2400);
    const sc = new THREE.Scene();
    const dmat = new THREE.ShaderMaterial({ vertexShader: 'void main(){ gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }', side: THREE.DoubleSide });
    const proxy = new THREE.Mesh(geo, dmat); proxy.frustumCulled = false; sc.add(proxy);
    const [tx, tz] = toXZ(150, 0); const target = new THREE.Vector3(tx, G + 6, tz);
    const M = new THREE.Matrix4();
    mat.uniforms.uShadow.value = rt.depthTexture;
    let lastDir = new THREE.Vector3();
    return {
      render(renderer, force) {
        const sd = U.uSunDir.value;
        if (!force && lastDir.distanceToSquared(sd) < 1e-6) return;
        lastDir.copy(sd);
        cam.position.copy(target).addScaledVector(sd, 1200); cam.up.set(0, 1, 0); cam.lookAt(target);
        cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        mat.uniforms.uShadowM.value.copy(M);
        const prev = renderer.getRenderTarget();
        renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(true, true, false);
        renderer.render(sc, cam);
        renderer.setRenderTarget(prev);
        mat.uniforms.uShadowOn.value = 1;
      },
    };
  })();
  return { group, mat, houses, windows, castle, lamps, shadow };
}

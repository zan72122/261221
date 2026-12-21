// 環境：夕暮れ直後の空・月・遠くの丘の街・家並みの輪・広場の石畳・ランプ
// すべて立体メッシュ（板ポリ・ビルボードなし）。色は HDR リニアで出力する。
import * as THREE from '../lib/three.module.js';
import { GLSL_NOISE } from './util.js';

export const KEY_DIR = new THREE.Vector3(0.45, 0.62, 0.64).normalize();   // 暖色キーライト（光源へ向かう方向）
export const MOON_DIR = new THREE.Vector3(-0.5, 0.42, -0.75).normalize(); // 月（寒色リム）

const g3 = (v) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;
const DEG = Math.PI / 180;
const FOG_D = 0.005;
const N_LAMP = 14;

// ---------- 地形（JS 側でも高さを引けるようにする） ----------
const fr = (x) => x - Math.floor(x);
const h2 = (ix, iz) => fr(Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123);
function vn(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = h2(ix, iz), b = h2(ix + 1, iz), c = h2(ix, iz + 1), d = h2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
const fbm2 = (x, z) => vn(x, z) * 0.55 + vn(x * 2.1 + 5.3, z * 2.1 - 2.2) * 0.3 + vn(x * 4.3 - 1.7, z * 4.3 + 8.1) * 0.15;
const sst = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
export function terrainH(x, z) {
  const r = Math.hypot(x, z);
  if (r < 28) return 0;
  const back = 0.5 - 0.5 * z / r;                       // -Z 側で 1
  const f = 0.4 + 0.6 * sst(0.1, 0.9, back);
  const h0 = r < 200 ? 0.14 * Math.max(0, r - 30) : 23.8 + (1 - Math.exp(-(r - 200) / 60)) * 7;
  const amp = 0.15 * Math.min(r - 28, 190) * sst(28, 75, r);
  const hills = (fbm2(x / 44 + 3.1, z / 44 - 1.7) - 0.44) * amp + (fbm2(x / 15 + 9.2, z / 15 + 4.4) - 0.5) * amp * 0.22;
  return Math.max(0, (h0 + hills) * f) * sst(28, 40, r);
}

function rnd(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- 共有 GLSL ----------
const COMMON = /* glsl */`
uniform float uTime; uniform float uLightS; uniform vec3 uFogCol;
const vec3 KEY = ${g3(KEY_DIR)};
const vec3 MOON = ${g3(MOON_DIR)};
${GLSL_NOISE}
vec3 skyCol(vec3 d){
  vec2 gl = normalize(KEY.xz);
  float g = dot(normalize(d.xz + 1e-5), gl) * .5 + .5;
  g = g * g * (3. - 2. * g);
  vec3 zen = vec3(.018, .024, .10);
  vec3 mid = vec3(.085, .07, .25);
  vec3 low = mix(vec3(.27, .13, .32), vec3(.56, .24, .34), g);
  vec3 hor = mix(vec3(.62, .30, .36), vec3(1.25, .66, .40), g);
  float t = clamp(d.y, 0., 1.);
  vec3 c = mix(hor, low, smoothstep(0., .16, t));
  c = mix(c, mid, smoothstep(.09, .42, t));
  c = mix(c, zen, smoothstep(.3, .9, t));
  c += vec3(1.1, .5, .22) * pow(max(dot(d, normalize(vec3(gl.x, -.04, gl.y))), 0.), 14.) * .55;
  return c;
}
vec3 duskLight(vec3 n){
  float up = n.y * .5 + .5;
  vec3 amb = mix(vec3(.050, .040, .066), vec3(.105, .115, .27), up);
  return amb + vec3(1., .60, .40) * max(dot(n, KEY), 0.) * .21 + vec3(.34, .45, .95) * max(dot(n, MOON), 0.) * .17;
}
float fogAmt(vec3 wp){ vec3 v = wp - cameraPosition; return 1. - exp(-${(FOG_D * FOG_D).toExponential(4)} * dot(v, v)); }
vec3 fogTint(vec3 wp){
  vec3 v = wp - cameraPosition;
  return mix(uFogCol * 1.5, skyCol(normalize(vec3(v.x, 0., v.z) + vec3(0., .035 * length(v.xz), 0.))) * .5, .55);
}
vec3 applyFog(vec3 c, vec3 wp){ return mix(c, fogTint(wp), fogAmt(wp)); }
// 灯りは霞の向こうでも沈みにくい
vec3 applyFogE(vec3 c, vec3 e, vec3 wp){ float f = fogAmt(wp); return mix(c, fogTint(wp), f) + e * (1. - f * .55); }
`;

// ---------- ジオメトリの連結 ----------
function merge(list) {
  // list: [{geo, color:[r,g,b], part}]
  let n = 0;
  const gs = list.map(o => { const g = o.geo.index ? o.geo.toNonIndexed() : o.geo; n += g.attributes.position.count; return g; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), part = new Float32Array(n);
  let k = 0;
  gs.forEach((g, i) => {
    const c = list[i].color || [1, 1, 1], p = list[i].part || 0;
    pos.set(g.attributes.position.array, k * 3); nor.set(g.attributes.normal.array, k * 3);
    for (let j = 0; j < g.attributes.position.count; j++) { col.set(c, (k + j) * 3); part[k + j] = p; }
    k += g.attributes.position.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  return out;
}
const T = (geo, x, y, z) => { geo.translate(x, y, z); return geo; };

export function createEnvironment(G) {
  const uTime = G.uTime || { value: 0 };
  const uLight = { value: 0.25 };
  const uLightS = { value: 0.25 };
  const fogCol = new THREE.Color(0x2a2450);
  const shared = { uTime, uLightS, uFogCol: { value: fogCol } };
  const group = new THREE.Group();
  group.name = 'environment';
  const R = rnd(20261221);
  const gauss = () => (R() + R() + R() - 1.5) * 1.15;

  // ---------- ランプ ----------
  const lamps = [];
  for (let k = 0; k < 9; k++) {
    const th = (k + 0.5) * 40 * DEG;
    lamps.push({ x: 10.6 * Math.sin(th), y: 2.3, z: 10.6 * Math.cos(th), r: 1.0, g: 0.66, b: 0.36, intensity: 5.0, low: false, radius: 0.2 });
  }
  for (let k = 0; k < 5; k++) {
    const th = k * 72 * DEG;
    lamps.push({ x: 5.5 * Math.sin(th), y: 0.26, z: 5.5 * Math.cos(th), r: 1.0, g: 0.70, b: 0.44, intensity: 0.5, low: true, radius: 0.15 });
  }
  const uLampPos = { value: lamps.map(l => new THREE.Vector3(l.x, l.y, l.z)) };
  const uLampCol = { value: lamps.map(l => new THREE.Vector3(l.r, l.g, l.b).multiplyScalar(l.intensity)) };

  // ---------- 空 ----------
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: { ...shared },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`
    varying vec3 vDir;
    ${COMMON}
    void main(){
      vec3 d = normalize(vDir);
      vec3 c = skyCol(d);
      // 地平線近くのたなびく雲
      float az = atan(d.x, d.z);
      float cl = fbm(vec2(az * 2.6 + 1.3, d.y * 15.)) * .62 + fbm(vec2(az * 6.1, d.y * 33. + 4.)) * .38;
      float band = smoothstep(.03, .10, d.y) * smoothstep(.42, .14, d.y);
      float cm = smoothstep(.5, .7, cl) * band;
      float g = dot(normalize(d.xz + 1e-5), normalize(KEY.xz)) * .5 + .5;
      vec3 cc = mix(vec3(.15, .085, .22), vec3(1.0, .42, .34), g * g) * smoothstep(.5, .05, d.y);
      cc += vec3(.5, .2, .22) * smoothstep(.3, .06, d.y) * .5;
      c = mix(c, cc, cm * .75);
      // 星
      vec3 p = d * 105.; vec3 ip = floor(p); float st = 0.;
      float pw = length(fwidth(p));
      for (int i = 0; i < 2; i++) for (int j = 0; j < 2; j++) for (int k = 0; k < 2; k++) {
        vec3 cid = ip + vec3(float(i), float(j), float(k)) - step(fract(p), vec3(.5));
        float h = hash31(cid);
        if (h > .89) {
          vec3 sp = cid + .25 + .5 * vec3(hash31(cid + 11.3), hash31(cid + 27.1), hash31(cid + 43.7));
          float dd = length(p - sp);
          float rad = max(.05, pw * .9);
          float b = smoothstep(rad, rad * .25, dd) * (.05 * .05) / (rad * rad);
          float mag = pow((h - .89) / .11, 2.4);
          float tw = .7 + .3 * sin(uTime * (1.6 + 4.2 * hash31(cid + 5.)) + h * 93.);
          st += b * (.5 + 4.2 * mag) * tw;
        }
      }
      st *= smoothstep(.03, .2, d.y) * (1. - cm);
      c += st * mix(vec3(.9, .95, 1.25), vec3(1.25, 1.05, .85), hash31(ip)) * 2.2;
      gl_FragColor = vec4(c, 1.);
    }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -20;
  group.add(sky);

  // 月（球メッシュ）と、やわらかい光の球殻
  {
    const mp = MOON_DIR.clone().multiplyScalar(640);
    const moon = new THREE.Mesh(new THREE.SphereGeometry(24, 32, 20), new THREE.ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: 'varying vec3 vN; varying vec3 vL; varying vec3 vW; void main(){ vL = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vN; varying vec3 vL; varying vec3 vW; ${COMMON}
        void main(){ vec3 n = normalize(vN); vec3 v = normalize(cameraPosition - vW);
          float cr = vnoise3(vL * .16) * .6 + vnoise3(vL * .45 + 7.) * .4;
          float limb = pow(max(dot(n, v), 0.), .45);
          vec3 c = mix(vec3(1.5, 1.6, 2.05), vec3(2.5, 2.45, 2.5), smoothstep(.35, .7, cr)) * (.55 + .45 * limb);
          gl_FragColor = vec4(c, 1.); }`,
    }));
    moon.position.copy(mp); group.add(moon);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(62, 24, 16), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying vec3 vN; varying vec3 vW; void main(){ float f = max(dot(normalize(vN), normalize(cameraPosition - vW)), 0.); gl_FragColor = vec4(vec3(.32, .4, .7) * pow(f, 3.2) * .5, 1.); }',
    }));
    halo.position.copy(mp); halo.renderOrder = -15; group.add(halo);
  }

  // ---------- 山並み（斜面のある立体の稜線を2列） ----------
  {
    const pos = [], idx = [], kk = [];
    const SEG = 200;
    const ridge = (th, k) => {
      const back = 0.5 - 0.5 * Math.cos(th);              // th=π が -Z
      const f = 0.5 + 0.5 * sst(0.1, 0.9, back);
      const tri = (x) => 1 - Math.abs(fr(x) - 0.5) * 2;
      const u = th / (Math.PI * 2);
      const a = tri(u * (k ? 13 : 15) + k * 0.37 + 0.2) * 0.5 + tri(u * (k ? 31 : 37) + k * 1.7) * 0.3 + tri(u * 83 + k) * 0.14 + vn(Math.cos(th) * 5 + k * 9, Math.sin(th) * 5 + k) * 0.12;
      return (k === 0 ? 15 + 25 * a : 28 + 42 * a) * f;
    };
    for (let k = 0; k < 2; k++) {
      const r0 = k === 0 ? 292 : 352, base = pos.length / 3;
      for (let i = 0; i <= SEG; i++) {
        const th = i / SEG * Math.PI * 2, s = Math.sin(th), c = Math.cos(th);
        const h = ridge(th, k), rr = r0 + (vn(Math.cos(th) * 1.5 + k * 4, Math.sin(th) * 1.5 + 3.3) - 0.5) * 22;
        pos.push((rr - 46) * s, -14, (rr - 46) * c, rr * s, h, rr * c, (rr + 40) * s, -14, (rr + 40) * c);
        kk.push(k, k, k);
      }
      for (let i = 0; i < SEG; i++) {
        const a = base + i * 3, b = a + 3;
        idx.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(kk), 1));
    geo.setIndex(idx); geo.computeVertexNormals();
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: 'attribute float aK; varying float vK; varying vec3 vN; varying vec3 vW; void main(){ vK = aK; vN = normal; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying float vK; varying vec3 vN; varying vec3 vW; ${COMMON}
        void main(){ vec3 n = normalize(vN);
          vec3 hz = skyCol(normalize(vec3(vW.x, 0., vW.z) + vec3(0., .05 * length(vW.xz), 0.)));
          vec3 c = hz * mix(.20, .40, vK) + mix(vec3(.022, .018, .055), vec3(.03, .028, .08), vK);
          c *= .82 + .36 * max(dot(n, KEY), 0.) + .2 * smoothstep(0., 60., vW.y);
          gl_FragColor = vec4(c, 1.); }`,
    });
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = -10; group.add(m);
  }

  // ---------- 地面（広場の石畳＋街の地面＋丘） ----------
  {
    const radii = [0, 3, 6, 9, 12, 12.6, 15, 18, 21, 24, 26, 28];
    while (radii[radii.length - 1] < 372) radii.push(radii[radii.length - 1] * 1.075 + 0.6);
    const SEG = 160, pos = [], nor = [], idx = [];
    for (let j = 0; j < radii.length; j++) for (let i = 0; i <= SEG; i++) {
      const th = i / SEG * Math.PI * 2, x = radii[j] * Math.sin(th), z = radii[j] * Math.cos(th);
      const y = terrainH(x, z), e = Math.max(0.6, radii[j] * 0.02);
      pos.push(x, y, z);
      const nx = terrainH(x - e, z) - terrainH(x + e, z), nz = terrainH(x, z - e) - terrainH(x, z + e);
      const l = Math.hypot(nx, 2 * e, nz); nor.push(nx / l, 2 * e / l, nz / l);
    }
    for (let j = 0; j < radii.length - 1; j++) for (let i = 0; i < SEG; i++) {
      const a = j * (SEG + 1) + i, b = a + 1, c = a + SEG + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared, uLampPos, uLampCol },
      vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN = normal; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */`
        varying vec3 vN; varying vec3 vW;
        uniform vec3 uLampPos[${N_LAMP}]; uniform vec3 uLampCol[${N_LAMP}];
        ${COMMON}
        vec3 bumpN(vec3 N, vec3 wp, float h, float s){
          vec3 dpx = dFdx(wp), dpy = dFdy(wp); float hx = dFdx(h), hy = dFdy(h);
          vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1);
          vec3 gg = sign(det) * (hx * r1 + hy * r2);
          return normalize(abs(det) * N - s * gg);
        }
        // 同心円に並ぶ石。返り値: x=目地からの距離, y=石ごとの乱数, z=輪の番号
        vec3 stones(vec2 p, float rw, float sw){
          float r = length(p), th = atan(p.x, p.y);
          float k = floor(r / rw), frr = fract(r / rw);
          float circ = 6.2832 * (k + .5) * rw;
          float cnt = max(5., floor(circ / sw));
          float u = (th / 6.2832 + .5) * cnt + hash11(k * 3.7 + 1.) * 9.;
          float fu = fract(u);
          vec2 size = vec2(circ / cnt, rw);
          vec2 e = (vec2(.5) - abs(vec2(fu, frr) - .5)) * size;
          return vec3(min(e.x, e.y), hash21(vec2(floor(u), k)), k);
        }
        float streetD(vec2 p){
          float d = 1e3;
          for (int i = 0; i < 3; i++) { float a = float(i) * 2.0944; vec2 dir = vec2(sin(a), cos(a)); float along = dot(p, dir); if (along > 0.) d = min(d, abs(p.x * dir.y - p.y * dir.x)); }
          return d;
        }
        void main(){
          vec3 N = normalize(vN); vec2 p = vW.xz; float r = length(p);
          float px = length(fwidth(p));                       // 1ピクセルあたりのワールド長
          vec3 alb = vec3(0.); vec3 n = N; float gloss = 0.;
          float plaza = smoothstep(12.25, 12.05, r);
          float town = smoothstep(30., 26., r);
          float st = smoothstep(2.9, 2.4, streetD(p)) * smoothstep(64., 40., r);
          if (r < 31.) {
            // 広場：同心円の石畳。5本に1本、濃い帯が入る
            vec3 s = stones(p, .62, .74);
            float detail = smoothstep(.22, .03, px);
            float joint = mix(.86, smoothstep(.012, .06, s.x), detail);
            float bump = mix(.8, smoothstep(0., .15, s.x), detail);
            float ring = mod(s.z, 5.);
            vec3 a = mix(vec3(.40, .33, .33), vec3(.56, .47, .43), s.y);
            a = mix(a, vec3(.30, .25, .32) * (.8 + .4 * s.y), step(3.5, ring));
            a = mix(a, vec3(.62, .5, .44), smoothstep(.7, .9, vnoise(p * .55 + 4.)) * .35);
            a *= .5 + .5 * joint;
            a *= .86 + .28 * vnoise(p * 3.1);
            // 外周の街の地面と道
            vec3 s2 = stones(p + 31.7, .9, 1.25);
            float d2 = smoothstep(.3, .05, px);
            float j2 = mix(.88, smoothstep(.015, .08, s2.x), d2);
            vec3 pav = mix(vec3(.17, .15, .19), vec3(.27, .23, .25), s2.y) * (.55 + .45 * j2);
            vec3 road = mix(vec3(.30, .25, .25), vec3(.42, .35, .32), s2.y) * (.5 + .5 * j2);
            alb = mix(mix(pav, road, st), a, plaza);
            float bb = mix(mix(.8, smoothstep(0., .2, s2.x), d2), bump, plaza);
            n = bumpN(N, vW, bb, .055 * smoothstep(.25, .02, px));
            gloss = mix(.25, .5, plaza);
          }
          if (r > 25.) {
            // 草地と丘の畑
            float f1 = fbm(p * .045 + 2.), f2 = vnoise(p * .6);
            vec3 gr = mix(vec3(.045, .085, .085), vec3(.10, .15, .10), f1);
            gr = mix(gr, vec3(.12, .085, .13), smoothstep(.55, .75, fbm(p * .021 - 7.)));
            gr *= .8 + .4 * f2;
            vec2 fc = floor(p / 13. + vec2(vnoise(p * .03) * 1.5)); float fh = hash21(fc);
            gr = mix(gr, mix(vec3(.14, .13, .07), vec3(.06, .11, .13), fh), step(.55, fh) * smoothstep(60., 90., r) * .7);
            gr = mix(gr, vec3(.20, .17, .17) * (.8 + .4 * f2), st);
            alb = r < 31. ? mix(alb, gr, 1. - town) : gr;
          }
          vec3 col = alb * duskLight(n);
          // ランプの光だまり
          if (r < 34.) {
            vec3 V = normalize(cameraPosition - vW);
            float lI = mix(.62, 1., uLightS);
            vec3 acc = vec3(0.);
            for (int i = 0; i < ${N_LAMP}; i++) {
              vec3 L = uLampPos[i] - vW; float dd = dot(L, L); vec3 l = L * inversesqrt(dd);
              float ndl = max(dot(n, l), 0.);
              float fl = .94 + .06 * sin(uTime * (5.3 + float(i) * .71) + float(i) * 2.4);
              float sp = pow(max(dot(reflect(-l, n), V), 0.), 26.) * gloss;
              acc += uLampCol[i] * fl * (ndl + sp) / (dd + .45);
            }
            col += alb * acc * lI * 1.25;
          }
          gl_FragColor = vec4(applyFog(col, vW), 1.);
        }`,
    });
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = -5; group.add(m);
  }

  // ---------- 家（箱＋三角屋根＋煙突、InstancedMesh） ----------
  const houseList = [];   // {x,y,z,ry,sx,sy,sz,k}
  const placed = [];      // 重なりよけ {x,z,rad}
  const free = (x, z, rad) => { for (const p of placed) { const dx = p.x - x, dz = p.z - z, rr = p.rad + rad; if (dx * dx + dz * dz < rr * rr) return false; } return true; };
  const villages = [];
  {
    const RH = 0.5, E = 0.56;
    const pos = [], nor = [], part = [];
    const quad = (a, b, c, d, n, p) => { for (const v of [a, b, c, a, c, d]) { pos.push(...v); nor.push(...n); part.push(p); } };
    const Y0 = -0.6;
    quad([-.5, Y0, .5], [.5, Y0, .5], [.5, 1, .5], [-.5, 1, .5], [0, 0, 1], 0);
    quad([.5, Y0, -.5], [-.5, Y0, -.5], [-.5, 1, -.5], [.5, 1, -.5], [0, 0, -1], 0);
    quad([.5, Y0, .5], [.5, Y0, -.5], [.5, 1, -.5], [.5, 1, .5], [1, 0, 0], 0);
    quad([-.5, Y0, -.5], [-.5, Y0, .5], [-.5, 1, .5], [-.5, 1, -.5], [-1, 0, 0], 0);
    const sl = Math.hypot(RH + 0.04, E), ny = E / sl, nz = (RH + 0.04) / sl;
    quad([-E, .96, E], [E, .96, E], [E, 1 + RH, 0], [-E, 1 + RH, 0], [0, ny, nz], 1);
    quad([E, .96, -E], [-E, .96, -E], [-E, 1 + RH, 0], [E, 1 + RH, 0], [0, ny, -nz], 1);
    for (const sx of [1, -1]) {
      const a = [sx * .5, 1, sx * .5], b = [sx * .5, 1, -sx * .5], c = [sx * .5, 1 + RH * 0.93, 0];
      for (const v of [a, b, c]) { pos.push(...v); nor.push(sx, 0, 0); part.push(2); }
    }
    // 煙突
    const cx0 = .16, cx1 = .29, cz0 = .14, cz1 = .27, cy0 = 1.12, cy1 = 1.5;
    quad([cx0, cy0, cz1], [cx1, cy0, cz1], [cx1, cy1, cz1], [cx0, cy1, cz1], [0, 0, 1], 3);
    quad([cx1, cy0, cz0], [cx0, cy0, cz0], [cx0, cy1, cz0], [cx1, cy1, cz0], [0, 0, -1], 3);
    quad([cx1, cy0, cz1], [cx1, cy0, cz0], [cx1, cy1, cz0], [cx1, cy1, cz1], [1, 0, 0], 3);
    quad([cx0, cy0, cz0], [cx0, cy0, cz1], [cx0, cy1, cz1], [cx0, cy1, cz0], [-1, 0, 0], 3);
    quad([cx0, cy1, cz1], [cx1, cy1, cz1], [cx1, cy1, cz0], [cx0, cy1, cz0], [0, 1, 0], 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    geo.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(part), 1));

    const add = (x, z, ry, sx, sy, sz, k = 1) => {
      houseList.push({ x, y: terrainH(x, z), z, ry, sx, sy, sz, k, seed: R(), hue: R(), roof: R() });
      placed.push({ x, z, rad: Math.max(sx, sz) * 0.6 });
    };
    const frontAng = (th) => Math.abs(Math.atan2(Math.sin(th), Math.cos(th)));
    // 広場を囲む輪（+Z 正面の扇形は大通りとして空ける。道は 0°, ±120°）
    const rows = [[14.6, 23], [18.6, 28], [22.7, 33]];
    rows.forEach(([rr, n], ri) => {
      for (let i = 0; i < n; i++) {
        const th = (i + (ri % 2) * 0.5 + (R() - 0.5) * 0.25) / n * Math.PI * 2;
        if (frontAng(th) < (34 - ri * 3) * DEG) continue;
        if (Math.min(frontAng(th - 2.0944), frontAng(th + 2.0944)) * rr < 3.3) continue;
        const r2 = rr + (R() - 0.5) * 1.1;
        const arc = Math.PI * 2 * rr / n;
        add(r2 * Math.sin(th), r2 * Math.cos(th), th + Math.PI + (R() - 0.5) * 0.16, arc * (0.7 + R() * 0.17), 2.0 + R() * 1.5 + ri * 0.25, 2.3 + R() * 0.8);
      }
    });
    // 輪の外にひろがる街
    for (let i = 0, n = 0; i < 700 && n < 96; i++) {
      const th = R() * Math.PI * 2, rr = 27.5 + Math.pow(R(), 0.8) * 33;
      const back = 0.5 - 0.5 * Math.cos(th);
      if (R() > 0.4 + 0.6 * back) continue;
      if (frontAng(th) < 20 * DEG && rr < 46) continue;
      if ([0, 2.0944, -2.0944].some(a => Math.cos(th - a) > 0 && Math.abs(Math.sin(th - a)) * rr < 4.4)) continue;
      const s = 1 + (rr - 27) / 110;
      const sx = (2.5 + R() * 1.4) * s, sz = (2.3 + R() * 1.0) * s;
      const x = rr * Math.sin(th), z = rr * Math.cos(th);
      if (!free(x, z, Math.max(sx, sz) * 0.6 + 0.25)) continue;
      add(x, z, th + Math.PI + (R() - 0.5) * 0.9, sx, (2.0 + R() * 1.8) * s, sz, s); n++;
    }
    // 丘の上の集落（-Z 側に厚く。姫の真うしろには必ず並べる）
    for (const [az, rr] of [[-10, 72], [9, 92], [-3, 116], [12, 140], [-12, 160], [2, 182], [-7, 206], [13, 212], [5, 64]]) villages.push({ th: Math.PI + az * DEG, r: rr });
    for (let i = 0; i < 400 && villages.length < 36; i++) {
      const th = R() * Math.PI * 2, back = 0.5 - 0.5 * Math.cos(th);
      if (R() > 0.1 + 0.9 * Math.pow(back, 1.5)) continue;
      const rr = 64 + Math.pow(R(), 0.8) * 150;
      const x = rr * Math.sin(th), z = rr * Math.cos(th);
      if (villages.some(v => Math.hypot(v.r * Math.sin(v.th) - x, v.r * Math.cos(v.th) - z) < 24)) continue;
      villages.push({ th, r: rr });
    }
    for (const v of villages) {
      v.x = v.r * Math.sin(v.th); v.z = v.r * Math.cos(v.th);
      v.sig = 6 + v.r * 0.03 + R() * 4;
      const s = 1.0 + (v.r - 60) / 240;
      const want = Math.round(11 + R() * 11);
      for (let i = 0, n = 0; i < want * 6 && n < want; i++) {
        const x = v.x + gauss() * v.sig * 1.25, z = v.z + gauss() * v.sig;
        const th = Math.atan2(x, z);
        const tower = n === 0 && R() < 0.4;
        const sx = tower ? (2.3 + R() * 0.5) * s : (2.5 + R() * 1.5) * s, sz = tower ? sx * 1.1 : (2.3 + R() * 1.0) * s;
        if (!free(x, z, Math.max(sx, sz) * 0.6 + 0.3)) continue;
        add(x, z, th + Math.PI + (tower ? Math.PI / 2 : 0) + (R() - 0.5) * 0.9, sx, tower ? (4.4 + R() * 2.2) * s : (2.0 + R() * 1.9) * s, sz, tower ? -s : s); n++;
      }
    }
    // ぽつんと建つ家
    for (let i = 0, n = 0; i < 500 && n < 60; i++) {
      const th = R() * Math.PI * 2, back = 0.5 - 0.5 * Math.cos(th);
      if (R() > 0.2 + 0.8 * back) continue;
      const rr = 62 + R() * 160, x = rr * Math.sin(th), z = rr * Math.cos(th), s = 1.0 + (rr - 60) / 240;
      if (!free(x, z, 4 * s)) continue;
      add(x, z, th + Math.PI + (R() - 0.5) * 1.2, (2.6 + R() * 1.4) * s, (2.0 + R() * 1.4) * s, (2.4 + R()) * s, s); n++;
    }

    const n = houseList.length;
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: /* glsl */`
        attribute float aPart; attribute vec4 aSeed;
        flat varying vec4 vSeed; flat varying vec3 vS;
        varying vec3 vL; varying vec3 vLN; varying vec3 vN; varying vec3 vW; varying float vPart;
        void main(){
          vec3 s = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vec3 lp = position;
          if (aSeed.w < 0. && aPart > 2.5) lp = vec3(0., 1.1, 0.);       // 塔には煙突をつけない
          vec4 w = modelMatrix * instanceMatrix * vec4(lp, 1.);
          vN = normalize(mat3(instanceMatrix) * (normal / (s * s)));
          vL = lp; vLN = normal; vW = w.xyz; vS = s; vSeed = aSeed; vPart = aPart;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */`
        flat varying vec4 vSeed; flat varying vec3 vS;
        varying vec3 vL; varying vec3 vLN; varying vec3 vN; varying vec3 vW; varying float vPart;
        ${COMMON}
        vec3 pal(float h){
          vec3 a = vec3(.80, .72, .60), b = vec3(.84, .60, .60), c = vec3(.58, .66, .80), d = vec3(.84, .78, .52), e = vec3(.70, .60, .80);
          return h < .28 ? a : h < .48 ? b : h < .64 ? c : h < .84 ? d : e;
        }
        vec3 roofPal(float h){
          vec3 a = vec3(.13, .14, .27), b = vec3(.28, .12, .20), c = vec3(.10, .21, .25), d = vec3(.36, .17, .12);
          return h < .34 ? a : h < .56 ? b : h < .76 ? c : d;
        }
        void main(){
          vec3 n = normalize(vN);
          float k = abs(vSeed.w);
          float sd = floor(vSeed.x * 4096.);
          vec3 alb; vec3 emis = vec3(0.);
          if (vPart < .5) {
            bool fz = abs(vLN.z) > .5;
            float W = fz ? vS.x : vS.z;
            float U = ((fz ? vL.x : vL.z) + .5) * W;
            float V = vL.y * vS.y;
            float face = fz ? (vLN.z > 0. ? 0. : 1.) : (vLN.x > 0. ? 2. : 3.);
            float nx = max(1., floor(W / (1.5 * k) + .3)), ny = max(1., floor(vS.y / (1.55 * k) + .25));
            vec2 sz = vec2(W / nx, vS.y / ny);
            vec2 cell = vec2(U, V) / sz; vec2 id = floor(cell);
            vec2 p = (fract(cell) - vec2(.5, .55)) * sz;
            vec2 hw = min(vec2(.27, .37) * k, sz * .3);
            float aa = max(length(fwidth(vec2(U, V))), 1e-4);
            float h = hash21(id * 7.31 + vec2(face * 17.3 + sd * .37, sd * .11));
            float h3 = hash21(id * 3.17 + vec2(face * 5.1 + sd * .23, sd * .71));
            float lit = smoothstep(h * .9 + .03, h * .9 + .1, uLightS) * step(.035, h3);
            alb = pal(vSeed.y) * (.86 + .2 * vnoise(vec2(U, V) * 1.7 + sd * .13));
            alb *= mix(.62, 1., smoothstep(.28 * k, .42 * k, V));                 // 石の腰壁
            vec3 wc = mix(vec3(1., .56, .20), vec3(1., .80, .48), h3) * (2.3 + 2.8 * hash21(id + sd * .019));
            wc = mix(wc, vec3(1., .5, .52) * 3.0, step(.9, h3));
            wc *= 1. + .05 * sin(uTime * (1.4 + 3. * h3) + h * 40.);
            float far = smoothstep(.02 * k, .12 * k, aa);
            bool isDoor = face < .5 && id.y == 0. && id.x == floor(nx * .5) && vSeed.w > 0.;
            if (isDoor) {
              // 玄関：上が丸い扉と、明かりとりの小窓
              float dw = .3 * k, dTop = 1.1 * k - sz.y * .55 - dw;
              vec2 q = vec2(p.x, p.y - dTop);
              float dd = q.y < 0. ? abs(q.x) - dw : length(q) - dw;
              float a2 = min(aa, dw * .6), thin = 1. - .85 * smoothstep(.5, 1.5, aa / dw);
              float door = smoothstep(a2, -a2, dd) * thin;
              float fan = smoothstep(a2, -a2, max(length(q) - dw * .7, .05 * k - q.y)) * thin;
              float hd = hash11(sd * .77 + 3.);
              float dl = smoothstep(hd * .7, hd * .7 + .1, uLightS);
              vec3 wood = mix(vec3(.08, .15, .19), vec3(.25, .08, .07), step(.5, hash11(sd * .31)));
              wood *= .8 + .2 * smoothstep(.0, .03 * k, abs(abs(q.x) - dw * .5) );
              alb = mix(alb, wood, door) * (1. - fan);
              emis = mix(vec3(.035, .045, .10), vec3(1., .72, .36) * 3.2, dl) * fan;
              emis += vec3(1., .7, .4) * exp(-max(dd, 0.) * max(dd, 0.) * 10. / (k * k)) * dl * (1. - door) * .05;
            } else {
              vec2 dq = abs(p) - hw; float dist = max(dq.x, dq.y);
              float hm = min(hw.x, hw.y), a1 = min(aa, hm);
              float win = mix(smoothstep(a1, -a1, dist), 4. * hw.x * hw.y / (sz.x * sz.y), smoothstep(.7, 1.8, aa / hm)) * step(0., V);
              float mull = mix(smoothstep(.02 * k, .045 * k, min(abs(p.x), abs(p.y - hw.y * .12))), .85, far);
              float inner = mix(.7 + .3 * smoothstep(-hw.y, hw.y * .6, -p.y), .85, far);
              vec3 wcol = mix(vec3(.035, .045, .10), wc * mull * inner, lit);
              float glow = exp(-max(dist, 0.) * max(dist, 0.) * 14. / (k * k)) * lit * (1. - win);
              // 窓わく
              float frame = smoothstep(aa, -aa, dist - .055 * k) * (1. - win) * step(0., V) * (1. - far);
              alb = mix(alb, pal(vSeed.y) * .5 + .12, frame);
              emis = wcol * win + wc * glow * .04;
              alb *= 1. - win;
            }
          } else if (vPart < 1.5) {
            float rr = vL.y * 9. * vS.y / (2.4 * k);
            float aa = fwidth(rr);
            alb = roofPal(vSeed.z) * mix(.9, .72 + .36 * smoothstep(.0, .25, fract(rr)), smoothstep(.6, .15, aa));
            alb *= .85 + .3 * vnoise(vL.xz * vS.xz * 2.2 + sd * .07);
          } else if (vPart < 2.5) {
            alb = pal(vSeed.y) * .92;
            vec2 p = vec2(vL.z * vS.z, (vL.y - 1.17) * vS.y);
            float rad = .22 * k;
            float aa = max(length(fwidth(p)), 1e-4);
            float a3 = min(aa, rad * .7);
            float win = smoothstep(a3, -a3, length(p) - rad) * step(1.6 * k, vS.z) * (1. - .85 * smoothstep(.5, 1.5, aa / rad));
            float h = hash11(sd * .177 + vLN.x * 3.);
            float lit = smoothstep(h * .9 + .03, h * .9 + .1, uLightS);
            emis = mix(vec3(.035, .045, .10), vec3(1., .66, .3) * 3.2, lit) * win; alb *= 1. - win;
          } else {
            alb = vec3(.30, .22, .22);
          }
          vec3 col = alb * duskLight(n);
          // 広場のランプからの暖かい回り込み
          vec3 toC = normalize(vec3(-vW.x, 2.5 - vW.y, -vW.z));
          float pr = length(vW.xz);
          col += alb * vec3(1., .6, .32) * max(dot(n, toC), 0.) * mix(.5, 1., uLightS) * .8 / (1. + (pr - 10.5) * (pr - 10.5) * .06);
          gl_FragColor = vec4(applyFogE(col, emis, vW), 1.);
        }`,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    const seeds = new Float32Array(n * 4), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    houseList.forEach((h, i) => {
      q.setFromAxisAngle(up, h.ry);
      M.compose(new THREE.Vector3(h.x, h.y, h.z), q, new THREE.Vector3(h.sx, h.sy, h.sz));
      mesh.setMatrixAt(i, M);
      seeds.set([h.seed, h.hue, h.roof, h.k], i * 4);
    });
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    mesh.frustumCulled = false; group.add(mesh);
  }

  // ---------- 遠くの街灯（細い柱の上の発光する小さな球） ----------
  {
    const list = [];
    const put = (x, z) => {
      const rr = Math.hypot(x, z);
      if (rr < 26.5 || !free(x, z, 0.5)) return;
      const s = 0.105 + rr * 0.001;
      list.push({ x, y: terrainH(x, z) + 2.0 + rr * 0.009, z, s });
    };
    for (const v of villages) { const n = 10 + Math.floor(R() * 7); for (let i = 0; i < n; i++) put(v.x + gauss() * v.sig * 1.5, v.z + gauss() * v.sig * 1.2); }
    for (let i = 0; i < 70; i++) { const th = R() * Math.PI * 2, rr = 27 + R() * 34; if (Math.abs(Math.atan2(Math.sin(th), Math.cos(th))) < 22 * DEG && rr < 46) continue; put(rr * Math.sin(th), rr * Math.cos(th)); }
    // 道ぞいに点々と
    for (const a of [0, 2.0944, -2.0944]) for (let d = 30; d < 64; d += 6.5) for (const side of [-1, 1]) put(Math.sin(a) * d + Math.cos(a) * 3.3 * side, Math.cos(a) * d - Math.sin(a) * 3.3 * side);
    for (let i = 0; i < 90; i++) { const th = Math.PI + (R() - 0.5) * 2.6, rr = 62 + R() * 160; put(rr * Math.sin(th), rr * Math.cos(th)); }

    const ball = new THREE.IcosahedronGeometry(1, 0);
    const pole = new THREE.CylinderGeometry(0.16, 0.16, 21, 4, 1, true); pole.translate(0, -11.1, 0);
    const geo = merge([{ geo: ball }, { geo: pole }]);
    const seeds = new Float32Array(list.length * 2);
    const mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: /* glsl */`
        attribute vec2 aSeed; uniform float uLightS; uniform float uTime; varying float vI; varying float vH; varying vec3 vW; varying float vPole;
        void main(){
          float lit = smoothstep(aSeed.x * .6, aSeed.x * .6 + .1, uLightS);
          vPole = step(position.y, -.55);
          vec4 w = modelMatrix * instanceMatrix * vec4(position * mix(mix(.62, 1., lit), 1., vPole), 1.);
          vI = lit * (1. + .1 * sin(uTime * (2. + 5. * aSeed.y) + aSeed.x * 60.)); vH = aSeed.y; vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `varying float vI; varying float vH; varying vec3 vW; varying float vPole; ${COMMON}
        void main(){ vec3 e = mix(vec3(1., .58, .24), vec3(1., .82, .55), vH) * 5.0 * vI * (1. - vPole);
          vec3 c = mix(vec3(.06, .065, .11), vec3(.022, .02, .035), vPole);
          gl_FragColor = vec4(applyFogE(c, e, vW), 1.); }`,
    }), list.length);
    const M = new THREE.Matrix4();
    list.forEach((d, i) => { M.makeScale(d.s, d.s, d.s).setPosition(d.x, d.y, d.z); mesh.setMatrixAt(i, M); seeds.set([R(), R()], i * 2); });
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 2));
    mesh.frustumCulled = false; group.add(mesh);
  }

  // ---------- 木（円錐を重ねた木と、丸い木） ----------
  {
    const FOL = [0.05, 0.12, 0.10], TRK = [0.11, 0.07, 0.06];
    const cone = merge([
      { geo: T(new THREE.CylinderGeometry(0.1, 0.14, 0.7, 6, 1, true), 0, 0.35, 0), color: TRK },
      { geo: T(new THREE.ConeGeometry(0.95, 1.5, 7), 0, 1.3, 0), color: FOL },
      { geo: T(new THREE.ConeGeometry(0.74, 1.3, 7), 0, 2.1, 0), color: FOL },
      { geo: T(new THREE.ConeGeometry(0.5, 1.1, 7), 0, 2.85, 0), color: FOL },
    ]);
    const round = merge([
      { geo: T(new THREE.CylinderGeometry(0.11, 0.16, 1.0, 6, 1, true), 0, 0.5, 0), color: TRK },
      { geo: T(new THREE.IcosahedronGeometry(1.0, 1), 0, 1.75, 0), color: FOL },
      { geo: T(new THREE.IcosahedronGeometry(0.68, 1), 0.55, 2.35, 0.2), color: FOL },
      { geo: T(new THREE.IcosahedronGeometry(0.6, 1), -0.5, 2.2, -0.3), color: FOL },
    ]);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: /* glsl */`
        attribute vec3 aCol; varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vY;
        void main(){ vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vN = normalize(mat3(instanceMatrix) * normal); vC = aCol; vW = w.xyz; vY = position.y;
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vY; ${COMMON}
        void main(){ vec3 n = normalize(vN); vec3 a = vC * (.75 + .5 * vnoise3(vW * 1.3)) * mix(.6, 1.15, smoothstep(.6, 3., vY));
          vec3 col = a * duskLight(n);
          float pr = length(vW.xz); vec3 toC = normalize(vec3(-vW.x, 2.5 - vW.y, -vW.z));
          col += a * vec3(1., .6, .32) * max(dot(n, toC), 0.) * mix(.5, 1., uLightS) * .8 / (1. + (pr - 10.5) * (pr - 10.5) * .06);
          gl_FragColor = vec4(applyFog(col, vW), 1.); }`,
    });
    const place = (geo, count, pick) => {
      const list = [];
      for (let i = 0; i < 5000 && list.length < count; i++) { const p = pick(); if (p) { list.push(p); placed.push({ x: p.x, z: p.z, rad: 0.7 * p.s }); } }
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      list.forEach((p, i) => { q.setFromAxisAngle(up, R() * 6.28); M.compose(new THREE.Vector3(p.x, terrainH(p.x, p.z) - 0.05, p.z), q, new THREE.Vector3(p.s, p.s * (0.9 + R() * 0.35), p.s)); mesh.setMatrixAt(i, M); });
      mesh.frustumCulled = false; group.add(mesh);
    };
    const pick = (rmin, rmax, smin, smax) => () => {
      const th = R() * Math.PI * 2, rr = rmin + R() * (rmax - rmin), x = rr * Math.sin(th), z = rr * Math.cos(th);
      if (rr < 30 && Math.abs(Math.atan2(Math.sin(th), Math.cos(th))) < 50 * DEG) return null;
      if (rr < 62 && [0, 2.0944, -2.0944].some(a => Math.cos(th - a) > 0 && Math.abs(Math.sin(th - a)) * rr < 3.6)) return null;
      const back = 0.5 - 0.5 * Math.cos(th);
      if (rr > 60 && R() > 0.25 + 0.75 * back) return null;
      const s = (smin + R() * (smax - smin)) * (1 + Math.max(0, rr - 40) / 190);
      if (!free(x, z, 0.75 * s)) return null;
      return { x, z, s };
    };
    place(cone, 40, pick(13.2, 27, 0.8, 1.35));
    place(round, 24, pick(13.4, 27, 0.75, 1.2));
    place(cone, 110, pick(28, 205, 1.0, 1.8));
  }

  // ---------- 広場の小物：縁石・ランプ柱・足元ランタン・ベンチ（1メッシュに焼く） ----------
  {
    const STONE = [0.46, 0.39, 0.38], IRON = [0.05, 0.045, 0.06], BRASS = [0.42, 0.3, 0.14];
    const parts = [];
    // 縁石（低い段）
    const prof = [[12.0, 0], [12.0, 0.16], [12.08, 0.2], [12.5, 0.2], [12.58, 0.16], [12.58, 0]].map(p => new THREE.Vector2(p[0], p[1]));
    parts.push({ geo: new THREE.LatheGeometry(prof, 120), color: STONE, part: 1 });
    for (const l of lamps) {
      if (!l.low) {
        parts.push({ geo: T(new THREE.CylinderGeometry(0.15, 0.2, 0.22, 10), l.x, 0.11, l.z), color: IRON });
        parts.push({ geo: T(new THREE.CylinderGeometry(0.085, 0.13, 0.3, 10), l.x, 0.37, l.z), color: IRON });
        parts.push({ geo: T(new THREE.CylinderGeometry(0.038, 0.055, 1.62, 8), l.x, 1.31, l.z), color: IRON });
        parts.push({ geo: T(new THREE.SphereGeometry(0.075, 8, 6), l.x, 1.16, l.z), color: BRASS });
        parts.push({ geo: T(new THREE.CylinderGeometry(0.11, 0.045, 0.1, 10), l.x, 2.1, l.z), color: BRASS, part: 2 });
        parts.push({ geo: T(new THREE.ConeGeometry(0.2, 0.13, 10), l.x, 2.535, l.z), color: IRON, part: 2 });
        parts.push({ geo: T(new THREE.SphereGeometry(0.03, 6, 5), l.x, 2.615, l.z), color: BRASS });
      } else {
        parts.push({ geo: T(new THREE.CylinderGeometry(0.15, 0.19, 0.1, 10), l.x, 0.05, l.z), color: STONE });
        for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.5; parts.push({ geo: T(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 4), l.x + Math.cos(a) * 0.15, 0.25, l.z + Math.sin(a) * 0.15), color: IRON }); }
        parts.push({ geo: T(new THREE.ConeGeometry(0.2, 0.09, 10), l.x, 0.44, l.z), color: IRON, part: 2 });
      }
    }
    // 石のベンチ（外周、正面は空ける）
    for (let k = 1; k < 9; k++) {
      const th = k * 40 * DEG;
      const x = 11.45 * Math.sin(th), z = 11.45 * Math.cos(th);
      parts.push({ geo: new THREE.BoxGeometry(1.5, 0.1, 0.42).applyMatrix4(new THREE.Matrix4().makeRotationY(th).setPosition(x, 0.4, z)), color: STONE, part: 1 });
      for (const sx of [-0.55, 0.55]) parts.push({ geo: new THREE.BoxGeometry(0.16, 0.36, 0.36).applyMatrix4(new THREE.Matrix4().makeRotationY(th).setPosition(x + Math.cos(th) * sx, 0.18, z - Math.sin(th) * sx)), color: STONE, part: 1 });
    }
    const geo = merge(parts);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared, uLampPos, uLampCol },
      vertexShader: 'attribute vec3 aCol; attribute float aPart; varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vP; void main(){ vC = aCol; vN = normal; vW = position; vP = aPart; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */`
        varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vP;
        uniform vec3 uLampPos[${N_LAMP}]; uniform vec3 uLampCol[${N_LAMP}];
        ${COMMON}
        void main(){
          vec3 n = normalize(vN); vec3 a = vC * (.85 + .3 * vnoise3(vW * 4.));
          vec3 col = a * duskLight(n);
          vec3 acc = vec3(0.); float lI = mix(.62, 1., uLightS);
          for (int i = 0; i < ${N_LAMP}; i++) {
            vec3 L = uLampPos[i] - vW; float d2 = dot(L, L); vec3 l = L * inversesqrt(d2);
            // ランプ自身の金具は球のすぐそばで暖かく光る
            float w = vP > 1.5 ? .6 + .4 * abs(dot(n, l)) : max(dot(n, l), 0.);
            acc += uLampCol[i] * w / (d2 + (vP > 1.5 ? .05 : .45));
          }
          col += a * acc * lI * (vP > 1.5 ? .12 : 1.25);
          gl_FragColor = vec4(applyFog(col, vW), 1.);
        }`,
    });
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; group.add(m);
  }

  // ---------- ランプの発光球と光の球殻 ----------
  {
    const mk = (seg, rs, scale) => {
      const parts = [];
      lamps.forEach((l, i) => {
        const g = new THREE.SphereGeometry(l.radius * scale, seg, rs).toNonIndexed();
        const n = g.attributes.position.count, c = new Float32Array(n * 4);
        for (let j = 0; j < n; j++) c.set([l.r, l.g, l.b, i + (l.low ? 0.5 : 0)], j * 4);
        g.translate(l.x, l.y, l.z); g.setAttribute('aLamp', new THREE.BufferAttribute(c, 4));
        parts.push(g);
      });
      let n = 0; parts.forEach(g => n += g.attributes.position.count);
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), la = new Float32Array(n * 4);
      let k = 0;
      parts.forEach(g => { pos.set(g.attributes.position.array, k * 3); nor.set(g.attributes.normal.array, k * 3); la.set(g.attributes.aLamp.array, k * 4); k += g.attributes.position.count; });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('aLamp', new THREE.BufferAttribute(la, 4));
      return geo;
    };
    const vs = 'attribute vec4 aLamp; varying vec4 vLamp; varying vec3 vN; varying vec3 vW; void main(){ vLamp = aLamp; vN = normal; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }';
    const globe = new THREE.Mesh(mk(14, 10, 1), new THREE.ShaderMaterial({
      uniforms: { ...shared }, vertexShader: vs,
      fragmentShader: `varying vec4 vLamp; varying vec3 vN; varying vec3 vW; ${COMMON}
        void main(){ float id = floor(vLamp.w); float low = step(.25, fract(vLamp.w));
          float f = max(dot(normalize(vN), normalize(cameraPosition - vW)), 0.);
          float fl = .94 + .06 * sin(uTime * (5.3 + id * .71) + id * 2.4);
          float I = mix(mix(3.6, 7.2, uLightS), mix(2.8, 6., uLightS), low) * fl;
          vec3 c = mix(vLamp.rgb, vec3(1., .93, .8), pow(f, 2.5) * .7) * I * (.55 + .45 * f);
          gl_FragColor = vec4(applyFog(c, vW), 1.); }`,
    }));
    globe.frustumCulled = false; group.add(globe);
    const halo = new THREE.Mesh(mk(12, 8, 3.4), new THREE.ShaderMaterial({
      uniforms: { ...shared }, vertexShader: vs, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      fragmentShader: `varying vec4 vLamp; varying vec3 vN; varying vec3 vW; uniform float uLightS;
        void main(){ float f = max(dot(normalize(vN), normalize(cameraPosition - vW)), 0.);
          gl_FragColor = vec4(vLamp.rgb * pow(f, 3.) * mix(.28, .5, uLightS), 1.); }`,
    }));
    halo.frustumCulled = false; halo.renderOrder = 5; group.add(halo);
  }

  // ---------- 映り込み用の環境マップ ----------
  let envTexture;
  {
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.SphereGeometry(40, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { uTime: { value: 0 }, uLightS: { value: 0.5 }, uFogCol: { value: fogCol } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 vDir; ${COMMON}
        void main(){ vec3 d = normalize(vDir);
          vec3 c = skyCol(d) * 1.25;
          vec3 gnd = mix(vec3(.075, .058, .085), vec3(.16, .10, .09), smoothstep(-.1, -.7, d.y));
          c = mix(c, gnd, smoothstep(.02, -.05, d.y));
          float kw = dot(d, KEY), km = dot(d, MOON);
          c += vec3(11., 6.9, 4.0) * smoothstep(.958, .989, kw) + vec3(1.3, .66, .34) * pow(max(kw, 0.), 6.);
          c += vec3(2.6, 3.4, 5.8) * smoothstep(.980, .9945, km) + vec3(.16, .22, .42) * pow(max(km, 0.), 8.);
          gl_FragColor = vec4(c, 1.); }`,
    })));
    const pm = new THREE.PMREMGenerator(G.renderer);
    envTexture = pm.fromScene(s, 0.015).texture;
    pm.dispose();
  }

  const fog = new THREE.FogExp2(0x2a2450, FOG_D);

  let tri = 0, calls = 0;
  group.traverse(o => { if (o.isMesh) { calls++; const g = o.geometry; const c = (g.index ? g.index.count : g.attributes.position.count) / 3; tri += c * (o.isInstancedMesh ? o.count : 1); } });

  return {
    group, envTexture, fog, lamps, uLight,
    stats: { triangles: Math.round(tri), drawCalls: calls, houses: houseList.length, villages: villages.length },
    terrainH,
    update(dt, t) {
      // 灯りは急に増やされても、ふわっと追いつく
      const k = 1 - Math.exp(-Math.min(dt, 0.1) * 1.6);
      uLightS.value += (Math.min(1, Math.max(0, uLight.value)) - uLightS.value) * k;
    },
  };
}

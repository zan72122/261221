// 顔: 肌のメッシュとシェーダ、目、まつ毛、眉
import { THREE, makeMat, U } from './gl.js';
import { HP, buildHead, buildEars, lidCurves, eyeSurfZ, browCurve, surfaceXY, surfaceNormal } from './head.js';
import { rng, lerp, smooth, clamp, sat } from './util.js';

const E = HP.eye;
const f = (x) => (Number.isInteger(x) ? x + '.0' : String(x));

// まぶたの曲線（GLSL 版。head.js の lidCurves と同じ式）
export const GLSL_LIDS = /* glsl */`
float lidArch(float s, float k, float p){ return (s <= 0.0 || s >= 1.0) ? 0.0 : pow(sin(3.14159265 * pow(s, k)), p); }
void lidCurves(float s, float blink, float squint, out float up, out float lo){
  float sc = clamp(s, 0.0, 1.0);
  float line = ${f(E.yi)} + (${f(E.yo)} - (${f(E.yi)})) * sc;
  up = line + ${f(E.Hu)} * lidArch(sc, ${f(E.ku)}, ${f(E.pu)});
  lo = line - (${f(E.Hl)} - 0.0017 * squint) * lidArch(sc, ${f(E.kl)}, ${f(E.pl)});
  float closed = lo + 0.20 * (up - lo) - 0.0004 * sin(3.14159265 * sc);
  up = mix(up, closed, blink); lo = mix(lo, closed, blink);
}
`;

// 頭の骨の動き（頂点シェーダ断片）。首は2段でなめらかに曲げる
export const GLSL_HEADSKIN_PARS = /* glsl */`
uniform mat4 uHeadM, uNeckM; uniform float uBreath;
vec3 skinHead(vec3 p, float headness){
  float wN = smoothstep(-0.196, -0.130, p.y);
  float wH = max(headness, smoothstep(-0.120, -0.075, p.y - 0.25 * p.z));
  vec3 pn = (uNeckM * vec4(p, 1.0)).xyz, ph = (uHeadM * vec4(p, 1.0)).xyz;
  return mix(p, mix(pn, ph, wH), wN);
}
vec3 skinHeadN(vec3 p, vec3 n, float headness){
  float wN = smoothstep(-0.196, -0.130, p.y);
  float wH = max(headness, smoothstep(-0.120, -0.075, p.y - 0.25 * p.z));
  vec3 nn = mat3(uNeckM) * n, nh = mat3(uHeadM) * n;
  return normalize(mix(n, mix(nn, nh, wH), wN));
}
`;

export function buildFace(q = 1) {
  const h = buildHead(q);
  const ears = buildEars();
  const NE = ears.position.length / 3, NT = h.NVERT + NE;
  const cat = (a, b, n) => { const o = new Float32Array(NT * n); o.set(a); if (b) o.set(b, h.NVERT * n); return o; };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(cat(h.position, ears.position, 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(cat(h.normal, ears.normal, 3), 3));
  const pa = new Float32Array(NT * 4), pb = new Float32Array(NT * 4), pc = new Float32Array(NT);
  for (let v = 0; v < NT; v++) {
    const src = v < h.NVERT ? h.paint : ears.paint, k = v < h.NVERT ? v : v - h.NVERT;
    for (let c = 0; c < 4; c++) { pa[v * 4 + c] = src[k * 9 + c]; pb[v * 4 + c] = src[k * 9 + 4 + c]; }
    pc[v] = src[k * 9 + 8];
  }
  g.setAttribute('paintA', new THREE.BufferAttribute(pa, 4));
  g.setAttribute('paintB', new THREE.BufferAttribute(pb, 4));
  g.setAttribute('paintC', new THREE.BufferAttribute(pc, 1));
  g.setAttribute('mBlink', new THREE.BufferAttribute(cat(h.mBlink.dP, null, 3), 3));
  g.setAttribute('mBlinkN', new THREE.BufferAttribute(cat(h.mBlink.dN, null, 3), 3));
  g.setAttribute('mBlinkMid', new THREE.BufferAttribute(cat(h.mBlink.midZ, null, 1), 1));
  g.setAttribute('mSmile', new THREE.BufferAttribute(cat(h.mSmile.dP, null, 3), 3));
  g.setAttribute('mSmileN', new THREE.BufferAttribute(cat(h.mSmile.dN, null, 3), 3));
  g.setAttribute('mOpen', new THREE.BufferAttribute(cat(h.mOpen.dP, null, 3), 3));
  g.setAttribute('mOpenN', new THREE.BufferAttribute(cat(h.mOpen.dN, null, 3), 3));
  const index = new Uint32Array(h.index.length + ears.index.length);
  index.set(h.index); for (let i = 0; i < ears.index.length; i++) index[h.index.length + i] = ears.index[i] + h.NVERT;
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.1, 0), 0.6);

  // 顔の表情など、姫の各部品が共有するユニフォーム
  const FU = {
    uBlinkL: { value: 0 }, uBlinkR: { value: 0 }, uSmile: { value: 0 }, uOpen: { value: 0 },
    uHeadM: { value: new THREE.Matrix4() }, uNeckM: { value: new THREE.Matrix4() }, uBreath: { value: 0 },
    uGaze: { value: new THREE.Vector3(0, 0, 1) },
    uBrowUp: { value: 0 },
  };

  const skin = makeMat({
    name: 'skin',
    uniforms: FU,
    vertHead: /* glsl */`
      attribute vec4 paintA, paintB; attribute float paintC, mBlinkMid;
      attribute vec3 mBlink, mBlinkN, mSmile, mSmileN, mOpen, mOpenN;
      uniform float uBlinkL, uBlinkR, uSmile, uOpen;
      varying vec4 vPA, vPB; varying float vPC;
      ${GLSL_HEADSKIN_PARS}
    `,
    vert: /* glsl */`
      float bl = position.x >= 0.0 ? uBlinkL : uBlinkR;
      P += mBlink * bl + vec3(0.0, 0.0, mBlinkMid) * bl * (1.0 - bl) + mSmile * uSmile + mOpen * uOpen;
      N = normalize(N + mBlinkN * bl + mSmileN * uSmile + mOpenN * uOpen);
      vPA = paintA; vPB = paintB; vPC = paintC;
      // 呼吸（胸がわずかにふくらむ）
      float ch = smoothstep(-0.19, -0.28, position.y);
      P += N * uBreath * 0.0035 * ch * smoothstep(-0.2, 0.6, N.z);
      P.y += uBreath * 0.0018 * smoothstep(-0.15, -0.22, position.y);
      N = skinHeadN(position, N, paintB.w);
      P = skinHead(P, paintB.w);
    `,
    fragHead: /* glsl */`
      varying vec4 vPA, vPB; varying float vPC;
    `,
    frag: /* glsl */`
      float lip = vPA.x, blush = vPA.y, lidShade = vPA.z, aoP = vPA.w, liner = vPB.x, brow = vPB.y, scalp = vPB.z, pink = vPC;
      vec3 base = vec3(0.900, 0.640, 0.530);
      // 大きなむら（額はやや明るく、あごは少し赤く）
      float mott = fbm(vOP.xy * 60.0 + vOP.z * 31.0);
      base *= 0.96 + 0.08 * mott;
      vec3 alb = base;
      alb = mix(alb, vec3(0.930, 0.400, 0.390), clamp(blush, 0.0, 1.0) * 0.40);
      // そばかす（鼻〜ほおの上）
      float fmask = exp(-pow((vOP.y + 0.0180) / 0.0115, 2.0)) * smoothstep(0.052, 0.016, abs(vOP.x)) * step(0.02, vOP.z);
      vec2 fc = vOP.xy * 720.0; vec2 fi = floor(fc), ff = fract(fc);
      vec2 fo = hash22(fi) * 0.6 + 0.2; float fr = 0.10 + 0.16 * hash21(fi + 7.7);
      float frk = smoothstep(fr, fr * 0.4, length(ff - fo)) * step(0.52, hash21(fi + 3.1));
      alb = mix(alb, vec3(0.700, 0.440, 0.300), frk * fmask * 0.50);
      // まぶたの色み
      alb = mix(alb, vec3(0.820, 0.540, 0.530), lidShade * 0.22);
      // 唇
      float lipTex = 0.92 + 0.08 * vnoise(vec2(vOP.x * 900.0, vOP.y * 260.0));
      alb = mix(alb, vec3(0.860, 0.300, 0.330) * lipTex, lip);
      // 眉の下塗り・きわの線・粘膜
      alb = mix(alb, vec3(0.400, 0.250, 0.110), brow * 0.80);
      alb = mix(alb, vec3(0.820, 0.430, 0.420), pink * 0.85);
      alb = mix(alb, vec3(0.120, 0.060, 0.045), liner * 0.88);
      // 頭皮は髪の根元の色に
      alb = mix(alb, vec3(0.640, 0.400, 0.130), scalp);
      alb *= 1.0 - 0.72 * aoP;
      float nv = max(dot(N, V), 0.0);
      gSkinWarm = 0.5; gWinSoft = 1.0 - scalp;
      Surf s; s.P = vWP; s.N = N; s.V = V; s.albedo = alb;
      s.rough = mix(mix(0.56, 0.26, lip), 0.2, pink);
      s.metal = 0.0; s.wrap = vec3(0.40, 0.24, 0.16) * (1.0 - scalp); s.ao = 1.0 - 0.6 * aoP; s.specK = 0.55 + 0.9 * lip;
      col = shade(s);
      // 産毛のようなふちの明るさ
      col += alb * (uAmbTop + uAmbBot + uWinCol * 0.10) * pow(1.0 - nv, 3.5) * 0.30 * (1.0 - aoP) * (1.0 - scalp);
    `,
  });
  const mesh = new THREE.Mesh(g, skin);
  mesh.frustumCulled = false;
  mesh.name = 'bustSkin';

  // ---------- 目 ----------
  const eyeMatFor = (side) => makeMat({
    name: 'eye',
    shadow: false,
    uniforms: Object.assign({}, FU, { uSide: { value: side } }),
    vertHead: /* glsl */`
      uniform vec3 uGaze; uniform float uSide;
      varying vec3 vSd; varying vec3 vLocal; varying vec3 vLN;
    `,
    vert: /* glsl */`
      // position = 単位球上の点（本人の左目の向き）。右目は x を反転
      vec3 sd = position;
      vec3 g = normalize(vec3(uGaze.x * uSide, uGaze.y, uGaze.z));
      vec3 pl0 = sd - g * dot(sd, g);
      float rI = length(vec2(pl0.x * ${f(E.rx)}, pl0.y * ${f(E.ry)})) / ${f(E.irisR)};
      rI = dot(sd, g) > 0.0 ? rI : 9.0;
      // 角膜のふくらみ
      float bul = 0.070 * smoothstep(1.20, 0.15, rI);
      vec3 sp = sd * (1.0 + bul);
      vec3 awayDir = normalize(pl0 + 1e-5);
      float dbul = -0.070 * 6.0 * smoothstep(1.20, 0.70, rI) * smoothstep(0.15, 0.70, rI) / 0.46;
      vec3 sn = normalize(sd - awayDir * dbul * 0.9);
      vec3 loc = vec3(${f(E.rx)} * sp.x, ${f(E.ry)} * sp.y, ${f(E.rz)} * sp.z - ${f(E.rx)} * sp.x * ${f(Math.tan(E.yaw))});
      vec3 ln = normalize(vec3(sn.x / ${f(E.rx)} + sn.z * ${f(Math.tan(E.yaw))} / ${f(E.rz)}, sn.y / ${f(E.ry)}, sn.z / ${f(E.rz)}));
      loc.x *= uSide; ln.x *= uSide;
      P = loc + vec3(${f(E.cx)} * uSide, ${f(E.cy)}, ${f(E.cz)});
      N = ln;
      vSd = sd; vLocal = P; vLN = sn;
    `,
    fragHead: /* glsl */`
      uniform vec3 uGaze; uniform float uSide, uBlinkL, uBlinkR, uSmile;
      uniform mat4 modelMatrix;
      varying vec3 vSd; varying vec3 vLocal; varying vec3 vLN;
      ${GLSL_LIDS}
    `,
    frag: /* glsl */`
      // まぶたの外は描かない（眼球が顔の外へはみ出さないように）
      float s = (abs(vLocal.x) - ${f(E.xi)}) / (${f(E.xo)} - ${f(E.xi)});
      float bl = uSide > 0.0 ? uBlinkL : uBlinkR; float up, lo;
      lidCurves(s, bl, uSmile, up, lo);
      if (s < -0.01 || s > 1.012 || vLocal.y > up + 0.0007 || vLocal.y < lo - 0.0007) discard;
      vec3 sd = normalize(vSd);
      vec3 g = normalize(vec3(uGaze.x * uSide, uGaze.y, uGaze.z));
      // 視線を目の局所へ（頭の回転を戻し、左右を合わせる）
      vec3 vl = transpose(mat3(modelMatrix)) * V; vl.x *= uSide;
      vec3 sn = normalize(vLN);
      // 角膜で屈折して虹彩の面へ
      vec3 rf = refract(-vl, sn, 0.74);
      float ci = 0.905;
      float tHit = (ci * 0.955 - dot(sd, g)) / min(dot(rf, g), -0.05);
      vec3 hit = sd + rf * clamp(tHit, 0.0, 0.5);
      vec3 pl = hit - g * dot(hit, g);
      vec3 upv = normalize(vec3(0.0, 1.0, 0.0) - g * g.y); vec3 rtv = cross(upv, g);
      vec2 ip = vec2(dot(pl, rtv) * ${f(E.rx)}, dot(pl, upv) * ${f(E.ry)}) / ${f(E.irisR)};
      float rr = length(ip);
      vec3 pl0 = sd - g * dot(sd, g);
      float rS = length(vec2(dot(pl0, rtv) * ${f(E.rx)}, dot(pl0, upv) * ${f(E.ry)})) / ${f(E.irisR)};
      float inIris = smoothstep(1.03, 0.965, rS) * step(0.0, dot(sd, g));
      float th = atan(ip.y, ip.x);
      // 白目
      vec3 sclera = vec3(0.90, 0.875, 0.86);
      float edgeX = smoothstep(0.35, 0.95, abs(sd.x));
      sclera = mix(sclera, vec3(0.86, 0.66, 0.62), edgeX * 0.42);
      // 虹彩
      float pupilR = 0.37;
      float fib = vnoise(vec2(th * 14.0, rr * 3.0)) * 0.6 + vnoise(vec2(th * 41.0, rr * 7.0 + 3.0)) * 0.4;
      vec3 irisA = vec3(0.115, 0.330, 0.095);            // 外側の深い緑
      vec3 irisB = vec3(0.330, 0.640, 0.170);            // 明るい若草色
      vec3 irisC = vec3(0.720, 0.640, 0.200);            // 瞳孔まわりの金色
      float rI = clamp((rr - pupilR) / (1.0 - pupilR), 0.0, 1.0);
      vec3 iris = mix(irisC, irisB, smoothstep(0.0, 0.36, rI + (fib - 0.5) * 0.22));
      iris = mix(iris, irisA, smoothstep(0.45, 1.0, rI + (fib - 0.5) * 0.25));
      iris *= 0.72 + 0.56 * fib;
      // 下側が明るく、上はまぶたの影で暗い（光が入り込む表現）
      iris *= 0.62 + 0.80 * smoothstep(0.75, -0.85, ip.y);
      iris *= 1.0 - 0.66 * smoothstep(0.88, 1.03, rr);    // ふちの輪
      float pupil = smoothstep(pupilR, pupilR - 0.05, rr);
      iris = mix(iris, vec3(0.012, 0.010, 0.012), pupil);
      vec3 alb = mix(sclera, iris, inIris);
      // まぶたの落とす影
      float lidSh = smoothstep(up - 0.0078, up - 0.0004, vLocal.y) * 0.72 + smoothstep(lo + 0.0030, lo, vLocal.y) * 0.30;
      lidSh = max(lidSh, smoothstep(0.16, 0.0, s) * 0.45);
      lidSh = max(lidSh, smoothstep(0.86, 1.0, s) * 0.40);
      Surf sf; sf.P = vWP; sf.N = N; sf.V = V; sf.albedo = alb * (1.0 - lidSh * 0.80);
      sf.rough = 0.07; sf.metal = 0.0; sf.wrap = vec3(0.55, 0.50, 0.50); sf.ao = 1.0 - lidSh * 0.7; sf.specK = 1.1;
      // 白目は拡散の法線をなだらかに（球の法線）
      col = shade(sf);
      col += iris * inIris * (1.0 - pupil) * 0.10 * (uAmbTop + uAmbBot + uWinCol * 0.2) * 2.0;   // 虹彩が沈まないように
      // きらめき（主・副）: 視線に対して決まった位置に置く
      vec2 ipS = vec2(dot(pl0, rtv) * ${f(E.rx)}, dot(pl0, upv) * ${f(E.ry)}) / ${f(E.irisR)};
      float h1 = smoothstep(0.200, 0.135, length((ipS - vec2(-0.36 * uSide, 0.44)) * vec2(1.0, 1.15)));
      float h2 = smoothstep(0.095, 0.050, length(ipS - vec2(0.40 * uSide, -0.42)));
      vec3 hl = (min(uWinCol, vec3(2.0)) * 0.22 + uAmbTop * 1.5 + vec3(0.50)) * (h1 * 1.25 + h2 * 0.55) * (1.0 - lidSh);
      col += hl;
    `,
  });
  // 単位球の前半分（視線の方向に細かい）
  function eyeGeo() {
    const NA = 72, NR = 44, pos = [], idx = [];
    pos.push(0, 0, 1);
    for (let j = 1; j <= NR; j++) {
      const a = (j / NR) * 1.42; // 中心からの角度（rad）
      for (let i = 0; i < NA; i++) { const t = (i / NA) * Math.PI * 2; pos.push(Math.sin(a) * Math.cos(t), Math.sin(a) * Math.sin(t), Math.cos(a)); }
    }
    for (let i = 0; i < NA; i++) idx.push(0, 1 + i, 1 + ((i + 1) % NA));
    for (let j = 1; j < NR; j++) for (let i = 0; i < NA; i++) {
      const a = 1 + (j - 1) * NA + i, b = 1 + (j - 1) * NA + ((i + 1) % NA), c = a + NA, d = b + NA;
      idx.push(a, c, d, a, d, b);
    }
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g2.setAttribute('normal', new THREE.Float32BufferAttribute(pos, 3));
    g2.setIndex(idx);
    g2.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
    return g2;
  }
  const eg = eyeGeo();
  const eyeMat = eyeMatFor(1);
  const eyeL = new THREE.Mesh(eg, eyeMat);
  const eyeMatR = eyeMatFor(-1);
  eyeMatR.side = THREE.BackSide; // x 反転で面の向きが変わる
  const eyeR = new THREE.Mesh(eg, eyeMatR);
  eyeL.frustumCulled = eyeR.frustumCulled = false;

  // 頭の骨に付く部品の親（行列は princess 側で更新）
  const headGroup = new THREE.Group(); headGroup.name = 'headGroup'; headGroup.matrixAutoUpdate = false;
  headGroup.add(eyeL, eyeR);

  return { mesh, headGroup, FU, skin, data: h, eyeL, eyeR };
}

// ---------- 毛（まつ毛・眉）の細い管 ----------
// 3角断面の先細りチューブをまとめて1メッシュに。各頂点は (開いたとき, 閉じたとき) の2形状を持てる
function tubeInto(arr, pts, r0, r1, extra) {
  // pts: [[x,y,z], ...]、extra(i, n): 追加属性を書く
  const n = pts.length, base = arr.pos.length / 3;
  let px = 0, py = 1, pz = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    // 垂直な枠
    let ux = py * tz - pz * ty, uy = pz * tx - px * tz, uz = px * ty - py * tx; let ul = Math.hypot(ux, uy, uz);
    if (ul < 1e-4) { ux = 1; uy = 0; uz = 0; ul = 1; } ux /= ul; uy /= ul; uz /= ul;
    const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
    px = vx; py = vy; pz = vz;
    const t = i / (n - 1), r = lerp(r0, r1, Math.pow(t, 1.4));
    for (let k = 0; k < 3; k++) {
      const an = (k / 3) * Math.PI * 2, c = Math.cos(an), s = Math.sin(an);
      arr.pos.push(pts[i][0] + (ux * c + vx * s) * r, pts[i][1] + (uy * c + vy * s) * r, pts[i][2] + (uz * c + vz * s) * r);
      arr.nrm.push(ux * c + vx * s, uy * c + vy * s, uz * c + vz * s);
      arr.tan.push(tx, ty, tz, t);
      if (extra) extra(i, t);
    }
    if (i < n - 1) for (let k = 0; k < 3; k++) {
      const a0 = base + i * 3 + k, a1 = base + i * 3 + ((k + 1) % 3), b0 = a0 + 3, b1 = a1 + 3;
      arr.idx.push(a0, a1, b1, a0, b1, b0);
    }
  }
}

const HAIR_FRAG = (o = {}) => /* glsl */`
  // 毛の光り方（接線に沿ったハイライト）
  vec3 T = normalize(vTan.xyz);
  vec3 alb = ${o.color || 'uHairCol'} * (0.78 + 0.44 * vRnd);
  vec3 Lw = uWinDir; vec3 lc = winLight(vWP) * 3.14159;
  float tl = dot(T, Lw), tv = dot(T, V);
  float sinTL = sqrt(max(1.0 - tl * tl, 0.0)), sinTV = sqrt(max(1.0 - tv * tv, 0.0));
  float dif = mix(sinTL, max(dot(N, Lw), 0.0), 0.6);
  float sp = pow(max(tl * tv + sinTL * sinTV, 0.0), 0.0 + ${o.shine || '60.0'}) ;
  col = alb * dif * lc / 3.14159 + lc * sp * ${o.spec || '0.05'};
  for (int i = 0; i < NPL; i++) {
    vec3 d = uPLPos[i] - vWP; float d2 = dot(d, d); float r = uPLCol[i].a; float att = 1.0 / (1.0 + d2 / (r * r)); att *= att;
    vec3 L = d * inversesqrt(d2 + 1e-6);
    float tl2 = dot(T, L); float s2 = sqrt(max(1.0 - tl2 * tl2, 0.0));
    col += alb * uPLCol[i].rgb * att * mix(s2, max(dot(N, L), 0.0), 0.6);
  }
  col += alb * mix(uAmbBot, uAmbTop, N.y * 0.5 + 0.5);
`;

export function buildLashesAndBrows(face) {
  const FU = face.FU;
  const R = rng(4242);
  const arr = { pos: [], nrm: [], tan: [], idx: [], closed: [], mid: [], rnd: [] };
  const exOpen = { blinkL: 0, blinkR: 0, smile: 0, open: 0 };
  // まぶたの縁の点（blink の関数）
  function marginPoint(side, s, blink, upper) {
    const lc = lidCurves(s, blink, 0, { up: 0, lo: 0, cr: 0, line: 0 });
    const ax = E.xi + (E.xo - E.xi) * s, y = upper ? lc.up : lc.lo;
    const z = eyeSurfZ(ax, y, true) + E.lidT;
    return [ax * side, y, z];
  }
  function lashCurve(side, s, blink, upper, L, curl, splay) {
    const root = marginPoint(side, s, blink, upper);
    // まぶたの外向き（眼球の法線に近い）
    const e = 0.0006;
    const ax = Math.abs(root[0]), y = root[1];
    const zx = (eyeSurfZ(ax + e, y, true) - eyeSurfZ(ax - e, y, true)) / (2 * e), zy = (eyeSurfZ(ax, y + e, true) - eyeSurfZ(ax, y - e, true)) / (2 * e);
    let n = [-zx * side, -zy, 1]; const nl = Math.hypot(n[0], n[1], n[2]); n = n.map((v) => v / nl);
    // 縁に沿った方向
    const a = marginPoint(side, Math.max(0, s - 0.02), blink, upper), b = marginPoint(side, Math.min(1, s + 0.02), blink, upper);
    let tg = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const tl = Math.hypot(tg[0], tg[1], tg[2]) || 1; tg = tg.map((v) => v / tl);
    // 上方向（縁に垂直で面に沿う）
    let up = [n[1] * tg[2] - n[2] * tg[1], n[2] * tg[0] - n[0] * tg[2], n[0] * tg[1] - n[1] * tg[0]];
    if (up[1] < 0) up = up.map((v) => -v);
    if (!upper) up = up.map((v) => -v);
    const pts = [], NS = 7;
    // 閉じるほど下を向く
    const a0 = (upper ? lerp(-0.25, -1.15, blink) : -0.15), a1 = a0 + curl;
    for (let i = 0; i < NS; i++) {
      const t = i / (NS - 1), ang = lerp(a0, a1, t);
      const prev = pts.length ? pts[pts.length - 1] : root;
      if (!pts.length) { pts.push([root[0] + n[0] * 0.0001, root[1] + n[1] * 0.0001, root[2] + n[2] * 0.0001]); continue; }
      const step = L / (NS - 1);
      const dx = Math.cos(ang), dy = Math.sin(ang);
      pts.push([
        prev[0] + (n[0] * dx + up[0] * dy + tg[0] * splay) * step,
        prev[1] + (n[1] * dx + up[1] * dy + tg[1] * splay) * step,
        prev[2] + (n[2] * dx + up[2] * dy + tg[2] * splay) * step,
      ]);
    }
    return pts;
  }
  function addLash(side, s, upper, L, curl, splay, r0) {
    const po = lashCurve(side, s, 0, upper, L, curl, splay);
    const pm = lashCurve(side, s, 0.5, upper, L, curl, splay);
    const pc = lashCurve(side, s, 1, upper, L, curl, splay);
    const rn = R();
    tubeInto(arr, po, r0, r0 * 0.12, (i) => {
      arr.closed.push(pc[i][0] - po[i][0], pc[i][1] - po[i][1], pc[i][2] - po[i][2]);
      arr.mid.push(4 * (pm[i][0] - (po[i][0] + pc[i][0]) / 2), 4 * (pm[i][1] - (po[i][1] + pc[i][1]) / 2), 4 * (pm[i][2] - (po[i][2] + pc[i][2]) / 2));
      arr.rnd.push(rn);
    });
  }
  for (const side of [1, -1]) {
    // 上まつ毛: 目尻に向かって長く、外へ流れる
    const NUp = 66;
    for (let i = 0; i < NUp; i++) {
      const s = lerp(0.12, 0.99, (i + 0.3 * R()) / NUp);
      const L = lerp(0.0030, 0.0078, smooth(0.05, 0.88, s)) * (0.85 + 0.30 * R()) * (s > 0.95 ? 0.9 : 1);
      const splay = lerp(-0.18, 1.05, Math.pow(s, 1.6)) + R.range(-0.06, 0.06);
      addLash(side, s, true, L, 1.20 + R.range(-0.08, 0.08), splay * side, 0.00042);
    }
    // 下まつ毛: 目尻側に少し
    for (let i = 0; i < 9; i++) {
      const s = lerp(0.50, 0.95, (i + R()) / 9);
      addLash(side, s, false, 0.0017 * (0.7 + 0.6 * R()), 0.5, (0.25 + 0.5 * s) * side, 0.00011);
    }
    // まつ毛の生えぎわの帯（縁に沿った太い線）
    {
      const NB = 40, po = [], pm = [], pc = [];
      for (let i = 0; i <= NB; i++) {
        const s = lerp(0.035, 1.0, i / NB);
        const off = (b) => { const p = marginPoint(side, s, b, true); return [p[0], p[1] + 0.00022, p[2] + 0.00028]; };
        po.push(off(0)); pm.push(off(0.5)); pc.push(off(1));
      }
      tubeInto(arr, po, 0.00048, 0.00092, (i) => {
        arr.closed.push(pc[i][0] - po[i][0], pc[i][1] - po[i][1], pc[i][2] - po[i][2]);
        arr.mid.push(4 * (pm[i][0] - (po[i][0] + pc[i][0]) / 2), 4 * (pm[i][1] - (po[i][1] + pc[i][1]) / 2), 4 * (pm[i][2] - (po[i][2] + pc[i][2]) / 2));
        arr.rnd.push(0.2);
      });
    }
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(arr.pos, 3));
  lg.setAttribute('normal', new THREE.Float32BufferAttribute(arr.nrm, 3));
  lg.setAttribute('aTan', new THREE.Float32BufferAttribute(arr.tan, 4));
  lg.setAttribute('aClosed', new THREE.Float32BufferAttribute(arr.closed, 3));
  lg.setAttribute('aMid', new THREE.Float32BufferAttribute(arr.mid, 3));
  lg.setAttribute('aRnd', new THREE.Float32BufferAttribute(arr.rnd, 1));
  lg.setIndex(arr.idx);
  lg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  const lashMat = makeMat({
    name: 'lash', shadow: false, doubleSided: true,
    uniforms: FU,
    vertHead: /* glsl */`attribute vec4 aTan; attribute vec3 aClosed, aMid; attribute float aRnd; uniform float uBlinkL, uBlinkR; varying vec4 vTan; varying float vRnd;`,
    vert: /* glsl */`
      float bl = position.x >= 0.0 ? uBlinkL : uBlinkR;
      P += aClosed * bl + aMid * bl * (1.0 - bl);
      vTan = vec4(normalize(mat3(MM) * aTan.xyz), aTan.w); vRnd = aRnd;
    `,
    fragHead: /* glsl */`varying vec4 vTan; varying float vRnd;`,
    frag: HAIR_FRAG({ color: 'vec3(0.050, 0.026, 0.016)', spec: '0.02', shine: '30.0' }),
  });
  const lashes = new THREE.Mesh(lg, lashMat); lashes.frustumCulled = false;
  face.headGroup.add(lashes);

  // ---------- 眉 ----------
  const br = { pos: [], nrm: [], tan: [], idx: [], rnd: [] };
  for (const side of [1, -1]) {
    const NH = 520;
    for (let i = 0; i < NH; i++) {
      let t, ax, bc;
      do { t = R(); ax = lerp(HP.brow.x0 + 0.0008, HP.brow.x1 - 0.001, t); bc = browCurve(ax); } while (R() > bc.th / 0.0044 + 0.12);
      const v = R.range(-0.5, 0.5);
      const y = bc.y + v * bc.th * 0.92;
      const sp = surfaceXY(ax * side, y);
      const n = surfaceNormal(sp.phi, y);
      // 流れ: 内側は上向き、外へ行くほど寝て外向き、下側の毛は上へ、上側の毛は下へ寄る
      const ang = lerp(1.25, 0.05, smooth(0.0, 0.55, t)) - 0.42 * smooth(0.55, 1.0, t) - v * 0.55 * smooth(0.1, 0.5, t);
      const L = lerp(0.0066, 0.0044, t) * (0.75 + 0.5 * R());
      const pts = []; const NS = 5;
      let p = [sp.p[0] + n[0] * 0.00012, sp.p[1] + n[1] * 0.00012, sp.p[2] + n[2] * 0.00012];
      for (let k = 0; k < NS; k++) {
        pts.push(p);
        const a2 = ang - k * 0.10;
        const dirx = Math.cos(a2) * side, diry = Math.sin(a2);
        // 面に沿わせる
        const q = surfaceXY(p[0] + dirx * (L / (NS - 1)), p[1] + diry * (L / (NS - 1)));
        const lift = 0.00016 + 0.00022 * Math.sin((k / (NS - 1)) * Math.PI);
        p = [q.p[0] + n[0] * lift, q.p[1] + n[1] * lift, q.p[2] + n[2] * lift];
      }
      const rn = R();
      tubeInto(br, pts, 0.00024, 0.00005, () => { br.rnd.push(rn); });
    }
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(br.pos, 3));
  bg.setAttribute('normal', new THREE.Float32BufferAttribute(br.nrm, 3));
  bg.setAttribute('aTan', new THREE.Float32BufferAttribute(br.tan, 4));
  bg.setAttribute('aRnd', new THREE.Float32BufferAttribute(br.rnd, 1));
  bg.setIndex(br.idx);
  bg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  const browMat = makeMat({
    name: 'brow', shadow: false, doubleSided: true,
    uniforms: FU,
    vertHead: /* glsl */`attribute vec4 aTan; attribute float aRnd; uniform float uBrowUp; varying vec4 vTan; varying float vRnd;`,
    vert: /* glsl */`
      P.y += uBrowUp * 0.0030 * smoothstep(0.060, 0.012, abs(position.x));
      vTan = vec4(normalize(mat3(MM) * aTan.xyz), aTan.w); vRnd = aRnd;
    `,
    fragHead: /* glsl */`varying vec4 vTan; varying float vRnd;`,
    frag: HAIR_FRAG({ color: 'vec3(0.190, 0.100, 0.042)', spec: '0.03', shine: '40.0' }),
  });
  const brows = new THREE.Mesh(bg, browMat); brows.frustumCulled = false;
  face.headGroup.add(brows);
  return { lashes, brows };
}

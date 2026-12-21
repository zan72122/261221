// 姫の体: 胴（ボディス）、座ったスカート、そでのある腕と手
import { THREE, makeMat, stdMat } from './gl.js';
import { rng, lerp, smooth, clamp, curve, fbm2 } from './util.js';
import { GLSL_BUMP } from './room.js';

// 位置はすべて「頭の座標」（目の高さが原点、+Z が顔の前、+X が本人の左）
export const BODY = { HY: 1.03, shoulder: [0.143, -0.214, -0.014], L1: 0.250, L2: 0.218 };

const zaB = (y) => (y > -0.47 ? -0.0346 + 0.07 * (y + 0.178) : -0.0550);
const WB = curve([[-0.66, 0.166], [-0.60, 0.160], [-0.54, 0.126], [-0.47, 0.100], [-0.42, 0.108], [-0.376, 0.128], [-0.316, 0.138], [-0.276, 0.148], [-0.238, 0.156], [-0.214, 0.153]]);
const ZFB = curve([[-0.66, 0.096], [-0.60, 0.090], [-0.54, 0.070], [-0.47, 0.060], [-0.42, 0.064], [-0.376, 0.074], [-0.321, 0.080], [-0.276, 0.066], [-0.231, 0.048]]);
const ZBB = curve([[-0.66, -0.116], [-0.60, -0.110], [-0.54, -0.088], [-0.47, -0.076], [-0.42, -0.078], [-0.376, -0.084], [-0.306, -0.092], [-0.246, -0.096]]);
function torsoR(phi, y) {
  const sn = Math.abs(Math.sin(phi)), cs = Math.cos(phi), za = zaB(y);
  const w = WB(y), d = cs >= 0 ? ZFB(y) - za : za - ZBB(y), n = 2.7;
  return Math.pow(Math.pow(sn / w, n) + Math.pow(Math.abs(cs) / d, n), -1 / n);
}

function gridGeo(NU, NV, fn, closedU = true) {
  const pos = new Float32Array((NU + 1) * (NV + 1) * 3), uv = new Float32Array((NU + 1) * (NV + 1) * 2), idx = [];
  const o = [0, 0, 0];
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    fn(i / NU, j / NV, o); const k = j * (NU + 1) + i;
    pos[k * 3] = o[0]; pos[k * 3 + 1] = o[1]; pos[k * 3 + 2] = o[2]; uv[k * 2] = i / NU; uv[k * 2 + 1] = j / NV;
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1; idx.push(a, c, d, a, d, b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  if (closedU) { // つなぎ目の法線をそろえる
    const n = g.attributes.normal;
    for (let j = 0; j <= NV; j++) { const a = j * (NU + 1), b = a + NU; const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
  }
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.5, 0), 2);
  return g;
}

// サテンの布（共通）
const SATIN = /* glsl */`
  vec3 satin(vec3 base, vec3 N, vec3 V, vec3 P, float sheenK){
    // 光は shade() で。ここではふちの白っぽい照りだけ足す
    float nv = max(dot(N, V), 0.0);
    return base * (uAmbTop + uAmbBot + uWinCol * 0.05) * pow(1.0 - nv, 2.5) * sheenK;
  }`;

export function buildBody(FU) {
  const out = { meshes: [] };
  // ---------- ボディス（胸元は少し下げ、背中は高め）
  const bodiceMat = stdMat({
    name: 'bodice', doubleSided: true, uniforms: FU,
    vertHead: `uniform float uBreath;`,
    vert: /* glsl */`float ch = smoothstep(-0.46, -0.30, position.y); P += N * uBreath * 0.0035 * ch * smoothstep(-0.2, 0.6, N.z); P.y += uBreath * 0.0018 * ch;`,
    fragHead: GLSL_BUMP + SATIN,
    surf: /* glsl */`
      vec3 violet = vec3(0.40, 0.20, 0.52), rose = vec3(0.86, 0.50, 0.62), gold = vec3(0.86, 0.64, 0.26);
      float ax = abs(vOP.x);
      // 前の合わせ（明るい布）と編みひも
      float panelW = 0.030 + 0.045 * smoothstep(-0.47, -0.27, vOP.y);
      float panel = smoothstep(panelW + 0.004, panelW - 0.004, ax) * step(0.0, vOP.z);
      albedo = mix(violet, rose, panel);
      float ly = (vOP.y + 0.47) / 0.032;
      float lace = smoothstep(0.16, 0.06, abs(fract(ly + ax / panelW * 0.5 * (mod(floor(ly), 2.0) < 1.0 ? 1.0 : -1.0) * 0.0 + (vOP.x / panelW) * 0.5 * (fract(ly * 0.5) < 0.5 ? 1.0 : -1.0)) - 0.5)) * panel * step(vOP.y, -0.275);
      float edge = smoothstep(0.005, 0.0, abs(ax - panelW) - 0.0022) * step(0.0, vOP.z);
      // たてのぬい目と、織りの細かな筋
      float seam = smoothstep(0.004, 0.0, abs(ax - 0.085 - 0.02 * smoothstep(-0.47, -0.30, vOP.y)) - 0.0008);
      float weave = vnoise(vOP.xy * vec2(900.0, 260.0)) * 0.5 + vnoise(vOP.xy * vec2(240.0, 900.0)) * 0.5;
      albedo *= 0.86 + 0.22 * weave;
      albedo = mix(albedo, gold, max(edge, lace) * 0.95);
      albedo = mix(albedo, albedo * 0.6, seam);
      // えりぐりの金のふちどり
      float trim = smoothstep(0.010, 0.006, vUv.y) + smoothstep(0.985, 0.992, vUv.y) * 0.0;
      albedo = mix(albedo, gold, trim);
      metal = max(max(edge, lace), trim) * 0.75;
      rough = mix(0.42, 0.30, max(max(edge, lace), trim)); specK = 1.2; wrap = 0.18;
      N = bumpN(N, vWP, weave * 0.0004 + (edge + lace + trim) * 0.0012 - seam * 0.001, 1.0);
      emissive = satin(albedo, N, V, vWP, 0.9);
    `,
  });
  {
    const NU = 120, NV = 56;
    const g = gridGeo(NU, NV, (u, v, o) => {
      const phi = (u - 0.5) * Math.PI * 2;
      // えりぐり: 前はハート形に下がる
      const ax = Math.abs(Math.sin(phi)), front = Math.cos(phi) > 0 ? 1 : 0;
      const yTop = front ? -0.274 + 0.026 * smooth(0.0, 0.55, ax) - 0.012 * Math.exp(-(ax * ax) / 0.012) + 0.022 * smooth(0.55, 1.0, ax) : -0.236 - 0.014 * (1 - ax);
      const y = lerp(yTop, -0.615, v);
      const r = torsoR(phi, y) + 0.0042 + 0.0025 * smooth(0.0, 0.05, v) * 0 + 0.0016 * Math.exp(-v * 40);
      o[0] = r * Math.sin(phi); o[1] = y; o[2] = zaB(y) + r * Math.cos(phi);
    });
    const m = new THREE.Mesh(g, bodiceMat); m.name = 'bodice'; m.frustumCulled = false; out.meshes.push(m);
  }

  // ---------- スカート（座った形。ひざの上を通って床へ広がる）
  const K = [ // y(床から), 中心z, 横半径, 前の奥行き, 後ろの奥行き
    [0.560, -0.008, 0.104, 0.070, 0.070], [0.530, -0.004, 0.140, 0.095, 0.088], [0.497, 0.020, 0.190, 0.215, 0.118], [0.468, 0.060, 0.222, 0.330, 0.165],
    [0.440, 0.080, 0.246, 0.388, 0.262], [0.395, 0.086, 0.300, 0.402, 0.392], [0.300, 0.092, 0.342, 0.420, 0.416], [0.150, 0.100, 0.425, 0.475, 0.446], [0.035, 0.112, 0.520, 0.560, 0.486], [0.006, 0.122, 0.585, 0.640, 0.520],
  ];
  const TK = [0, 0.07, 0.15, 0.24, 0.33, 0.43, 0.58, 0.78, 0.94, 1.0];
  const cv = [0, 1, 2, 3, 4].map((c) => curve(K.map((k, i) => [TK[i], k[c]])));
  const R = rng(31);
  const folds = []; for (let i = 0; i < 7; i++) folds.push({ n: R.int(5, 17), ph: R.range(0, 6.28), a: R.range(0.4, 1) });
  const skirtAt = (u, v, o) => {
    const phi = (u - 0.5) * Math.PI * 2, t = v;
    const y = cv[0](t), c = cv[1](t), rx = cv[2](t), df = cv[3](t), db = cv[4](t);
    const sn = Math.sin(phi), cs = Math.cos(phi), d = cs >= 0 ? df : db, n = 2.35;
    let r = Math.pow(Math.pow(Math.abs(sn) / rx, n) + Math.pow(Math.abs(cs) / d, n), -1 / n);
    // ひだ: 下へいくほど深い
    let f = 0; for (const q of folds) f += q.a * Math.sin(q.n * phi + q.ph + t * 1.5 * (q.n % 3 - 1));
    const amp = 0.004 * smooth(0.05, 0.3, t) + 0.030 * smooth(0.38, 1.0, t) * (0.6 + 0.4 * smooth(0.2, -0.6, cs));
    r *= 1 + amp * f / 2.2;
    let yy = y;
    // ひざの間のくぼみ、ひざ頭のまるみ
    const lap = smooth(0.12, 0.24, t) * smooth(0.50, 0.36, t) * Math.max(0, cs);
    yy -= 0.016 * lap * Math.exp(-(sn * sn) / 0.02);
    // すそは床の上で波うつ
    yy += 0.010 * smooth(0.90, 1.0, t) * (0.5 + 0.5 * Math.sin(phi * 11 + 1.3)) * smooth(0.985, 0.93, t) ;
    o[0] = r * sn; o[1] = yy - BODY.HY; o[2] = c + r * cs;
  };
  const skirtMat = stdMat({
    name: 'skirt', doubleSided: true, uniforms: FU,
    vertHead: `varying float vT;`,
    vert: /* glsl */`
      vT = uv.y;
      // すそ近くのゆるいゆれ
      float w = smoothstep(0.45, 1.0, uv.y) * (1.0 - smoothstep(0.96, 1.0, uv.y) * 0.8);
      float ph = uv.x * 40.0;
      P.x += sin(uTime * 0.8 + ph) * 0.0045 * w; P.z += cos(uTime * 0.65 + ph * 1.3) * 0.0045 * w;
    `,
    fragHead: `varying float vT;` + GLSL_BUMP + SATIN,
    surf: /* glsl */`
      vec3 pearl = vec3(0.86, 0.76, 0.88), lilac = vec3(0.66, 0.50, 0.80), gold = vec3(0.88, 0.67, 0.28);
      float a = vUv.x * 6.2832;
      albedo = mix(pearl, lilac, smoothstep(0.0, 0.16, 0.14 - vT) * 0.6 + 0.12 * vnoise(vec2(a * 3.0, vT * 6.0)));
      // すその金の刺しゅう（うろこ模様と小さな星）
      float band = smoothstep(0.80, 0.83, vT) * smoothstep(0.985, 0.965, vT);
      float sc = abs(fract(a * 3.5) - 0.5) * 2.0; float arch = (vT - 0.83) / 0.12;
      float scal = smoothstep(0.03, 0.0, abs(arch - (1.0 - sc * sc) * 0.55 - 0.15) - 0.012);
      float dots = smoothstep(0.10, 0.04, length(vec2(fract(a * 7.0) - 0.5, (fract(vT * 22.0) - 0.5) * 1.2))) * step(0.5, hash21(floor(vec2(a * 7.0, vT * 22.0))));
      float emb = max(scal * band, max(smoothstep(0.004, 0.0, abs(vT - 0.815) - 0.003), smoothstep(0.004, 0.0, abs(vT - 0.972) - 0.004)));
      emb = max(emb, dots * smoothstep(0.30, 0.45, vT) * 0.55 * (1.0 - band));
      float weave = vnoise(vec2(a * 300.0, vT * 900.0)) * 0.5 + vnoise(vec2(a * 900.0, vT * 300.0)) * 0.5;
      albedo *= 0.90 + 0.16 * weave;
      albedo = mix(albedo, gold, emb);
      metal = emb * 0.8; rough = mix(0.40, 0.28, emb); specK = 1.3; wrap = 0.22;
      N = bumpN(N, vWP, weave * 0.0003 + emb * 0.0010, 1.0);
      emissive = satin(albedo, N, V, vWP, 1.0);
    `,
  });
  {
    const g = gridGeo(200, 84, skirtAt);
    const m = new THREE.Mesh(g, skirtMat); m.name = 'skirt'; m.frustumCulled = false; out.meshes.push(m);
    // 腰のリボン帯
    const sash = gridGeo(96, 6, (u, v, o) => { const phi = (u - 0.5) * Math.PI * 2, y = lerp(-0.452, -0.482, v); const r = torsoR(phi, y) + 0.0075 + 0.003 * Math.sin(Math.PI * v); o[0] = r * Math.sin(phi); o[1] = y; o[2] = zaB(y) + r * Math.cos(phi); });
    const sm = new THREE.Mesh(sash, stdMat({ name: 'sash', doubleSided: true, surf: `albedo = vec3(0.88, 0.66, 0.28); metal = 0.7; rough = 0.34 + 0.2 * vnoise(vOP.xy * 300.0);` }));
    sm.frustumCulled = false; out.meshes.push(sm);
  }

  // ---------- 腕（ふくらんだ肩 + 細い長そで）と手。基準の姿勢は「まっすぐ下」
  const armMat = (side) => {
    const AU = { uArm: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] } };
    const mat = stdMat({
      name: 'arm' + side, doubleSided: true, uniforms: AU,
      vertHead: /* glsl */`attribute vec4 aW; attribute float aKind; uniform mat4 uArm[3]; varying float vKind; varying float vLen;`,
      vert: /* glsl */`
        vKind = aKind; vLen = uv.y;
        // aW: 胴, 上腕, 前腕, 手 の重み
        vec4 p4 = vec4(P, 1.0);
        vec3 p = P * aW.x + (uArm[0] * p4).xyz * aW.y + (uArm[1] * p4).xyz * aW.z + (uArm[2] * p4).xyz * aW.w;
        vec3 n = N * aW.x + mat3(uArm[0]) * N * aW.y + mat3(uArm[1]) * N * aW.z + mat3(uArm[2]) * N * aW.w;
        P = p; N = normalize(n);
      `,
      fragHead: `varying float vKind; varying float vLen;` + GLSL_BUMP + SATIN,
      surf: /* glsl */`
        if (vKind > 1.5) { // 手（肌）
          gSkinWarm = 0.5;
          albedo = vec3(0.900, 0.640, 0.530) * (0.96 + 0.06 * vnoise3(vOP * 90.0));
          albedo = mix(albedo, vec3(0.93, 0.56, 0.52), smoothstep(0.55, 1.0, vUv.x) * 0.35);   // 指先はほんのり赤い
          rough = 0.48; wrap = 0.36; specK = 0.8;
          emissive = albedo * (uAmbTop + uAmbBot + uWinCol * 0.10) * pow(1.0 - max(dot(N, V), 0.0), 3.5) * 0.30;
        } else if (vKind > 0.5) { // 細いそで
          vec3 rose = vec3(0.90, 0.62, 0.72);
          float weave = vnoise(vec2(vUv.x * 240.0, vLen * 700.0));
          albedo = rose * (0.88 + 0.2 * weave);
          float cuff = smoothstep(0.955, 0.965, vLen);
          albedo = mix(albedo, vec3(0.96, 0.90, 0.86), cuff);
          rough = 0.46; wrap = 0.25; specK = 1.0;
          emissive = satin(albedo, N, V, vWP, 0.8);
        } else { // ふくらんだ肩（たてのしま）
          float st = smoothstep(0.30, 0.42, abs(fract(vUv.x * 9.0) - 0.5));
          albedo = mix(vec3(0.86, 0.52, 0.66), vec3(0.47, 0.25, 0.60), st);
          float band = smoothstep(0.90, 0.93, vLen);
          albedo = mix(albedo, vec3(0.88, 0.66, 0.28), band); metal = band * 0.7;
          rough = 0.38; wrap = 0.22; specK = 1.2;
          emissive = satin(albedo, N, V, vWP, 1.0);
        }
      `,
    });
    mat.userData.AU = AU;
    return mat;
  };
  const buildArm = (side) => {
    const S = [BODY.shoulder[0] * side, BODY.shoulder[1], BODY.shoulder[2]], L1 = BODY.L1, L2 = BODY.L2;
    const pos = [], nrm = [], uv = [], w = [], kind = [], idx = [];
    // 輪を積んで管を作る。center(t), radius, 重み
    const tube = (rings, NS, kd, capEnd) => {
      const base = pos.length / 3;
      rings.forEach((rg, j) => {
        for (let i = 0; i <= NS; i++) {
          const a = (i / NS) * Math.PI * 2, cx = Math.cos(a), sz = Math.sin(a);
          const ax = rg.ax || [1, 0, 0], az = rg.az || [0, 0, 1];
          pos.push(rg.c[0] + (ax[0] * cx * rg.rx + az[0] * sz * rg.rz), rg.c[1] + (ax[1] * cx * rg.rx + az[1] * sz * rg.rz), rg.c[2] + (ax[2] * cx * rg.rx + az[2] * sz * rg.rz));
          nrm.push(0, 0, 0); uv.push(rg.u != null ? rg.u : i / NS, rg.v); w.push(rg.w[0], rg.w[1], rg.w[2], rg.w[3]); kind.push(kd);
        }
        if (j < rings.length - 1) for (let i = 0; i < NS; i++) { const a0 = base + j * (NS + 1) + i, a1 = a0 + 1, b0 = a0 + NS + 1, b1 = b0 + 1; idx.push(a0, a1, b1, a0, b1, b0); }
      });
      void capEnd;
    };
    // 肩のふくらみ
    {
      const rings = [], n = 20;
      const PR = curve([[0, 0.003], [0.05, 0.026], [0.14, 0.046], [0.28, 0.060], [0.44, 0.066], [0.60, 0.063], [0.76, 0.052], [0.87, 0.042], [0.93, 0.0385], [1.0, 0.0380]]);
      for (let j = 0; j <= n; j++) {
        const t = j / n, y = S[1] + 0.040 - t * 0.140;
        const r = PR(t);
        const wt = smooth(0.25, 0.75, t);
        rings.push({ c: [S[0] + side * (0.004 + 0.012 * Math.sin(Math.PI * t)), y, S[2] - 0.002], rx: r, rz: r * 1.04, v: t, w: [1 - wt, wt, 0, 0] });
      }
      // 上の口は胴の中にもぐる
      tube(rings, 36, 0);
    }
    // 上腕〜前腕（そで）
    {
      const rings = [], n = 40, len = L1 + L2;
      for (let j = 0; j <= n; j++) {
        const t = j / n, d = 0.070 + t * (len - 0.070), y = S[1] - d;
        const r = d < L1 ? lerp(0.0365, 0.0300, d / L1) : lerp(0.0300, 0.0215, (d - L1) / L2);
        const we = smooth(L1 - 0.040, L1 + 0.040, d), ww = smooth(len - 0.030, len + 0.012, d);
        rings.push({ c: [S[0], y, S[2]], rx: r * (1 + 0.05 * Math.exp(-Math.pow((d - L1) / 0.03, 2))), rz: r, v: t, w: [0, (1 - we), we * (1 - ww), we * ww] });
      }
      tube(rings, 22, 1);
      // そで口のフリル
      const fr = [], y0 = S[1] - len;
      for (let j = 0; j <= 4; j++) { const t = j / 4; fr.push({ c: [S[0], y0 + 0.012 - t * 0.030, S[2]], rx: 0.022 + 0.012 * t, rz: 0.020 + 0.012 * t, v: 0.97 + 0.03 * t, w: [0, 0, 0.3 * (1 - t), 0.7 + 0.3 * t] }); }
      tube(fr, 22, 1);
    }
    // 手: 手のひら + 指4本 + 親指（手首から下向き、手のひらは +Z 向き）
    {
      const W0 = [S[0], S[1] - L1 - L2, S[2]];
      const hw = [0, 0, 0, 1];
      // 手のひら（手首 → 指のつけ根）
      const palm = [], n = 10;
      for (let j = 0; j <= n; j++) {
        const t = j / n, y = W0[1] + 0.012 - t * 0.090;
        const wd = lerp(0.0215, 0.0400, smooth(0.0, 0.55, t)) * (1 - 0.10 * smooth(0.8, 1, t)), th = lerp(0.0185, 0.0125, smooth(0, 0.7, t)) * (1 - 0.35 * smooth(0.85, 1, t));
        palm.push({ c: [W0[0], y, W0[2] + 0.004 * Math.sin(Math.PI * t)], rx: wd, rz: th, v: t, u: 0.0, w: j === 0 ? [0, 0, 0.5, 0.5] : hw });
      }
      palm.push({ c: [W0[0], W0[1] - 0.080, W0[2] + 0.002], rx: 0.001, rz: 0.001, v: 1, u: 0, w: hw });
      tube(palm, 16, 2);
      // 指
      const finger = (bx, by, len, r0, curl, splay, isThumb) => {
        const rings = [], n = 9; let p = [W0[0] + bx, W0[1] + by, W0[2] + (isThumb ? 0.006 : 0.001)];
        let ang = isThumb ? 0.5 : 0.10, dirx = splay;
        for (let j = 0; j <= n; j++) {
          const t = j / n;
          const r = r0 * (1 - 0.30 * t) * (t > 0.88 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((t - 0.88) / 0.12, 2))) : 1);
          const dy = -Math.cos(ang), dz = Math.sin(ang);
          // 輪の向き（指の曲がりに合わせる）
          rings.push({ c: [p[0], p[1], p[2]], rx: r, rz: r * 0.92, ax: [1, 0, 0], az: [0, Math.sin(ang), Math.cos(ang)], v: t, u: 0.3 + 0.7 * t, w: hw });
          const st = len / n; p = [p[0] + dirx * st, p[1] + dy * st, p[2] + dz * st]; ang += curl / n;
        }
        tube(rings, 10, 2);
      };
      const s = side;
      // 指は軽く曲げるだけ（にぎりこぶしに見えないように）
      finger(-0.0265 * s, -0.074, 0.060, 0.0080, 0.42, -0.10 * s, false);   // 人さし指（親指側）
      finger(-0.0090 * s, -0.079, 0.068, 0.0082, 0.52, -0.03 * s, false);
      finger(0.0090 * s, -0.077, 0.063, 0.0079, 0.64, 0.04 * s, false);
      finger(0.0255 * s, -0.070, 0.050, 0.0070, 0.78, 0.12 * s, false);
      finger(-0.0370 * s, -0.030, 0.052, 0.0092, 0.40, -0.55 * s, true);     // 親指
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aW', new THREE.Float32BufferAttribute(w, 4)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    g.setIndex(idx); g.computeVertexNormals();
    // 管のつなぎ目（最初と最後の列）の法線をそろえる
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.4, 0), 2);
    const mat = armMat(side);
    const m = new THREE.Mesh(g, mat); m.name = 'arm' + side; m.frustumCulled = false;
    return { mesh: m, AU: mat.userData.AU, S: new THREE.Vector3(S[0], S[1], S[2]), side };
  };
  out.arms = [buildArm(1), buildArm(-1)];
  for (const a of out.arms) out.meshes.push(a.mesh);

  // 2本の骨の IK。W: 手首の目標、pole: ひじの向き、hand: 手首から先の回転（クォータニオン, 前腕基準）
  const _ax = new THREE.Vector3(), _pp = new THREE.Vector3(), _E = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3(), _n = new THREE.Vector3(), _z = new THREE.Vector3(), _y = new THREE.Vector3();
  const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _r = new THREE.Matrix4(), _W = new THREE.Vector3();
  out.solveArm = (arm, Wt, pole, handQ) => {
    const S = arm.S, L1 = BODY.L1, L2 = BODY.L2;
    _ax.subVectors(Wt, S); let d = _ax.length(); const dc = clamp(d, Math.abs(L1 - L2) + 0.02, L1 + L2 - 0.004);
    _ax.multiplyScalar(1 / (d || 1)); _W.copy(S).addScaledVector(_ax, dc);
    const a = (L1 * L1 - L2 * L2 + dc * dc) / (2 * dc), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    _pp.copy(pole).addScaledVector(_ax, -pole.dot(_ax)).normalize();
    _E.copy(S).addScaledVector(_ax, a).addScaledVector(_pp, h);
    _u.subVectors(_E, S).normalize(); _f.subVectors(_W, _E).normalize();
    _n.crossVectors(_f, _u); if (_n.lengthSq() < 1e-6) _n.set(arm.side, 0, 0); _n.normalize();
    const U3 = arm.AU.uArm.value;
    // 上腕
    _y.copy(_u).negate(); _z.crossVectors(_n, _y).normalize();
    _r.makeBasis(_n, _y, _z); U3[0].makeTranslation(S.x, S.y, S.z).multiply(_r).multiply(_t.makeTranslation(-S.x, -S.y, -S.z));
    // 前腕
    _y.copy(_f).negate(); _z.crossVectors(_n, _y).normalize();
    _r.makeBasis(_n, _y, _z); U3[1].makeTranslation(_E.x, _E.y, _E.z).multiply(_r).multiply(_t.makeTranslation(-S.x, -(S.y - L1), -S.z));
    // 手
    if (handQ) _r.multiply(_m.makeRotationFromQuaternion(handQ));
    U3[2].makeTranslation(_W.x, _W.y, _W.z).multiply(_r).multiply(_t.makeTranslation(-S.x, -(S.y - L1 - L2), -S.z));
  };
  return out;
}

// 塔の部屋: 石の壁（丸い窓の穴）、窓枠、板の床、敷物、クッション椅子、ろうそく
import { THREE, stdMat, makeMat, U } from './gl.js';
import { WIN, ROOM, wallZ, PRINCESS } from './world.js';
import { rng, lerp } from './util.js';

export const GLSL_BUMP = /* glsl */`
vec3 bumpN(vec3 N, vec3 P, float h, float k){
  vec3 dpx = dFdx(P), dpy = dFdy(P); float hx = dFdx(h), hy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2);
  return normalize(abs(det) * N - k * g);
}`;
const f = (x) => x.toFixed(4);

function lathe(profile, seg = 48) {
  const g = new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(p[0], p[1])), seg);
  g.computeVertexNormals();
  return g;
}

export function buildRoom(scene) {
  const out = { candles: [], flames: [], casters: [] };
  // --- 壁（円筒の内側）
  const wallMat = stdMat({
    name: 'wall', shadow: false, side: THREE.BackSide,
    fragHead: GLSL_BUMP,
    surf: /* glsl */`
      if (distance(vOP.xy, vec2(${f(WIN.C.x)}, ${f(WIN.C.y)})) < ${f(WIN.RH)} && vOP.z < 1.5) discard;
      vec2 pc = vOP.xz - vec2(0.0, ${f(ROOM.CZ)});
      float u = atan(pc.x, -pc.y) * ${f(ROOM.R)}, v = vOP.y;
      float rowH = 0.31, row = floor(v / rowH), bw = 0.58;
      float uo = u + mod(row, 2.0) * bw * 0.5 + hash11(row) * 0.13;
      vec2 id = vec2(floor(uo / bw), row);
      vec2 fr = vec2(fract(uo / bw) * bw, fract(v / rowH) * rowH);
      float wob = (fbm(vec2(u, v) * 19.0) - 0.5) * 0.012;
      float edge = min(min(fr.x, bw - fr.x), min(fr.y, rowH - fr.y)) + wob;
      float mortar = 1.0 - smoothstep(0.004, 0.017, edge);
      float rnd = hash21(id + 3.7);
      float grain = fbm(vec2(u, v) * 7.0 + rnd * 31.0);
      float pits = smoothstep(0.55, 0.85, fbm(vec2(u, v) * 31.0 + rnd * 9.0)) * 0.6;
      vec3 stone = mix(vec3(0.30, 0.275, 0.27), vec3(0.40, 0.365, 0.335), rnd) * (0.70 + 0.55 * grain);
      stone = mix(stone, stone * vec3(0.80, 0.86, 0.92), smoothstep(0.55, 0.9, vnoise(vec2(u, v) * 1.7)));
      albedo = mix(stone, vec3(0.20, 0.185, 0.18), mortar) * (1.0 - 0.22 * pits);
      float h = grain * 0.004 - mortar * 0.010 - pits * 0.003 + smoothstep(0.0, 0.03, edge) * 0.004;
      N = bumpN(N, vWP, h, 1.0);
      rough = 0.86; specK = 0.5;
      // 床ぎわと上のほうは暗い
      ao = (0.55 + 0.45 * smoothstep(0.0, 0.5, v)) * (1.0 - 0.45 * smoothstep(2.3, 3.5, v)) * (1.0 - 0.6 * mortar);
    `,
  });
  {
    const g = new THREE.CylinderGeometry(ROOM.R, ROOM.R, ROOM.H, 96, 1, true);
    g.translate(0, ROOM.H / 2, ROOM.CZ);
    { const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); }   // 部屋の内側を向く
    const m = new THREE.Mesh(g, wallMat); m.name = 'wall'; scene.add(m);
  }
  // --- 窓の穴の内側（石の厚み）と、外側の縁どり
  const stoneMat = stdMat({
    name: 'stone', shadow: false, doubleSided: true,
    fragHead: GLSL_BUMP,
    surf: /* glsl */`
      float a = atan(vOP.y - ${f(WIN.C.y)}, vOP.x - ${f(WIN.C.x)});
      float seg = floor(a / 6.2832 * 18.0 + 0.5), fa = abs(fract(a / 6.2832 * 18.0 + 0.5) - 0.5);
      float joint = 1.0 - smoothstep(0.015, 0.05, fa);
      float grain = fbm(vOP.xy * 9.0 + vOP.z * 5.0 + seg * 3.0);
      albedo = mix(vec3(0.60, 0.55, 0.50), vec3(0.72, 0.67, 0.60), hash11(seg + 2.0)) * (0.72 + 0.5 * grain);
      albedo = mix(albedo, vec3(0.32, 0.29, 0.27), joint);
      N = bumpN(N, vWP, grain * 0.004 - joint * 0.008, 1.0);
      rough = 0.8; specK = 0.6; ao = 1.0 - 0.5 * joint;
    `,
  });
  {
    // 穴の筒（壁の丸みに合わせて長さが変わる）
    const NS = 96, pos = [], idx = [];
    for (let i = 0; i <= NS; i++) {
      const a = (i / NS) * Math.PI * 2, x = WIN.C.x + WIN.RH * Math.cos(a), y = WIN.C.y + WIN.RH * Math.sin(a);
      pos.push(x, y, -0.20, x, y, wallZ(x) + 0.004);
    }
    for (let i = 0; i < NS; i++) { const a = i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    // 法線は中心向き
    const n = g.attributes.normal; for (let i = 0; i < n.count; i++) { const a = Math.atan2(pos[i * 3 + 1] - WIN.C.y, pos[i * 3] - WIN.C.x); n.setXYZ(i, -Math.cos(a), -Math.sin(a), 0); }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.count * 2), 2));
    scene.add(new THREE.Mesh(g, stoneMat));
    // 壁の内面の縁どり（丸い石の帯）: 壁の丸みに沿わせる
    const ring = new THREE.TorusGeometry(WIN.RH + 0.035, 0.05, 14, 96);
    const p = ring.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) + WIN.C.x; p.setXYZ(i, x, p.getY(i) + WIN.C.y, p.getZ(i) * 0.55 + wallZ(x) + 0.004); }
    ring.computeVertexNormals();
    scene.add(new THREE.Mesh(ring, stoneMat));
  }
  // --- 窓枠（ガラスをおさえる金属の輪）
  const frameMat = stdMat({
    name: 'frame', doubleSided: true,
    surf: /* glsl */`
      float n = fbm(vOP.xy * 30.0 + vOP.z * 20.0);
      albedo = mix(vec3(0.30, 0.20, 0.10), vec3(0.62, 0.44, 0.20), n);
      rough = 0.38 + 0.25 * n; metal = 0.85; specK = 1.0;
    `,
  });
  {
    const prof = [[WIN.R - 0.014, -0.030], [WIN.R - 0.014, 0.020], [WIN.R - 0.004, 0.034], [WIN.R + 0.022, 0.040], [WIN.R + 0.040, 0.030], [WIN.RH - 0.022, 0.026], [WIN.RH - 0.008, 0.012], [WIN.RH, -0.02], [WIN.RH, -0.06]];
    const g = lathe(prof, 96); g.rotateX(Math.PI / 2); g.translate(WIN.C.x, WIN.C.y, 0);
    const m = new THREE.Mesh(g, frameMat); m.name = 'frame'; scene.add(m); out.casters.push(m);
    // 小さなびょう
    const stud = new THREE.SphereGeometry(0.011, 10, 8), N = 24;
    const im = new THREE.InstancedMesh(stud, frameMat, N); const mm = new THREE.Matrix4();
    for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2, r = WIN.R + 0.05; mm.makeTranslation(WIN.C.x + r * Math.cos(a), WIN.C.y + r * Math.sin(a), 0.030); im.setMatrixAt(i, mm); }
    scene.add(im);
  }
  // --- 床（明るい板）
  const floorMat = stdMat({
    name: 'floor', shadow: false,
    fragHead: GLSL_BUMP,
    surf: /* glsl */`
      float pw = 0.165; float rowz = floor(vOP.z / pw);
      float xo = vOP.x + hash11(rowz) * 3.0; float pl = 1.7;
      vec2 id = vec2(floor(xo / pl), rowz);
      vec2 fr = vec2(fract(xo / pl) * pl, fract(vOP.z / pw) * pw);
      float edge = min(min(fr.x, pl - fr.x) * 0.6, min(fr.y, pw - fr.y));
      float gap = 1.0 - smoothstep(0.0015, 0.0055, edge);
      float rnd = hash21(id + 11.0);
      float grain = fbm(vec2(xo * 2.2 + rnd * 40.0, vOP.z * 55.0 + sin(xo * 3.0 + rnd * 6.0) * 1.5));
      float knots = smoothstep(0.80, 0.95, vnoise(vec2(xo * 4.0, vOP.z * 9.0) + rnd * 50.0));
      vec3 wood = mix(vec3(0.50, 0.35, 0.21), vec3(0.68, 0.52, 0.33), rnd);
      wood *= 0.72 + 0.48 * grain; wood = mix(wood, wood * vec3(0.55, 0.42, 0.35), knots);
      albedo = mix(wood, vec3(0.10, 0.07, 0.05), gap);
      N = bumpN(N, vWP, grain * 0.0012 - gap * 0.004, 1.0);
      rough = 0.30 + 0.30 * grain + 0.2 * gap; specK = 1.0;
      // 壁ぎわは暗い
      float rr = length(vOP.xz - vec2(0.0, ${f(ROOM.CZ)}));
      ao = (1.0 - 0.6 * smoothstep(${f(ROOM.R - 0.35)}, ${f(ROOM.R)}, rr)) * (1.0 - 0.7 * gap);
    `,
  });
  {
    const g = new THREE.CircleGeometry(ROOM.R + 0.05, 72); g.rotateX(-Math.PI / 2); g.translate(0, 0, ROOM.CZ);
    const m = new THREE.Mesh(g, floorMat); m.name = 'floor'; scene.add(m);
    const c = new THREE.Mesh(g.clone().rotateX(Math.PI).translate(0, ROOM.H, ROOM.CZ * 2), stdMat({ name: 'ceil', shadow: false, surf: `albedo = vec3(0.16, 0.12, 0.10); rough = 0.9;` }));
    scene.add(c);
  }
  // --- 敷物（丸い織物）
  const rugC = [PRINCESS.pos.x + 0.16, PRINCESS.pos.z + 0.22], rugR = 1.02;
  {
    const prof = [[0, 0.007], [rugR - 0.02, 0.007], [rugR - 0.004, 0.005], [rugR, 0.0]];
    const g = lathe(prof, 96); g.translate(rugC[0], 0.0005, rugC[1]);
    const mat = stdMat({
      name: 'rug', shadow: false, doubleSided: true,
      fragHead: GLSL_BUMP,
      surf: /* glsl */`
        vec2 q = vOP.xz - vec2(${f(rugC[0])}, ${f(rugC[1])}); float r = length(q) / ${f(rugR)}, a = atan(q.y, q.x);
        vec3 cream = vec3(0.80, 0.72, 0.60), rose = vec3(0.62, 0.22, 0.28), teal = vec3(0.16, 0.38, 0.40), gold = vec3(0.74, 0.52, 0.20);
        albedo = cream;
        float pet = 0.5 + 0.5 * cos(a * 12.0);
        albedo = mix(albedo, rose, smoothstep(0.02, 0.0, abs(r - 0.60 - 0.07 * pet) - 0.03));
        albedo = mix(albedo, teal, smoothstep(0.01, 0.0, abs(r - 0.82) - 0.022));
        albedo = mix(albedo, gold, smoothstep(0.008, 0.0, abs(r - 0.90) - 0.008));
        albedo = mix(albedo, rose, smoothstep(0.95, 0.965, r));
        albedo = mix(albedo, teal, smoothstep(0.01, 0.0, abs(r - 0.30 - 0.05 * cos(a * 8.0)) - 0.015));
        albedo = mix(albedo, gold, smoothstep(0.01, 0.0, length(vec2(fract(a / 6.2832 * 16.0) - 0.5, (r - 0.45) * 6.0)) - 0.11));
        float weave = vnoise(vOP.xz * vec2(260.0, 90.0)) * vnoise(vOP.xz * vec2(90.0, 260.0));
        albedo *= 0.78 + 0.5 * weave;
        N = bumpN(N, vWP, weave * 0.002, 1.0);
        rough = 0.95; specK = 0.25; wrap = 0.25;
      `,
    });
    scene.add(new THREE.Mesh(g, mat));
  }
  // --- クッションの椅子
  {
    const h = PRINCESS.seat - 0.012, R0 = 0.275;
    const prof = [[0, 0.0], [R0 - 0.03, 0.0], [R0, 0.03], [R0 + 0.012, h * 0.5], [R0, h - 0.05], [R0 - 0.035, h - 0.012], [R0 - 0.10, h], [0, h + 0.004]];
    const pts = new THREE.SplineCurve(prof.map((p) => new THREE.Vector2(p[0], p[1]))).getPoints(40);
    const g = new THREE.LatheGeometry(pts, 56); g.computeVertexNormals(); g.translate(PRINCESS.pos.x, 0, PRINCESS.pos.z);
    const mat = stdMat({
      name: 'pouf', doubleSided: true,
      fragHead: GLSL_BUMP,
      surf: /* glsl */`
        vec2 q = vOP.xz - vec2(${f(PRINCESS.pos.x)}, ${f(PRINCESS.pos.z)}); float a = atan(q.y, q.x);
        float tuft = 0.5 + 0.5 * cos(a * 14.0);
        albedo = mix(vec3(0.30, 0.10, 0.22), vec3(0.42, 0.15, 0.30), tuft);
        float band = smoothstep(0.012, 0.0, abs(vOP.y - 0.045) - 0.010) + smoothstep(0.010, 0.0, abs(vOP.y - ${f(h - 0.06)}) - 0.008);
        albedo = mix(albedo, vec3(0.80, 0.58, 0.22), band);
        metal = band * 0.7; rough = mix(0.85, 0.35, band); wrap = 0.35 * (1.0 - band);
        N = bumpN(N, vWP, tuft * 0.004 * (1.0 - band), 1.0);
        // ビロードのふちの明るさ
        emissive = albedo * (uAmbTop + uAmbBot) * pow(1.0 - max(dot(N, V), 0.0), 3.0) * 1.2 * (1.0 - band);
      `,
    });
    const m = new THREE.Mesh(g, mat); m.name = 'pouf'; scene.add(m); out.casters.push(m);
  }
  // --- 小さな丸い台と、ろうそく
  const woodMat = stdMat({ name: 'wood', doubleSided: true, surf: /* glsl */`float n = fbm(vec2(vOP.y * 30.0, atan(vOP.z, vOP.x) * 3.0)); albedo = mix(vec3(0.20, 0.11, 0.06), vec3(0.34, 0.20, 0.10), n); rough = 0.42; specK = 1.0;` });
  const brassMat = stdMat({ name: 'brass', doubleSided: true, surf: /* glsl */`albedo = vec3(0.86, 0.62, 0.26); metal = 1.0; rough = 0.28 + 0.2 * vnoise(vOP.xy * 60.0);` });
  const waxMat = stdMat({
    name: 'wax', uniforms: { uFlick: { value: 1 } },
    fragHead: `uniform float uFlick;`,
    surf: /* glsl */`albedo = vec3(0.93, 0.86, 0.70); rough = 0.55; wrap = 0.5;
      // 炎に近い上のほうは内側から光る
      emissive = vec3(1.0, 0.55, 0.18) * 0.9 * uFlick * smoothstep(0.10, 0.0, vUv.y) ;`,
  });
  const flameMatFor = (seed) => makeMat({
    name: 'flame', shadow: false, noLight: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uSeed: { value: seed } },
    vertHead: `uniform float uSeed; varying float vH;`,
    vert: /* glsl */`
      vH = uv.y;
      float w = vH * vH;
      P.x += (sin(uTime * 9.0 + uSeed * 7.0 + vH * 3.0) * 0.0035 + sin(uTime * 23.0 + uSeed * 3.0) * 0.0015) * w;
      P.z += (cos(uTime * 7.3 + uSeed * 5.0 + vH * 2.5) * 0.0030) * w;
      P.y += vH * 0.005 * sin(uTime * 11.0 + uSeed * 9.0);
    `,
    fragHead: `varying float vH;`,
    frag: /* glsl */`
      float rim = pow(max(dot(N, V), 0.0), 1.2);
      vec3 hot = mix(vec3(0.25, 0.45, 1.4), vec3(3.6, 2.4, 0.9), smoothstep(0.0, 0.28, vH));
      hot = mix(hot, vec3(3.2, 1.2, 0.25), smoothstep(0.55, 1.0, vH));
      col = hot * rim * 2.2; alpha = 1.0;
    `,
  });
  const candle = (x, y, z, hgt, rad, seed) => {
    const cg = new THREE.CylinderGeometry(rad, rad * 1.04, hgt, 20, 1); cg.translate(x, y + hgt / 2, z);
    // uv.y: 上が 0
    const uv = cg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, (y + hgt - cg.attributes.position.getY(i)));
    const cm = new THREE.Mesh(cg, waxMat); scene.add(cm); out.casters.push(cm);
    const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.012, 6).translate(x, y + hgt + 0.006, z), stdMat({ name: 'wick', shadow: false, surf: `albedo = vec3(0.03);` }));
    scene.add(wick);
    const fprof = []; for (let i = 0; i <= 14; i++) { const t = i / 14; fprof.push([0.0085 * Math.sin(Math.PI * Math.pow(t, 0.62)) * (1 - 0.25 * t) + 0.0002, t * 0.048]); }
    const fm = flameMatFor(seed);
    const fl = new THREE.Mesh(lathe(fprof, 14).translate(x, y + hgt + 0.008, z), fm); fl.frustumCulled = false;
    scene.add(fl); out.flames.push(fl);
    return new THREE.Vector3(x, y + hgt + 0.035, z);
  };
  {
    const tx = 0.93, tz = 0.46, th = 0.52;
    const prof = [[0, th], [0.19, th], [0.20, th - 0.012], [0.19, th - 0.026], [0.05, th - 0.05], [0.032, th - 0.12], [0.030, 0.16], [0.05, 0.10], [0.15, 0.03], [0.16, 0.0], [0, 0]];
    const g = lathe(prof.reverse(), 40); g.translate(tx, 0, tz);
    const m = new THREE.Mesh(g, woodMat); scene.add(m); out.casters.push(m);
    // 皿
    const dish = lathe([[0, 0.004], [0.10, 0.004], [0.125, 0.016], [0.128, 0.018], [0.10, 0.0], [0, 0]].reverse(), 36); dish.translate(tx, th, tz);
    scene.add(new THREE.Mesh(dish, brassMat));
    const R = rng(5);
    const ps = [[0.0, 0.0, 0.17, 0.021], [0.055, 0.035, 0.11, 0.018], [-0.05, 0.04, 0.075, 0.017], [0.01, -0.06, 0.13, 0.016]];
    const c = new THREE.Vector3();
    ps.forEach(([dx, dz, hh, rr], i) => { c.add(candle(tx + dx, th + 0.004, tz + dz, hh, rr, R() * 10 + i)); });
    c.multiplyScalar(1 / ps.length);
    out.candles.push({ pos: c, col: new THREE.Color(1.0, 0.56, 0.22), gain: 0.75, rad: 0.85, seed: 1.3 });
  }
  // 画面の左手前の、背の高い燭台（姫の顔を照らす）
  {
    const sx = -1.72, sz = 1.80, sh = 1.28;
    const prof = [[0, sh], [0.075, sh], [0.085, sh - 0.012], [0.03, sh - 0.05], [0.014, sh - 0.10], [0.014, 0.30], [0.03, 0.22], [0.016, 0.16], [0.03, 0.08], [0.12, 0.02], [0.125, 0.0], [0, 0]];
    const g = lathe(prof.reverse(), 28); g.translate(sx, 0, sz);
    const m = new THREE.Mesh(g, brassMat); scene.add(m);
    const p = candle(sx, sh, sz, 0.20, 0.024, 3.3);
    out.candles.push({ pos: p, col: new THREE.Color(1.0, 0.60, 0.27), gain: 2.6, rad: 1.55, seed: 4.1 });
  }
  out.waxMat = waxMat;
  out.update = (t, dim = 1) => {
    out.candles.forEach((c, i) => {
      const fl = 0.86 + 0.09 * Math.sin(t * 11.0 + c.seed * 5) + 0.06 * Math.sin(t * 23.7 + c.seed * 9) + 0.05 * Math.sin(t * 4.1 + c.seed);
      c.flick = fl;
      U.uPLPos.value[i].set(c.pos.x + 0.004 * Math.sin(t * 13 + c.seed), c.pos.y + 0.003 * Math.sin(t * 17 + c.seed * 2), c.pos.z);
      U.uPLCol.value[i].set(c.col.r * c.gain * fl * dim, c.col.g * c.gain * fl * dim, c.col.b * c.gain * fl * dim, c.rad);
    });
    waxMat.uniforms.uFlick.value = out.candles[0].flick;
  };
  return out;
}

// env_tower.js — 塔頂: 敷石のテラス・手すり・発進台・金のフック柱・瓦屋根の小塔・雲へ伸びる塔本体
import { THREE, atmo, LAYOUT, GLSL, patchStd, mulberry32, clamp, lerp } from './core.js';
import { Geo, M, tube } from './env_geo.js';
import { SEA_GLSL, CLOUD_SINK_GLSL } from './env_clouds.js';

const V3 = THREE.Vector3;
const C = (hex) => new THREE.Color(hex);

export function createTower(G, group, clouds) {
  const rnd = mulberry32(20261221);
  const rr = (a, b) => a + (b - a) * rnd();
  const TC = LAYOUT.terraceCenter, TR = LAYOUT.terraceRadius;
  const ramp = LAYOUT.ramp, rd = LAYOUT.rampDir;
  const hl = Math.hypot(rd.x, rd.z), hx = rd.x / hl, hz = rd.z / hl, rx = -hz, rz = hx;
  const slope = -rd.y / hl;                         // 発進方向の勾配(下り)
  // 発進台の座標系: H=発進方向の水平距離(先端=0), A=右手方向, y
  const P = (H, A, y) => new V3(ramp.x + hx * H + rx * A, y, ramp.z + hz * H + rz * A);
  const toSlot = (x, z) => { const dx = x - ramp.x, dz = z - ramp.z; return [dx * hx + dz * hz, dx * rx + dz * rz]; };
  const SLOT_S0 = 0.12, SLOT_W = 0.8;               // 先端のすぐ先から塔の外まで、幅1.6mの切り欠き（コースの通り道）
  const inSlot = (x, z, m = 0) => { const [H, A] = toSlot(x, z); return H > SLOT_S0 - m && Math.abs(A) < SLOT_W + m; };
  const slotFloorY = (H) => -0.34 - 0.728 * (H - SLOT_S0);
  const TUR = new V3(-2.6, 0, -2.6), TUR_R = 1.3, TUR_TOP = 2.3, APEX = 6.5;
  const inTurret = (x, z, m = 0) => Math.hypot(x - TUR.x, z - TUR.z) < TUR_R + m;
  const stone = (base, v = 0.08, hueV = 0.012) => { const c = C(base); const hsl = {}; c.getHSL(hsl); c.setHSL(hsl.h + rr(-hueV, hueV), clamp(hsl.s * rr(0.8, 1.2), 0, 1), clamp(hsl.l * (1 + rr(-v, v)), 0, 1)); return c; };

  // ---------------------------------------------------------------- マテリアル
  const stoneOpts = {
    fragPars: GLSL.noise,
    fragDiffuse: /* glsl */`{ float n = fbm3(vAtmoWP*2.7); float n2 = vnoise(vAtmoWP*23.0); diffuseColor.rgb *= 0.84 + 0.26*n + 0.1*(n2-0.5); }`,
    fragNormal: /* glsl */`{ vec3 q = vAtmoWP*11.0; const float e = 0.08; float n0 = vnoise(q)+0.5*vnoise(q*2.7);
      vec3 gw = vec3(vnoise(q+vec3(e,0,0))+0.5*vnoise((q+vec3(e,0,0))*2.7)-n0, vnoise(q+vec3(0,e,0))+0.5*vnoise((q+vec3(0,e,0))*2.7)-n0, vnoise(q+vec3(0,0,e))+0.5*vnoise((q+vec3(0,0,e))*2.7)-n0)/e;
      normal = normalize(normal - (viewMatrix*vec4(gw, 0.0)).xyz*0.085); }`,
  };
  const stoneMat = patchStd(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 }), stoneOpts);
  const blockMat = patchStd(new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 }), stoneOpts);
  const blockLowMat = patchStd(new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 }), {
    uniforms: clouds.cu,
    fragPars: GLSL.noise + SEA_GLSL + CLOUD_SINK_GLSL,
    fragDiffuse: stoneOpts.fragDiffuse,
    fragFinal: 'gl_FragColor.rgb = cloudSink(gl_FragColor.rgb, vAtmoWP);',
  });
  const coreLowMat = patchStd(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), {
    uniforms: clouds.cu, fragPars: SEA_GLSL + CLOUD_SINK_GLSL, fragFinal: 'gl_FragColor.rgb = cloudSink(gl_FragColor.rgb, vAtmoWP);',
  });
  const goldMat = patchStd(new THREE.MeshStandardMaterial({ color: C('#f2b33d'), roughness: 0.24, metalness: 1.0, envMapIntensity: 1.6 }));
  const pearlMat = patchStd(new THREE.MeshPhysicalMaterial({ color: C('#fff4ec'), roughness: 0.18, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.12, iridescence: 0.7, iridescenceIOR: 1.6, envMapIntensity: 1.5 }));
  const roofMat = patchStd(new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 }), {
    fragPars: GLSL.noise, fragDiffuse: '{ float n = vnoise(vAtmoWP*19.0); diffuseColor.rgb *= 0.88 + 0.22*n; }',
  });
  const woodMat = patchStd(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }), {
    fragPars: GLSL.noise, fragDiffuse: '{ float n = vnoise(vec3(vAtmoWP.x*40.0, vAtmoWP.y*3.0, vAtmoWP.z*40.0)); diffuseColor.rgb *= 0.8 + 0.35*n; }',
  });
  const glowMat = patchStd(new THREE.MeshStandardMaterial({ color: C('#ffd9a0'), emissive: C('#ffb45a'), emissiveIntensity: 0.6, roughness: 0.3 }));
  const flagMat = patchStd(new THREE.MeshStandardMaterial({ color: C('#e2587e'), roughness: 0.7, side: THREE.DoubleSide }), {
    vertPos: /* glsl */`{ float k = position.x; float ph = k*7.0 - uTime*(4.0+length(uWind)*1.6);
      transformed.z += sin(ph)*0.07*k; transformed.y += cos(ph*0.7+1.0)*0.025*k; }`,
  });

  const gFloor = new Geo(), gStatic = new Geo(), gCore = new Geo(), gCoreLow = new Geo(), gGold = new Geo(), gPearl = new Geo(), gWood = new Geo(), gGlow = new Geo();
  const sph = new THREE.SphereGeometry(1, 16, 10), sphLo = new THREE.SphereGeometry(1, 10, 7);
  const white = C('#ffffff');
  const pearl = (p, r) => gPearl.merge(sph, M(p.x, p.y, p.z, r, r, r), white);
  const goldBall = (p, r) => gGold.merge(sphLo, M(p.x, p.y, p.z, r, r, r), white);
  // 軸ベクトルを与える箱
  const basisBox = (c, X, Y, Z, sx, sy, sz) => new THREE.Matrix4().makeBasis(X.clone().multiplyScalar(sx), Y.clone().multiplyScalar(sy), Z.clone().multiplyScalar(sz)).setPosition(c);
  const starPoly = (R, r, n = 5, rot = Math.PI / 2) => { const o = []; for (let k = 0; k < n * 2; k++) { const a = rot + k * Math.PI / n, q = k % 2 ? r : R; o.push([Math.cos(a) * q, Math.sin(a) * q]); } return o; };
  // 円環の扇形（内外の円弧）多角形: テラス中心の局所 xz
  const sector = (r0, r1, a0, a1) => { const m = Math.max(1, Math.ceil((a1 - a0) / (9 * Math.PI / 180))), o = []; for (let k = 0; k <= m; k++) { const a = lerp(a0, a1, k / m); o.push([Math.cos(a) * r1, Math.sin(a) * r1]); } for (let k = m; k >= 0; k--) { const a = lerp(a0, a1, k / m); o.push([Math.cos(a) * r0, Math.sin(a) * r0]); } return o; };
  const mapT = (x, z, h) => new V3(TC.x + x, h, TC.z + z);
  const blockedAt = (a, r, ms = 0.05, mt = 0.05) => { const x = TC.x + Math.cos(a) * r, z = TC.z + Math.sin(a) * r; return inSlot(x, z, ms) || inTurret(x, z, mt); };

  // ---------------------------------------------------------------- A. 敷石（同心円の石畳 + 中央の星の象嵌）
  {
    const tints = ['#eadbc4', '#e2c6b8', '#d6cab9', '#ead3c0', '#dccfc0'];
    const rings = [[0.5, 1.02], [1.02, 1.56], [1.56, 2.1], [2.1, 2.62], [2.62, 3.0]];
    rings.forEach(([r0, r1], ri) => {
      const rm = (r0 + r1) / 2, n = Math.round(Math.PI * 2 * rm / 0.6), off = rnd() * 6.28, gap = 0.011 / rm;
      for (let k = 0; k < n; k++) {
        const a0 = off + k / n * Math.PI * 2 + gap, a1 = off + (k + 1) / n * Math.PI * 2 - gap;
        let bad = false;
        for (const a of [a0, (a0 + a1) / 2, a1]) for (const r of [r0, r1]) if (blockedAt(a, r, 0.03, -0.2)) bad = true;
        if (bad) continue;
        gFloor.prism(sector(r0 + 0.011, r1 - 0.011, a0, a1), mapT, -0.06, rr(-0.004, 0.003), stone(tints[(ri + (k % 2)) % tints.length], 0.07));
      }
    });
    const disc = []; for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2; disc.push([Math.cos(a) * 0.488, Math.sin(a) * 0.488]); }
    gFloor.prism(disc, mapT, -0.06, 0.0, C('#efe2cc'));
    gFloor.prism(starPoly(0.44, 0.19, 8, 0.2), mapT, 0.0, 0.006, C('#cf7f96'));
    const disc2 = []; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; disc2.push([Math.cos(a) * 0.11, Math.sin(a) * 0.11]); }
    gFloor.prism(disc2, mapT, 0.006, 0.011, C('#e9bb62'));
  }

  // ---------------------------------------------------------------- B. 切り欠きつきの芯（目地色）と塔の芯
  const ch = (ramp.x - TC.x) * hx + (ramp.z - TC.z) * hz, cr = (ramp.x - TC.x) * rx + (ramp.z - TC.z) * rz;
  const RC = 3.2, b1 = cr - SLOT_W, b2 = cr + SLOT_W, ae = (b) => Math.sqrt(RC * RC - b * b);
  const mapHR = (a, b, h) => new V3(TC.x + hx * a + rx * b, h, TC.z + hz * a + rz * b);
  {
    const f1 = Math.atan2(b1, ae(b1)), f2 = Math.atan2(b2, ae(b2));
    const poly = [];
    const steps = 80;
    for (let k = 0; k <= steps; k++) { const f = lerp(f2, f1 + Math.PI * 2, k / steps); poly.push([Math.cos(f) * RC, Math.sin(f) * RC]); }
    poly.push([ch + SLOT_S0, b1], [ch + SLOT_S0, b2]);
    const mortar = C('#a39686');
    gCore.prism(poly, mapHR, -2.35, -0.058, mortar, { top: true, bottom: false });
    // 切り欠きの床（下り坂の石）
    const ang = Math.atan(0.728), X = new V3(hx * Math.cos(ang), -Math.sin(ang), hz * Math.cos(ang)), Z = new V3(rx, 0, rz), Y = new V3().crossVectors(Z, X);
    const Hend = ae(b1) - ch + 0.35, nS = 6, dH = (Hend - SLOT_S0) / nS;
    for (let k = 0; k < nS; k++) {
      const Hm = SLOT_S0 + (k + 0.5) * dH, c = P(Hm, 0, slotFloorY(Hm) - 0.06);
      gCore.box(basisBox(c, X, Y, Z, dH / Math.cos(ang) * 0.985, 0.12, SLOT_W * 2), stone('#cdbfae', 0.06));
    }
    // 塔の芯（雲の下まで）
    gCoreLow.merge(new THREE.CylinderGeometry(3.14, 3.14, 11.65, 44, 1, true), M(TC.x, -2.35 - 11.65 / 2, TC.z), C('#978a7c'));
    gCoreLow.merge(new THREE.CylinderGeometry(TUR_R - 0.06, TUR_R - 0.06, 14, 22, 1, true), M(TUR.x, -7, TUR.z), C('#978a7c'));
    gCore.merge(new THREE.CylinderGeometry(TUR_R - 0.06, TUR_R - 0.06, TUR_TOP, 22, 1, true), M(TUR.x, TUR_TOP / 2, TUR.z), C('#978a7c'));
  }

  // ---------------------------------------------------------------- C. 発進台（滑り台状の台）
  const mapPF = (H, y, A) => P(H, A, y);          // 側面図(H,y)の多角形を幅方向へ押し出す
  {
    const PW = 0.36, top = [[-0.75, 0.855], [-0.68, 0.852], [-0.6, 0.84], [-0.52, 0.806], [0.1, 0.55 - 0.06 - slope * 0.1]];
    const body = [[-1.3, 0], [0.1, 0], ...top.slice().reverse(), [-1.3, 0.855]];
    gStatic.prism(body, mapPF, -PW, PW, stone('#dccdb6', 0.03), { top: true, bottom: true });
    const slab = [[-1.33, 0.855], ...top, ...top.slice().reverse().map(p => [p[0], p[1] + 0.06]), [-1.33, 0.915]];
    gStatic.prism(slab, mapPF, -PW - 0.03, PW + 0.03, C('#f1e6d2'), { top: true, bottom: true });
    const strip = [[-1.33, 0.915], ...top.map(p => [p[0], p[1] + 0.06]), ...top.slice().reverse().map(p => [p[0], p[1] + 0.082]), [-1.33, 0.937]];
    gGold.prism(strip, mapPF, PW - 0.02, PW + 0.03, white, { top: true, bottom: true });
    gGold.prism(strip, mapPF, -PW - 0.03, -PW + 0.02, white, { top: true, bottom: true });
    // 台座と帯
    const Xh = new V3(hx, 0, hz), Yu = new V3(0, 1, 0), Zr = new V3(rx, 0, rz);
    gStatic.box(basisBox(P(-0.63, 0, 0.05), Xh, Yu, Zr, 1.52, 0.1, PW * 2 + 0.14), stone('#cbb9a4', 0.03));
    gStatic.box(basisBox(P(-0.905, 0, 0.47), Xh, Yu, Zr, 0.84, 0.07, PW * 2 + 0.05), C('#d79aa6'));
    // 背面の星（金）と真珠
    const star = starPoly(0.2, 0.086);
    gGold.prism(star, (a, y, h) => P(h, a, y + 0.46), -1.335, -1.3, white, { top: false, bottom: true });
    pearl(P(-1.345, 0, 0.46), 0.05);
    for (const Hh of [-1.12, -0.9, -0.68]) pearl(P(Hh, -PW - 0.012, 0.47), 0.034);
    // 切り欠きの側壁と奥の壁（石張り）
    {
      const Hend = [ae(b1) - ch, ae(b2) - ch], nW = 5;
      [-1, 1].forEach((sg, si) => {
        const dH = (Hend[si] - SLOT_S0) / nW;
        for (let k = 0; k < nW; k++) {
          const H0 = SLOT_S0 + k * dH + 0.006, H1 = SLOT_S0 + (k + 1) * dH - 0.006;
          const poly = [[H0, slotFloorY(H0) - 0.02], [H1, slotFloorY(H1) - 0.02], [H1, -0.059], [H0, -0.059]];
          gCore.prism(poly, mapPF, sg > 0 ? SLOT_W - 0.03 : -SLOT_W, sg > 0 ? SLOT_W : -SLOT_W + 0.03, stone('#dccdb8', 0.05), { top: true, bottom: true });
        }
      });
      gCore.box(basisBox(P(SLOT_S0 + 0.014, 0, -0.21), Xh, Yu, Zr, 0.03, 0.3, SLOT_W * 2), stone('#dccdb8', 0.04));
    }
    // 段々（背面の脇に低い踏み石）
    gStatic.box(basisBox(P(-1.47, 0, 0.11), Xh, Yu, Zr, 0.26, 0.22, PW * 2 - 0.1), stone('#d8c8b0', 0.04));
  }

  // ---------------------------------------------------------------- D. 金の渦巻きフック柱
  const HOOK_H = -0.05, HOOK_A = 0.44;
  const hookPos = P(HOOK_H, HOOK_A, 0.62);
  {
    const pts = [];
    for (let k = 0; k <= 8; k++) pts.push(P(HOOK_H, HOOK_A, 0.9 * k / 8));
    const cs = P(HOOK_H, HOOK_A + 0.15, 0.9), R0 = 0.15, turns = 1.55, n = 44;
    for (let k = 1; k <= n; k++) {
      const t = k / n, f = Math.PI - t * turns * Math.PI * 2, rho = R0 * (1 - 0.8 * t);
      pts.push(new V3(cs.x + rx * Math.cos(f) * rho, cs.y + Math.sin(f) * rho, cs.z + rz * Math.cos(f) * rho));
    }
    tube(gGold, pts, (t) => lerp(0.036, 0.02, clamp((t - 0.3) / 0.7, 0, 1)), 10, () => white);
    goldBall(pts[pts.length - 1], 0.034);
    gGold.merge(new THREE.LatheGeometry([[0.12, 0], [0.11, 0.03], [0.065, 0.055], [0.045, 0.1], [0.036, 0.13]].map(p => new THREE.Vector2(p[0], p[1])), 14), M(hookPos.x, 0, hookPos.z), white);
    for (const y of [0.4, 0.84]) gGold.merge(new THREE.TorusGeometry(0.046, 0.015, 8, 16), M(hookPos.x, y, hookPos.z, 1, 1, 1, Math.PI / 2, 0, 0), white);
  }

  // ---------------------------------------------------------------- E. 手すり（縁石・小柱・笠木・親柱）
  const balPos = [];
  {
    const SEGA = 5 * Math.PI / 180, NSEG = 72, RB = 3.08;
    const ok = []; for (let k = 0; k < NSEG; k++) ok.push(!(blockedAt(k * SEGA, RB, 0.24, 0.2) || blockedAt((k + 1) * SEGA, RB, 0.24, 0.2) || blockedAt((k + 0.5) * SEGA, RB, 0.24, 0.2)));
    const postAt = new Set();
    for (let k = 0; k < NSEG; k++) {
      if (!ok[k]) continue;
      const a0 = k * SEGA, a1 = (k + 1) * SEGA;
      gStatic.prism(sector(2.97, 3.2, a0, a1), mapT, -0.01, 0.1, stone('#d9c9b2', 0.04), { top: true });
      gStatic.prism(sector(2.985, 3.175, a0, a1), mapT, 0.6, 0.66, stone('#eadcc6', 0.03), { top: true, bottom: true });
      gStatic.prism(sector(3.02, 3.14, a0, a1), mapT, 0.66, 0.695, stone('#f0e4d0', 0.03), { top: true });
      if (!ok[(k + NSEG - 1) % NSEG]) postAt.add(k);              // 途切れの端
      if (!ok[(k + 1) % NSEG]) postAt.add(k + 1);
      if (k % 9 === 4 && ok[(k + NSEG - 1) % NSEG]) postAt.add(k);
    }
    for (let k = 0; k < NSEG; k++) if (ok[k]) balPos.push((k + 0.5) * SEGA);
    for (const k of postAt) {
      const a = k * SEGA, x = TC.x + Math.cos(a) * RB, z = TC.z + Math.sin(a) * RB;
      const gate = inSlot(x, z, 0.75);
      const h = gate ? 1.02 : 0.8;
      gStatic.box(M(x, h / 2, z, 0.22, h, 0.22, 0, -a, 0), stone('#e4d5be', 0.04));
      gStatic.box(M(x, h + 0.03, z, 0.28, 0.06, 0.28, 0, -a, 0), stone('#f0e4d0', 0.03));
      if (gate) {
        // 門柱: 金の星
        const out = new V3(Math.cos(a), 0, Math.sin(a)), tan = new V3(-Math.sin(a), 0, Math.cos(a));
        gGold.prism(starPoly(0.15, 0.064), (u, v, hh) => new V3(x, h + 0.06 + 0.17, z).addScaledVector(tan, u).addScaledVector(out, hh).add(new V3(0, v, 0)), -0.025, 0.025, white, { top: true, bottom: true });
        goldBall(new V3(x, h + 0.075, z), 0.04);
      } else pearl(new V3(x, h + 0.06 + 0.07, z), 0.085);
    }
    // 縁の外側の薄い棚
    for (let k = 0; k < NSEG; k++) { const a0 = k * SEGA, a1 = (k + 1) * SEGA; if (blockedAt(a0, 3.3, 0.02, 0.0) || blockedAt(a1, 3.3, 0.02, 0.0)) continue; gStatic.prism(sector(3.18, 3.44, a0, a1), mapT, -0.075, -0.005, stone('#e2d3bc', 0.03), { top: true, bottom: true }); }
  }
  const balGeo = new THREE.LatheGeometry([[0.05, 0], [0.052, 0.03], [0.03, 0.07], [0.028, 0.12], [0.056, 0.21], [0.062, 0.27], [0.04, 0.36], [0.028, 0.42], [0.031, 0.46], [0.052, 0.485], [0.05, 0.5]].map(p => new THREE.Vector2(p[0], p[1])), 8);
  const uniqBal = [...new Set(balPos.map(a => a.toFixed(5)))].map(Number);
  const balusters = new THREE.InstancedMesh(balGeo, blockMat, uniqBal.length);
  uniqBal.forEach((a, k) => { balusters.setMatrixAt(k, M(TC.x + Math.cos(a) * 3.08, 0.1, TC.z + Math.sin(a) * 3.08, 1, 1, 1, 0, rnd() * 6, 0)); balusters.setColorAt(k, stone('#eadcc6', 0.04)); });
  balusters.castShadow = true; balusters.receiveShadow = true; group.add(balusters);

  // ---------------------------------------------------------------- F. 石ブロック（塔本体と小塔）: 面取りした立体の石を積む
  const blockGeo = (() => {
    const g = new Geo(), b = 0.07, w = C('#ffffff');
    const f = (x, y) => new V3(x * (0.5 - b), y * (0.5 - b * 1.6), 0.5), s = (x, y) => new V3(x * 0.5, y * 0.5, 0.5 - b * 1.2), k = (x, y) => new V3(x * 0.5, y * 0.5, -0.5);
    g.quad(f(-1, -1), f(1, -1), f(1, 1), f(-1, 1), w);
    g.quad(s(-1, -1), s(1, -1), f(1, -1), f(-1, -1), w); g.quad(s(1, -1), s(1, 1), f(1, 1), f(1, -1), w);
    g.quad(s(1, 1), s(-1, 1), f(-1, 1), f(1, 1), w); g.quad(s(-1, 1), s(-1, -1), f(-1, -1), f(-1, 1), w);
    g.quad(k(-1, -1), k(1, -1), s(1, -1), s(-1, -1), w); g.quad(k(1, -1), k(1, 1), s(1, 1), s(1, -1), w);
    g.quad(k(1, 1), k(-1, 1), s(-1, 1), s(1, 1), w); g.quad(k(-1, 1), k(-1, -1), s(-1, -1), s(-1, 1), w);
    return g.build();
  })();
  const blocksUp = [], blocksLow = [];
  const DOOR_A = Math.atan2(TC.z - TUR.z, TC.x - TUR.x), WIN_A = 80 * Math.PI / 180;
  const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
  {
    const tints = ['#dcc9ad', '#d3bea4', '#e2d0b8', '#cdb9a2', '#d9c2b0'];
    // 塔本体
    const NB = 24, RH = 0.46;
    for (let row = 0; row < 26; row++) {
      const yTop = -0.02 - row * RH, corn = row === 0;
      for (let k = 0; k < NB; k++) {
        const a = (k + (row % 2) * 0.5 + 0.13) / NB * Math.PI * 2, rad = TR + (corn ? 0.1 : 0) - 0.17 + rr(-0.012, 0.022);
        const x = TC.x + Math.cos(a) * rad, z = TC.z + Math.sin(a) * rad;
        if (inTurret(x, z, -0.1)) continue;
        if (inSlot(x, z, 0.3)) { const [H] = toSlot(x, z); if (yTop > slotFloorY(H) - 0.12) continue; }
        const m = M(x, yTop - RH / 2, z, 0.845, corn ? RH * 0.9 : RH * 0.955, 0.34, 0, Math.PI / 2 - a, 0);
        (yTop > -2.6 ? blocksUp : blocksLow).push({ m, c: stone(corn ? '#e8dac4' : tints[(row * 7 + k * 3) % tints.length], 0.07) });
      }
    }
    // 小塔
    const NT = 14, TH = 0.36;
    for (let row = 0; row < 40; row++) {
      const yTop = TUR_TOP - 0.1 - row * TH;
      for (let k = 0; k < NT; k++) {
        const a = (k + (row % 2) * 0.5) / NT * Math.PI * 2, rad = TUR_R - 0.13 + rr(-0.01, 0.015);
        const x = TUR.x + Math.cos(a) * rad, z = TUR.z + Math.sin(a) * rad;
        if (yTop < 0.2 && Math.hypot(x - TC.x, z - TC.z) < TR - 0.2) continue;
        if (Math.abs(angDiff(a, DOOR_A)) < 0.36 && yTop < 2.0 && yTop > 0) continue;
        if (Math.abs(angDiff(a, WIN_A)) < 0.19 && yTop < 1.9 && yTop - TH > 1.02) continue;
        const m = M(x, yTop - TH / 2, z, 0.57, TH * 0.95, 0.26, 0, Math.PI / 2 - a, 0);
        (yTop > -2.6 ? blocksUp : blocksLow).push({ m, c: stone(tints[(row * 5 + k * 2) % tints.length], 0.07) });
      }
    }
  }
  const mkBlocks = (list, mat, shadow) => { const im = new THREE.InstancedMesh(blockGeo, mat, list.length); list.forEach((b, k) => { im.setMatrixAt(k, b.m); im.setColorAt(k, b.c); }); im.castShadow = shadow; im.receiveShadow = shadow; im.frustumCulled = false; group.add(im); return im; };
  mkBlocks(blocksUp, blockMat, true); mkBlocks(blocksLow, blockLowMat, false);

  // ---------------------------------------------------------------- G. 小塔: 扉・窓・軒・瓦屋根・頂華・旗・ランタン・蔦
  const ivy = [];                       // 葉と花を付ける場所（樹のモジュールが実体化する）
  let lanternPos = null, lanternLight = null;
  const roofR = (y) => { const t = clamp((y - TUR_TOP) / (APEX - TUR_TOP), 0, 1); return 1.72 * Math.pow(1 - t, 1.5) * (1 - 0.25 * t) + 0.03 + 0.1 * Math.exp(-t * 14); };
  const tiles = [];
  {
    const out = (a) => new V3(Math.cos(a), 0, Math.sin(a)), tanv = (a) => new V3(-Math.sin(a), 0, Math.cos(a)), up = new V3(0, 1, 0);
    // 扉（アーチ形の板戸）
    {
      const o = out(DOOR_A), t = tanv(DOOR_A), base = new V3(TUR.x, 0.02, TUR.z).addScaledVector(o, TUR_R - 0.12);
      const mapD = (x, y, h) => base.clone().addScaledVector(t, x).addScaledVector(up, y).addScaledVector(o, h);
      const W = 0.37, yA = 1.32, top = (x) => yA + Math.sqrt(Math.max(W * W - x * x, 0));
      for (let k = 0; k < 6; k++) {
        const x0 = -W + k * W / 3 + 0.004, x1 = -W + (k + 1) * W / 3 - 0.004, xm = (x0 + x1) / 2;
        gWood.prism([[x0, 0], [x1, 0], [x1, top(x1)], [xm, top(xm)], [x0, top(x0)]], mapD, 0, 0.05, stone('#8a5636', 0.12), { top: true });
      }
      gWood.box(basisBox(mapD(0, 0.45, 0.055), t, up, o, W * 2, 0.07, 0.015), C('#3a3030'));
      gWood.box(basisBox(mapD(0, 1.2, 0.055), t, up, o, W * 2, 0.07, 0.015), C('#3a3030'));
      gGold.merge(new THREE.TorusGeometry(0.055, 0.012, 6, 14), basisBox(mapD(0.2, 0.85, 0.075), t, up, o, 1, 1, 1), white);
      // 石のアーチ枠
      for (let k = 0; k <= 8; k++) { const f = k / 8 * Math.PI, c = mapD(Math.cos(f) * 0.47, yA + Math.sin(f) * 0.47, 0.06); const X = t.clone().multiplyScalar(-Math.sin(f)).addScaledVector(up, Math.cos(f)), Y = t.clone().multiplyScalar(Math.cos(f)).addScaledVector(up, Math.sin(f)); gStatic.box(basisBox(c, X, Y, o, 0.19, 0.2, 0.3), stone('#efe2cc', 0.04)); }
      for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) gStatic.box(basisBox(mapD(sx * 0.47, 0.165 + k * 0.33, 0.06), t, up, o, 0.2, 0.32, 0.3), stone('#efe2cc', 0.04));
      gStatic.box(basisBox(mapD(0, 0.0, 0.2), t, up, o, 1.2, 0.08, 0.5), stone('#e4d6c0', 0.03));   // 敷居
    }
    // 窓（夜に灯る）と花台
    {
      const o = out(WIN_A), t = tanv(WIN_A), base = new V3(TUR.x, 1.1, TUR.z).addScaledVector(o, TUR_R - 0.1);
      const mapW = (x, y, h) => base.clone().addScaledVector(t, x).addScaledVector(up, y).addScaledVector(o, h);
      const W = 0.19, yA = 0.42, poly = [[-W, 0], [W, 0], [W, yA]];
      for (let k = 1; k < 6; k++) { const f = k / 6 * Math.PI; poly.push([Math.cos(f) * W, yA + Math.sin(f) * W]); }
      poly.push([-W, yA]);
      gGlow.prism(poly, mapW, 0, 0.02, white, { top: true });
      gWood.box(basisBox(mapW(0, 0.33, 0.035), t, up, o, 0.02, 0.62, 0.02), C('#5a3b28')); gWood.box(basisBox(mapW(0, 0.3, 0.035), t, up, o, 0.38, 0.02, 0.02), C('#5a3b28'));
      for (let k = 0; k <= 6; k++) { const f = k / 6 * Math.PI, c = mapW(Math.cos(f) * 0.25, yA + Math.sin(f) * 0.25, 0.05); const X = t.clone().multiplyScalar(-Math.sin(f)).addScaledVector(up, Math.cos(f)), Y = t.clone().multiplyScalar(Math.cos(f)).addScaledVector(up, Math.sin(f)); gStatic.box(basisBox(c, X, Y, o, 0.14, 0.12, 0.26), stone('#efe2cc', 0.04)); }
      for (const sx of [-1, 1]) for (let k = 0; k < 2; k++) gStatic.box(basisBox(mapW(sx * 0.25, 0.1 + k * 0.21, 0.05), t, up, o, 0.12, 0.2, 0.26), stone('#efe2cc', 0.04));
      gStatic.box(basisBox(mapW(0, -0.05, 0.14), t, up, o, 0.66, 0.07, 0.3), stone('#e4d6c0', 0.03));
      gWood.box(basisBox(mapW(0, 0.04, 0.2), t, up, o, 0.56, 0.11, 0.14), C('#7a4c33'));
      for (let k = 0; k < 9; k++) ivy.push({ p: mapW(rr(-0.25, 0.25), 0.12 + rr(0, 0.1), 0.2 + rr(-0.05, 0.08)), n: new V3(rr(-0.4, 0.4), 1, rr(-0.2, 0.6)).normalize(), s: rr(0.07, 0.1), flower: k % 3 !== 0, tint: k % 2 });
    }
    // 軒と屋根の下地
    gStatic.merge(new THREE.LatheGeometry([[1.28, 2.16], [1.4, 2.2], [1.5, 2.27], [1.52, 2.33], [1.3, 2.36]].map(p => new THREE.Vector2(p[0], p[1])), 28), M(TUR.x, 0, TUR.z), C('#efe2cc'));
    const under = []; for (let k = 0; k <= 16; k++) { const y = lerp(TUR_TOP, APEX - 0.02, k / 16); under.push(new THREE.Vector2(Math.max(roofR(y) - 0.045, 0.004), y)); }
    under.unshift(new THREE.Vector2(1.25, TUR_TOP + 0.02));
    gWood.merge(new THREE.LatheGeometry(under, 24), M(TUR.x, 0, TUR.z), C('#6a4660'));
    // 瓦（うろこ状に重ねる）
    const ROWS = 19, cLo = C('#d4668f'), cHi = C('#8a66c4'), cT = new THREE.Color();
    for (let i = 0; i < ROWS; i++) {
      const t = i / ROWS * 0.965, y = TUR_TOP + (APEX - TUR_TOP) * t, r = roofR(y), dy = 0.05, dr = roofR(y + dy) - r;
      const n = Math.max(5, Math.round(Math.PI * 2 * r / 0.3)), wdt = Math.PI * 2 * r / n * 1.1, len = 0.42 * (1 - 0.25 * t);
      for (let k = 0; k < n; k++) {
        const a = (k + (i % 2) * 0.5) / n * Math.PI * 2, o = out(a), tg = tanv(a).negate();
        const upS = o.clone().multiplyScalar(dr).addScaledVector(up, dy).normalize();
        let nr = new V3().crossVectors(tg, upS).normalize(); if (nr.dot(o) < 0) nr.negate();
        const upT = upS.clone().addScaledVector(nr, -0.11).normalize(); nr = new V3().crossVectors(tg, upT).normalize(); if (nr.dot(o) < 0) nr.negate();
        const pos = new V3(TUR.x, y - 0.02, TUR.z).addScaledVector(o, r + 0.012);
        cT.copy(cLo).lerp(cHi, clamp(t * 1.15 + rr(-0.12, 0.12), 0, 1)); const hsl = {}; cT.getHSL(hsl); cT.setHSL(hsl.h, hsl.s, hsl.l * rr(0.82, 1.14));
        tiles.push({ m: new THREE.Matrix4().makeBasis(tg.clone().multiplyScalar(wdt), upT.clone().multiplyScalar(len), nr.clone().multiplyScalar(0.04)).setPosition(pos), c: cT.clone() });
      }
    }
    // 頂華と旗
    const apex = new V3(TUR.x, APEX, TUR.z);
    goldBall(apex.clone().add(new V3(0, 0.02, 0)), 0.13);
    gGold.merge(new THREE.ConeGeometry(0.035, 0.9, 8), M(apex.x, APEX + 0.55, apex.z), white);
    goldBall(apex.clone().add(new V3(0, 1.02, 0)), 0.045);
    // ランタン（腕木に吊るす）
    {
      const LA = 55 * Math.PI / 180, o = out(LA);
      const root = new V3(TUR.x, 2.02, TUR.z).addScaledVector(o, TUR_R - 0.02), pts = [];
      for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push(root.clone().addScaledVector(o, 0.56 * t).add(new V3(0, 0.1 * Math.sin(t * Math.PI), 0))); }
      for (let k = 1; k <= 8; k++) { const f = -Math.PI / 2 + k / 8 * Math.PI * 1.5; pts.push(root.clone().addScaledVector(o, 0.56 + Math.cos(f) * 0.06 * (1 - k / 14)).add(new V3(0, 0.06 + Math.sin(f) * 0.06 * (1 - k / 14), 0))); }
      tube(gGold, pts, () => 0.018, 6, () => white);
      const hang = root.clone().addScaledVector(o, 0.5);
      tube(gGold, [hang.clone().add(new V3(0, 0.02, 0)), hang.clone().add(new V3(0, -0.16, 0))], () => 0.007, 5, () => white, { capEnd: false });
      const lc = hang.clone().add(new V3(0, -0.33, 0)); lanternPos = lc;
      gGold.merge(new THREE.ConeGeometry(0.105, 0.09, 6), M(lc.x, lc.y + 0.16, lc.z), white);
      gGold.merge(new THREE.CylinderGeometry(0.085, 0.07, 0.025, 6), M(lc.x, lc.y - 0.125, lc.z), white);
      for (let k = 0; k < 6; k++) { const f = k / 6 * Math.PI * 2; gGold.box(M(lc.x + Math.cos(f) * 0.078, lc.y, lc.z + Math.sin(f) * 0.078, 0.012, 0.25, 0.012), white); }
      gGlow.merge(new THREE.CylinderGeometry(0.066, 0.06, 0.23, 8), M(lc.x, lc.y, lc.z), white);
      lanternLight = new THREE.PointLight(0xffb060, 0, 9, 1.8); lanternLight.position.copy(lc).addScaledVector(o, 0.1); group.add(lanternLight);
    }
    // 蔦: 小塔の壁を這う蔓 + 葉と花の場所
    const vineCol = C('#5c6d3a');
    for (let v = 0; v < 5; v++) {
      const a0 = DOOR_A + [0.75, 1.25, -0.8, 1.75, -1.35][v], ph = rnd() * 6, top = [2.2, 1.9, 2.25, 2.1, 1.6][v], dr = rr(-0.12, 0.12), pts = [];
      for (let k = 0; k <= 26; k++) {
        const y = 0.04 + (top - 0.04) * k / 26, a = a0 + 0.22 * Math.sin(y * 2.1 + ph) + dr * y;
        const p = new V3(TUR.x + Math.cos(a) * (TUR_R + 0.035), y, TUR.z + Math.sin(a) * (TUR_R + 0.035)); pts.push(p);
        if (k > 1) for (let j = 0; j < 3; j++) {
          const o = out(a), tg = tanv(a), side = rr(-1, 1);
          ivy.push({ p: p.clone().addScaledVector(tg, side * rr(0.03, 0.2)).addScaledVector(up, rr(-0.06, 0.06)).addScaledVector(o, rr(0.01, 0.05)), n: o.clone().addScaledVector(tg, side * 0.5).addScaledVector(up, rr(0.1, 0.7)).normalize(), s: rr(0.075, 0.12), flower: rnd() < 0.13, tint: v % 2 });
        }
      }
      tube(gStatic, pts, (t) => 0.02 * (1 - 0.6 * t), 5, () => vineCol, { capEnd: true });
    }
  }
  // 瓦の形: 下端が丸い厚みのある板（単位: 幅x[-.5,.5], 長さy[0,1], 厚みz[0,1]）
  const tileGeo = (() => { const g = new Geo(), w = C('#ffffff'); g.prism([[-0.5, 0.28], [-0.43, 0.1], [-0.26, 0.0], [0.26, 0.0], [0.43, 0.1], [0.5, 0.28], [0.5, 1], [-0.5, 1]], (x, y, h) => new V3(x, y, h), 0, 1, w, { top: true }); return g.build(); })();
  const tileMesh = new THREE.InstancedMesh(tileGeo, roofMat, tiles.length);
  tiles.forEach((t, k) => { tileMesh.setMatrixAt(k, t.m); tileMesh.setColorAt(k, t.c); });
  tileMesh.castShadow = true; group.add(tileMesh);
  // 旗（風になびく細長い三角旗）
  {
    const fg = new THREE.PlaneGeometry(0.95, 0.34, 16, 3); fg.translate(0.475, 0, 0);
    const p = fg.attributes.position; for (let k = 0; k < p.count; k++) { const x = p.getX(k); p.setY(k, p.getY(k) * (1 - 0.82 * x / 0.95)); }
    const flag = new THREE.Mesh(fg, flagMat); flag.position.set(TUR.x, APEX + 0.78, TUR.z);
    flag.rotation.y = Math.atan2(-G.wind.z, G.wind.x); flag.castShadow = false; group.add(flag);
  }

  // ---------------------------------------------------------------- メッシュ化
  const add = (geo, mat, cast, recv) => { if (!geo.count) return null; const m = new THREE.Mesh(geo.build(), mat); m.castShadow = cast; m.receiveShadow = recv; group.add(m); return m; };
  add(gFloor, stoneMat, false, true);
  add(gStatic, stoneMat, true, true);
  add(gCore, stoneMat, false, true);
  add(gCoreLow, coreLowMat, false, false);
  add(gGold, goldMat, true, false);
  add(gPearl, pearlMat, true, false);
  add(gWood, woodMat, true, true);
  add(gGlow, glowMat, false, false);

  function update(dt) {
    const night = atmo.u.uNight.value;
    glowMat.emissiveIntensity = 0.5 + 9.0 * night;
    if (lanternLight) lanternLight.intensity = 7.0 * night * (0.92 + 0.08 * Math.sin(G.time * 9.0) * Math.sin(G.time * 5.3));
  }
  const tris = gFloor.triangles + gStatic.triangles + gCore.triangles + gCoreLow.triangles + gGold.triangles + gPearl.triangles + gWood.triangles + gGlow.triangles
    + (blocksUp.length + blocksLow.length) * 18 + uniqBal.length * 160 + tiles.length * tileGeo.index.count / 3 + 96;
  return {
    hookPos, update, ivy, lanternPos,
    slot: { P, toSlot, inSlot, floorY: slotFloorY, s0: SLOT_S0, halfWidth: SLOT_W },
    triangles: tris,
  };
}

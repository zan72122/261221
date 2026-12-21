// Princess hair: swept-back golden cap (built from the head grid), face-framing tendrils made of real strands,
// a long simulated three-strand braid with flowers, and a satin bow.
import { THREE, makeMat, lin, setCast } from '../core.js';
import { J, BI, BRAID_N, BRAID_SEG } from './skel.js';
import { SK } from './params.js';
import { mergeGeos } from './body.js';

const DEG = Math.PI / 180;
const HAIR_BRDF = /* glsl */`
// Kajiya-Kay style dual lobe along s.T ; s.x.x / s.x.y = lobe shifts, s.trans = back-light glow
vec3 evalLight(Surf s, vec3 L, vec3 V, vec3 rad){
  float nl = dot(s.N, L);
  float w = clamp((nl + 0.5) / 1.5, 0.0, 1.0);
  vec3 outc = s.albedo * w * 0.80;
  vec3 H = normalize(L + V);
  vec3 T1 = normalize(s.T + s.N * s.x.x), T2 = normalize(s.T + s.N * s.x.y);
  float t1 = dot(T1, H), t2 = dot(T2, H);
  float sp1 = pow(max(1.0 - t1 * t1, 0.0), 60.0), sp2 = pow(max(1.0 - t2 * t2, 0.0), 11.0);
  float vis = smoothstep(-0.30, 0.35, nl);
  outc += (vec3(1.0, 0.94, 0.80) * sp1 * 0.30 + s.albedo * sp2 * 0.85) * vis * s.spec;
  outc += s.trans * pow(clamp(dot(-L, V) * 0.5 + 0.5, 0.0, 1.0), 2.5) * (1.0 - 0.6 * abs(nl));
  return outc * rad;
}
vec3 evalLightCheap(Surf s, vec3 L, vec3 V, vec3 rad){
  float nl = dot(s.N, L);
  vec3 outc = s.albedo * clamp((nl + 0.5) / 1.5, 0.0, 1.0) * 0.8;
  vec3 H = normalize(L + V); float t2 = dot(s.T, H);
  outc += s.albedo * pow(max(1.0 - t2 * t2, 0.0), 11.0) * 0.5 * smoothstep(-0.3, 0.35, nl) * s.spec;
  return outc * rad;
}
vec3 evalAmbient(Surf s, vec3 V){
  vec3 amb = mix(uAmbGround, uAmbSky, s.N.y * 0.5 + 0.5);
  float nv = max(dot(s.N, V), 0.0);
  vec3 c = s.albedo * (amb + uHairFill * (0.4 + 0.6 * nv)) * s.ao;
  float tv = dot(s.T, V);
  c += s.albedo * pow(max(1.0 - tv * tv, 0.0), 8.0) * (amb + uHairFill) * 0.5 * s.ao;
  return c;
}
`;
const HAIR_COL = `vec3(0.70, 0.43, 0.105)`, HAIR_ROOT = `vec3(0.40, 0.22, 0.05)`, HAIR_TIP = `vec3(0.86, 0.60, 0.20)`;
const hairUniforms = { uHairFill: { value: lin(0xffe6d8, 0.14) }, uSway: { value: new THREE.Vector3() } };

function hairMat(kind) {
  // kind: 'cap' | 'strand' | 'braid'
  return makeMat({
    name: 'hair-' + kind, shq: 1, shFloor: 0.30, brdf: HAIR_BRDF, side: kind === 'cap' ? THREE.FrontSide : THREE.DoubleSide,
    alphaToCoverage: kind === 'cap',
    uniforms: hairUniforms,
    defines: { ['HAIR_' + kind.toUpperCase()]: 1 },
    vertPars: /* glsl */`
      attribute vec3 aTan; attribute vec4 aHair;     // aHair: x = along (0 root..1 tip), y = across / random, z = mask, w = sway weight
      varying vec3 vTan; varying vec4 vHair; uniform vec3 uSway;
    `,
    vertMain: /* glsl */`
      vHair = aHair; vTan = aTan;
      #ifdef HAIR_STRAND
        transformed += uSway * aHair.w + vec3(sin(uTime * 1.3 + aHair.y * 20.0), 0.0, cos(uTime * 1.1 + aHair.y * 31.0)) * 0.0016 * aHair.w;
      #endif
    `,
    vertPost: /* glsl */`
      #ifdef USE_SKINNING
        vTan = (skinMatrix * vec4(aTan, 0.0)).xyz;
      #endif
      vTan = normalize(mat3(modelMatrix) * vTan);
    `,
    fragPars: `varying vec3 vTan; varying vec4 vHair; uniform vec3 uHairFill;`,
    surface: /* glsl */`
      float along = vHair.x, acr = vHair.y;
      #ifdef HAIR_CAP
        float n1 = vnoise2(vec2(acr * 220.0, along * 5.0)), n2 = vnoise2(vec2(acr * 900.0, along * 9.0 + 3.0));
        float mask = vHair.z;
        s.alpha = smoothstep(0.30, 0.62, mask + (n2 - 0.5) * 0.55 + (n1 - 0.5) * 0.25);
        if (s.alpha < 0.02) discard;
        float strand = n1 * 0.6 + n2 * 0.4;
        vec3 col = mix(${HAIR_ROOT}, ${HAIR_COL}, smoothstep(0.0, 0.35, along));
        s.ao = mix(0.55, 1.0, smoothstep(0.2, 0.9, strand)) * mix(0.7, 1.0, smoothstep(0.3, 1.0, mask));
        // bend the normal across the strands so the locks read as rounded clumps
        vec3 B = normalize(cross(s.N, vTan));
        s.N = normalize(s.N + B * (strand - 0.5) * 0.9);
      #else
        float n1 = hash11(floor(acr * 64.0) + 3.0);
        float strand = n1;
        vec3 col = mix(${HAIR_COL}, ${HAIR_TIP}, smoothstep(0.3, 1.0, along));
        #ifdef HAIR_BRAID
          float g = vnoise2(vec2(vUv.x * 60.0, vUv.y * 3.0)), g2 = vnoise2(vec2(vUv.x * 230.0, vUv.y * 5.0));
          strand = g * 0.6 + g2 * 0.4;
          vec3 B = normalize(cross(s.N, vTan));
          s.N = normalize(s.N + B * (strand - 0.5) * 1.1);
          s.ao = mix(0.35, 1.0, vHair.z) * mix(0.7, 1.0, strand);
        #endif
      #endif
      col *= 0.80 + 0.40 * strand;
      s.albedo = col; s.T = normalize(vTan); s.rough = 0.5; s.spec = 1.0;
      s.x = vec4(-0.10 + 0.25 * (strand - 0.5), 0.22 + 0.25 * (strand - 0.5), 0.0, 0.0);
      s.trans = col * vec3(1.0, 0.85, 0.6) * 0.55;
    `,
    depthTest: kind === 'cap' ? `if (vHair.z < 0.45) discard;` : '',
    vertParsDepth: true,
  });
}

// hairline as in tools/bake_head.mjs (mm above head centre as a function of |azimuth| in degrees)
const HL = [[0, 71], [20, 70], [38, 64], [52, 50], [62, 30], [70, 8], [76, -14], [84, -22], [92, -8], [100, 6], [112, -6], [125, -38], [140, -60], [160, -72], [180, -76]];
function hairlineY(th) { for (let i = 1; i < HL.length; i++) if (th <= HL[i][0]) { const t = (th - HL[i - 1][0]) / (HL[i][0] - HL[i - 1][0]); return HL[i - 1][1] + (HL[i][1] - HL[i - 1][1]) * t; } return -76; }
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function buildCap(head, headBone) {
  const { NU, NV, pos, nrm, paint } = head;
  const hc = SK.headCenter, hp = J.head;
  let rMax = 0;
  for (let i = 0; i < NV; i++) for (let j = 0; j < NU; j += 4) if (paint[(i * NU + j) * 4 + 2] > 6) rMax = i;
  rMax = Math.min(NV - 1, rMax + 3);
  const rows = [], cols = [];
  for (let i = 0; i <= rMax; i += 2) rows.push(i); for (let j = 0; j < NU; j += 2) cols.push(j); if (cols[cols.length - 1] !== NU - 1) cols.push(NU - 1);
  const R = rows.length, C = cols.length, n = R * C;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), T = new Float32Array(n * 3), H = new Float32Array(n * 4);
  const tie = new THREE.Vector3(J.tie[0] - hc[0], J.tie[1] - hc[1], J.tie[2] - hc[2] + 0.006);
  const a = tie.clone().normalize();
  // flow origin slightly to her right so the front sweeps diagonally
  const a2 = new THREE.Vector3(0.10, 0.02, 0).add(a).normalize();
  const e1 = new THREE.Vector3(1, 0, 0).addScaledVector(a2, -a2.x).normalize(), e2 = new THREE.Vector3().crossVectors(a2, e1);
  const v = new THREE.Vector3(), nn = new THREE.Vector3(), d = new THREE.Vector3();
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const src = rows[r] * NU + cols[c], o = r * C + c;
    v.set(pos[src * 3] - hc[0], pos[src * 3 + 1] - hc[1], pos[src * 3 + 2] - hc[2]);      // relative to head centre (m)
    nn.set(nrm[src * 3], nrm[src * 3 + 1], nrm[src * 3 + 2]);
    d.copy(v).normalize();
    const th = Math.abs(Math.atan2(v.x, v.z)) / DEG;
    const dist = v.y * 1000 - hairlineY(th);                      // mm above the hairline
    const m = paint[src * 4 + 2] / 255;
    // volume
    let t = 0.0055;
    t += 0.0150 * sstep(0.55, 0.97, d.dot(_front)) ;                 // lifted front
    t += 0.0060 * sstep(0.2, 0.95, d.y);                             // crown
    t += 0.0100 * sstep(0.55, 0.98, d.dot(a));                       // gathered towards the tie
    t += 0.0030 * sstep(0.5, 1.0, Math.abs(d.x));
    const ramp = sstep(-3, th < 60 ? 20 : 12, dist);
    t *= ramp;
    const phi = Math.atan2(d.dot(e2), d.dot(e1)), theta = Math.acos(Math.min(1, Math.max(-1, d.dot(a2))));
    const clump = Math.sin(phi * 17 + 2.2 * Math.sin(theta * 3.1)) * 0.6 + Math.sin(phi * 41 + theta * 5.0) * 0.4;
    t += 0.0017 * clump * ramp * sstep(0.12, 0.5, theta);
    const dir = nn.clone().multiplyScalar(0.75).addScaledVector(d, 0.25).normalize();
    P[o * 3] = v.x + dir.x * t + hc[0] - hp[0]; P[o * 3 + 1] = v.y + dir.y * t + hc[1] - hp[1]; P[o * 3 + 2] = v.z + dir.z * t + hc[2] - hp[2];
    H[o * 4] = sstep(0, 0.9, 1 - theta / 2.6); H[o * 4 + 1] = phi / (2 * Math.PI) + 0.5; H[o * 4 + 2] = Math.min(m, sstep(-4, 3, dist)); H[o * 4 + 3] = 0;
    // "along" grows from the hairline towards the tie
    H[o * 4] = sstep(0, 55, dist) * 0.6 + 0.4 * (1 - Math.min(1, theta / 2.4));
  }
  const idx = new Uint32Array((R - 1) * (C - 1) * 6); let k = 0;
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) { const A = r * C + c, B = A + 1, Cc = A + C, D = Cc + 1; idx[k++] = A; idx[k++] = Cc; idx[k++] = B; idx[k++] = B; idx[k++] = Cc; idx[k++] = D; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const NA = g.attributes.normal.array;
  // weld normals across the seam and at the pole
  for (let r = 0; r < R; r++) { const A = r * C, B = r * C + C - 1; for (let q = 0; q < 3; q++) { const s = NA[A * 3 + q] + NA[B * 3 + q]; NA[A * 3 + q] = s; NA[B * 3 + q] = s; } }
  for (let c = 0; c < C; c++) { NA[c * 3] = 0; NA[c * 3 + 1] = 1; NA[c * 3 + 2] = 0; }
  for (let o = 0; o < n; o++) {
    nn.set(NA[o * 3], NA[o * 3 + 1], NA[o * 3 + 2]).normalize(); NA[o * 3] = nn.x; NA[o * 3 + 1] = nn.y; NA[o * 3 + 2] = nn.z;
    d.copy(a2).addScaledVector(nn, -a2.dot(nn)); if (d.lengthSq() < 1e-6) d.set(0, -1, 0); d.normalize();
    T[o * 3] = d.x; T[o * 3 + 1] = d.y; T[o * 3 + 2] = d.z;
  }
  g.setAttribute('aTan', new THREE.BufferAttribute(T, 3)); g.setAttribute('aHair', new THREE.BufferAttribute(H, 4));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.07, 0), 0.3);
  const mesh = new THREE.Mesh(g, hairMat('cap'));
  setCast(mesh, { moon: true });
  headBone.add(mesh);
  return mesh;
}
const _front = new THREE.Vector3(0, 0.80, 0.60).normalize();

// ---- generic strand tubes -------------------------------------------------------------------------------
// curves: [{ pts:[Vector3...], r:(s)=>radius, rnd, sway:(s)=>w, skin?:(s)=>[boneA, boneB, wB] }]
function tubeGeo(curves, sides = 4, withSkin = false) {
  let nv = 0, ni = 0;
  for (const c of curves) { nv += c.pts.length * sides; ni += (c.pts.length - 1) * sides * 6; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), T = new Float32Array(nv * 3), H = new Float32Array(nv * 4), UV = new Float32Array(nv * 2), I = new Uint32Array(ni);
  const SI = withSkin ? new Uint8Array(nv * 4) : null, SW = withSkin ? new Float32Array(nv * 4) : null;
  let vo = 0, io = 0;
  const t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3();
  for (const c of curves) {
    const m = c.pts.length;
    n.set(0.31, 0.2, 0.93);
    for (let i = 0; i < m; i++) {
      const p = c.pts[i]; const s = i / (m - 1);
      t.copy(c.pts[Math.min(i + 1, m - 1)]).sub(c.pts[Math.max(i - 1, 0)]).normalize();
      if (c.out) { n.crossVectors(c.out[i], t); if (n.lengthSq() < 1e-8) n.set(1, 0, 0); n.normalize(); } else n.addScaledVector(t, -n.dot(t)).normalize();
      b.crossVectors(t, n);
      const r = c.r(s); const ell = c.ell || 1;
      for (let k = 0; k < sides; k++) {
        const a = k / sides * Math.PI * 2 + (c.twist ? c.twist(s) : 0); const ca = Math.cos(a), sa = Math.sin(a);
        q.copy(n).multiplyScalar(ca * r).addScaledVector(b, sa * r * ell);
        const o = vo + i * sides + k;
        P[o * 3] = p.x + q.x; P[o * 3 + 1] = p.y + q.y; P[o * 3 + 2] = p.z + q.z;
        q.copy(n).multiplyScalar(ca * ell).addScaledVector(b, sa).normalize();
        N[o * 3] = q.x; N[o * 3 + 1] = q.y; N[o * 3 + 2] = q.z;
        T[o * 3] = t.x; T[o * 3 + 1] = t.y; T[o * 3 + 2] = t.z;
        H[o * 4] = s; H[o * 4 + 1] = c.rnd || 0; H[o * 4 + 2] = c.ao ? c.ao(s) : 1; H[o * 4 + 3] = c.sway ? c.sway(s) : 0;
        UV[o * 2] = k / sides + (c.rnd || 0); UV[o * 2 + 1] = s * (c.len || 1);
        if (withSkin) { const sk = c.skin(s); SI[o * 4] = sk[0]; SI[o * 4 + 1] = sk[1]; SW[o * 4] = 1 - sk[2]; SW[o * 4 + 1] = sk[2]; }
      }
      if (i < m - 1) for (let k = 0; k < sides; k++) {
        const a0 = vo + i * sides + k, a1 = vo + i * sides + (k + 1) % sides, b0 = a0 + sides, b1 = a1 + sides;
        I[io++] = a0; I[io++] = a1; I[io++] = b0; I[io++] = a1; I[io++] = b1; I[io++] = b0;
      }
    }
    vo += m * sides;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('aTan', new THREE.BufferAttribute(T, 3)); g.setAttribute('aHair', new THREE.BufferAttribute(H, 4)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  if (withSkin) { g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4)); }
  g.setIndex(new THREE.BufferAttribute(I, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 3);
  return g;
}
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// face-framing tendrils + a few fine wisps along the hairline (head-bone local space)
function buildTendrils(head, headBone) {
  const hc = SK.headCenter, hp = J.head;
  const curves = [];
  const off = new THREE.Vector3(hc[0] - hp[0], hc[1] - hp[1], hc[2] - hp[2]);
  const surf = (thDeg, y) => {      // point on the head surface (head-centre space, metres)
    const { NU, NV, pos } = head; let best = 0, bd = 1e9;
    for (let v = 0; v < NU * NV; v += 3) {
      const x = pos[v * 3] - hc[0], yy = pos[v * 3 + 1] - hc[1], z = pos[v * 3 + 2] - hc[2];
      const th = Math.atan2(x, z) / DEG; const dd = (th - thDeg) * (th - thDeg) * 0.25 + (yy * 1000 - y) * (yy * 1000 - y);
      if (dd < bd) { bd = dd; best = v; }
    }
    return new THREE.Vector3(pos[best * 3] - hc[0], pos[best * 3 + 1] - hc[1], pos[best * 3 + 2] - hc[2]);
  };
  for (const sg of [1, -1]) {
    const root = surf(sg * 64, 22).add(new THREE.Vector3(sg * 0.004, 0, 0.003));
    const NS = 64, M = 24, LEN = sg > 0 ? 0.185 : 0.170;
    for (let k = 0; k < NS; k++) {
      const ox = (rnd() - 0.5), oz = (rnd() - 0.5), ph = rnd() * 6.28, lenK = LEN * (0.8 + 0.3 * rnd());
      const pts = [];
      for (let i = 0; i < M; i++) {
        const s = i / (M - 1);
        const spread = 0.0075 * (0.5 + 1.3 * s);
        const curl = sstep(0.55, 1.0, s); const ca = curl * 4.2 + ph * 0.15;
        const p = new THREE.Vector3(
          root.x + sg * (0.009 * Math.sin(Math.PI * s * 0.9) + 0.004 * s) + ox * spread + sg * 0.014 * curl * Math.sin(ca) + 0.004 * Math.sin(s * 9.0 + ph),
          root.y - lenK * s + 0.010 * curl * (1 - Math.cos(ca)),
          root.z + 0.016 * Math.sin(Math.PI * s * 0.7) + oz * spread + 0.010 * curl * Math.sin(ca * 0.7 + 1.0),
        ).add(off);
        pts.push(p);
      }
      const r0 = 0.00055 + 0.0004 * rnd();
      curves.push({ pts, r: (s) => r0 * (1 - 0.6 * s * s), rnd: rnd(), sway: (s) => s * s });
    }
  }
  // short wisps along the front hairline
  for (let k = 0; k < 70; k++) {
    const th = (rnd() - 0.5) * 120; const y = hairlineY(Math.abs(th)) + 2 + rnd() * 4;
    const root = surf(th, y); const out = root.clone().normalize();
    const M = 7, L = 0.012 + 0.02 * rnd(); const pts = [];
    const side = Math.sign(th) || 1;
    for (let i = 0; i < M; i++) { const s = i / (M - 1); pts.push(root.clone().addScaledVector(out, 0.002 + 0.006 * Math.sin(s * 2.2)).add(new THREE.Vector3(side * 0.006 * s * s + (rnd() - 0.5) * 0.001, L * s * (0.6 + 0.4 * Math.cos(th * DEG)), -0.012 * s * s)).add(off)); }
    curves.push({ pts, r: (s) => 0.00042 * (1 - 0.7 * s), rnd: rnd(), sway: (s) => 0.15 * s });
  }
  const g = tubeGeo(curves, 3);
  const mesh = new THREE.Mesh(g, hairMat('strand'));
  setCast(mesh, {});
  mesh.frustumCulled = false;
  headBone.add(mesh);
  return mesh;
}

// curtain bangs: flattened locks that sweep from the parting across the forehead towards the temples (head-bone local)
function buildBangs(head, headBone) {
  const hc = SK.headCenter, hp = J.head;
  const off = new THREE.Vector3(hc[0] - hp[0], hc[1] - hp[1], hc[2] - hp[2]);
  const { NU, NV, pos, nrm } = head;
  const surf = (thDeg, y, nOut) => {
    let best = 0, bd = 1e9;
    for (let v = 0; v < NU * NV; v += 5) {
      const z = pos[v * 3 + 2] - hc[2]; if (z < -0.03) continue;
      const x = pos[v * 3] - hc[0], yy = pos[v * 3 + 1] - hc[1];
      const th = Math.atan2(x, z) / DEG; const dd = (th - thDeg) * (th - thDeg) * 0.25 + (yy * 1000 - y) * (yy * 1000 - y);
      if (dd < bd) { bd = dd; best = v; }
    }
    nOut.set(nrm[best * 3], nrm[best * 3 + 1], nrm[best * 3 + 2]);
    return new THREE.Vector3(pos[best * 3] - hc[0], pos[best * 3 + 1] - hc[1], pos[best * 3 + 2] - hc[2]);
  };
  const curves = [];
  // side-swept fringe: parted on her right, the long side sweeps across the forehead to her left temple,
  // the short side tucks back towards her right ear
  const part = -20;
  for (const sg of [1, -1]) {
    const NL = sg > 0 ? 42 : 18;
    for (let k = 0; k < NL; k++) {
      const f = k / (NL - 1);
      let th0, th1, y1;
      if (sg > 0) { th0 = part + 2 + 60 * f; th1 = Math.min(82, th0 + 48 - 12 * f + 6 * rnd()); y1 = 20 - 50 * f - 6 * rnd(); }
      else { th0 = part - 2 - 26 * f; th1 = th0 - 20 - 10 * (1 - f) - 6 * rnd(); y1 = 26 - 50 * f - 6 * rnd(); }
      const y0 = hairlineY(Math.abs(th0)) + 12 + 3 * rnd();
      const M = 17, pts = [], outs = [];
      const bulge = 0.0040 + 0.0030 * rnd();
      for (let i = 0; i < M; i++) {
        const s = i / (M - 1);
        const th = th0 + (th1 - th0) * Math.pow(s, 1.15), y = y0 + (y1 - y0) * Math.pow(s, 0.85);
        const n = new THREE.Vector3(); const p = surf(th, y, n);
        p.addScaledVector(n, 0.0030 + 0.0105 * (1 - s) * (1 - s) + bulge * Math.sin(Math.PI * Math.min(1, s * 1.1)) + 0.0007 * (k % 3)).add(off);
        pts.push(p); outs.push(n);
      }
      const w0 = 0.0064 + 0.002 * rnd();
      curves.push({ pts, out: outs, r: (s) => w0 * (0.60 + 0.40 * Math.sin(Math.PI * Math.min(1, s * 1.2 + 0.15))) * (1 - 0.8 * Math.pow(s, 3)), ell: 0.30, rnd: rnd(), sway: (s) => 0.06 * s * s, len: 3 });
    }
  }
  const g = tubeGeo(curves, 7);
  const mesh = new THREE.Mesh(g, hairMat('braid'));
  setCast(mesh, {}); mesh.frustumCulled = false; headBone.add(mesh);
  return mesh;
}

// three-strand braid bound to the braid bones, with a loose tassel at the end
function buildBraid(rig) {
  const L = BRAID_SEG * (BRAID_N - 1), x0 = J.tie[0], y0 = J.tie[1], z0 = J.tie[2] - 0.03;
  const curves = [];
  const om = Math.PI * 2 / 0.082;
  const skin = (len) => (s) => { const f = Math.min(BRAID_N - 1.001, Math.max(0, s * len / BRAID_SEG)); const i = Math.floor(f); return [BI['braid' + i], BI['braid' + Math.min(BRAID_N - 1, i + 1)], f - i]; };
  const bodyLen = L * 0.86;
  for (let k = 0; k < 3; k++) {
    const M = 150, pts = [];
    for (let i = 0; i < M; i++) {
      const s = i / (M - 1) * bodyLen; const ph = om * s + k * Math.PI * 2 / 3;
      const tp = 1 - 0.35 * sstep(bodyLen * 0.5, bodyLen, s);
      const open = sstep(0.0, 0.03, s);
      pts.push(new THREE.Vector3(x0 + 0.0150 * tp * Math.sin(ph) * open, y0 - s, z0 + 0.0085 * tp * Math.sin(2 * ph) * open));
    }
    curves.push({ pts, r: (s) => 0.0125 * (1 - 0.32 * sstep(0.5, 1, s)) * (0.75 + 0.25 * sstep(0, 0.06, s)), ell: 0.8, rnd: k * 0.37, len: 9, skin: skin(bodyLen), ao: (s) => 1 });
  }
  const g1 = tubeGeo(curves, 9, true);
  // crevice shading: darken where a strand passes behind (z towards the head side in bind space)
  { const H = g1.attributes.aHair.array, P = g1.attributes.position.array; for (let v = 0; v < H.length / 4; v++) { const r = Math.hypot(P[v * 3] - x0, P[v * 3 + 2] - z0); H[v * 4 + 2] = sstep(0.004, 0.02, r); } }
  // tassel: loose strands below the last tie
  const tc = [];
  for (let k = 0; k < 90; k++) {
    const a = rnd() * 6.28, rr = Math.sqrt(rnd()) * 0.011; const M = 8, pts = []; const len = L * 0.14 * (0.7 + 0.5 * rnd());
    for (let i = 0; i < M; i++) { const s = i / (M - 1); const fl = 1 + 1.3 * s; pts.push(new THREE.Vector3(x0 + Math.cos(a) * rr * fl, y0 - bodyLen + 0.004 - len * s, z0 + Math.sin(a) * rr * fl)); }
    tc.push({ pts, r: (s) => 0.0011 * (1 - 0.6 * s), rnd: rnd(), skin: () => [BI['braid' + (BRAID_N - 1)], BI['braid' + (BRAID_N - 1)], 0] });
  }
  const g2 = tubeGeo(tc, 3, true);
  const braid = new THREE.SkinnedMesh(g1, hairMat('braid')); braid.frustumCulled = false; setCast(braid, { moon: true });
  const tassel = new THREE.SkinnedMesh(g2, hairMat('strand')); tassel.frustumCulled = false; setCast(tassel, {});
  for (const m of [braid, tassel]) { rig.root.add(m); m.bind(rig.skeleton, new THREE.Matrix4()); }

  // decorations: satin ties + little flowers, skinned to the braid bones
  const deco = makeMat({
    name: 'hairdeco', shq: 1,
    vertPars: `attribute vec3 aCol; varying vec3 vCol;`, vertMain: `vCol = aCol;`, fragPars: `varying vec3 vCol;`,
    surface: `s.albedo = vCol; s.rough = 0.42; s.sheen = vCol * 0.5; s.wrap = 0.3; s.trans = vCol * 0.25;`,
  });
  const parts = [];
  const push = (g, col, bone) => {
    const n = g.attributes.position.count; const c = new Float32Array(n * 3), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) { c[v * 3] = col.x; c[v * 3 + 1] = col.y; c[v * 3 + 2] = col.z; si[v * 4] = bone; sw[v * 4] = 1; }
    g.setAttribute('aCol', new THREE.BufferAttribute(c, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    if (g.attributes.uv) g.deleteAttribute('uv');
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  const flower = (x, y, z, sc, colP, colC, bone, face) => {
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * Math.PI * 2; const pg = new THREE.SphereGeometry(0.0065 * sc, 8, 6); pg.scale(1, 0.38, 0.62);
      pg.translate(0.0072 * sc, 0, 0); pg.rotateZ(0.35); pg.rotateY(a); pg.rotateX(face); pg.translate(x, y, z); push(pg, colP, bone);
    }
    const cg = new THREE.SphereGeometry(0.0036 * sc, 8, 6); cg.translate(0, 0.002 * sc, 0); cg.rotateX(face); cg.translate(x, y, z); push(cg, colC, bone);
  };
  const cols = [lin(0xffa6cf, 1), lin(0xfff6ee, 1), lin(0xc79bf0, 1)];
  for (let k = 0; k < 7; k++) {
    const s = 0.03 + k * 0.057 + rnd() * 0.01; const ph = om * s + (k % 3) * Math.PI * 2 / 3;
    const bi = BI['braid' + Math.min(BRAID_N - 1, Math.round(s / BRAID_SEG))];
    const back = k % 2 === 0 ? -1 : 1;
    flower(x0 + 0.017 * Math.sin(ph), y0 - s, z0 + back * 0.018, 1.0 + 0.3 * rnd(), cols[k % 3], lin(0xffd24a, 1), bi, back < 0 ? -Math.PI / 2 : Math.PI / 2);
  }
  // end tie
  { const t = new THREE.TorusGeometry(0.0125, 0.004, 8, 20); t.rotateX(Math.PI / 2); t.translate(x0, y0 - bodyLen + 0.004, z0); push(t, lin(0xd070b8, 1), BI['braid' + (BRAID_N - 1)]); }
  const dm = new THREE.SkinnedMesh(mergeGeos(parts), deco); dm.frustumCulled = false; setCast(dm, {}); rig.root.add(dm); dm.bind(rig.skeleton, new THREE.Matrix4());
  return { braid, tassel, deco: dm, decoMat: deco };
}

// satin bow where the braid starts (rigid on the head bone)
function buildBow(headBone, decoMat) {
  const hp = J.head; const c = new THREE.Vector3(J.tie[0] - hp[0], J.tie[1] - hp[1] + 0.004, J.tie[2] - hp[2] - 0.012);
  const parts = []; const col = lin(0xb06ad8, 1), col2 = lin(0xf08cc0, 1);
  const push = (g, cl) => { const n = g.attributes.position.count; const a = new Float32Array(n * 3); for (let v = 0; v < n; v++) { a[v * 3] = cl.x; a[v * 3 + 1] = cl.y; a[v * 3 + 2] = cl.z; } g.setAttribute('aCol', new THREE.BufferAttribute(a, 3)); if (g.attributes.uv) g.deleteAttribute('uv'); parts.push(g.index ? g.toNonIndexed() : g); };
  for (const sg of [1, -1]) {
    const loop = new THREE.TorusGeometry(0.026, 0.0085, 8, 22); loop.scale(1.25, 0.72, 0.42); loop.rotateZ(sg * 0.35); loop.translate(sg * 0.036, 0.006, 0); loop.rotateY(sg * -0.35); loop.rotateX(-0.45); loop.translate(c.x, c.y, c.z); push(loop, col);
    const tail = new THREE.BoxGeometry(0.02, 0.085, 0.0022, 2, 6, 1);
    { const p = tail.attributes.position; for (let v = 0; v < p.count; v++) { const y = p.getY(v); const t = 0.5 - y / 0.085; p.setX(v, p.getX(v) * (1 + 0.5 * t) + sg * 0.012 * t * t * 4); p.setZ(v, p.getZ(v) - 0.012 * Math.sin(t * 2.6)); } tail.computeVertexNormals(); }
    tail.translate(sg * 0.012, -0.045, -0.004); tail.rotateZ(sg * 0.22); tail.rotateX(-0.2); tail.translate(c.x, c.y, c.z); push(tail, col);
  }
  const knot = new THREE.SphereGeometry(0.0125, 12, 8); knot.scale(1, 0.9, 0.8); knot.translate(c.x, c.y + 0.004, c.z - 0.004); push(knot, col2);
  const m = new THREE.Mesh(mergeGeos(parts), decoMat); setCast(m, {}); headBone.add(m);
  return m;
}

export function buildHair(pr) {
  const rig = pr.rig, headBone = rig.B.head;
  const cap = buildCap(pr.head, headBone);
  const tendrils = buildTendrils(pr.head, headBone);
  const bangs = buildBangs(pr.head, headBone);
  const br = buildBraid(rig);
  const bow = buildBow(headBone, br.decoMat);
  // ---- braid simulation (verlet chain in world space)
  const NP = BRAID_N + 1;
  const p = [], prev = [];
  for (let i = 0; i < NP; i++) { const v = new THREE.Vector3(J.tie[0], J.tie[1] - i * BRAID_SEG, J.tie[2] - 0.03); p.push(v); prev.push(v.clone()); }
  const tieL = new THREE.Vector3(J.tie[0] - J.head[0], J.tie[1] - J.head[1], J.tie[2] - J.head[2] - 0.004);
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), hq = new THREE.Quaternion(), hpw = new THREE.Vector3(), q0 = new THREE.Quaternion();
  const down = new THREE.Vector3(0, -1, 0);
  const sph = [];   // collision spheres: [bone name, local offset, radius]
  const colDefs = [['head', [0, 0.062, 0.012], 0.106], ['neck', [0, 0.03, -0.004], 0.052], ['chest', [0, 0.075, -0.012], 0.105], ['chest', [0, -0.02, 0.0], 0.115], ['spine', [0, 0.03, 0], 0.105], ['upperArmL', [0.04, -0.03, 0], 0.06], ['upperArmR', [-0.04, -0.03, 0], 0.06]];
  for (const [b, o, r] of colDefs) sph.push({ bone: rig.B[b], o: new THREE.Vector3(...o), r, c: new THREE.Vector3() });
  let inited = false; const lastHead = new THREE.Vector3(); const sway = new THREE.Vector3(), swayV = new THREE.Vector3();
  function step(dt) {
    headBone.matrixWorld.decompose(hpw, hq, tmp2);
    const anchor = tmp.copy(tieL).applyQuaternion(hq).add(hpw);
    if (!inited) { for (let i = 0; i < NP; i++) { p[i].set(anchor.x, anchor.y - i * BRAID_SEG, anchor.z - 0.02 - 0.004 * i); prev[i].copy(p[i]); } inited = true; lastHead.copy(hpw); }
    for (const s of sph) s.c.copy(s.o).applyMatrix4(s.bone.matrixWorld);
    const sub = 2, h = Math.min(dt, 1 / 30) / sub;
    const dir0 = tmp2.set(0, -0.78, -0.62).applyQuaternion(hq).normalize().clone();
    for (let it = 0; it < sub; it++) {
      for (let i = 1; i < NP; i++) {
        const vx = (p[i].x - prev[i].x) * 0.985, vy = (p[i].y - prev[i].y) * 0.985, vz = (p[i].z - prev[i].z) * 0.985;
        prev[i].copy(p[i]);
        p[i].x += vx; p[i].y += vy - 9.8 * h * h * 0.85; p[i].z += vz;
      }
      p[0].copy(anchor);
      // the first two segments prefer to leave the head along dir0 (stiff root)
      p[1].lerp(tmp2.copy(anchor).addScaledVector(dir0, BRAID_SEG), 0.6);
      for (let k = 0; k < 4; k++) {
        for (let i = 1; i < NP; i++) {
          const d = tmp2.copy(p[i]).sub(p[i - 1]); const l = d.length() || 1e-6; const corr = (l - BRAID_SEG) / l;
          if (i === 1) p[i].addScaledVector(d, -corr); else { p[i].addScaledVector(d, -corr * 0.5); p[i - 1].addScaledVector(d, corr * 0.5); }
        }
        // mild bending stiffness
        for (let i = 2; i < NP; i++) { tmp2.copy(p[i - 1]).multiplyScalar(2).sub(p[i - 2]); p[i].lerp(tmp2, 0.045); }
        for (let i = 1; i < NP; i++) for (const s of sph) {
          const d = tmp2.copy(p[i]).sub(s.c); const l = d.length(); const rr = s.r + 0.02;
          if (l < rr) p[i].addScaledVector(d, (rr - l) / Math.max(l, 1e-5));
        }
        p[0].copy(anchor);
      }
    }
    // bones
    let prevQ = null;
    for (let i = 0; i < BRAID_N; i++) {
      const b = rig.B['braid' + i]; b.position.copy(p[i]);
      tmp2.copy(p[i + 1]).sub(p[i]).normalize();
      q0.setFromUnitVectors(down, tmp2);
      // carry the head's yaw so the braid's flat side keeps facing away from the back
      b.quaternion.copy(q0).multiply(yawQ);
    }
  }
  const yawQ = new THREE.Quaternion(); const eu = new THREE.Euler();
  const api = {
    cap, tendrils, bangs, bow, ...br, points: p,
    update(dt) {
      // head yaw for braid twist
      headBone.matrixWorld.decompose(hpw, hq, tmp2); eu.setFromQuaternion(hq, 'YXZ'); yawQ.setFromAxisAngle(down, -eu.y);
      step(dt);
      // tendril sway: lagging spring driven by the head's motion, in head-local space
      const vel = tmp.copy(hpw).sub(lastHead).multiplyScalar(1 / Math.max(dt, 1e-3)); lastHead.copy(hpw);
      vel.applyQuaternion(hq.clone().invert());
      const k = 60, c = 9;
      swayV.x += (-k * sway.x - c * swayV.x - vel.x * 14) * dt; swayV.y += (-k * sway.y - c * swayV.y - vel.y * 6) * dt; swayV.z += (-k * sway.z - c * swayV.z - vel.z * 14) * dt;
      sway.addScaledVector(swayV, dt); sway.clampLength(0, 0.05);
      hairUniforms.uSway.value.copy(sway);
    },
    reset() { inited = false; },
  };
  return api;
}

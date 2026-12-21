// The banquet hall shell: stone walls with tall windows, roof, sky, lights, light shafts, dust.
import * as THREE from 'three';
import { U, GLSL_NOISE, bindShared } from './shared.js';
import { makeRng } from './util.js';

export const HALL = { x0: -7, x1: 7, z0: -30, z1: 6, wallH: 8.0, ridgeH: 11.2, wallT: 0.7 };
export const WINDOWS_Z = [-25, -20, -15, -10, -5, 0];
const WIN = { w: 2.0, sill: 1.5, spring: 5.4, top: 6.6 };

// ---------------------------------------------------------------------------------------------------
function stoneMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime', 'uForest']);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform float uForest;\n' + GLSL_NOISE + /* glsl */`
        float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      `)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          vec3 an = abs(vWN);
          vec2 uv = an.x > an.z ? vWP.zy : vWP.xy;
          if (an.y > 0.7) uv = vWP.xz;
          vec2 bs = vec2(0.74, 0.37);
          vec2 q = uv / bs; float row = floor(q.y); q.x += 0.5 * mod(row, 2.0) + 0.37 * hash21(vec2(row, 3.0));
          vec2 id = floor(q); vec2 f = fract(q);
          float tone = hash21(id);
          vec2 e = min(f, 1.0 - f) * bs;
          float mortar = 1.0 - smoothstep(0.008, 0.028, min(e.x, e.y));
          float grit = n3(vWP * 9.0) * 0.6 + n3(vWP * 31.0 + 5.0) * 0.4;
          float stain = n3(vWP * vec3(0.7, 0.25, 0.7) + 2.0);
          vec3 base = mix(vec3(0.50, 0.44, 0.37), vec3(0.66, 0.60, 0.50), tone);
          base *= 0.78 + 0.4 * grit;
          base *= mix(0.72, 1.05, smoothstep(0.25, 0.7, stain));
          base = mix(base, vec3(0.30, 0.27, 0.23), mortar);
          // the forest creeps up the stone: damp moss from the floor
          float mossH = uForest * (1.6 + 2.5 * n3(vec3(uv.x * 0.6, 0.0, 3.0))) ;
          float moss = smoothstep(mossH, mossH - 1.2, vWP.y) * smoothstep(0.35, 0.65, n3(vWP * 2.3 + 9.0) + 0.25 * uForest) * uForest;
          base = mix(base, vec3(0.16, 0.30, 0.08) * (0.6 + 0.8 * grit), moss * 0.85);
          diffuseColor.rgb = base;
          roughnessFactor = mix(0.95, 0.8, tone * (1.0 - mortar));
          // bevelled block edges + grit bump
          vec2 g2 = vec2(dFdx(grit), dFdy(grit));
          vec3 dpx = dFdx(vViewPosition), dpy = dFdy(vViewPosition);
          float hgt = (1.0 - mortar) * 0.012 + grit * 0.004;
          float hx = dFdx(hgt), hy = dFdy(hgt);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2) * 0.9);
        }`);
  };
  return m;
}

function archShapeHole(zc) {
  // window outline in (u = z, v = y) wall coordinates
  const p = new THREE.Path();
  const h = WIN.w / 2;
  p.moveTo(zc - h, WIN.sill);
  p.lineTo(zc + h, WIN.sill);
  p.lineTo(zc + h, WIN.spring);
  // pointed arch: two arcs
  const n = 10;
  for (let i = 1; i <= n; i++) { const a = (i / n) * Math.PI * 0.5; p.lineTo(zc + h - (1 - Math.cos(a)) * h, WIN.spring + Math.sin(a) * (WIN.top - WIN.spring)); }
  for (let i = 1; i <= n; i++) { const a = Math.PI * 0.5 - (i / n) * Math.PI * 0.5; p.lineTo(zc - (1 - Math.cos(a)) * h, WIN.spring + Math.sin(a) * (WIN.top - WIN.spring)); }
  p.closePath();
  return p;
}

function buildLeftWall(mat) {
  const s = new THREE.Shape();
  s.moveTo(HALL.z0 - 1, -0.5); s.lineTo(HALL.z1 + 1, -0.5); s.lineTo(HALL.z1 + 1, HALL.wallH + 0.4); s.lineTo(HALL.z0 - 1, HALL.wallH + 0.4); s.closePath();
  for (const zc of WINDOWS_Z) s.holes.push(archShapeHole(zc));
  const g = new THREE.ExtrudeGeometry(s, { depth: HALL.wallT, bevelEnabled: false, curveSegments: 4 });
  // shape (u,v) -> world (x = -7 - depth, y = v, z = u)
  const m = new THREE.Matrix4().set(0, 0, -1, HALL.x0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1);
  g.applyMatrix4(m);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

function windowLattice() {
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.6, metalness: 0.5 });
  const boxes = [];
  const x = HALL.x0 - HALL.wallT * 0.5;
  for (const zc of WINDOWS_Z) {
    boxes.push([x, (WIN.sill + WIN.top) / 2, zc, 0.07, WIN.top - WIN.sill, 0.07]);
    for (let y = WIN.sill + 0.95; y < WIN.spring + 0.3; y += 0.98) boxes.push([x, y, zc, 0.06, 0.055, WIN.w]);
    for (const dz of [-0.5, 0.5]) boxes.push([x, (WIN.sill + WIN.spring + 0.6) / 2, zc + dz, 0.04, WIN.spring + 0.6 - WIN.sill, 0.035]);
  }
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const inst = new THREE.InstancedMesh(geo, mat, boxes.length);
  const M = new THREE.Matrix4();
  boxes.forEach((b, i) => { M.makeScale(b[3], b[4], b[5]); M.setPosition(b[0], b[1], b[2]); inst.setMatrixAt(i, M); });
  inst.castShadow = true; inst.frustumCulled = false;
  grp.add(inst);
  return grp;
}

// ---------------------------------------------------------------------------------------------------
function tapestryMaterial(c0, c1, emblem) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime']);
    sh.uniforms.uC0 = { value: new THREE.Color(c0) }; sh.uniforms.uC1 = { value: new THREE.Color(c1) }; sh.uniforms.uEmb = { value: emblem };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTU;\n' + GLSL_NOISE)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vTU = uv;
        float hang = 1.0 - uv.y;
        transformed.z += (sin(uv.x * 9.0 + uTime * 0.7 + position.x) * 0.02 + (n3(vec3(uv * 3.0, uTime * 0.12)) - 0.5) * 0.06) * hang;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTU; uniform vec3 uC0; uniform vec3 uC1; uniform float uEmb;\n' + GLSL_NOISE)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec2 p = vTU; vec2 c = (p - vec2(0.5, 0.58)) * vec2(1.0, 1.9);
          float weave = 0.9 + 0.1 * sin(p.x * 420.0) * sin(p.y * 760.0);
          float border = step(p.x, 0.07) + step(0.93, p.x) + step(p.y, 0.035) + step(0.965, p.y);
          float r = length(c), a = atan(c.y, c.x);
          float petals = uEmb < 0.5 ? cos(a * 5.0) : (uEmb < 1.5 ? cos(a * 8.0) : cos(a * 3.0));
          float emb = smoothstep(0.02, 0.0, r - 0.16 - 0.09 * petals) ;
          float ringm = smoothstep(0.012, 0.0, abs(r - 0.36) - 0.008);
          float dots = smoothstep(0.03, 0.02, length(fract(p * vec2(6.0, 11.0)) - 0.5)) * step(0.42, r);
          float fringe = step(p.y, 0.03 + 0.03 * abs(sin(p.x * 40.0)));
          vec3 gold = vec3(0.86, 0.62, 0.22);
          vec3 col = mix(uC0, uC1, smoothstep(0.3, 0.9, r + 0.2 * p.y));
          col = mix(col, gold, clamp(emb + ringm + dots * 0.7 + min(border, 1.0), 0.0, 1.0));
          col *= weave * (0.8 + 0.4 * n3(vec3(p * 30.0, 1.0)));
          diffuseColor.rgb = col;
        }`);
  };
  return m;
}

// ---------------------------------------------------------------------------------------------------
function shaftMesh(zc, sunDirU) {
  // Parallelepiped from the window opening along the light direction down to below the floor.
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    uniforms: { uTime: U.uTime, uNoise3: U.uNoise3, uSunDir: sunDirU, uForest: U.uForest, uWin: { value: new THREE.Vector4(zc, WIN.sill, WIN.w, WIN.top - WIN.sill) }, uK: { value: 1 } },
    vertexShader: /* glsl */`
      uniform vec3 uSunDir; uniform vec4 uWin; varying vec3 vWP;
      void main(){
        // position: x = u (0..1 across z), y = v (0..1 up), z = w (0..1 along the beam)
        vec3 L = -uSunDir; float len = (uWin.y + uWin.w + 0.6) / max(-L.y, 0.05);
        vec3 base = vec3(${(HALL.x0 - 0.05).toFixed(2)}, uWin.y + position.y * uWin.w, uWin.x + (position.x - 0.5) * uWin.z);
        vec3 wp = base + L * (position.z * len);
        vWP = wp; gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSunDir; uniform vec4 uWin; uniform float uForest; uniform float uK;
      varying vec3 vWP;
      ${GLSL_NOISE}
      void main(){
        vec3 L = -uSunDir;
        vec3 ro = cameraPosition, rd = normalize(vWP - cameraPosition);
        // window-space coordinates: p = base0 + a*ez + b*ey + c*L  ->  solve for (a,b,c)
        vec3 o = ro - vec3(${(HALL.x0 - 0.05).toFixed(2)}, uWin.y, uWin.x - 0.5 * uWin.z);
        float co = o.x / L.x, cd = rd.x / L.x;
        float bo = o.y - co * L.y, bd = rd.y - cd * L.y;
        float ao = o.z - co * L.z, ad = rd.z - cd * L.z;
        float cmax = (uWin.y + uWin.w + 0.6) / max(-L.y, 0.05);
        vec3 lo = vec3(0.0), hi = vec3(uWin.z, uWin.w, cmax);
        vec3 O = vec3(ao, bo, co), D = vec3(ad, bd, cd);
        vec3 t0 = (lo - O) / D, t1 = (hi - O) / D;
        vec3 tmn = min(t0, t1), tmx = max(t0, t1);
        float tn = max(max(tmn.x, tmn.y), max(tmn.z, 0.0)), tf = min(tmx.x, min(tmx.y, tmx.z));
        float thick = max(tf - tn, 0.0);
        vec3 pm = ro + rd * (tn + thick * 0.5);
        // do not shine below the floor
        float tfloor = rd.y < 0.0 ? (0.0 - ro.y) / rd.y : 1e5;
        thick = max(min(tf, tfloor) - tn, 0.0);
        vec3 q = O + D * (tn + thick * 0.5);
        float edge = smoothstep(0.0, 0.35, q.x) * smoothstep(uWin.z, uWin.z - 0.35, q.x) * smoothstep(0.0, 0.5, q.y) * smoothstep(uWin.w, uWin.w - 0.5, q.y);
        float dust = 0.55 + 0.9 * n3(pm * 0.9 + vec3(uTime * 0.05, -uTime * 0.03, 0.0)) * n3(pm * 2.7 - vec3(0.0, uTime * 0.06, uTime * 0.04) + 4.0) * 2.0;
        // canopy breaks the beam into streaks (pattern lives in the plane across the light)
        float streak = n3(vec3(q.x * 3.1 + uWin.x, q.y * 3.1, uTime * 0.07)) ;
        float canopy = mix(1.0, smoothstep(0.42, 0.62, streak) * 1.5, uForest * 0.85);
        float fall = exp(-q.z * 0.09);
        float a = (1.0 - exp(-thick * 0.34)) * edge * dust * canopy * fall * uK;
        vec3 col = mix(vec3(1.0, 0.84, 0.58), vec3(1.0, 0.9, 0.72), uForest);
        gl_FragColor = vec4(col * a * 0.42, 1.0);
      }`,
  });
  const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0.5, 0.5, 0.5);
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 50;
  return mesh;
}

function dustMotes(sunDirU) {
  const N = 520, rng = makeRng(77);
  const base = new THREE.OctahedronGeometry(1, 0);
  const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.getAttribute('position'));
  const seed = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) { seed[i * 4] = rng(); seed[i * 4 + 1] = rng(); seed[i * 4 + 2] = rng(); seed[i * 4 + 3] = rng(); }
  g.setAttribute('iSeed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: U.uTime, uSunDir: sunDirU, uForest: U.uForest },
    vertexShader: /* glsl */`
      attribute vec4 iSeed; uniform float uTime; uniform vec3 uSunDir; varying float vA;
      void main(){
        float t = uTime * (0.02 + 0.03 * iSeed.w) + iSeed.w * 10.0;
        vec3 c = vec3(-6.0 + 11.0 * iSeed.x, 0.2 + 6.0 * fract(iSeed.y - t * 0.35), -22.0 + 27.0 * iSeed.z);
        c.x += sin(t * 7.0 + iSeed.y * 30.0) * 0.35; c.z += cos(t * 5.0 + iSeed.x * 30.0) * 0.35;
        // inside a window beam?  project back along the light to the wall plane x = -7
        vec3 L = -uSunDir; float k = (c.x - (${HALL.x0.toFixed(1)})) / L.x; vec3 w = c - L * k;
        float zc = floor((w.z + 27.5) / 5.0) * 5.0 - 25.0;
        float inb = step(abs(w.z - zc), ${(WIN.w / 2).toFixed(2)}) * step(${WIN.sill.toFixed(2)}, w.y) * step(w.y, ${WIN.top.toFixed(2)}) * step(-25.5, w.z) * step(w.z, 1.5);
        float tw = 0.6 + 0.4 * sin(uTime * (2.0 + 3.0 * iSeed.x) + iSeed.z * 50.0);
        vA = (0.05 + 0.95 * inb) * tw;
        float s = (0.004 + 0.006 * iSeed.w);
        vec4 mv = viewMatrix * vec4(c + position * s, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`varying float vA; uniform float uForest; void main(){ gl_FragColor = vec4(mix(vec3(1.0, 0.85, 0.6), vec3(1.0, 0.95, 0.8), uForest) * vA * 1.6, 1.0); }`,
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 51;
  return m;
}

// ---------------------------------------------------------------------------------------------------
export function buildHall(scene, renderer) {
  const hall = { group: new THREE.Group(), shafts: [] };
  scene.add(hall.group);
  const stone = stoneMaterial();

  // walls
  hall.group.add(buildLeftWall(stone));
  const mkWall = (w, h, x, y, z, ry) => { const g = new THREE.PlaneGeometry(w, h, 1, 1); const m = new THREE.Mesh(g, stone); m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; hall.group.add(m); return m; };
  mkWall(HALL.z1 - HALL.z0 + 2, HALL.wallH + 1, HALL.x1, HALL.wallH / 2 - 0.1, (HALL.z0 + HALL.z1) / 2, -Math.PI / 2);   // right wall
  // far wall with a big arched window
  {
    const s = new THREE.Shape();
    s.moveTo(HALL.x0 - 1, -0.5); s.lineTo(HALL.x1 + 1, -0.5); s.lineTo(HALL.x1 + 1, HALL.ridgeH + 0.5); s.lineTo(HALL.x0 - 1, HALL.ridgeH + 0.5); s.closePath();
    const p = new THREE.Path(); const hw = 2.3, sill = 2.2, spring = 6.2, top = 9.0;
    p.moveTo(-hw, sill); p.lineTo(hw, sill); p.lineTo(hw, spring);
    for (let i = 1; i <= 12; i++) { const a = (i / 12) * Math.PI; p.lineTo(Math.cos(a) * hw, spring + Math.sin(a) * (top - spring)); }
    p.closePath(); s.holes.push(p);
    const g = new THREE.ExtrudeGeometry(s, { depth: HALL.wallT, bevelEnabled: false, curveSegments: 4 });
    g.translate(0, 0, HALL.z0 - HALL.wallT); g.computeVertexNormals();
    const m = new THREE.Mesh(g, stone); m.receiveShadow = true; hall.group.add(m);
    // lattice
    const bars = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.6, metalness: 0.5 });
    const bg = new THREE.BoxGeometry(1, 1, 1); const list = [];
    for (const x of [-1.15, 0, 1.15]) list.push([x, (sill + top) / 2, 0.06, top - sill, 0.06]);
    for (let y = sill + 1; y < top; y += 1.0) list.push([0, y, hw * 2, 0.05, 0.05]);
    const im = new THREE.InstancedMesh(bg, bars, list.length); const M = new THREE.Matrix4();
    list.forEach((b, i) => { M.makeScale(b[2], b[3], b[4]); M.setPosition(b[0], b[1], HALL.z0 - 0.35); im.setMatrixAt(i, M); });
    hall.group.add(im);
  }
  // roof: two dark planes + ridge
  {
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.95 });
    const run = Math.hypot(7.4, HALL.ridgeH - HALL.wallH);
    for (const sgn of [-1, 1]) {
      const g = new THREE.PlaneGeometry(run, HALL.z1 - HALL.z0 + 2);
      const m = new THREE.Mesh(g, roofMat);
      const ang = Math.atan2(HALL.ridgeH - HALL.wallH, 7.4);
      m.rotation.set(Math.PI / 2, 0, 0);
      m.rotateY(sgn * -ang);
      m.position.set(sgn * 3.7, (HALL.wallH + HALL.ridgeH) / 2, (HALL.z0 + HALL.z1) / 2);
      hall.group.add(m);
    }
  }
  hall.group.add(windowLattice());

  // tapestries on the right wall
  const tapDefs = [[-3.5, 0x7a1322, 0x4a0b18, 0], [-10.5, 0x1e3a7a, 0x122454, 1], [-17.5, 0x1f5a3a, 0x10381f, 2], [3.2, 0x5a2a6a, 0x351743, 1]];
  hall.tapestries = [];
  for (const [z, c0, c1, e] of tapDefs) {
    const g = new THREE.PlaneGeometry(2.3, 4.2, 12, 16);
    const m = new THREE.Mesh(g, tapestryMaterial(c0, c1, e));
    m.position.set(HALL.x1 - 0.06, 4.3, z); m.rotation.y = -Math.PI / 2; m.receiveShadow = true;
    hall.group.add(m); hall.tapestries.push(m);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8), new THREE.MeshStandardMaterial({ color: 0xb8892e, roughness: 0.35, metalness: 0.9 }));
    rod.rotation.x = Math.PI / 2; rod.position.set(HALL.x1 - 0.09, 6.42, z); hall.group.add(rod);
  }

  // sky outside the windows (HDR so the openings bloom)
  {
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uSunDir: U.uSunDir, uForest: U.uForest },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * viewMatrix * vec4(position * 90.0 + cameraPosition, 1.0); gl_Position.z = gl_Position.w * 0.9999; }',
      fragmentShader: /* glsl */`varying vec3 vD; uniform vec3 uSunDir;
        void main(){ vec3 d = normalize(vD); float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 c = mix(vec3(1.25, 1.1, 0.9), vec3(0.55, 0.85, 1.5), smoothstep(0.42, 0.9, h)) * 3.0;
          float s = max(dot(d, uSunDir), 0.0); c += vec3(1.0, 0.8, 0.5) * (pow(s, 24.0) * 4.0 + pow(s, 600.0) * 40.0);
          gl_FragColor = vec4(c, 1.0); }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), skyMat); sky.frustumCulled = false; sky.renderOrder = -10;
    hall.group.add(sky);
  }

  // ---- lights
  const sun = new THREE.DirectionalLight(0xffdcae, 4.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -15; sc.right = 15; sc.top = 15; sc.bottom = -15; sc.near = 5; sc.far = 75;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2.2;
  scene.add(sun); scene.add(sun.target);
  hall.sun = sun;
  hall.setSun = (dir) => {
    U.uSunDir.value.copy(dir).normalize();
    sun.target.position.set(-1.0, 0, -7.5);
    sun.position.copy(sun.target.position).addScaledVector(U.uSunDir.value, 40);
    sun.target.updateMatrixWorld();
  };
  hall.setSun(new THREE.Vector3(-0.72, 0.60, -0.26));

  const hemi = new THREE.HemisphereLight(0xfff1dc, 0x6a4a32, 0.22);
  scene.add(hemi); hall.hemi = hemi;

  // soft fill that travels with the camera (keeps the princess readable)
  const fill = new THREE.PointLight(0xfff0e0, 3.0, 14, 1.6);
  scene.add(fill); hall.fill = fill;

  // image-based light: a tiny procedural room (warm walls, bright windows on the left)
  {
    const env = new THREE.Scene();
    const room = new THREE.Mesh(new THREE.BoxGeometry(14, 10, 30), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.30, 0.22, 0.16), side: THREE.BackSide }));
    env.add(room);
    const floorE = new THREE.Mesh(new THREE.PlaneGeometry(14, 30), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.22, 0.13, 0.07) })); floorE.rotation.x = -Math.PI / 2; floorE.position.y = -4.9; env.add(floorE);
    const wm = new THREE.MeshBasicMaterial({ color: new THREE.Color(7.0, 6.2, 5.0) });
    for (let i = 0; i < 6; i++) { const w = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 5), wm); w.rotation.y = Math.PI / 2; w.position.set(-6.9, 0.5, -12.5 + i * 5); env.add(w); }
    const fw = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(5.0, 5.2, 6.0) })); fw.position.set(0, 1.0, -14.9); env.add(fw);
    const cw = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 5, 2) })); cw.position.set(0, 2.2, 0); env.add(cw);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(env, 0.03, 0.1, 50);
    scene.environment = rt.texture; scene.environmentIntensity = 0.38;
    pm.dispose();
  }

  // light shafts + dust
  for (const zc of WINDOWS_Z) { const s = shaftMesh(zc, U.uSunDir); hall.group.add(s); hall.shafts.push(s); }
  hall.group.add(dustMotes(U.uSunDir));

  return hall;
}

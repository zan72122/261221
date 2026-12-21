// Tower room behind the princess (rendered to a soft "lens-blurred" plate), mirror frame and vanity foreground.
import * as THREE from '../lib/three.min.js';

const NOISE = /* glsl */`
float rHash(vec3 p){ p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
float rNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(rHash(i), rHash(i+vec3(1,0,0)), f.x), mix(rHash(i+vec3(0,1,0)), rHash(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(rHash(i+vec3(0,0,1)), rHash(i+vec3(1,0,1)), f.x), mix(rHash(i+vec3(0,1,1)), rHash(i+vec3(1,1,1)), f.x), f.y), f.z); }`;

export function createFlameMaterial(uTime) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime, uSeed: { value: Math.random() * 10 }, uGain: { value: 1 } },
    vertexShader: /* glsl */`uniform float uTime; uniform float uSeed; varying float vH; varying vec3 vN; varying vec3 vV;
      void main(){ vec3 p = position; vH = clamp(p.y, 0.0, 1.0);
        float w = vH * vH; float t = uTime * 7.0 + uSeed;
        p.x += (sin(t) * 0.10 + sin(t * 2.7 + 1.0) * 0.05) * w; p.z += (cos(t * 1.3) * 0.08) * w; p.y *= 1.0 + 0.10 * sin(t * 1.9);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`varying float vH; varying vec3 vN; varying vec3 vV; uniform float uGain;
      void main(){ float f = pow(clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 1.4);
        vec3 core = vec3(1.0, 0.93, 0.70) * 7.0, edge = vec3(1.0, 0.45, 0.10) * 2.4, blue = vec3(0.25, 0.35, 1.0) * 1.5;
        vec3 c = mix(edge, core, f * (1.0 - vH * 0.55)); c = mix(blue, c, smoothstep(0.0, 0.22, vH));
        gl_FragColor = vec4(c * uGain, 1.0); }`,
  });
}
export function flameGeometry() {
  const pts = [];
  for (let i = 0; i <= 14; i++) { const t = i / 14; const r = 0.30 * Math.sin(Math.PI * Math.pow(t, 0.62)) * (1 - 0.25 * t); pts.push(new THREE.Vector2(Math.max(r, 0.0005), t)); }
  return new THREE.LatheGeometry(pts, 12);
}

export function createRoom(shared) {
  const uTime = shared.uTime;
  const bg = new THREE.Scene();
  bg.background = new THREE.Color(0x0a0612);
  const WALL_R = 15, WC = new THREE.Vector3(0, 0, -3);

  // ---------------------------------------------------------------- wall (inside of a round tower) with painted murals
  {
    const g = new THREE.CylinderGeometry(WALL_R, WALL_R, 30, 96, 1, true);
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, side: THREE.BackSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP;\n${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
{ float a = atan(vP.x, -vP.z); vec2 uv = vec2(a * 15.0, vP.y);
  vec3 plaster = mix(vec3(0.42, 0.30, 0.46), vec3(0.62, 0.46, 0.55), rNoise(vec3(uv * 0.35, 1.0)));
  plaster *= 0.85 + 0.3 * rNoise(vec3(uv * 2.5, 3.0));
  // painted flowers / suns scattered on a jittered grid
  vec2 gq = uv / 1.9; vec2 gi = floor(gq); vec2 gf = fract(gq) - 0.5;
  float rn = rHash(vec3(gi, 7.0));
  vec2 off = (vec2(rHash(vec3(gi, 1.0)), rHash(vec3(gi, 2.0))) - 0.5) * 0.45;
  vec2 q = gf - off; float rr = length(q); float an = atan(q.y, q.x);
  float pet = smoothstep(0.02, -0.02, rr - (0.16 + 0.10 * cos(an * (5.0 + floor(rn * 4.0)) + rn * 6.0)) * (0.5 + 0.7 * rn));
  vec3 fc = mix(vec3(0.95, 0.55, 0.70), vec3(0.98, 0.80, 0.35), step(0.5, rn)); fc = mix(fc, vec3(0.60, 0.50, 0.95), step(0.8, rn));
  plaster = mix(plaster, fc, pet * 0.75 * step(0.25, rn));
  plaster = mix(plaster, vec3(1.0, 0.9, 0.5), smoothstep(0.045, 0.03, rr) * step(0.25, rn));
  // vines
  float vine = smoothstep(0.035, 0.0, abs(gf.y - 0.25 * sin(gq.x * 3.14159 + gi.y)));
  plaster = mix(plaster, vec3(0.30, 0.50, 0.32), vine * 0.5);
  // wainscot + darkening toward the ceiling
  plaster = mix(plaster, vec3(0.30, 0.18, 0.16), smoothstep(-3.2, -3.6, vP.y));
  plaster *= mix(1.0, 0.35, smoothstep(2.0, 9.0, vP.y));
  diffuseColor.rgb = plaster; }`);
    };
    const wall = new THREE.Mesh(g, m); wall.position.copy(WC).setY(4); bg.add(wall);
  }
  const onWall = (az, y, inset = 0.15) => new THREE.Vector3(WC.x + Math.sin(az) * (WALL_R - inset), y, WC.z - Math.cos(az) * (WALL_R - inset));

  // ---------------------------------------------------------------- arched window with a night sky and rising lanterns
  const windowGroup = new THREE.Group();
  {
    const az = -0.42; const p = onWall(az, 1.2, 0.3);
    windowGroup.position.copy(p); windowGroup.rotation.y = -az;
    const w = 2.3, h = 4.2;
    const shape = new THREE.Shape(); shape.moveTo(-w, -h); shape.lineTo(w, -h); shape.lineTo(w, h - w); shape.absarc(0, h - w, w, 0, Math.PI, false); shape.lineTo(-w, -h);
    const sky = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), new THREE.ShaderMaterial({
      uniforms: { uTime },
      vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`varying vec2 vP; uniform float uTime; ${NOISE}
        void main(){ float y = (vP.y + 4.2) / 8.4;
          vec3 c = mix(vec3(0.95, 0.50, 0.45) * 0.9, vec3(0.10, 0.12, 0.42), smoothstep(0.0, 0.55, y)); c = mix(c, vec3(0.02, 0.03, 0.14), smoothstep(0.45, 1.0, y));
          vec2 mp = vP - vec2(0.9, 2.4); float md = length(mp);
          c += vec3(1.0, 0.95, 0.8) * (smoothstep(0.52, 0.47, md) * 3.0 + 0.5 / (1.0 + md * md * 3.0));
          vec2 sg = floor(vP * 9.0); float st = step(0.93, rHash(vec3(sg, 1.0))) * (0.6 + 0.4 * sin(uTime * 2.0 + sg.x * 3.0));
          c += vec3(0.9, 0.95, 1.0) * st * smoothstep(0.3, 0.8, y) * 1.5 * smoothstep(0.35, 0.1, length(fract(vP * 9.0) - 0.5));
          // distant hills silhouette
          float hill = 0.16 + 0.05 * sin(vP.x * 1.3 + 1.0) + 0.03 * sin(vP.x * 3.1);
          c = mix(c, vec3(0.04, 0.03, 0.10), smoothstep(hill + 0.01, hill - 0.01, y));
          gl_FragColor = vec4(c, 1.0); }`,
    }));
    windowGroup.add(sky);
    const stone = new THREE.MeshStandardMaterial({ color: 0x8a7468, roughness: 0.9 });
    const archPts = []; for (let i = 0; i <= 40; i++) { const t = i / 40; if (t < 0.3) archPts.push(new THREE.Vector3(-w, -h + (2 * h - w) * (t / 0.3), 0)); else if (t < 0.7) { const a = Math.PI - (t - 0.3) / 0.4 * Math.PI; archPts.push(new THREE.Vector3(Math.cos(a) * w, h - w + Math.sin(a) * w, 0)); } else archPts.push(new THREE.Vector3(w, h - w - (2 * h - w) * ((t - 0.7) / 0.3), 0)); }
    windowGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts, false, 'catmullrom', 0.01), 80, 0.28, 8), stone));
    const bar = new THREE.MeshStandardMaterial({ color: 0x3a2a2a, roughness: 0.8 });
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.10, h * 2, 0.10), bar); v.position.z = 0.05; windowGroup.add(v);
    for (const yy of [-1.6, 1.0]) { const hb = new THREE.Mesh(new THREE.BoxGeometry(w * 2, 0.10, 0.10), bar); hb.position.set(0, yy, 0.05); windowGroup.add(hb); }
    const sill = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 1.0, 0.3, 0.9), stone); sill.position.set(0, -h - 0.1, 0.3); windowGroup.add(sill);
    bg.add(windowGroup);
  }
  // lanterns rising outside the window (3D, instanced); count grows with progress
  const MAXL = 60;
  const lanGeo = new THREE.CylinderGeometry(0.10, 0.07, 0.16, 6);
  const lanMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 3.2, 1.0) });
  const skyLanterns = new THREE.InstancedMesh(lanGeo, lanMat, MAXL); skyLanterns.count = 6; skyLanterns.frustumCulled = false;
  windowGroup.add(skyLanterns);
  const lanState = []; for (let i = 0; i < MAXL; i++) lanState.push({ x: (Math.random() - 0.5) * 4.0, y: -4 + Math.random() * 8, z: 0.02 + Math.random() * 0.02, s: 0.5 + Math.random() * 0.9, v: 0.08 + Math.random() * 0.12, ph: Math.random() * 6 });

  // ---------------------------------------------------------------- curtains
  const curtainMat = new THREE.MeshStandardMaterial({ color: 0x8b2f5e, roughness: 0.8, side: THREE.DoubleSide });
  curtainMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { float hang = clamp((5.0 - position.y) / 10.0, 0.0, 1.0); transformed.z += sin(position.x * 9.0 + uTime * 0.8 + position.y * 0.5) * 0.10 * hang + sin(uTime * 0.5 + position.y) * 0.12 * hang * hang; transformed.x += sin(uTime * 0.6 + position.y * 0.7) * 0.10 * hang * hang; }`);
  };
  for (const sd of [-1, 1]) {
    const g = new THREE.PlaneGeometry(1.9, 10.5, 40, 30);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, Math.sin(x * 11) * 0.16 + Math.sin(x * 23 + 1) * 0.05); p.setX(i, x * (0.55 + 0.45 * Math.min(1, Math.abs(y - 1.5) / 4.0 + 0.25))); }
    g.computeVertexNormals();
    const c = new THREE.Mesh(g, curtainMat); c.position.set(sd * 3.0, -0.4, 0.55); windowGroup.add(c);
  }

  // ---------------------------------------------------------------- fairy-light garlands (instanced bulbs)
  {
    const N = 90; const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    let k = 0;
    const spans = [[-0.95, -0.30, 6.6, 1.1], [-0.30, 0.25, 7.0, 1.3], [0.25, 0.95, 6.5, 1.2], [0.05, 0.62, 3.6, 0.8]];
    for (const [a0, a1, y0, sag] of spans) {
      const n = Math.floor(N / spans.length);
      for (let i = 0; i < n && k < N; i++, k++) {
        const t = i / (n - 1); const az = a0 + (a1 - a0) * t; const y = y0 - sag * 4 * t * (1 - t);
        const p = onWall(az, y, 0.5); m4.makeTranslation(p.x, p.y, p.z); bulbs.setMatrixAt(k, m4);
        const warm = Math.random(); col.setRGB(5.0, 2.6 + warm * 1.4, 0.8 + warm * 1.2); bulbs.setColorAt(k, col);
      }
    }
    bulbs.count = k; bg.add(bulbs);
  }

  // ---------------------------------------------------------------- candelabra on the right
  const flames = [];
  const candleLight = new THREE.PointLight(0xffa050, 26, 0, 1.4);
  {
    const g = new THREE.Group(); const p = onWall(0.48, -1.6, 3.2); g.position.copy(p);
    const brass = new THREE.MeshStandardMaterial({ color: 0xc89a4a, metalness: 0.9, roughness: 0.35 });
    const wax = new THREE.MeshStandardMaterial({ color: 0xfff3d8, roughness: 0.6, emissive: 0x553311, emissiveIntensity: 0.6 });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.16, 3.6, 10), brass); stem.position.y = 0.2; g.add(stem);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 0.25, 16), brass); base.position.y = -1.7; g.add(base);
    const fg = flameGeometry();
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * 0.55, r = Math.abs(i - 2) * 0.75, y = 2.0 - Math.abs(i - 2) * 0.35;
      const arm = new THREE.Mesh(new THREE.TorusGeometry(Math.max(r, 0.01) * 0.5 + 0.01, 0.05, 6, 16, Math.PI), brass); arm.position.set(Math.sign(i - 2) * r * 0.5, y - 0.1, 0); arm.rotation.z = Math.PI; g.add(arm);
      const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.9, 10), wax); candle.position.set(Math.sign(i - 2) * r, y + 0.45, 0); g.add(candle);
      const fm = createFlameMaterial(uTime); const fl = new THREE.Mesh(fg, fm); fl.scale.set(0.42, 0.55, 0.42); fl.position.set(Math.sign(i - 2) * r, y + 0.92, 0); g.add(fl); flames.push(fl);
    }
    candleLight.position.set(0, 2.9, 0.6); g.add(candleLight);
    bg.add(g);
  }
  // shelf with books and a potted plant (right wall)
  {
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3828, roughness: 0.8 });
    const g = new THREE.Group(); const az = 0.80; const p = onWall(az, 2.6, 0.9); g.position.copy(p); g.rotation.y = -az;
    const sh = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 1.2), wood); g.add(sh);
    const cols = [0x9a3b4f, 0x3d6a8a, 0xc9a24a, 0x5b3f8a, 0x2f7a5a, 0xb5651d, 0x7a2f4a];
    let x = -1.9;
    for (let i = 0; i < 9; i++) { const w = 0.16 + Math.random() * 0.16, h = 0.9 + Math.random() * 0.5; const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.8), new THREE.MeshStandardMaterial({ color: cols[i % cols.length], roughness: 0.7 })); b.position.set(x + w / 2, h / 2 + 0.09, 0); b.rotation.z = (Math.random() - 0.5) * 0.08; g.add(b); x += w + 0.02; }
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.5, 12), new THREE.MeshStandardMaterial({ color: 0xb86a4a, roughness: 0.8 })); pot.position.set(1.4, 0.34, 0); g.add(pot);
    const leafM = new THREE.MeshStandardMaterial({ color: 0x3f8a4a, roughness: 0.7, side: THREE.DoubleSide });
    for (let i = 0; i < 9; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), leafM); l.scale.set(0.35, 1.5, 0.12); const a = i / 9 * 6.28; l.position.set(1.4 + Math.cos(a) * 0.22, 0.95 + (i % 3) * 0.14, Math.sin(a) * 0.22); l.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6); g.add(l); }
    bg.add(g);
  }
  // a hanging banner with a sun emblem (left of centre)
  {
    const az = 0.20; const p = onWall(az, 3.6, 0.5);
    const g = new THREE.PlaneGeometry(2.6, 4.6, 16, 16); const pp = g.attributes.position;
    for (let i = 0; i < pp.count; i++) pp.setZ(i, Math.sin(pp.getX(i) * 4.0) * 0.08);
    g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position.xy;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vB;').replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 c = vec3(0.36, 0.18, 0.52); float r = length(vB - vec2(0.0, 0.4)); float a = atan(vB.y - 0.4, vB.x);
  float sun = smoothstep(0.02, -0.02, r - (0.55 + 0.22 * pow(abs(cos(a * 6.0)), 3.0)));
  c = mix(c, vec3(1.0, 0.80, 0.28), sun); c = mix(c, vec3(0.95, 0.75, 0.3), smoothstep(1.18, 1.22, abs(vB.x)));
  if (vB.y < -2.3 + abs(vB.x) * 0.55 - 0.3) discard; diffuseColor.rgb = c; }`);
    };
    const b = new THREE.Mesh(g, m); b.position.copy(p); b.rotation.y = -az; bg.add(b);
  }
  // room lights
  bg.add(new THREE.HemisphereLight(0x8a7ab8, 0x3a2420, 0.55));
  const moon = new THREE.PointLight(0x7f95ff, 45, 0, 1.6); moon.position.copy(onWall(-0.42, 2.0, 2.5)); bg.add(moon);
  const warmFill = new THREE.PointLight(0xffb070, 60, 0, 1.6); warmFill.position.set(2, 3, 6); bg.add(warmFill);

  // ---------------------------------------------------------------- update
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3();
  function update(dt, t, progress) {
    skyLanterns.count = Math.min(MAXL, 6 + Math.floor(progress * (MAXL - 6)));
    for (let i = 0; i < skyLanterns.count; i++) {
      const L = lanState[i]; L.y += L.v * dt; if (L.y > 4.4) { L.y = -4.4; L.x = (Math.random() - 0.5) * 4.0; }
      pos.set(L.x + Math.sin(t * 0.3 + L.ph) * 0.2, L.y, L.z); s.setScalar(L.s * (0.9 + 0.1 * Math.sin(t * 3 + L.ph)));
      m4.compose(pos, q, s); skyLanterns.setMatrixAt(i, m4);
    }
    skyLanterns.instanceMatrix.needsUpdate = true;
    candleLight.intensity = 26 * (0.85 + 0.1 * Math.sin(t * 9.1) + 0.08 * Math.sin(t * 23.0 + 1.0));
  }
  return { bg, update, flames };
}

// ------------------------------------------------------------------------------------------------ mirror frame (3D, gold) in "mirror space"
// Built for a given aspect so the inner opening hugs the screen edges. Lives at distance D in front of the mirror camera.
export function createMirrorFrame(aspect, fovDeg, D, uTime) {
  const g = new THREE.Group();
  const hh = Math.tan(fovDeg * Math.PI / 360) * D, hw = hh * aspect;
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xf2b84b, metalness: 1.0, roughness: 0.28, envMapIntensity: 1.3 });
  const goldDark = new THREE.MeshPhysicalMaterial({ color: 0xb8802a, metalness: 1.0, roughness: 0.42, envMapIntensity: 1.0 });
  const inset = 0.965, rc = hh * 0.16;
  const rect = (sx, sy, r, n = 14) => {
    const pts = []; const cs = [[sx - r, sy - r, 0], [-sx + r, sy - r, Math.PI / 2], [-sx + r, -sy + r, Math.PI], [sx - r, -sy + r, Math.PI * 1.5]];
    for (const [cx, cy, a0] of cs) for (let i = 0; i <= n; i++) { const a = a0 + i / n * Math.PI / 2; pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0)); }
    return new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.05);
  };
  const th = hh * 0.052;
  const c1 = rect(hw * inset + th * 0.6, hh * inset + th * 0.6, rc + th * 0.6);
  const outer = new THREE.Mesh(new THREE.TubeGeometry(c1, 240, th, 10, true), gold); outer.scale.z = 0.8; g.add(outer);
  const c2 = rect(hw * inset - th * 0.55, hh * inset - th * 0.55, rc - th * 0.3);
  const inner = new THREE.Mesh(new THREE.TubeGeometry(c2, 240, th * 0.34, 8, true), goldDark); inner.position.z = th * 0.3; g.add(inner);
  // bead ring between them
  const NB = 150; const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(th * 0.26, 10, 8), gold, NB);
  const cb = rect(hw * inset - th * 0.02, hh * inset - th * 0.02, rc); const m4 = new THREE.Matrix4();
  for (let i = 0; i < NB; i++) { const p = cb.getPointAt(i / NB); m4.makeTranslation(p.x, p.y, th * 0.72); beads.setMatrixAt(i, m4); }
  g.add(beads);
  // corner rosettes with jewels
  const jewel = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.5, emissive: new THREE.Color(c).multiplyScalar(0.35), flatShading: true });
  const petalG = new THREE.SphereGeometry(th * 0.9, 10, 8);
  const cornerCols = [0xff86b8, 0x9fd4ff, 0xcaa2ff, 0xffd86e];
  [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sy], ci) => {
    const cg = new THREE.Group(); cg.position.set(sx * (hw * inset - rc * 0.30), sy * (hh * inset - rc * 0.30), th * 0.5);
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; const p = new THREE.Mesh(petalG, gold); p.scale.set(1.0, 0.55, 0.4); p.position.set(Math.cos(a) * th * 1.25, Math.sin(a) * th * 1.25, 0); p.rotation.z = a; cg.add(p); }
    const j = new THREE.Mesh(new THREE.IcosahedronGeometry(th * 0.75, 0), jewel(cornerCols[ci])); j.position.z = th * 0.5; j.userData.spin = 0.3 + ci * 0.1; cg.add(j);
    g.add(cg);
  });
  // top crest: a little sun
  {
    const cg = new THREE.Group(); cg.position.set(0, hh * inset + th * 0.4, th * 0.4);
    for (let k = 0; k < 9; k++) { const a = Math.PI * (0.08 + 0.84 * k / 8); const ray = new THREE.Mesh(new THREE.ConeGeometry(th * 0.45, th * (k % 2 ? 2.2 : 3.2), 6), gold); ray.position.set(Math.cos(a) * th * 2.0, Math.sin(a) * th * 2.0 - th * 0.6, 0); ray.rotation.z = a - Math.PI / 2; cg.add(ray); }
    const core = new THREE.Mesh(new THREE.SphereGeometry(th * 1.25, 16, 12), gold); core.scale.z = 0.5; core.position.y = -th * 0.6; cg.add(core);
    const j = new THREE.Mesh(new THREE.IcosahedronGeometry(th * 0.7, 0), jewel(0xff9fd0)); j.position.set(0, -th * 0.6, th * 0.7); cg.add(j);
    g.add(cg);
  }
  g.position.z = -D;
  return g;
}

// ------------------------------------------------------------------------------------------------ vanity foreground (bottle + candle), in mirror space
export function createVanity(aspect, fovDeg, uTime) {
  const g = new THREE.Group();
  const D = 3.4; const hh = Math.tan(fovDeg * Math.PI / 360) * D, hw = hh * aspect;
  // perfume bottle (left)
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xff9ccf, roughness: 0.08, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.0, emissive: 0x7a2050, emissiveIntensity: 0.5 });
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xf2b84b, metalness: 1.0, roughness: 0.25 });
  const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new THREE.Vector2(0.001 + 0.085 * Math.pow(Math.sin(Math.PI * Math.min(t * 1.15, 1.0)), 0.6) * (t < 0.85 ? 1 : 0.5), t * 0.24)); }
  const bottle = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), glass); bottle.position.set(-hw * 0.84, -hh * 1.02, -D); g.add(bottle);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), gold); cap.position.set(-hw * 0.84, -hh * 1.02 + 0.265, -D); g.add(cap);
  // candle (right) with a live flame + light
  const wax = new THREE.MeshStandardMaterial({ color: 0xfff0d0, roughness: 0.5, emissive: 0x7a4418, emissiveIntensity: 0.9 });
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.36, 14), wax); candle.position.set(hw * 0.84, -hh * 1.06, -D + 0.2); g.add(candle);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.04, 16), gold); dish.position.set(hw * 0.84, -hh * 1.06 - 0.17, -D + 0.2); g.add(dish);
  const fm = createFlameMaterial(uTime); const flame = new THREE.Mesh(flameGeometry(), fm); flame.scale.set(0.11, 0.17, 0.11); flame.position.set(hw * 0.84, -hh * 1.06 + 0.19, -D + 0.2); g.add(flame);
  const light = new THREE.PointLight(0xffa860, 1.6, 0, 0); light.position.copy(flame.position).add(new THREE.Vector3(0, 0.1, 0)); g.add(light);
  return { group: g, light, flame };
}

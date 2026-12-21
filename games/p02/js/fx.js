// fx.js — 演出: キラキラ粒 / 水滴 / 光の群れ / 星(支点) / 遠景の星座 / 滑った軌跡
// すべて InstancedMesh 相当の「小さな立体」。Sprite・Points・カメラ向きの板は使わない。
import { THREE, atmo, GLSL, LAYOUT, surf, clamp, lerp, sat, smoothstep, mulberry32, TAU } from './core.js';

const V3 = THREE.Vector3;
const ROT = /* glsl */`
vec3 rotAxis(vec3 p, vec3 a, float ang){ float s = sin(ang), c = cos(ang); return p*c + cross(a, p)*s + a*dot(a, p)*(1.0-c); }
`;
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3();

function instGeo(base, count) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', base.getAttribute('position'));
  if (base.getAttribute('normal')) g.setAttribute('normal', base.getAttribute('normal'));
  if (base.index) g.setIndex(base.index);
  g.instanceCount = count;
  return g;
}
function iattr(geo, name, n, size, dynamic = true) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
  if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute(name, a);
  return a;
}
function touch(attr, lo, hi) {     // 部分更新
  if (attr.addUpdateRange) attr.addUpdateRange(lo * attr.itemSize, (hi - lo + 1) * attr.itemSize);
  attr.needsUpdate = true;
}

// ===================================================================== キラキラ粒
function makeSparkles(G, group, rnd) {
  const N = 3000;
  const geo = instGeo(new THREE.OctahedronGeometry(1, 0), N);
  const aP0 = iattr(geo, 'aP0', N, 3), aV0 = iattr(geo, 'aV0', N, 3), aTL = iattr(geo, 'aTL', N, 2);
  const aCol = iattr(geo, 'aCol', N, 3), aCol2 = iattr(geo, 'aCol2', N, 3), aMisc = iattr(geo, 'aMisc', N, 4);
  for (let i = 0; i < N; i++) { aTL.array[i * 2] = -1e4; aTL.array[i * 2 + 1] = 1; }
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...atmo.u },
    vertexShader: /* glsl */`
      attribute vec3 aP0, aV0, aCol, aCol2; attribute vec2 aTL; attribute vec4 aMisc;
      uniform float uTime;
      varying vec3 vCol; varying vec3 vN; varying vec3 vWP; varying float vTw;
      ${ROT}
      void main(){
        float age = uTime-aTL.x; float k = age/max(aTL.y, 1e-3);
        float alive = step(0.0, age)*step(k, 1.0);
        float kd = max(aMisc.z, 0.02);
        vec3 gk = vec3(0.0, -aMisc.y, 0.0)/kd;
        vec3 c = aP0 + (aV0-gk)*(1.0-exp(-kd*age))/kd + gk*age;
        float seed = aMisc.w;
        float s = aMisc.x*alive*smoothstep(0.0, 0.07, k)*(1.0-smoothstep(0.5, 1.0, k));
        float ang = age*(3.0+7.0*fract(seed*7.13))+seed*40.0;
        vec3 ax = normalize(vec3(fract(seed*3.7)-0.5, fract(seed*5.3)-0.5, fract(seed*9.1)-0.5)+vec3(1e-3));
        vec3 sc = vec3(0.5, 1.0, 0.5);
        vec3 p = rotAxis(position*sc, ax, ang);
        vN = rotAxis(normalize(normal/sc), ax, ang);
        vec4 wp = vec4(c+p*s, 1.0);
        vWP = wp.xyz;
        vCol = mix(aCol, aCol2, smoothstep(0.1, 0.9, k));
        vTw = 0.7+0.3*sin(age*(9.0+11.0*fract(seed*2.9))+seed*31.0);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying vec3 vN; varying vec3 vWP; varying float vTw;
      ${GLSL.atmo}
      void main(){
        vec3 N = normalize(vN); vec3 V = normalize(cameraPosition-vWP);
        float facet = 0.5+0.5*abs(dot(N, V));
        float gl = pow(max(dot(N, normalize(V+uSunDir)), 0.0), 20.0);
        vec3 c = vCol*(facet*vTw+gl*2.0);
        gl_FragColor = vec4(applyAtmo(c, vWP), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.name = 'fx.sparkles';
  group.add(mesh);
  let head = 0, lo = N, hi = -1, full = false;
  const attrs = [aP0, aV0, aTL, aCol, aCol2, aMisc];
  const DEF = { color: 0xffc94d, speed: 2.5, spread: 1, life: 1.2, size: 0.05, gravity: 1.5, drag: 1.5, glow: 3 };
  const up = new V3(0, 1, 0);
  function put(px, py, pz, vx, vy, vz, o) {
    const i = head; head = (head + 1) % N;
    if (i < lo) lo = i; if (i > hi) hi = i; if (hi - lo > N - 2) full = true;
    aP0.array[i * 3] = px; aP0.array[i * 3 + 1] = py; aP0.array[i * 3 + 2] = pz;
    aV0.array[i * 3] = vx; aV0.array[i * 3 + 1] = vy; aV0.array[i * 3 + 2] = vz;
    aTL.array[i * 2] = G.time + (o.delay || 0) * rnd(); aTL.array[i * 2 + 1] = (o.life ?? DEF.life) * (0.7 + 0.6 * rnd());
    const glow = o.glow ?? DEF.glow;
    _c1.set(o.color ?? DEF.color); _c2.set(o.color2 ?? o.color ?? DEF.color);
    const t = rnd();
    if (o.color2 != null && o.mixColors) _c1.lerp(_c2, t);          // mixColors: 粒ごとに2色の間でばらつかせる
    aCol.array[i * 3] = _c1.r * glow; aCol.array[i * 3 + 1] = _c1.g * glow; aCol.array[i * 3 + 2] = _c1.b * glow;
    aCol2.array[i * 3] = _c2.r * glow; aCol2.array[i * 3 + 1] = _c2.g * glow; aCol2.array[i * 3 + 2] = _c2.b * glow;
    aMisc.array[i * 4] = (o.size ?? DEF.size) * (0.6 + 0.8 * rnd()); aMisc.array[i * 4 + 1] = o.gravity ?? DEF.gravity;
    aMisc.array[i * 4 + 2] = o.drag ?? DEF.drag; aMisc.array[i * 4 + 3] = rnd() + 0.01;
  }
  return {
    mesh, capacity: N,
    // opts: { color, color2, mixColors, speed, spread(0=dir方向へ細く..1=全方向), dir, life, size, gravity, drag, glow, radius(発生位置のばらつき), delay(発生のばらつき秒) }
    burst(pos, count, o = {}) {
      const dir = o.dir || up, spread = o.spread ?? DEF.spread, speed = o.speed ?? DEF.speed, rad = o.radius || 0;
      count = Math.min(count | 0, N);
      for (let n = 0; n < count; n++) {
        // 球面上の一様乱方向と dir を spread で混ぜる
        const z = rnd() * 2 - 1, ph = rnd() * TAU, rr = Math.sqrt(1 - z * z);
        _a.set(rr * Math.cos(ph), z, rr * Math.sin(ph));
        _b.copy(dir).multiplyScalar(1 - spread).addScaledVector(_a, spread + 0.001).normalize();
        const sp = speed * (0.35 + 0.65 * rnd());
        put(pos.x + _a.x * rad * rnd(), pos.y + _a.y * rad * rnd(), pos.z + _a.z * rad * rnd(), _b.x * sp, _b.y * sp, _b.z * sp, o);
      }
    },
    emit(pos, vel, o = {}) {
      const j = o.jitter || 0;
      put(pos.x, pos.y, pos.z, vel.x + (rnd() - 0.5) * j, vel.y + (rnd() - 0.5) * j, vel.z + (rnd() - 0.5) * j, o);
    },
    update() {
      if (hi < 0) return;
      for (const a of attrs) { if (full) a.needsUpdate = true; else touch(a, lo, hi); }
      lo = N; hi = -1; full = false;
    },
  };
}

// ===================================================================== 水滴
// 滴の本体: 20面体の外殻の内側で、滴(引き伸ばした球)とレイの交点を解析的に求めて丸い輪郭と法線を得る
// vCtr=中心, vAx=(伸びる向き, 伸び率), vR=半径
const DROP_HIT = /* glsl */`
varying vec3 vCtr; varying vec4 vAx; varying float vR; varying vec3 vWP;
bool dropHit(out vec3 N, out vec3 V, out vec3 hp, out float aa){
  vec3 rd = normalize(vWP-cameraPosition); vec3 ro = cameraPosition-vCtr;
  vec3 s = vAx.xyz; float k = 1.0-1.0/vAx.w; float ir = 1.0/max(vR, 1e-5);
  vec3 o2 = (ro-s*dot(ro, s)*k)*ir, d2 = (rd-s*dot(rd, s)*k)*ir;
  float a = dot(d2, d2), b = dot(o2, d2), c = dot(o2, o2)-1.0;
  float h = b*b-a*c;
  if (h < 0.0) return false;
  float t = (-b-sqrt(h))/a;
  vec3 q = o2+d2*t;
  N = normalize(q-s*dot(q, s)*k); V = -rd; hp = cameraPosition+rd*t;
  aa = clamp(h/(fwidth(h)+1e-7), 0.0, 1.0);
  return true;
}`;
const SKY_APPROX = /* glsl */`
uniform vec3 uSkyZenith, uSkyHorizon;
vec3 skyApprox(vec3 d){
  float h = pow(1.0-max(d.y, 0.0), 2.5);
  vec3 s = mix(uSkyZenith, uSkyHorizon, h);
  vec3 below = mix(uFogCol, uAmbGround*1.3, 0.35);
  s = mix(s, below, smoothstep(0.03, -0.14, d.y));
  s += uSunCol*0.5*pow(max(dot(d, uSunDir), 0.0), 28.0);
  return s;
}
// 球レンズ風: 向こうの景色が上下左右反転して見える + 縁のフレネル + 太陽のきらめき
vec3 dropShade(vec3 N, vec3 V){
  float nv = max(dot(N, V), 0.0);
  vec3 Np = N-V*dot(N, V);
  vec3 d = normalize(-V-Np*1.5);
  vec3 col = skyApprox(d)*vec3(0.82, 0.88, 0.95);
  float fr = pow(1.0-nv, 3.0);
  vec3 R = reflect(-V, N);
  col = mix(col, skyApprox(R), 0.08+0.6*fr);
  col *= 0.5+0.5*smoothstep(0.05, 0.5, nv);                    // 縁は暗い輪になる（全反射）
  col += uSunCol*(pow(max(dot(R, uSunDir), 0.0), 90.0)*5.0 + pow(max(dot(d, uSunDir), 0.0), 18.0)*1.8);
  return col;
}`;
function makeDroplets(G, group, rnd) {
  const NF = 1500, NB = 200;
  // --- カメラ周辺の滴の場（世界にほぼ固定。カメラがその中を突き抜ける）
  const gF = instGeo(new THREE.IcosahedronGeometry(1, 0), NF);
  const aSeed = iattr(gF, 'aSeed', NF, 4, false);
  for (let i = 0; i < NF * 4; i++) aSeed.array[i] = rnd();
  const camVel = new V3();
  const camFwd = new V3(0, 0, -1);
  const uF = { ...atmo.u, uCamVel: { value: camVel }, uCamFwd: { value: camFwd }, uBox: { value: 6.0 }, uInt: { value: 0 }, uStretch: { value: 0.022 } };
  const mF = new THREE.ShaderMaterial({
    uniforms: uF,
    vertexShader: /* glsl */`
      attribute vec4 aSeed;
      uniform float uTime, uBox, uInt, uStretch; uniform vec3 uCamVel, uCamFwd, uWind;
      varying vec3 vCtr; varying vec4 vAx; varying float vR; varying vec3 vWP;
      void main(){
        vec3 fall = vec3(uWind.x*0.25, -1.4-aSeed.w*1.4, uWind.z*0.25);
        vec3 q = aSeed.xyz*uBox+fall*uTime;
        vec3 ctr = cameraPosition+uCamFwd*(0.42*uBox);            // 箱はカメラの前方に置く（見える滴を増やす）
        vec3 rel = mod(q-ctr+0.5*uBox, uBox)-0.5*uBox;
        float edge = max(abs(rel.x), max(abs(rel.y), abs(rel.z)))/(0.5*uBox);
        rel += ctr-cameraPosition;
        float dist = length(rel);
        float vis = step(fract(aSeed.w*17.31), uInt)*smoothstep(1.0, 0.82, edge)*smoothstep(0.45, 1.5, dist);
        vec3 vr = fall-uCamVel; float sp = length(vr); vec3 sdir = vr/max(sp, 1e-3);
        float hr = fract(aSeed.w*5.77); float r = 0.0035+0.0075*hr*hr;
        float f = 1.0+min(sp*uStretch/(2.0*r), 50.0);
        r *= mix(1.0, 0.6, clamp(f/30.0, 0.0, 1.0))*vis;
        vec3 p = position*1.2585;                                   // 内接球が単位球になる外殻
        p += sdir*dot(p, sdir)*(f-1.0);
        vCtr = cameraPosition+rel; vAx = vec4(sdir, f); vR = r;
        vec4 wp = vec4(vCtr+p*r, 1.0);
        vWP = wp.xyz;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */`
      ${DROP_HIT}
      ${GLSL.atmo}
      ${SKY_APPROX}
      void main(){
        vec3 N, V, hp; float aa;
        if (!dropHit(N, V, hp, aa)) discard;
        gl_FragColor = vec4(applyAtmo(dropShade(N, V), hp), aa);
      }`,
    alphaToCoverage: true,
  });
  const field = new THREE.Mesh(gF, mF); field.frustumCulled = false; field.visible = false; field.name = 'fx.droplets';
  group.add(field);
  // --- しぶき（弾道）
  const gB = instGeo(new THREE.IcosahedronGeometry(1, 0), NB);
  const bP0 = iattr(gB, 'aP0', NB, 3), bV0 = iattr(gB, 'aV0', NB, 3), bTLS = iattr(gB, 'aTLS', NB, 3);
  for (let i = 0; i < NB; i++) bTLS.array[i * 3] = -1e4, bTLS.array[i * 3 + 1] = 1;
  const mB = new THREE.ShaderMaterial({
    uniforms: uF,
    vertexShader: /* glsl */`
      attribute vec3 aP0, aV0, aTLS;
      uniform float uTime, uStretch; uniform vec3 uCamVel;
      varying vec3 vCtr; varying vec4 vAx; varying float vR; varying vec3 vWP;
      void main(){
        float age = uTime-aTLS.x; float k = age/max(aTLS.y, 1e-3);
        float alive = step(0.0, age)*step(k, 1.0);
        const float kd = 0.8;
        vec3 gk = vec3(0.0, -9.8, 0.0)/kd;
        float ex = exp(-kd*age);
        vec3 vel = (aV0-gk)*ex+gk;
        vec3 c = aP0+(aV0-gk)*(1.0-ex)/kd+gk*age;
        vec3 vr = vel-uCamVel; float sp = length(vr); vec3 sdir = vr/max(sp, 1e-3);
        float r = aTLS.z*alive*smoothstep(0.0, 0.05, k)*(1.0-smoothstep(0.75, 1.0, k));
        float f = 1.0+min(sp*uStretch/(2.0*max(aTLS.z, 1e-3)), 12.0);
        r *= mix(1.0, 0.75, clamp(f/10.0, 0.0, 1.0));
        vec3 p = position*1.2585; p += sdir*dot(p, sdir)*(f-1.0);
        vCtr = c; vAx = vec4(sdir, f); vR = r;
        vec4 wp = vec4(c+p*r, 1.0);
        vWP = wp.xyz;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: mF.fragmentShader, alphaToCoverage: true,
  });
  const splash = new THREE.Mesh(gB, mB); splash.frustumCulled = false; splash.name = 'fx.splash';
  group.add(splash);
  let head = 0, dirty = false, lastAlive = -1e4;
  let intensity = 0, target = 0, velRef = null;
  const prevCam = new V3(); let hasPrev = false;
  const api = {
    field, splash,
    wet: 0,                                   // 濡れ具合 0..1（水滴に当たると上がり、ゆっくり乾く）
    setIntensity(k, ref) { target = sat(k || 0); if (ref !== undefined) velRef = ref; },
    burst(pos, vel, n = 24) {
      n = Math.min(n | 0, NB);
      for (let j = 0; j < n; j++) {
        const i = head; head = (head + 1) % NB;
        const z = rnd() * 2 - 1, ph = rnd() * TAU, rr = Math.sqrt(1 - z * z), sp = 1.5 + 4.5 * rnd(), k = 0.25 + 0.75 * rnd();
        bP0.array[i * 3] = pos.x + (rnd() - 0.5) * 0.5; bP0.array[i * 3 + 1] = pos.y + (rnd() - 0.5) * 0.3; bP0.array[i * 3 + 2] = pos.z + (rnd() - 0.5) * 0.5;
        bV0.array[i * 3] = (vel ? vel.x * k : 0) + rr * Math.cos(ph) * sp; bV0.array[i * 3 + 1] = (vel ? vel.y * k : 0) + Math.abs(z) * sp + 1.0; bV0.array[i * 3 + 2] = (vel ? vel.z * k : 0) + rr * Math.sin(ph) * sp;
        bTLS.array[i * 3] = G.time + rnd() * 0.12; bTLS.array[i * 3 + 1] = 1.2 + 1.3 * rnd(); bTLS.array[i * 3 + 2] = 0.008 + 0.02 * rnd() * rnd();
      }
      dirty = true; lastAlive = G.time + 2.8;
    },
    update(dt) {
      // カメラ速度（velRef が無ければ位置差分から推定）
      const cam = G.camera;
      if (velRef) camVel.copy(velRef);
      else if (hasPrev && dt > 1e-5) { _a.copy(cam.position).sub(prevCam).multiplyScalar(1 / dt); if (_a.lengthSq() > 3600) _a.set(0, 0, 0); camVel.lerp(_a, 0.35); }
      prevCam.copy(cam.position); hasPrev = true;
      cam.getWorldDirection(camFwd);
      intensity += (target - intensity) * (1 - Math.exp(-dt * (target > intensity ? 6 : 2.2)));
      if (intensity < 0.002 && target === 0) intensity = 0;
      uF.uInt.value = intensity * clamp(G.quality == null ? 1 : G.quality, 0.4, 1);
      field.visible = intensity > 0.002;
      api.wet = api.wet + (Math.max(api.wet, intensity) - api.wet) * (1 - Math.exp(-dt * 3)) - dt * 0.12 * (intensity < 0.05 ? 1 : 0);
      api.wet = sat(api.wet);
      if (dirty) { bP0.needsUpdate = bV0.needsUpdate = bTLS.needsUpdate = true; dirty = false; }
      splash.visible = G.time < lastAlive;
    },
  };
  return api;
}

// ===================================================================== 星（支点）と遠景の星座
function starGeometry() {
  const pos = [];
  const add = (swap, sc) => {
    const d = 0.34, ring = [];
    for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = (i % 2 === 0 ? 1 : 0.42); ring.push([Math.cos(a) * r, Math.sin(a) * r, 0]); }
    const push = (p) => { if (swap) pos.push(p[2] * sc, p[1] * sc, -p[0] * sc); else pos.push(p[0] * sc, p[1] * sc, p[2] * sc); };
    for (let i = 0; i < 10; i++) {
      const p = ring[i], q = ring[(i + 1) % 10];
      push(p); push(q); push([0, 0, d]);
      push(q); push(p); push([0, 0, -d]);
    }
  };
  add(false, 1); add(true, 0.8);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
// 20面体の外殻(内接球=光球)の上で、中心からの見かけの距離から丸い光球を解析的に描く
const BALL = /* glsl */`
  varying vec3 vCol; varying vec3 vCtr; varying float vR; varying vec3 vWP;
  float ballRp2(out vec3 V, out float dist){
    V = cameraPosition-vCtr; dist = length(V); V /= dist;
    vec3 p = vWP-vCtr; float pv = dot(p, V);
    return (dot(p, p)-pv*pv)/max(vR*vR, 1e-8);
  }`;
const GLOW_FS = /* glsl */`
  ${BALL}
  ${GLSL.atmo}
  void main(){
    vec3 V; float dist; float rp2 = ballRp2(V, dist);
    float a = pow(max(1.0-rp2, 0.0), 2.0);            // 中心が濃く縁へ消える淡い殻
    float fog = atmoFogAmount(cameraPosition, -V, dist);
    gl_FragColor = vec4(vCol*a*(1.0-fog), 1.0);
  }`;
function makeStars(G, group, rnd, store, sparkles) {
  const MAX = 60, CAP = 64, FAR_MAX = 300;
  const list = [];
  let nextId = 1;
  const far = [];     // { dir:[x,y,z], from:[x,y,z]|null, t0 }
  // --- 近い星
  const gS = instGeo(starGeometry(), 0);
  const sPos = iattr(gS, 'aPos', CAP, 3), sBS = iattr(gS, 'aBS', CAP, 2);
  const starU = { ...atmo.u };
  const mS = new THREE.ShaderMaterial({
    uniforms: starU,
    vertexShader: /* glsl */`
      attribute vec3 aPos; attribute vec2 aBS;
      uniform float uTime, uNight;
      varying vec3 vN; varying vec3 vWP; varying float vTw; varying float vPop;
      ${ROT}
      void main(){
        float age = uTime-aBS.x; float seed = aBS.y;
        float k = clamp(age/0.9, 0.0, 1.0);
        float pop = 1.0+1.6*exp(-6.0*k)*sin(k*14.0);            // 生まれる時に弾む
        float s = 0.36*smoothstep(0.0, 0.12, k)*pop*(0.9+0.2*fract(seed*3.3));
        float ang = uTime*(0.45+0.3*fract(seed*5.1))+seed*20.0;
        vec3 tilt = normalize(vec3(0.25*sin(seed*30.0), 1.0, 0.25*cos(seed*17.0)));
        vec3 p = rotAxis(position, tilt, ang);
        vN = rotAxis(normal, tilt, ang);
        vec4 wp = vec4(aPos+p*s, 1.0);
        vWP = wp.xyz;
        vTw = (0.78+0.22*sin(uTime*(1.7+1.5*fract(seed*7.7))+seed*50.0))*(1.0+0.12*uNight);
        vPop = exp(-3.0*k);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vN; varying vec3 vWP; varying float vTw; varying float vPop;
      uniform float uNight;
      ${GLSL.atmo}
      void main(){
        vec3 N = normalize(vN); vec3 V = normalize(cameraPosition-vWP);
        float nv = abs(dot(N, V));
        float lit = 0.5+0.5*dot(N, uSunDir);
        vec3 base = mix(vec3(1.0, 0.5, 0.07), vec3(1.0, 0.8, 0.34), nv*nv);   // 面ごとに金〜白金
        vec3 c = base*(1.0+1.7*nv*nv+0.8*lit)*vTw*mix(1.0, 0.7, uNight);
        c += vec3(1.0, 0.9, 0.7)*vPop*3.5;
        gl_FragColor = vec4(applyAtmo(c, vWP), 1.0);
      }`,
  });
  const starMesh = new THREE.Mesh(gS, mS); starMesh.frustumCulled = false; starMesh.name = 'fx.stars';
  group.add(starMesh);
  const gG = instGeo(new THREE.IcosahedronGeometry(1, 0), 0);
  gG.setAttribute('aPos', sPos); gG.setAttribute('aBS', sBS);
  const mG = new THREE.ShaderMaterial({
    uniforms: starU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec3 aPos; attribute vec2 aBS; uniform float uTime, uNight;
      varying vec3 vCol; varying vec3 vCtr; varying float vR; varying vec3 vWP;
      void main(){
        float k = clamp((uTime-aBS.x)/0.9, 0.0, 1.0);
        float tw = 0.8+0.2*sin(uTime*(1.7+1.5*fract(aBS.y*7.7))+aBS.y*50.0);
        vCtr = aPos; vR = (0.82+0.6*exp(-4.0*k))*smoothstep(0.0, 0.15, k);
        vec4 wp = vec4(aPos+position*1.2585*vR, 1.0);
        vWP = wp.xyz;
        vCol = vec3(1.0, 0.78, 0.4)*(0.26+0.06*uNight+0.9*exp(-4.0*k))*tw;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: GLOW_FS,
  });
  const glowMesh = new THREE.Mesh(gG, mG); glowMesh.frustumCulled = false; glowMesh.renderOrder = 5; glowMesh.name = 'fx.starGlow';
  group.add(glowMesh);
  // --- 遠景の星座（方向で保持。カメラについて来る＝無限遠）
  const gFar = instGeo(new THREE.OctahedronGeometry(1, 0), 0);
  const fDir = iattr(gFar, 'aDir', FAR_MAX, 3), fFrom = iattr(gFar, 'aFrom', FAR_MAX, 3), fTS = iattr(gFar, 'aTS', FAR_MAX, 2);
  const mFar = new THREE.ShaderMaterial({
    uniforms: starU,
    vertexShader: /* glsl */`
      attribute vec3 aDir, aFrom; attribute vec2 aTS;
      uniform float uTime, uNight;
      varying vec3 vCol; varying vec3 vN;
      ${ROT}
      void main(){
        float seed = aTS.y;
        float k = clamp((uTime-aTS.x)/4.5, 0.0, 1.0); float e = k*k*(3.0-2.0*k);
        vec3 farP = cameraPosition+aDir*900.0;
        vec3 c = mix(aFrom, farP, e);
        float s = mix(0.2, 2.2+2.2*fract(seed*3.1), e);
        float ang = uTime*0.3+seed*10.0;
        vec3 ax = normalize(vec3(0.3, 1.0, 0.2));
        vec3 p = rotAxis(position*vec3(0.55, 1.0, 0.55), ax, ang);
        vN = rotAxis(normal, ax, ang);
        float tw = 0.65+0.35*sin(uTime*(1.2+2.0*fract(seed*9.7))+seed*60.0);
        float day = 0.22+1.0*uNight;
        vec3 tint = mix(vec3(1.0, 0.85, 0.55), vec3(0.8, 0.9, 1.0), fract(seed*13.7));
        vCol = tint*mix(5.0, 3.2*day*smoothstep(-0.02, 0.2, aDir.y), e)*tw;
        gl_Position = projectionMatrix*viewMatrix*vec4(c+p*s, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying vec3 vN;
      void main(){ gl_FragColor = vec4(vCol*(0.7+0.3*abs(normalize(vN).y)), 1.0); }`,
  });
  const farMesh = new THREE.Mesh(gFar, mFar); farMesh.frustumCulled = false; farMesh.name = 'fx.farStars';
  group.add(farMesh);

  function syncNear() {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      sPos.array[i * 3] = s.pos.x; sPos.array[i * 3 + 1] = s.pos.y; sPos.array[i * 3 + 2] = s.pos.z;
      sBS.array[i * 2] = s.born; sBS.array[i * 2 + 1] = s.seed;
    }
    sPos.needsUpdate = sBS.needsUpdate = true;
    gS.instanceCount = list.length; gG.instanceCount = list.length;
    starMesh.visible = glowMesh.visible = list.length > 0;
  }
  function syncFar() {
    for (let i = 0; i < far.length; i++) {
      const f = far[i];
      fDir.array[i * 3] = f.dir[0]; fDir.array[i * 3 + 1] = f.dir[1]; fDir.array[i * 3 + 2] = f.dir[2];
      const fr = f.from || [0, 0, 0];
      fFrom.array[i * 3] = fr[0]; fFrom.array[i * 3 + 1] = fr[1]; fFrom.array[i * 3 + 2] = fr[2];
      fTS.array[i * 2] = f.t0; fTS.array[i * 2 + 1] = f.seed;
    }
    fDir.needsUpdate = fFrom.needsUpdate = fTS.needsUpdate = true;
    gFar.instanceCount = far.length; farMesh.visible = far.length > 0;
  }
  const r3 = (x) => Math.round(x * 1000) / 1000;
  function save() {
    store.write('p02.stars', {
      v: 1, n: nextId,
      list: list.map(s => [r3(s.pos.x), r3(s.pos.y), r3(s.pos.z), r3(s.seed), s.id]),
      far: far.map(f => [r3(f.dir[0]), r3(f.dir[1]), r3(f.dir[2]), r3(f.seed)]),
    });
  }
  function toFar(s) {
    // 塔から見た方向を持ち上げて、遠い空の星座へ
    _a.set(s.pos.x, s.pos.y * 2.2 + 14 + 22 * s.seed, s.pos.z);
    _a.x += (s.seed * 37.7 % 1 - 0.5) * 30; _a.z += (s.seed * 91.3 % 1 - 0.5) * 20;
    _a.normalize();
    far.push({ dir: [_a.x, _a.y, _a.z], from: [s.pos.x, s.pos.y, s.pos.z], t0: G.time, seed: s.seed });
    while (far.length > FAR_MAX) far.shift();
  }
  // 復元
  const sv = store.read('p02.stars');
  if (sv && sv.v === 1) {
    try {
      nextId = Math.max(1, sv.n | 0);
      for (const a of (sv.list || []).slice(-MAX)) if (a && isFinite(a[0] + a[1] + a[2])) {
        // id は保存値を引き継ぐ（再訪しても anchors() の id が変わらない）
        const id = (a[4] | 0) > 0 ? (a[4] | 0) : nextId++;
        if (id >= nextId) nextId = id + 1;
        list.push({ id, pos: new V3(a[0], a[1], a[2]), born: -100, seed: a[3] || rnd() });
      }
      for (const a of (sv.far || []).slice(-FAR_MAX)) if (a && isFinite(a[0] + a[1] + a[2])) far.push({ dir: [a[0], a[1], a[2]], from: null, t0: -100, seed: a[3] || rnd() });
    } catch (e) { list.length = 0; far.length = 0; }
  }
  syncNear(); syncFar();
  const gold = new THREE.Color(0xffc23a), pink = new THREE.Color(0xff8ac0);
  return {
    list, far, max: MAX, starMesh, farMesh,
    add(pos, opts = {}) {
      const s = { id: nextId++, pos: new V3().copy(pos), born: G.time, seed: rnd() + 0.01 };
      list.push(s);
      while (list.length > MAX) toFar(list.shift());
      syncNear(); syncFar();
      if (!opts.silent) {
        sparkles.burst(pos, 46, { color: gold, color2: pink, mixColors: true, speed: 4.2, life: 1.1, size: 0.045, gravity: 0.6, drag: 2.2, glow: 3.5 });
        sparkles.burst(pos, 14, { color: 0xffffff, speed: 1.2, life: 1.6, size: 0.03, gravity: -0.3, drag: 1.2, glow: 6 });
      }
      if (!opts.noSave) save();
      return s;
    },
    anchors() { return list.map(s => ({ id: 's' + s.id, pos: s.pos, radius: 1.8, kind: 'star' })); },
    clear() { list.length = 0; far.length = 0; syncNear(); syncFar(); save(); },
    save,
  };
}

// ===================================================================== 光の群れ
function makeLights(G, group, rnd, sparkles, stars) {
  const N = 420, MAXC = 160, PER_STAR = 16;
  const FREE = 0, HELD = 1, COLL = 2, STAR = 3, GONE = 4;
  const PAL = [[0xffc23a, 0.34], [0xff9a62, 0.2], [0xff9ac8, 0.18], [0x7dffc0, 0.1], [0x7cc8ff, 0.1], [0xffe9b8, 0.08]];
  const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N);
  const vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N);
  const hx = new Float32Array(N), hy = new Float32Array(N), hz = new Float32Array(N);
  const ph = new Float32Array(N), fq = new Float32Array(N), sz = new Float32Array(N), rn = new Float32Array(N);
  const st = new Uint8Array(N), ord = new Int16Array(N), tmr = new Float32Array(N), spawn = new Float32Array(N);
  const sx = new Float32Array(N), sy = new Float32Array(N), szz = new Float32Array(N);   // 星へ飛ぶ時の出発点
  const holdOf = new Int16Array(N);

  const home0 = surf.point(LAYOUT.lightsHome.u, LAYOUT.lightsHome.y);
  const center = home0.clone(), homeT = home0.clone();
  let radius = 5, radiusT = 5;

  const gC = instGeo(new THREE.IcosahedronGeometry(1, 0), N);
  const aPos = iattr(gC, 'aPos', N, 3), aSB = iattr(gC, 'aSB', N, 2), aCol = iattr(gC, 'aCol', N, 3, false);
  const gH = instGeo(new THREE.IcosahedronGeometry(1, 0), N);
  gH.setAttribute('aPos', aPos); gH.setAttribute('aSB', aSB); gH.setAttribute('aCol', aCol);
  for (let i = 0; i < N; i++) {
    // 中心ほど濃い、少しつぶれた球
    const z = rnd() * 2 - 1, a = rnd() * TAU, rr = Math.sqrt(1 - z * z), r = Math.pow(rnd(), 0.6);
    hx[i] = rr * Math.cos(a) * r; hy[i] = z * r * 0.62; hz[i] = rr * Math.sin(a) * r;
    px[i] = center.x + hx[i] * radius; py[i] = center.y + hy[i] * radius; pz[i] = center.z + hz[i] * radius;
    ph[i] = rnd() * 100; fq[i] = 0.25 + 0.45 * rnd(); sz[i] = 0.05 + 0.05 * rnd(); rn[i] = rnd(); spawn[i] = 1;
    let t = rnd(), k = 0; while (k < PAL.length - 1 && t > PAL[k][1]) { t -= PAL[k][1]; k++; }
    _c1.set(PAL[k][0]);
    aCol.array[i * 3] = _c1.r; aCol.array[i * 3 + 1] = _c1.g; aCol.array[i * 3 + 2] = _c1.b;
  }
  const VS_L = (shell) => /* glsl */`
    attribute vec3 aPos, aCol; attribute vec2 aSB; uniform float uNight;
    varying vec3 vCol; varying vec3 vCtr; varying float vR; varying vec3 vWP;
    void main(){
      float b = aSB.y*(1.0+0.25*uNight);
      float cd = length(aPos-cameraPosition);
      vCtr = aPos; vR = aSB.x*${shell ? '2.3' : '0.5'}*smoothstep(0.35, 2.6, cd);   // 目の前の光は小さく（大きな円盤で顔を隠さない）
      vec4 wp = vec4(aPos+position*1.2585*vR, 1.0);
      vWP = wp.xyz;
      vCol = aCol*b*${shell ? '0.7*mix(1.0, 0.45, uNight)*smoothstep(0.7, 4.5, cd)' : '1.0'};   // 目の前の光で画面が白く飛ばないように
      gl_Position = projectionMatrix*viewMatrix*wp;
    }`;
  const lu = { ...atmo.u };
  const mC = new THREE.ShaderMaterial({
    uniforms: lu, vertexShader: VS_L(false),
    fragmentShader: /* glsl */`
      ${BALL}
      ${GLSL.atmo}
      void main(){
        vec3 V; float dist; float rp2 = ballRp2(V, dist);
        if (rp2 > 1.0) discard;
        float nv = sqrt(1.0-rp2);
        vec3 c = mix(vCol, vec3(dot(vCol, vec3(0.34)))*vec3(1.0, 0.98, 0.92), 0.22+0.3*nv*nv)*(3.0+2.2*nv);   // 芯は白熱
        gl_FragColor = vec4(applyAtmo(c, vCtr), clamp((1.0-rp2)/(fwidth(rp2)+1e-6), 0.0, 1.0));
      }`,
    alphaToCoverage: true,
  });
  const core = new THREE.Mesh(gC, mC); core.frustumCulled = false; core.name = 'fx.lights';
  const mH = new THREE.ShaderMaterial({ uniforms: lu, vertexShader: VS_L(true), fragmentShader: GLOW_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const shell = new THREE.Mesh(gH, mH); shell.frustumCulled = false; shell.renderOrder = 6; shell.name = 'fx.lightShells';
  group.add(core); group.add(shell);

  // 追従対象の履歴（彗星の尾）
  const HN = 200;
  const hpx = new Float32Array(HN), hpy = new Float32Array(HN), hpz = new Float32Array(HN), hpt = new Float32Array(HN);
  const htx = new Float32Array(HN), hty = new Float32Array(HN), htz = new Float32Array(HN);
  let hHead = -1, hCount = 0, follow = null, followSpeed = 0;
  const lastT = new V3(0, 1, 0);
  function pushHist(p, t) {
    if (hCount > 0) {
      const j = hHead, dx = p.x - hpx[j], dy = p.y - hpy[j], dz = p.z - hpz[j], d = Math.hypot(dx, dy, dz), dtm = Math.max(t - hpt[j], 1e-4);
      if (d > 30) { hCount = 0; hHead = -1; }                 // 瞬間移動 → 履歴を捨てる
      else {
        followSpeed = lerp(followSpeed, d / dtm, 0.25);
        if (d > 1e-4) { _a.set(dx / d, dy / d, dz / d); lastT.lerp(_a, 0.35).normalize(); }
      }
    }
    hHead = (hHead + 1) % HN; hCount = Math.min(hCount + 1, HN);
    hpx[hHead] = p.x; hpy[hHead] = p.y; hpz[hHead] = p.z; hpt[hHead] = t;
    htx[hHead] = lastT.x; hty[hHead] = lastT.y; htz[hHead] = lastT.z;
  }
  function sampleHist(tq, outP, outT) {
    let j = hHead;
    for (let n = 1; n < hCount; n++) {
      const k = (j - 1 + HN) % HN;
      if (hpt[k] <= tq) {
        const f = sat((tq - hpt[k]) / Math.max(hpt[j] - hpt[k], 1e-5));
        outP.set(lerp(hpx[k], hpx[j], f), lerp(hpy[k], hpy[j], f), lerp(hpz[k], hpz[j], f));
        outT.set(htx[j], hty[j], htz[j]);
        return;
      }
      j = k;
    }
    outP.set(hpx[j], hpy[j], hpz[j]); outT.set(htx[j], hty[j], htz[j]);
  }

  const holds = [];           // { ref, ids:[] }
  let collected = 0;
  let job = null;             // 星化の進行 { t0, targets:[V3], made:[bool], onDone, done }
  const gold = new THREE.Color(0xffc94d);

  function reorder() {        // 追従の順番を詰め直す
    const ids = [];
    for (let i = 0; i < N; i++) if (st[i] === COLL) ids.push(i);
    ids.sort((a, b) => ord[a] - ord[b]);
    for (let k = 0; k < ids.length; k++) ord[ids[k]] = k;
    collected = ids.length;
  }
  const api = {
    count: N, center, core, shell,
    get collected() { return collected; },
    get radius() { return radius; },
    setHome(pos, r) { homeT.copy(pos); if (r != null) radiusT = r; },
    // 即座に群れごと移す（初期配置や撮影用）
    warp(pos, r) {
      homeT.copy(pos); if (r != null) radius = radiusT = r;
      _a.copy(pos).sub(center); center.copy(pos);
      for (let i = 0; i < N; i++) if (st[i] === FREE) { px[i] += _a.x; py[i] += _a.y; pz[i] += _a.z; }
    },
    collect(pos, r) {
      let n = 0; const r2 = r * r;
      for (let i = 0; i < N && collected < MAXC; i++) {
        if (st[i] !== FREE || spawn[i] < 0.6) continue;
        const dx = px[i] - pos.x, dy = py[i] - pos.y, dz = pz[i] - pos.z;
        if (dx * dx + dy * dy + dz * dz < r2) { st[i] = COLL; ord[i] = collected++; tmr[i] = 0; n++; }
      }
      if (n > 0) sparkles.burst(pos, Math.min(4 + n * 2, 30), { color: gold, speed: 2.2, life: 0.7, size: 0.03, gravity: 0, drag: 2.5, glow: 4, radius: r * 0.5 });
      return n;
    },
    setFollow(v) { follow = v || null; if (!follow) followSpeed = 0; },
    holdAt(pos, n = 8) {
      const cand = [];
      for (let i = 0; i < N; i++) if (st[i] === FREE) { const dx = px[i] - pos.x, dy = py[i] - pos.y, dz = pz[i] - pos.z; cand.push([dx * dx + dy * dy + dz * dz, i]); }
      cand.sort((a, b) => a[0] - b[0]);
      const h = { ref: pos, ids: [] };
      for (let k = 0; k < Math.min(n, cand.length); k++) { const i = cand[k][1]; st[i] = HELD; ord[i] = k; holdOf[i] = holds.length; h.ids.push(i); }
      holds.push(h);
      return h;
    },
    release(ref) {
      for (let hi = holds.length - 1; hi >= 0; hi--) {
        const h = holds[hi];
        if (ref && h.ref !== ref && h !== ref) continue;
        for (const i of h.ids) if (st[i] === HELD) st[i] = FREE;
        holds.splice(hi, 1);
      }
      for (let hi = 0; hi < holds.length; hi++) for (const i of holds[hi].ids) holdOf[i] = hi;
    },
    toStars(positions, onDone) {
      const ids = [];
      for (let i = 0; i < N; i++) if (st[i] === COLL) ids.push(i);
      ids.sort((a, b) => ord[a] - ord[b]);
      const ns = Math.min(positions ? positions.length : 0, ids.length);
      if (ns === 0) { for (const i of ids) st[i] = FREE; collected = 0; job = { t0: G.time, targets: [], made: [], onDone, dur: 0.05 }; return 0; }
      const targets = positions.slice(0, ns).map(p => new V3().copy(p));
      for (let k = 0; k < ids.length; k++) {
        const i = ids[k], s = k % ns;
        if (Math.floor(k / ns) >= PER_STAR) { st[i] = FREE; continue; }       // 余りは群れへ帰る
        st[i] = STAR; ord[i] = s; tmr[i] = G.time + 0.3 * rn[i];
        sx[i] = px[i]; sy[i] = py[i]; szz[i] = pz[i];
      }
      collected = 0;
      job = { t0: G.time, targets, made: targets.map(() => false), onDone, dur: 2.0 };
      return ns;
    },
    update(dt) {
      const t = G.time;
      // 群れの中心: ふわっと移動（最大 ~8 m/s）
      _a.copy(homeT).sub(center); const dist = _a.length();
      if (dist > 1e-4) { const sp = Math.min(8, dist * 1.6 + 0.2); center.addScaledVector(_a, Math.min(1, sp * dt / dist)); }
      radius += (radiusT - radius) * (1 - Math.exp(-dt * 1.5));
      if (follow) pushHist(follow, t);
      // 星化の進行
      if (job) {
        const k = t - job.t0;
        if (job.targets.length && k >= 1.72) for (let s = 0; s < job.targets.length; s++) if (!job.made[s]) { job.made[s] = true; stars.add(job.targets[s]); }
        if (k >= job.dur) { const cb = job.onDone; job = null; if (cb) cb(); }
      }
      const slow = 1 - sat(followSpeed / 4);
      for (let i = 0; i < N; i++) {
        let scale = sz[i], bright = 0.72 + 0.28 * Math.sin(t * (1.3 + 2.2 * rn[i]) + ph[i]);
        let gx, gy, gz, k = 3.0, c = 2.6, vmax = 14, chase = false;
        const s = st[i];
        if (s === GONE) {
          if (t >= tmr[i]) {     // 群れの中へ湧き直す
            st[i] = FREE; spawn[i] = 0;
            px[i] = center.x + hx[i] * radius; py[i] = center.y + hy[i] * radius; pz[i] = center.z + hz[i] * radius;
            vx[i] = vy[i] = vz[i] = 0;
          } else { aSB.array[i * 2] = 0; aSB.array[i * 2 + 1] = 0; continue; }
        }
        if (spawn[i] < 1) spawn[i] = Math.min(1, spawn[i] + dt / 1.1);
        if (s === STAR) {
          const q = job ? job.targets[ord[i]] : null;
          const u = q ? sat((t - tmr[i]) / 1.6) : 1;
          if (!q || u >= 1) { st[i] = GONE; tmr[i] = t + 2 + 4 * rn[i]; aSB.array[i * 2] = 0; continue; }
          const e = u * u * (3 - 2 * u);
          _a.set(q.x - sx[i], q.y - sy[i], q.z - szz[i]); const L = _a.length() || 1; _a.multiplyScalar(1 / L);
          _b.set(0, 1, 0).cross(_a); if (_b.lengthSq() < 1e-4) _b.set(1, 0, 0); _b.normalize(); _c.copy(_a).cross(_b);
          const ang = 9 * u + ph[i], R = (0.5 + Math.min(L * 0.12, 1.6)) * Math.sin(Math.PI * u) * (0.6 + 0.8 * rn[i]);
          px[i] = sx[i] + (q.x - sx[i]) * e + (_b.x * Math.cos(ang) + _c.x * Math.sin(ang)) * R;
          py[i] = sy[i] + (q.y - sy[i]) * e + (_b.y * Math.cos(ang) + _c.y * Math.sin(ang)) * R;
          pz[i] = szz[i] + (q.z - szz[i]) * e + (_b.z * Math.cos(ang) + _c.z * Math.sin(ang)) * R;
          scale *= 1.15 * (1 - 0.5 * smoothstep(0.8, 1, u)); bright = 1.5;
        } else {
          if (s === COLL) {
            if (follow && hCount > 0) {
              const j = ord[i], delay = 0.03 + 0.011 * j;
              sampleHist(t - delay, _d, _e);
              if (slow > 0.5) _e.lerp(_a.set(0, 1, 0), slow).normalize();
              _b.set(0, 1, 0).cross(_e); if (_b.lengthSq() < 1e-4) _b.set(1, 0, 0); _b.normalize(); _c.copy(_e).cross(_b);
              const ang = j * 2.39996 + t * (3.6 - 1.4 * delay);
              const R = 0.22 + 0.55 * Math.pow(delay / 1.9, 0.7) * (0.5 + 0.5 * rn[i]) + (0.5 + 1.1 * rn[i]) * slow;
              const along = (((rn[i] * 7.31) % 1) - 0.4) * 2.4 * slow;
              gx = _d.x + (_b.x * Math.cos(ang) + _c.x * Math.sin(ang)) * R + _e.x * along;
              gy = _d.y + (_b.y * Math.cos(ang) + _c.y * Math.sin(ang)) * R + _e.y * along;
              gz = _d.z + (_b.z * Math.cos(ang) + _c.z * Math.sin(ang)) * R + _e.z * along;
              // カメラと追従対象(姫)を結ぶ線のまわりは空けておく（顔を光で隠さない）
              {
                const cam = G.camera.position;
                let cx = cam.x - follow.x, cy = cam.y - follow.y, cz = cam.z - follow.z; const L = Math.hypot(cx, cy, cz) || 1; cx /= L; cy /= L; cz /= L;
                const ox = gx - follow.x, oy = gy - follow.y, oz = gz - follow.z, tt = ox * cx + oy * cy + oz * cz;
                if (tt > -0.2 && tt < L) {
                  let dx = ox - cx * tt, dy = oy - cy * tt, dz = oz - cz * tt; let dl = Math.hypot(dx, dy, dz);
                  const keep = 0.62;
                  if (dl < keep) {
                    if (dl < 1e-3) { dx = _b.x; dy = _b.y; dz = _b.z; dl = 1; }
                    const f2 = keep / dl; gx = follow.x + cx * tt + dx * f2; gy = follow.y + cy * tt + dy * f2; gz = follow.z + cz * tt + dz * f2;
                  }
                }
              }
              // 捕まえた直後はゆっくり、すぐに遅れの小さい追従へ
              tmr[i] = Math.min(1, tmr[i] + dt * 2.2);
              const f = 1 - Math.exp(-dt * lerp(5, 34, tmr[i]));
              const nx = px[i] + (gx - px[i]) * f, ny = py[i] + (gy - py[i]) * f, nz = pz[i] + (gz - pz[i]) * f;
              if (dt > 1e-5) { vx[i] = (nx - px[i]) / dt; vy[i] = (ny - py[i]) / dt; vz[i] = (nz - pz[i]) / dt; }
              px[i] = nx; py[i] = ny; pz[i] = nz;
              chase = true;
            } else { gx = px[i]; gy = py[i] + 0.1 * Math.sin(t * fq[i] * 3 + ph[i]); gz = pz[i]; k = 2; c = 2.5; }
            bright *= 1.35; scale *= 1.1;
          } else if (s === HELD) {
            const h = holds[holdOf[i]];
            if (!h) { st[i] = FREE; continue; }
            const n = h.ids.length, ang = t * 0.9 + ord[i] * TAU / n;
            gx = h.ref.x + Math.cos(ang) * 0.55; gz = h.ref.z + Math.sin(ang) * 0.55;
            gy = h.ref.y + 0.14 * Math.sin(ang * 2 + t * 1.3);
            k = 16; c = 7; vmax = 18; bright *= 1.2;
          } else {
            const A = 0.9, w = t * fq[i];
            gx = center.x + hx[i] * radius + A * (Math.sin(w + ph[i]) + 0.5 * Math.sin(w * 2.3 + ph[i] * 1.7));
            gy = center.y + hy[i] * radius + A * 0.7 * (Math.sin(w * 1.3 + ph[i] * 2.1) + 0.4 * Math.sin(w * 2.9 + ph[i]));
            gz = center.z + hz[i] * radius + A * (Math.cos(w * 0.9 + ph[i] * 1.3) + 0.5 * Math.sin(w * 2.1 + ph[i] * 0.7));
          }
          if (!chase) {
            // 半陰的オイラー（バネ＋減衰）
            const ax = k * (gx - px[i]) - c * vx[i], ay = k * (gy - py[i]) - c * vy[i], az = k * (gz - pz[i]) - c * vz[i];
            vx[i] += ax * dt; vy[i] += ay * dt; vz[i] += az * dt;
            const v2 = vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
            if (v2 > vmax * vmax) { const f = vmax / Math.sqrt(v2); vx[i] *= f; vy[i] *= f; vz[i] *= f; }
            px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt;
          }
        }
        aPos.array[i * 3] = px[i]; aPos.array[i * 3 + 1] = py[i]; aPos.array[i * 3 + 2] = pz[i];
        const sp = spawn[i];
        aSB.array[i * 2] = scale * sp * sp * (3 - 2 * sp); aSB.array[i * 2 + 1] = bright;
      }
      aPos.needsUpdate = true; aSB.needsUpdate = true;
    },
  };
  return api;
}

// ===================================================================== 滑った軌跡
function makeTrails(G, group, rnd, store) {
  const SLOTS = 6, MAXP = 360, RS = 4, RAD = 0.042, STEP = 0.5, BEAD = 1.5, MAXB = 800;
  const FADE = [1.0, 0.72, 0.54, 0.42, 0.33, 0.26];
  const index = [];
  for (let i = 0; i < MAXP - 1; i++) for (let j = 0; j < RS; j++) {
    const a = i * RS + j, b = i * RS + (j + 1) % RS, c = a + RS, d = b + RS;
    index.push(a, b, c, b, d, c);
  }
  const VS_T = /* glsl */`
    attribute float aS; uniform float uTime, uFade, uLen, uLive;
    varying vec3 vN; varying vec3 vWP; varying float vS;
    void main(){ vN = normal; vS = aS;
      // 両端は細くすぼまって消える（暗い切り口を見せない）
      float e = smoothstep(0.0, 1.5, aS)*smoothstep(0.0, 1.5, uLen-aS) + uLive*exp(-max(uLen-aS, 0.0)*0.35)*0.9;
      vec3 ctr = position - normal*${RAD.toFixed(4)};
      float nearK = smoothstep(1.2, 6.0, length(ctr - cameraPosition));      // 目の前では細く（太い帯で画面をふさがない）
      vec4 wp = vec4(ctr + normal*${RAD.toFixed(4)}*sqrt(clamp(e, 0.0, 1.0))*mix(0.12, 1.0, nearK), 1.0); vWP = wp.xyz; gl_Position = projectionMatrix*viewMatrix*wp; }`;
  const FS_T = /* glsl */`
    uniform float uFade, uLen, uLive, uNight;
    varying vec3 vN; varying vec3 vWP; varying float vS;
    ${GLSL.atmo}
    void main(){
      vec3 V = normalize(cameraPosition-vWP); float nv = abs(dot(normalize(vN), V));
      // 金→桃→藤→ミント がゆっくり流れる
      float h = vS*0.045-uTime*0.05;
      vec3 pal = 0.55+0.45*cos(6.2832*(h+vec3(0.0, 0.25, 0.45)));
      vec3 col = mix(vec3(1.0, 0.56, 0.12), pal*pal*vec3(1.0, 0.7, 0.95), 0.4);
      float pulse = 0.62+0.38*sin(vS*0.8-uTime*1.5);                  // ゆっくり脈打つ
      float head = uLive*exp(-max(uLen-vS, 0.0)*0.35)*3.0;            // 描いている最中の先端は明るい
      float ends = smoothstep(0.0, 1.5, vS)*smoothstep(0.0, 1.5, uLen-vS)+head*0.3;
      vec3 c = col*(1.5+1.3*pulse+head)*(0.4+0.8*nv*nv)*uFade*mix(0.55, 1.0, clamp(ends, 0.0, 1.0))*mix(1.0, 0.55, uNight);
      gl_FragColor = vec4(applyAtmo(c, vWP), 1.0);
    }`;
  const slots = [];
  for (let s = 0; s < SLOTS; s++) {
    const geo = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(MAXP * RS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const nor = new THREE.BufferAttribute(new Float32Array(MAXP * RS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const aS = new THREE.BufferAttribute(new Float32Array(MAXP * RS), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pos); geo.setAttribute('normal', nor); geo.setAttribute('aS', aS);
    geo.setIndex(index); geo.setDrawRange(0, 0);
    const u = { ...atmo.u, uFade: { value: 1 }, uLen: { value: 0 }, uLive: { value: 0 } };
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS_T, fragmentShader: FS_T }));
    mesh.frustumCulled = false; mesh.visible = false; mesh.name = 'fx.trail' + s;
    group.add(mesh);
    slots.push({ geo, pos, nor, aS, mesh, u, pts: [], n: 0, len: 0, N: new V3(), used: false, live: false, slot: s });
  }
  // 粒（軌跡に沿って 1.5m おき）
  const gB = instGeo(new THREE.OctahedronGeometry(1, 0), 0);
  const bPos = iattr(gB, 'aPos', MAXB, 3), bSF = iattr(gB, 'aSF', MAXB, 2);
  const mB = new THREE.ShaderMaterial({
    uniforms: { ...atmo.u },
    vertexShader: /* glsl */`
      attribute vec3 aPos; attribute vec2 aSF; uniform float uTime;
      varying vec3 vCol; varying vec3 vN; varying vec3 vWP;
      ${ROT}
      void main(){
        float seed = aSF.x;
        float tw = max(sin(uTime*(0.8+1.4*fract(seed*7.1))+seed*50.0), 0.0);
        float s = 0.035+0.05*tw*tw;
        vec3 ax = normalize(vec3(fract(seed*3.7)-0.5, 1.0, fract(seed*9.1)-0.5));
        float ang = uTime*(0.6+fract(seed*5.3))+seed*30.0;
        vec3 p = rotAxis(position*vec3(0.55, 1.0, 0.55), ax, ang);
        vN = rotAxis(normal, ax, ang);
        vec4 wp = vec4(aPos+p*s, 1.0); vWP = wp.xyz;
        vec3 tint = mix(vec3(1.0, 0.85, 0.5), vec3(1.0, 0.75, 0.9), fract(seed*11.3));
        vCol = tint*(1.0+3.0*tw*tw)*aSF.y;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying vec3 vN; varying vec3 vWP;
      ${GLSL.atmo}
      void main(){ vec3 V = normalize(cameraPosition-vWP); gl_FragColor = vec4(applyAtmo(vCol*(0.55+0.45*abs(dot(normalize(vN), V))), vWP), 1.0); }`,
  });
  const beads = new THREE.Mesh(gB, mB); beads.frustumCulled = false; beads.visible = false; beads.name = 'fx.trailBeads';
  group.add(beads);

  let order = [];       // 古い→新しい
  let cur = null;
  const T = new V3(), B = new V3(), P = new V3(), Pp = new V3();
  function ring(sl, i, p, s) {
    B.copy(T).cross(sl.N).normalize();
    for (let j = 0; j < RS; j++) {
      const a = j / RS * TAU, cs = Math.cos(a), sn = Math.sin(a), o = (i * RS + j) * 3;
      const nx = sl.N.x * cs + B.x * sn, ny = sl.N.y * cs + B.y * sn, nz = sl.N.z * cs + B.z * sn;
      sl.pos.array[o] = p.x + nx * RAD; sl.pos.array[o + 1] = p.y + ny * RAD; sl.pos.array[o + 2] = p.z + nz * RAD;
      sl.nor.array[o] = nx; sl.nor.array[o + 1] = ny; sl.nor.array[o + 2] = nz;
      sl.aS.array[i * RS + j] = s;
    }
  }
  function addPoint(sl, x, y, z, quiet) {
    if (sl.n >= MAXP) return false;
    const i = sl.n; sl.pts.push(x, y, z); sl.n++;
    if (i === 0) return true;
    P.set(x, y, z); Pp.set(sl.pts[(i - 1) * 3], sl.pts[(i - 1) * 3 + 1], sl.pts[(i - 1) * 3 + 2]);
    T.copy(P).sub(Pp); const d = T.length(); if (d < 1e-5) { sl.pts.length -= 3; sl.n--; return true; } T.multiplyScalar(1 / d);
    if (i === 1) {
      sl.N.set(0, 1, 0); if (Math.abs(T.y) > 0.95) sl.N.set(1, 0, 0);
      sl.N.addScaledVector(T, -sl.N.dot(T)).normalize();
      ring(sl, 0, Pp, 0);
    } else sl.N.addScaledVector(T, -sl.N.dot(T)).normalize();
    sl.len += d;
    ring(sl, i, P, sl.len);
    sl.geo.setDrawRange(0, (sl.n - 1) * RS * 6);
    if (!quiet) { const lo = Math.max(0, i - 1); touch(sl.pos, lo * RS, (i + 1) * RS - 1); touch(sl.nor, lo * RS, (i + 1) * RS - 1); touch(sl.aS, lo * RS, (i + 1) * RS - 1); }
    sl.u.uLen.value = sl.len; sl.mesh.visible = sl.n >= 2;
    return true;
  }
  function reset(sl) { sl.pts.length = 0; sl.n = 0; sl.len = 0; sl.used = false; sl.live = false; sl.mesh.visible = false; sl.geo.setDrawRange(0, 0); sl.u.uLen.value = 0; sl.u.uLive.value = 0; }
  function refresh() {
    // 新しいほど明るく
    for (let k = 0; k < order.length; k++) order[k].u.uFade.value = FADE[Math.min(order.length - 1 - k, FADE.length - 1)];
    // 粒を作り直す
    let nb = 0;
    for (const sl of order) {
      let acc = BEAD * 0.5; const f = sl.u.uFade.value;
      for (let i = 1; i < sl.n && nb < MAXB; i++) {
        const ax = sl.pts[(i - 1) * 3], ay = sl.pts[(i - 1) * 3 + 1], az = sl.pts[(i - 1) * 3 + 2];
        const d = Math.hypot(sl.pts[i * 3] - ax, sl.pts[i * 3 + 1] - ay, sl.pts[i * 3 + 2] - az);
        acc += d;
        if (acc >= BEAD) {
          acc -= BEAD;
          const h = Math.sin((sl.slot * 131 + i) * 12.9898) * 43758.5453, seed = h - Math.floor(h) + 0.01;
          const a = seed * 50, r = 0.11;
          bPos.array[nb * 3] = sl.pts[i * 3] + Math.cos(a) * r; bPos.array[nb * 3 + 1] = sl.pts[i * 3 + 1] + Math.sin(a * 1.7) * r; bPos.array[nb * 3 + 2] = sl.pts[i * 3 + 2] + Math.sin(a) * r;
          bSF.array[nb * 2] = seed; bSF.array[nb * 2 + 1] = f; nb++;
        }
      }
    }
    gB.instanceCount = nb; beads.visible = nb > 0; bPos.needsUpdate = bSF.needsUpdate = true;
  }
  const r2 = (x) => Math.round(x * 100) / 100;
  function save() { store.write('p02.trails', { v: 1, t: order.filter(sl => !sl.live && sl.n >= 4).map(sl => sl.pts.map(r2)) }); }
  // 復元
  const sv = store.read('p02.trails');
  if (sv && sv.v === 1 && Array.isArray(sv.t)) {
    try {
      for (const arr of sv.t.slice(-SLOTS)) {
        if (!Array.isArray(arr) || arr.length < 12) continue;
        const sl = slots.find(s => !s.used); if (!sl) break;
        sl.used = true;
        for (let i = 0; i + 2 < arr.length; i += 3) if (isFinite(arr[i] + arr[i + 1] + arr[i + 2])) addPoint(sl, arr[i], arr[i + 1], arr[i + 2], true);
        sl.pos.needsUpdate = sl.nor.needsUpdate = sl.aS.needsUpdate = true;
        order.push(sl);
      }
    } catch (e) { for (const sl of slots) reset(sl); order = []; }
    refresh();
  }
  let beadAcc = 0;
  return {
    slots, beads,
    get count() { return order.length; },
    begin() {
      if (cur) this.end();
      let sl = slots.find(s => !s.used);
      if (!sl) { sl = order.shift(); reset(sl); }
      sl.used = true; sl.live = true; sl.u.uLive.value = 1; cur = sl; order.push(sl); beadAcc = 0;
      refresh();
    },
    push(pos) {
      if (!cur) return;
      const n = cur.n;
      if (n > 0) {
        const dx = pos.x - cur.pts[(n - 1) * 3], dy = pos.y - cur.pts[(n - 1) * 3 + 1], dz = pos.z - cur.pts[(n - 1) * 3 + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < STEP * STEP) return;
        if (d2 > 400) { this.end(); return; }          // 瞬間移動は軌跡にしない
        beadAcc += Math.sqrt(d2);
      }
      addPoint(cur, pos.x, pos.y, pos.z, false);
      if (beadAcc >= BEAD) { beadAcc = 0; refresh(); }
    },
    end() {
      if (!cur) return;
      const sl = cur; cur = null; sl.live = false; sl.u.uLive.value = 0;
      if (sl.n < 4) { reset(sl); order = order.filter(o => o !== sl); }
      refresh(); save();
    },
    clear() { for (const sl of slots) reset(sl); order = []; cur = null; refresh(); save(); },
    update(dt) { if (cur) cur.u.uLive.value = 1; },
  };
}

// ===================================================================== まとめ
export function createFx(G) {
  const group = new THREE.Group(); group.name = 'fx'; G.scene.add(group);
  const rnd = mulberry32(90210);
  let fresh = false;
  try { fresh = new URLSearchParams(location.search).has('fresh'); } catch (e) { /* noop */ }
  const store = {
    read(key) { if (fresh) return null; try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (e) { return null; } },
    write(key, obj) { try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) { /* 保存できなくても続行 */ } },
  };
  const sparkles = makeSparkles(G, group, rnd);
  const droplets = makeDroplets(G, group, rnd);
  const stars = makeStars(G, group, rnd, store, sparkles);
  const lights = makeLights(G, group, rnd, sparkles, stars);
  const trails = makeTrails(G, group, rnd, store);
  return {
    group, sparkles, droplets, lights, stars, trails,
    update(dt) {
      lights.update(dt);
      droplets.update(dt);
      trails.update(dt);
      sparkles.update(dt);     // 最後: 他の更新が出した粒もこのフレームで反映
    },
  };
}

// 窓の外: 夜空（星・うす雲）から朝焼けへ変わる空、遠い山なみと町の灯、流れ星
import { THREE, makeMat } from './gl.js';
import { WIN } from './world.js';
import { rng, lerp, smooth } from './util.js';

export function buildSky(scene) {
  const SU = { uDawn: { value: 0 }, uSunDir: { value: new THREE.Vector3(0.6, 0.05, -0.8).normalize() }, uFlash: { value: 0 } };
  const skyMat = makeMat({
    name: 'sky', shadow: false, noLight: true, side: THREE.BackSide, depthWrite: false,
    uniforms: SU,
    fragHead: /* glsl */`uniform float uDawn, uFlash; uniform vec3 uSunDir;`,
    frag: /* glsl */`
      vec3 d = normalize(vOP);
      float h = d.y;
      // 夜
      vec3 night = mix(vec3(0.030, 0.050, 0.120), vec3(0.006, 0.010, 0.040), smoothstep(-0.30, 0.5, h));
      night += vec3(0.030, 0.042, 0.085) * exp(-max(h + 0.26, 0.0) * 9.0);         // 地平のもや（月あかり）。塔は高く、地平は目より下
      // 星
      vec3 q = d * 150.0; vec3 id = floor(q); vec3 fr = fract(q) - 0.5;
      float rnd = hash31(id);
      float star = smoothstep(0.945, 1.0, rnd) * smoothstep(0.24, 0.0, length(fr + (vec3(hash31(id + 1.0), hash31(id + 2.0), hash31(id + 3.0)) - 0.5) * 0.5));
      star *= 0.55 + 0.45 * sin(uTime * (1.5 + 4.0 * hash31(id + 5.0)) + rnd * 100.0);
      vec3 starCol = mix(vec3(0.8, 0.9, 1.3), vec3(1.3, 1.0, 0.7), hash31(id + 7.0));
      night += starCol * star * 3.4 * smoothstep(-0.42, -0.25, h);
      // うす雲
      float cl = fbm(vec2(atan(d.x, -d.z) * 3.0 + uTime * 0.004, h * 9.0)) * smoothstep(0.5, 0.0, abs(h - 0.12));
      night += vec3(0.035, 0.045, 0.08) * smoothstep(0.45, 0.8, cl);
      // 朝
      float sunA = max(dot(d, uSunDir), 0.0);
      vec3 dawn = mix(vec3(1.25, 0.62, 0.30), vec3(0.30, 0.48, 0.90), smoothstep(-0.28, 0.40, h));
      dawn = mix(dawn, vec3(1.3, 0.55, 0.50), smoothstep(0.30, 0.0, abs(h + 0.08)) * 0.5);
      dawn += vec3(2.2, 1.3, 0.6) * pow(sunA, 6.0) + vec3(6.0, 4.2, 2.2) * pow(sunA, 90.0);
      dawn += vec3(0.9, 0.5, 0.45) * smoothstep(0.5, 0.85, cl) * 0.8;
      col = mix(night, dawn, uDawn);
      col += vec3(0.7, 0.85, 1.2) * uFlash;
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(120, 48, 32), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
  // 遠い山なみ（3重）
  const hillMat = makeMat({
    name: 'hills', shadow: false, noLight: true, uniforms: SU,
    vertHead: `attribute float aLayer; varying float vLayer; varying float vHt;`,
    vert: `vLayer = aLayer; vHt = uv.y;`,
    fragHead: `uniform float uDawn; varying float vLayer; varying float vHt;`,
    frag: /* glsl */`
      vec3 night = mix(vec3(0.012, 0.022, 0.050), vec3(0.030, 0.048, 0.095), vLayer);
      vec3 dawn = mix(vec3(0.10, 0.09, 0.16), vec3(0.55, 0.38, 0.42), vLayer);
      col = mix(night, dawn, uDawn) * (0.8 + 0.4 * vHt);
    `,
  });
  {
    const pos = [], uv = [], lay = [], idx = [];
    const R = rng(21);
    for (let L = 0; L < 3; L++) {
      const rad = 34 + L * 22, n = 160, base = pos.length / 3, ph = R.range(0, 10);
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const hgt = (-15.5 + L * 2.4) + (2.2 + L * 1.6) * (0.5 + 0.5 * Math.sin(a * 3 + ph) * Math.sin(a * 7.3 + ph * 2)) + 1.2 * Math.sin(a * 17 + ph * 3) * 0.5 + 0.7 * Math.sin(a * 41 + ph);
        pos.push(rad * Math.sin(a), -40, -rad * Math.cos(a), rad * Math.sin(a), hgt, -rad * Math.cos(a));
        uv.push(0, 0, 0, 1); lay.push(L / 2, L / 2);
      }
      for (let i = 0; i < n; i++) { const a = base + i * 2; idx.push(a, a + 2, a + 3, a, a + 3, a + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aLayer', new THREE.Float32BufferAttribute(lay, 1)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, hillMat); m.frustumCulled = false; hillMat.side = THREE.DoubleSide; scene.add(m);
    // 町の灯（小さな光の粒）
    const lm = makeMat({ name: 'town', shadow: false, noLight: true, uniforms: SU, fragHead: `uniform float uDawn;`, frag: `col = vec3(2.6, 1.6, 0.6) * (1.0 - 0.85 * uDawn) * (0.7 + 0.3 * sin(uTime * 3.0 + vWP.x * 5.0));` });
    const im = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.09, 0), lm, 70); const mm = new THREE.Matrix4();
    for (let i = 0; i < 70; i++) { const a = R.range(-0.9, 0.9) + (R() < 0.5 ? 0 : 0.2), rr = R.range(30, 52); mm.makeTranslation(rr * Math.sin(a), R.range(-17.5, -13.5), -rr * Math.cos(a)); im.setMatrixAt(i, mm); }
    im.frustumCulled = false; scene.add(im);
  }
  // 流れ星: 光る頭と長い尾（細長い立体）
  const starMat = makeMat({
    name: 'shootingStar', shadow: false, noLight: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uGain: { value: 0 } },
    fragHead: `uniform float uGain;`,
    frag: /* glsl */`float t = vUv.y; float rim = pow(max(abs(dot(N, V)), 0.0), 1.5);
      vec3 c = mix(vec3(0.5, 0.7, 1.6), vec3(2.2, 2.0, 1.6), smoothstep(0.75, 1.0, t));
      col = c * (pow(t, 2.2) * 6.0 + smoothstep(0.93, 1.0, t) * 60.0) * rim * uGain; alpha = 1.0;`,
  });
  const sg = new THREE.CylinderGeometry(0.02, 0.5, 1, 12, 16, true); sg.translate(0, 0.5, 0); // y: 0(尾) → 1(頭)
  { const p = sg.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); const r = 0.03 + 0.5 * Math.pow(y, 3.0) * (1.0 - smooth(0.9, 1.0, y) * 0.6); const l = Math.hypot(p.getX(i), p.getZ(i)) || 1; p.setX(i, p.getX(i) / l * r); p.setZ(i, p.getZ(i) / l * r); } sg.computeVertexNormals(); }
  const star = new THREE.Mesh(sg, starMat); star.frustumCulled = false; star.visible = false; scene.add(star);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), makeMat({ name: 'starHead', shadow: false, noLight: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: starMat.uniforms, fragHead: `uniform float uGain;`, frag: `col = vec3(1.6, 1.7, 2.2) * pow(max(dot(N, V), 0.0), 2.5) * 40.0 * uGain; alpha = 1.0;` }));
  head.frustumCulled = false; head.visible = false; scene.add(head);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion();
  const api = {
    SU, sky,
    // 流れ星を a → b の途中 u(0..1) に置く。len は尾の長さ
    setStar(a, b, u, len, gain) {
      if (gain <= 0) { star.visible = head.visible = false; return; }
      _a.copy(a); _b.copy(b); _d.subVectors(_b, _a); const L = _d.length(); _d.normalize();
      const hp = _a.clone().addScaledVector(_d, L * u);
      const tl = Math.min(len, L * u + 0.01);
      star.position.copy(hp).addScaledVector(_d, -tl);
      _q.setFromUnitVectors(_up, _d); star.quaternion.copy(_q);
      const w = 0.25 + 0.9 * (1 - u);            // 遠いほど太く（見かけの太さをそろえる）
      star.scale.set(w, tl, w); head.position.copy(hp); head.scale.setScalar(w * 0.9);
      starMat.uniforms.uGain.value = gain; star.visible = head.visible = true;
    },
  };
  return api;
}

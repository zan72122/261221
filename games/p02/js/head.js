// head.js — 姫の頭部: 肌(首の曲げ・あご・笑顔の変形) / 眼球・角膜 / まぶた / まつ毛 / 眉 / 歯
import { THREE, G, atmo, patchStd, GLSL, clamp, lerp, damp, sat, smoothstep, mulberry32, DEG } from './core.js';

const CM = 0.01;

// ------------------------------------------------------------ 肌マテリアル
// rigid=true は首の曲げやあごの変形なし（まぶた・腕など）
export function makeSkinMaterial(shared, rigid = false) {
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.5, metalness: 0,
    sheen: 0.35, sheenRoughness: 0.45, sheenColor: new THREE.Color(1.0, 0.78, 0.7),
    specularIntensity: 0.55, envMapIntensity: 0.6,
  });
  const deform = rigid ? `vExt = aExt;` : /* glsl */`
    vExt = aExt;
    float jw = aExt.z*uFace.x; float cj = cos(jw), sj = sin(jw);
    objectNormal.yz = vec2(cj*objectNormal.y - sj*objectNormal.z, sj*objectNormal.y + cj*objectNormal.z);
    float wN = smoothstep(uNeckRange.x, uNeckRange.y, position.y);
    vec4 qN = normalize(mix(vec4(0.0,0.0,0.0,1.0), uHeadQ, wN));
    objectNormal = qrot(qN, objectNormal);`;
  const deformPos = rigid ? '' : /* glsl */`
    { vec3 rj = transformed - vec3(transformed.x, uHinge.x, uHinge.y);
      transformed.yz = uHinge.xy + vec2(cj*rj.y - sj*rj.z, sj*rj.y + cj*rj.z);
      float sd = position.x < 0.0 ? -1.0 : 1.0;
      vec3 dc = position - vec3(sd*0.0172, -0.0484, 0.0775);
      float gc = exp(-dot(dc,dc)/(0.0165*0.0165));
      transformed += gc*(uFace.y*vec3(sd*0.0036, 0.0040, -0.0022) + uFace.z*vec3(-sd*0.0042, -0.0008, 0.0016));
      vec3 dk = position - vec3(sd*0.040, -0.026, 0.066);
      float gk = exp(-dot(dk,dk)/(0.021*0.021));
      transformed += gk*normal*(uFace.y*0.0022 + uFace.w*0.004) + gk*vec3(0.0, uFace.y*0.0016, 0.0);
      transformed = uNeckPivot + qrot(qN, transformed - uNeckPivot); }`;
  patchStd(mat, {
    uniforms: shared,
    vertPars: /* glsl */`
      attribute vec4 aExt; varying vec4 vExt;
      uniform vec4 uHeadQ; uniform vec3 uNeckPivot; uniform vec2 uNeckRange; uniform vec4 uFace; uniform vec2 uHinge;
      vec3 qrot(vec4 q, vec3 v){ return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }`,
    vertNormal: deform,
    vertPos: deformPos,
    fragPars: /* glsl */`varying vec4 vExt; uniform float uMagic; uniform vec3 uHairGlow;`,
    fragDiffuse: /* glsl */`diffuseColor.rgb *= mix(vec3(0.66, 0.40, 0.36), vec3(1.0), vExt.x);`,
    fragRough: /* glsl */`roughnessFactor = mix(0.60, 0.22, vExt.w);`,
    fragEmissive: /* glsl */`{
      vec3 Lv = normalize((viewMatrix*vec4(uSunDir, 0.0)).xyz); float ndl = dot(normal, Lv);
      float wrap = clamp((ndl+0.32)/1.32, 0.0, 1.0); float hard = clamp(ndl, 0.0, 1.0);
      vec3 Vv = normalize(vViewPosition);
      // 皮下散乱の近似: 明暗の境目が赤く回り込む / 薄い所(耳・小鼻)は逆光で透ける
      vec3 sss = (wrap-hard)*vec3(1.0, 0.34, 0.22)*0.30;
      float back = pow(clamp(dot(Lv, -Vv)*0.5+0.5, 0.0, 1.0), 3.0)*clamp(0.35-ndl, 0.0, 1.0);
      sss += vExt.y*back*vec3(1.0, 0.24, 0.12)*0.55;
      totalEmissiveRadiance += diffuseColor.rgb*uSunCol*sss*vExt.x;
      // 髪の魔法の輝きが顔を下からやわらかく照らす
      totalEmissiveRadiance += diffuseColor.rgb*uHairGlow*uMagic*(0.35+0.65*clamp(dot(normal, vec3(0.0,0.2,0.98)), 0.0, 1.0))*0.5;
    }`,
  });
  return mat;
}

// ------------------------------------------------------------ 眼球
function makeEyeball(P) {
  const R = P.EYE.R * CM, ri = 0.0118, depth = 0.0025;
  const NA = 72, NR = 56;
  const pos = [], idx = [];
  const thI = Math.asin(ri / R), zl = R * Math.cos(thI);
  for (let j = 0; j <= NR; j++) {
    const f = j / NR; let rho, z;
    if (f < 0.42) { const q = f / 0.42; rho = ri * q; z = zl - depth * (1 - q * q) * (0.4 + 0.6 * (1 - q)); }
    else { const th = thI + (Math.PI - thI) * Math.pow((f - 0.42) / 0.58, 1.25); rho = R * Math.sin(th); z = R * Math.cos(th); }
    for (let i = 0; i <= NA; i++) { const a = i / NA * Math.PI * 2; pos.push(Math.cos(a) * rho, Math.sin(a) * rho, z); }
  }
  for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + 1, c = a + NA + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...atmo.u, uR: { value: R }, uRi: { value: ri }, uGaze: { value: new THREE.Matrix3() }, uLid: { value: new THREE.Vector2(0.44, -0.44) }, uPupil: { value: 0.34 }, uFill: { value: new THREE.Color(0.3, 0.3, 0.3) }, uIrisA: { value: new THREE.Color('#d2b756') }, uIrisB: { value: new THREE.Color('#5fa652') }, uIrisC: { value: new THREE.Color('#1c5642') }, uHairGlow: { value: new THREE.Color(1, 0.8, 0.4) } },
    vertexShader: /* glsl */`
      uniform mat3 uGaze; uniform vec3 uSunDir; varying vec3 vL; varying vec3 vH; varying vec3 vN; varying vec3 vW; varying vec3 vLl;
      void main(){ vL = position; vH = uGaze*position; vN = normalize(mat3(modelMatrix)*normal); vLl = transpose(mat3(modelMatrix))*uSunDir;
        vec4 wp = modelMatrix*vec4(position,1.0); vW = wp.xyz; gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: /* glsl */`
      ${GLSL.noise}
      ${GLSL.atmo}
      uniform float uR, uRi, uPupil, uMagic; uniform vec2 uLid; uniform vec3 uFill, uIrisA, uIrisB, uIrisC, uHairGlow;
      varying vec3 vL; varying vec3 vH; varying vec3 vN; varying vec3 vW; varying vec3 vLl;
      void main(){
        vec3 N = normalize(vN); vec3 V = normalize(cameraPosition - vW);
        float rho = length(vL.xy)/uRi; float ang = atan(vL.y, vL.x);
        float front = step(0.0, vL.z);
        // 白目: 縁へ向けてごく淡い桃色と青み
        float edge = smoothstep(0.35, 0.95, length(vH.xy)/uR);
        vec3 sclera = mix(vec3(0.94, 0.925, 0.91), vec3(0.88, 0.74, 0.72), edge*0.5);
        // 虹彩: 瞳孔のまわりは金、中ほどは若葉色、外周は深い緑。放射状の繊維
        float fib = vnoise(vec3(ang*9.0, rho*2.2, 1.7))*0.6 + vnoise(vec3(ang*26.0, rho*5.0, 4.1))*0.4;
        vec3 iris = mix(uIrisA, uIrisB, smoothstep(uPupil+0.02, uPupil+0.34, rho + (fib-0.5)*0.14));
        iris = mix(iris, uIrisC, smoothstep(0.66, 1.0, rho + (fib-0.5)*0.1));
        iris *= 0.72 + 0.62*fib;
        iris *= 1.0 - 0.72*smoothstep(0.84, 1.0, rho);                         // 外周の濃い輪
        iris = mix(iris, vec3(0.012, 0.01, 0.012), 1.0 - smoothstep(uPupil-0.035, uPupil+0.02, rho));   // 瞳孔
        float inIris = (1.0 - smoothstep(0.985, 1.03, rho))*front;
        // 光: 白目はやわらかく、虹彩は光と反対側が明るむ（お椀状の集光）
        float ndl = dot(N, uSunDir);
        vec3 amb = mix(uAmbGround, uAmbSky, N.y*0.5+0.5);
        vec3 lightS = (uSunCol*clamp(ndl*0.5+0.5, 0.0, 1.0)*0.95 + amb*1.25 + uFill)*0.3183;
        vec2 l2 = normalize(vLl.xy + vec2(1e-4));
        float caust = clamp(dot(normalize(vL.xy+vec2(1e-5)), -l2), 0.0, 1.0)*smoothstep(uPupil, 0.9, rho);
        vec3 lightI = (uSunCol*(0.5 + 1.0*caust) + amb*1.5 + uFill*2.0)*0.3183;
        vec3 col = mix(sclera*lightS, iris*lightI, inIris);
        // まぶたの影（頭に固定した向きで判定）と目尻・目頭の陰り
        float el = asin(clamp(vH.y/uR, -1.0, 1.0));
        float sh = smoothstep(uLid.x-0.17, uLid.x+0.01, el)*0.5 + smoothstep(uLid.y+0.14, uLid.y-0.02, el)*0.16;
        sh += smoothstep(0.6, 0.9, abs(vH.x)/uR)*0.32;
        col *= 1.0 - clamp(sh, 0.0, 0.85);
        col += iris*inIris*(uHairGlow*uMagic*0.5 + 0.02);
        gl_FragColor = vec4(applyAtmo(col, vW), 1.0);
      }`,
  });
  return { geo: g, mat };
}
// 角膜: 透明で映り込みだけ。視線(カメラ)基準の2つのキャッチライト + 主光 + 空
function makeCornea(P) {
  const R = P.EYE.R * CM + 0.00012;
  const g = new THREE.SphereGeometry(R, 48, 20, 0, Math.PI * 2, 0, 0.72); g.rotateX(Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...atmo.u, uCatch: { value: 1 } },
    vertexShader: /* glsl */`varying vec3 vNv; varying vec3 vVv; varying vec3 vW; varying vec3 vNw;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vVv = -mv.xyz; vNv = normalize(normalMatrix*normal);
        vNw = normalize(mat3(modelMatrix)*normal); vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: /* glsl */`
      ${GLSL.atmo}
      uniform float uCatch; varying vec3 vNv; varying vec3 vVv; varying vec3 vW; varying vec3 vNw;
      void main(){
        vec3 N = normalize(vNv), V = normalize(vVv); vec3 Rv = reflect(-V, N);
        float fr = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
        // カメラ基準のキャッチライト（左上に大きな窓、右下に小さな反射）
        float c1 = smoothstep(0.9775, 0.9835, dot(Rv, normalize(vec3(-0.40, 0.52, 0.76))));
        float c2 = smoothstep(0.9930, 0.9965, dot(Rv, normalize(vec3(0.42, -0.30, 0.86))));
        vec3 Nw = normalize(vNw), Vw = normalize(cameraPosition - vW); vec3 Rw = reflect(-Vw, Nw);
        float sp = pow(clamp(dot(Rw, uSunDir), 0.0, 1.0), 900.0);
        vec3 sky = mix(uAmbGround, uAmbSky, clamp(Rw.y*0.6+0.5, 0.0, 1.0));
        vec3 col = (c1*1.0 + c2*0.5)*uCatch*(uAmbSky*0.55 + uSunCol*0.22 + 0.2) + sp*uSunCol*2.0 + sky*(0.02 + fr*0.3);
        gl_FragColor = vec4(col, 0.02 + fr*0.25);
      }`,
  });
  return { geo: g, mat };
}

// ------------------------------------------------------------ まぶた（眼球と同心の球殻）
// 縁の形は開口(アーモンド)の弧に合わせる。edge(t) = 縁の仰角(中心の頂点を0とした相対, rad)
function lidEdge(P, upper) {
  const A = P.ALMOND, Rc = P.EYE.R + (upper ? 0.058 : 0.048), inset = upper ? 0.035 : 0.02;
  const rim = (a) => {
    const aa = clamp(a, -A.c, A.c), over = Math.abs(a) - A.c;
    let b = upper ? A.ub + Math.sqrt(Math.max(A.ru * A.ru - (aa - A.ua) * (aa - A.ua), 0)) : A.lb - Math.sqrt(Math.max(A.rl * A.rl - (aa - A.la) * (aa - A.la), 0));
    if (over > 0) b += (upper ? -1 : 1) * over * 0.9;
    return b + (upper ? -inset : inset);
  };
  const tot = (t) => Math.asin(clamp(rim(Rc * Math.cos(t)) / (Rc * Math.max(Math.sin(t), 0.2)), -1, 1));
  const a0 = Math.asin(clamp(rim(upper ? A.ua : A.la) / Rc, -1, 1));
  return { a0, edge: (t) => tot(t) - a0, R: Rc * CM };
}
function makeLid(P, upper, skinCol) {
  const L = lidEdge(P, upper), R = L.R;
  const NT = 64, NA = 28, t0 = 16 * DEG, t1 = 164 * DEG, span = 84 * DEG;
  const pos = [], nrm = [], col = [], ext = [], idx = [];
  const lin = (c) => (c < 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const liner = [0.17, 0.095, 0.075], shadow = [0.85, 0.63, 0.585], lidc = [0.955, 0.81, 0.735], pink = [0.945, 0.76, 0.71];
  for (let j = 0; j <= NA; j++) {
    const f = j / NA, rel = (upper ? 1 : -1) * span * f * (0.12 + 0.88 * f);   // 縁の近くを細かく
    for (let i = 0; i <= NT; i++) {
      const t = t0 + (t1 - t0) * i / NT, al = L.edge(t) + rel;
      const x = Math.cos(t), y = Math.sin(t) * Math.sin(al), z = Math.sin(t) * Math.cos(al);
      pos.push(x * R, y * R, z * R); nrm.push(x, y, z);
      const deg = Math.abs(rel) / DEG; let c;
      if (upper) {
        const k1 = 1 - smoothstep(1.4, 3.2, deg), k2 = 1 - smoothstep(3, 20, deg);
        c = [0, 1, 2].map((q) => lerp(lerp(lidc[q], shadow[q], k2 * 0.55), liner[q], k1));
      } else { const k = 1 - smoothstep(0.5, 6, deg); c = [0, 1, 2].map((q) => lerp(skinCol[q], pink[q], k * 0.6)); }
      col.push(lin(c[0]), lin(c[1]), lin(c[2])); ext.push(upper ? 0.85 + 0.15 * smoothstep(0, 16, deg) : 0.9, 0, 0, 0.35);
    }
  }
  for (let j = 0; j < NA; j++) for (let i = 0; i < NT; i++) { const a = j * (NT + 1) + i, b = a + 1, c = a + NT + 1, d = c + 1; if (upper) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aExt', new THREE.Float32BufferAttribute(ext, 4)); g.setIndex(idx);
  g.userData.a0 = L.a0;
  return g;
}
// 先細りの毛を1つのジオメトリにまとめる。hairs: [{p0:[3], fn:(s)->[x,y,z], r}]
function tubes(hairs, segs = 5, sides = 3) {
  const pos = [], nrm = [], idx = []; let base = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), p = new THREE.Vector3();
  for (const h of hairs) {
    for (let j = 0; j <= segs; j++) {
      const s = j / segs; const q = h.fn(s), q2 = h.fn(Math.min(1, s + 0.02)), q1 = h.fn(Math.max(0, s - 0.02));
      a.set(q[0], q[1], q[2]); t.set(q2[0] - q1[0], q2[1] - q1[1], q2[2] - q1[2]).normalize();
      u.set(0.31, 0.74, 0.59).cross(t).normalize(); v.crossVectors(t, u);
      const r = h.r * (1 - s * 0.94) * (0.75 + 0.25 * Math.sin(Math.min(1, s * 4) * Math.PI / 2));
      for (let k = 0; k < sides; k++) { const an = k / sides * Math.PI * 2; b.copy(u).multiplyScalar(Math.cos(an)).addScaledVector(v, Math.sin(an)); p.copy(a).addScaledVector(b, r); pos.push(p.x, p.y, p.z); nrm.push(b.x, b.y, b.z); }
    }
    for (let j = 0; j < segs; j++) for (let k = 0; k < sides; k++) { const k2 = (k + 1) % sides; const A = base + j * sides + k, B = base + j * sides + k2, C = A + sides, D = B + sides; idx.push(A, B, C, B, D, C); }
    base += (segs + 1) * sides;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx);
  return g;
}
function makeLashes(P, upper) {
  const L = lidEdge(P, upper), R = L.R + 0.00012, rnd = mulberry32(upper ? 11 : 23), hairs = [];
  const n = upper ? 34 : 12;
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5 * rnd()) / n;                    // 0=目尻(こめかみ側) → 1=目頭
    const t = (46 + f * 90) * DEG, al = L.edge(t) + (upper ? 0.012 : -0.012);
    const st = Math.sin(t), ct = Math.cos(t), sa = Math.sin(al), ca = Math.cos(al);
    const nx = ct, ny = st * sa, nz = st * ca, root = [nx * R, ny * R, nz * R];
    const outer = [st, -ct * sa, -ct * ca];              // こめかみ向きの接線
    const upv = [0, ca, -sa];                            // 球面に沿った上向き
    const k = 1 - f;                                     // 目尻ほど長く外へ流れる
    const len = upper ? (0.0036 + 0.0088 * Math.pow(k, 1.5) * (0.75 + 0.5 * rnd())) * (0.5 + 0.5 * Math.sin(Math.min(1, f * 5) * Math.PI / 2)) : 0.0020 + 0.0016 * k;
    const fan = upper ? lerp(-0.15, 1.05, Math.pow(k, 1.4)) + (rnd() - 0.5) * 0.12 : lerp(-0.1, 0.45, k);
    const curl = upper ? 0.5 + 0.5 * k + rnd() * 0.15 : -0.55;
    hairs.push({ r: upper ? 0.00062 : 0.00024, fn: (s) => {
      const fw = s * 0.85 - s * s * 0.22, up = curl * s * s - (upper ? 0.1 : -0.1) * s, la = fan * s;
      return [root[0] + len * (nx * fw + outer[0] * la + upv[0] * up), root[1] + len * (ny * fw + outer[1] * la + upv[1] * up), root[2] + len * (nz * fw + outer[2] * la + upv[2] * up)];
    } });
  }
  return tubes(hairs, upper ? 6 : 4, 3);
}

// ------------------------------------------------------------ 頭の組み立て
export function createHead(bin, shared) {
  const P = bin.params;
  const root = new THREE.Group(); root.name = 'headRoot';          // 胸に付く（肌メッシュは首の根元が固定）
  const pivotPos = new THREE.Vector3(0, -0.062, -0.012);            // 首の回転中心
  shared.uNeckPivot = { value: pivotPos.clone() };
  shared.uNeckRange = { value: new THREE.Vector2(-0.132, -0.072) };
  shared.uHeadQ = { value: new THREE.Vector4(0, 0, 0, 1) };
  shared.uFace = { value: new THREE.Vector4(0, 0, 0, 0) };          // x=あご(rad) y=笑み z=すぼめ w=頬
  shared.uHinge = { value: new THREE.Vector2(P.JAW_HINGE.y * CM, P.JAW_HINGE.z * CM) };
  shared.uHairGlow = shared.uHairGlow || { value: new THREE.Color(1.0, 0.78, 0.36) };
  const skinMat = makeSkinMaterial(shared, false), rigidMat = makeSkinMaterial(shared, true);
  const skin = new THREE.Mesh(bin.meshes.skin, skinMat); skin.castShadow = true; skin.receiveShadow = true; skin.frustumCulled = false;
  root.add(skin);
  // 頭と一緒に回る部品
  const pivot = new THREE.Group(); pivot.position.copy(pivotPos); root.add(pivot);
  const hg = new THREE.Group(); hg.position.copy(pivotPos).negate(); pivot.add(hg);   // hg の中は頭の静止座標

  const E = P.EYE, eyes = [];
  const ball = makeEyeball(P), cornea = makeCornea(P);
  const skinCol = [0.965, 0.827, 0.745];
  const lidUG = makeLid(P, true, skinCol), lidLG = makeLid(P, false, skinCol);
  const lashUG = makeLashes(P, true), lashLG = makeLashes(P, false);
  const lashMat = patchStd(new THREE.MeshStandardMaterial({ color: 0x1c0f0a, roughness: 0.45 }));
  for (const side of [1, -1]) {
    const er = new THREE.Group(); er.position.set(side * E.x * CM, E.y * CM, E.z * CM); hg.add(er);
    const eb = new THREE.Mesh(ball.geo, ball.mat.clone()); eb.material.uniforms = { ...ball.mat.uniforms, uGaze: { value: new THREE.Matrix3() }, uLid: { value: new THREE.Vector2(0.44, -0.44) } };
    er.add(eb);
    const co = new THREE.Mesh(cornea.geo, cornea.mat); co.renderOrder = 5; eb.add(co);
    const lr = new THREE.Group(); lr.scale.x = side; lr.rotation.z = side * E.tilt * DEG; er.add(lr);   // 目の傾きに合わせる
    const up = new THREE.Mesh(lidUG, rigidMat), lo = new THREE.Mesh(lidLG, rigidMat);
    up.receiveShadow = lo.receiveShadow = true;
    lr.add(up); lr.add(lo);
    const lu = new THREE.Mesh(lashUG, lashMat); up.add(lu);
    const ll = new THREE.Mesh(lashLG, lashMat); ll.rotation.x = 0; lo.add(ll);
    eyes.push({ side, er, eb, up, lo, gazeM: eb.material.uniforms.uGaze.value, lidU: eb.material.uniforms.uLid.value });
  }
  // 眉
  const brows = [];
  if (bin.arrays.brows) {
    const B = bin.arrays.brows, d = B.data;
    for (const side of [1, -1]) {
      const hs = [];
      for (let i = 0; i < B.count; i++) {
        const o = i * 8; if (Math.sign(d[o]) !== side) continue;
        const p0 = [d[o] * CM, d[o + 1] * CM, d[o + 2] * CM], dir = [d[o + 3], d[o + 4], d[o + 5]], len = d[o + 6] * CM;
        hs.push({ r: 0.00021 + 0.00008 * d[o + 7], fn: (s) => [p0[0] + dir[0] * len * s, p0[1] + dir[1] * len * s - 0.0006 * s * s, p0[2] + dir[2] * len * s - 0.0016 * s * s + 0.0003] });
      }
      const m = new THREE.Mesh(tubes(hs, 3, 3), patchStd(new THREE.MeshStandardMaterial({ color: 0x80603a, roughness: 0.6 })));
      hg.add(m); brows.push({ side, m });
    }
  }
  // 歯と舌
  const M = P.MOUTH, teeth = new THREE.Group(); hg.add(teeth);
  const toothMat = patchStd(new THREE.MeshPhysicalMaterial({ color: 0xf6f1e8, roughness: 0.18, clearcoat: 0.6, clearcoatRoughness: 0.2 }));
  const tg = new THREE.SphereGeometry(1, 14, 10);
  const widths = [0.70, 0.70, 0.56, 0.56, 0.5, 0.5];
  const mk = (upper) => {
    const grp = new THREE.Group(); let sL = 0, sR = 0;
    widths.forEach((w, i) => {
      const left = i % 2 === 1; const s = left ? -(sL + w / 2) : sR + w / 2; if (left) sL += w; else sR += w;
      const rr = (M.rm - (upper ? 0.80 : 0.98)) * CM, th = s / M.rm;
      const m = new THREE.Mesh(tg, toothMat);
      const hgt = (upper ? 0.52 : 0.40) * (i < 2 ? 1 : i < 4 ? 0.9 : 0.86);
      m.scale.set(w * 0.56 * CM, hgt * CM, 0.17 * CM);
      const ym = (M.y0 + 0.062 * s * s * 0.4) * CM;
      m.position.set(Math.sin(th) * rr, ym + (upper ? 0.50 : -0.72) * CM, M.z0 * CM + Math.cos(th) * rr); m.rotation.y = th;
      grp.add(m);
    });
    return grp;
  };
  const upperTeeth = mk(true); teeth.add(upperTeeth);
  const jawGrp = new THREE.Group(); jawGrp.position.set(0, P.JAW_HINGE.y * CM, P.JAW_HINGE.z * CM); hg.add(jawGrp);
  const jawIn = new THREE.Group(); jawIn.position.copy(jawGrp.position).negate(); jawGrp.add(jawIn);
  jawIn.add(mk(false));
  const tongue = new THREE.Mesh(tg, patchStd(new THREE.MeshStandardMaterial({ color: 0xd9707a, roughness: 0.4 })));
  tongue.scale.set(1.35 * CM, 0.45 * CM, 1.5 * CM); tongue.position.set(0, (M.y0 - 0.95) * CM, (M.z0 + M.rm - 2.1) * CM); jawIn.add(tongue);

  // ---------------- 表情と視線
  const st = {
    blink: 0, blinkT: 1.5 + Math.random() * 2, blinkPhase: -1, dbl: false,
    yaw: 0, pitch: 0, tYaw: 0, tPitch: 0, sacT: 0, sacX: 0, sacY: 0,
    jaw: -0.008, smile: 0.25, pucker: 0, cheek: 0, wide: 0, squint: 0, brow: 0,
    target: { jaw: -0.008, smile: 0.25, pucker: 0, cheek: 0, wide: 0, squint: 0, brow: 0 },
    headQ: new THREE.Quaternion(),
  };
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
  const upRim = lidUG.userData.a0 / DEG, loRim = lidLG.userData.a0 / DEG;
  const api = {
    root, pivot, hg, skin, eyes, st, P, skinMat, rigidMat, shared, brows,
    // 頭の向き(胸基準)。yaw:左右 pitch:上下 roll
    setHeadRotation(yaw, pitch, roll = 0) { _e.set(pitch, yaw, roll, 'YXZ'); st.headQ.setFromEuler(_e); },
    // 視線(頭基準, rad)
    setGaze(yaw, pitch) { st.tYaw = clamp(yaw, -0.5, 0.5); st.tPitch = clamp(pitch, -0.32, 0.36); },
    express(t) { Object.assign(st.target, t); },
    blinkNow() { if (st.blinkPhase < 0) st.blinkPhase = 0; },
    update(dt) {
      const T = st.target;
      st.jaw = damp(st.jaw, T.jaw, 12, dt); st.smile = damp(st.smile, T.smile, 9, dt); st.pucker = damp(st.pucker, T.pucker, 10, dt);
      st.cheek = damp(st.cheek, T.cheek, 8, dt); st.wide = damp(st.wide, T.wide, 10, dt); st.squint = damp(st.squint, T.squint, 9, dt); st.brow = damp(st.brow, T.brow, 9, dt);
      // 瞬き（ときどき二度）
      if (st.blinkPhase < 0) { st.blinkT -= dt; if (st.blinkT <= 0) { st.blinkPhase = 0; st.dbl = Math.random() < 0.18; st.blinkT = 2.2 + Math.random() * 3.8; } }
      if (st.blinkPhase >= 0) {
        st.blinkPhase += dt / 0.16;
        const p = st.blinkPhase; st.blink = p < 0.42 ? smoothstep(0, 0.42, p) : 1 - smoothstep(0.42, 1, p);
        if (p >= 1) { st.blink = 0; st.blinkPhase = -1; if (st.dbl) { st.dbl = false; st.blinkT = 0.07; } }
      }
      // 視線の微動（サッカード）
      st.sacT -= dt; if (st.sacT <= 0) { st.sacT = 0.5 + Math.random() * 1.6; st.sacX = (Math.random() - 0.5) * 0.05; st.sacY = (Math.random() - 0.5) * 0.03; }
      st.yaw = damp(st.yaw, st.tYaw + st.sacX, 22, dt); st.pitch = damp(st.pitch, st.tPitch + st.sacY, 22, dt);
      shared.uHeadQ.value.set(st.headQ.x, st.headQ.y, st.headQ.z, st.headQ.w);
      pivot.quaternion.copy(st.headQ);
      shared.uFace.value.set(st.jaw, st.smile, st.pucker, st.cheek);
      jawGrp.rotation.x = st.jaw;
      // まぶた: 視線の上下に追従。開き(通常25°) 見開き / 細め / 瞬き
      const openA = (upRim + st.wide * 1.2 - st.squint * 9 + Math.min(0, st.pitch) * 30) * DEG, closeA = (loRim - 1.0) * DEG;
      const upA = lerp(openA, closeA, st.blink);
      const loA = (loRim - 0.6 + st.squint * 9 + st.smile * 2.2 + st.blink * 2.0 + Math.max(0, st.pitch) * 8) * DEG;
      for (const e of eyes) {
        e.eb.rotation.set(-st.pitch, st.yaw + e.side * 0.015, 0, 'YXZ');
        e.eb.updateMatrix(); e.gazeM.setFromMatrix4(_m4.copy(e.eb.matrix));
        e.up.rotation.x = -upA; e.lo.rotation.x = -loA;
        e.lidU.set(upA, loA);
        e.eb.material.uniforms.uPupil.value = 0.34 + st.wide * 0.05;
        e.eb.material.uniforms.uFill.value.copy(atmo.u.uAmbSky.value).multiplyScalar(0.25 + atmo.fill * 0.5);
      }
      for (const b of brows) { b.m.position.y = st.brow * 0.0035 + st.wide * 0.0018; b.m.position.z = st.brow * 0.0006; b.m.rotation.z = -b.side * (st.brow * 0.05 - st.squint * 0.03); }
    },
  };
  return api;
}

// 顔の確認ページ用
export async function createHeadForDev(G, bin, scene) {
  const shared = {};
  const head = createHead(bin, shared);
  scene.add(head.root);
  head.update(1 / 60);
  return head;
}

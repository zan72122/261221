// まつ毛と眉（1本ずつの立体の毛）
import { THREE, makeMat, GLSL_COMMON, rng } from '../gl.js';
import { RIG, GLSL_RIG } from './rig.js';
import { EYE, LID, lidUpper, lidLower, lidClose, lidPsi, eyePoint, browAt } from './def.js';

// 先細りの曲がった管を足す（pts: [x,y,z]*n の中心線）
function addTube(out, pts, r0, r1, sides, extra) {
  const n = pts.length / 3, base = out.pos.length / 3;
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), up = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, n - 1);
    T.set(pts[i1 * 3] - pts[i0 * 3], pts[i1 * 3 + 1] - pts[i0 * 3 + 1], pts[i1 * 3 + 2] - pts[i0 * 3 + 2]).normalize();
    if (i === 0) { up.set(0, 1, 0); if (Math.abs(T.y) > 0.9) up.set(1, 0, 0); N.crossVectors(T, up).normalize(); }
    else { N.sub(a.copy(T).multiplyScalar(N.dot(T))).normalize(); }
    B.crossVectors(T, N);
    const t = i / (n - 1), r = r0 + (r1 - r0) * Math.pow(t, 0.8);
    for (let s = 0; s < sides; s++) {
      const an = (s / sides) * Math.PI * 2, c = Math.cos(an), sn = Math.sin(an);
      b.copy(N).multiplyScalar(c).addScaledVector(B, sn);
      out.pos.push(pts[i * 3] + b.x * r, pts[i * 3 + 1] + b.y * r, pts[i * 3 + 2] + b.z * r);
      out.nrm.push(b.x, b.y, b.z);
      out.ext.push(extra[0], extra[1], t, extra[2]);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides, p = base + i * sides, q = p + sides;
    out.idx.push(p + s, q + s, p + s1, p + s1, q + s, q + s1);
  }
}

function hairMaterial(isBrow) {
  return makeMat({
    uniforms: { ...RIG, uCol: { value: isBrow ? new THREE.Color(0.34, 0.19, 0.085) : new THREE.Color(0.030, 0.016, 0.012) } },
    defines: isBrow ? { BROW: 1 } : {},
    vertexShader: /* glsl */`
      ${GLSL_COMMON}
      ${GLSL_RIG}
      attribute vec4 aExt;   // まつ毛: (上まぶたの回転, 下まぶたの回転, 毛の位置 t, 色のゆらぎ) / 眉: (根もとの x, 根もとの y, t, ゆらぎ)
      varying vec3 vN, vW; varying float vT, vR;
      void main(){
        vec3 p = position, n = normal;
        #ifdef BROW
          p += browShift(vec3(aExt.x, aExt.y, 0.07));
        #else
          float bl = p.x < 0.0 ? uBlink.y : uBlink.x, lo = p.x < 0.0 ? uLidLo.y : uLidLo.x;
          float ang = aExt.x * bl + aExt.y * (lo + bl * 0.9);
          if (abs(ang) > 1e-5) lidRotate(p, n, ang);
        #endif
        rigHead(p, n);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vW = wp.xyz; vN = normalize(mat3(modelMatrix) * n); vT = aExt.z; vR = aExt.w;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      uniform vec3 uCol; varying vec3 vN, vW; varying float vT, vR;
      void main(){
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
        vec3 c = uCol * (0.75 + 0.5 * vR);
        vec3 l = uKeyCol * saturate(dot(n, uKeyDir) * 0.5 + 0.5) + ambientLight(n) + uSunCol * saturate(dot(n, uSunDir)) * 0.6;
        vec3 col = c * l;
        col += pow(saturate(dot(n, normalize(v + uKeyDir))), 24.0) * 0.06 * uKeyCol;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

export function buildLashes() {
  const out = { pos: [], nrm: [], ext: [], idx: [] };
  const R = rng(77);
  const p0 = [0, 0, 0], pr = [0, 0, 0], pu = [0, 0, 0], pt = [0, 0, 0];
  const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  for (const side of [1, -1]) {
    const mk = (upper, count, t0, t1) => {
      for (let i = 0; i < count; i++) {
        const t = t0 + (t1 - t0) * ((i + 0.5 + (R() - 0.5) * 0.6) / count);
        const th = LID.thIn + t * (LID.thOut - LID.thIn);
        const ph = upper ? lidUpper(th) : lidLower(th);
        const rr = EYE.r + EYE.lid * 0.75;
        const root = V(eyePoint(th, ph + (upper ? -0.012 : 0.012), rr, side, p0));
        const radial = V(eyePoint(th, ph, 1, side, pr)).sub(new THREE.Vector3(side * EYE.x, EYE.y, EYE.z)).normalize();
        const upv = V(eyePoint(th, ph + 0.05, rr, side, pu)).sub(V(eyePoint(th, ph - 0.05, rr, side, pt))).normalize();
        const lat = V(eyePoint(th + 0.05, ph, rr, side, pu)).sub(V(eyePoint(th - 0.05, ph, rr, side, pt))).normalize();
        const sweep = (t - 0.32) * 1.25;
        let len, d0, d1;
        if (upper) {
          len = (0.0046 + 0.0056 * Math.pow(Math.sin(Math.PI * Math.min(t * 0.62 + 0.12, 1)), 1.0) + 0.0030 * Math.max(t - 0.6, 0) / 0.4) * (0.82 + 0.36 * R());
          d0 = radial.clone().multiplyScalar(0.85).addScaledVector(upv, 0.10).addScaledVector(lat, sweep * 0.7).normalize();
          d1 = radial.clone().multiplyScalar(0.30).addScaledVector(upv, 0.95).addScaledVector(lat, sweep * 1.2).normalize();
        } else {
          len = (0.0016 + 0.0016 * t) * (0.8 + 0.4 * R());
          d0 = radial.clone().multiplyScalar(0.8).addScaledVector(upv, -0.35).addScaledVector(lat, sweep * 0.6).normalize();
          d1 = radial.clone().multiplyScalar(0.5).addScaledVector(upv, -0.85).addScaledVector(lat, sweep * 1.0).normalize();
        }
        const c1 = root.clone().addScaledVector(d0, len * 0.55), c2 = c1.clone().addScaledVector(d1, len * 0.55);
        const pts = []; const NS = 6;
        for (let k = 0; k <= NS; k++) { const u = k / NS, w = 1 - u; pts.push(w * w * root.x + 2 * w * u * c1.x + u * u * c2.x, w * w * root.y + 2 * w * u * c1.y + u * u * c2.y, w * w * root.z + 2 * w * u * c1.z + u * u * c2.z); }
        const dU = upper ? lidPsi(th, lidClose(th)) - lidPsi(th, lidUpper(th)) : 0, dL = upper ? 0 : lidPsi(th, lidClose(th)) - lidPsi(th, lidLower(th));
        addTube(out, pts, upper ? 0.00042 * (1 + 0.35 * Math.max(t - 0.55, 0) / 0.45) : 0.00019, 0.00005, 4, [dU, dL, R()]);
      }
    };
    mk(true, 40, 0.06, 0.995);
    mk(true, 14, 0.50, 1.0);       // 目じりは毛を重ねて濃く
    mk(false, 14, 0.38, 0.97);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(out.nrm, 3));
  geo.setAttribute('aExt', new THREE.Float32BufferAttribute(out.ext, 4));
  geo.setIndex(out.idx);
  const mesh = new THREE.Mesh(geo, hairMaterial(false)); mesh.frustumCulled = false;
  return mesh;
}

// 眉: 焼いたときに取った肌の格子（extra.brow）に沿って毛を寝かせる
export function buildBrows(brow) {
  const out = { pos: [], nrm: [], ext: [], idx: [] };
  const R = rng(1234);
  const { nu, nv, pos, nrm } = brow;
  const samp = (arr, u, v, o) => {
    const fu = Math.min(Math.max(u, 0), 1) * (nu - 1), fv = Math.min(Math.max(v * 0.5 + 0.5, 0), 1) * (nv - 1);
    const i = Math.min(Math.floor(fu), nu - 2), j = Math.min(Math.floor(fv), nv - 2), a = fu - i, b = fv - j;
    for (let k = 0; k < 3; k++) o[k] = (arr[(j * nu + i) * 3 + k] * (1 - a) + arr[(j * nu + i + 1) * 3 + k] * a) * (1 - b) + (arr[((j + 1) * nu + i) * 3 + k] * (1 - a) + arr[((j + 1) * nu + i + 1) * 3 + k] * a) * b;
    return o;
  };
  const P = [0, 0, 0], Nn = [0, 0, 0];
  for (const side of [1, -1]) {
    const count = 230;
    for (let h = 0; h < count; h++) {
      const u = Math.pow(R(), 0.9), v = (R() * 2 - 1) * 0.72 * (1 - 0.25 * u);
      // 毛の向き: 眉頭は上向き、先へ行くほど眉尻の方へ寝る。上の毛は下へ、下の毛は上へ寄る
      const rise = (1 - Math.min(u / 0.22, 1)) * 0.9 + 0.12;
      const len = (0.0048 + 0.0028 * R()) * (1 - 0.35 * u);
      const pts = []; const NS = 4;
      let cu = u, cv = v;
      for (let k = 0; k <= NS; k++) {
        samp(pos, cu, cv, P); samp(nrm, cu, cv, Nn);
        const lift = 0.00030 + 0.00055 * Math.sin((k / NS) * Math.PI);
        pts.push(side * (P[0] + Nn[0] * lift), P[1] + Nn[1] * lift, P[2] + Nn[2] * lift);
        const stepU = (len / NS) / 0.056 * Math.cos(Math.atan(rise)) , stepV = (len / NS) / 0.0033 * (Math.sin(Math.atan(rise)) - cv * 0.20 - 0.10);
        cu += stepU; cv += stepV * 0.5;
      }
      samp(pos, u, v, P);
      addTube(out, pts, 0.00017, 0.00005, 3, [side * P[0], P[1], R()]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(out.nrm, 3));
  geo.setAttribute('aExt', new THREE.Float32BufferAttribute(out.ext, 4));
  geo.setIndex(out.idx);
  const mesh = new THREE.Mesh(geo, hairMaterial(true)); mesh.frustumCulled = false;
  return mesh;
}

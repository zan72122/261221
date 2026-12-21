// 色ガラス: かけら1枚ずつが厚みのある立体（面取りつき）。屈折・厚みムラ・色の濃さ・鉛線・細いひび。
import { THREE, makeMat } from './gl.js';
import { WIN } from './world.js';

// 厚みムラ（窓の面の座標 m → 0..1）。光の型紙の「ずれ・集まり」とガラスの見た目で同じ式を使う
export const GLSL_THICK = /* glsl */`
float glassThick(vec2 w){
  float a = fbm(w * 8.0 + 3.1);
  float b = vnoise(vec2(w.x * 6.0 + a * 2.5, w.y * 34.0 + a));
  float c = vnoise(w * 55.0 + 7.0);
  return a * 0.56 + b * 0.30 + c * 0.14;
}
vec3 glassGrad(vec2 w){
  float e = 0.004; float t0 = glassThick(w);
  return vec3((glassThick(w + vec2(e, 0.0)) - t0) / e, (glassThick(w + vec2(0.0, e)) - t0) / e, t0);
}
`;

export function glassMaterial(tex) {
  return makeMat({
    name: 'glass',
    shadow: false,
    uniforms: {
      uDesign: { value: tex.design }, uMask: { value: tex.mask }, uCrackTex: { value: tex.crack }, uInlay: { value: tex.inlay },
      uRefr: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uPass: { value: 0 },
      uSkyGlow: { value: new THREE.Color(0.1, 0.14, 0.3) }, uCell: { value: new THREE.Vector4(1, 0, 0, 0) }, uHairline: { value: 0 },
    },
    vertHead: /* glsl */`attribute vec2 aWin; attribute float aFace; varying vec2 vWin; varying float vFace; varying vec3 vTX, vTY;`,
    vert: /* glsl */`vWin = aWin; vFace = aFace; vTX = normalize(mat3(MM) * vec3(1.0, 0.0, 0.0)); vTY = normalize(mat3(MM) * vec3(0.0, 1.0, 0.0));`,
    fragHead: /* glsl */`
      uniform sampler2D uDesign, uMask, uCrackTex, uInlay, uRefr; uniform vec2 uRes; uniform float uPass, uHairline; uniform vec3 uSkyGlow; uniform vec4 uCell;
      varying vec2 vWin; varying float vFace; varying vec3 vTX, vTY;
      ${GLSL_THICK}
    `,
    frag: /* glsl */`
      vec2 uv = vWin / ${(WIN.R * 2).toFixed(4)} + 0.5;
      vec3 des = texture2D(uDesign, uv).rgb;
      vec4 msk = texture2D(uMask, uv);
      float came = smoothstep(0.35, 0.65, msk.r), opal = msk.g;
      vec3 g = glassGrad(vWin);
      float th = g.z;
      float crack = texture2D(uCrackTex, uv).r * uHairline;
      float inlay = texture2D(uInlay, uv).r;
      // 厚いところほど色が濃い
      vec3 tint = pow(max(des, vec3(0.004)), vec3(0.50 + 1.25 * th));
      float edgeF = step(0.5, vFace) * step(vFace, 2.5);   // 面取りと側面
      if (uPass > 0.5) {
        // 光の型紙 / 宙のかけらの色つき影
        // 床や壁に落ちる色は、目で見るガラスより濃く（色つきの影がはっきり出る）
        vec3 tg = pow(max(des, vec3(0.004)), vec3(0.80 + 1.20 * th)) * 1.22;
        // 濃い色のガラスも、落ちる光でははっきり色が出るように明るさをそろえる
        tg = mix(tg, tg / (max(tg.r, max(tg.g, tg.b)) + 0.22) * 1.12, 0.72);
        vec3 tl = tg * mix(1.0, 0.66, opal) * (1.0 - came) * (1.0 - 0.55 * crack);
        tl = mix(tl, vec3(1.0), edgeF * 0.8);
        col = tl * (1.0 - inlay);
        alpha = uPass > 1.5 ? gl_FragCoord.z : 1.0;
      } else {
        float sgn = vFace > 2.5 ? -1.0 : 1.0;
        vec3 Np = normalize(N - (vTX * g.x + vTY * g.y) * 0.030 * (1.0 - edgeF) * sgn);
        // 細いひびは光を乱す
        Np = normalize(Np + (vTX + vTY) * crack * 0.5 * (hash21(vWin * 900.0) - 0.5));
        float nv = max(dot(Np, V), 0.0);
        vec2 suv = gl_FragCoord.xy / uRes;
        vec3 dN = Np - N * (1.0 - edgeF * 0.75);
        vec2 off = (mat3(viewMatrix) * dN).xy * -0.085 * (0.7 + th);
        float lod = 0.4 + opal * 3.6 + th * 0.9 + edgeF * 1.5;
        vec3 bg = texture2DLodEXT_(uRefr, suv + off, lod);
        // ふちのほうがわずかに赤・青にずれる（分散）
        bg.r = mix(bg.r, texture2DLodEXT_(uRefr, suv + off * 1.25, lod).r, 0.6);
        bg.b = mix(bg.b, texture2DLodEXT_(uRefr, suv + off * 0.78, lod).b, 0.6);
        float inWin = uCell.x;
        vec3 trans = bg * tint * mix(1.0, 0.40, opal);
        // 外の光がガラスの中で散って色が光る / 床の上では窓の光が透ける
        vec3 glow = uSkyGlow * tint * (0.10 + 0.62 * opal + 0.20 * th) * inWin;
        glow += winLight(vWP) * tint * (0.22 + 0.25 * opal) * (1.0 - inWin);
        glow += (uAmbTop + uAmbBot) * tint * 0.35 * (1.0 - inWin);
        float F = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
        Surf s; s.P = vWP; s.N = Np; s.V = V; s.albedo = tint * (0.03 + 0.20 * opal); s.rough = 0.13 + 0.25 * opal; s.metal = 0.0; s.wrap = vec3(0.2); s.ao = 1.0; s.specK = 1.0;
        vec3 lit = shade(s);
        col = trans * (1.0 - F) + glow + lit;
        // 面取りは光を集めて明るい筋になる
        col += (uSkyGlow * inWin + (uAmbTop + uAmbBot) * 0.6) * tint * edgeF * 0.9;
        // 細いひび: 内側で光る筋
        col += crack * (uSkyGlow * 1.2 * inWin + lit * 3.0 + vec3(0.02));
        // 鉛線
        Surf l; l.P = vWP; l.N = normalize(N + (vTX * (hash21(floor(vWin * 700.0)) - 0.5) + vTY * (hash21(floor(vWin * 700.0) + 3.0) - 0.5)) * 0.25); l.V = V;
        l.albedo = vec3(0.105, 0.10, 0.115); l.rough = 0.42; l.metal = 0.75; l.wrap = vec3(0.0); l.ao = 1.0; l.specK = 1.0;
        col = mix(col, shade(l), came * (1.0 - edgeF));
        // 前の夜までに継いだ金（ガラスにうめこまれた線）
        if (inlay > 0.01) {
          vec2 e2 = vec2(1.0 / 1024.0, 0.0);
          float hx = texture2D(uInlay, uv + e2.xy).r - texture2D(uInlay, uv - e2.xy).r, hy = texture2D(uInlay, uv + e2.yx).r - texture2D(uInlay, uv - e2.yx).r;
          Surf gd; gd.P = vWP; gd.N = normalize(N - (vTX * hx + vTY * hy) * 1.6 * sgn); gd.V = V;
          gd.albedo = vec3(1.0, 0.76, 0.32); gd.rough = 0.16; gd.metal = 1.0; gd.wrap = vec3(0.0); gd.ao = 1.0; gd.specK = 1.0;
          col = mix(col, shade(gd), smoothstep(0.05, 0.45, inlay) * (1.0 - edgeF));
        }
        // はまった瞬間の光
        col += uCell.y * (tint * 2.6 + vec3(1.0, 0.85, 0.5) * (edgeF * 2.0 + 0.25));
        // 床で待っているかけらは、ふちからやさしく光って場所を知らせる
        col += uCell.z * (tint * 1.1 + vec3(1.0, 0.86, 0.55) * (edgeF * 1.5 + 0.06));
      }
    `,
  });
}

// かけら1枚の立体（前面・面取り・側面・後面）。位置は重心が原点
export function cellGeometry(cell) {
  const T = WIN.T, h = T / 2, bv = 0.0022;
  const poly = cell.poly, n = poly.length;
  const ins = [], outN = [];
  for (let k = 0; k < n; k++) {
    const p = poly[k], a = poly[(k + n - 1) % n], b = poly[(k + 1) % n];
    let e1x = p[0] - a[0], e1y = p[1] - a[1], e2x = b[0] - p[0], e2y = b[1] - p[1];
    const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1; e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
    // 反時計回りの多角形では左が内側
    let nx = -e1y - e2y, ny = e1x + e2x; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
    const cs = Math.max(0.45, nx * -e1y + ny * e1x);
    const d = Math.min(bv / cs, bv * 2.2);
    ins.push([p[0] + nx * d, p[1] + ny * d]); outN.push([-nx, -ny]);
  }
  const pos = [], nrm = [], win = [], face = [], idx = [];
  const cx = cell.cx, cy = cell.cy;
  const V = (p, z, N, f) => { pos.push(p[0] - cx, p[1] - cy, z); nrm.push(N[0], N[1], N[2]); win.push(p[0], p[1]); face.push(f); return pos.length / 3 - 1; };
  const tris = THREE.ShapeUtils.triangulateShape(ins.map((p) => new THREE.Vector2(p[0], p[1])), []);
  // 前面
  { const b = pos.length / 3; for (const p of ins) V(p, h, [0, 0, 1], 0); for (const t of tris) idx.push(b + t[0], b + t[1], b + t[2]); }
  // 後面
  { const b = pos.length / 3; for (const p of ins) V(p, -h, [0, 0, -1], 3); for (const t of tris) idx.push(b + t[0], b + t[2], b + t[1]); }
  // 面取り（前・後）と側面
  const strip = (pA, zA, pB, zB, Nf, f) => {
    const b = pos.length / 3;
    for (let k = 0; k < n; k++) { const N = Nf(k); V(pA[k], zA, N, f); V(pB[k], zB, N, f); }
    for (let k = 0; k < n; k++) { const k2 = (k + 1) % n, a0 = b + k * 2, a1 = a0 + 1, b0 = b + k2 * 2, b1 = b0 + 1; idx.push(a0, a1, b1, a0, b1, b0); }
  };
  const s2 = Math.SQRT1_2;
  strip(ins, h, poly, h - bv, (k) => [outN[k][0] * s2, outN[k][1] * s2, s2], 1);
  strip(poly, h - bv, poly, -h + bv, (k) => [outN[k][0], outN[k][1], 0], 2);
  strip(poly, -h + bv, ins, -h, (k) => [outN[k][0] * s2, outN[k][1] * s2, -s2], 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aWin', new THREE.Float32BufferAttribute(win, 2));
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// ひびの線・前の夜までの金の線を描いたテクスチャ（細いひびと、うめこまれた金）
export function lineCanvas(size = 1024) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 4;
  const X = (x) => (x / (WIN.R * 2) + 0.5) * size, Y = (y) => (0.5 - y / (WIN.R * 2)) * size;
  const draw = (pts, widthM, alpha = 1) => {
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = widthM / (WIN.R * 2) * size; ctx.strokeStyle = `rgba(255,255,255,${alpha})`; ctx.stroke();
  };
  const clear = () => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, size, size); };
  return { tex, draw, clear, ctx, canvas: cv };
}

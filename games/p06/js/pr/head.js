// Princess head: dense baked grid mesh + skin material with runtime eyelid carving and analytic expression deformers.
import { THREE, G, makeMat, lin, mk, setCast } from '../core.js';
import { loadBin } from '../assets.js';
import { EYE, SK, GLSL_LID, DEG } from './params.js';

// shared princess uniforms (skin fill light etc.)
export const PU = {
  uFillCol: { value: lin(0xffe6d8, 0.16) },       // soft camera-side fill that keeps her face readable
  uLid: { value: new THREE.Vector4(0, 0, 0, 0) }, // x: upper lid close (screen-right eye), y: lower lid raise, z,w: other eye
  uEyeC: { value: [new THREE.Vector3(), new THREE.Vector3()] },  // eye centres in bind space
  uExpr: { value: new THREE.Vector4(0, 0, 0, 0) }, // x: smile, y: brow raise, z: pout, w: cheek puff
  uHeadC: { value: new THREE.Vector3() },
};

// GLSL: eye angles & current lid edges for a point p (bind space). Returns vec4(u, b, upEdge, loEdge); u<0 => not in an eye region.
export const GLSL_EYE_FN = /* glsl */`
${GLSL_LID}
uniform vec4 uLid; uniform vec3 uEyeC[2]; uniform vec4 uExpr; uniform vec3 uHeadC;
vec4 eyeParam(vec3 p, out vec3 dir, out float rr, out int side){
  side = p.x > uHeadC.x ? 0 : 1;
  vec3 c = uEyeC[side];
  vec3 d = p - c; rr = length(d); dir = d / max(rr, 1e-6);
  if (rr > R_LID * 1.5) return vec4(-1.0);
  float sg = side == 0 ? 1.0 : -1.0;
  float a = atan(d.x * sg, d.z);
  float b = asin(clamp(d.y / rr, -1.0, 1.0));
  float u = (a - LID_AIN) / (LID_AOUT - LID_AIN);
  if (u <= 0.0 || u >= 1.0) return vec4(-1.0);
  float bu = lidUpperB(u), bl = lidLowerB(u);
  vec2 lid = side == 0 ? uLid.xy : uLid.zw;
  float up = mix(bu, bl + (bu - bl) * 0.06, lid.x);
  float lo = mix(bl, bl + (bu - bl) * 0.30, lid.y);
  return vec4(u, b, up, lo);
}
// analytic expression deformers (bind space, metres). p = position relative to head centre.
vec3 exprDeform(vec3 q){
  vec3 o = vec3(0.0);
  float ax = abs(q.x); float sx = q.x < 0.0 ? -1.0 : 1.0;
  float front = smoothstep(0.02, 0.06, q.z);
  // smile: corners up/out/back, cheeks lift, lower lids push up a little
  float cor = exp(-(pow((ax - 0.0195) / 0.011, 2.0) + pow((q.y + 0.0705) / 0.010, 2.0)));
  o += uExpr.x * cor * vec3(sx * 0.0030, 0.0036, -0.0022) * front;
  float chk = exp(-(pow((ax - 0.036) / 0.019, 2.0) + pow((q.y + 0.047) / 0.016, 2.0)));
  o += uExpr.x * chk * vec3(sx * 0.0008, 0.0022, 0.0016) * front;
  float mid = exp(-(pow(ax / 0.012, 2.0) + pow((q.y + 0.0715) / 0.006, 2.0)));
  o += uExpr.x * mid * vec3(0.0, -0.0006, -0.0006) * front;
  // brows up
  float br = exp(-(pow((ax - 0.032) / 0.024, 2.0) + pow((q.y - 0.010) / 0.011, 2.0)));
  o += uExpr.y * br * vec3(0.0, 0.0030, 0.0004) * front;
  // pout / prim "osumashi" mouth: narrower, slightly forward
  float mo = exp(-(pow(ax / 0.024, 2.0) + pow((q.y + 0.0715) / 0.012, 2.0)));
  o += uExpr.z * mo * vec3(-q.x * 0.10, 0.0, 0.0012) * front;
  return o;
}
`;

export const SKIN_BRDF = /* glsl */`
uniform vec3 uFillCol;
// s.x: x = lip gloss, y = thin-part transmission, z = cavity/AO for spec, w = skin amount (0 = scalp)
vec3 evalLight(Surf s, vec3 L, vec3 V, vec3 rad){
  float nl = dot(s.N, L);
  // per-channel wrap: red light bleeds furthest around the terminator
  vec3 w = vec3(0.50, 0.24, 0.14);
  vec3 d = clamp((vec3(nl) + w) / (1.0 + w), 0.0, 1.0);
  d = d * d * (3.0 - 2.0 * d) * 0.35 + d * 0.65;
  vec3 outc = s.albedo * d;
  // back-lit thin parts (ears, nostril wings, lids)
  outc += s.x.y * vec3(0.95, 0.22, 0.12) * clamp(-nl * 0.8 + 0.35, 0.0, 1.0) * 0.55 * s.albedo;
  if (nl > 0.0) {
    vec3 H = normalize(L + V);
    float nh = max(dot(s.N, H), 0.0), nv = max(dot(s.N, V), 1e-3), vh = max(dot(V, H), 0.0);
    float F = 0.028 + 0.972 * pow(1.0 - vh, 5.0);
    float r1 = mix(0.46, 0.20, s.x.x), r2 = mix(0.30, 0.12, s.x.x);
    float a1 = r1 * r1, a2 = r2 * r2;
    float d1 = nh * nh * (a1 * a1 - 1.0) + 1.0, d2 = nh * nh * (a2 * a2 - 1.0) + 1.0;
    float D = 0.7 * a1 * a1 / (d1 * d1) + 0.3 * a2 * a2 / (d2 * d2);
    float k = 0.3; float Vis = 0.25 / ((nv * (1.0 - k) + k) * (nl * (1.0 - k) + k));
    outc += vec3(D * Vis * F * nl) * s.spec * s.x.z;
    outc += s.sheen * pow(1.0 - nv, 4.0) * nl;
  }
  return outc * rad;
}
vec3 evalLightCheap(Surf s, vec3 L, vec3 V, vec3 rad){
  float nl = dot(s.N, L);
  vec3 w = vec3(0.50, 0.24, 0.14);
  vec3 d = clamp((vec3(nl) + w) / (1.0 + w), 0.0, 1.0);
  vec3 outc = s.albedo * d;
  if (nl > 0.0) { vec3 H = normalize(L + V); float nh = max(dot(s.N, H), 0.0); outc += vec3(0.028 * pow(nh, 40.0) * 5.0 * nl) * s.spec * s.x.z; }
  return outc * rad;
}
vec3 evalAmbient(Surf s, vec3 V){
  vec3 amb = mix(uAmbGround, uAmbSky, s.N.y * 0.5 + 0.5);
  float nv = max(dot(s.N, V), 0.0);
  vec3 c = s.albedo * amb * s.ao;
  // soft fill from the viewer so the face never falls into black
  c += s.albedo * uFillCol * (0.35 + 0.65 * nv) * mix(0.6, 1.0, s.ao);
  vec3 R = reflect(-V, s.N);
  c += envRefl(R, 0.55) * (0.028 + 0.3 * pow(1.0 - nv, 5.0)) * s.ao * s.spec;
  c += s.sheen * pow(1.0 - nv, 4.0) * (amb + uFillCol) * 1.2;
  return c;
}
`;

export function makeSkinMat(extra = {}) {
  return makeMat({
    name: 'skin', shq: 1, shFloor: extra.shFloor === undefined ? 0.40 : extra.shFloor, brdf: SKIN_BRDF,
    uniforms: { uFillCol: PU.uFillCol, uLid: PU.uLid, uEyeC: PU.uEyeC, uExpr: PU.uExpr, uHeadC: PU.uHeadC, ...(extra.uniforms || {}) },
    defines: extra.defines || {},
    vertPars: /* glsl */`
      attribute vec4 aPaint; attribute vec4 aPaint2;
      varying vec4 vPaint; varying vec4 vPaint2; varying vec3 vRest; varying float vOpen;
      #ifdef IS_HEAD
      ${GLSL_EYE_FN}
      #endif
    `,
    vertMain: /* glsl */`
      vPaint = aPaint; vPaint2 = aPaint2; vRest = position; vOpen = 0.0;
      #ifdef IS_HEAD
      {
        vec3 q = transformed - uHeadC;
        vec3 o0 = exprDeform(q);
        // normal correction by finite differences of the deformer
        vec3 t1 = normalize(cross(objectNormal, vec3(0.0, 1.0, 0.0001)));
        vec3 t2 = cross(objectNormal, t1);
        float e = 0.0012;
        vec3 p1 = t1 * e + exprDeform(q + t1 * e) - o0;
        vec3 p2 = t2 * e + exprDeform(q + t2 * e) - o0;
        objectNormal = normalize(cross(p1, p2)) * sign(dot(cross(t1, t2), objectNormal));
        transformed += o0;
        vec3 dir; float rr; int side;
        vec4 ep = eyeParam(position, dir, rr, side);
        if (ep.x > 0.0 && aPaint2.a > 0.3) {
          float w = 0.020;
          float k = smoothstep(ep.w - w, ep.w + w, ep.y) * (1.0 - smoothstep(ep.z - w, ep.z + w, ep.y));
          vOpen = k;
          vec3 c = uEyeC[side];
          transformed = mix(transformed, c + dir * (R_EYE - 0.0016), k);
        }
      }
      #endif
    `,
    fragPars: /* glsl */`
      varying vec4 vPaint; varying vec4 vPaint2; varying vec3 vRest; varying float vOpen;
      uniform vec3 uSkinCol; uniform vec3 uBlushCol; uniform vec3 uLipCol; uniform vec3 uScalpCol;
      #ifdef IS_HEAD
      ${GLSL_EYE_FN}
      #endif
    `,
    surface: /* glsl */`
      #ifdef IS_HEAD
      if (vRest.y < 1.3125) discard;
      #endif
      float lip = vPaint.r, blush = vPaint.g, scalp = vPaint.b, thin = vPaint.a;
      float ao = vPaint2.r;
      vec3 base = vec3(0.905, 0.630, 0.500);              // fair warm skin (linear)
      vec3 col = base;
      // subtle large-scale tone variation + fine pore-level mottling
      float mott = vnoise3(vRest * 900.0) * 0.5 + vnoise3(vRest * 260.0) * 0.5;
      col *= 0.965 + 0.07 * mott;
      col = mix(col, vec3(0.93, 0.36, 0.36), blush * 0.50);
      #ifdef IS_HEAD
      {
        vec3 q = vRest - uHeadC;
        // freckles over the nose bridge and upper cheeks
        float fm = exp(-(pow(q.x / 0.040, 2.0) + pow((q.y + 0.034) / 0.016, 2.0))) * smoothstep(0.03, 0.06, q.z);
        vec2 fc = q.xy * 520.0; vec2 fi = floor(fc); vec2 ff = fract(fc) - 0.5;
        vec2 jit = hash22(fi) - 0.5; float fr = length(ff - jit * 0.6);
        float fk = smoothstep(0.17, 0.06, fr) * step(0.52, hash21(fi + 7.3)) * fm;
        col = mix(col, col * vec3(0.80, 0.60, 0.48), fk * 0.42);
        // lips
        // nostrils and the soft shadow under the nose tip
        float axq = abs(q.x);
        float nos = exp(-(pow((axq - 0.0070) / 0.0034, 2.0) + pow((q.y + 0.0545) / 0.0024, 2.0))) * smoothstep(0.070, 0.088, q.z);
        col = mix(col, vec3(0.42, 0.15, 0.12), nos * 0.75);
        float und = exp(-(pow(axq / 0.013, 2.0) + pow((q.y + 0.0580) / 0.0040, 2.0))) * smoothstep(0.070, 0.088, q.z);
        col *= 1.0 - 0.20 * und;
        float tipW = exp(-(pow(axq / 0.010, 2.0) + pow((q.y + 0.047) / 0.008, 2.0))) * smoothstep(0.085, 0.10, q.z);
        col = mix(col, vec3(0.95, 0.52, 0.47), tipW * 0.22);
        vec3 lipc = vec3(0.80, 0.205, 0.255);
        float lfine = vnoise2(vec2(q.x * 1500.0, q.y * 240.0));
        col = mix(col, lipc * (0.97 + 0.06 * lfine), lip * 0.93);
        col = mix(col, vec3(0.30, 0.07, 0.08), vPaint2.g * 0.85);
        // eyelids: soft shadow tint + lash line along the upper lid edge
        vec3 dir; float rr; int side;
        vec4 ep = eyeParam(vRest, dir, rr, side);
        if (ep.x > 0.0 && vPaint2.a > 0.2) {
          float above = ep.y - ep.z;
          float sh = smoothstep(0.42, 0.0, above) * step(0.0, above + 0.03) * vPaint2.a;
          col = mix(col, col * vec3(0.80, 0.60, 0.58), sh * 0.45);
          float line = smoothstep(0.110, 0.022, above) * step(-0.04, above) * smoothstep(0.0, 0.10, ep.x) * (0.55 + 0.45 * smoothstep(0.2, 0.9, ep.x));
          col = mix(col, vec3(0.045, 0.028, 0.022), line * 0.94);
          float below = ep.w - ep.y;
          float line2 = smoothstep(0.045, 0.008, below) * step(-0.03, below) * smoothstep(0.25, 0.9, ep.x);
          col = mix(col, col * vec3(0.55, 0.40, 0.38), line2 * 0.5);
          // lid margin (the thickness that faces the eye) is moist pink
          col = mix(col, vec3(0.80, 0.42, 0.40), smoothstep(0.15, 0.6, vOpen) * 0.7);
        }
      }
      #endif
      col = mix(col, uScalpCol, scalp);
      s.albedo = col;
      s.ao = mix(0.35, 1.0, ao) * (1.0 - 0.6 * smoothstep(0.2, 0.9, vOpen));
      s.rough = 0.50; s.spec = 0.72;
      s.x = vec4(lip, thin, mix(0.25, 1.0, ao) * (1.0 - scalp), 1.0 - scalp);
      s.sheen = vec3(0.10, 0.085, 0.075) * (1.0 - lip) * (1.0 - scalp);
    `,
    depthTest: `if (vOP.y < 1.3125 && vOP.y > 1.25) discard;`,
    ...extra.mat,
  });
}

// Build the head geometry from the baked grid. Returns { geo, geoShadow, NU, NV, pos (Float32 bind space), nrm }
export async function loadHead(url) {
  const bin = await loadBin(url);
  const { NU, NV, min, max } = bin.header;
  const n = NU * NV;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  const hc = SK.headCenter;
  for (let v = 0; v < n; v++) for (let c = 0; c < 3; c++) {
    pos[v * 3 + c] = min[c] + (max[c] - min[c]) * bin.pos[v * 3 + c] / 65535 + hc[c];
    nrm[v * 3 + c] = bin.nrm[v * 3 + c] / 127;
  }
  const idx = new Uint32Array((NU - 1) * (NV - 1) * 6);
  let k = 0;
  for (let i = 0; i < NV - 1; i++) for (let j = 0; j < NU - 1; j++) {
    const a = i * NU + j, b = a + 1, c = a + NU, d = c + 1;
    idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
  }
  // skin indices / weights: bones [chest, neck, head] = indices given by caller order (0,1,2)
  const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    const wh = bin.paint2[v * 4 + 1] / 255, wn = bin.paint2[v * 4 + 2] / 255; const wc = Math.max(0, 1 - wh - wn);
    si[v * 4] = 0; si[v * 4 + 1] = 1; si[v * 4 + 2] = 2; si[v * 4 + 3] = 0;
    sw[v * 4] = wc; sw[v * 4 + 1] = wn; sw[v * 4 + 2] = wh; sw[v * 4 + 3] = 0;
  }
  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3), aNrm = new THREE.BufferAttribute(nrm, 3);
  const p2 = bin.paint2.slice();
  if (bin.line) for (let v = 0; v < n; v++) p2[v * 4 + 1] = bin.line[v]; else for (let v = 0; v < n; v++) p2[v * 4 + 1] = 0;
  const aP1 = new THREE.BufferAttribute(bin.paint.slice(), 4, true), aP2 = new THREE.BufferAttribute(p2, 4, true);
  const aSI = new THREE.BufferAttribute(si, 4), aSW = new THREE.BufferAttribute(sw, 4);
  const setAll = (g) => { g.setAttribute('position', aPos); g.setAttribute('normal', aNrm); g.setAttribute('aPaint', aP1); g.setAttribute('aPaint2', aP2); g.setAttribute('skinIndex', aSI); g.setAttribute('skinWeight', aSW); };
  setAll(geo); geo.setIndex(new THREE.BufferAttribute(idx, 1));
  // decimated index for the shadow proxy (every 3rd vertex)
  const S = 3; const rowsS = [], colsS = [];
  for (let i = 0; i < NV; i += S) rowsS.push(i); if (rowsS[rowsS.length - 1] !== NV - 1) rowsS.push(NV - 1);
  for (let j = 0; j < NU; j += S) colsS.push(j); if (colsS[colsS.length - 1] !== NU - 1) colsS.push(NU - 1);
  const idxS = new Uint32Array((rowsS.length - 1) * (colsS.length - 1) * 6); k = 0;
  for (let i = 0; i < rowsS.length - 1; i++) for (let j = 0; j < colsS.length - 1; j++) {
    const a = rowsS[i] * NU + colsS[j], b = rowsS[i] * NU + colsS[j + 1], c = rowsS[i + 1] * NU + colsS[j], d = rowsS[i + 1] * NU + colsS[j + 1];
    idxS[k++] = a; idxS[k++] = c; idxS[k++] = b; idxS[k++] = b; idxS[k++] = c; idxS[k++] = d;
  }
  const geoShadow = new THREE.BufferGeometry(); setAll(geoShadow); geoShadow.setIndex(new THREE.BufferAttribute(idxS, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(hc[0], hc[1], hc[2]), 0.4); geoShadow.boundingSphere = geo.boundingSphere;
  PU.uHeadC.value.set(hc[0], hc[1], hc[2]);
  PU.uEyeC.value[0].set(hc[0] + EYE.cx, hc[1] + EYE.cy, hc[2] + EYE.cz);
  PU.uEyeC.value[1].set(hc[0] - EYE.cx, hc[1] + EYE.cy, hc[2] + EYE.cz);
  // ears (baked for the +X side, mirrored for the other)
  const ears = [];
  if (bin.earPos) {
    const ne = bin.earPos.length / 3;
    for (let side = 0; side < 2; side++) {
      const sg = side === 0 ? 1 : -1;
      const p = new Float32Array(ne * 3), nn = new Float32Array(ne * 3), p1 = new Uint8Array(ne * 4), p2 = new Uint8Array(ne * 4), esi = new Uint8Array(ne * 4), esw = new Float32Array(ne * 4);
      for (let v = 0; v < ne; v++) {
        p[v * 3] = bin.earPos[v * 3] * sg + hc[0]; p[v * 3 + 1] = bin.earPos[v * 3 + 1] + hc[1]; p[v * 3 + 2] = bin.earPos[v * 3 + 2] + hc[2];
        nn[v * 3] = bin.earNrm[v * 3] / 127 * sg; nn[v * 3 + 1] = bin.earNrm[v * 3 + 1] / 127; nn[v * 3 + 2] = bin.earNrm[v * 3 + 2] / 127;
        p1[v * 4] = 0; p1[v * 4 + 1] = 90; p1[v * 4 + 2] = 0; p1[v * 4 + 3] = 235;
        p2[v * 4] = bin.earAO[v]; p2[v * 4 + 1] = 0; p2[v * 4 + 2] = 0; p2[v * 4 + 3] = 0;
        esi[v * 4] = 2; esw[v * 4] = 1;
      }
      let ei = bin.earIdx;
      if (side === 1) { ei = new Uint32Array(bin.earIdx.length); for (let t = 0; t < ei.length; t += 3) { ei[t] = bin.earIdx[t]; ei[t + 1] = bin.earIdx[t + 2]; ei[t + 2] = bin.earIdx[t + 1]; } }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
      g.setAttribute('aPaint', new THREE.BufferAttribute(p1, 4, true)); g.setAttribute('aPaint2', new THREE.BufferAttribute(p2, 4, true));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(esi, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(esw, 4));
      g.setIndex(new THREE.BufferAttribute(ei.slice(), 1));
      g.boundingSphere = geo.boundingSphere;
      ears.push(g);
    }
  }
  return { geo, geoShadow, NU, NV, pos, nrm, paint: bin.paint, paint2: bin.paint2, ears };
}

// Build head meshes bound to bones [chest, neck, head]
export function buildHeadMeshes(head, skeleton, rootForBind) {
  const mat = makeSkinMat({ defines: { IS_HEAD: 1 }, uniforms: { uScalpCol: { value: lin(0xb8862e, 1) } } });
  const mesh = new THREE.SkinnedMesh(head.geo, mat);
  mesh.frustumCulled = false;
  setCast(mesh, { orb: false });           // the dense mesh is not rendered into shadow maps
  const proxy = new THREE.SkinnedMesh(head.geoShadow, mat);
  proxy.frustumCulled = false;
  setCast(proxy, { main: false, moon: true });   // shadow-only low-res twin
  const earMat = makeSkinMat({ uniforms: { uScalpCol: { value: lin(0xb8862e, 1) } } });
  const ears = head.ears.map((g) => { const m = new THREE.SkinnedMesh(g, earMat); m.frustumCulled = false; setCast(m, { orb: false }); return m; });   // ears stay out of the shadow maps (the hair covers their silhouette)
  return { mesh, proxy, mat, ears, all: [mesh, proxy, ...ears] };
}

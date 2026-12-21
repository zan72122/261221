// 塔の部屋（最小限）: 円い石の壁・窓の穴と壁の厚み・床板・腰かけ・外の壁と屋根
import { THREE, makeMat, GLSL_COMMON, G } from './gl.js';

export const ROOM = {
  c: new THREE.Vector3(-1.4, 0, -0.1),   // 部屋の中心（床）
  rIn: 2.4, rOut: 2.85, h: 3.5, ground: -3.6,
  winPhi: Math.PI / 2,                     // 窓の向き（部屋の中心から見た角度）
  winHalf: 0.53, sill: 0.92, winTop: 1.86,
};
ROOM.winCenter = new THREE.Vector3(ROOM.c.x + ROOM.rIn * Math.sin(ROOM.winPhi), ROOM.sill + 0.6, ROOM.c.z + ROOM.rIn * Math.cos(ROOM.winPhi));
// 窓の穴の中か（u: 壁にそった距離, y）
export function inWindow(u, y) {
  if (Math.abs(u) > ROOM.winHalf || y < ROOM.sill) return false;
  if (y < ROOM.winTop) return true;
  return u * u + (y - ROOM.winTop) * (y - ROOM.winTop) < ROOM.winHalf * ROOM.winHalf;
}
function wallPoint(phi, r, y, out) { return out.set(ROOM.c.x + r * Math.sin(phi), y, ROOM.c.z + r * Math.cos(phi)); }

const STONE = /* glsl */`
// 石積み: 円柱の上の座標 (u: 周りの長さ, y)
vec4 stoneBlock(vec2 q){
  float row = floor(q.y / 0.27);
  float off = hash11(row * 7.13) * 0.6;
  float bw = 0.42 + 0.22 * hash11(row * 3.1);
  float col = floor(q.x / bw + off);
  vec2 f = vec2(fract(q.x / bw + off) * bw, fract(q.y / 0.27) * 0.27);
  float edge = min(min(f.x, bw - f.x), min(f.y, 0.27 - f.y));
  float id = hash21(vec2(col, row));
  return vec4(edge, id, col, row);
}
vec3 stoneColor(vec2 q, out float mortar, out float bump){
  vec4 b = stoneBlock(q + vec2(vnoise2(q * 9.0) * 0.012, vnoise2(q * 9.0 + 5.0) * 0.012));
  mortar = 1.0 - smoothstep(0.006, 0.018, b.x);
  float n = fbm2(q * 7.0 + b.y * 13.0);
  vec3 c = mix(vec3(0.50, 0.46, 0.42), vec3(0.62, 0.57, 0.50), b.y);
  c = mix(c, vec3(0.56, 0.50, 0.40), smoothstep(0.6, 0.9, hash11(b.y * 91.0)) * 0.6);
  c *= 0.82 + 0.30 * n;
  c = mix(c, vec3(0.36, 0.33, 0.30), mortar * 0.8);
  bump = smoothstep(0.0, 0.05, b.x) * (0.8 + 0.2 * n);
  return c;
}`;

function roomMaterial(kind) {
  return makeMat({
    uniforms: { uRC: { value: ROOM.c }, uKind: { value: kind }, uOut: { value: 0 } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      varying vec3 vW, vN; varying vec2 vUv;
      void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      ${STONE}
      uniform vec3 uRC; uniform float uKind, uOut;
      varying vec3 vW, vN; varying vec2 vUv;
      void main(){
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
        if (dot(n, v) < 0.0) n = -n;
        vec3 alb; float rough = 0.9;
        if (uKind < 0.5) {            // 石の壁
          vec2 d = vW.xz - uRC.xz; float phi = atan(d.x, d.y);
          vec2 q = vec2(phi * 2.6, vW.y);
          float m, b; alb = stoneColor(q, m, b); float bump0 = b;
          // 石の段差で法線をゆらす
          vec3 tg = normalize(vec3(d.y, 0.0, -d.x));
          n = normalize(n + tg * (vnoise2(q * 14.0) - 0.5) * 0.08 + vec3(0.0, 1.0, 0.0) * (vnoise2(q * 14.0 + 7.0) - 0.5) * 0.08);
          alb *= mix(0.78, 1.0, bump0);
          alb *= mix(1.0, 0.62, step(${(ROOM.rIn + 0.2).toFixed(2)}, length(d)));   // 塔の外側は日に焼けた落ちついた色
        } else if (uKind < 1.5) {     // 床板
          vec2 q = vW.xz - uRC.xz;
          float pw = 0.19; float row = floor(q.x / pw);
          float len = 1.3 + hash11(row) * 1.1; float seg = floor((q.y + hash11(row * 3.3) * 2.0) / len);
          float id = hash21(vec2(row, seg));
          float gx = fract(q.x / pw); float gap = 1.0 - smoothstep(0.0, 0.03, min(gx, 1.0 - gx));
          float gy = fract((q.y + hash11(row * 3.3) * 2.0) / len); gap = max(gap, 1.0 - smoothstep(0.0, 0.006, min(gy, 1.0 - gy)));
          float grain = fbm2(vec2(q.x * 40.0 + id * 10.0, q.y * 3.0)) ;
          float rings = sin((q.x * 60.0 + fbm2(q * vec2(6.0, 1.5) + id) * 8.0) * 1.0) * 0.5 + 0.5;
          alb = mix(vec3(0.42, 0.26, 0.15), vec3(0.58, 0.38, 0.22), id) * (0.80 + 0.25 * grain) * (0.92 + 0.08 * rings);
          alb = mix(alb, vec3(0.10, 0.06, 0.04), gap * 0.8);
          rough = 0.55;
        } else {                      // 木（腰かけ・窓わく）
          vec3 q = vW * vec3(6.0, 40.0, 6.0);
          float g = fbm2(q.xy + q.z) ;
          alb = mix(vec3(0.36, 0.21, 0.11), vec3(0.52, 0.33, 0.18), g);
          rough = 0.5;
        }
        float sh = sunShadow(vW, n, 1.6);
        float ndl = saturate(dot(n, uSunDir));
        vec3 col = alb * uSunCol * ndl * sh;
        col += alb * ambientLight(n) * mix(0.55, 1.0, uOut);
        col += alb * uKeyCol * saturate(dot(n, uKeyDir) * 0.5 + 0.5) * 0.18 * (1.0 - uOut);
        // 部屋の中は日だまりからの照り返しで暖かい
        vec3 bl = uBouncePos - vW; float bd = length(bl);
        col += alb * uBounceCol * saturate(dot(n, bl / bd) * 0.6 + 0.4) / (1.0 + bd * bd * 1.5) * (1.0 - uOut);
        vec3 h = normalize(v + uSunDir);
        col += uSunCol * pow(saturate(dot(n, h)), mix(8.0, 60.0, 1.0 - rough)) * (1.0 - rough) * 0.25 * sh * ndl;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

// 円柱の壁（窓の穴あき）
function cylWall(r, y0, y1, nSeg, nY, inward) {
  const pos = [], nrm = [], uv = [], idx = [], p = new THREE.Vector3();
  const id = (i, j) => j * (nSeg + 1) + i;
  for (let j = 0; j <= nY; j++) for (let i = 0; i <= nSeg; i++) {
    const phi = (i / nSeg) * Math.PI * 2, y = y0 + (y1 - y0) * (j / nY);
    wallPoint(phi, r, y, p); pos.push(p.x, p.y, p.z);
    const s = inward ? -1 : 1; nrm.push(Math.sin(phi) * s, 0, Math.cos(phi) * s); uv.push(i / nSeg, j / nY);
  }
  for (let j = 0; j < nY; j++) for (let i = 0; i < nSeg; i++) {
    const phiM = ((i + 0.5) / nSeg) * Math.PI * 2, yM = y0 + (y1 - y0) * ((j + 0.5) / nY);
    let dphi = phiM - ROOM.winPhi; dphi = Math.atan2(Math.sin(dphi), Math.cos(dphi));
    if (inWindow(dphi * ROOM.rIn, yM)) continue;
    const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1);
    if (inward) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
// 窓の穴のふち（壁の厚み）
function windowReveal() {
  const contour = [];
  const hw = ROOM.winHalf, N = 40;
  contour.push([-hw, ROOM.sill], [-hw, ROOM.winTop]);
  for (let i = 1; i < N; i++) { const a = Math.PI - (i / N) * Math.PI; contour.push([Math.cos(a) * hw, ROOM.winTop + Math.sin(a) * hw]); }
  contour.push([hw, ROOM.winTop], [hw, ROOM.sill], [-hw, ROOM.sill]);
  const pos = [], nrm = [], idx = [], p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < contour.length; i++) {
    const [u, y] = contour[i];
    for (const r of [ROOM.rIn - 0.002, ROOM.rOut + 0.002]) { const phi = ROOM.winPhi + u / ROOM.rIn * (ROOM.rIn / r) * (r / ROOM.rIn); wallPoint(ROOM.winPhi + u / ROOM.rIn, r, y, p); pos.push(p.x, p.y, p.z); }
    // 内向きの法線（穴の中心へ）
    const cy = (ROOM.sill + ROOM.winTop) * 0.5; const nu = -u, ny = -(y - cy) * 0.6; const l = Math.hypot(nu, ny) || 1;
    for (let k = 0; k < 2; k++) nrm.push(0, ny / l, 0);
  }
  for (let i = 0; i < contour.length - 1; i++) { const a = i * 2, b = a + 1, c = a + 3, d = a + 2; idx.push(a, b, c, a, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function buildRoom() {
  const group = new THREE.Group();
  const stone = roomMaterial(0), floorM = roomMaterial(1), wood = roomMaterial(2);
  const wallIn = new THREE.Mesh(cylWall(ROOM.rIn, 0, ROOM.h, 220, 70, true), stone);
  const wallOut = new THREE.Mesh(cylWall(ROOM.rOut, ROOM.ground - 0.3, ROOM.h + 0.2, 220, 120, false), stone);
  const reveal = new THREE.Mesh(windowReveal(), stone);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(ROOM.rIn + 0.01, 96).rotateX(-Math.PI / 2).translate(ROOM.c.x, 0, ROOM.c.z), floorM);
  const ceil = new THREE.Mesh(new THREE.ConeGeometry(ROOM.rOut + 0.35, 2.8, 64, 1, true).translate(ROOM.c.x, ROOM.h + 1.4, ROOM.c.z), makeMat({
    side: THREE.DoubleSide,
    vertexShader: `varying vec3 vW; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `${GLSL_COMMON} varying vec3 vW; void main(){ float a = atan(vW.x + 1.4, vW.z + 0.1); float tile = smoothstep(0.0, 0.08, abs(fract(a * 18.0 / 3.14159) - 0.5)); vec3 c = mix(vec3(0.30, 0.10, 0.10), vec3(0.45, 0.16, 0.14), tile) * (0.85 + 0.3 * vnoise2(vW.xz * 6.0));
      vec3 n = vec3(0.0, 1.0, 0.0); gl_FragColor = vec4(c * (ambientLight(n) * 0.8 + uSunCol * 0.35 * sunShadow(vW, n, 1.0)), 1.0); }`,
  }));
  const sill = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, ROOM.winHalf * 2 + 0.12), wood);
  sill.position.copy(ROOM.winCenter).setY(ROOM.sill - 0.022); sill.position.x -= 0.06;
  // 腰かけ（スカートでほとんど隠れる）
  const stool = new THREE.Group(); stool.position.set(0.28, 0, -0.12);
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.05, 40), wood); seat.position.y = 0.42; stool.add(seat);
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + 0.4; const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 10), wood); leg.position.set(Math.sin(a) * 0.15, 0.21, Math.cos(a) * 0.15); leg.rotation.set(Math.cos(a) * 0.12, 0, -Math.sin(a) * 0.12); stool.add(leg); }
  group.add(wallIn, wallOut, reveal, floor, ceil, sill, stool);
  return { group, wallIn, wallOut, floor, stool, materials: [stone, floorM, wood] };
}

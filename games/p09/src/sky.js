// 空（色の移り変わり・太陽のかがやき・うすい雲）と遠くの丘・草原の地面
import { THREE, makeMat, GLSL_COMMON } from './gl.js';
import { ROOM } from './room.js';

export function buildSky() {
  const group = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), makeMat({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 wp = modelMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * viewMatrix * wp; gl_Position.z = gl_Position.w * 0.99999; }`,
    fragmentShader: /* glsl */`${GLSL_COMMON} varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        float h = d.y;
        vec3 top = vec3(0.30, 0.52, 0.95), hor = vec3(0.92, 0.88, 0.80), low = vec3(0.70, 0.75, 0.70);
        vec3 c = mix(hor, top, pow(saturate(h), 0.55));
        c = mix(c, low, saturate(-h * 3.0));
        float s = saturate(dot(d, uSunDir));
        c += vec3(1.0, 0.85, 0.6) * pow(s, 8.0) * 0.9 + vec3(1.0, 0.95, 0.85) * pow(s, 600.0) * 30.0;
        // うすい雲
        vec2 q = d.xz / max(d.y + 0.15, 0.05) * 1.2 + vec2(uTime * 0.004, 0.0);
        float cl = smoothstep(0.52, 0.80, fbm2(q * 1.3)) * saturate(h * 4.0);
        c = mix(c, vec3(1.0, 0.98, 0.95) * (1.0 + pow(s, 4.0)), cl * 0.65);
        gl_FragColor = vec4(c * 1.15, 1.0);
      }`,
  }));
  sky.userData.noShadow = true; sky.frustumCulled = false;
  group.add(sky);
  // 遠くの丘（立体の地形）
  const hills = new THREE.Mesh(hillGeometry(), makeMat({
    vertexShader: `varying vec3 vW, vN; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vN = normal; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`${GLSL_COMMON} varying vec3 vW, vN;
      void main(){ vec3 n = normalize(vN); float far = saturate(length(vW.xz) / 300.0);
        vec3 alb = mix(vec3(0.30, 0.52, 0.20), vec3(0.20, 0.40, 0.16), vnoise2(vW.xz * 0.05));
        vec3 c = alb * (uSunCol * saturate(dot(n, uSunDir)) * 0.6 + ambientLight(n));
        c = mix(c, vec3(0.80, 0.86, 0.92), far * 0.75);
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  hills.userData.noShadow = true;
  group.add(hills);
  return { group, sky, hills };
}
function hillGeometry() {
  const nA = 160, nR = 24, pos = [], idx = [];
  for (let j = 0; j <= nR; j++) for (let i = 0; i <= nA; i++) {
    const a = (i / nA) * Math.PI * 2, r = 70 + (j / nR) * 260;
    const hh = (Math.sin(a * 3 + 1) * 0.5 + Math.sin(a * 7 + 2) * 0.3 + Math.sin(a * 13) * 0.2) * 0.5 + 0.5;
    const y = ROOM.ground - 1 + Math.pow(j / nR, 0.8) * (8 + 26 * hh) * Math.sin(Math.min(j / nR * 1.6, 1) * Math.PI * 0.5);
    pos.push(Math.sin(a) * r + ROOM.c.x, y, Math.cos(a) * r + ROOM.c.z);
  }
  for (let j = 0; j < nR; j++) for (let i = 0; i < nA; i++) { const a = j * (nA + 1) + i, b = a + 1, c = a + nA + 2, d = a + nA + 1; idx.push(a, d, c, a, c, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

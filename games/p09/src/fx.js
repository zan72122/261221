// きらめき（小さな八面体の星）と、もつれ風に舞う葉っぱ・花びら（立体）
import { THREE, makeMat, GLSL_COMMON } from './gl.js';

export class Sparkles {
  constructor(max = 260) {
    this.max = max; this.n = 0; this.head = 0;
    const geo = new THREE.InstancedBufferGeometry();
    const oct = new THREE.OctahedronGeometry(1, 0); oct.scale(1, 1.8, 1);
    geo.index = oct.index; geo.setAttribute('position', oct.attributes.position); geo.setAttribute('normal', oct.attributes.normal);
    this.a = new Float32Array(max * 4); this.b = new Float32Array(max * 4); this.c = new Float32Array(max * 4);
    geo.setAttribute('iA', new THREE.InstancedBufferAttribute(this.a, 4));   // 位置 xyz, 生まれた時刻
    geo.setAttribute('iB', new THREE.InstancedBufferAttribute(this.b, 4));   // 速さ xyz, 寿命
    geo.setAttribute('iC', new THREE.InstancedBufferAttribute(this.c, 4));   // 色 rgb, 大きさ
    geo.instanceCount = max;
    this.geo = geo;
    for (let i = 0; i < max; i++) this.a[i * 4 + 3] = -100;
    this.mat = makeMat({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        ${GLSL_COMMON}
        attribute vec4 iA, iB, iC; varying vec3 vC; varying float vF;
        void main(){
          float age = uTime - iA.w, life = iB.w;
          float k = clamp(age / life, 0.0, 1.0);
          float alive = step(0.0, age) * step(age, life);
          vec3 p = iA.xyz + iB.xyz * age + vec3(0.0, -0.15, 0.0) * age * age;
          p += vec3(sin(age * 3.0 + iA.x * 40.0), 0.0, cos(age * 2.7 + iA.z * 40.0)) * 0.01 * age;
          float s = iC.w * sin(3.14159 * k) * alive * (0.75 + 0.25 * sin(uTime * 20.0 + iA.x * 99.0));
          float a = uTime * 2.0 + iA.y * 30.0; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
          vec3 lp = position; lp.xz = R * lp.xz;
          vec4 vp = viewMatrix * vec4(p, 1.0);
          vp.xyz += (mat3(viewMatrix) * lp) * s;
          vC = iC.rgb; vF = pow(1.0 - k, 0.6) * alive;
          gl_Position = projectionMatrix * vp;
        }`,
      fragmentShader: `varying vec3 vC; varying float vF; void main(){ gl_FragColor = vec4(vC * vF * 2.5, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.userData.noShadow = true; this.mesh.renderOrder = 10;
  }
  emit(p, n, t, { spread = 0.15, speed = 0.4, color = [1, 0.85, 0.5], size = 0.006, life = 1.2, up = 0.2 } = {}) {
    for (let i = 0; i < n; i++) {
      const k = this.head; this.head = (this.head + 1) % this.max;
      const dx = (Math.random() - 0.5), dy = (Math.random() - 0.3), dz = (Math.random() - 0.5);
      this.a.set([p.x + dx * spread * 0.3, p.y + dy * spread * 0.3, p.z + dz * spread * 0.3, t + Math.random() * 0.08], k * 4);
      this.b.set([dx * speed, dy * speed + up, dz * speed, life * (0.6 + Math.random() * 0.6)], k * 4);
      this.c.set([color[0], color[1], color[2], size * (0.6 + Math.random() * 0.8)], k * 4);
    }
    this.geo.attributes.iA.needsUpdate = this.geo.attributes.iB.needsUpdate = this.geo.attributes.iC.needsUpdate = true;
  }
}

// もつれ風: 窓から入って部屋を渦まく葉っぱと花びら（立体の小さなカップ形）
export class WindMotes {
  constructor(n = 70) {
    this.n = n;
    const leaf = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.35); leaf.scale(0.010, 0.006, 0.016); leaf.translate(0, -0.004, 0);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = leaf.index; geo.setAttribute('position', leaf.attributes.position); geo.setAttribute('normal', leaf.attributes.normal);
    const seed = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    geo.setAttribute('iS', new THREE.InstancedBufferAttribute(seed, 4)); geo.instanceCount = n;
    this.mat = makeMat({
      uniforms: { uAmt: { value: 0 }, uT0: { value: 0 }, uWin: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector3() } },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        ${GLSL_COMMON}
        attribute vec4 iS; uniform float uAmt, uT0; uniform vec3 uWin, uC;
        varying vec3 vN, vW; varying vec4 vS;
        void main(){
          float t = uTime - uT0 - iS.x * 1.2;
          float k = clamp(t / 3.5, 0.0, 1.0);
          // 窓 → 部屋の中心をまわる渦
          float ang = t * (2.0 + iS.y * 1.5) + iS.z * 6.28;
          float rad = 0.25 + 0.55 * iS.w + 0.2 * sin(t * 1.3 + iS.y * 9.0);
          vec3 sw = uC + vec3(cos(ang) * rad, 0.15 + 0.9 * iS.y + 0.2 * sin(t * 2.0 + iS.z * 7.0), sin(ang) * rad);
          vec3 p0 = mix(uWin + vec3(0.3, (iS.y - 0.5) * 0.8, (iS.z - 0.5) * 0.8), sw, smoothstep(0.0, 0.6, k));
          float a = t * 6.0 + iS.w * 20.0;
          mat3 R = mat3(cos(a), sin(a), 0.0, -sin(a), cos(a), 0.0, 0.0, 0.0, 1.0) * mat3(1.0, 0.0, 0.0, 0.0, cos(a * 0.7), sin(a * 0.7), 0.0, -sin(a * 0.7), cos(a * 0.7));
          float s = uAmt * step(0.0, t) * (1.0 + iS.x);
          vec3 p = p0 + R * position * s;
          vN = R * normal; vW = p; vS = iS;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`${GLSL_COMMON} varying vec3 vN, vW; varying vec4 vS;
        void main(){ vec3 n = normalize(vN); vec3 v = normalize(cameraPosition - vW); if (dot(n, v) < 0.0) n = -n;
          vec3 alb = vS.x < 0.55 ? mix(vec3(0.35, 0.62, 0.18), vec3(0.62, 0.72, 0.20), vS.y) : mix(vec3(1.0, 0.62, 0.78), vec3(1.0, 0.86, 0.92), vS.z);
          vec3 c = alb * (ambientLight(n) + uKeyCol * 0.5 + uSunCol * saturate(dot(n, uSunDir)) * 0.6 * sunShadow(vW, n, 1.0));
          c += alb * uSunCol * 0.25 * pow(saturate(dot(-v, uSunDir)), 3.0);
          gl_FragColor = vec4(c, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.userData.noShadow = true;
  }
}

// 空: 嵐の雲の天井、光が通った所だけ裂ける雲、裂け目の奥の星と月、遠い稲光
import * as THREE from '../lib/three.module.js';
import { GLSL_WORLD, worldUniforms } from './world.js';

export function createSky() {
  const geo = new THREE.SphereGeometry(1, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false,
    uniforms: worldUniforms({}),
    vertexShader: /* glsl */`
      out vec3 vDir;
      void main(){
        vDir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: GLSL_WORLD + /* glsl */`
      in vec3 vDir;
      float hash3(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      vec3 stars(vec3 d){
        vec3 col = vec3(0.0);
        for(int k = 0; k < 2; k++){
          float sc = k == 0 ? 95.0 : 210.0;
          vec3 p = d * sc; vec3 c = floor(p); vec3 f = fract(p) - 0.5;
          float h = hash3(c + float(k) * 17.0);
          vec3 o = (vec3(hash3(c + 1.3), hash3(c + 2.7), hash3(c + 4.1)) - 0.5) * 0.7;
          float r = length(f - o);
          float b = smoothstep(0.86, 1.0, h);
          float tw = 0.65 + 0.35 * sin(uTime * (1.5 + h * 4.0) + h * 50.0);
          float core = smoothstep(k == 0 ? 0.11 : 0.16, 0.0, r);
          vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), hash3(c + 9.0));
          col += tint * core * b * tw * (k == 0 ? 2.6 : 1.0);
        }
        return col;
      }
      void main(){
        vec3 dir = normalize(vDir);
        vec3 fogC = fogColor(dir);
        if(dir.y < 0.0){ gl_FragColor = vec4(fogC, 1.0); return; }
        float t = (CLOUD_Y - cameraPosition.y) / max(dir.y, 0.012);
        vec2 c = cameraPosition.xz + dir.xz * t;
        vec2 w = uWind.xz * uTime;
        // 雲のむら（3 スケール、風で流れる）
        float n1 = texture(uNoise, (c + w * 1.1) * 0.0019).r;
        float n2 = texture(uNoise, (c + w * 1.8) * 0.0061 + 0.31).b;
        float n3 = texture(uNoise, (c + w * 2.6) * 0.021 + 0.77).b;
        float dens = n1 * 0.58 + n2 * 0.30 + n3 * 0.12;
        // 裂け目: 静まりマップを少しゆがめて、ぼかして読む（ちぎれた形にする）
        vec2 wp = (texture(uNoise, c * 0.0037 + 0.11).rb - 0.5) * 60.0 + (texture(uNoise, c * 0.013 + 0.53).rb - 0.5) * 18.0;
        float open = cloudOpenRaw(c + wp);
        // 雲の厚み → 薄い所ほど透けて、月の光をよく通す（ふちが銀色ににじむ）
        float tau = max(0.0, 1.6 - open * 3.5 + (dens - 0.5) * 1.6);
        float cover = 1.0 - exp(-tau * tau * 3.2);
        float md = max(dot(dir, uMoonDir), 0.0);
        vec3 cloud = uAmbSky * (0.55 + 1.5 * dens) * (0.85 + 0.5 * dir.y);
        cloud += uMoonCol * (pow(md, 6.0) * 0.035 + pow(md, 40.0) * 0.06) * (1.2 - dens);
        // 稲光: 雲の中がぼうっと光る
        float fd = max(dot(dir, uFlashDir), 0.0);
        cloud += vec3(0.55, 0.66, 1.0) * uFlash * (0.25 + 2.2 * pow(fd, 5.0)) * (0.35 + dens);
        float thin = exp(-tau * 2.6) * smoothstep(0.03, 0.35, open);
        cloud += uMoonCol * thin * (0.20 + 0.45 * pow(md, 4.0) + 1.5 * pow(md, 24.0)) * (0.6 + 0.8 * dens);
        // 晴れた夜空
        vec3 clear = mix(vec3(0.020, 0.045, 0.095), vec3(0.006, 0.014, 0.045), smoothstep(0.0, 0.55, dir.y));
        clear += stars(dir) * smoothstep(0.02, 0.2, dir.y);
        // 月
        float ang = acos(clamp(md, 0.0, 1.0));
        float R = 0.040;
        float disc = smoothstep(R, R - 0.0025, ang);
        vec3 mu = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0))); vec3 mv2 = cross(mu, uMoonDir);
        vec2 mp = vec2(dot(dir, mu), dot(dir, mv2)) / R;
        float crat = texture(uNoise, mp * 0.23 + 0.4).r * 0.6 + texture(uNoise, mp * 0.61).b * 0.4;
        vec3 moonC = vec3(1.0, 0.96, 0.86) * (5.2 * (0.80 + 0.35 * smoothstep(0.35, 0.7, crat)) * (1.0 - 0.25 * dot(mp, mp)));
        clear += uMoonCol * (pow(md, 220.0) * 0.55 + pow(md, 24.0) * 0.07);
        clear = mix(clear, moonC, disc);
        vec3 col = mix(clear, cloud, cover);
        // 遠くの雲は霧にとける
        float far = exp(-t * 0.0019);
        col = mix(fogC, col, far);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = -100;
  return { mesh, mat };
}

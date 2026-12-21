// env.js — 世界: 空・雲海・雲の塊・塔頂・発進台・巨木の枝
import { THREE, atmo, LAYOUT, GLSL, surf, smoothstep } from './core.js';
import { createClouds } from './env_clouds.js';
import { createTower } from './env_tower.js';
import { createTree } from './env_tree.js';

// ---------------------------------------------------------------- 空（ドーム1枚のシェーダ）
function makeSkyMaterial(envMode) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: !envMode,
    uniforms: { ...atmo.u, uSunDisc: skyU.uSunDisc, uEnv: { value: envMode ? 1 : 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      ${GLSL.atmo}
      ${GLSL.noise}
      uniform vec3 uSkyZenith, uSkyHorizon, uSkySunDir, uSkyMoonDir, uSunDisc; uniform float uNight, uEnv;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        float hz = pow(1.0-y, 7.0);
        vec3 col = mix(uSkyZenith, uSkyHorizon, hz);
        // 太陽: にじみ + 円盤
        float sd = max(dot(d, uSkySunDir), 0.0);
        float sunUp = smoothstep(-0.16, 0.03, uSkySunDir.y);
        col += uSunDisc*sunUp*(0.10*pow(sd, 6.0)*mix(0.4, 1.0, hz) + 0.18*pow(sd, 48.0) + 0.5*pow(sd, 700.0));
        float disc = smoothstep(0.99962, 0.99974, sd)*smoothstep(-0.03, 0.01, uSkySunDir.y+0.02);
        // 月
        float md = max(dot(d, uSkyMoonDir), 0.0);
        float moonUp = smoothstep(-0.07, 0.03, uSkyMoonDir.y);
        const float MR = 0.99905;
        float mdisc = smoothstep(MR, MR+0.00010, md)*moonUp;
        vec3 mcol = vec3(0.0);
        if (mdisc > 0.0) {
          vec3 mx = normalize(cross(uSkyMoonDir, vec3(0.0, 1.0, 0.0))), my = cross(mx, uSkyMoonDir);
          vec2 mp = vec2(dot(d, mx), dot(d, my))/sqrt(1.0-MR*MR);
          float maria = fbm3(vec3(mp*1.9+3.1, 2.7));
          float limb = sqrt(max(1.0-dot(mp, mp), 0.0));
          mcol = vec3(1.0, 0.96, 0.86)*(0.62+0.5*smoothstep(0.38, 0.62, maria))*(0.55+0.45*limb)*3.2;
        }
        col += vec3(0.55, 0.66, 1.0)*moonUp*(0.05*pow(md, 30.0) + 0.3*pow(md, 900.0))*(0.4+0.6*uNight);
        if (uEnv < 0.5) {
          // 星（瞬く）と天の川
          if (uNight > 0.01 && d.y > -0.02) {
            vec3 p = d*105.0; vec3 id = floor(p), f = fract(p);
            vec3 r = hash33(id);
            float dd = length(f-(0.2+0.6*r));
            float mag = pow(hash31(id+19.7), 13.0);
            float tw = 0.72+0.28*sin(uTime*(1.5+4.0*r.y)+r.z*40.0);
            vec3 sc = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.86, 0.68), r.x);
            float st = mag*smoothstep(0.11, 0.0, dd)*tw;
            float band = exp(-pow(dot(d, normalize(vec3(0.45, 0.35, -0.82)))*3.2, 2.0));
            float mw = band*(0.35+0.65*fbm3(d*5.5+7.0));
            col += (sc*st*9.0 + vec3(0.32, 0.36, 0.6)*mw*0.07)*uNight*smoothstep(-0.02, 0.2, d.y)*(1.0-mdisc);
          }
          // 高い空の薄い巻雲
          if (d.y > 0.015) {
            vec2 cp = d.xz/(d.y+0.16);
            float c = fbm3(vec3(cp.x*0.55+cp.y*0.35+uTime*0.0035, cp.y*1.9-cp.x*0.5, 1.7));
            c = smoothstep(0.5, 0.82, c)*smoothstep(0.015, 0.2, d.y)*(1.0-0.6*smoothstep(0.55, 1.0, d.y));
            vec3 cc = uSunCol*(0.11+0.2*pow(sd, 5.0)) + uAmbSky*0.42;
            col = mix(col, cc, c*0.42);
          }
          col = mix(col, uSunDisc*14.0, disc);
          col = mix(col, mcol, mdisc);
        } else {
          col += uSunDisc*2.0*smoothstep(0.9985, 0.9996, sd)*sunUp;   // 環境マップ用は控えめな太陽
        }
        // 地平線の霞と、雲の中の白さ
        vec3 fogc = atmoFogColor(d);
        col = mix(col, fogc, exp(-y*30.0)*0.9);
        if (d.y < 0.0) col = fogc;
        if (uEnv < 0.5) {
          float b = uFogParams.z;
          float h0 = clamp((cameraPosition.y-uCloudTop)*b, -6.0, 40.0);
          float tau = uFogParams.y*exp(-h0)/(b*y+0.004) + uFogParams.w*500.0;
          col = mix(col, fogc, 1.0-exp(-tau));
        } else if (d.y < 0.0) {
          // 環境マップの下半球 = 明るい雲海
          col = mix(fogc, uSunCol*0.26*max(uSunDir.y, 0.2)+uAmbSky*0.36, smoothstep(0.0, -0.25, d.y));
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
const skyU = { uSunDisc: { value: new THREE.Color(1, 0.9, 0.7) } };

export function createEnv(G) {
  const group = new THREE.Group(); group.name = 'env'; G.scene.add(group);

  // 空
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), makeSkyMaterial(false));
  sky.frustumCulled = false; sky.renderOrder = -10;
  sky.onBeforeRender = (r, s, cam) => { cam.getWorldPosition(sky.position); sky.updateMatrixWorld(); };
  group.add(sky);

  // 雲
  const clouds = createClouds(G, group);
  // 塔・発進台
  const tower = createTower(G, group, clouds);
  // 巨木の枝（花・葉・花びら）
  const tree = createTree(G, group, clouds, tower);
  clouds.buildPuffs();

  // 環境マップ（空→PMREM）
  const pmrem = new THREE.PMREMGenerator(G.renderer);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), makeSkyMaterial(true));
  envScene.add(envSky);
  let envRT = null, envTod = -9, envWait = 0;
  G.scene.environmentIntensity = 0.5;
  function refreshEnvMap(force) {
    let dTod = Math.abs(G.tod - envTod); dTod = Math.min(dTod, 1 - dTod);
    if (!force && (dTod < 0.01 || envWait > 0)) return;
    envTod = G.tod; envWait = 1.5;
    const rt = pmrem.fromScene(envScene, 0, 0.1, 200, { size: 64 });
    G.scene.environment = rt.texture;
    if (envRT) envRT.dispose();
    envRT = rt;
  }

  const sunDiscHi = new THREE.Color(1.0, 0.9, 0.74), sunDiscLo = new THREE.Color(1.0, 0.36, 0.13);
  function update(dt) {
    const u = atmo.u;
    const sy = u.uSkySunDir.value.y;
    skyU.uSunDisc.value.copy(sunDiscLo).lerp(sunDiscHi, smoothstep(-0.02, 0.42, sy)).multiplyScalar(1.5 + 2.2 * smoothstep(0.0, 0.5, sy));
    clouds.update(dt);
    tower.update(dt);
    tree.update(dt);
    envWait -= dt;
    refreshEnvMap(false);
  }
  atmo.update(G.tod, G.time);
  update(0);
  refreshEnvMap(true);

  return {
    group,
    anchors: tree.anchors,
    hookPos: tower.hookPos,
    update,
    shake: tree.shake,
    punch: clouds.punch,
    cloudY: clouds.cloudY,
    refreshEnvMap,
    // 補助（統合側が使ってもよい）
    slot: tower.slot,          // 発進台の先の切り欠き（コースが通る溝）の情報
    stats() { return { clouds: clouds.triangles, tower: tower.triangles, tree: tree.triangles, treeCounts: tree.counts }; },
  };
}

// post.js — HDR(MSAA) → ブルーム / 光芒 / 霧の光輪 / 速度ブラー → トーンマップして画面へ
// シーンは線形HDRで HalfFloat の MSAA ターゲットへ描き、ここで合成する。
import { THREE, atmo, clamp } from './core.js';

const VS = /* glsl */`
varying vec2 vUv;
void main(){ vUv = position.xy*0.5+0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// ---- 明部抽出 + 1/2 縮小（ソフトニー, 軽い Karis 重みでちらつきを抑える）
const FS_PRE = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold, uKnee, uExposure;
varying vec2 vUv;
vec3 fetch(vec2 o){ vec3 c = texture2D(tSrc, vUv+o*uTexel).rgb; return clamp(c, vec3(0.0), vec3(48.0)); }
void main(){
  vec3 a = fetch(vec2(-1.0,-1.0)), b = fetch(vec2(1.0,-1.0)), c = fetch(vec2(-1.0,1.0)), d = fetch(vec2(1.0,1.0));
  float wa = 1.0/(1.0+0.12*max(a.r,max(a.g,a.b))), wb = 1.0/(1.0+0.12*max(b.r,max(b.g,b.b)));
  float wc = 1.0/(1.0+0.12*max(c.r,max(c.g,c.b))), wd = 1.0/(1.0+0.12*max(d.r,max(d.g,d.b)));
  vec3 s = (a*wa+b*wb+c*wc+d*wd)/(wa+wb+wc+wd);
  float br = max(s.r, max(s.g, s.b))*uExposure;
  float soft = clamp(br-uThreshold+uKnee, 0.0, 2.0*uKnee);
  soft = soft*soft/(4.0*uKnee+1e-4);
  float k = max(soft, br-uThreshold)/max(br, 1e-4);
  gl_FragColor = vec4(s*k, 1.0);
}`;

// ---- デュアルフィルタ（Kawase）縮小 / 拡大
const FS_DOWN = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 s = texture2D(tSrc, vUv).rgb*4.0;
  s += texture2D(tSrc, vUv+uTexel*vec2(-1.0,-1.0)).rgb; s += texture2D(tSrc, vUv+uTexel*vec2(1.0,-1.0)).rgb;
  s += texture2D(tSrc, vUv+uTexel*vec2(-1.0,1.0)).rgb;  s += texture2D(tSrc, vUv+uTexel*vec2(1.0,1.0)).rgb;
  gl_FragColor = vec4(s/8.0, 1.0);
}`;
const FS_UP = /* glsl */`
uniform sampler2D tSrc, tAdd; uniform vec2 uTexel; uniform float uGain; varying vec2 vUv;
void main(){
  vec2 h = uTexel*0.5;
  vec3 s = texture2D(tSrc, vUv+vec2(-h.x*2.0, 0.0)).rgb + texture2D(tSrc, vUv+vec2(h.x*2.0, 0.0)).rgb
         + texture2D(tSrc, vUv+vec2(0.0, h.y*2.0)).rgb + texture2D(tSrc, vUv+vec2(0.0, -h.y*2.0)).rgb;
  s += (texture2D(tSrc, vUv+vec2(-h.x, h.y)).rgb + texture2D(tSrc, vUv+vec2(h.x, h.y)).rgb
      + texture2D(tSrc, vUv+vec2(h.x, -h.y)).rgb + texture2D(tSrc, vUv+vec2(-h.x, -h.y)).rgb)*2.0;
  gl_FragColor = vec4(s/12.0*uGain + texture2D(tAdd, vUv).rgb, 1.0);
}`;

// ---- 光芒: 明部を太陽の画面位置から放射状にぼかす（2パスで実質 N*N サンプル）
const FS_RAY = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uSunUV; uniform float uStep, uAspect, uFirst, uDecay; varying vec2 vUv;
#define RAY_N 8
void main(){
  vec2 d = (uSunUV-vUv)*uStep;
  vec3 acc = vec3(0.0); float wsum = 0.0; float w = 1.0;
  for(int i=0;i<RAY_N;i++){
    vec2 p = vUv+d*float(i);
    vec3 c = texture2D(tSrc, clamp(p, vec2(0.001), vec2(0.999))).rgb;
    if (uFirst > 0.5) {               // 1パス目だけ: 太陽の近くの明部に限る
      vec2 q = (p-uSunUV)*vec2(uAspect, 1.0);
      float f = clamp(1.0-length(q)/0.8, 0.0, 1.0);
      c /= 1.0+0.5*max(c.r, max(c.g, c.b));    // 空の明るさに左右されないよう光源を圧縮（最大2）
      c *= f*f*f;
    }
    acc += c*w; wsum += w; w *= uDecay;
  }
  gl_FragColor = vec4(acc/wsum, 1.0);
}`;

// ---- 合成
const VS_COMP = /* glsl */`
uniform mat4 uInvProj; uniform mat4 uCamWorld;
varying vec2 vUv; varying vec3 vRay;
void main(){
  vUv = position.xy*0.5+0.5;
  vec4 p = uInvProj*vec4(position.xy, 1.0, 1.0);
  vRay = (uCamWorld*vec4(p.xyz/p.w, 0.0)).xyz;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const FS_COMP = /* glsl */`
uniform sampler2D tScene, tBloom, tWide, tRays;
uniform float uExposure, uBloom, uGodrays, uMist, uSpeed, uFlash, uVignette, uSaturation, uTime, uAspect, uSunVis, uSunVis0, uSeed;
uniform vec2 uSunUV, uFocus;
uniform vec3 uBodyDir, uBodyCol, uFogCol, uFogSunCol;
varying vec2 vUv; varying vec3 vRay;

vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(max(c, vec3(1e-5)), vec3(1.0/2.4))-0.055, step(vec3(0.0031308), c)); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
// 光冠: 内側が青, 外側が赤の輪を角度(度)から作る
vec3 ring(float th, float r, float w){
  vec3 rr = vec3(r*1.16, r, r*0.86);
  vec3 x = (vec3(th)-rr)/w;
  return exp(-x*x);
}
void main(){
  vec2 uv = vUv;
  float jit = ign(gl_FragCoord.xy+uSeed);
  // --- 速度ブラー（中央=姫の顔は鮮明なまま, 周辺だけ流す）
  vec3 c;
  vec2 d = uv-uFocus;
  float rr = length(d*vec2(uAspect, 1.0));
  float amt = uSpeed*smoothstep(0.16, 0.78, rr)*0.13;
  if (amt > 0.0006) {
    vec3 acc = vec3(0.0);
    for(int i=0;i<8;i++){ float t = (float(i)+jit)/8.0; acc += texture2D(tScene, uv-d*amt*t).rgb; }
    c = acc/8.0;
  } else c = texture2D(tScene, uv).rgb;
  c = clamp(c, vec3(0.0), vec3(64.0));

  vec3 bloom = texture2D(tBloom, uv).rgb;
  vec3 wide = texture2D(tWide, uv).rgb;
  vec3 ray = normalize(vRay);
  float cs = dot(ray, uBodyDir);
  float bodyL = max(dot(uBodyCol, vec3(0.33)), 1e-3);
  vec3 bodyTint = uBodyCol/bodyL;

  // --- ブルーム
  c += bloom*uBloom*0.085;

  // --- 光芒
  if (uGodrays > 0.001) {
    vec3 rays = texture2D(tRays, uv).rgb;
    c += rays*mix(vec3(1.0), bodyTint, 0.5)*(uGodrays*uSunVis*0.6);
  }

  // --- 霧: 白いベール + 広いにじみ + 太陽まわりの虹色の光冠 + 対日点のグローリー + 水滴のきらめき
  if (uMist > 0.001) {
    vec3 veil = mix(uFogCol, uFogSunCol, pow(max(cs, 0.0), 4.0));
    float lum0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(c, veil, uMist*0.30);
    c += wide*uMist*0.55;
    float th = degrees(acos(clamp(cs, -1.0, 1.0)));
    float open = mix(0.35, 1.0, smoothstep(0.25, 1.1, lum0));        // 暗い前景(姫)の上では弱める
    vec3 cor = ring(th, 10.0, 1.9) + ring(th, 17.5, 2.8)*0.5 + ring(th, 26.0, 3.8)*0.2;
    vec3 chroma = cor-vec3(dot(cor, vec3(0.3333)));                 // 明るい背景でも色が出るよう色差でも掛ける
    c *= 1.0+chroma*(1.1*uMist*open*uSunVis0);
    c += cor*bodyTint*(bodyL*0.2*uMist*open*uSunVis0);
    c += vec3(1.0, 0.97, 0.9)*exp(-th*th/30.0)*(bodyL*0.2*uMist*open*uSunVis0);   // 中心の白いにじみ(オーレオール)
    float tha = degrees(acos(clamp(-cs, -1.0, 1.0)));               // 対日点のグローリー
    vec3 glo = ring(tha, 5.0, 1.2) + ring(tha, 9.5, 1.7)*0.55;
    vec3 gch = glo-vec3(dot(glo, vec3(0.3333)));
    float gk = uMist*open*smoothstep(0.15, -0.25, ray.y)*uSunVis0;
    c *= 1.0+gch*0.7*gk;
    c += glo*bodyTint*(bodyL*0.06*gk);
    // 細かい水滴の散乱: 太陽方向ほど強くまたたく粒
    vec2 g = gl_FragCoord.xy/11.0; vec2 gi = floor(g); vec2 gf = fract(g)-0.5;
    float hh = h21(gi);
    vec2 off = (vec2(h21(gi+7.1), h21(gi+3.7))-0.5)*0.6;
    float tw = max(sin(uTime*(3.0+5.0*hh)+hh*40.0), 0.0); tw = tw*tw*tw;
    float dot1 = smoothstep(0.16, 0.0, length(gf-off))*step(0.72, hh)*tw;
    c += bodyTint*dot1*uMist*(0.25+2.2*pow(max(cs, 0.0), 6.0))*bodyL*0.2;
  }

  // --- トーンマップ, 仕上げ
  c *= uExposure;
  c = aces(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  vec2 vq = (uv-0.5)*vec2(min(uAspect, 1.6)/1.333, 1.0);
  c *= 1.0-uVignette*smoothstep(0.34, 0.95, length(vq));
  c = mix(c, vec3(1.0), clamp(uFlash, 0.0, 1.0));
  c = toSRGB(clamp(c, 0.0, 1.0));
  c += (jit-0.5)/255.0*1.5;                                          // 空のバンディング防止ディザ
  gl_FragColor = vec4(c, 1.0);
}`;

export function createPost(G) {
  const r = G.renderer;
  const hasHF = r.extensions.has('EXT_color_buffer_half_float') || r.extensions.has('EXT_color_buffer_float');
  const FT = hasHF ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const maxS = r.capabilities.maxSamples || 4;
  const rtScene = new THREE.WebGLRenderTarget(4, 4, { type: FT, samples: Math.min(4, maxS), depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  rtScene.texture.name = 'p02.scene';
  const mkRT = () => new THREE.WebGLRenderTarget(2, 2, { type: FT, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  const LEVELS = 5;
  const rtD = [], rtU = [];
  for (let i = 0; i < LEVELS; i++) { rtD.push(mkRT()); rtU.push(mkRT()); }
  const rtRayA = mkRT(), rtRayB = mkRT();

  const params = {
    exposure: 1, bloom: 1, godrays: 0, mist: 0, speed: 0, flash: 0, vignette: 0.25, saturation: 1.05,
    // 追加の公開メンバ
    threshold: 1.0, knee: 0.45,     // ブルームの閾値（露出適用後の明るさ）
    focusX: 0.5, focusY: 0.5,       // 速度ブラーの中心（画面UV）
    sunVis: 0,                      // 読み取り専用: 太陽/月が画面に入っている度合い 0..1
  };

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mk = (fs, uniforms, vs = VS) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const mPre = mk(FS_PRE, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 }, uKnee: { value: 0.45 }, uExposure: { value: 1 } });
  const mDown = mk(FS_DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
  const mUp = mk(FS_UP, { tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } });
  const mRay = mk(FS_RAY, { tSrc: { value: null }, uSunUV: { value: new THREE.Vector2(0.5, 0.5) }, uStep: { value: 0.01 }, uAspect: { value: 1.33 }, uFirst: { value: 1 }, uDecay: { value: 0.95 } });
  const cu = {
    tScene: { value: rtScene.texture }, tBloom: { value: null }, tWide: { value: null }, tRays: { value: rtRayB.texture },
    uExposure: { value: 1 }, uBloom: { value: 1 }, uGodrays: { value: 0 }, uMist: { value: 0 }, uSpeed: { value: 0 }, uFlash: { value: 0 },
    uVignette: { value: 0.25 }, uSaturation: { value: 1.05 }, uTime: { value: 0 }, uAspect: { value: 1.33 }, uSunVis: { value: 0 }, uSunVis0: { value: 1 }, uSeed: { value: 0 },
    uSunUV: { value: new THREE.Vector2(0.5, 0.5) }, uFocus: { value: new THREE.Vector2(0.5, 0.5) },
    uBodyDir: { value: new THREE.Vector3(0, 1, 0) }, uBodyCol: { value: new THREE.Color(1, 1, 1) },
    uFogCol: atmo.u.uFogCol, uFogSunCol: atmo.u.uFogSunCol,
    uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
  };
  const mComp = mk(FS_COMP, cu, VS_COMP);
  const mesh = new THREE.Mesh(geo, mPre); mesh.frustumCulled = false;
  const fsScene = new THREE.Scene(); fsScene.add(mesh);
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (mat, target) => { mesh.material = mat; r.setRenderTarget(target); r.render(fsScene, fsCam); };

  let W = 4, H = 4;
  const _p = new THREE.Vector4(), _body = new THREE.Vector3(), _sunCol = new THREE.Color();
  let frame = 0;

  return {
    params, rtScene,
    setSize(w, h, pr) {
      W = Math.max(8, Math.round(w * pr)); H = Math.max(8, Math.round(h * pr));
      rtScene.setSize(W, H);
      let lw = W, lh = H;
      for (let i = 0; i < LEVELS; i++) {
        lw = Math.max(2, lw >> 1); lh = Math.max(2, lh >> 1);
        rtD[i].setSize(lw, lh); rtU[i].setSize(lw, lh);
      }
      rtRayA.setSize(rtD[1].width, rtD[1].height); rtRayB.setSize(rtD[1].width, rtD[1].height);
    },
    render(scene, camera) {
      frame++;
      // 1) シーン → HDR
      r.setRenderTarget(rtScene); r.render(scene, camera);
      const q = clamp(G.quality == null ? 1 : G.quality, 0.4, 1);
      const levels = params.bloom > 0.001 || params.mist > 0.001 || params.godrays > 0.001 ? (q < 0.55 ? 3 : q < 0.8 ? 4 : 5) : 0;

      // 太陽(沈んでいれば月)の画面位置
      const u = atmo.u;
      const sunUp = u.uSkySunDir.value.y > -0.06;
      _body.copy(sunUp ? u.uSkySunDir.value : u.uSkyMoonDir.value);
      const bodyK = sunUp ? clamp((_body.y + 0.06) / 0.1, 0, 1) : 0.45 * clamp((_body.y + 0.02) / 0.1, 0, 1);
      _sunCol.copy(u.uSunCol.value);
      if (_sunCol.r + _sunCol.g + _sunCol.b < 0.3) _sunCol.setRGB(0.5, 0.45, 0.5);    // 入れ替え中も色は保つ
      _p.set(camera.position.x + _body.x * 1000, camera.position.y + _body.y * 1000, camera.position.z + _body.z * 1000, 1)
        .applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      let vis = 0, sx = 0.5, sy = 0.5;
      if (_p.w > 1e-3) {
        sx = _p.x / _p.w * 0.5 + 0.5; sy = _p.y / _p.w * 0.5 + 0.5;
        const ox = Math.max(0, -sx, sx - 1), oy = Math.max(0, -sy, sy - 1);
        const out = Math.hypot(ox, oy);
        vis = (1 - clamp(out / 0.55, 0, 1)); vis = vis * vis * (3 - 2 * vis);
      }
      vis *= bodyK; params.sunVis = vis;

      if (levels > 0) {
        // 2) 明部抽出 (1/2)
        mPre.uniforms.tSrc.value = rtScene.texture; mPre.uniforms.uTexel.value.set(1 / W, 1 / H);
        mPre.uniforms.uThreshold.value = params.threshold; mPre.uniforms.uKnee.value = params.knee; mPre.uniforms.uExposure.value = params.exposure;
        pass(mPre, rtD[0]);
        // 3) 縮小の鎖
        for (let i = 1; i < levels; i++) {
          mDown.uniforms.tSrc.value = rtD[i - 1].texture; mDown.uniforms.uTexel.value.set(1 / rtD[i - 1].width, 1 / rtD[i - 1].height);
          pass(mDown, rtD[i]);
        }
        // 4) 拡大しながら足し戻す
        let src = rtD[levels - 1];
        for (let i = levels - 2; i >= 0; i--) {
          mUp.uniforms.tSrc.value = src.texture; mUp.uniforms.tAdd.value = rtD[i].texture;
          mUp.uniforms.uTexel.value.set(1 / src.width, 1 / src.height); mUp.uniforms.uGain.value = 1.0;
          pass(mUp, rtU[i]); src = rtU[i];
        }
        cu.tBloom.value = rtU[0].texture;
        cu.tWide.value = rtU[Math.min(2, levels - 2)].texture;
        // 5) 光芒 (1/4)
        if (params.godrays > 0.001 && vis > 0.002) {
          const ru = mRay.uniforms;
          ru.uSunUV.value.set(sx, sy); ru.uAspect.value = W / H;
          const N = 8, LEN = 1.0;
          ru.tSrc.value = rtD[1].texture; ru.uStep.value = LEN / (N * N); ru.uFirst.value = 1; ru.uDecay.value = 0.985; pass(mRay, rtRayA);
          ru.tSrc.value = rtRayA.texture; ru.uStep.value = LEN / N; ru.uFirst.value = 0; ru.uDecay.value = 0.9; pass(mRay, rtRayB);
        }
      }
      // 6) 合成 → 画面
      cu.uExposure.value = params.exposure; cu.uBloom.value = levels > 0 ? params.bloom : 0;
      cu.uGodrays.value = levels > 0 && vis > 0.002 ? params.godrays : 0;
      cu.uMist.value = levels > 0 ? clamp(params.mist, 0, 1) : 0; cu.uSpeed.value = clamp(params.speed, 0, 1); cu.uFlash.value = params.flash;
      cu.uVignette.value = params.vignette; cu.uSaturation.value = params.saturation; cu.uTime.value = u.uTime.value;
      cu.uAspect.value = W / H; cu.uSunVis.value = vis; cu.uSunVis0.value = clamp(bodyK, 0, 1); cu.uSeed.value = (frame % 64) * 1.37;
      cu.uSunUV.value.set(sx, sy); cu.uFocus.value.set(params.focusX, params.focusY);
      cu.uBodyDir.value.copy(_body); cu.uBodyCol.value.copy(_sunCol).multiplyScalar(clamp(bodyK, 0.0, 1));
      cu.uInvProj.value.copy(camera.projectionMatrixInverse); cu.uCamWorld.value.copy(camera.matrixWorld);
      pass(mComp, null);
    },
  };
}

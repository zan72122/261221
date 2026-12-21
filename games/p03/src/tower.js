// 塔：外壁はそのまま一枚の布。レンガは刺繍で、金の糸を引くと上からほどけてサテンになる
import * as THREE from '../lib/three.module.js';
import { Cloth, PileField, clothGrid, injectCloth } from './cloth.js';
import { GLSL_NOISE, clamp, smoothstep, lerp } from './util.js';
import { GLSL_LACE, organza, satin, velvet } from './fabric.js';
const { sin, cos, PI, min, max, pow, hypot, floor } = Math;
const TAU = PI * 2;

export const TW = { H: 9, ROWS: 24, NB: 18, SPR: 108, R0: 1.75, R1: 2.17, WAIST: 0.973, ROOF_Y: 11.3, ROOF_H: 3.2 };
export const wallR = (y) => TW.R0 + (TW.R1 - TW.R0) * pow(clamp(1 - y / TW.H, 0, 1), 1.7);
// ほどける前線の位置（行 S の小数部が行内の進み）→ 正面側の壁の点
export function frontPoint(S, out) {
  const row = min(TW.ROWS - 1, floor(S)), t = clamp(S - row, 0, 1);
  const f = row % 2 === 0 ? t : 1 - t;
  const a = (f - 0.5) * PI, y = TW.H * (1 - (row + 0.5) / TW.ROWS), r = wallR(y) + 0.02;
  out.set(r * sin(a), y, r * cos(a));
  return out;
}

const WALL_FRAG = /* glsl */`
uniform float uS, uTimeW, uLightAmt, uGlow;
uniform vec3 uColSatin, uColSatin2, uColVelvet, uColGold, uColLace, uBrick[4], uLampCol;
uniform vec4 uLamps[NL];
${GLSL_NOISE}
${GLSL_LACE}
float gBump = 0., gRough = .34, gVelvet = 0., gSatin = 1., gAlpha = 1., gMetal = 0.; vec3 gEmis = vec3(0.);
float sdArch(vec2 q, float w, float h){ q.x = abs(q.x); if (q.y < -h + w) return length(vec2(q.x, q.y + h - w)) - w; return max(q.x - w, q.y - h); }
vec3 wallColor(){
  const float ROWS = ${TW.ROWS}., SPR = ${TW.SPR}.;
  vec2 uv = vCuv;
  float vr = uv.y * ROWS, row = min(floor(vr), ROWS - 1.), by = vr - row;
  float a = (uv.x - .5) * 2.;
  float f = abs(a) < .5 ? a + .5 : (a > 0. ? 1.5 - a : -.5 - a);
  float even = 1. - mod(row, 2.);
  float fs = f * SPR, si = floor(fs), tx = fs - si;
  float tRow = (si + .5) / SPR; tRow = mix(1. - tRow, tRow, even);
  float e = uS - (row + tRow);
  float un = step(0., e);
  float ub = f * 9. + mix(5., 4.5, even), bj = floor(ub), bx = ub - bj;
  float h1 = hash21(vec2(bj, row)), h2 = hash21(vec2(bj + 31., row * 1.7 + 3.)), hs = hash21(vec2(si, row + 9.));
  float band = (row == 8. || row == 16.) ? 1. : 0.;
  float hem = step(ROWS - 1.5, row);
  // ---------- 窓 ----------
  float wy = vr * ${(TW.H / TW.ROWS).toFixed(4)};
  float wd = 1e3; vec2 wq = vec2(0.);
  { vec2 q;
    q = vec2((f - .5) * 6.0, wy - 1.32); float d = sdArch(q, .36, .62); if (d < wd) { wd = d; wq = q; }
    q = vec2((f - .23) * 6.1, wy - 3.05); d = sdArch(q, .34, .58); if (d < wd) { wd = d; wq = q; }
    q = vec2((f - .77) * 6.3, wy - 5.2); d = sdArch(q, .34, .58); if (d < wd) { wd = d; wq = q; }
    q = vec2((f - .45) * 6.5, wy - 7.25); d = sdArch(q, .34, .58); if (d < wd) { wd = d; wq = q; } }
  float inWin = smoothstep(.01, -.01, wd), inFrame = smoothstep(.115, .1, wd) * (1. - inWin);
  // ---------- 刺繍（ほどける前） ----------
  float bh = mix(.5, .34, band);
  float mort = max(smoothstep(bh - .08, bh - .03, abs(by - .5)), smoothstep(.46, .485, abs(bx - .5)) * (1. - band));
  mort *= 1. - hem * step(by, .5) * 0.;
  vec3 bc = uBrick[int(h1 * 3.999)] * (.88 + .24 * h2);
  bc = mix(bc, uColVelvet * 1.5, band);
  bc = mix(bc, uBrick[0] * .8, hem * .7);
  float thread = sqrt(max(0., 1. - (2. * tx - 1.) * (2. * tx - 1.)));
  float pad = smoothstep(bh, bh - .2, abs(by - .5)) * mix(smoothstep(.5, .36, abs(bx - .5)), 1., band);
  vec3 emb = bc * (.7 + .36 * thread) * (.92 + .16 * hs);
  emb *= .9 + .1 * smoothstep(bh - .02, bh - .1, abs(by - .5));
  float bandGold = band * smoothstep(.1, .06, abs(abs(fract(fs / 12.) - .5) * 2. * .5 + abs(by - .5) - .3));
  vec3 mortC = uColSatin2 * .55;
  float goldH = smoothstep(.04, .022, abs(abs(by - .5) - .5)) * step(fract(fs / 4.), .7);
  float goldV = smoothstep(.034, .018, abs(abs(bx - .5) - .5)) * step(fract(by * 3. + .15), .68) * (1. - band);
  float gold = max(max(goldH, goldV), bandGold);
  vec3 intact = mix(emb, mortC, mort);
  float hInt = (1. - mort) * (pad * .024 + thread * .006) + gold * .006;
  float rInt = mix(.78, .9, mort);
  // 窓（ほどける前）：鉛の桟のガラスに部屋の灯り、まわりは石のアーチ
  vec2 lq = vec2(wq.x + wq.y, wq.x - wq.y) * 3.4;
  float lead = smoothstep(.1, .05, min(abs(fract(lq.x) - .5), abs(fract(lq.y) - .5)));
  float pane = hash21(floor(lq) + 5.);
  vec3 glassC = vec3(.16, .09, .05) * (1. - lead);
  vec3 glassE = vec3(1.25, .62, .2) * (.45 + .7 * pane) * (1. - lead) * (.86 + .14 * sin(uTimeW * 2.3 + pane * 20.)) * smoothstep(0., -.12, wd);
  float vou = fract(atan(wq.x, -(wq.y + .26)) * 3.2 + .5);
  vec3 frameC = uBrick[0] * (1.05 - .14 * step(.5, hash11(floor(atan(wq.x, -(wq.y + .26)) * 3.2 + .5) + 2.))) * (.75 + .3 * thread);
  float hFrame = .03 * smoothstep(.115, .09, wd) * smoothstep(-.005, .02, wd) * (.75 + .25 * smoothstep(0., .12, abs(vou - .5)));
  intact = mix(intact, frameC, inFrame); hInt = mix(hInt, hFrame, inFrame); gold *= 1. - max(inFrame, inWin);
  intact = mix(intact, glassC, inWin); hInt *= 1. - inWin; rInt = mix(rInt, .25, inWin);
  vec3 eInt = glassE * inWin;
  // ---------- サテン（ほどけた後） ----------
  vec3 cf = clothFold(); float fold = cf.x, fex = cf.y;
  vec3 sat = mix(uColSatin, uColSatin2, smoothstep(.35, -1., fold) * min(1., fex * 1.6) * .9);
  sat *= 1. + .12 * smoothstep(0., 1., fold) * fex;
  // 痕跡：針あな・折りぐせ・うっすら残る目地
  float age = max(e, 0.);
  vec2 hq = vec2(tx - .5, (abs(by - .5) - (bh - .07)) * 6.6);
  float hole = smoothstep(.3, .12, length(hq)) * exp(-age * .9) * (1. - band * .5);
  float crease = smoothstep(.2, .0, abs(tx - .5)) * smoothstep(bh - .05, bh - .12, abs(by - .5)) * exp(-age * 4.);
  float ghost = (1. - smoothstep(.0, .08, abs(abs(by - .5) - .5))) + (1. - smoothstep(.0, .05, abs(abs(bx - .5) - .5))) * (1. - band);
  ghost = min(ghost, 1.) * (.25 + .75 * exp(-age * .35)) * (1. - .7 * smoothstep(1.2, 2., vLoose));
  vec3 un_c = sat * (1. - .5 * hole) * (1. - .06 * ghost);
  un_c = mix(un_c, sat * 1.15, crease * .5);
  float hUn = -hole * .004 - ghost * .0035 + crease * .003;
  float rUn = .33 + .25 * hole;
  float velv = band * smoothstep(.36, .3, abs(by - .5));
  float pip = band * smoothstep(.05, .03, abs(abs(by - .5) - .33));
  un_c = mix(un_c, uColVelvet, velv);
  float goldUn = pip;
  // レース（窓だったところ・裾）
  float wang = atan(wq.x, wq.y + .1), wrad = length(vec2(wq.x, (wq.y + .05) * .72));
  float lz = max(max(smoothstep(.03, .012, abs(fract(wrad * 9.) - .5) * .11), smoothstep(.2, .1, abs(fract(wang * 2.546) - .5)) * step(.12, wrad)),
                 smoothstep(.06, .03, abs(wrad - .1 * (1.6 + cos(wang * 6.)))));
  lz = max(lz, smoothstep(-.035, -.01, wd));
  vec2 fr = lacePattern(vec2(wang * 3.82 + .5, clamp(wd / .2, 0., 1.)));
  float frill = fr.x * step(0., wd) * step(wd, .2);
  vec3 lightC = vec3(2.0, 1.15, .62) * (.5 + .5 * smoothstep(0., -.3, wd)) * mix(.75, .22, smoothstep(1.1, 2., vLoose));
  vec3 winUn = mix(vec3(.55, .2, .3), uColLace, lz);
  un_c = mix(un_c, winUn, inWin); un_c = mix(un_c, uColLace * (.85 + .2 * fr.y), frill);
  vec3 eUn = lightC * (1. - lz * .85) * inWin + lightC * .12 * frill;
  rUn = mix(rUn, .85, max(inWin * lz, frill)); hUn += (lz * inWin + frill * fr.y) * .006;
  float notSat = max(max(velv, inWin), frill);
  // 裾のレース（穴は本当に抜く）
  vec2 hl = lacePattern(vec2(uv.x * 72., by));
  float hemLace = hem * un;
  un_c = mix(un_c, uColLace * (.82 + .25 * hl.y), hemLace);
  rUn = mix(rUn, .85, hemLace); notSat = max(notSat, hemLace);
  gAlpha = mix(1., hl.x, hemLace);
  // ---------- 前線のあたり ----------
  float lift = smoothstep(-.035, 0., e) * (1. - un);              // 抜ける直前の糸が浮く
  intact = mix(intact, uColGold * 1.6, lift * thread * .7 * (1. - mort));
  hInt += lift * thread * .012;
  float curl = (1. - smoothstep(0., .05, e)) * un;                   // 抜けたての縮れ糸
  float cx = abs(tx - .5 + .22 * sin(by * 38. + si) * curl);
  float curlT = smoothstep(.16, .05, cx) * curl * (1. - mort) * step(.3, hs);
  vec3 col = mix(intact, un_c, un);
  col = mix(col, bc * 1.1, curlT);
  gBump = mix(hInt, hUn, un) + curlT * .008;
  gRough = mix(rInt, rUn, un);
  float g = mix(gold, goldUn, un);
  col = mix(col, uColGold, g); gRough = mix(gRough, .3, g); gMetal = g;
  gSatin = un * (1. - notSat) * (1. - g); gVelvet = un * velv;
  gEmis = mix(eInt, eUn, un);
  gEmis += uColGold * (lift * thread * 1.2 + curlT * .3) * (1. - mort);
  // 前線の金のきらめき
  float spark = smoothstep(.06, 0., abs(e)) * step(.9, hash21(vec2(si, floor(by * 9.) + floor(uTimeW * 14.))));
  gEmis += vec3(3., 2.2, 1.) * spark;
  // 布ごしの街の灯り
  vec3 lampE = vec3(0.);
  for (int i = 0; i < NL; i++) { vec3 d = vWp - uLamps[i].xyz; lampE += uLampCol * uLamps[i].w * exp(-dot(d, d) * uGlow); }
  gEmis += lampE * mix(uColSatin, vec3(1.), .35) * 1.8 * smoothstep(.8, 1.6, vLoose);
  { // こまかいしわ（面の向きだけ変える）
    float fx = clamp(fex, 0., 1.) * smoothstep(.6, 1.3, vLoose);
    float fine = sin(vCuv.x * 6.2832 * 173. + sin(vCuv.y * 40.) * 2. + vnoise(vCuv * vec2(60., 30.)) * 6.) * .55
               + sin(vCuv.y * 6.2832 * 83. + vnoise(vCuv * vec2(90., 14.)) * 7.) * .4;
    gBump += fine * .016 * fx * (1. - gVelvet) + cf.z;
  }
  if (!gl_FrontFacing) { col = mix(uColSatin * 1.25, col, .15); gSatin = un; gVelvet = 0.; gMetal = 0.; gBump *= .3; gEmis *= .6; }
  return col;
}
`;

function makeWallMaterial(cloth, U) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.34, metalness: 0, side: THREE.DoubleSide, alphaToCoverage: true,
    sheen: 0.6, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xffd6e6), anisotropy: 0.55, envMapIntensity: 1.0,
  });
  m.defines = { NL: U.uLamps.value.length };
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + WALL_FRAG);
    injectCloth(sh, U);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = wallColor(); if (gAlpha < .5) discard;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = bumpN(normal, -vViewPosition, gBump);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEmis;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.sheenColor *= gSatin;
        material.sheenColor = mix(material.sheenColor, vec3(1., .72, 1.) * .9, gVelvet);
        { float nv = abs(dot(normal, normalize(vViewPosition))); material.diffuseColor *= mix(1., mix(1.3, .5, nv * nv), gVelvet); }
        #ifdef USE_ANISOTROPY
          material.anisotropy *= gSatin; material.alphaT = mix(pow2(material.roughness), 1., pow2(material.anisotropy));
        #endif`);
  };
  return m;
}

// 屋根：円すいに巻いた幅広リボン → ほどけて大きなリボン結びになる
function makeRoof(G, U) {
  const NS = 720, NW = 8;
  const g = new THREE.PlaneGeometry(1, 1, NS, NW);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.3, sheen: 0.6, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xffc0e0), side: THREE.DoubleSide, envMapIntensity: 1.1,
  });
  const RU = { uBow: { value: 0 }, uTimeR: G.uTime, uRibA: { value: new THREE.Color(0xd8409a) }, uRibB: { value: new THREE.Color(0xffa6cf) }, uRibGold: { value: new THREE.Color(0xffc04a) } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, RU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uBow, uTimeR; varying vec2 vRuv; varying float vM;
        const float TURNS = 7.;
        vec3 roofP(float s, float w){
          float hh = clamp(s + w * .56 / TURNS, 0., 1.);
          float a = s * TURNS * 6.2832;
          float r = 2.12 * pow(1. - hh, .86) * (1. + .16 * hh * (1. - hh)) + .02 + .035 * (1. - w * w);
          return vec3(r * sin(a), ${TW.ROOF_Y.toFixed(2)} + hh * ${TW.ROOF_H.toFixed(2)} - .04 * w, r * cos(a));
        }
        vec3 bowP(float s, float w){
          // 0-.18 たれ, .18-.5 左の輪, .5-.82 右の輪, .82-1 たれ
          vec3 p; float wd = .36;
          if (s < .18 || s > .82) {
            float q = s < .18 ? 1. - s / .18 : (s - .82) / .18; float sd = s < .18 ? -1. : 1.;
            float sway = sin(uTimeR * 1.3 + q * 3. + sd) * .12 * q;
            p = vec3(sd * (.12 + .55 * q + sway), -.1 - 2.5 * q, -.12 - .3 * q * q + .12 * sin(q * 5. + uTimeR));
            vec3 wdir = normalize(vec3(1., .22 * sd, .3 * sin(q * 4.)));
            p += wdir * w * wd * (.55 + .5 * q) ;
          } else {
            float sd = s < .5 ? -1. : 1.; float q = s < .5 ? (s - .18) / .32 : (s - .5) / .32;
            float sp = sin(q * 3.1416);
            p = vec3(sd * 1.55 * sp, .32 * sp + .12 * sin(q * 6.2832), -.1 - .42 * sin(q * 6.2832) - .15 * sp);
            p.y += sin(uTimeR * 1.7 + sd) * .04 * sp;
            p += vec3(0., 1., 0.) * w * wd * (.3 + 1.15 * sp);
          }
          return p;
        }
        vec3 ribP(float s, float w){
          vec3 a = roofP(s, w), b = bowP(s, w) * .82 + vec3(0., ${(TW.ROOF_Y + 0.9).toFixed(2)}, 0.);
          float m = smoothstep(0., 1., clamp(uBow * 2.4 - (1. - s) * 1.4, 0., 1.));
          vec3 p = mix(a, b, m);
          float sw = m * (1. - m) * 4.;
          float ang = sw * 2.6 * (1. - s * .5); float c = cos(ang), sn = sin(ang);
          p.xz = mat2(c, -sn, sn, c) * p.xz;
          p.xz *= 1. + sw * .45; p.y += sw * (1.2 + s * 1.5);
          return p;
        }`)
      .replace('#include <beginnormal_vertex>', `
        float rs = uv.x, rw = uv.y * 2. - 1.;
        vec3 rp = ribP(rs, rw);
        vec3 rdu = ribP(rs + .0015, rw) - rp, rdv = ribP(rs, rw + .03) - rp;
        vec3 objectNormal = normalize(cross(rdu, rdv));
        vRuv = uv; vM = clamp(uBow * 2.4 - (1. - rs) * 1.4, 0., 1.);`)
      .replace('#include <begin_vertex>', 'vec3 transformed = rp;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vRuv; varying float vM; uniform vec3 uRibA, uRibB, uRibGold; float rGold = 0.;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float w = abs(vRuv.y * 2. - 1.);
          vec3 c = mix(uRibB, uRibA, smoothstep(.0, .75, w));
          c *= .9 + .1 * sin(vRuv.x * 2600.);
          rGold = smoothstep(.8, .84, w) * smoothstep(.95, .91, w);
          c = mix(c, uRibGold, rGold);
          diffuseColor.rgb = c; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .28, rGold);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = rGold;');
  };
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false;
  return { mesh, U: RU };
}

export function createTower(G, env) {
  const group = new THREE.Group();
  const T = { group, S: 0 };
  const lamps = (env.lamps || []).slice(0, 12);
  while (lamps.length < 1) lamps.push({ x: 0, y: -50, z: 0 });
  const U = T.U = {
    uPos: { value: null }, uRow: { value: null }, uGrid: { value: new THREE.Vector2() }, uPleat: { value: new THREE.Vector4(26, 61, 139, 0.62) }, uPleat2: { value: new THREE.Vector2(34, 150) }, uHem: { value: 0.07 }, uTimeC: G.uTime,
    uS: { value: 0 }, uTimeW: G.uTime, uLightAmt: { value: 0 }, uGlow: { value: 0.9 },
    uColSatin: { value: new THREE.Color(0xff7fb0) }, uColSatin2: { value: new THREE.Color(0xb02c6c) }, uColVelvet: { value: new THREE.Color(0x7a2f86) },
    uColGold: { value: new THREE.Color(0xffc04a) }, uColLace: { value: new THREE.Color(0xfff2ee) },
    uBrick: { value: [new THREE.Color(0xf1e3cf), new THREE.Color(0xe6c7a4), new THREE.Color(0xdcb2ae), new THREE.Color(0xc6b8da)] },
    uLampCol: { value: new THREE.Color(1.0, 0.55, 0.2) },
    uLamps: { value: lamps.map(l => new THREE.Vector4(l.x, l.y, l.z, 0)) },
  };
  // ---------- 壁の布 ----------
  const NU = 112, NV = 64;
  const pileSatin = new PileField(30, 72);
  const lampSpheres = lamps.filter(l => l.low && hypot(l.x, l.z) < 9).map(l => [l.x, l.y - 0.05, l.z, 0.4]);
  const state = T.state = { cone: 0, ringT: 0 };
  const coreR = (y) => {
    if (y < TW.H) return wallR(y) - 0.05;
    const top = TW.H + TW.WAIST + 0.03;
    if (y > top) return 0;
    return state.cone * (0.1 + (top - y) * 1.82);
  };
  const cloth = T.cloth = new Cloth(NU, NV, {
    coreR, iterations: 4, vTerm: 7.5, spreadSpeed: 4.2, spheres: lampSpheres, writePile: pileSatin,
    twistTau: (v) => 0.004 + 0.009 * v,
  });
  cloth.spheres = lampSpheres;
  cloth.setWall((u, v, p) => { const a = TAU * (u - 0.5), y = TW.H * (1 - v), r = wallR(y); p[0] = r * sin(a); p[1] = y; p[2] = r * cos(a); });
  {
    const Lf = 0.315, sGround = 1.95 + TW.H;
    for (let j = 0; j < NV; j++) {
      cloth.rU[1][j] = cloth.rU[0][j] * 1.16; cloth.rV[1][j] = cloth.rV[0][j] * 1.09;
      const s = j * Lf; let r, k;
      if (s < 1.95) { r = 0.11 + (s / 1.95) * 1.8; k = 1.0 + 0.7 * (s / 1.95); }
      else if (s < sGround) { r = wallR(TW.H - (s - 1.95)); k = 1.7; }
      else { r = TW.R1 + 0.2 + (s - sGround) * 0.84; k = 1.7 - 0.25 * min(1, (s - sGround) / 8); }
      cloth.rU[2][j] = TAU * r * k / NU; cloth.rV[2][j] = Lf;
      cloth.rTarget[j] = s < sGround ? 0 : r;
    }
    cloth.updateRest();
  }
  cloth.ring.r = TW.R0; cloth.ring.y = TW.H;
  cloth.bumps = [[0, 2.3, 0.5], [2.1, 0.9, 0.36], [-2.0, 0.8, 0.36]];
  U.uPos.value = cloth.posTex; U.uRow.value = cloth.rowTex; U.uGrid.value.set(NU, NV);
  const wallMat = makeWallMaterial(cloth, U);
  const wall = new THREE.Mesh(clothGrid(NU, NV, 4, 4), wallMat); wall.frustumCulled = false;
  group.add(wall); T.wall = wall;

  // ---------- オーガンジー（東屋のとばり → 上にかさなるスカート） ----------
  const OU = 72, OV = 40;
  const org = T.org = new Cloth(OU, OV, {
    coreR: (y) => coreR(y), surfaceOffset: 0.07, iterations: 3, vTerm: 3.2, drag: 1.5, wind: 2.2, light: 0.5, spreadSpeed: 3.2, onTopOf: pileSatin, spheres: lampSpheres,
    twistTau: (v) => 0.007 + 0.02 * v,
  });
  const ORG_R = 1.66, ORG_Y = TW.ROOF_Y - 0.04, ORG_DROP = 0.62;
  org.setWall((u, v, p) => { const a = TAU * (u - 0.5); p[0] = ORG_R * sin(a); p[1] = ORG_Y - v * ORG_DROP; p[2] = ORG_R * cos(a); });
  {
    const Lf = 0.36, sGround = 1.95 + TW.H;
    for (let j = 0; j < OV; j++) {
      org.rU[1][j] = org.rU[0][j]; org.rV[1][j] = org.rV[0][j];
      const s = j * Lf; let r, k;
      if (s < 1.95) { r = 0.13 + (s / 1.95) * 1.85; k = 1.1 + 0.4 * (s / 1.95); }
      else if (s < sGround) { r = wallR(TW.H - (s - 1.95)) + 0.07; k = 1.5; }
      else { r = TW.R1 + 0.3 + (s - sGround) * 0.8; k = 1.5; }
      org.rU[2][j] = TAU * r * k / OU; org.rV[2][j] = Lf; org.rTarget[j] = s < sGround ? 0 : r;
    }
    org.loose.fill(0); org.free.fill(1); org.free[0] = 0; org.updateRest();
  }
  org.ring.r = ORG_R; org.ring.y = ORG_Y; org.active = true;
  org.bumps = cloth.bumps;
  const OUu = {
    uPos: { value: org.posTex }, uRow: { value: org.rowTex }, uGrid: { value: new THREE.Vector2(OU, OV) }, uPleat: { value: new THREE.Vector4(19, 47, 101, 0.8) }, uPleat2: { value: new THREE.Vector2(22, 96) }, uHem: { value: 0.12 }, uTimeC: G.uTime,
    uLamps: U.uLamps, uLampCol: U.uLampCol, uGlow: U.uGlow,
  };
  const orgMat = organza(0xffd9ec, {
    uTime: G.uTime, opacity: 0.16, weave: 2200, glint: 520,
    extend: (sh) => {
      injectCloth(sh, OUu);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n#define NL ${lamps.length}\nuniform vec4 uLamps[NL]; uniform vec3 uLampCol; uniform float uGlow;`)
        .replace('#include <normal_fragment_maps>', 'normal = bumpN(normal, -vViewPosition, clothFold().z);')
        .replace('float oA =', `
          // すそは波形に切る
          float sc = .93 + .07 * abs(sin(vCuv.x * 3.1416 * 36.));
          if (vCuv.y > sc) discard;
          float edge = smoothstep(sc - .035, sc - .01, vCuv.y);
          vec3 lampE = vec3(0.);
          for (int i = 0; i < NL; i++) { vec3 d = vWp - uLamps[i].xyz; lampE += uLampCol * uLamps[i].w * exp(-dot(d, d) * uGlow); }
          totalEmissiveRadiance += lampE * .5;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .86, .6), edge * .8);
          vec3 cf = clothFold();
          diffuseColor.rgb *= 1. - .25 * clamp(-cf.x, 0., 1.) * cf.y;
          float oA0 =`)
        .replace('diffuseColor.a = clamp(oA + glint, 0., .95);', `
          float oA = oA0 + edge * .6 + .12 * clamp(cf.y, 0., 1.);
          diffuseColor.a = clamp(oA + glint, 0., .96);`);
    },
  });
  const orgMesh = new THREE.Mesh(clothGrid(OU, OV, 4, 4), orgMat); orgMesh.frustumCulled = false; orgMesh.renderOrder = 5;
  group.add(orgMesh); T.orgMesh = orgMesh;

  // ---------- 東屋：床・柱・屋根 ----------
  const gold = new THREE.MeshStandardMaterial({ color: 0xffc04a, metalness: 1, roughness: 0.3, envMapIntensity: 1.3 });
  const deck = new THREE.Group(); group.add(deck); T.deck = deck;
  {
    const fl = new THREE.Mesh(new THREE.CylinderGeometry(TW.R0 + 0.06, TW.R0 + 0.02, 0.14, 72), velvet(0x9a3f92, { napScale: 6 }));
    fl.position.y = TW.H - 0.07; fl.receiveShadow = true; deck.add(fl);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(TW.R0 + 0.07, 0.05, 12, 96), gold); rim.rotation.x = PI / 2; rim.position.y = TW.H - 0.01; deck.add(rim);
    const rim2 = new THREE.Mesh(new THREE.TorusGeometry(TW.R0 + 0.05, 0.028, 10, 96), gold); rim2.rotation.x = PI / 2; rim2.position.y = TW.H - 0.13; deck.add(rim2);
  }
  const cols = new THREE.Group(); group.add(cols); T.cols = cols;
  {
    const cm = satin(0xfff0f4, { roughness: 0.35 });
    cm.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCp = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCp;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float st = smoothstep(.42, .5, abs(fract(atan(vCp.x, vCp.z) / 6.2832 * 2. + vCp.y * 1.35) - .5) * 2. * .5 + .25);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78, .12, .36), st);`);
    };
    for (const deg of [50, -50, 130, -130]) {
      const a = deg * PI / 180, c = new THREE.Group();
      const hgt = TW.ROOF_Y - TW.H;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, hgt, 20, 24), cm); pole.position.y = -hgt / 2;
      const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), gold); b1.position.y = -hgt + 0.06; b1.scale.y = 0.6;
      const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), gold); b2.position.y = -0.05; b2.scale.y = 0.6;
      c.add(pole, b1, b2); c.position.set(1.58 * sin(a), TW.ROOF_Y, 1.58 * cos(a)); cols.add(c);
    }
  }
  const roof = makeRoof(G, U); group.add(roof.mesh); T.roof = roof;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), gold); finial.position.y = TW.ROOF_Y + TW.ROOF_H + 0.08; group.add(finial); T.finial = finial;
  // 塔の足もとの段
  {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(TW.R1 + 0.22, TW.R1 + 0.34, 0.2, 72), new THREE.MeshStandardMaterial({ color: 0xcdb6b4, roughness: 0.85 }));
    st.position.y = 0.1; st.receiveShadow = true; group.add(st); T.step = st;
  }

  // ---------- 進行 ----------
  T.pile = pileSatin;
  const envSim = { pile: pileSatin, floor: env.floor || (() => 0), wind: 1 };
  T.released = false; T.relT = 0; T.bow = 0; T.spin = 0;
  T.setS = (S) => { T.S = S; U.uS.value = S; };
  T.release = () => { if (!T.released) { T.released = true; T.relT = 0; } };
  let acc = 0;
  T.update = (dt, t) => {
    const S = T.S;
    // ほどけた行は自由になって少したるむ
    let any = false;
    for (let j = 1; j < NV; j++) {
      const rowB = (j / (NV - 1)) * TW.ROWS;
      const un = S > rowB + 0.7 || (T.released && S >= TW.ROWS - 0.01);
      if (un) {
        cloth.free[j] = 1; any = true;
        let tgt = 1;
        if (T.released) { const tr = 0.5 + 2.6 * (j / (NV - 1)); if (T.relT > tr) tgt = 2; }
        const rate = tgt === 2 ? 0.42 : 0.9;
        if (cloth.loose[j] < tgt) cloth.loose[j] = min(tgt, cloth.loose[j] + dt * rate);
      }
    }
    cloth.active = any;
    if (T.released) {
      T.relT += dt; const rt = T.relT;
      // 上の輪が腰へ集まる／屋根がほどけてリボンになる／とばりが降りる
      const c = smoothstep(0.9, 3.2, rt); state.cone = smoothstep(1.2, 3.0, rt);
      cloth.ring.r = lerp(TW.R0, 0.105, c); cloth.ring.y = lerp(TW.H, TW.H + TW.WAIST + 0.01, c);
      cloth.spread = smoothstep(1.5, 4, rt);
      const oc = smoothstep(1.6, 4.2, rt);
      org.ring.r = lerp(ORG_R, 0.125, oc); org.ring.y = lerp(ORG_Y, TW.H + TW.WAIST + 0.035, oc);
      org.spread = smoothstep(3, 6, rt);
      for (let j = 1; j < OV; j++) { const tr = 2.0 + 3.0 * (j / (OV - 1)); if (rt > tr && org.loose[j] < 2) org.loose[j] = min(2, org.loose[j] + dt * 0.4); }
      T.bow = smoothstep(0.3, 4.6, rt);
      roof.U.uBow.value = T.bow;
      // リボン結びは腰のうしろへ降りる
      const down = smoothstep(3.4, 6.5, rt);
      roof.mesh.position.set(0, lerp(0, TW.H + TW.WAIST + 0.02 - (TW.ROOF_Y + 0.9), down), lerp(0, -0.4, down));
      const sc = lerp(1, 0.62, down); roof.mesh.scale.setScalar(1);
      roof.mesh.rotation.y = T.spin * down;
      const lift = smoothstep(0.2, 1.6, rt);
      cols.children.forEach((cl, i) => { cl.scale.y = max(0.001, 1 - smoothstep(0.3, 1.5, rt)); cl.position.y = TW.ROOF_Y + lift * 1.4; cl.visible = rt < 1.6; });
      finial.position.y = TW.ROOF_Y + TW.ROOF_H + 0.08 + lift * 3; finial.scale.setScalar(max(0.001, 1 - smoothstep(0.8, 2.2, rt)));
      deck.visible = rt < 3.4;
    }
    cloth.ring.rot = T.spin; org.ring.rot = T.spin;
    cloth.updateRest(); org.updateRest();
    // 一定の刻みで解く
    acc = min(acc + dt, 0.05);
    const h = 1 / 90;
    while (acc >= h) {
      pileSatin.begin();
      cloth.step(h, envSim); org.step(h, envSim);
      acc -= h;
    }
    cloth.upload(); org.upload();
  };
  T.setLamps = (amt) => { U.uLamps.value.forEach((v, i) => { v.w = amt; }); };
  return T;
}

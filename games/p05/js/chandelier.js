// A brass ring chandelier on a long chain.  A limb of the great tree comes up under it, lifts it and
// leaves it hanging askew with its chain gone slack.
import * as THREE from 'three';
import { U, GLSL_NOISE, bindShared } from './shared.js';
import { TAU, clamp } from './util.js';

const V3 = THREE.Vector3;

function merge(list) {
  const pos = [], nor = [], idx = [], ph = [], base = [];
  let off = 0;
  for (const it of list) {
    const g = it.g; if (it.m) g.applyMatrix4(it.m);
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); ph.push(it.ph ?? 0); const b = it.base ?? [0, 0, 0]; base.push(b[0], b[1], b[2]); }
    const ix = g.index ? g.index.array : null;
    if (ix) for (let i = 0; i < ix.length; i++) idx.push(ix[i] + off); else for (let i = 0; i < p.count; i++) idx.push(i + off);
    off += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('aPh', new THREE.Float32BufferAttribute(ph, 1)); out.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
  out.setIndex(idx);
  return out;
}
const TM = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(s, s, s));

export function buildChandelier(scene, o) {
  const R = o.R ?? 0.86, HUB = 0.95;
  const group = new THREE.Group();
  const hub0 = new V3(o.x, o.ringY + HUB, o.z);
  group.position.copy(hub0);
  const brass = new THREE.MeshStandardMaterial({ color: 0xa87a34, metalness: 1, roughness: 0.36 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2018, metalness: 0.9, roughness: 0.5 });
  const wax = new THREE.MeshStandardMaterial({ color: 0xf1e2c2, roughness: 0.6, emissive: 0x7a4514, emissiveIntensity: 0.4 });

  const bp = [], wp = [], fp = [];
  bp.push({ g: new THREE.TorusGeometry(R, 0.034, 8, 44), m: TM(0, -HUB, 0, Math.PI / 2) });
  bp.push({ g: new THREE.TorusGeometry(R * 0.52, 0.02, 6, 30), m: TM(0, -HUB + 0.4, 0, Math.PI / 2) });
  bp.push({ g: new THREE.SphereGeometry(0.075, 12, 8), m: TM(0, 0, 0) });
  bp.push({ g: new THREE.SphereGeometry(0.05, 10, 6), m: TM(0, -HUB + 0.4, 0) });
  bp.push({ g: new THREE.CylinderGeometry(0.012, 0.012, HUB - 0.4, 6), m: TM(0, -(HUB - 0.4) / 2, 0) });
  const NC = 12;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.26, c = Math.cos(a), s = Math.sin(a);
    const curve = new THREE.CatmullRomCurve3([new V3(0, -0.02, 0), new V3(c * R * 0.3, -0.36, s * R * 0.3), new V3(c * R * 0.52, -HUB + 0.4, s * R * 0.52), new V3(c * R * 0.86, -HUB + 0.2, s * R * 0.86), new V3(c * R, -HUB, s * R)]);
    bp.push({ g: new THREE.TubeGeometry(curve, 14, 0.011, 5, false) });
  }
  for (let i = 0; i < NC; i++) {
    const a = (i / NC) * TAU, c = Math.cos(a), s = Math.sin(a);
    const h = 0.1 + 0.07 * Math.abs(Math.sin(i * 2.7));
    bp.push({ g: new THREE.CylinderGeometry(0.058, 0.03, 0.036, 10), m: TM(c * R, -HUB + 0.05, s * R) });
    wp.push({ g: new THREE.CylinderGeometry(0.02, 0.022, h, 8), m: TM(c * R, -HUB + 0.068 + h / 2, s * R) });
    const fy = -HUB + 0.068 + h + 0.004;
    const fg = new THREE.SphereGeometry(0.014, 7, 6); fg.scale(1, 2.6, 1); fg.translate(0, 0.03, 0);
    fp.push({ g: fg, m: TM(c * R, fy, s * R), ph: i * 0.37 + (o.seed ?? 0), base: [c * R, fy, s * R] });
  }
  const mBrass = new THREE.Mesh(merge(bp), brass); mBrass.castShadow = true;
  const mWax = new THREE.Mesh(merge(wp), wax);
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(7.0, 3.4, 0.9) });
  flameMat.onBeforeCompile = (sh) => {
    bindShared(sh, ['uNoise3', 'uTime']);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPh; attribute vec3 aBase;\n' + GLSL_NOISE)
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 rel = position - aBase;
        float f1 = n3(vec3(uTime * 5.0 + aPh * 31.0, aPh * 7.0, 1.5)), f2 = n3(vec3(aPh * 13.0, uTime * 4.0 + aPh * 9.0, 4.5));
        rel.y *= 0.8 + 0.55 * f1;
        rel.xz += vec2(f2 - 0.5, f1 - 0.5) * rel.y * 0.5;
        vec3 transformed = aBase + rel;`);
  };
  const mFlame = new THREE.Mesh(merge(fp), flameMat);
  group.add(mBrass, mWax, mFlame);
  const light = new THREE.PointLight(0xffb062, o.intensity ?? 3.5, 12, 2);
  light.position.set(0, -HUB + 0.3, 0); group.add(light);
  scene.add(group);

  // chain
  const LINK = 0.085, L0 = o.topY - hub0.y, NL = Math.ceil(L0 / LINK) + 1;
  const chain = new THREE.InstancedMesh(new THREE.TorusGeometry(0.036, 0.0085, 5, 9), iron, NL);
  chain.frustumCulled = false; chain.castShadow = false; scene.add(chain);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new V3(), _tg = new V3(), _s = new V3(1.35, 1, 1), _up = new V3(0, 1, 0);

  const cdir = new V3(o.contact?.[0] ?? 0.3, 0, o.contact?.[1] ?? 0); const cl = cdir.length(); cdir.normalize();
  const axis = new V3(-cdir.z, 0, cdir.x);
  const ch = {
    group, light, contact: new V3(o.x + cdir.x * cl, o.ringY - 0.035, o.z + cdir.z * cl), lift: o.lift, k: 0, wob: 0, kPrev: 0,
    update(dt, t, k) {
      const dk = dt > 0 ? (k - ch.kPrev) / dt : 0; ch.kPrev = k; ch.k = k;
      ch.wob = Math.min(1, ch.wob * Math.exp(-dt * 0.5) + Math.abs(dk) * dt * 26);
      const th = o.tilt * k;
      const hubLift = Math.max(0, o.lift * k - (cl * Math.sin(th) + HUB * (1 - Math.cos(th))));
      const sw = 0.012 + 0.05 * ch.wob;
      group.position.set(hub0.x + Math.sin(t * 0.9 + o.x) * 0.01, hub0.y + hubLift, hub0.z);
      _q.setFromAxisAngle(axis, th);
      _q2.setFromEuler(new THREE.Euler(Math.sin(t * 1.31 + 1.0 + o.z) * sw, Math.sin(t * 0.23) * 0.2 * ch.wob, Math.sin(t * 1.07 + o.z * 0.3) * sw));
      group.quaternion.copy(_q2).multiply(_q);
      light.intensity = (o.intensity ?? 3.5) * (0.9 + 0.2 * Math.sin(t * 7.0 + o.z) * Math.sin(t * 11.3));
      // chain: straight while taut; once the hub is lifted the spare length hangs in a loop beside it
      const d = o.topY - group.position.y, slack = Math.max(0, L0 - d), down = d + slack / 2;
      const off = 0.09 * clamp(slack / 0.25, 0, 1);
      for (let i = 0; i < NL; i++) {
        const s = Math.min(L0, i * LINK);
        let x, y;
        if (s <= down) { y = o.topY - s; x = off * clamp((s - (down - 0.9)) / 0.9, 0, 1) * (s < down - 0.04 ? 1 : 0.5); }
        else { y = o.topY - down + (s - down); x = off * clamp(1 - (s - down) / 0.12, 0, 1) * 0.5; }
        const swing = Math.sin(t * 1.1 + y * 0.6) * 0.012 * (1 + 4 * ch.wob) * clamp((o.topY - y) / 2, 0, 1);
        _p.set(o.x + x + swing + (group.position.x - hub0.x) * (1 - (y - group.position.y) / Math.max(d, 0.01)), y, o.z + swing * 0.6);
        _q.setFromAxisAngle(_up, (i % 2) * Math.PI / 2 + 0.3);
        _q2.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)); _q.multiply(_q2);      // torus stands on edge, long axis vertical
        _m.compose(_p, _q, _s); chain.setMatrixAt(i, _m);
      }
      chain.instanceMatrix.needsUpdate = true;
    },
  };
  ch.update(0, 0, 0);
  return ch;
}

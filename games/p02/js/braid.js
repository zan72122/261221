// braid.js — 三つ編み（数万本の立体の毛）と、なぞった線がそのままコースになる仕組み
//
// createBraidStrand(G, { maxNodes=512, spacing=0.12, radius=0.15, period=radius*6, hairs=132, hairsMin=14, flyaways=1500, flyNear=0.55, seed, shadow=true })
//   -> { group, nodes, ups, count, grow, weave, start, params{...}, commit(dt, teleport), update(dt, camera), setWet(k), setGlow(k), stats(), dispose() }
//   nodes/ups（中心線と「広い面の向き」）を書いて count/grow/weave を決め、commit() → update() を毎コマ呼ぶ。
//
// createCourse(G, { radius=0.20, hairs=120, flyaways=1700 })
//   -> { group, strand, tune, state, radius, length, tailBegin, tailStart, tailLen, full, valley{pos,s}, strokeTip, ribbons, pins,
//        beginStroke(u,y), addStrokePoint(u,y), endStroke(), clear(immediate), pick(ro,rd), addRibbon(s),
//        sample(s,out)->{pos,tan,up,vel,sag,dip,top}, setLoad(s|null, weightN, vT), pluck(s, impulse), update(dt), onWrap, onBraided, stats() }
//   s は発進台の先端からの弧長(m)。pins = [{ s, pos, kind:'hook'|'branch'|'star'|'ribbon', id? }]（枝・星は anchors の id 付き）。
//   update(dt) はカメラを決めた後に呼ぶ（LOD をカメラ距離で決めるため）。
export { createBraidStrand } from './braid_strand.js';
export { createCourse } from './braid_course.js';

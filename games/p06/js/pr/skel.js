// Princess skeleton definition (pure data, shared by the offline bake tools and the runtime).
// World metres, bind pose: standing, arms in an A-pose (48 deg from vertical), feet parallel. +X = her left, +Z = forward.
// Every bone has identity rest rotation (bone axes = world axes at bind).
const A = 48 * Math.PI / 180;
export const ARM_DIR = [Math.sin(A), -Math.cos(A), 0];          // +X side
export const UPPER_LEN = 0.250, FORE_LEN = 0.225;
const S = [0.150, 1.338, -0.018];
const E = [S[0] + ARM_DIR[0] * UPPER_LEN, S[1] + ARM_DIR[1] * UPPER_LEN, S[2]];
const W = [E[0] + ARM_DIR[0] * FORE_LEN, E[1] + ARM_DIR[1] * FORE_LEN, E[2]];
export const J = {
  hips: [0, 0.940, 0], spine: [0, 1.045, 0.004], chest: [0, 1.210, -0.010], neck: [0, 1.335, -0.022], head: [0, 1.445, -0.008],
  clav: [0.035, 1.322, -0.012], shoulder: S, elbow: E, wrist: W,
  hip: [0.080, 0.895, 0.0], knee: [0.077, 0.495, 0.004], ankle: [0.075, 0.085, -0.014], ball: [0.075, 0.022, 0.100], toeTip: [0.075, 0.020, 0.160],
  tie: [0, 1.553, -0.103],                       // where the braid leaves the head
};
export const THIGH_LEN = Math.hypot(J.knee[0] - J.hip[0], J.knee[1] - J.hip[1], J.knee[2] - J.hip[2]);
export const SHIN_LEN = Math.hypot(J.ankle[0] - J.knee[0], J.ankle[1] - J.knee[1], J.ankle[2] - J.knee[2]);

// ---- hand layout in hand-local millimetres: u along the fingers, v towards the back of the hand, w towards the thumb ----
export const HAND_V = [Math.cos(A), Math.sin(A), 0];            // dorsal direction (+X side)
export const HAND_W = [0, 0, 1];                               // thumb side
const d2r = Math.PI / 180;
function chain(base, yawDeg, pitchDeg, lens, radii) {
  // direction in (u,v,w): yaw rotates u towards w, pitch towards -v (palm side)
  const cy = Math.cos(yawDeg * d2r), sy = Math.sin(yawDeg * d2r), cp = Math.cos(pitchDeg * d2r), sp = Math.sin(pitchDeg * d2r);
  const dir = [cy * cp, -sp, sy * cp];
  const joints = [base.slice()];
  let p = base.slice();
  for (const L of lens) { p = [p[0] + dir[0] * L, p[1] + dir[1] * L, p[2] + dir[2] * L]; joints.push(p); }
  return { joints, dir, radii, lens };
}
export const FINGERS = [
  // thumb: metacarpal + 2 phalanges
  chain([20, -5, 24], 44, 16, [34, 27, 22], [10.0, 8.2, 7.2, 5.6]),
  chain([78, 0, 24], 4.5, 0, [30, 21, 17], [7.4, 6.8, 6.1, 5.0]),      // index
  chain([81, 0.5, 8], 0.5, 0, [33, 24, 19], [7.6, 7.0, 6.3, 5.1]),     // middle
  chain([77, 0, -8], -4, 0, [31, 22, 18], [7.2, 6.6, 5.9, 4.9]),       // ring
  chain([69, -1, -22.5], -9.5, 0, [24, 17, 15], [6.4, 5.8, 5.2, 4.3]), // pinky
];
/** hand-local mm -> world metres for side sg (+1 = +X hand) */
export function handToWorld(p, sg = 1, out = [0, 0, 0]) {
  const u = p[0] * 0.001, v = p[1] * 0.001, w = p[2] * 0.001;
  out[0] = (W[0] + ARM_DIR[0] * u + HAND_V[0] * v + HAND_W[0] * w) * sg;
  out[1] = W[1] + ARM_DIR[1] * u + HAND_V[1] * v + HAND_W[1] * w;
  out[2] = W[2] + ARM_DIR[2] * u + HAND_V[2] * v + HAND_W[2] * w;
  return out;
}
export function handDirToWorld(d, sg = 1) {
  return [(ARM_DIR[0] * d[0] + HAND_V[0] * d[1] + HAND_W[0] * d[2]) * sg, ARM_DIR[1] * d[0] + HAND_V[1] * d[1] + HAND_W[1] * d[2], ARM_DIR[2] * d[0] + HAND_V[2] * d[1] + HAND_W[2] * d[2]];
}

// ---- bone table ----
export const BRAID_N = 10;
export const BRAID_SEG = 0.052;
const mir = (p) => [-p[0], p[1], p[2]];
const defs = [
  ['chest', 'spine', J.chest], ['neck', 'chest', J.neck], ['head', 'neck', J.head],
  ['hips', null, J.hips], ['spine', 'hips', J.spine],
];
for (const [sfx, f] of [['L', (p) => p], ['R', mir]]) {
  defs.push(['clav' + sfx, 'chest', f(J.clav)], ['upperArm' + sfx, 'clav' + sfx, f(J.shoulder)], ['foreArm' + sfx, 'upperArm' + sfx, f(J.elbow)], ['hand' + sfx, 'foreArm' + sfx, f(J.wrist)]);
}
for (const [sfx, f] of [['L', (p) => p], ['R', mir]]) {
  defs.push(['thigh' + sfx, 'hips', f(J.hip)], ['shin' + sfx, 'thigh' + sfx, f(J.knee)], ['foot' + sfx, 'shin' + sfx, f(J.ankle)], ['toe' + sfx, 'foot' + sfx, f(J.ball)]);
}
export const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'];
for (const [sfx, sg] of [['L', 1], ['R', -1]]) {
  FINGERS.forEach((fg, fi) => {
    for (let k = 0; k < 3; k++) defs.push([`${FINGER_NAMES[fi]}${k}${sfx}`, k === 0 ? 'hand' + sfx : `${FINGER_NAMES[fi]}${k - 1}${sfx}`, handToWorld(fg.joints[k], sg)]);
  });
}
for (let k = 0; k < BRAID_N; k++) defs.push(['braid' + k, null, [J.tie[0], J.tie[1] - k * BRAID_SEG, J.tie[2] - 0.03]]);
export const BONES = defs.map(([name, parent, pos]) => ({ name, parent, pos }));
export const BI = {}; BONES.forEach((b, i) => { BI[b.name] = i; });

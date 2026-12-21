// Parameters shared by the offline bake tools (node) and the runtime (browser).
// Head space: origin at the head centre, +X = her left (screen right when she faces us), +Y up, +Z forward. Metres.
export const DEG = Math.PI / 180;
export const EYE = {
  cx: 0.0372, cy: -0.018, cz: 0.0535,     // centre of the right-screen eye (mirror x for the other)
  rEye: 0.0250,                          // eyeball radius
  rLid: 0.0264,                          // outer radius of the closed lid shell
  // almond opening in eye-spherical angles (a: azimuth, + = temporal side; b: elevation), degrees
  aIn: -49, aOut: 48, bIn: -5.5, bOut: 3.5,
  hU: 31, eU: 0.60, skU: 0.35,
  hL: 16, eL: 0.78, skL: 0.40,
  irisR: 0.0102,
};
export function lidU(aDeg) { return (aDeg - EYE.aIn) / (EYE.aOut - EYE.aIn); }
export function lidUpper(u) { const q = Math.max(0, 4 * u * (1 - u)); return EYE.bIn + (EYE.bOut - EYE.bIn) * u + EYE.hU * Math.pow(q, EYE.eU) * (1 + EYE.skU * (0.5 - u)); }
export function lidLower(u) { const q = Math.max(0, 4 * u * (1 - u)); return EYE.bIn + (EYE.bOut - EYE.bIn) * u - EYE.hL * Math.pow(q, EYE.eL) * (1 - EYE.skL * (0.5 - u)); }
// GLSL twin of the lid curves (angles in radians)
export const GLSL_LID = /* glsl */`
const float LID_AIN = ${(EYE.aIn * DEG).toFixed(5)}; const float LID_AOUT = ${(EYE.aOut * DEG).toFixed(5)};
const float LID_BIN = ${(EYE.bIn * DEG).toFixed(5)}; const float LID_BOUT = ${(EYE.bOut * DEG).toFixed(5)};
const float R_EYE = ${EYE.rEye.toFixed(5)}; const float R_LID = ${EYE.rLid.toFixed(5)};
float lidUpperB(float u){ float q = max(4.0 * u * (1.0 - u), 0.0); return mix(LID_BIN, LID_BOUT, u) + ${(EYE.hU * DEG).toFixed(5)} * pow(q, ${EYE.eU.toFixed(3)}) * (1.0 + ${EYE.skU.toFixed(3)} * (0.5 - u)); }
float lidLowerB(float u){ float q = max(4.0 * u * (1.0 - u), 0.0); return mix(LID_BIN, LID_BOUT, u) - ${(EYE.hL * DEG).toFixed(5)} * pow(q, ${EYE.eL.toFixed(3)}) * (1.0 - ${EYE.skL.toFixed(3)} * (0.5 - u)); }
`;
// Skeleton bind pose (world metres). Character height ~1.62 m.
export const SK = {
  headCenter: [0, 1.505, 0.004],
  headPivot: [0, 1.445, -0.008],
  neck: [0, 1.335, -0.022],
};

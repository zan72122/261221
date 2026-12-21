// Shared stage layout (metres, Y up, floor at y=0, the princess dances around the origin,
// audience/camera is on +Z, the curved back wall (apse) is on -Z).
export const LAYOUT = {
  // apse: vertical cylinder wall, axis at (apseX, apseZ), inner radius apseR, from floor up to wallH, half-dome above
  apseX: 0, apseZ: -0.5, apseR: 5.2, wallH: 5.6,
  // angles measured from the -Z axis around Y, positive towards +X (screen right)
  apseHalfAngle: 100 * Math.PI / 180,
  columnAngles: [-75, -45, -15, 15, 45, 75].map((d) => d * Math.PI / 180),
  columnR: 0.27,
  // proscenium / side walls continue forward from the apse ends
  sideX: 5.6, frontZ: 4.2,
  // moon window: in the apse wall, left bay between columns at -75 and -45 deg
  windowAngle: -60 * Math.PI / 180, windowSillY: 1.7, windowHalfW: 0.62, windowRectH: 2.3, // rectangular part height; semicircular arch on top
  // king on his throne (dais top y = daisH). He faces the princess.
  kingAngle: 33 * Math.PI / 180, kingRadius: 3.9, daisH: 0.42,
  // secret display cabinet, screen left
  cabinetAngle: -38 * Math.PI / 180, cabinetRadius: 4.25,
  // region the draggable light may occupy
  orbMin: [-3.6, 0.22, 0.75], orbMax: [3.6, 2.9, 3.9],
};
export function polar(angle, radius, y = 0) {
  return [LAYOUT.apseX + Math.sin(angle) * radius, y, LAYOUT.apseZ - Math.cos(angle) * radius];
}

import { THREE, LAYOUT, surf } from './core.js';
export function createTree(G, group, clouds, tower) {
  const anchors = [[4, -1.5], [13, 2.5], [21, -3.0], [30, 3.5], [38, 0.5]].map(([u, y], id) => ({ id, u, y, pos: surf.point(u, y), radius: 1.8, kind: 'branch' }));
  return { anchors, shake() {}, update() {}, triangles: 0 };
}

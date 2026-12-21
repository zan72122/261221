// 場面の寸法（m）。世界座標: +Y 上、窓は z=0 の面にあり部屋の内側が +Z。
import { THREE } from './gl.js';

export const WIN = {
  C: new THREE.Vector3(0.12, 1.40, 0),   // 窓の中心
  R: 0.60,                                // ガラスの半径
  T: 0.012,                               // ガラスの厚み
  RH: 0.685,                              // 壁の穴の半径（枠の外側）
  GOBO: 0.66,                             // 光の型紙の半幅
};
export const ROOM = { CZ: 3.12, R: 3.00, H: 3.6 };
// 壁の内面の z（x における）
export const wallZ = (x) => ROOM.CZ - Math.sqrt(Math.max(0.01, ROOM.R * ROOM.R - x * x));
export const PRINCESS = { pos: new THREE.Vector3(-0.98, 0, 0.62), yaw: 0.50, seat: 0.40 };
// かけらが落ちる床の範囲（世界座標）
export const FLOOR_AREA = { x0: -0.30, x1: 0.66, z0: 0.30, z1: 0.70 };

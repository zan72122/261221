// 姫の生命感: 呼吸・まばたき・視線・頭のゆれ・表情（入力がなくても止まらない）
import { THREE } from '../gl.js';
import { RIG, setPose } from './rig.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export class Life {
  constructor(p) {
    this.p = p; this.t = 0;
    this.blinkT = 1.2; this.blinkPh = -1; this.doubleBlink = false;
    this.gaze = new THREE.Vector2(); this.gazeTarget = new THREE.Vector2(); this.sacT = 0; this.sacOff = new THREE.Vector2();
    this.look = new THREE.Vector3(0, 1.0, 1.0);    // 世界で見ている点
    this.lookW = 1;                                 // 頭も向ける割合
    this.head = { yaw: 0, pitch: 0, roll: 0 }; this.chest = { yaw: 0, pitch: 0, roll: 0 };
    this.headExtra = { yaw: 0, pitch: 0, roll: 0 }; this.chestTarget = { yaw: 0, pitch: 0, roll: 0 };
    this.mood = { smile: 0.25, oh: 0, brow: 0, lo: 0.1 };
    this.moodT = { smile: 0.25, oh: 0, brow: 0, lo: 0.1 };
    this._v = new THREE.Vector3(); this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion();
  }
  // 表情: 'calm' | 'happy' | 'surprise' | 'joy' | 'focus'
  feel(kind, hold = 1.6) {
    const M = { calm: [0.25, 0, 0, 0.1], happy: [0.75, 0, 0.25, 0.35], surprise: [0.0, 0.85, 0.9, 0], joy: [1.0, 0.25, 0.55, 0.5], focus: [0.15, 0, -0.25, 0.15] }[kind] || [0.25, 0, 0, 0.1];
    this.moodT = { smile: M[0], oh: M[1], brow: M[2], lo: M[3] }; this.moodHold = hold; this.moodKind = kind;
  }
  update(dt) {
    this.t += dt; const t = this.t;
    if (this.moodHold !== undefined) { this.moodHold -= dt; if (this.moodHold < 0) { this.moodHold = undefined; this.moodT = { smile: 0.28, oh: 0, brow: 0, lo: 0.12 }; } }
    for (const k of ['smile', 'oh', 'brow', 'lo']) this.mood[k] = damp(this.mood[k], this.moodT[k], k === 'oh' || k === 'brow' ? 7 : 4, dt);
    // 呼吸（4秒前後でゆらぐ）
    const br = 0.5 - 0.5 * Math.cos(t * 2 * Math.PI / 4.2 + Math.sin(t * 0.37) * 0.6);
    RIG.uBreath.value = br;
    // まばたき
    this.blinkT -= dt;
    if (this.blinkT <= 0 && this.blinkPh < 0) { this.blinkPh = 0; this.doubleBlink = Math.random() < 0.18; }
    let bl = 0;
    if (this.blinkPh >= 0) {
      this.blinkPh += dt;
      const close = 0.075, hold = 0.035, open = 0.13;
      const ph = this.blinkPh;
      bl = ph < close ? ph / close : ph < close + hold ? 1 : Math.max(0, 1 - (ph - close - hold) / open);
      bl = bl * bl * (3 - 2 * bl);
      if (ph > close + hold + open) { this.blinkPh = -1; this.blinkT = this.doubleBlink ? 0.12 : 2.2 + Math.random() * 3.2; this.doubleBlink = false; }
    }
    this.blink = bl;
    // 視線: 見る点 → 頭の座標での向き
    const root = this.p.root;
    root.updateMatrixWorld();
    this._m.copy(root.matrixWorld).invert();
    const lp = this._v.copy(this.look).applyMatrix4(this._m);   // 姫の座標（目の高さが原点）
    const yawT = Math.atan2(lp.x, Math.max(lp.z, 0.05)), pitchT = Math.atan2(lp.y, Math.hypot(lp.x, lp.z));
    // 細かい目の動き（サッカード）
    this.sacT -= dt;
    if (this.sacT < 0) { this.sacT = 0.6 + Math.random() * 1.6; this.sacOff.set((Math.random() - 0.5) * 0.07, (Math.random() - 0.5) * 0.04); }
    const hy = Math.max(-0.75, Math.min(0.75, yawT * 0.62 * this.lookW)) + this.headExtra.yaw;
    const hp = Math.max(-0.45, Math.min(0.40, pitchT * 0.55 * this.lookW)) + this.headExtra.pitch;
    this.head.yaw = damp(this.head.yaw, hy + Math.sin(t * 0.31) * 0.035, 2.6, dt);
    this.head.pitch = damp(this.head.pitch, hp + Math.sin(t * 0.23 + 1) * 0.025 - br * 0.012, 2.6, dt);
    this.head.roll = damp(this.head.roll, -this.head.yaw * 0.10 + Math.sin(t * 0.19 + 2) * 0.04 + this.headExtra.roll, 2.0, dt);
    for (const k of ['yaw', 'pitch', 'roll']) this.chest[k] = damp(this.chest[k], this.chestTarget[k] + (k === 'yaw' ? Math.sin(t * 0.17) * 0.012 : 0), 1.6, dt);
    setPose({ headYaw: this.head.yaw, headPitch: this.head.pitch, headRoll: this.head.roll, chestYaw: this.chest.yaw, chestPitch: this.chest.pitch + br * 0.006, chestRoll: this.chest.roll });
    // 頭を向けた分を引いて目を動かす
    const gy = Math.max(-0.42, Math.min(0.42, yawT - this.head.yaw - this.chest.yaw * 0.9)) + this.sacOff.x;
    const gp = Math.max(-0.30, Math.min(0.30, pitchT - this.head.pitch)) + this.sacOff.y;
    this.gaze.x = damp(this.gaze.x, gy, 22, dt); this.gaze.y = damp(this.gaze.y, gp, 22, dt);
    const dist = Math.max(lp.length(), 0.2);
    this.p.eyes.setGaze(this.gaze.x, this.gaze.y, Math.min(0.033 / dist, 0.06));
    // まぶたは視線の上下についていく
    const lidFollow = Math.max(-0.25, Math.min(0.35, -this.gaze.y * 0.9));
    const lb = 0.07 + Math.max(lidFollow, 0) * 0.5 + this.mood.lo * 0.08;   // ふだんから上まぶたを少し下ろす（やわらかい目もと）
    RIG.uBlink.value.set(Math.min(1, bl + lb * (1 - bl)), Math.min(1, bl + lb * (1 - bl)));
    RIG.uLidLo.value.set(this.mood.lo * 0.30 + Math.max(-lidFollow, 0) * 0.2, this.mood.lo * 0.30 + Math.max(-lidFollow, 0) * 0.2);
    RIG.uSmile.value = this.mood.smile; RIG.uOh.value = this.mood.oh; RIG.uBrow.value = this.mood.brow + Math.sin(t * 0.5) * 0.04;
  }
}

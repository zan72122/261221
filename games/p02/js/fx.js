// fx.js — 演出（仮実装: 何もしないAPIだけ）
import { THREE, G } from './core.js';

export function createFx(G) {
  const noop = () => {};
  return {
    update(dt) {},
    sparkles: { burst: noop, emit: noop },
    droplets: { setIntensity: noop, burst: noop, wet: 0 },
    lights: { count: 0, collected: 0, setHome: noop, collect: () => 0, setFollow: noop, holdAt: noop, release: noop, toStars: (ps, cb) => cb && cb() },
    stars: { list: [], add: noop },
    trails: { begin: noop, push: noop, end: noop },
  };
}

// Rings that spread and fade on water: the rover's wake, splashes, raindrops,
// and fish surfacing in the pond.
import { ring } from '../engine/geometry.js';
import { compose, mat4 } from '../engine/math.js';

const MAX = 360;

export class Ripples {
  constructor(renderer) {
    this.mesh = renderer.mesh(ring(0.8, 1, 24, [0.95, 0.98, 1, 0]), MAX);
    this.list = [];
    this.m = mat4();
  }

  get item() {
    return { mesh: this.mesh, shadow: false, transparent: true };
  }

  // size: final radius in metres; life in seconds; a: starting opacity
  spawn(x, y, z, size = 1.5, life = 1.2, a = 0.55) {
    if (this.list.length >= MAX) this.list.shift();
    this.list.push({ x, y, z, size, life, a, t: 0 });
  }

  update(dt) {
    const m = this.m;
    let n = 0;
    for (let i = 0; i < this.list.length; i++) {
      const r = this.list[i];
      r.t += dt;
      if (r.t >= r.life) continue;
      const k = r.t / r.life;
      const grow = 1 - (1 - k) * (1 - k);
      compose(m, r.x, r.y, r.z, 0, 0, 0, r.size * (0.12 + 0.88 * grow));
      this.mesh.set(n++, m, 1, 1, 1, r.a * (1 - k) * (1 - k));
    }
    this.list = this.list.filter((r) => r.t < r.life);
    this.mesh.upload(n);
  }
}

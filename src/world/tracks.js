// Tyre marks: dark rubber strips laid behind the rear wheels while skidding,
// braking hard, boosting away or landing a jump. They fade after a while.
import { box } from '../engine/geometry.js';
import { compose, mat4, scaleAxes } from '../engine/math.js';

const MAX = 280;
const LIFE = 10;

export class Tracks {
  constructor(renderer, surface = () => 0) {
    this.surface = surface;
    this.mesh = renderer.mesh(box(1, 0.01, 1, [0.11, 0.1, 0.09, 0]), MAX);
    this.marks = [];
    this.last = [null, null];
    this.m = mat4();
    this.burst = 0;
  }

  get item() {
    return { mesh: this.mesh, shadow: false, transparent: true };
  }

  // Lay rubber for a moment regardless of skidding (after a landing).
  stamp(seconds) {
    this.burst = Math.max(this.burst, seconds);
  }

  // contacts: rear tyre contact points; strength 0..1, 0 = not marking
  step(dt, contacts, strength, airborne) {
    this.burst = Math.max(0, this.burst - dt);
    const s = airborne ? 0 : Math.max(strength, this.burst > 0 ? 0.8 : 0);
    for (let w = 0; w < contacts.length; w++) {
      const [x, z] = contacts[w];
      const prev = this.last[w];
      const ground = this.surface(x, z);
      if (s <= 0 || ground > 0.1 || ground < -0.05) { this.last[w] = null; continue; }
      if (!prev) { this.last[w] = [x, z]; continue; }
      const dx = x - prev[0], dz = z - prev[1], len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      if (len > 3) { this.last[w] = [x, z]; continue; }
      if (this.marks.length >= MAX) this.marks.shift();
      this.marks.push({ x: (x + prev[0]) / 2, y: ground + 0.03, z: (z + prev[1]) / 2, yaw: Math.atan2(dx, dz), len: len + 0.08, age: 0, a: 0.3 + 0.35 * Math.min(1, s) });
      this.last[w] = [x, z];
    }
  }

  update(dt) {
    while (this.marks.length && this.marks[0].age > LIFE) this.marks.shift();
    const m = this.m;
    this.marks.forEach((k, i) => {
      k.age += dt;
      const fade = k.age < LIFE * 0.5 ? 1 : Math.max(0, 1 - (k.age - LIFE * 0.5) / (LIFE * 0.5));
      compose(m, k.x, k.y, k.z, k.yaw);
      scaleAxes(m, 0.26, 1, k.len);
      this.mesh.set(i, m, 1, 1, 1, k.a * fade);
    });
    this.mesh.upload(this.marks.length);
  }
}

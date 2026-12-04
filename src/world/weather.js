// Weather: wind lines that sweep across the island, and monsoon rain with
// streaks, splashes on land and water, and lightning.
import { Geo, box, MAT, withMat } from '../engine/geometry.js';
import { compose, mat4, scaleAxes, damp } from '../engine/math.js';

export const WIND = (() => { const x = 0.86, z = 0.5, l = Math.hypot(x, z); return [x / l, z / l]; })();

// A thin, gently curving ribbon one metre long along +x.
function ribbonGeo() {
  const g = new Geo();
  const N = 16, w = 0.03, col = withMat([1, 1, 1, 0.15], MAT.cloud);
  const at = (u) => [u - 0.5, Math.sin(u * Math.PI) * 0.18, Math.sin(u * Math.PI * 2) * 0.08];
  for (let i = 0; i < N; i++) {
    const a = at(i / N), b = at((i + 1) / N);
    g.quad([a[0], a[1] - w, a[2]], [b[0], b[1] - w, b[2]], [b[0], b[1] + w, b[2]], [a[0], a[1] + w, a[2]], col, [a[0], a[1], a[2] - 1]);
  }
  return g;
}

export class Weather {
  constructor(renderer, { lite = false } = {}) {
    this.maxDrops = lite ? 420 : 900;
    this.dropMesh = renderer.mesh(box(0.022, 0.9, 0.022, [0.8, 0.87, 0.96, 0.25]), this.maxDrops);
    this.lineMesh = renderer.mesh(ribbonGeo(), 24);
    this.drops = [];
    for (let i = 0; i < this.maxDrops; i++) this.drops.push({ x: 0, y: -1, z: 0, v: 14 + Math.random() * 5 });
    this.lines = [];
    this.target = 0;
    this.rain = 0;
    this.flash = 0;
    this.nextStrike = 4;
    this.flicker = 0;
    this.nextLine = 0;
    this.onDrop = null;    // (x, z) where a drop lands, for splashes
    this.onThunder = null; // (delaySeconds, power)
    this.m = mat4();
    this.tilt = mat4();
    // rain slants a little with the wind
    compose(this.tilt, 0, 0, 0, Math.atan2(WIND[0], WIND[1]), -0.19, 0);
  }

  get items() {
    return [
      { mesh: this.dropMesh, shadow: false, transparent: true },
      { mesh: this.lineMesh, shadow: false, transparent: true },
    ];
  }

  setRain(on) {
    this.target = on ? 1 : 0;
  }

  update(dt, focus, { night = 0 } = {}) {
    this.rain = damp(this.rain, this.target, 0.9, dt);
    if (this.target === 0 && this.rain < 0.004) this.rain = 0;
    const [fx, fz] = focus;
    const m = this.m;

    // rain
    const active = Math.round(this.maxDrops * this.rain);
    const drift = 3;
    let n = 0;
    for (let i = 0; i < active; i++) {
      const d = this.drops[i];
      d.y -= d.v * dt;
      d.x += WIND[0] * drift * dt;
      d.z += WIND[1] * drift * dt;
      if (d.y < 0 || Math.abs(d.x - fx) > 34 || Math.abs(d.z - fz) > 30) {
        const fresh = d.y < -0.5;
        if (!fresh && d.y < 0 && Math.random() < 0.3) this.onDrop?.(d.x, d.z);
        d.x = fx + (Math.random() - 0.5) * 64;
        d.z = fz + (Math.random() - 0.5) * 54;
        d.y = fresh ? 2 + Math.random() * 22 : 16 + Math.random() * 10;
      }
      m.set(this.tilt);
      m[12] = d.x; m[13] = d.y + 0.45; m[14] = d.z;
      this.dropMesh.set(n++, m, 1, 1, 1, 0.36 * Math.min(1, this.rain * 1.5));
    }
    for (let i = active; i < this.maxDrops && this.drops[i].y >= -0.5; i++) this.drops[i].y = -1;
    this.dropMesh.upload(n);

    // lightning in heavy rain
    this.flash = Math.max(0, this.flash - dt * 5);
    if (this.rain > 0.85) {
      this.nextStrike -= dt;
      if (this.nextStrike <= 0) {
        this.nextStrike = 7 + Math.random() * 12;
        const power = 0.6 + Math.random() * 0.4;
        this.flash = power;
        this.flicker = 0.12;
        this.onThunder?.(0.4 + Math.random() * 2, power);
      }
    }
    if (this.flicker > 0) {
      this.flicker -= dt;
      if (this.flicker <= 0) this.flash = Math.max(this.flash, 0.7);
    }

    // wind lines: a few at a time, drifting across the view
    this.nextLine -= dt;
    const want = night > 0.6 ? 4 : 9 + Math.round(this.rain * 6);
    if (this.nextLine <= 0 && this.lines.length < want) {
      this.nextLine = 0.25 + Math.random() * 0.6;
      const side = (Math.random() - 0.5) * 60, back = -22 - Math.random() * 10;
      this.lines.push({
        x: fx + WIND[0] * back - WIND[1] * side, y: 1.2 + Math.random() * 3.5, z: fz + WIND[1] * back + WIND[0] * side,
        len: 4 + Math.random() * 5, speed: 7 + Math.random() * 4 + this.rain * 4, age: 0, life: 3 + Math.random() * 2.5, phase: Math.random() * 6,
      });
    }
    const yaw = Math.atan2(-WIND[1], WIND[0]);
    let k = 0;
    for (const l of this.lines) {
      l.age += dt;
      l.x += WIND[0] * l.speed * dt;
      l.z += WIND[1] * l.speed * dt;
      const u = l.age / l.life;
      const alpha = Math.min(1, u * 4) * Math.min(1, (1 - u) * 3) * (night > 0.6 ? 0.18 : 0.45);
      compose(m, l.x, l.y + Math.sin(l.age * 2.2 + l.phase) * 0.25, l.z, yaw, 0, Math.sin(l.age * 1.6 + l.phase) * 0.25);
      scaleAxes(m, l.len, 1, 1);
      this.lineMesh.set(k++, m, 1, 1, 1, Math.max(0, alpha));
    }
    this.lines = this.lines.filter((l) => l.age < l.life);
    this.lineMesh.upload(k);
  }
}

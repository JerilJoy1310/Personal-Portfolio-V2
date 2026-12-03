// The name, spelled in blocks ("tokens") that the rover can knock around.
import { rbox, MAT } from '../engine/geometry.js';
import { compose, mat4, rng, hex } from '../engine/math.js';
import { layoutText } from './font.js';

const QUARTER = Math.PI / 2;

export class Tokens {
  // lines: [{ text, cell, size, z, colors: ['#hex', ...] }]
  constructor(renderer, lines, center = [0, 0]) {
    const rand = rng(11);
    this.rand = rand;
    this.items = [];
    for (const line of lines) {
      const { cells } = layoutText(line.text, line.cell);
      for (const [x, z] of cells) {
        const c = hex(line.colors[Math.floor(rand() * line.colors.length)]);
        const shade = 0.92 + rand() * 0.14;
        this.items.push({
          x: x + center[0], y: line.size / 2, z: z + line.z + center[1],
          vx: 0, vy: 0, vz: 0, yaw: 0, yawV: 0, tx: 0, txV: 0, tz: 0, tzV: 0,
          s: line.size, r: line.size * 0.6, m: line.size ** 3,
          col: [c[0] * shade, c[1] * shade, c[2] * shade],
          awake: false, rest: 0,
        });
      }
    }
    // chamfered like real wooden toy blocks, so the edges catch the light
    this.mesh = renderer.mesh(rbox(1, 1, 1, 0.12, [1, 1, 1, 0, MAT.paint]), this.items.length);
    this.onHit = null;
    this.m = mat4();
    this.hash = new Map();
    this.update();
  }

  // Blocks fall from the sky and settle into the name.
  drop() {
    const r = this.rand;
    for (const t of this.items) {
      t.y = 16 + r() * 22;
      t.vy = -r() * 4;
      t.vx = t.vz = 0;
      t.yaw = (r() - 0.5) * 2;
      t.yawV = (r() - 0.5) * 4;
      t.awake = true;
      t.rest = 0;
    }
  }

  #wake(t) {
    t.awake = true;
    t.rest = 0;
  }

  step(dt, rover, colliders, boundary) {
    const items = this.items;
    const G = -30;

    // Rover pushes blocks
    const rr = rover.r;
    const ry = rover.y || 0;
    for (const t of items) {
      if (t.y > ry + 1.6 + t.s / 2 || ry > t.y + t.s / 2) continue;
      const dx = t.x - rover.x, dz = t.z - rover.z;
      const min = rr + t.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 0.001;
      const nx = dx / d, nz = dz / d;
      t.x += nx * (min - d);
      t.z += nz * (min - d);
      const rel = (rover.vx - t.vx) * nx + (rover.vz - t.vz) * nz;
      if (rel > 0) {
        const k = 1.5 / (1 + t.m * 0.25);
        t.vx += nx * rel * k + rover.vx * 0.15;
        t.vz += nz * rel * k + rover.vz * 0.15;
        t.vy += Math.min(7, rel * 0.45) * (0.6 + this.rand() * 0.6);
        const side = rover.vx * nz - rover.vz * nx;
        t.yawV += side * 0.6 + (this.rand() - 0.5) * rel * 0.8;
        t.txV += (this.rand() - 0.5) * rel * 1.6;
        t.tzV += (this.rand() - 0.5) * rel * 1.6;
        rover.absorb(Math.min(0.04, 0.012 * t.m));
        if (rel > 1.5) this.onHit?.('block', rel);
      }
      this.#wake(t);
    }

    // Integrate
    for (const t of items) {
      if (!t.awake) continue;
      const half = t.s / 2;
      t.vy += G * dt;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.z += t.vz * dt;
      let grounded = false;
      if (t.y <= half) {
        t.y = half;
        if (t.vy < -3) {
          if (t.vy < -6) this.onHit?.('block', -t.vy * 0.6);
          t.vy = -t.vy * 0.3;
          t.txV += (this.rand() - 0.5) * 6;
          t.tzV += (this.rand() - 0.5) * 6;
        } else {
          t.vy = 0;
          grounded = true;
        }
      }
      if (grounded) {
        const f = Math.exp(-5 * dt);
        t.vx *= f;
        t.vz *= f;
      }
      t.yaw += t.yawV * dt;
      t.yawV *= Math.exp(-(grounded ? 4 : 0.6) * dt);
      t.txV += (-70 * t.tx - 7 * t.txV) * dt;
      t.tx += t.txV * dt;
      t.tzV += (-70 * t.tz - 7 * t.tzV) * dt;
      t.tz += t.tzV * dt;

      const speed = Math.hypot(t.vx, t.vz);
      if (grounded && speed < 0.8 && Math.abs(t.yawV) < 0.8) {
        const target = Math.round(t.yaw / QUARTER) * QUARTER;
        t.yaw += (target - t.yaw) * (1 - Math.exp(-7 * dt));
      }
      if (grounded && speed < 0.06 && Math.abs(t.yawV) < 0.06 && Math.abs(t.txV) < 0.05 && Math.abs(t.tzV) < 0.05) {
        t.rest += dt;
        if (t.rest > 0.5) {
          t.awake = false;
          t.vx = t.vz = t.vy = t.yawV = t.txV = t.tzV = 0;
          t.tx = t.tz = 0;
          t.yaw = Math.round(t.yaw / QUARTER) * QUARTER;
        }
      } else {
        t.rest = 0;
      }
    }

    // Block vs block (spatial hash, cell 1.2 m)
    const hash = this.hash;
    hash.clear();
    const cell = 1.2;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      const k = Math.floor(t.x / cell) * 92837111 ^ Math.floor(t.z / cell) * 689287499;
      let b = hash.get(k);
      if (!b) { b = []; hash.set(k, b); }
      b.push(i);
    }
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      if (!a.awake) continue;
      const cx = Math.floor(a.x / cell), cz = Math.floor(a.z / cell);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const b0 = hash.get((cx + ox) * 92837111 ^ (cz + oz) * 689287499);
          if (!b0) continue;
          for (const j of b0) {
            if (j === i) continue;
            const b = items[j];
            if (b.awake && j < i) continue;
            if (Math.abs(a.y - b.y) > (a.s + b.s) * 0.5) continue;
            const dx = b.x - a.x, dz = b.z - a.z;
            const min = (a.r + b.r) * 0.92;
            const d2 = dx * dx + dz * dz;
            if (d2 >= min * min) continue;
            const d = Math.sqrt(d2) || 0.001;
            const nx = dx / d, nz = dz / d;
            const overlap = min - d;
            const wa = b.m / (a.m + b.m), wb = a.m / (a.m + b.m);
            a.x -= nx * overlap * wa;
            a.z -= nz * overlap * wa;
            b.x += nx * overlap * wb;
            b.z += nz * overlap * wb;
            const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
            if (rel > 0) {
              const j2 = rel * 1.2;
              a.vx -= nx * j2 * wa;
              a.vz -= nz * j2 * wa;
              b.vx += nx * j2 * wb;
              b.vz += nz * j2 * wb;
              b.yawV += (this.rand() - 0.5) * rel;
            }
            if (rel > 0.3 || overlap > 0.05) this.#wake(b);
          }
        }
      }
    }

    // Obstacles and the island edge
    for (const t of items) {
      if (!t.awake) continue;
      const n = colliders.resolve(t, t.r * 0.8);
      if (n) {
        const vn = t.vx * n.x + t.vz * n.z;
        if (vn < 0) { t.vx -= 1.4 * vn * n.x; t.vz -= 1.4 * vn * n.z; }
      }
      const d = Math.hypot(t.x, t.z);
      if (d > boundary) {
        t.x *= boundary / d;
        t.z *= boundary / d;
        t.vx *= -0.3;
        t.vz *= -0.3;
      }
    }
  }

  update() {
    const m = this.m;
    this.items.forEach((t, i) => {
      compose(m, t.x, t.y, t.z, t.yaw, t.tx, t.tz, t.s);
      this.mesh.set(i, m, t.col[0], t.col[1], t.col[2], 0);
    });
    this.mesh.upload(this.items.length);
  }

  settled() {
    return this.items.every((t) => !t.awake);
  }
}

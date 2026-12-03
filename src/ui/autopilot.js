// "Let the agent drive": follows the road graph from stop to stop and pauses at each one.
import { clamp, wrapAngle } from '../engine/math.js';

export const DWELL = 6.5;

export class Autopilot {
  constructor(world) {
    this.world = world;
    this.active = false;
    this.queue = [];
  }

  start(rover) {
    const g = this.world.graph;
    let cur = g.nearest(rover.x, rover.z);
    const queue = [];
    for (const zone of this.world.tour) {
      const path = g.path(cur, zone.node);
      path.forEach((id, i) => {
        const n = g.nodes[id];
        const last = queue[queue.length - 1];
        if (last && Math.hypot(last.x - n.x, last.z - n.z) < 0.5) {
          if (i === path.length - 1) last.stop = zone;
          return;
        }
        queue.push({ x: n.x, z: n.z, stop: i === path.length - 1 ? zone : null });
      });
      cur = zone.node;
    }
    // Skip the first waypoint if we are basically on it.
    if (queue.length && Math.hypot(queue[0].x - rover.x, queue[0].z - rover.z) < 3 && !queue[0].stop) queue.shift();
    this.queue = queue;
    this.total = this.world.tour.length;
    this.active = queue.length > 0;
    this.wait = 0;
    this.stuck = 0;
    this.reverse = 0;
    this.current = null;
  }

  stop() {
    this.active = false;
    this.queue = [];
    this.current = null;
  }

  get stopsLeft() {
    return this.queue.filter((w) => w.stop).length;
  }

  controls(rover, dt) {
    if (!this.active) return null;
    // Drop waypoints we have reached or already driven past.
    while (this.queue.length) {
      const w = this.queue[0];
      if (w.stop) break;
      const next = this.queue[1];
      const reached = Math.hypot(w.x - rover.x, w.z - rover.z) < 4.5;
      let passed = false;
      if (next) {
        const sx = next.x - w.x, sz = next.z - w.z, sl = Math.hypot(sx, sz) || 1;
        const along = ((rover.x - w.x) * sx + (rover.z - w.z) * sz) / sl;
        const off = Math.abs((rover.x - w.x) * sz - (rover.z - w.z) * sx) / sl;
        passed = along > 0 && off < 4;
      }
      if (reached || passed) this.queue.shift();
      else break;
    }
    const w = this.queue[0];
    if (!w) { this.stop(); return null; }
    const dx = w.x - rover.x, dz = w.z - rover.z, d = Math.hypot(dx, dz);

    if (w.stop && (d < 2.6 || this.wait > 0)) {
      this.current = w.stop;
      this.wait += dt;
      if (this.wait > DWELL) {
        this.queue.shift();
        this.wait = 0;
        this.current = null;
        if (!this.queue.length) this.stop();
      }
      return { throttle: 0, steer: 0, brake: true, boost: false };
    }

    if (this.reverse > 0) {
      this.reverse -= dt;
      return { throttle: -0.9, steer: this.reverseSteer, brake: false, boost: false };
    }

    const desired = Math.atan2(dx, dz);
    const diff = wrapAngle(desired - rover.h);
    // Target behind us at low speed: back out and swing round, like leaving a parking spot.
    if (Math.abs(diff) > 2.0 && rover.speed < 3) {
      return { throttle: -0.75, steer: -Math.sign(diff), brake: false, boost: false, maxSpeed: 5 };
    }
    const steer = clamp(diff * 2.4, -1, 1);
    let throttle = clamp(1.1 - Math.abs(diff) / 2, 0.3, 1);

    // Sightseeing pace: slower into sharp corners and when nearing a stop.
    let maxSpeed = 10;
    const next = this.queue[1];
    if (next && !w.stop && d < 9) {
      const turn = Math.abs(wrapAngle(Math.atan2(next.x - w.x, next.z - w.z) - desired));
      maxSpeed = clamp(10 - turn * 4, 4.5, 10);
    }
    if (w.stop && d < 14) maxSpeed = Math.min(maxSpeed, 2.5 + d * 0.5);
    if (Math.abs(diff) > 1.2) maxSpeed = Math.min(maxSpeed, 4.5);

    if (Math.abs(rover.speed) < 0.7) this.stuck += dt;
    else this.stuck = 0;
    if (this.stuck > 1.4) {
      this.stuck = 0;
      this.reverse = 1;
      this.reverseSteer = -steer || 1;
    }
    return { throttle, steer, brake: rover.speed > maxSpeed + 1.5, boost: false, maxSpeed };
  }
}

// The driver's vehicle: a little "agent rover" with arcade physics.
import { Geo, box, cylinder, sphere, MAT } from '../engine/geometry.js';
import { compose, multiply, mat4, clamp, damp, hex, scaleAxes } from '../engine/math.js';
import { PALETTE } from './palette.js';

const WHEEL_R = 0.42;
const WHEELS = [
  [0.86, 0.82, true], [-0.86, 0.82, true],
  [0.86, -0.82, false], [-0.86, -0.82, false],
];

function bodyGeo() {
  const g = new Geo();
  const chalk = hex(PALETTE.kasavu), slate = hex(PALETTE.slateDark), mari = hex(PALETTE.marigold), ink = hex(PALETTE.ink);
  g.add(box(1.58, 0.2, 2.6, slate, { y: 0.42 }));
  g.add(box(1.5, 0.5, 2.5, chalk, { y: 0.64 }));
  g.add(box(1.54, 0.1, 2.54, mari, { y: 0.74 }));
  g.add(box(1.26, 0.66, 1.22, chalk, { y: 1.22, z: -0.24 }));
  g.add(box(1.06, 0.44, 0.05, hex('#123c45', 0.2), { y: 1.24, z: 0.38 }));
  g.add(box(1.12, 0.06, 0.94, hex(PALETTE.glass), { y: 1.58, z: -0.3 }));
  g.add(box(1.4, 0.18, 0.14, slate, { y: 0.44, z: 1.3 }));
  g.add(box(1.4, 0.18, 0.14, slate, { y: 0.44, z: -1.3 }));
  for (const sx of [1, -1]) {
    g.add(box(0.3, 0.14, 0.05, hex('#fff4dc', 1), { x: sx * 0.46, y: 0.68, z: 1.26 }));
    g.add(box(0.3, 0.12, 0.05, hex('#e5484d', 0.9), { x: sx * 0.48, y: 0.68, z: -1.26 }));
    g.add(box(0.12, 0.34, 0.6, ink, { x: sx * 0.78, y: 0.86, z: 0.62 }));
  }
  return g.material(MAT.paint);
}

function eyesGeo() {
  const g = new Geo();
  const white = hex('#ffffff', 1);
  g.add(box(0.17, 0.22, 0.04, white, { x: 0.22, z: 0 }));
  g.add(box(0.17, 0.22, 0.04, white, { x: -0.22, z: 0 }));
  return g;
}

function antennaGeo() {
  const g = new Geo();
  g.add(box(0.05, 0.78, 0.05, hex(PALETTE.slate), { y: 0.39 }));
  g.add(sphere(0.12, 1, hex(PALETTE.marigold, 0.55), { y: 0.82 }));
  return g;
}

function wheelGeo() {
  const tyre = hex('#2b2d38'), tread = hex('#3a3d4b'), hub = hex(PALETTE.chalk);
  const g = new Geo();
  const t = cylinder(WHEEL_R, WHEEL_R, 0.34, 12, tyre, { y: -0.17, sideFn: (i) => (i % 2 ? tyre : tread) });
  const h = cylinder(0.2, 0.2, 0.36, 8, hub, { y: -0.18 });
  g.place(t, 0, 0, 0, 0, 0, Math.PI / 2);
  g.place(h, 0, 0, 0, 0, 0, Math.PI / 2);
  return g;
}

export class Rover {
  constructor(renderer, spawn) {
    this.spawn = spawn;
    this.r = 1.25;
    this.body = renderer.mesh(bodyGeo());
    this.eyes = renderer.mesh(eyesGeo());
    this.antenna = renderer.mesh(antennaGeo());
    this.wheels = renderer.mesh(wheelGeo(), 4);
    this.model = mat4();
    this.eyesModel = mat4();
    this.antennaModel = mat4();
    this.tmp = mat4();
    this.local = mat4();
    this.reset();
  }

  reset() {
    this.x = this.spawn.x;
    this.z = this.spawn.z;
    this.h = this.spawn.heading;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.slip = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.pitch = 0;
    this.roll = 0;
    this.bob = 0;
    this.bobV = 0;
    this.spin = 0;
    this.wobble = 0;
    this.wobbleV = 0;
    this.blink = 0;
    this.nextBlink = 2;
    this.bump = 0;
  }

  get forward() {
    return [Math.sin(this.h), Math.cos(this.h)];
  }

  step(dt, ctl, colliders, boundary) {
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    const rx = Math.cos(this.h), rz = -Math.sin(this.h);
    let vf = this.vx * fx + this.vz * fz;
    let vr = this.vx * rx + this.vz * rz;
    const before = vf;

    const top = ctl.boost ? 21 : 13.5;
    if (ctl.throttle > 0) {
      vf += (vf < 0 ? 30 : ctl.boost ? 26 : 17) * ctl.throttle * dt;
    } else if (ctl.throttle < 0) {
      vf += (vf > 0.5 ? 32 : 13) * ctl.throttle * dt;
    } else {
      vf *= Math.exp(-1.3 * dt);
      if (Math.abs(vf) < 0.04) vf = 0;
    }
    const cap = Math.min(top, ctl.maxSpeed ?? Infinity);
    if (vf > cap) vf = Math.max(cap, vf - 24 * dt);
    if (vf < -6.5) vf = -6.5;
    if (ctl.brake) vf *= Math.exp(-2.2 * dt);

    this.steer = damp(this.steer, ctl.steer * 0.55, 10, dt);
    const turn = clamp(vf / 4.5, -1, 1);
    this.yawRate = this.steer * 3.2 * turn * (ctl.brake ? 1.35 : 1);
    this.h += this.yawRate * dt;

    const grip = ctl.brake ? 1.6 : 11;
    vr *= Math.exp(-grip * dt);

    const nfx = Math.sin(this.h), nfz = Math.cos(this.h);
    const nrx = Math.cos(this.h), nrz = -Math.sin(this.h);
    this.vx = nfx * vf + nrx * vr;
    this.vz = nfz * vf + nrz * vr;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Obstacles
    const n = colliders.resolve(this, this.r);
    if (n) this.#bounce(n.x, n.z);

    // Island edge: a soft invisible fence
    const d = Math.hypot(this.x, this.z);
    if (d > boundary) {
      const ux = this.x / d, uz = this.z / d;
      this.x = ux * boundary;
      this.z = uz * boundary;
      this.#bounce(-ux, -uz);
    }

    this.speed = this.vx * nfx + this.vz * nfz;
    this.slip = Math.abs(this.vx * nrx + this.vz * nrz);

    // Body language
    const accel = (this.speed - before) / Math.max(dt, 1e-4);
    this.pitch = damp(this.pitch, clamp(-accel * 0.006, -0.1, 0.1), 8, dt);
    this.roll = damp(this.roll, clamp(this.yawRate * this.speed * 0.012, -0.14, 0.14), 8, dt);
    this.bobV += (-90 * this.bob - 9 * this.bobV) * dt;
    this.bob += this.bobV * dt;
    this.wobbleV += (-70 * this.wobble - 4 * this.wobbleV - accel * 0.05) * dt;
    this.wobble += this.wobbleV * dt;
    this.spin += (this.speed * dt) / WHEEL_R;
    this.bump = Math.max(0, this.bump - dt);

    this.nextBlink -= dt;
    if (this.nextBlink < 0) { this.blink = 0.14; this.nextBlink = 2.5 + Math.random() * 3; }
    this.blink = Math.max(0, this.blink - dt);
  }

  #bounce(nx, nz) {
    const vn = this.vx * nx + this.vz * nz;
    if (vn < 0) {
      this.vx -= 1.25 * vn * nx;
      this.vz -= 1.25 * vn * nz;
      this.vx *= 0.82;
      this.vz *= 0.82;
      if (vn < -3) {
        this.bobV -= Math.min(3, -vn * 0.25);
        this.bump = 0.25;
      }
    }
  }

  // Nudge from blocks and other light things the rover pushes around.
  absorb(fraction) {
    this.vx *= 1 - fraction;
    this.vz *= 1 - fraction;
  }

  update() {
    const m = compose(this.model, this.x, this.bob * 0.6, this.z, this.h, this.pitch, this.roll);
    const blinkScale = this.blink > 0 ? 0.12 : 1;
    compose(this.local, 0, 1.25, 0.41);
    scaleAxes(this.local, 1, blinkScale, 1);
    multiply(this.eyesModel, m, this.local);
    compose(this.local, 0.44, 1.55, -0.62, 0, this.wobble * 0.5 - 0.08, this.roll * 1.5);
    multiply(this.antennaModel, m, this.local);
    for (let i = 0; i < 4; i++) {
      const [wx, wz, front] = WHEELS[i];
      compose(this.local, wx, WHEEL_R, wz, front ? this.steer * 0.9 : 0, this.spin);
      multiply(this.tmp, m, this.local);
      this.wheels.set(i, this.tmp);
    }
    this.wheels.upload(4);
  }

  items() {
    return [
      { mesh: this.body, model: this.model },
      { mesh: this.eyes, model: this.eyesModel, shadow: false },
      { mesh: this.antenna, model: this.antennaModel },
      { mesh: this.wheels },
    ];
  }
}

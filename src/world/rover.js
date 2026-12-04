// The driver's vehicle: a little "agent rover" with arcade physics, springy
// suspension and real air time off the playground ramp.
import { Geo, box, rbox, cylinder, sphere, MAT, withMat } from '../engine/geometry.js';
import { compose, multiply, mat4, clamp, damp, hex, scaleAxes } from '../engine/math.js';
import { PALETTE as P } from './palette.js';

const WHEEL_R = 0.43;
const GRAVITY = 18;
const STEP_UP = 0.45; // anything taller than this is a wall (the sides of a ramp)
const WHEELS = [
  [0.86, 0.84, true], [-0.86, 0.84, true],
  [0.86, -0.84, false], [-0.86, -0.84, false],
];

const paint = (c, e = 0) => withMat(hex(c, e), MAT.paint);

function bodyGeo() {
  const g = new Geo();
  const white = paint(P.kasavu), gold = paint(P.marigold), dark = paint(P.slateDark);
  const under = hex('#202329'), ink = hex(P.ink), glass = withMat(hex('#16323b'), MAT.glass);
  // chassis, tub and the kasavu-gold waistline
  g.add(rbox(1.34, 0.24, 2.46, 0.07, under, { y: 0.44 }));
  g.add(rbox(1.52, 0.46, 2.58, 0.13, white, { y: 0.76 }));
  g.add(rbox(1.556, 0.075, 2.616, 0.03, gold, { y: 0.84 }));
  g.add(rbox(1.08, 0.08, 0.78, 0.035, white, { y: 1.01, z: 0.84 }));
  // cabin and glass (the eyes sit on the windscreen)
  g.add(rbox(1.3, 0.6, 1.32, 0.12, white, { y: 1.28, z: -0.28 }));
  g.add(box(1.08, 0.34, 0.03, glass, { y: 1.32, z: 0.385 }));
  g.add(box(1.0, 0.3, 0.03, glass, { y: 1.32, z: -0.945 }));
  for (const sx of [1, -1]) {
    g.add(box(0.03, 0.3, 0.5, glass, { x: sx * 0.655, y: 1.32, z: 0.02 }));
    g.add(box(0.03, 0.3, 0.42, glass, { x: sx * 0.655, y: 1.32, z: -0.62 }));
  }
  // roof rack with a light bar that glows after dark
  g.add(rbox(1.04, 0.06, 1.0, 0.025, dark, { y: 1.61, z: -0.3 }));
  for (const sx of [1, -1]) g.add(box(0.06, 0.1, 1.0, dark, { x: sx * 0.5, y: 1.67, z: -0.3 }));
  g.add(box(0.96, 0.12, 0.16, dark, { y: 1.7, z: 0.12 }));
  for (let i = 0; i < 4; i++) g.add(box(0.17, 0.08, 0.04, withMat(hex('#ffe9b8', 0.8), MAT.lamp), { x: -0.33 + i * 0.22, y: 1.7, z: 0.205 }));
  // bumpers, grille and headlights
  g.add(rbox(1.62, 0.2, 0.24, 0.07, dark, { y: 0.46, z: 1.33 }));
  g.add(rbox(1.62, 0.2, 0.24, 0.07, dark, { y: 0.46, z: -1.33 }));
  g.add(box(0.56, 0.2, 0.03, ink, { y: 0.68, z: 1.295 }));
  for (let i = 0; i < 3; i++) g.add(box(0.5, 0.025, 0.035, hex(P.chalk), { y: 0.62 + i * 0.06, z: 1.3 }));
  for (const sx of [1, -1]) {
    g.add(box(0.28, 0.16, 0.04, withMat(hex('#fff4dc', 0.9), MAT.lamp), { x: sx * 0.5, y: 0.7, z: 1.3 }));
    for (const wz of [0.84, -0.84]) g.add(rbox(0.42, 0.12, 1.02, 0.05, dark, { x: sx * 0.84, y: 0.94, z: wz }));
    g.add(box(0.16, 0.1, 0.06, dark, { x: sx * 0.77, y: 1.16, z: 0.32 }));
    g.add(box(0.1, 0.035, 0.03, dark, { x: sx * 0.765, y: 0.98, z: -0.1 }));
  }
  // spare wheel on the tailgate
  g.place(cylinder(0.3, 0.3, 0.18, 12, hex('#2b2d38'), { y: -0.09 }), 0, 0.92, -1.38, 0, Math.PI / 2);
  g.place(cylinder(0.14, 0.14, 0.2, 8, gold, { y: -0.1 }), 0, 0.92, -1.38, 0, Math.PI / 2);
  return g;
}

// Tail lights live in their own mesh so they can flare when braking.
function tailGeo() {
  const g = new Geo();
  for (const sx of [1, -1]) g.add(box(0.3, 0.13, 0.04, hex('#e5484d'), { x: sx * 0.5, y: 0.7, z: -1.3 }));
  return g;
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
  g.add(box(0.05, 0.78, 0.05, hex(P.slate), { y: 0.39 }));
  g.add(sphere(0.12, 1, hex(P.marigold, 0.55), { y: 0.82 }));
  return g;
}

function wheelGeo() {
  const rubber = hex('#25272f'), tread = hex('#353843'), slot = hex('#2a2d35');
  const rim = paint('#e9e4d8'), cap = paint(P.marigold);
  const w = new Geo();
  w.add(cylinder(0.39, 0.39, 0.34, 14, rubber, { y: -0.17, sideFn: (i) => (i % 2 ? rubber : tread) }));
  for (let i = 0; i < 14; i++) {
    const a = ((i + 0.5) / 14) * Math.PI * 2;
    w.place(box(0.06, 0.3, 0.12, tread), Math.cos(a) * 0.405, 0, Math.sin(a) * 0.405, -a);
  }
  w.add(cylinder(0.25, 0.25, 0.355, 10, rim, { y: -0.1775 }));
  w.add(cylinder(0.09, 0.09, 0.39, 8, cap, { y: -0.195 }));
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    for (const y of [0.179, -0.179]) w.place(box(0.07, 0.012, 0.1, slot), Math.cos(a) * 0.16, y, Math.sin(a) * 0.16, -a);
  }
  const g = new Geo();
  g.place(w, 0, 0, 0, 0, 0, Math.PI / 2);
  return g;
}

export class Rover {
  constructor(renderer, spawn, ground = () => 0, { seaLevel = -Infinity } = {}) {
    this.spawn = spawn;
    this.ground = ground;
    this.seaLevel = seaLevel;
    this.r = 1.25;
    this.body = renderer.mesh(bodyGeo());
    this.tail = renderer.mesh(tailGeo(), 1);
    this.eyes = renderer.mesh(eyesGeo());
    this.antenna = renderer.mesh(antennaGeo());
    this.wheels = renderer.mesh(wheelGeo(), 4);
    this.model = mat4();
    this.eyesModel = mat4();
    this.antennaModel = mat4();
    this.tmp = mat4();
    this.local = mat4();
    this.onLand = null;
    this.onBump = null;
    this.reset();
  }

  reset() {
    this.x = this.spawn.x;
    this.z = this.spawn.z;
    this.h = this.spawn.heading;
    this.y = this.ground(this.x, this.z);
    this.groundY = this.y;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.air = false;
    this.airTime = 0;
    this.slope = 0;
    this.speed = 0;
    this.slip = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.pitch = 0;
    this.roll = 0;
    this.bob = 0;
    this.bobV = 0;
    this.droop = 0;
    this.spin = 0;
    this.wobble = 0;
    this.wobbleV = 0;
    this.blink = 0;
    this.nextBlink = 2;
    this.bump = 0;
    this.braking = false;
    this.boosting = false;
    this.depth = 0;
  }

  get forward() {
    return [Math.sin(this.h), Math.cos(this.h)];
  }

  step(dt, ctl, colliders, boundary) {
    const ground = this.ground;
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    const rx = Math.cos(this.h), rz = -Math.sin(this.h);
    let vf = this.vx * fx + this.vz * fz;
    let vr = this.vx * rx + this.vz * rz;
    const before = vf;
    const grounded = !this.air;

    const top = ctl.boost ? 21 : 13.5;
    if (grounded) {
      // wading slows the rover down, more the deeper it goes
      const cap = Math.min(top * (1 - Math.min(0.6, this.depth * 1.1)), ctl.maxSpeed ?? Infinity);
      if (ctl.throttle > 0) {
        // never accelerate past the cap (boost pulls harder than the cap bleeds off)
        if (vf < cap) vf = Math.min(cap, vf + (vf < 0 ? 30 : ctl.boost ? 26 : 17) * ctl.throttle * dt);
      } else if (ctl.throttle < 0) {
        vf += (vf > 0.5 ? 32 : 13) * ctl.throttle * dt;
      } else {
        vf *= Math.exp(-1.3 * dt);
        if (Math.abs(vf) < 0.04) vf = 0;
      }
      if (vf > cap) vf = Math.max(cap, vf - 24 * dt);
      if (vf < -6.5) vf = -6.5;
      if (ctl.brake) vf *= Math.exp(-2.2 * dt);
      if (this.depth > 0.02) vf *= Math.exp(-this.depth * 1.6 * dt);
      vf -= GRAVITY * this.slope * 0.6 * dt; // hills pull you back
    } else {
      vf *= Math.exp(-0.05 * dt);
    }
    this.braking = !!ctl.brake || (ctl.throttle < 0 && vf > 0.5);
    this.boosting = !!ctl.boost && ctl.throttle > 0 && grounded;

    this.steer = damp(this.steer, ctl.steer * 0.55, 10, dt);
    const turn = clamp(vf / 4.5, -1, 1);
    this.yawRate = this.steer * 3.2 * turn * (ctl.brake ? 1.35 : 1) * (grounded ? 1 : 0.35);
    this.h += this.yawRate * dt;

    // tyres only grip when they touch the ground
    vr *= Math.exp(-(grounded ? (ctl.brake ? 1.6 : 11) : 0.2) * dt);

    const nfx = Math.sin(this.h), nfz = Math.cos(this.h);
    const nrx = Math.cos(this.h), nrz = -Math.sin(this.h);
    this.vx = nfx * vf + nrx * vr;
    this.vz = nfz * vf + nrz * vr;
    const px = this.x, pz = this.z;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // A ramp's side is a wall unless the rover is already up at that height.
    if (ground(this.x, this.z) > this.y + STEP_UP) {
      if (ground(px, this.z) <= this.y + STEP_UP) { this.x = px; this.#bounce(-Math.sign(this.vx), 0); }
      else if (ground(this.x, pz) <= this.y + STEP_UP) { this.z = pz; this.#bounce(0, -Math.sign(this.vz)); }
      else { this.x = px; this.z = pz; this.#bounce(-fx, -fz); }
    }

    // Obstacles (clear them when flying high enough)
    if (this.y < 2.2) {
      const n = colliders.resolve(this, this.r);
      if (n) this.#bounce(n.x, n.z);
    }

    // Island edge: a soft invisible fence
    const d = Math.hypot(this.x, this.z);
    if (d > boundary) {
      const ux = this.x / d, uz = this.z / d;
      this.x = ux * boundary;
      this.z = uz * boundary;
      this.#bounce(-ux, -uz);
    }

    // Vertical: gravity, ground contact, take-off where the ground falls away.
    const gh = ground(this.x, this.z);
    const groundVy = (gh - this.groundY) / Math.max(dt, 1e-4);
    this.groundY = gh;
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y <= gh) {
      const impact = groundVy - this.vy;
      if (this.air && this.airTime > 0.15 && impact > 2.5) {
        this.bobV -= Math.min(5, impact * 0.4);
        this.onLand?.(impact, this.airTime);
      }
      this.y = gh;
      this.vy = clamp(groundVy, -2, 8);
      this.air = false;
      this.airTime = 0;
    } else if (this.y > gh + 0.04) {
      this.air = true;
      this.airTime += dt;
    }

    this.depth = Math.max(0, this.seaLevel - this.y);
    this.speed = this.vx * nfx + this.vz * nfz;
    this.slip = grounded ? Math.abs(this.vx * nrx + this.vz * nrz) : 0;

    // Body language: the body follows the ground, squats, leans and noses down in the air.
    const accel = grounded ? (this.speed - before) / Math.max(dt, 1e-4) : 0;
    let wantPitch, wantRoll;
    if (!this.air) {
      const gF = ground(this.x + nfx, this.z + nfz), gB = ground(this.x - nfx, this.z - nfz);
      const gR = ground(this.x + nrx * 0.8, this.z + nrz * 0.8), gL = ground(this.x - nrx * 0.8, this.z - nrz * 0.8);
      this.slope = (gF - gB) / 2;
      wantPitch = -Math.atan(this.slope) + clamp(-accel * 0.006, -0.1, 0.1);
      wantRoll = Math.atan((gR - gL) / 1.6) + clamp(this.yawRate * this.speed * 0.012, -0.14, 0.14);
    } else {
      this.slope = 0;
      wantPitch = clamp(-Math.atan2(this.vy, Math.max(5, Math.abs(this.speed))) * 0.7, -0.45, 0.55);
      wantRoll = this.roll * 0.98;
    }
    this.pitch = damp(this.pitch, wantPitch, this.air ? 3 : 10, dt);
    this.roll = damp(this.roll, wantRoll, 8, dt);
    this.droop = damp(this.droop, this.air ? 0.13 : 0, this.air ? 6 : 20, dt);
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
        this.onBump?.(-vn);
      }
    }
  }

  // Nudge from blocks and other light things the rover pushes around.
  absorb(fraction) {
    this.vx *= 1 - fraction;
    this.vz *= 1 - fraction;
  }

  // World positions of the rear tyres' contact patches (for tyre marks and dust).
  rearContacts() {
    const ch = Math.cos(this.h), sh = Math.sin(this.h);
    return [0.86, -0.86].map((lx) => [this.x + ch * lx + sh * -0.84, this.z - sh * lx + ch * -0.84]);
  }

  update() {
    const m = compose(this.model, this.x, this.y + this.bob * 0.6, this.z, this.h, this.pitch, this.roll);
    const blinkScale = this.blink > 0 ? 0.12 : 1;
    compose(this.local, 0, 1.27, 0.41);
    scaleAxes(this.local, 1, blinkScale, 1);
    multiply(this.eyesModel, m, this.local);
    compose(this.local, 0.44, 1.57, -0.62, 0, this.wobble * 0.5 - 0.08, this.roll * 1.5);
    multiply(this.antennaModel, m, this.local);
    const wheelY = WHEEL_R - this.bob * 0.6 - this.droop;
    for (let i = 0; i < 4; i++) {
      const [wx, wz, front] = WHEELS[i];
      compose(this.local, wx, wheelY, wz, front ? this.steer * 0.9 : 0, this.spin);
      multiply(this.tmp, m, this.local);
      this.wheels.set(i, this.tmp);
    }
    this.wheels.upload(4);
    this.tail.set(0, m, 1, 1, 1, this.braking ? 1 : 0.35);
    this.tail.upload(1);
  }

  items() {
    return [
      { mesh: this.body, model: this.model },
      { mesh: this.tail, shadow: false },
      { mesh: this.eyes, model: this.eyesModel, shadow: false },
      { mesh: this.antenna, model: this.antennaModel },
      { mesh: this.wheels },
    ];
  }
}

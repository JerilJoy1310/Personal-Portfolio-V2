// Things to knock over: ten bowling pins, a cone slalom and a giant bowling ball.
// Upright props wobble back below their tipping angle and fall past it,
// knocking each other over like dominoes. Pins re-rack themselves.
import { Geo, lathe, box, sphere, cylinder, MAT, withMat } from '../engine/geometry.js';
import { compose, multiply, mat4, hex, axisRotation } from '../engine/math.js';
import { PALETTE as P } from './palette.js';

const G = 22;
const HALF_PI = Math.PI / 2;
const LANE = { x0: -40.6, x1: -21.5, hw: 1.5, top: 0.06 };

function pinGeo() {
  const s = 1.25;
  const prof = [[0, 0], [0.17, 0], [0.22, 0.12], [0.28, 0.42], [0.26, 0.62], [0.16, 0.86], [0.11, 0.98], [0.13, 1.08], [0.16, 1.2], [0.13, 1.32], [0, 1.38]]
    .map(([r, h]) => [r * s, h * s]);
  const white = withMat(hex(P.kasavu), MAT.paint), red = withMat(hex('#c8202b'), MAT.paint);
  return lathe(prof, 14, (k) => (k === 5 || k === 6 ? red : white));
}

function coneGeo() {
  const g = new Geo();
  g.add(box(0.72, 0.07, 0.72, hex('#2b2d33'), { y: 0.035 }));
  const orange = withMat(hex('#f2642a'), MAT.paint), white = withMat(hex('#f6f1e6'), MAT.paint);
  g.add(lathe([[0.31, 0.07], [0.24, 0.32], [0.19, 0.46], [0.13, 0.66], [0.05, 0.92], [0, 0.95]], 14, (k) => (k === 1 || k === 3 ? white : orange)));
  return g;
}

function ballGeo(r) {
  const g = new Geo();
  g.add(sphere(r, 2, withMat(hex('#174650'), MAT.paint)));
  const hole = hex('#081a1f');
  for (const [x, y, z] of [[0.25, 0.92, 0.3], [-0.05, 0.95, 0.31], [0.1, 0.8, -0.59]]) {
    const l = Math.hypot(x, y, z), nx = x / l, ny = y / l, nz = z / l;
    g.place(cylinder(0.11, 0.11, 0.06, 8, hole, { y: -0.03 }), nx * (r - 0.01), ny * (r - 0.01), nz * (r - 0.01), Math.atan2(nx, nz), Math.acos(ny));
  }
  return g;
}

const SPECS = {
  pin: { r: 0.34, h: 1.72, com: 0.72, crit: 0.3, mass: 1.4 },
  cone: { r: 0.33, h: 0.95, com: 0.34, crit: 0.55, mass: 0.8 },
};

// Keep a rotation matrix orthonormal after many small rotations.
function orthonormalize(m) {
  let l = Math.hypot(m[0], m[1], m[2]);
  m[0] /= l; m[1] /= l; m[2] /= l;
  let d = m[0] * m[4] + m[1] * m[5] + m[2] * m[6];
  m[4] -= d * m[0]; m[5] -= d * m[1]; m[6] -= d * m[2];
  l = Math.hypot(m[4], m[5], m[6]);
  m[4] /= l; m[5] /= l; m[6] /= l;
  m[8] = m[1] * m[6] - m[2] * m[5];
  m[9] = m[2] * m[4] - m[0] * m[6];
  m[10] = m[0] * m[5] - m[1] * m[4];
}

export class Props {
  constructor(renderer, playground, ground = () => 0, seaLevel = -Infinity) {
    this.ground = ground;
    this.seaLevel = seaLevel;
    this.items = [];
    this.meshes = {};
    const byKind = { pin: [], cone: [] };
    for (const d of [...playground.pins, ...playground.cones]) {
      const s = SPECS[d.kind];
      const p = { kind: d.kind, ...s, x: d.x, z: d.z, home: [d.x, d.z], vx: 0, vz: 0, y: 0, vy: 0, tilt: 0, tiltV: 0, dir: 0, spin: 0, idle: 0, moved: false, pop: 0 };
      byKind[d.kind].push(p);
      this.items.push(p);
    }
    this.byKind = byKind;
    this.meshes.pin = renderer.mesh(pinGeo(), byKind.pin.length);
    this.meshes.cone = renderer.mesh(coneGeo(), byKind.cone.length);

    const b = playground.ball;
    this.ball = { x: b.x, z: b.z, home: [b.x, b.z], r: 0.95, vx: 0, vz: 0, rot: mat4(), idle: 0, pop: 0 };
    this.ballMesh = renderer.mesh(ballGeo(this.ball.r));
    this.ballModel = mat4();
    this.m = mat4();
    this.a = mat4();
    this.b = mat4();
    this.spinM = mat4();
    this.pinsIdle = 0;
    this.scored = false;
    this.frames = 0;
    this.onHit = null;   // (kind, strength) for sounds
    this.onScore = null; // (pinsDown) once a throw has settled
    this.update();
  }

  get drawables() {
    return [{ mesh: this.meshes.pin }, { mesh: this.meshes.cone }, { mesh: this.ballMesh, model: this.ballModel }];
  }

  // Height of whatever the prop rests on: the lane's planks, a ramp, the ground,
  // or the sea, where things float.
  surface(x, z) {
    const onLane = x > LANE.x0 && x < LANE.x1 && Math.abs(z) < LANE.hw;
    return Math.max(onLane ? LANE.top : -Infinity, this.ground(x, z), this.seaLevel - 0.15);
  }

  // Where the prop's mass sits on the ground plane (moves as it tips)
  #com(p) {
    const k = Math.sin(p.tilt) * p.com;
    return [p.x + Math.sin(p.dir) * k, p.z + Math.cos(p.dir) * k];
  }

  // Two contact points per prop: its middle and its head. As a prop tips, its head
  // swings out and hits whatever stands next to it. v is the point's tipping speed.
  #points(p) {
    const s = Math.sin(p.tilt), c = Math.cos(p.tilt), dx = Math.sin(p.dir), dz = Math.cos(p.dir);
    const reach = p.h * 0.8;
    return [
      { x: p.x + dx * s * p.com, z: p.z + dz * s * p.com, r: p.r, v: c * p.tiltV * p.com, head: false },
      { x: p.x + dx * s * reach, z: p.z + dz * s * reach, r: p.r * 0.6, v: c * p.tiltV * reach, head: true },
    ];
  }

  #knock(p, nx, nz, strength) {
    if (strength <= 0) return;
    // a touch of chaos, like real pins: no two throws fall quite the same way
    if (p.tilt < 0.05) p.dir = Math.atan2(nx, nz) + (Math.random() - 0.5) * 0.35;
    const align = Math.sin(p.dir) * nx + Math.cos(p.dir) * nz;
    p.tiltV += (strength * 3 * Math.max(0.3, align)) / p.h;
    p.vx += nx * strength * 0.4;
    p.vz += nz * strength * 0.4;
    p.moved = true;
    p.idle = 0;
    if (strength > 1) this.onHit?.(p.kind, strength);
  }

  step(dt, rover, colliders, boundary) {
    const items = this.items;
    const ball = this.ball;

    // rover against props (it can fly over them)
    for (const p of items) {
      if (rover.y > this.surface(p.x, p.z) + p.y + p.h * Math.cos(p.tilt) + 0.1 || p.y > rover.y + 1.4) continue;
      const [cx, cz] = this.#com(p);
      const dx = cx - rover.x, dz = cz - rover.z, d = Math.hypot(dx, dz) || 0.001;
      const min = rover.r + p.r;
      if (d >= min) continue;
      const nx = dx / d, nz = dz / d;
      p.x += nx * (min - d);
      p.z += nz * (min - d);
      const rel = (rover.vx - p.vx) * nx + (rover.vz - p.vz) * nz;
      if (rel > 0) {
        this.#knock(p, nx, nz, rel);
        // scatter to the sides instead of piling up in front of the bumper
        const side = (Math.random() - 0.5) * rel * 0.5;
        p.vx += rover.vx * 0.35 - nz * side;
        p.vz += rover.vz * 0.35 + nx * side;
        if (rel > 4) p.vy = Math.max(p.vy, rel * (p.kind === 'cone' ? 0.45 : 0.3));
        rover.absorb(0.02 * p.mass);
      }
    }

    // rover against the ball
    {
      const dx = ball.x - rover.x, dz = ball.z - rover.z, d = Math.hypot(dx, dz) || 0.001;
      const min = rover.r + ball.r;
      if (d < min && rover.y < this.surface(ball.x, ball.z) + ball.r * 1.6) {
        const nx = dx / d, nz = dz / d;
        ball.x += nx * (min - d);
        ball.z += nz * (min - d);
        const rel = (rover.vx - ball.vx) * nx + (rover.vz - ball.vz) * nz;
        if (rel > 0) {
          ball.vx += nx * rel * 1.5 + rover.vx * 0.2;
          ball.vz += nz * rel * 1.5 + rover.vz * 0.2;
          rover.absorb(0.08);
          if (rel > 1) this.onHit?.('ball', rel);
        }
        ball.idle = 0;
      }
    }

    // ball rolling
    {
      ball.x += ball.vx * dt;
      ball.z += ball.vz * dt;
      const f = Math.exp(-0.45 * dt);
      ball.vx *= f;
      ball.vz *= f;
      const sp = Math.hypot(ball.vx, ball.vz);
      if (sp > 0.01) {
        axisRotation(this.spinM, ball.vz / sp, 0, -ball.vx / sp, (sp * dt) / ball.r);
        multiply(ball.rot, this.spinM, ball.rot);
        orthonormalize(ball.rot);
      }
      const n = colliders.resolve(ball, ball.r);
      if (n) {
        const vn = ball.vx * n.x + ball.vz * n.z;
        if (vn < 0) {
          ball.vx -= 1.6 * vn * n.x;
          ball.vz -= 1.6 * vn * n.z;
          if (vn < -2) this.onHit?.('thud', -vn);
        }
      }
      const r = Math.hypot(ball.x, ball.z);
      if (r > boundary) { ball.x *= boundary / r; ball.z *= boundary / r; ball.vx *= -0.5; ball.vz *= -0.5; }
      ball.idle = sp > 0.2 ? 0 : ball.idle + dt;
      ball.pop = Math.max(0, ball.pop - dt * 2.5);
      // roll back to the start of the lane after a while
      if (ball.idle > 12 && Math.hypot(ball.x - ball.home[0], ball.z - ball.home[1]) > 3) {
        ball.x = ball.home[0]; ball.z = ball.home[1]; ball.vx = ball.vz = 0; ball.idle = 0; ball.pop = 1;
      }
    }

    // ball against props
    for (const p of items) {
      const [cx, cz] = this.#com(p);
      const dx = cx - ball.x, dz = cz - ball.z, d = Math.hypot(dx, dz) || 0.001;
      const min = ball.r + p.r;
      if (d >= min) continue;
      const nx = dx / d, nz = dz / d;
      p.x += nx * (min - d) * 0.8;
      p.z += nz * (min - d) * 0.8;
      const rel = (ball.vx - p.vx) * nx + (ball.vz - p.vz) * nz;
      if (rel > 0) {
        this.#knock(p, nx, nz, rel * 1.2);
        ball.vx -= nx * rel * 0.18;
        ball.vz -= nz * rel * 0.18;
      }
    }

    // props against each other (dominoes)
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (Math.abs(a.x - b.x) > 4 || Math.abs(a.z - b.z) > 4) continue;
        const pa = this.#points(a), pb = this.#points(b);
        // deepest overlap among middle-middle, head-middle and middle-head
        let best = null;
        for (const [A, B] of [[pa[0], pb[0]], [pa[1], pb[0]], [pa[0], pb[1]]]) {
          const dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz) || 0.001;
          const depth = (A.r + B.r) * 0.95 - d;
          if (depth > 0 && (!best || depth > best.depth)) best = { A, B, nx: dx / d, nz: dz / d, depth };
        }
        if (!best) continue;
        const { A, B, nx, nz, depth } = best;
        // a swinging head shoves the other prop; bodies share the push
        const wa = A.head ? 0 : B.head ? 1 : 0.5;
        a.x -= nx * depth * wa; a.z -= nz * depth * wa;
        b.x += nx * depth * (1 - wa); b.z += nz * depth * (1 - wa);
        const va = A.v * (Math.sin(a.dir) * nx + Math.cos(a.dir) * nz);
        const vb = B.v * (Math.sin(b.dir) * nx + Math.cos(b.dir) * nz);
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz + va - vb;
        if (rel > 0.2) {
          this.#knock(b, nx, nz, rel * 0.9);
          this.#knock(a, -nx, -nz, rel * 0.3);
        }
      }
    }

    // tipping and sliding
    let anyPinMoving = false;
    for (const p of items) {
      if (p.tilt > 0.001 || p.tiltV !== 0) {
        const acc = p.tilt < p.crit ? -34 * p.tilt : (G / p.com) * Math.sin(p.tilt) * 0.55;
        p.tiltV += acc * dt;
        p.tiltV *= Math.exp(-1.6 * dt);
        p.tilt += p.tiltV * dt;
        if (p.tilt >= HALF_PI) {
          p.tilt = HALF_PI;
          if (p.tiltV > 1.5) this.onHit?.(p.kind === 'pin' ? 'clatter' : 'thud', p.tiltV);
          p.tiltV = p.tiltV > 1.5 ? -p.tiltV * 0.22 : 0;
        }
        if (p.tilt < 0) { p.tilt = 0; p.tiltV = 0; }
        if (p.tilt < 0.02 && Math.abs(p.tiltV) < 0.05) { p.tilt = 0; p.tiltV = 0; }
      }
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      // short flights when the rover hits something hard
      if (p.y > 0 || p.vy > 0) {
        p.vy -= G * dt;
        p.y += p.vy * dt;
        if (p.y <= 0) {
          p.y = 0;
          if (p.vy < -3) { this.onHit?.('thud', -p.vy * 0.5); p.vy *= -0.3; } else p.vy = 0;
        }
      }
      const lying = p.tilt > 1.2, flying = p.y > 0.02;
      const fr = Math.exp(-(flying ? 0.1 : lying ? 2.2 : 5) * dt);
      p.vx *= fr;
      p.vz *= fr;
      if (lying) p.spin += (Math.hypot(p.vx, p.vz) * dt) / p.r;
      colliders.resolve(p, p.r);
      const r = Math.hypot(p.x, p.z);
      if (r > boundary) { p.x *= boundary / r; p.z *= boundary / r; }
      p.pop = Math.max(0, p.pop - dt * 3);
      const moving = Math.abs(p.tiltV) > 0.05 || Math.hypot(p.vx, p.vz) > 0.1 || p.y > 0;
      p.idle = moving ? 0 : p.idle + dt;
      if (p.kind === 'pin' && moving) anyPinMoving = true;
      // cones tidy themselves up after a while
      if (p.kind === 'cone' && p.moved && p.idle > 14) this.#reset(p);
    }

    // once a throw settles: count the pins, then re-rack
    const pins = this.byKind.pin;
    if (pins.some((p) => p.moved) && !anyPinMoving) {
      this.pinsIdle += dt;
      if (this.pinsIdle > 1.2 && !this.scored) {
        this.scored = true;
        this.frames++;
        this.onScore?.(this.pinsDown);
      }
      if (this.pinsIdle > 5) { pins.forEach((p) => this.#reset(p)); this.pinsIdle = 0; this.scored = false; this.onHit?.('reset', 1); }
    } else {
      this.pinsIdle = 0;
    }
  }

  #reset(p) {
    p.x = p.home[0]; p.z = p.home[1];
    p.vx = p.vz = p.vy = p.y = 0; p.tilt = 0; p.tiltV = 0; p.spin = 0; p.moved = false; p.idle = 0; p.pop = 1;
  }

  // Pins knocked down right now (for the score)
  get pinsDown() {
    return this.byKind.pin.filter((p) => p.tilt > 0.9 || Math.hypot(p.x - p.home[0], p.z - p.home[1]) > 1.2).length;
  }

  update() {
    for (const kind of ['pin', 'cone']) {
      const list = this.byKind[kind];
      list.forEach((p, i) => {
        // pop back into place with a little overshoot after re-racking
        const k = p.pop, s = k > 0 ? 1 - k * k + Math.sin(k * Math.PI) * 0.25 : 1;
        const lift = Math.sin(p.tilt) * p.r * 0.9;
        compose(this.a, p.x, this.surface(p.x, p.z) + lift + p.y, p.z, p.dir, p.tilt, 0, Math.max(0.01, s));
        compose(this.b, 0, 0, 0, p.spin);
        multiply(this.m, this.a, this.b);
        this.meshes[kind].set(i, this.m);
      });
      this.meshes[kind].upload(list.length);
    }
    const ball = this.ball;
    const s = ball.pop > 0 ? 1 - ball.pop * ball.pop : 1;
    this.ballModel.set(ball.rot);
    for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) this.ballModel[i] *= Math.max(0.01, s);
    this.ballModel[12] = ball.x;
    this.ballModel[13] = this.surface(ball.x, ball.z) + ball.r * Math.max(0.01, s);
    this.ballModel[14] = ball.z;
  }
}

// Everything that moves on its own: clouds, helper robots, blinking servers,
// floating badges, the rocket, radio rings, beacons, the houseboat, data packets
// on the roads, birds, fireflies, waterfall mist and dust.
import { Geo, box, cylinder, sphere, ring, roof, MAT } from '../engine/geometry.js';
import { compose, mat4, rng, hex, TAU, wrapAngle, scaleAxes } from '../engine/math.js';
import { PALETTE as P } from './palette.js';

const C = (name, e = 0) => hex(P[name] || name, e);

function cloudGeo(seed) {
  const rand = rng(seed);
  const g = new Geo();
  const n = 4 + Math.floor(rand() * 3);
  const shade = (y) => (y < -0.2 ? hex('#f1d6c2') : hex('#fffaf4'));
  for (let i = 0; i < n; i++) {
    const r = 1.4 + rand() * 1.6;
    g.add(sphere(r, 1, shade, { x: (i - n / 2) * 1.7 + rand(), y: rand() * 0.8, z: (rand() - 0.5) * 2, jitter: 0.12, squash: 0.7, seed: seed * 10 + i }));
  }
  return g.material(MAT.cloud);
}

function agentGeo() {
  const g = new Geo();
  g.add(box(0.8, 0.72, 0.62, C('chalk'), { y: 0.66 }));
  g.add(box(0.62, 0.3, 0.05, C('ink', 0.3), { y: 0.78, z: 0.32 }));
  g.add(box(0.1, 0.1, 0.04, hex('#ffffff', 1), { x: 0.13, y: 0.8, z: 0.35 }));
  g.add(box(0.1, 0.1, 0.04, hex('#ffffff', 1), { x: -0.13, y: 0.8, z: 0.35 }));
  g.add(box(0.05, 0.4, 0.05, C('slate'), { y: 1.22 }));
  g.add(sphere(0.1, 1, C('marigold', 0.5), { y: 1.46 }));
  g.add(box(0.22, 0.3, 0.3, C('slateDark'), { x: 0.2, y: 0.15 }));
  g.add(box(0.22, 0.3, 0.3, C('slateDark'), { x: -0.2, y: 0.15 }));
  return g.material(MAT.paint);
}

function rocketGeo() {
  const g = new Geo();
  g.add(cylinder(0.5, 0.75, 0.7, 10, C('slateDark'), { y: 0 }));
  g.add(cylinder(0.95, 1.05, 6.2, 12, C('chalk'), { y: 0.7 }));
  g.add(cylinder(0.97, 0.97, 0.5, 12, C('marigold'), { y: 4.6 }));
  g.add(cylinder(0, 0.95, 2.3, 12, C('laterite'), { y: 6.9 }));
  g.place(cylinder(0.32, 0.32, 0.1, 12, C('ink', 0.4), { y: -0.05 }), 0, 5.6, 0.98, 0, Math.PI / 2);
  for (let i = 0; i < 3; i++) g.place(box(0.12, 1.6, 1.1, C('teal'), { x: 0, y: 0.8, z: 1.3 }), 0, 0.4, 0, (i / 3) * TAU);
  return g.material(MAT.paint);
}

function badgeGeo() {
  const g = new Geo();
  g.place(cylinder(0.62, 0.62, 0.16, 6, C('marigold', 0.25), { y: -0.08 }), 0, 0, 0, 0, Math.PI / 2);
  g.place(cylinder(0.4, 0.4, 0.2, 6, C('ink', 0.2), { y: -0.1 }), 0, 0, 0, 0, Math.PI / 2);
  return g.material(MAT.paint);
}

// A Kerala kettuvallam: long wooden hull, woven bamboo roof
function boatGeo() {
  const g = new Geo();
  const wood = hex('#7a5233'), dark = hex('#5c3d26'), thatch = hex('#c79a55');
  g.add(box(3.6, 0.5, 1.3, wood, { y: 0.05 }));
  g.place(cylinder(0, 0.65, 1.2, 4, wood, { y: -0.6 }), 2.35, 0.05, 0, 0, 0, -Math.PI / 2 + 0.25);
  g.place(cylinder(0, 0.65, 1.2, 4, wood, { y: -0.6 }), -2.35, 0.05, 0, Math.PI, 0, -Math.PI / 2 + 0.25);
  g.add(box(3.7, 0.08, 1.36, dark, { y: 0.32 }));
  g.add(roof(2.6, 0.95, 1.5, thatch, { y: 0.36 }));
  g.add(box(0.12, 0.12, 0.12, hex('#fff1c9', 0.9), { x: 1.4, y: 0.7, z: 0 }));
  return g;
}

function birdGeo() {
  const g = new Geo();
  const c = hex('#2b2f33');
  g.tri([0, 0, -0.15], [-0.75, 0.18, 0.05], [0, 0, 0.2], c, [0, -1, 0]);
  g.tri([0, 0, -0.15], [0.75, 0.18, 0.05], [0, 0, 0.2], c, [0, -1, 0]);
  g.add(box(0.1, 0.1, 0.42, c));
  return g;
}

export class Ambient {
  constructor(renderer, world, { lite = false } = {}) {
    this.world = world;
    const f = world.features;
    this.rand = rng(99);
    this.m = mat4();
    this.items = [];
    this.night = 0;

    // Clouds
    this.cloudMeshes = [0, 1, 2].map((i) => renderer.mesh(cloudGeo(i + 3), 20));
    this.clouds = [];
    // clouds drift far out over the sea, along the horizon
    const count = lite ? 14 : 22;
    for (let i = 0; i < count; i++) {
      this.clouds.push({
        a: this.rand() * TAU,
        r: 175 + this.rand() * 140,
        y: 16 + this.rand() * 16,
        s: 1.4 + this.rand() * 2,
        v: (0.004 + this.rand() * 0.01) * (this.rand() < 0.5 ? 1 : -1),
        k: i % 3,
      });
    }
    for (const m of this.cloudMeshes) this.items.push({ mesh: m, shadow: false });

    // Helper robots
    this.agentMesh = renderer.mesh(agentGeo(), 8);
    this.agents = [];
    for (let i = 0; i < 7; i++) {
      const a = this.rand() * TAU, r = 25 + this.rand() * 13;
      this.agents.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, y: 0, vy: 0, h: this.rand() * TAU, tx: 0, tz: 0, wait: this.rand() * 2, phase: this.rand() * TAU, scared: 0 });
      this.#retarget(this.agents[i]);
    }
    this.items.push({ mesh: this.agentMesh });

    // Server LEDs
    this.leds = f.leds;
    this.ledMesh = this.leds.length ? renderer.mesh(box(0.26, 0.13, 0.06, [1, 1, 1]), this.leds.length) : null;
    if (this.ledMesh) this.items.push({ mesh: this.ledMesh, shadow: false });
    this.ledClock = 0;

    // Badges
    this.badges = f.badges;
    this.badgeMesh = this.badges.length ? renderer.mesh(badgeGeo(), this.badges.length) : null;
    if (this.badgeMesh) this.items.push({ mesh: this.badgeMesh });

    // Hologram in the About pavilion
    if (f.hologram) {
      this.holo = f.hologram;
      this.holoMesh = renderer.mesh(sphere(0.95, 0, C('marigold', 0.65), { smooth: false }));
      this.holoModel = mat4();
      this.items.push({ mesh: this.holoMesh, model: this.holoModel, shadow: false });
    }

    // Rocket
    if (f.rocket) {
      this.rocket = { ...f.rocket, lift: 0, v: 0, state: 'idle', t: 0, shake: 0 };
      this.rocketMesh = renderer.mesh(rocketGeo());
      this.rocketModel = mat4();
      this.rocketItem = { mesh: this.rocketMesh, model: this.rocketModel };
      this.items.push(this.rocketItem);
    }

    // Radio rings at the contact tower
    if (f.towerRings) {
      this.rings = f.towerRings;
      this.ringMesh = renderer.mesh(ring(0.92, 1, 48, C('cyan', 0.8)), 3);
      this.items.push({ mesh: this.ringMesh, shadow: false });
    }

    // Beacons
    this.beacons = f.beacons;
    this.beaconMesh = this.beacons.length ? renderer.mesh(sphere(0.38, 1, [1, 1, 1]), this.beacons.length) : null;
    if (this.beaconMesh) this.items.push({ mesh: this.beaconMesh, shadow: false });

    // Houseboat on the backwater pond
    if (f.boat) {
      this.boat = f.boat;
      this.boatModel = mat4();
      this.items.push({ mesh: renderer.mesh(boatGeo()), model: this.boatModel });
    }

    // Data packets travelling the roads, like traffic on a network
    const g = world.graph;
    this.packetMesh = renderer.mesh(box(0.42, 0.42, 0.42, [1, 1, 1]), 32);
    this.packets = [];
    const colours = [hex(P.marigold), hex(P.cyan), hex(P.kasavu)];
    for (let i = 0; i < (lite ? 18 : 28); i++) {
      const a = Math.floor(this.rand() * g.nodes.length);
      const nb = g.adj[a];
      if (!nb.length) continue;
      this.packets.push({ a, b: nb[Math.floor(this.rand() * nb.length)], t: this.rand(), v: 5 + this.rand() * 4, c: colours[i % 3], phase: this.rand() * TAU });
    }
    this.items.push({ mesh: this.packetMesh, shadow: false });

    // Birds in two lazy flocks
    this.birdMesh = renderer.mesh(birdGeo(), 16);
    this.birds = [];
    for (let k = 0; k < 2; k++) {
      const cx = (this.rand() - 0.5) * 60, cz = (this.rand() - 0.5) * 60, r = 22 + this.rand() * 18, y = 38 + this.rand() * 8, dir = k ? 1 : -1;
      for (let i = 0; i < 7; i++) {
        this.birds.push({ cx, cz, r: r + (this.rand() - 0.5) * 6, y: y + (this.rand() - 0.5) * 3, a: this.rand() * 0.6 + i * 0.12, v: dir * (0.09 + this.rand() * 0.02), flap: this.rand() * TAU });
      }
    }
    this.birdItem = { mesh: this.birdMesh };
    this.items.push(this.birdItem);

    // Particles: solid ones (sparks, flames, fireflies) and soft see-through puffs
    // (dust, smoke, mist) that swell and fade.
    this.maxParticles = lite ? 220 : 400;
    this.particles = [];
    this.particleMesh = renderer.mesh(box(1, 1, 1, [1, 1, 1]), this.maxParticles);
    this.softMesh = renderer.mesh(sphere(1, 1, [1, 1, 1]).material(MAT.cloud), this.maxParticles);
    this.items.push({ mesh: this.particleMesh, shadow: false });
    this.items.push({ mesh: this.softMesh, shadow: false, transparent: true });
    this.falls = f.falls;
    this.pond = f.pond;
  }

  #retarget(a) {
    const pond = this.world.features.pond;
    for (let i = 0; i < 12; i++) {
      const ang = this.rand() * TAU, r = 24 + this.rand() * 15;
      const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
      if (pond && Math.hypot(x - pond.x, z - pond.z) < pond.r + 2) continue;
      if (this.world.ground(x, z) > 0 || (x > 18 && x < 40 && z > -15 && z < 10)) continue;
      a.tx = x; a.tz = z;
      return;
    }
  }

  emit(x, y, z, kind) {
    if (this.particles.length >= this.maxParticles) this.particles.shift();
    const r = this.rand;
    if (kind === 'dust') {
      this.particles.push({ x, y, z, vx: (r() - 0.5) * 1.2, vy: 0.6 + r() * 1.1, vz: (r() - 0.5) * 1.2, life: 0, max: 0.8 + r() * 0.6, s: 0.3 + r() * 0.25, c: [0.78, 0.62, 0.48], g: -0.6, soft: true, a: 0.55 });
    } else if (kind === 'puff') {
      // a ring of dust thrown out when the rover lands
      const a = r() * TAU, sp = 2.5 + r() * 3.5;
      this.particles.push({ x, y, z, vx: Math.cos(a) * sp, vy: 0.4 + r() * 1.4, vz: Math.sin(a) * sp, life: 0, max: 1 + r() * 0.8, s: 0.45 + r() * 0.4, c: [0.8, 0.66, 0.52], g: -0.8, soft: true, a: 0.6, drag: 2.2 });
    } else if (kind === 'smoke') {
      const fire = r() < 0.45;
      this.particles.push({ x: x + (r() - 0.5) * 1.2, y, z: z + (r() - 0.5) * 1.2, vx: (r() - 0.5) * 3, vy: -2 - r() * 3, vz: (r() - 0.5) * 3, life: 0, max: fire ? 0.5 + r() * 0.4 : 1.2 + r() * 0.9, s: fire ? 0.4 + r() * 0.4 : 0.7 + r() * 0.7, c: fire ? [1, 0.7, 0.28] : [0.93, 0.92, 0.9], g: fire ? 1.2 : 2.2, e: fire ? 0.9 : 0, soft: !fire, a: 0.7, drag: 0.8 });
    } else if (kind === 'flame') {
      // boost exhaust
      this.particles.push({ x, y, z, vx: (r() - 0.5) * 0.6, vy: 0.3 + r() * 0.5, vz: (r() - 0.5) * 0.6, life: 0, max: 0.18 + r() * 0.14, s: 0.16 + r() * 0.1, c: r() < 0.5 ? [1, 0.62, 0.2] : [1, 0.85, 0.45], g: 0, e: 1 });
    } else if (kind === 'firefly') {
      this.particles.push({ x, y, z, vx: (r() - 0.5) * 0.6, vy: (r() - 0.5) * 0.3, vz: (r() - 0.5) * 0.6, life: 0, max: 3 + r() * 3, s: 0.11 + r() * 0.06, c: [0.86, 1, 0.45], g: 0, e: 1, drift: true, flicker: r() * TAU });
    } else if (kind === 'splash') {
      // water thrown up when the rover hits the sea
      const a = r() * TAU, sp = 1.2 + r() * 3.4;
      this.particles.push({ x, y, z, vx: Math.cos(a) * sp, vy: 3 + r() * 4.5, vz: Math.sin(a) * sp, life: 0, max: 0.8 + r() * 0.5, s: 0.16 + r() * 0.2, c: [0.88, 0.96, 1], g: -15, soft: true, a: 0.8, floor: y - 0.05, sink: true });
    } else if (kind === 'spray') {
      this.particles.push({ x, y, z, vx: (r() - 0.5) * 1.8, vy: 1.4 + r() * 2.4, vz: (r() - 0.5) * 1.8, life: 0, max: 0.5 + r() * 0.3, s: 0.1 + r() * 0.12, c: [0.9, 0.97, 1], g: -13, soft: true, a: 0.65, floor: y - 0.05, sink: true });
    } else if (kind === 'droplet') {
      // raindrops bouncing off the ground
      this.particles.push({ x, y, z, vx: (r() - 0.5) * 0.8, vy: 0.8 + r() * 1.1, vz: (r() - 0.5) * 0.8, life: 0, max: 0.25 + r() * 0.15, s: 0.05 + r() * 0.04, c: [0.86, 0.92, 1], g: -14, soft: true, a: 0.55, floor: y - 0.05, sink: true });
    } else if (kind === 'mist') {
      this.particles.push({ x: x + (r() - 0.5) * 3, y, z: z + (r() - 0.5) * 3, vx: (r() - 0.5) * 1.5, vy: 0.6 + r(), vz: (r() - 0.5) * 1.5, life: 0, max: 1.8 + r(), s: 1 + r() * 1.2, c: [0.94, 0.97, 1], g: 0, soft: true, a: 0.45 });
    }
  }

  launch() {
    const k = this.rocket;
    if (k && k.state === 'idle') { k.state = 'countdown'; k.t = 0; return true; }
    return false;
  }

  honk(rover) {
    for (const a of this.agents) {
      if (Math.hypot(a.x - rover.x, a.z - rover.z) < 18 && a.vy === 0) { a.vy = 5 + this.rand() * 2; a.scared = 1.2; }
    }
  }

  update(dt, t, rover, env = {}) {
    const m = this.m;
    const night = env.night || 0;
    const focus = env.focus || [rover.x, rover.z];

    // clouds
    const counts = [0, 0, 0];
    for (const c of this.clouds) {
      c.a += c.v * dt;
      const x = Math.cos(c.a) * c.r, z = Math.sin(c.a) * c.r;
      compose(m, x, c.y + Math.sin(t * 0.2 + c.r) * 0.6, z, c.a * 3, 0, 0, c.s);
      const k = (1 - night * 0.72) * (1 - (env.rain || 0) * 0.42);
      this.cloudMeshes[c.k].set(counts[c.k]++, m, k, k, k + night * 0.1, 0);
    }
    this.cloudMeshes.forEach((mesh, i) => mesh.upload(counts[i]));

    // robots
    this.agents.forEach((a, i) => {
      const dxr = a.x - rover.x, dzr = a.z - rover.z, dr = Math.hypot(dxr, dzr);
      let speed = 1.6;
      let tx = a.tx, tz = a.tz;
      if (dr < 5 && Math.abs(rover.speed) > 1) {
        tx = a.x + (dxr / (dr || 1)) * 6;
        tz = a.z + (dzr / (dr || 1)) * 6;
        speed = 5;
        if (a.vy === 0 && a.scared <= 0) { a.vy = 4.5; a.scared = 1; }
      }
      a.scared = Math.max(0, a.scared - dt);
      const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
      if (d < 0.6 && speed < 2) {
        a.wait -= dt;
        if (a.wait <= 0) { this.#retarget(a); a.wait = 1 + this.rand() * 3; }
        speed = 0;
      }
      const want = dr < 11 && speed < 2 ? Math.atan2(-dxr, -dzr) : Math.atan2(dx, dz);
      a.h += wrapAngle(want - a.h) * Math.min(1, dt * 5);
      if (speed > 0 && d > 0.01) {
        a.x += (dx / d) * speed * dt;
        a.z += (dz / d) * speed * dt;
        a.phase += dt * speed * 5;
      }
      this.world.colliders.resolve(a, 0.55);
      const rr = Math.hypot(a.x, a.z);
      if (rr > this.world.boundary - 2) { a.x *= (this.world.boundary - 2) / rr; a.z *= (this.world.boundary - 2) / rr; }
      const floor = this.world.ground(a.x, a.z);
      a.vy -= 18 * dt;
      a.y = Math.max(floor, a.y + a.vy * dt);
      if (a.y === floor) a.vy = 0;
      const hop = speed > 0 ? Math.abs(Math.sin(a.phase)) * 0.18 : 0;
      compose(m, a.x, a.y + hop, a.z, a.h, 0, Math.sin(a.phase) * 0.08);
      this.agentMesh.set(i, m);
    });
    this.agentMesh.upload(this.agents.length);

    // server lights
    if (this.ledMesh) {
      this.ledClock += dt;
      const tick = Math.floor(this.ledClock * 6);
      const on = [hex(P.marigold), hex(P.cyan), hex('#fff6e6')];
      this.leds.forEach((l, i) => {
        const s = (Math.sin(l.seed * 12.9898 + tick * 0.37 * ((l.seed % 5) + 1)) + 1) / 2;
        compose(m, l.x, l.y, l.z);
        const c = on[l.seed % 3];
        if (s > 0.45) this.ledMesh.set(i, m, c[0], c[1], c[2], 1);
        else this.ledMesh.set(i, m, 0.22, 0.24, 0.3, 0);
      });
      this.ledMesh.upload(this.leds.length);
    }

    // badges
    if (this.badgeMesh) {
      this.badges.forEach((b, i) => {
        compose(m, b.x, b.y + Math.sin(t * 1.6 + b.phase) * 0.18, b.z, t * 0.9 + b.phase);
        this.badgeMesh.set(i, m);
      });
      this.badgeMesh.upload(this.badges.length);
    }

    if (this.holo) compose(this.holoModel, this.holo.x, this.holo.y + Math.sin(t * 1.3) * 0.25, this.holo.z, t * 0.7, t * 0.45, 0);

    // houseboat bobbing
    if (this.boat) {
      const b = this.boat;
      compose(this.boatModel, b.x + Math.sin(t * 0.13) * 1.2, 0.05 + Math.sin(t * 1.1) * 0.05, b.z + Math.cos(t * 0.11) * 0.8, b.yaw + Math.sin(t * 0.09) * 0.25, Math.sin(t * 0.9) * 0.02, Math.sin(t * 1.3) * 0.03);
    }

    // rocket
    const k = this.rocket;
    if (k) {
      k.t += dt;
      if (k.state === 'countdown') {
        k.shake = 0.06;
        if (Math.random() < 0.6) this.emit(k.x, k.y + 0.3, k.z, 'smoke');
        if (k.t > 1.4) { k.state = 'flying'; k.t = 0; k.v = 0; }
      } else if (k.state === 'flying') {
        k.shake = 0.03;
        k.v += 14 * dt;
        k.lift += k.v * dt;
        for (let n = 0; n < 2; n++) this.emit(k.x, k.y + k.lift, k.z, 'smoke');
        if (k.lift > 160) { k.state = 'gone'; k.t = 0; }
      } else if (k.state === 'gone') {
        if (k.t > 6) { k.state = 'landing'; k.t = 0; k.lift = 36; k.v = -10; }
      } else if (k.state === 'landing') {
        k.v = Math.min(-1.2, k.v + 6 * dt);
        k.lift = Math.max(0, k.lift + k.v * dt);
        if (Math.random() < 0.7) this.emit(k.x, k.y + k.lift, k.z, 'smoke');
        if (k.lift <= 0) { k.state = 'idle'; k.lift = 0; k.v = 0; }
      } else {
        k.shake = 0;
      }
      this.rocketItem.visible = k.state !== 'gone';
      const sx = (Math.random() - 0.5) * k.shake, sz = (Math.random() - 0.5) * k.shake;
      compose(this.rocketModel, k.x + sx, k.y + k.lift, k.z + sz);
    }

    // radio rings
    if (this.ringMesh) {
      for (let i = 0; i < 3; i++) {
        const p = (t * 0.45 + i / 3) % 1;
        compose(m, this.rings.x, 0.07, this.rings.z, 0, 0, 0, 2.6 + p * 9);
        this.ringMesh.set(i, m, 1, 1, 1, 1 - p * 0.6);
      }
      this.ringMesh.upload(3);
    }

    // beacons
    if (this.beaconMesh) {
      this.beacons.forEach((b, i) => {
        const on = Math.sin(t * 3 + i) > 0;
        const c = hex(b.color);
        compose(m, b.x, b.y, b.z);
        this.beaconMesh.set(i, m, on ? c[0] : 0.35, on ? c[1] : 0.3, on ? c[2] : 0.3, on ? 1 : 0.1);
      });
      this.beaconMesh.upload(this.beacons.length);
    }

    // data packets hopping from node to node along the roads
    const g = this.world.graph;
    this.packets.forEach((p, i) => {
      const A = g.nodes[p.a], B = g.nodes[p.b];
      const len = Math.hypot(B.x - A.x, B.z - A.z) || 1;
      p.t += (p.v * dt) / len;
      if (p.t >= 1) {
        const choices = g.adj[p.b].filter((n) => n !== p.a);
        const next = choices.length ? choices[Math.floor(this.rand() * choices.length)] : p.a;
        p.a = p.b; p.b = next; p.t = 0;
      }
      const x = A.x + (B.x - A.x) * p.t, z = A.z + (B.z - A.z) * p.t;
      compose(m, x, 0.6 + Math.sin(t * 3 + p.phase) * 0.12, z, t * 2 + p.phase, 0.6, 0.4);
      this.packetMesh.set(i, m, p.c[0], p.c[1], p.c[2], 0.85);
    });
    this.packetMesh.upload(this.packets.length);

    // birds (they roost at night)
    this.birdItem.visible = night < 0.6;
    this.birds.forEach((b, i) => {
      b.a += b.v * dt;
      b.flap += dt * 9;
      const x = b.cx + Math.cos(b.a) * b.r, z = b.cz + Math.sin(b.a) * b.r;
      const heading = Math.atan2(-Math.sin(b.a) * Math.sign(b.v), Math.cos(b.a) * Math.sign(b.v));
      compose(m, x, b.y + Math.sin(b.flap * 0.3) * 0.6, z, heading, 0, Math.sin(b.a * 2) * 0.2, 1.1);
      scaleAxes(m, 1, 0.4 + Math.abs(Math.sin(b.flap)) * 1.4, 1);
      this.birdMesh.set(i, m);
    });
    this.birdMesh.upload(this.birds.length);

    // now and then a fish breaks the surface of the pond
    if (this.pond && Math.random() < dt / 5 && Math.hypot(this.pond.x - focus[0], this.pond.z - focus[1]) < 45) {
      const a = Math.random() * TAU, rr = Math.sqrt(Math.random()) * (this.pond.r - 2.2);
      const x = this.pond.x + Math.cos(a) * rr, z = this.pond.z + Math.sin(a) * rr;
      if (!this.boat || Math.hypot(x - this.boat.x, z - this.boat.z) > 2.2) {
        for (let k = 0; k < 5; k++) this.emit(x, 0.1, z, 'spray');
        this.onFish?.(x, z);
      }
    }
    // fireflies over the pond and in the grass at night
    if (night > 0.5 && Math.random() < dt * 14) {
      const near = this.pond && Math.hypot(this.pond.x - focus[0], this.pond.z - focus[1]) < 40 && Math.random() < 0.4;
      const cx = near ? this.pond.x : focus[0], cz = near ? this.pond.z : focus[1];
      const a = Math.random() * TAU, r = near ? 4 + Math.random() * 6 : 6 + Math.random() * 22;
      this.emit(cx + Math.cos(a) * r, 0.4 + Math.random() * 1.6, cz + Math.sin(a) * r, 'firefly');
    }
    // mist rising where the waterfall meets the clouds
    if (this.falls && Math.hypot(this.falls.x - focus[0], this.falls.z - focus[1]) < 90 && Math.random() < dt * 10) {
      this.emit(this.falls.x, this.falls.y, this.falls.z, 'mist');
    }

    // particles
    let n = 0, ns = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
      if (p.drift) {
        p.vx += (Math.random() - 0.5) * dt * 2;
        p.vz += (Math.random() - 0.5) * dt * 2;
        p.vy += (Math.random() - 0.5) * dt;
      } else {
        p.vy += p.g * dt;
      }
      if (p.drag) { const f = Math.exp(-p.drag * dt); p.vx *= f; p.vz *= f; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.sink) {
        // water drops vanish back into the surface they came from
        if (p.y < p.floor && p.vy < 0) { this.particles.splice(i, 1); continue; }
      } else if (p.y < 0.05 && p.g <= 0 && p.y > -1) { p.y = 0.05; p.vy = 0; }
      const k = p.life / p.max, k2 = 1 - k;
      if (p.soft) {
        // puffs swell as they thin out
        const s = p.s * (0.55 + k * 1.1);
        compose(m, p.x, p.y, p.z, p.life, 0, 0, s);
        this.softMesh.set(ns++, m, p.c[0], p.c[1], p.c[2], p.a * Math.min(1, k * 8) * k2 * k2);
        continue;
      }
      let s = p.s * (0.3 + k2 * 0.9);
      if (p.flicker !== undefined) s = p.s * (0.6 + 0.4 * Math.sin(t * 6 + p.flicker)) * Math.min(1, k2 * 3);
      compose(m, p.x, p.y, p.z, p.life * 3, p.life * 2, 0, s);
      this.particleMesh.set(n++, m, p.c[0], p.c[1], p.c[2], p.e || 0);
    }
    this.particleMesh.upload(n);
    this.softMesh.upload(ns);
  }
}

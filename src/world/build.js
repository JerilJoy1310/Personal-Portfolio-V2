// Builds the island from the profile content: terrain, roads, one landmark per
// section, scenery, colliders, and the road graph the autopilot drives on.
import { Geo, box, block, cylinder, sphere, ring, disc, strip, roof, MAT, withMat } from '../engine/geometry.js';
import { hex, rng, mix, TAU } from '../engine/math.js';
import { PALETTE as P } from './palette.js';
import { Colliders } from './colliders.js';

export const ISLAND_R = 84;
export const LAND_R = 73;     // the grass ends and the beach begins
export const SEA_LEVEL = -0.18;
export const SHORE_R = 76.1;  // where the beach meets the water
export const BOUNDARY = 83;   // the rover can wade out until the water reaches its doors
const RING_R = 44;
const ZONE_D = 63;
const APPROACH_D = 51;
const AVENUE_Z = -46;
const BUILDING_Z = -57;
const PLAZA = { x: 0, z: 1, r: 20 };
// The jump ramp's runway: kept clear of lamps, trees and rocks.
const RUNWAY = [16, -0.5, 84, 8.5];

const smooth01 = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
// Height of the land and the sea bed by distance from the centre.
// The sea shader in renderer.js mirrors these numbers.
export function seaBed(r) {
  if (r <= LAND_R) return 0;
  if (r <= 79) return -0.35 * smooth01((r - LAND_R) / (79 - LAND_R));
  if (r <= 92) return -0.35 - 1.65 * smooth01((r - 79) / 13);
  return -2 - (r - 92) * 0.08;
}

// The sea: rings that get wider towards the horizon. Waves, colour and foam are
// worked out in the shader from the distance to the shore.
function buildSea() {
  const g = new Geo();
  const radii = [];
  for (let r = 74; r < 100; r += 1) radii.push(r);
  for (let r = 100; r < 680; r *= 1.07) radii.push(r);
  const SEG = 192;
  const col = withMat(hex('#3fa7a3'), MAT.sea);
  const p = (r, a) => [Math.cos(a) * r, SEA_LEVEL, Math.sin(a) * r];
  for (let i = 0; i < radii.length - 1; i++) {
    for (let j = 0; j < SEG; j++) {
      const a0 = (j / SEG) * TAU, a1 = ((j + 1) / SEG) * TAU;
      g.quad(p(radii[i], a0), p(radii[i + 1], a0), p(radii[i + 1], a1), p(radii[i], a1), col, [0, -1, 0]);
    }
  }
  return g;
}

const rad = (deg) => (deg * Math.PI) / 180;
const polar = (deg, r) => [Math.cos(rad(deg)) * r, Math.sin(rad(deg)) * r];
const C = (name, e = 0) => hex(P[name] || name, e);

// ---------- road graph ----------
class Graph {
  constructor() { this.nodes = []; this.adj = []; }
  add(x, z) { this.nodes.push({ x, z }); this.adj.push([]); return this.nodes.length - 1; }
  link(a, b) { this.adj[a].push(b); this.adj[b].push(a); }
  nearest(x, z, filter) {
    let best = -1, bd = Infinity;
    this.nodes.forEach((n, i) => {
      if (filter && !filter(i)) return;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  path(from, to) {
    const n = this.nodes.length;
    const dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
    dist[from] = 0;
    for (;;) {
      let u = -1, ud = Infinity;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < ud) { ud = dist[i]; u = i; }
      if (u < 0 || u === to) break;
      done[u] = true;
      for (const v of this.adj[u]) {
        const w = Math.hypot(this.nodes[u].x - this.nodes[v].x, this.nodes[u].z - this.nodes[v].z);
        if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
      }
    }
    const out = [];
    for (let v = to; v >= 0; v = prev[v]) { out.unshift(v); if (v === from) break; }
    return out[0] === from ? out : [from, to];
  }
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

// ---------- scenery pieces ----------
function palm(rand) {
  const g = new Geo();
  const lean = (rand() - 0.5) * 0.5, dir = rand() * TAU;
  const lx = Math.cos(dir), lz = Math.sin(dir);
  let x = 0, z = 0, y = 0;
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const k = (i / segs) ** 1.6;
    const nx = lx * lean * 4 * k, nz = lz * lean * 4 * k;
    g.add(cylinder(0.17, 0.21, 0.95, 6, i % 2 ? C('trunk') : hex('#806046'), { x: nx, y, z: nz }));
    x = nx; z = nz; y += 0.9;
  }
  const leaf = withMat(rand() < 0.5 ? C('leaf') : C('leafLight'), MAT.foliage);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + rand() * 0.3;
    g.place(box(2.7, 0.07, 0.55, leaf, { x: 1.35 }), x, y + 0.15, z, a, 0, -0.35 - rand() * 0.2);
  }
  for (let i = 0; i < 3; i++) g.add(sphere(0.17, 0, hex('#6b4a2a'), { x: x + Math.cos(i * 2.1) * 0.25, y: y - 0.1, z: z + Math.sin(i * 2.1) * 0.25 }));
  return g;
}

function roundTree(rand) {
  const g = new Geo();
  const h = 1.4 + rand() * 0.8, r = 1.3 + rand() * 0.7;
  g.add(cylinder(0.2, 0.28, h + 0.4, 6, C('trunk')));
  const leaf = mix(C('leaf'), C('leafLight'), rand());
  const canopy = new Geo();
  canopy.add(sphere(r, 1, leaf, { y: h + r * 0.7, jitter: 0.16, seed: Math.floor(rand() * 1e6), squash: 0.9 }));
  canopy.add(sphere(r * 0.6, 1, mix(leaf, C('leafLight'), 0.4), { x: r * 0.5, y: h + r * 1.1, z: r * 0.2, jitter: 0.2, seed: Math.floor(rand() * 1e6) }));
  g.add(canopy.material(MAT.foliage));
  return g;
}

function rock(rand, s) {
  return sphere(s, 1, mix(C('rock'), hex('#9b9086'), rand()), { y: s * 0.35, jitter: 0.25, squash: 0.7, seed: Math.floor(rand() * 1e6), smooth: false });
}

function bush(rand) {
  return sphere(0.7 + rand() * 0.4, 1, mix(C('leaf'), C('leafLight'), rand()), { y: 0.45, jitter: 0.22, squash: 0.75, seed: Math.floor(rand() * 1e6) }).material(MAT.foliage);
}

function tuft(rand) {
  const g = new Geo();
  const col = withMat(mix(C('leaf'), C('paddyLight'), rand()), MAT.foliage);
  for (let i = 0; i < 3; i++) {
    const a = rand() * Math.PI, h = 0.35 + rand() * 0.35, w = 0.09;
    const dx = Math.cos(a) * w, dz = Math.sin(a) * w, lean = (rand() - 0.5) * 0.25;
    g.tri([-dx, 0, -dz], [dx, 0, dz], [lean, h, lean * 0.5], col, [0, h * 0.3, 0.3]);
  }
  return g;
}

function lamp(g, col, x, z, f) {
  g.add(cylinder(0.09, 0.12, 3.8, 6, C('slateDark'), { x, z }));
  // a lantern: the glass shows from above, so it reads (and blooms) at night
  g.add(box(0.44, 0.26, 0.44, withMat(hex('#ffe3a8'), MAT.lamp), { x, y: 3.9, z }));
  g.add(box(0.3, 0.08, 0.3, C('slateDark'), { x, y: 4.07, z }));
  g.add(box(0.5, 0.05, 0.5, C('slateDark'), { x, y: 3.76, z }));
  col.circle(x, z, 0.3);
  f.lamps.push([x, 3.5, z]);
}

// Stone paving laid in rings, with darker grout showing between the tiles.
function paving(g, cx, cz, r, rand, tile = 2.4) {
  g.add(disc(r, 64, hex('#4d2a1f'), { x: cx, y: 0.016, z: cz }));
  const stones = [hex('#97503a'), hex('#8a4834'), hex('#a2583f'), hex('#7f4230'), hex('#9b543c')];
  const rings = Math.ceil(r / tile);
  const below = [cx, -1, cz];
  for (let i = 0; i < rings; i++) {
    const r0 = i * tile + 0.07, r1 = Math.min(r, (i + 1) * tile) - 0.07;
    if (r1 <= r0) continue;
    const n = Math.max(5, Math.round((Math.PI * (r0 + r1)) / tile));
    const off = rand() * TAU;
    const gap = 0.07 / Math.max(r0, 0.6);
    for (let j = 0; j < n; j++) {
      const a0 = off + (j / n) * TAU + gap, a1 = off + ((j + 1) / n) * TAU - gap;
      const p = (rr, aa) => [cx + Math.cos(aa) * rr, 0.024, cz + Math.sin(aa) * rr];
      g.quad(p(r0, a0), p(r1, a0), p(r1, a1), p(r0, a1), stones[Math.floor(rand() * stones.length)], below);
    }
  }
}

// ---------- landmarks ----------
function pavilion(g, col, cx, cz, f) {
  g.add(cylinder(6.1, 6.5, 0.5, 24, C('stone'), { x: cx, z: cz }));
  for (let i = 0; i < 8; i++) {
    const [px, pz] = polar(i * 45 + 22.5, 5.1);
    g.add(cylinder(0.32, 0.36, 4.2, 8, C('chalk'), { x: cx + px, y: 0.5, z: cz + pz }));
  }
  g.add(cylinder(6.9, 6.9, 0.35, 24, C('lateriteDark'), { x: cx, y: 4.7, z: cz }));
  g.add(cylinder(2.2, 7.2, 1.7, 24, C('roofTile'), { x: cx, y: 5.05, z: cz, sideFn: (i) => (i % 2 ? C('roofTile') : hex('#a44d33')) }));
  g.add(cylinder(0.5, 2.2, 1.1, 12, C('lateriteDark'), { x: cx, y: 6.75, z: cz }));
  g.add(sphere(0.35, 1, C('marigold'), { x: cx, y: 8.05, z: cz }));
  col.circle(cx, cz, 6.6, 'about');
  f.hologram = { x: cx, y: 2.5, z: cz };
  return 9;
}

function companyBuilding(g, col, bx, bz, h, accent, flagship, f) {
  g.add(block(8, 0.5, 8, C('slate'), { x: bx, z: bz }));
  g.add(block(7, h, 7, C('chalk'), { x: bx, y: 0.5, z: bz }));
  const glass = withMat(C('glass'), MAT.glass);
  for (let y = 2.2; y < h - 0.6; y += 2.5) {
    g.add(box(6.0, 1.15, 0.12, glass, { x: bx, y: y + 0.5, z: bz + 3.53 }));
    g.add(box(6.0, 1.15, 0.12, glass, { x: bx, y: y + 0.5, z: bz - 3.53 }));
    g.add(box(0.12, 1.15, 6.0, glass, { x: bx + 3.53, y: y + 0.5, z: bz }));
    g.add(box(0.12, 1.15, 6.0, glass, { x: bx - 3.53, y: y + 0.5, z: bz }));
  }
  g.add(block(7.4, 0.55, 7.4, accent, { x: bx, y: h + 0.5, z: bz }));
  g.add(block(1.8, 2.1, 0.2, C('ink'), { x: bx, y: 0.5, z: bz + 3.55 }));
  g.add(box(5.2, 0.7, 0.16, accent, { x: bx, y: 2.9, z: bz + 3.6 }));
  if (flagship) {
    g.add(block(4.6, 1.2, 4.6, C('chalk'), { x: bx, y: h + 1.05, z: bz }));
    g.add(cylinder(0.12, 0.12, 3.2, 6, C('slateDark'), { x: bx, y: h + 2.25, z: bz }));
    f.beacons.push({ x: bx, y: h + 5.6, z: bz, color: P.marigold });
  } else {
    g.add(block(2.2, 1, 2.2, C('slate'), { x: bx + 1.6, y: h + 1.05, z: bz - 1.2 }));
  }
  col.box(bx, bz, 4, 4, 'building');
}

function launchpad(g, col, cx, cz, f) {
  g.add(cylinder(7, 7.4, 0.5, 28, C('slate'), { x: cx, z: cz }));
  g.add(ring(3.1, 3.6, 28, C('marigold'), { x: cx, y: 0.51, z: cz }));
  for (let i = 0; i < 8; i++) {
    const [px, pz] = polar(i * 45, 5.4);
    g.add(box(0.9, 0.06, 0.3, C('chalk'), { x: cx + px, y: 0.52, z: cz + pz }));
  }
  const tx = cx + 3.8, tz = cz - 2.2;
  g.add(block(1.6, 13.5, 1.6, C('slateDark'), { x: tx, y: 0.5, z: tz }));
  for (let y = 2; y < 13; y += 2.2) g.add(box(1.9, 0.25, 1.9, C('marigold'), { x: tx, y: y + 0.5, z: tz }));
  g.add(box(3.2, 0.35, 0.5, C('slateDark'), { x: tx - 1.8, y: 9.5, z: tz + 0.6 }));
  col.circle(cx, cz, 7.5, 'pad');
  f.rocket = { x: cx, y: 0.5, z: cz };
  return 16;
}

function dataCenter(g, col, cx, cz, f) {
  g.add(block(17, 0.3, 13, C('slate'), { x: cx, z: cz }));
  const rack = hex('#2b3036');
  for (const oz of [-4, 0, 4]) {
    for (const ox of [-5.7, -1.9, 1.9, 5.7]) {
      const x = cx + ox, z = cz + oz;
      g.add(block(2.6, 3.3, 1.5, rack, { x, y: 0.3, z, top: hex('#3a4047') }));
      g.add(box(2.7, 0.18, 1.6, C('chalk'), { x, y: 3.69, z }));
      for (let c = 0; c < 2; c++) {
        for (let r = 0; r < 5; r++) {
          f.leds.push({ x: x - 0.55 + c * 1.1, y: 0.9 + r * 0.5, z: z + 0.78, seed: f.leds.length });
        }
      }
    }
  }
  for (const ox of [-6.5, 6.5]) {
    g.add(cylinder(1.5, 1.9, 4.4, 14, C('chalk'), { x: cx + ox, y: 0.3, z: cz - 8.6 }));
    g.add(cylinder(1.2, 1.2, 0.3, 14, C('slateDark'), { x: cx + ox, y: 4.7, z: cz - 8.6 }));
  }
  col.box(cx, cz, 8.7, 6.7, 'datacenter');
  col.circle(cx - 6.5, cz - 8.6, 2.1);
  col.circle(cx + 6.5, cz - 8.6, 2.1);
  return 7;
}

function badgeGarden(g, col, cx, cz, count, openDeg, f) {
  g.add(disc(7.8, 28, C('paddyLight'), { x: cx, y: 0.03, z: cz }));
  const rand = rng(77);
  for (let a = 0; a < 360; a += 14) {
    const diff = Math.abs(((a - openDeg + 540) % 360) - 180);
    if (diff < 26) continue;
    const [px, pz] = polar(a, 7.6);
    g.add(sphere(0.9, 1, mix(C('leaf'), C('leafLight'), rand()), { x: cx + px, y: 0.6, z: cz + pz, jitter: 0.2, squash: 0.8, seed: a }).material(MAT.foliage));
  }
  const n = Math.max(3, Math.min(12, count));
  for (let i = 0; i < n; i++) {
    const [px, pz] = polar((i / n) * 360 + 15, 4.6);
    g.add(cylinder(0.42, 0.55, 1.15, 8, C('chalk'), { x: cx + px, z: cz + pz }));
    f.badges.push({ x: cx + px, y: 2.1, z: cz + pz, phase: i * 0.7 });
  }
  g.add(cylinder(0.9, 1.1, 0.6, 12, C('chalk'), { x: cx, z: cz }));
  col.circle(cx, cz, 8.1, 'garden');
  return 6;
}

function podium(g, col, cx, cz) {
  const steps = [[0, 2.1], [-2.5, 1.5], [2.5, 1.0]];
  for (const [ox, h] of steps) {
    g.add(block(2.4, h, 2.4, C('chalk'), { x: cx + ox, z: cz, top: C('stone') }));
    g.add(box(2.42, 0.18, 2.42, C('marigold'), { x: cx + ox, y: h - 0.25, z: cz }));
    trophy(g, cx + ox, h, cz, h > 2 ? 1.25 : 1);
  }
  for (const ox of [-5.6, 5.6]) {
    g.add(cylinder(0.5, 0.6, 1.1, 8, C('chalk'), { x: cx + ox, z: cz + 0.8 }));
    trophy(g, cx + ox, 1.1, cz + 0.8, 0.8);
  }
  g.add(block(0.5, 5.6, 0.5, C('ink'), { x: cx - 4.2, z: cz - 2.4 }));
  g.add(block(0.5, 5.6, 0.5, C('ink'), { x: cx + 4.2, z: cz - 2.4 }));
  g.add(box(9.4, 0.6, 0.6, C('marigold'), { x: cx, y: 5.7, z: cz - 2.4 }));
  col.box(cx, cz - 0.4, 6.4, 2.6, 'podium');
  return 8;
}

function trophy(g, x, y, z, s) {
  const gold = withMat(hex('#e8b84a', 0.08), MAT.paint);
  g.add(box(0.7 * s, 0.25 * s, 0.7 * s, C('slateDark'), { x, y: y + 0.12 * s, z }));
  g.add(cylinder(0.1 * s, 0.16 * s, 0.45 * s, 6, gold, { x, y: y + 0.25 * s, z }));
  g.add(cylinder(0.5 * s, 0.18 * s, 0.75 * s, 10, gold, { x, y: y + 0.7 * s, z }));
  g.add(box(0.12 * s, 0.4 * s, 0.12 * s, gold, { x: x + 0.52 * s, y: y + 1.05 * s, z }));
  g.add(box(0.12 * s, 0.4 * s, 0.12 * s, gold, { x: x - 0.52 * s, y: y + 1.05 * s, z }));
}

function campus(g, col, cx, cz) {
  g.add(block(15, 0.6, 9.5, C('stone'), { x: cx, z: cz }));
  g.add(block(13, 5.6, 7, C('chalk'), { x: cx, y: 0.6, z: cz - 0.6 }));
  g.add(roof(13.6, 2.4, 7.6, C('roofTile'), { x: cx, y: 6.2, z: cz - 0.6, gable: C('chalk') }));
  for (let i = 0; i < 6; i++) g.add(cylinder(0.34, 0.38, 5.2, 10, C('chalk'), { x: cx - 5.2 + i * 2.08, y: 0.6, z: cz + 3.6 }));
  g.add(box(13, 0.6, 1.2, C('chalk'), { x: cx, y: 6.0, z: cz + 3.6 }));
  for (let i = 0; i < 3; i++) g.add(box(4 - i * 0.6, 0.3, 0.6, hex('#d6c5ab'), { x: cx, y: 0.15 + i * 0.3, z: cz + 4.9 - i * 0.6 }));
  for (let i = 0; i < 4; i++) g.add(box(1.6, 1.6, 0.1, withMat(C('glass'), MAT.glass), { x: cx - 4.5 + i * 3, y: 3, z: cz + 2.95 }));
  const tx = cx + 9.6, tz = cz - 1;
  g.add(block(3.2, 11, 3.2, C('chalk'), { x: tx, z: tz }));
  g.place(cylinder(1.1, 1.1, 0.15, 16, C('ink'), { y: -0.075 }), tx, 8.3, tz + 1.62, 0, Math.PI / 2);
  g.add(box(0.12, 0.7, 0.05, C('chalk'), { x: tx, y: 8.65, z: tz + 1.74 }));
  g.add(cylinder(0, 2.4, 3.2, 4, C('roofTile'), { x: tx, y: 11, z: tz, angle: Math.PI / 4 }));
  col.box(cx, cz, 7.5, 5.2, 'campus');
  col.box(tx, tz, 1.8, 1.8, 'tower');
  return 10;
}

function workshop(g, col, cx, cz) {
  g.add(block(8.5, 4.2, 6.4, C('chalk'), { x: cx - 3, z: cz }));
  g.add(roof(9.1, 1.4, 7, C('roofTile'), { x: cx - 3, y: 4.2, z: cz }));
  for (let i = 0; i < 6; i++) g.add(box(4.4, 0.42, 0.12, i % 2 ? C('slate') : hex('#d8d2c6'), { x: cx - 3, y: 0.4 + i * 0.5, z: cz + 3.24 }));
  // a giant circuit board, a nod to PCB and VLSI work
  const bx = cx + 5, bz = cz + 0.5;
  g.add(block(7, 0.35, 5.6, hex('#2f7d55'), { x: bx, z: bz }));
  const chips = [[-1.6, -1], [1.4, 1], [1.6, -1.4], [-1.8, 1.4]];
  for (const [ox, oz] of chips) {
    g.add(block(1.5, 0.35, 1.2, hex('#22242c'), { x: bx + ox, y: 0.35, z: bz + oz }));
    for (let p = 0; p < 4; p++) {
      g.add(box(0.12, 0.08, 0.3, hex('#c9ccd2'), { x: bx + ox - 0.55 + p * 0.37, y: 0.38, z: bz + oz + 0.72 }));
      g.add(box(0.12, 0.08, 0.3, hex('#c9ccd2'), { x: bx + ox - 0.55 + p * 0.37, y: 0.38, z: bz + oz - 0.72 }));
    }
  }
  const trace = hex('#e8b33a', 0.3);
  g.add(box(3.2, 0.03, 0.1, trace, { x: bx, y: 0.37, z: bz }));
  g.add(box(0.1, 0.03, 2.4, trace, { x: bx - 0.2, y: 0.37, z: bz + 0.2 }));
  g.add(box(2.4, 0.03, 0.1, trace, { x: bx + 0.4, y: 0.37, z: bz - 2.1 }));
  g.add(box(0.1, 0.03, 1.4, trace, { x: bx + 2.9, y: 0.37, z: bz + 1.6 }));
  for (let i = 0; i < 3; i++) g.add(block(1, 1, 1, hex('#b8875a'), { x: cx - 8.6, y: i === 2 ? 1 : 0, z: cz + 2.6 - (i === 1 ? 1.1 : 0) }));
  col.box(cx - 3, cz, 4.6, 3.6, 'garage');
  col.box(bx, bz, 3.7, 3, 'pcb');
  col.box(cx - 8.6, cz + 2, 0.7, 1.2);
  return 8;
}

function amphitheater(g, col, cx, cz, flags, facingDeg) {
  g.add(cylinder(3.3, 3.5, 0.6, 20, C('chalk'), { x: cx, z: cz }));
  g.add(block(0.9, 1.2, 0.6, C('ink'), { x: cx, y: 0.6, z: cz }));
  const tiers = [[6, 0.45], [7.4, 0.9], [8.8, 1.35]];
  for (const [r, h] of tiers) {
    for (let a = -100; a <= 100; a += 12) {
      const deg = facingDeg + 180 + a;
      const [px, pz] = polar(deg, r);
      g.place(block(1.4, h, 2.1, a % 24 === 0 ? C('laterite') : hex('#8a4834')), cx + px, 0, cz + pz, -rad(deg));
    }
  }
  const colors = [P.marigold, P.teal, P.laterite, P.kasavu, '#5f8f7a', '#c98a3b'];
  flags.forEach((_, i) => {
    const deg = facingDeg + 180 - 60 + (120 * i) / Math.max(1, flags.length - 1);
    const [px, pz] = polar(deg, 10.6);
    g.add(cylinder(0.08, 0.1, 5.2, 6, C('slateDark'), { x: cx + px, z: cz + pz }));
    g.add(box(1.5, 0.9, 0.06, hex(colors[i % colors.length], 0.1), { x: cx + px + 0.78, y: 4.6, z: cz + pz }));
  });
  col.circle(cx, cz, 9.8, 'amphi');
  return 11;
}

function signalTower(g, col, cx, cz, f) {
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const r0 = 2.3 - i * 0.36, r1 = 2.3 - (i + 1) * 0.36;
    g.add(cylinder(r1, r0, 3, 4, i % 2 ? C('chalk') : hex('#c2502f'), { x: cx, y: i * 3, z: cz, angle: Math.PI / 4 }));
  }
  g.add(cylinder(0.08, 0.08, 2.2, 6, C('slateDark'), { x: cx, y: 15, z: cz }));
  g.place(cylinder(1.4, 1.4, 0.25, 16, C('chalk')), cx + 0.2, 10.5, cz + 0.9, 0, 1.1);
  f.beacons.push({ x: cx, y: 17.5, z: cz, color: '#e5484d' });
  f.towerRings = { x: cx, z: cz };
  const mx = cx + 4.2, mz = cz + 3.2;
  const postRed = withMat(hex('#c8202b'), MAT.paint);
  g.add(cylinder(0.55, 0.6, 0.25, 14, C('slateDark'), { x: mx, z: mz }));
  g.add(cylinder(0.48, 0.48, 1.5, 14, postRed, { x: mx, y: 0.25, z: mz }));
  g.add(sphere(0.5, 1, postRed, { x: mx, y: 1.75, z: mz, squash: 0.55 }));
  g.add(box(0.5, 0.08, 0.06, C('slateDark'), { x: mx, y: 1.4, z: mz + 0.48 }));
  col.circle(cx, cz, 2.8, 'tower');
  col.circle(mx, mz, 0.8, 'mailbox');
  return 19;
}

// A wedge ramp: up-slope with hazard stripes, a short back slope.
function buildRamp(g, r) {
  const fx = Math.sin(r.heading), fz = Math.cos(r.heading);
  const lx = Math.cos(r.heading), lz = -Math.sin(r.heading);
  const P = (u, v, y) => [r.sx + fx * u + lx * v, y, r.sz + fz * u + lz * v];
  const under = P(r.len * 0.6, 0, -1);
  const hw = r.w / 2, N = 8;
  for (let i = 0; i < N; i++) {
    const u0 = (r.len * i) / N, u1 = (r.len * (i + 1)) / N;
    const col = i % 2 ? C('ink') : C('marigold');
    g.quad(P(u0, -hw, (r.h * u0) / r.len), P(u0, hw, (r.h * u0) / r.len), P(u1, hw, (r.h * u1) / r.len), P(u1, -hw, (r.h * u1) / r.len), col, under);
  }
  g.quad(P(r.len, -hw, r.h), P(r.len, hw, r.h), P(r.len + r.back, hw, 0), P(r.len + r.back, -hw, 0), C('laterite'), under);
  const inside = P(r.len * 0.75, 0, r.h * 0.3);
  for (const v of [-hw, hw]) g.tri(P(0, v, 0), P(r.len, v, r.h), P(r.len + r.back, v, 0), C('lateriteDark'), inside);
}

// Ground height for the rover (ramps rise out of the flat island).
export function groundHeight(ramps, x, z) {
  let h = seaBed(Math.hypot(x, z));
  for (const r of ramps) {
    const dx = x - r.sx, dz = z - r.sz;
    const u = dx * Math.sin(r.heading) + dz * Math.cos(r.heading);
    const v = dx * Math.cos(r.heading) - dz * Math.sin(r.heading);
    if (Math.abs(v) > r.w / 2 || u < 0 || u > r.len + r.back) continue;
    h = Math.max(h, u <= r.len ? (r.h * u) / r.len : r.h * (1 - (u - r.len) / r.back));
  }
  return h;
}

function bowlingLane(g, col) {
  const x0 = -21.5, x1 = -40.6, cz = 0, len = x0 - x1;
  const wood = [hex('#c9955b'), hex('#bb8650'), hex('#d1a066')];
  for (let i = 0; i < 6; i++) {
    g.add(block(len, 0.06, 0.5, withMat(wood[i % 3], MAT.paint), { x: (x0 + x1) / 2, z: cz - 1.25 + i * 0.5 }));
  }
  g.add(block(len, 0.04, 0.45, C('slateDark'), { x: (x0 + x1) / 2, z: cz - 1.75 }));
  g.add(block(len, 0.04, 0.45, C('slateDark'), { x: (x0 + x1) / 2, z: cz + 1.75 }));
  for (let i = 0; i < 5; i++) g.add(cylinder(0, 0.12, 0.02, 3, C('ink'), { x: x0 - 4 - i * 0.5, y: 0.065, z: cz - 1 + i * 0.5 }));
  g.add(block(0.5, 1.4, 4.6, C('laterite'), { x: x1 - 0.3, z: cz }));
  g.add(block(0.6, 0.3, 4.6, C('marigold'), { x: x1 - 0.3, y: 1.4, z: cz }));
  col.box(x1 - 0.3, cz, 0.3, 2.3, 'backstop');
}

// ---------- assembly ----------
export function buildWorld(content) {
  const rand = rng(2026);
  const g = new Geo();
  const col = new Colliders(8);
  const graph = new Graph();
  const f = { leds: [], badges: [], beacons: [], lamps: [], hologram: null, rocket: null, towerRings: null, pond: null, boat: null, falls: null, spring: null, mouth: null };
  const zones = [];
  const keepOut = [];
  const roads = [];

  // Terrain
  const below = [0, -1, 0];
  const greens = [C('paddy'), C('paddyDark'), C('paddyLight')];
  const RINGS = 18, SEG = 120;
  const lawn = withMat(mix(greens[0], greens[2], 0.12), MAT.ground);
  for (let i = 0; i < RINGS; i++) {
    const r0 = (LAND_R * i) / RINGS, r1 = (LAND_R * (i + 1)) / RINGS;
    for (let j = 0; j < SEG; j++) {
      const a0 = (j / SEG) * TAU, a1 = ((j + 1) / SEG) * TAU;
      const p00 = [Math.cos(a0) * r0, 0, Math.sin(a0) * r0], p01 = [Math.cos(a1) * r0, 0, Math.sin(a1) * r0];
      const p10 = [Math.cos(a0) * r1, 0, Math.sin(a0) * r1], p11 = [Math.cos(a1) * r1, 0, Math.sin(a1) * r1];
      // one lawn colour; the shader paints soft patches of lush and sun-dried grass
      g.tri(p00, p10, p11, lawn, below);
      g.tri(p00, p11, p01, lawn, below);
    }
  }
  // The beach: dry sand up top, darker wet sand where the waves wash in
  {
    const radii = [LAND_R, 73.7, 74.4, 75.1, 75.8, 76.5, 77.3, 78.2, 79.5, 81, 83, 86, 90];
    const dry = [withMat(C('sand'), MAT.ground), withMat(hex('#ead6ab'), MAT.ground)], wet = [withMat(hex('#c4a97c'), MAT.ground), withMat(hex('#bfa477'), MAT.ground)];
    for (let i = 0; i < radii.length - 1; i++) {
      const r0 = radii[i], r1 = radii[i + 1], y0 = seaBed(r0), y1 = seaBed(r1);
      for (let j = 0; j < SEG; j++) {
        const a0 = (j / SEG) * TAU, a1 = ((j + 1) / SEG) * TAU;
        const P0 = (r, y, a) => [Math.cos(a) * r, y, Math.sin(a) * r];
        const pick = () => ((y0 + y1) / 2 > SEA_LEVEL + 0.06 ? dry[Math.floor(rand() * 2)] : wet[Math.floor(rand() * 2)]);
        g.tri(P0(r0, y0, a0), P0(r1, y1, a0), P0(r1, y1, a1), pick(), below);
        g.tri(P0(r0, y0, a0), P0(r1, y1, a1), P0(r0, y0, a1), pick(), below);
      }
    }
    // shells and pebbles on the sand
    for (let i = 0; i < 70; i++) {
      const a = rand() * TAU, r = LAND_R + 0.4 + rand() * 2.6;
      g.add(box(0.12, 0.05, 0.09, rand() < 0.5 ? hex('#f7efe2') : hex('#d8b9a0'), { x: Math.cos(a) * r, y: seaBed(r) + 0.02, z: Math.sin(a) * r }));
    }
  }
  const groundEnd = g.data.length; // everything after this sits on the ground

  // Plaza with the name
  paving(g, PLAZA.x, PLAZA.z, PLAZA.r, rand);
  g.add(ring(PLAZA.r - 0.8, PLAZA.r, 64, C('marigold'), { x: PLAZA.x, y: 0.03, z: PLAZA.z }));
  g.add(ring(PLAZA.r, PLAZA.r + 0.5, 64, C('lateriteDark'), { x: PLAZA.x, y: 0.03, z: PLAZA.z }));
  keepOut.push({ x: PLAZA.x, z: PLAZA.z, r: PLAZA.r + 2 });

  // Ring road and its graph nodes
  const ringNodes = [];
  for (let i = 0; i < 36; i++) ringNodes.push(graph.add(...polar(i * 10, RING_R)));
  for (let i = 0; i < 36; i++) graph.link(ringNodes[i], ringNodes[(i + 1) % 36]);
  const ringPts = [];
  for (let i = 0; i <= 120; i++) ringPts.push(polar(i * 3, RING_R));
  g.add(strip(ringPts, 5.2, C('slate'), 0.03));
  for (let i = 0; i < 120; i += 2) {
    g.add(strip([polar(i * 3, RING_R), polar(i * 3 + 2.2, RING_R)], 0.28, C('line'), 0.036));
  }
  for (const rr of [RING_R - 2.75, RING_R + 2.75]) {
    const pts = [];
    for (let i = 0; i <= 120; i++) pts.push(polar(i * 3, rr));
    g.add(strip(pts, 0.35, hex('#d9cdb8'), 0.045));
  }
  const ringNodeAt = (deg) => ringNodes[((Math.round(deg / 10) % 36) + 36) % 36];
  const road = (a, b, w = 4.6, y = 0.033) => {
    g.add(strip([a, b], w, C('slate'), y));
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let t = 1.5; t < len - 1.5; t += 4) {
      const k0 = t / len, k1 = Math.min(1, (t + 2) / len);
      g.add(strip([[a[0] + (b[0] - a[0]) * k0, a[1] + (b[1] - a[1]) * k0], [a[0] + (b[0] - a[0]) * k1, a[1] + (b[1] - a[1]) * k1]], 0.26, C('line'), y + 0.005));
    }
    roads.push([a, b]);
  };

  // Spawn and the two plaza roads
  const spawn = { x: 0, z: 14, heading: Math.PI };
  const nSpawn = graph.add(spawn.x, spawn.z);
  const nPlazaN = graph.add(0, -21);
  const nPlazaS = graph.add(0, PLAZA.z + PLAZA.r);
  graph.link(nSpawn, nPlazaN);
  graph.link(nSpawn, nPlazaS);
  graph.link(nPlazaN, ringNodeAt(270));
  graph.link(nPlazaS, ringNodeAt(90));
  road([0, PLAZA.z - PLAZA.r + 0.3], [0, -RING_R + 1]);
  road([0, PLAZA.z + PLAZA.r - 0.3], [0, RING_R - 1]);

  // ----- Work: the skyline avenue -----
  const work = content.experience.filter((e) => e.district === 'work');
  const slots = [0, 1, -1, 2, -2, 3, -3];
  const spacing = 11.5;
  const accents = [C('marigold'), C('teal'), C('laterite'), hex('#5f8f7a'), hex('#c98a3b'), C('ink'), hex('#7a8f5a')];
  const widest = Math.max(0, ...work.map((_, i) => Math.abs(slots[i] ?? 0)));
  const avenueHalf = Math.max(20, widest * spacing + 7);
  road([-avenueHalf, AVENUE_Z], [avenueHalf, AVENUE_Z], 5);
  const nAveW = graph.add(-avenueHalf, AVENUE_Z), nAveE = graph.add(avenueHalf, AVENUE_Z);
  const westRing = Math.round((Math.atan2(AVENUE_Z, -avenueHalf) * 180) / Math.PI);
  const eastRing = Math.round((Math.atan2(AVENUE_Z, avenueHalf) * 180) / Math.PI);
  road([-avenueHalf, AVENUE_Z], polar(westRing, RING_R));
  road([avenueHalf, AVENUE_Z], polar(eastRing, RING_R));
  graph.link(nAveW, ringNodeAt(westRing));
  graph.link(nAveE, ringNodeAt(eastRing));
  const aveStops = [];
  work.forEach((e, i) => {
    const bx = slots[i] * spacing;
    const years = tenureYears(e.roles);
    const h = i === 0 ? 20 : Math.max(8.5, Math.min(16, 8 + years * 1.5));
    companyBuilding(g, col, bx, BUILDING_Z, h, accents[i % accents.length], i === 0, f);
    const node = graph.add(bx, AVENUE_Z);
    aveStops.push({ node, x: bx });
    zones.push({
      id: `work-${i}`, kind: 'company', title: e.short || e.company, data: e,
      x: bx, z: AVENUE_Z - 4, r: 6.2, approach: [bx, AVENUE_Z], node, label: [bx, h + 3.2, BUILDING_Z],
    });
    keepOut.push({ x: bx, z: BUILDING_Z, r: 6.5 });
  });
  const aveNodes = [nAveW, ...aveStops.sort((a, b) => a.x - b.x).map((s) => s.node), nAveE];
  for (let i = 0; i < aveNodes.length - 1; i++) graph.link(aveNodes[i], aveNodes[i + 1]);
  const ringTop = ringNodeAt(270);
  graph.link(ringTop, graph.nearest(0, AVENUE_Z, (i) => aveNodes.includes(i)));
  keepOut.push({ rect: [-avenueHalf - 2, BUILDING_Z - 6, avenueHalf + 2, AVENUE_Z + 4] });

  // ----- Radial districts -----
  const byDistrict = (d) => content.experience.filter((e) => e.district === d);
  const radial = [
    { id: 'projects', angle: -45, show: content.projects?.length, title: 'Projects', build: (x, z) => launchpad(g, col, x, z, f) },
    { id: 'skills', angle: -12, show: content.skills?.length, title: 'Skills', build: (x, z) => dataCenter(g, col, x, z, f) },
    { id: 'certifications', angle: 21, show: content.certifications?.length, title: 'Certifications', build: (x, z, a) => badgeGarden(g, col, x, z, content.certifications.length, a + 180, f) },
    { id: 'honors', angle: 54, show: content.honors?.length, title: 'Honors', build: (x, z) => podium(g, col, x, z) },
    { id: 'education', angle: 87, show: content.education?.length || byDistrict('campus').length, title: 'Education', build: (x, z) => campus(g, col, x, z) },
    { id: 'internships', angle: 120, show: byDistrict('internships').length, title: 'Internships', build: (x, z) => workshop(g, col, x, z) },
    { id: 'community', angle: 153, show: byDistrict('community').length, title: 'Community', build: (x, z, a) => amphitheater(g, col, x, z, byDistrict('community'), a + 180) },
    { id: 'contact', angle: 186, show: true, title: 'Contact', build: (x, z) => signalTower(g, col, x, z, f) },
    { id: 'about', angle: 219, show: true, title: 'About', build: (x, z) => pavilion(g, col, x, z, f) },
  ];
  for (const zdef of radial) {
    if (!zdef.show) continue;
    const [x, z] = polar(zdef.angle, ZONE_D);
    const labelY = zdef.build(x, z, zdef.angle) || 8;
    const approach = polar(zdef.angle, APPROACH_D);
    road(polar(zdef.angle, RING_R + 2), approach, 4.4, 0.034);
    paving(g, approach[0], approach[1], 3.4, rand, 1.7);
    g.add(ring(3.1, 3.4, 32, C('marigold'), { x: approach[0], y: 0.03, z: approach[1] }));
    const node = graph.add(...approach);
    graph.link(node, ringNodeAt(zdef.angle));
    const [ax, az] = polar(zdef.angle, (ZONE_D + APPROACH_D) / 2 - 1);
    zones.push({ id: zdef.id, kind: zdef.id, title: zdef.title, x: ax, z: az, r: 9.5, approach, node, label: [x, labelY, z] });
    keepOut.push({ x, z, r: 12 });
    keepOut.push({ x: approach[0], z: approach[1], r: 8 }); // room to turn around
  }

  // Lamps along the ring
  for (let a = 5; a < 360; a += 25) {
    const [x, z] = polar(a, RING_R + 3.7);
    if (roads.some(([p, q]) => distToSegment(x, z, p[0], p[1], q[0], q[1]) < 3.4)) continue;
    if (keepOut.some((k) => !k.rect && Math.hypot(x - k.x, z - k.z) < k.r)) continue;
    if (x > RUNWAY[0] && z > RUNWAY[1] - 1 && z < RUNWAY[3] + 1) continue;
    lamp(g, col, x, z, f);
  }

  // A backwater pond with a little houseboat, and paddy fields inside the ring
  const [px, pz] = polar(135, 30);
  g.add(disc(7.2, 28, C('sand'), { x: px, y: 0.026, z: pz }));
  g.add(disc(6.2, 28, withMat(C('teal'), MAT.water), { x: px, y: 0.062, z: pz })); // clear of the sand even at a wave trough
  for (let i = 0; i < 9; i++) {
    const [rx, rz] = polar(i * 40 + 10, 6.9);
    g.place(rock(rand, 0.35 + rand() * 0.3), px + rx, 0, pz + rz, rand() * TAU);
  }
  col.circle(px, pz, 6.6, 'pond');
  f.boat = { x: px + 0.6, z: pz - 0.4, yaw: 0.4 };
  keepOut.push({ x: px, z: pz, r: 9 });
  f.pond = { x: px, z: pz, r: 7 };
  for (const [a, r] of [[38, 32], [-35, 31], [-145, 31], [70, 33]]) {
    const [fx, fz] = polar(a, r);
    g.add(block(10, 0.06, 7, withMat(hex('#5d7f63'), MAT.water), { x: fx, y: 0.02, z: fz }));
    const rice = withMat(C('rice'), MAT.foliage);
    for (let k = 0; k < 7; k++) for (let j = 0; j < 12; j++) {
      g.add(cylinder(0, 0.16, 0.42, 3, rice, { x: fx - 4.4 + j * 0.8, z: fz - 2.7 + k * 0.9 }));
    }
    g.add(box(10.4, 0.2, 0.35, C('earth'), { x: fx, y: 0.1, z: fz - 3.6 }));
    g.add(box(10.4, 0.2, 0.35, C('earth'), { x: fx, y: 0.1, z: fz + 3.6 }));
    g.add(box(0.35, 0.2, 7.5, C('earth'), { x: fx - 5.1, y: 0.1, z: fz }));
    g.add(box(0.35, 0.2, 7.5, C('earth'), { x: fx + 5.1, y: 0.1, z: fz }));
    keepOut.push({ rect: [fx - 5.5, fz - 4, fx + 5.5, fz + 4] });
  }

  // A spring and a stream that runs down to the beach
  {
    const A = 37;
    const water = withMat(C('teal'), MAT.water);
    const [sx, sz] = polar(A, 64);
    g.add(disc(3.4, 20, C('sand'), { x: sx, y: 0.026, z: sz }));
    g.add(disc(2.9, 20, water, { x: sx, y: 0.064, z: sz }));
    const stream = [];
    for (let r = 64; r <= LAND_R + 0.6; r += 1.5) stream.push(polar(A + Math.sin(r * 0.5) * 1.4, r));
    g.add(strip(stream, 3.0, C('sand'), 0.028));
    g.add(strip(stream, 2.2, water, 0.066));
    const [ux, uz] = [Math.cos(rad(A)), Math.sin(rad(A))];
    const [tx, tz] = [-uz, ux];
    for (let i = 0; i < 8; i++) {
      const r = 65 + rand() * 7.5, side = rand() < 0.5 ? -1 : 1;
      const [bx, bz] = polar(A + Math.sin(r * 0.5) * 1.4, r);
      g.place(rock(rand, 0.3 + rand() * 0.35), bx + tx * side * (1.8 + rand() * 0.6), 0, bz + tz * side * (1.8 + rand() * 0.6), rand() * TAU);
    }
    col.circle(sx, sz, 3.2, 'spring');
    keepOut.push({ x: sx, z: sz, r: 6 });
    for (let r = 64; r <= ISLAND_R; r += 3) { const [bx, bz] = polar(A, r); keepOut.push({ x: bx, z: bz, r: 3.5 }); }
    f.spring = { x: sx, z: sz, r: 2.9 };
    f.mouth = polar(A + Math.sin((LAND_R + 0.6) * 0.5) * 1.4, LAND_R + 2.5);
  }

  // ----- Playground: a jump ramp, a cone slalom and a bowling alley -----
  // The ramp faces east down a clear runway (between the skills and certification
  // landmarks) all the way to the shore, so a boosted jump has room to land.
  const ramps = [{ sx: 18, sz: 4, heading: Math.PI / 2, len: 7.5, back: 3.2, w: 4.8, h: 2.4 }];
  for (const r of ramps) buildRamp(g, r);
  keepOut.push({ rect: RUNWAY });
  const cones = [];
  for (let i = 0; i < 6; i++) cones.push({ kind: 'cone', x: 21 + i * 3.2, z: i % 2 ? -8.4 : -11.6 });
  keepOut.push({ rect: [19, -14, 39, -6] });
  const pins = [];
  const headX = -35;
  for (let k = 0; k < 4; k++) for (let j = 0; j <= k; j++) pins.push({ kind: 'pin', x: headX - k * 1.15, z: (j - k / 2) * 1.1 });
  bowlingLane(g, col);
  keepOut.push({ rect: [-42.5, -3.2, -20, 3.2] });
  f.playground = { ramps, cones, pins, ball: { x: -23.5, z: 0 } };

  // Scenery scatter
  const blocked = (x, z, clear) => {
    const d = Math.hypot(x, z);
    if (d > LAND_R - 1.5) return true;
    if (Math.abs(d - RING_R) < 4.6 + clear) return true;
    for (const [a, b] of roads) if (distToSegment(x, z, a[0], a[1], b[0], b[1]) < 3.6 + clear) return true;
    for (const k of keepOut) {
      if (k.rect) { if (x > k.rect[0] - clear && x < k.rect[2] + clear && z > k.rect[1] - clear && z < k.rect[3] + clear) return true; }
      else if (Math.hypot(x - k.x, z - k.z) < k.r + clear) return true;
    }
    if (Math.hypot(x - spawn.x, z - spawn.z) < 6) return true;
    return !col.free(x, z, clear + 0.4);
  };
  const scatter = (count, clear, place, tries = 30) => {
    let made = 0;
    for (let n = 0; n < count * tries && made < count; n++) {
      const a = rand() * TAU, r = Math.sqrt(rand()) * (LAND_R - 1.5);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (blocked(x, z, clear)) continue;
      place(x, z);
      made++;
    }
  };
  scatter(70, 1.2, (x, z) => { g.place(palm(rand), x, 0, z); col.circle(x, z, 0.45); });
  scatter(60, 1.6, (x, z) => { g.place(roundTree(rand), x, 0, z, rand() * TAU); col.circle(x, z, 0.5); });
  scatter(26, 1.2, (x, z) => { const s = 0.6 + rand() * 1.1; g.place(rock(rand, s), x, 0, z, rand() * TAU); col.circle(x, z, s * 0.85); });
  scatter(70, 0.8, (x, z) => { g.place(bush(rand), x, 0, z); col.circle(x, z, 0.6); });
  scatter(260, 0.2, (x, z) => {
    const c = rand() < 0.55 ? C('flower') : rand() < 0.5 ? C('jasmine') : C('hibiscus');
    for (let k = 0; k < 3; k++) g.add(box(0.18, 0.18, 0.18, c, { x: x + (rand() - 0.5) * 0.8, y: 0.2, z: z + (rand() - 0.5) * 0.8 }));
    g.add(cylinder(0, 0.22, 0.5, 3, withMat(C('leaf'), MAT.foliage), { x, z }));
  });

  scatter(900, 0.1, (x, z) => g.place(tuft(rand), x, 0, z, rand() * TAU));

  // Coconut palms along the beach, leaning out over the water
  {
    let made = 0;
    for (let n = 0; n < 400 && made < 30; n++) {
      const a = rand() * TAU, r = LAND_R + 0.6 + rand() * 1.8;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (x > RUNWAY[0] - 2 && z > RUNWAY[1] - 2 && z < RUNWAY[3] + 2) continue;
      if (keepOut.some((k) => !k.rect && Math.hypot(x - k.x, z - k.z) < k.r)) continue;
      if (!col.free(x, z, 2.2)) continue;
      g.place(palm(rand), x, seaBed(r), z);
      col.circle(x, z, 0.45);
      made++;
    }
  }

  // Far-off islets for depth
  for (let i = 0; i < 5; i++) {
    const a = 20 + i * 72 + rand() * 20, r = 135 + rand() * 30;
    const [x, z] = polar(a, r);
    const y = 0.1 + rand() * 0.4, s = 6 + rand() * 5;
    g.add(cylinder(s, s, 0.6, 16, C('paddy'), { x, y, z }));
    g.add(cylinder(s + 1.4, s + 0.2, 0.8, 16, C('sand'), { x, y: y - 0.62, z }));
    g.place(palm(rand), x + 1, y + 0.6, z - 1);
    g.place(roundTree(rand), x - 2, y + 0.6, z + 1);
  }

  // Autopilot tour: about, the skyline from west to east, then clockwise round the island
  const order = ['about', ...zones.filter((z) => z.kind === 'company').sort((a, b) => a.x - b.x).map((z) => z.id),
    'projects', 'skills', 'certifications', 'honors', 'education', 'internships', 'community', 'contact'];
  const tour = order.map((id) => zones.find((z) => z.id === id)).filter(Boolean);

  return {
    geo: g, sea: buildSea(), grassMask: grassMask(g, groundEnd), colliders: col, zones, tour, graph, spawn, features: f,
    ground: (x, z) => groundHeight(ramps, x, z),
    seaLevel: SEA_LEVEL, shore: SHORE_R,
    boundary: BOUNDARY, radius: ISLAND_R, ringRadius: RING_R, plaza: PLAZA,
  };
}

// Where grass may grow: open lawn, not under roads, paving, water, buildings or
// rocks. Made by marking every flat-ish triangle that sits on the ground.
function grassMask(g, from, N = 320, E = 80) {
  const data = new Uint8Array(N * N);
  const cell = (2 * E) / N;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = -E + (i + 0.5) * cell, z = -E + (j + 0.5) * cell;
      if (Math.hypot(x, z) < LAND_R - 1) data[j * N + i] = 255;
    }
  }
  const d = g.data;
  for (let k = from; k + 32 < d.length; k += 33) {
    if (d[k + 10] === MAT.foliage) continue;
    if (Math.min(d[k + 1], d[k + 12], d[k + 23]) > 2.5) continue;
    const ax = d[k], az = d[k + 2], bx = d[k + 11], bz = d[k + 13], cx = d[k + 22], cz = d[k + 24];
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-4) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) + E) / cell)), i1 = Math.min(N - 1, Math.floor((Math.max(ax, bx, cx) + E) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) + E) / cell)), j1 = Math.min(N - 1, Math.floor((Math.max(az, bz, cz) + E) / cell));
    for (let j = j0; j <= j1; j++) {
      const z = -E + (j + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const x = -E + (i + 0.5) * cell;
        const w0 = ((bx - x) * (cz - z) - (cx - x) * (bz - z)) / area;
        const w1 = ((cx - x) * (az - z) - (ax - x) * (cz - z)) / area;
        if (w0 >= -0.02 && w1 >= -0.02 && w0 + w1 <= 1.02) data[j * N + i] = 0;
      }
    }
  }
  return { size: N, extent: E, data };
}

function monthIndex(s) {
  if (!s) return null;
  if (/present/i.test(s)) return 2026 * 12 + 11;
  const m = s.match(/([A-Za-z]{3})[a-z]*\s+(\d{4})/);
  if (!m) { const y = s.match(/(\d{4})/); return y ? +y[1] * 12 : null; }
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  return +m[2] * 12 + Math.max(0, months.indexOf(m[1].toLowerCase()));
}

function tenureYears(roles) {
  let lo = Infinity, hi = -Infinity;
  for (const r of roles) {
    const a = monthIndex(r.start), b = monthIndex(r.end);
    if (a != null) lo = Math.min(lo, a);
    if (b != null) hi = Math.max(hi, b);
  }
  return Number.isFinite(lo) && Number.isFinite(hi) ? Math.max(0, (hi - lo + 1) / 12) : 1;
}

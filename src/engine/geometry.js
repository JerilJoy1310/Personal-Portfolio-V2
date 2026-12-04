// Flat-shaded, vertex-coloured geometry built in code. No model files to download.
// Vertex layout: position xyz, normal xyz, colour rgb + emissive, material (11 floats).
// Materials: 0 matte, 1 foliage (sways), 2 water, 3 window glass, 4 gloss paint,
// 5 cloud, 6 lamp (glows at night).

import { rng, compose, mat4 } from './math.js';

export const STRIDE = 11;
export const MAT = { matte: 0, foliage: 1, water: 2, glass: 3, paint: 4, cloud: 5, lamp: 6, sea: 7, grass: 8, ground: 9 };

// Tag a colour with a material: withMat(hex('#fff'), MAT.paint)
export const withMat = (col, m) => [col[0], col[1], col[2], col[3] || 0, m];

export class Geo {
  constructor() {
    this.data = [];
    this.count = 0;
  }

  // `hint` is a point inside the solid; normals are flipped to face away from it,
  // so winding order never matters.
  tri(a, b, c, col, hint) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len; ny /= len; nz /= len;
    if (hint) {
      const fx = (a[0] + b[0] + c[0]) / 3 - hint[0];
      const fy = (a[1] + b[1] + c[1]) / 3 - hint[1];
      const fz = (a[2] + b[2] + c[2]) / 3 - hint[2];
      if (fx * nx + fy * ny + fz * nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    }
    const e = col[3] || 0, mt = col[4] || 0;
    const d = this.data;
    d.push(a[0], a[1], a[2], nx, ny, nz, col[0], col[1], col[2], e, mt);
    d.push(b[0], b[1], b[2], nx, ny, nz, col[0], col[1], col[2], e, mt);
    d.push(c[0], c[1], c[2], nx, ny, nz, col[0], col[1], col[2], e, mt);
    this.count += 3;
  }

  quad(a, b, c, d, col, hint) {
    this.tri(a, b, c, col, hint);
    this.tri(a, c, d, col, hint);
  }

  // A triangle with its own normal at each corner, for smooth, rounded shading.
  triN(a, b, c, na, nb, nc, col) {
    const e = col[3] || 0, mt = col[4] || 0;
    const d = this.data;
    for (const [p, n] of [[a, na], [b, nb], [c, nc]]) {
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      d.push(p[0], p[1], p[2], n[0] / l, n[1] / l, n[2] / l, col[0], col[1], col[2], e, mt);
    }
    this.count += 3;
  }

  // Merge another geometry, transformed by m (rotation, translation, uniform scale).
  add(g, m = null) {
    const s = g.data, d = this.data;
    for (let i = 0; i < s.length; i += STRIDE) {
      let x = s[i], y = s[i + 1], z = s[i + 2], nx = s[i + 3], ny = s[i + 4], nz = s[i + 5];
      if (m) {
        const tx = m[0] * x + m[4] * y + m[8] * z + m[12];
        const ty = m[1] * x + m[5] * y + m[9] * z + m[13];
        const tz = m[2] * x + m[6] * y + m[10] * z + m[14];
        const rx = m[0] * nx + m[4] * ny + m[8] * nz;
        const ry = m[1] * nx + m[5] * ny + m[9] * nz;
        const rz = m[2] * nx + m[6] * ny + m[10] * nz;
        const l = Math.hypot(rx, ry, rz) || 1;
        x = tx; y = ty; z = tz; nx = rx / l; ny = ry / l; nz = rz / l;
      }
      d.push(x, y, z, nx, ny, nz, s[i + 6], s[i + 7], s[i + 8], s[i + 9], s[i + 10]);
    }
    this.count += g.count;
    return this;
  }

  // Shortcut: add with a composed transform.
  place(g, x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0, s = 1) {
    return this.add(g, compose(mat4(), x, y, z, yaw, pitch, roll, s));
  }

  // Re-tag every vertex with a material (handy for whole models).
  material(m) {
    for (let i = 10; i < this.data.length; i += STRIDE) this.data[i] = m;
    return this;
  }

  toArray() {
    return new Float32Array(this.data);
  }
}

// Axis-aligned box centred on (x, y, z). Optional per-face colours.
export function box(w, h, d, col, o = {}) {
  const g = new Geo();
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const p = (sx, sy, sz) => [x + sx * hw, y + sy * hh, z + sz * hd];
  const c = [x, y, z];
  const side = o.side || col;
  g.quad(p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1), o.top || col, c);
  g.quad(p(-1, -1, -1), p(-1, -1, 1), p(1, -1, 1), p(1, -1, -1), o.bottom || col, c);
  g.quad(p(1, -1, -1), p(1, -1, 1), p(1, 1, 1), p(1, 1, -1), side, c);
  g.quad(p(-1, -1, -1), p(-1, 1, -1), p(-1, 1, 1), p(-1, -1, 1), side, c);
  g.quad(p(-1, -1, 1), p(-1, 1, 1), p(1, 1, 1), p(1, -1, 1), o.front || col, c);
  g.quad(p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), o.back || col, c);
  return g;
}

// Box with chamfered edges: edges catch the light like a real toy or a real car body.
export function rbox(w, h, d, e, col, o = {}) {
  const g = new Geo();
  const x0 = o.x || 0, y0 = o.y || 0, z0 = o.z || 0;
  const a = w / 2, b = h / 2, c = d / 2;
  e = Math.min(e, a * 0.9, b * 0.9, c * 0.9);
  const P = (x, y, z) => [x0 + x, y0 + y, z0 + z];
  const hint = [x0, y0, z0];
  const top = o.top || col;
  for (const s of [1, -1]) {
    g.quad(P(s * a, -b + e, -c + e), P(s * a, b - e, -c + e), P(s * a, b - e, c - e), P(s * a, -b + e, c - e), col, hint);
    g.quad(P(-a + e, s * b, -c + e), P(a - e, s * b, -c + e), P(a - e, s * b, c - e), P(-a + e, s * b, c - e), s > 0 ? top : col, hint);
    g.quad(P(-a + e, -b + e, s * c), P(a - e, -b + e, s * c), P(a - e, b - e, s * c), P(-a + e, b - e, s * c), o.front && s > 0 ? o.front : col, hint);
  }
  for (const sx of [1, -1]) for (const sy of [1, -1]) {
    g.quad(P(sx * a, sy * (b - e), -c + e), P(sx * (a - e), sy * b, -c + e), P(sx * (a - e), sy * b, c - e), P(sx * a, sy * (b - e), c - e), sy > 0 ? top : col, hint);
  }
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    g.quad(P(sx * a, -b + e, sz * (c - e)), P(sx * (a - e), -b + e, sz * c), P(sx * (a - e), b - e, sz * c), P(sx * a, b - e, sz * (c - e)), col, hint);
  }
  for (const sy of [1, -1]) for (const sz of [1, -1]) {
    g.quad(P(-a + e, sy * b, sz * (c - e)), P(-a + e, sy * (b - e), sz * c), P(a - e, sy * (b - e), sz * c), P(a - e, sy * b, sz * (c - e)), sy > 0 ? top : col, hint);
  }
  for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
    g.tri(P(sx * a, sy * (b - e), sz * (c - e)), P(sx * (a - e), sy * b, sz * (c - e)), P(sx * (a - e), sy * (b - e), sz * c), sy > 0 ? top : col, hint);
  }
  return g;
}

// Solid of revolution from a profile of [radius, height] pairs (pins, cones, bottles).
export function lathe(profile, seg, colFn, o = {}) {
  const g = new Geo();
  const x0 = o.x || 0, y0 = o.y || 0, z0 = o.z || 0;
  const p = (r, h, a) => [x0 + Math.cos(a) * r, y0 + h, z0 + Math.sin(a) * r];
  // outward normal of each profile segment in the (r, h) plane (profile runs bottom to top)
  const segN = [];
  for (let k = 0; k < profile.length - 1; k++) {
    const dr = profile[k + 1][0] - profile[k][0], dh = profile[k + 1][1] - profile[k][1], l = Math.hypot(dr, dh) || 1;
    segN.push([dh / l, -dr / l]);
  }
  // smooth across gentle bends, keep a crease where the outline turns sharply
  const joint = (a, b) => {
    if (!a || !b) return a || b;
    if (a[0] * b[0] + a[1] * b[1] < 0.6) return null;
    const r = a[0] + b[0], h = a[1] + b[1], l = Math.hypot(r, h) || 1;
    return [r / l, h / l];
  };
  for (let k = 0; k < profile.length - 1; k++) {
    const [r0, h0] = profile[k], [r1, h1] = profile[k + 1];
    const col = typeof colFn === 'function' ? colFn(k, (h0 + h1) / 2) : colFn;
    const n0 = (o.smooth !== false && joint(segN[k - 1], segN[k])) || segN[k];
    const n1 = (o.smooth !== false && joint(segN[k], segN[k + 1])) || segN[k];
    const N = (n, a) => [Math.cos(a) * n[0], n[1], Math.sin(a) * n[0]];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      if (r0 < 1e-4) g.triN(p(0, h0, 0), p(r1, h1, a1), p(r1, h1, a0), [0, n0[1] < 0 ? -1 : 1, 0], N(n1, a1), N(n1, a0), col);
      else if (r1 < 1e-4) g.triN(p(r0, h0, a0), p(r0, h0, a1), p(0, h1, 0), N(n0, a0), N(n0, a1), [0, n1[1] < 0 ? -1 : 1, 0], col);
      else {
        g.triN(p(r0, h0, a0), p(r0, h0, a1), p(r1, h1, a1), N(n0, a0), N(n0, a1), N(n1, a1), col);
        g.triN(p(r0, h0, a0), p(r1, h1, a1), p(r1, h1, a0), N(n0, a0), N(n1, a1), N(n1, a0), col);
      }
    }
  }
  return g;
}

// Box standing on y = 0 (handy for buildings).
export function block(w, h, d, col, o = {}) {
  return box(w, h, d, col, { ...o, y: (o.y || 0) + h / 2 });
}

// Cylinder / cone / frustum from y to y + h, faceted.
export function cylinder(rTop, rBottom, h, seg, col, o = {}) {
  const g = new Geo();
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const c = [x, y + h / 2, z];
  const off = o.angle || 0;
  for (let i = 0; i < seg; i++) {
    const a0 = off + (i / seg) * Math.PI * 2, a1 = off + ((i + 1) / seg) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const b0 = [x + c0 * rBottom, y, z + s0 * rBottom], b1 = [x + c1 * rBottom, y, z + s1 * rBottom];
    const t0 = [x + c0 * rTop, y + h, z + s0 * rTop], t1 = [x + c1 * rTop, y + h, z + s1 * rTop];
    const sideCol = o.sideFn ? o.sideFn(i) : col;
    if (o.smooth !== false) {
      // round sides: each edge gets its own outward normal (tilted for cones)
      const k = (rBottom - rTop) / Math.max(h, 1e-6);
      const n0 = [c0, k, s0], n1 = [c1, k, s1];
      if (rTop > 0 && rBottom > 0) { g.triN(b0, b1, t1, n0, n1, n1, sideCol); g.triN(b0, t1, t0, n0, n1, n0, sideCol); }
      else if (rTop > 0) g.triN(b0, t1, t0, n0, n1, n0, sideCol);
      else g.triN(b0, b1, [x, y + h, z], n0, n1, [(c0 + c1) / 2, k, (s0 + s1) / 2], sideCol);
    } else if (rTop > 0 && rBottom > 0) g.quad(b0, b1, t1, t0, sideCol, c);
    else if (rTop > 0) g.tri(b0, t1, t0, sideCol, c);
    else g.tri(b0, b1, [x, y + h, z], sideCol, c);
    if (rTop > 0 && o.capTop !== false) g.tri([x, y + h, z], t0, t1, o.top || col, c);
    if (rBottom > 0 && o.capBottom !== false) g.tri([x, y, z], b1, b0, o.bottom || col, c);
  }
  return g;
}

// Low-poly sphere. `jitter` roughens it into rocks, bushes and clouds.
export function sphere(r, detail, col, o = {}) {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
    [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; });
  let faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  for (let k = 0; k < detail; k++) {
    const cache = new Map();
    const next = [];
    const mid = (a, b) => {
      const key = a < b ? a * 100000 + b : b * 100000 + a;
      if (cache.has(key)) return cache.get(key);
      const va = verts[a], vb = verts[b];
      const m = [(va[0] + vb[0]) / 2, (va[1] + vb[1]) / 2, (va[2] + vb[2]) / 2];
      const l = Math.hypot(m[0], m[1], m[2]);
      verts.push([m[0] / l, m[1] / l, m[2] / l]);
      cache.set(key, verts.length - 1);
      return verts.length - 1;
    };
    for (const [a, b, c] of faces) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }
  const rand = rng(o.seed ?? 1);
  const j = o.jitter || 0, sy = o.squash || 1;
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const pts = verts.map((v) => {
    const k = r * (1 + (rand() * 2 - 1) * j);
    return [x + v[0] * k, y + v[1] * k * sy, z + v[2] * k];
  });
  const g = new Geo();
  const c = [x, y, z];
  // an ellipsoid's surface normal: the unit direction with the squash undone
  const nrm = (i) => [verts[i][0], verts[i][1] / sy, verts[i][2]];
  for (const [a, b, cc] of faces) {
    const fc = typeof col === 'function' ? col((pts[a][1] + pts[b][1] + pts[cc][1]) / 3 - y) : col;
    if (o.smooth === false) g.tri(pts[a], pts[b], pts[cc], fc, c);
    else g.triN(pts[a], pts[b], pts[cc], nrm(a), nrm(b), nrm(cc), fc);
  }
  return g;
}

// Flat ring on the ground (facing up).
export function ring(rIn, rOut, seg, col, o = {}) {
  const g = new Geo();
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const below = [x, y - 1, z];
  const a0 = o.from ?? 0, a1 = o.to ?? Math.PI * 2;
  for (let i = 0; i < seg; i++) {
    const t0 = a0 + ((a1 - a0) * i) / seg, t1 = a0 + ((a1 - a0) * (i + 1)) / seg;
    const p = (r, t) => [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
    g.quad(p(rIn, t0), p(rOut, t0), p(rOut, t1), p(rIn, t1), col, below);
  }
  return g;
}

// Flat disc on the ground (facing up).
export function disc(r, seg, col, o = {}) {
  const g = new Geo();
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const below = [x, y - 1, z];
  for (let i = 0; i < seg; i++) {
    const t0 = (i / seg) * Math.PI * 2, t1 = ((i + 1) / seg) * Math.PI * 2;
    g.tri([x, y, z], [x + Math.cos(t0) * r, y, z + Math.sin(t0) * r], [x + Math.cos(t1) * r, y, z + Math.sin(t1) * r], col, below);
  }
  return g;
}

// Flat strip along a polyline of [x, z] points (roads, paths).
export function strip(points, width, col, y = 0.02) {
  const g = new Geo();
  const hw = width / 2;
  const n = points.length;
  const normal = (a, b) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    return l < 1e-9 ? null : [-dz / l, dx / l];
  };
  // Mitred joints, so curved roads have no slivers of grass showing at the seams.
  const off = [];
  for (let i = 0; i < n; i++) {
    let n1 = i > 0 ? normal(points[i - 1], points[i]) : null;
    let n2 = i < n - 1 ? normal(points[i], points[i + 1]) : null;
    n1 = n1 || n2 || [0, 1];
    n2 = n2 || n1;
    let mx = n1[0] + n2[0], mz = n1[1] + n2[1];
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = n1[0]; mz = n1[1]; } else { mx /= ml; mz /= ml; }
    const cos = Math.max(0.5, mx * n1[0] + mz * n1[1]);
    off.push([(mx * hw) / cos, (mz * hw) / cos]);
  }
  for (let i = 0; i < n - 1; i++) {
    const [x0, z0] = points[i], [x1, z1] = points[i + 1];
    const [ax, az] = off[i], [bx, bz] = off[i + 1];
    g.quad([x0 + ax, y, z0 + az], [x1 + bx, y, z1 + bz], [x1 - bx, y, z1 - bz], [x0 - ax, y, z0 - az], col, [x0, y - 1, z0]);
  }
  return g;
}

// Triangular prism roof: ridge along X, slopes down to ±d/2.
export function roof(w, h, d, col, o = {}) {
  const g = new Geo();
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const hw = w / 2, hd = d / 2;
  const c = [x, y + h / 3, z];
  const A = [x - hw, y, z - hd], B = [x + hw, y, z - hd], C = [x + hw, y, z + hd], D = [x - hw, y, z + hd];
  const E = [x - hw, y + h, z], F = [x + hw, y + h, z];
  g.quad(A, B, F, E, col, c);
  g.quad(D, C, F, E, col, c);
  g.tri(A, E, D, o.gable || col, c);
  g.tri(B, F, C, o.gable || col, c);
  g.quad(A, B, C, D, col, c);
  return g;
}

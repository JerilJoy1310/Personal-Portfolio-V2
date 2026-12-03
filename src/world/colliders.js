// Static obstacles on the ground plane: circles and axis-aligned boxes in a hash grid.

export class Colliders {
  constructor(cell = 8) {
    this.cell = cell;
    this.grid = new Map();
    this.list = [];
    this.stamp = 0;
  }

  #key(ix, iz) {
    return ix * 73856093 ^ iz * 19349663;
  }

  #insert(c, minX, minZ, maxX, maxZ) {
    c.id = this.list.length;
    c.seen = 0;
    this.list.push(c);
    const s = this.cell;
    for (let ix = Math.floor(minX / s); ix <= Math.floor(maxX / s); ix++) {
      for (let iz = Math.floor(minZ / s); iz <= Math.floor(maxZ / s); iz++) {
        const k = this.#key(ix, iz);
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push(c);
      }
    }
  }

  circle(x, z, r, tag) {
    this.#insert({ kind: 0, x, z, r, tag }, x - r, z - r, x + r, z + r);
  }

  box(x, z, hw, hd, tag) {
    this.#insert({ kind: 1, x, z, hw, hd, tag }, x - hw, z - hd, x + hw, z + hd);
  }

  // Is the point (with clearance) free of obstacles? Used when scattering decoration.
  free(x, z, clearance) {
    const hit = { x, z };
    return !this.resolve(hit, clearance, true);
  }

  // Push a circular body out of obstacles. Mutates body.x / body.z.
  // Returns the summed push normal, or null when nothing was touched.
  resolve(body, r, testOnly = false) {
    const s = this.cell;
    this.stamp++;
    let nx = 0, nz = 0, hit = false;
    const ix0 = Math.floor((body.x - r) / s), ix1 = Math.floor((body.x + r) / s);
    const iz0 = Math.floor((body.z - r) / s), iz1 = Math.floor((body.z + r) / s);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const bucket = this.grid.get(this.#key(ix, iz));
        if (!bucket) continue;
        for (const c of bucket) {
          if (c.seen === this.stamp) continue;
          c.seen = this.stamp;
          let dx, dz, d, push;
          if (c.kind === 0) {
            dx = body.x - c.x; dz = body.z - c.z;
            d = Math.hypot(dx, dz);
            const min = r + c.r;
            if (d >= min) continue;
            if (testOnly) return true;
            if (d < 1e-5) { dx = 1; dz = 0; d = 1; }
            push = min - d;
          } else {
            const qx = Math.max(c.x - c.hw, Math.min(body.x, c.x + c.hw));
            const qz = Math.max(c.z - c.hd, Math.min(body.z, c.z + c.hd));
            dx = body.x - qx; dz = body.z - qz;
            d = Math.hypot(dx, dz);
            if (d >= r) continue;
            if (testOnly) return true;
            if (d < 1e-5) {
              // Centre inside the box: leave by the nearest side.
              const px = c.hw - Math.abs(body.x - c.x), pz = c.hd - Math.abs(body.z - c.z);
              if (px < pz) { dx = Math.sign(body.x - c.x) || 1; dz = 0; push = px + r; }
              else { dx = 0; dz = Math.sign(body.z - c.z) || 1; push = pz + r; }
              d = 1;
            } else {
              push = r - d;
            }
          }
          const ux = dx / d, uz = dz / d;
          body.x += ux * push;
          body.z += uz * push;
          nx += ux; nz += uz;
          hit = true;
        }
      }
    }
    if (testOnly) return false;
    if (!hit) return null;
    const l = Math.hypot(nx, nz) || 1;
    return { x: nx / l, z: nz / l };
  }
}

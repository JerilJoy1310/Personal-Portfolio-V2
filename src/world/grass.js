// A patch of single-triangle grass blades. The vertex shader wraps the patch
// around the camera target, hides blades off the lawn (using the grass map from
// build.js), sways them in rolling gusts and parts them around the rover.
import { hex, mix, rng } from '../engine/math.js';
import { MAT } from '../engine/geometry.js';
import { PALETTE as P } from './palette.js';

const STRIDE = 11;

export function grassPatch(count, size, seed = 7) {
  const rand = rng(seed);
  const data = new Float32Array(count * 3 * STRIDE);
  const roots = [hex(P.paddyDark), hex('#4a6327'), hex('#3f5a24')];
  const tips = [hex(P.paddyLight), hex('#b8c46a'), hex('#9fb257')];
  let o = 0;
  const put = (x, y, z, rx, rz, c) => {
    data.set([x, y, z, rx, 0, rz, c[0], c[1], c[2], 0, MAT.grass], o);
    o += STRIDE;
  };
  for (let i = 0; i < count; i++) {
    const x = (rand() - 0.5) * size, z = (rand() - 0.5) * size;
    const h = 0.3 + rand() * rand() * 0.5;
    const w = 0.06 + rand() * 0.05;
    const a = rand() * Math.PI;
    const dx = Math.cos(a) * w, dz = Math.sin(a) * w;
    const lx = (rand() - 0.5) * 0.22, lz = (rand() - 0.5) * 0.22;
    const root = mix(roots[Math.floor(rand() * 3)], roots[0], rand() * 0.5);
    const tip = mix(tips[Math.floor(rand() * 3)], root, rand() * 0.35);
    put(x - dx, 0, z - dz, x, z, root);
    put(x + dx, 0, z + dz, x, z, root);
    put(x + lx, h, z + lz, x, z, tip);
  }
  return { count: count * 3, toArray: () => data };
}

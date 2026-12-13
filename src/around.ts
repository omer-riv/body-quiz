// What lies around a structure, ring by ring, for Show more and Show less on
// the answer screen: first the parts that touch it, then the next ones out.
// Kept free of three.js and the DOM, so the tests can run it on plain points.

interface Vec {
  x: number;
  y: number;
  z: number;
}

/** A part as this needs it: the box around it and its points, x y z in turn, both in metres. */
export interface Shape {
  id: string;
  box: { min: Vec; max: Vec };
  points: () => ArrayLike<number>;
}

/** How far out each ring reaches, in metres: touching first, the last 20 cm away. */
export const RING_LIMITS = [0.006, 0.015, 0.03, 0.05, 0.08, 0.12, 0.2];

/** Cells across the longest side of the grid: enough to tell touching from near. */
const CELLS = 160;
const MIN_CELL = 0.003;

/**
 * The parts around a structure, nearest first, in rings: those within the first
 * limit of it, then the next, and last everything further out. Empty rings are left out.
 * The distance is from a part's nearest point to the structure's, on a grid
 * (a chamfer distance field), so it is good to about a cell, a few millimetres.
 */
export function ringsAround(target: readonly Shape[], others: readonly Shape[], limits: readonly number[] = RING_LIMITS): string[][] {
  const rings: string[][] = [...limits.map(() => []), []];
  if (!target.length) return others.length ? [others.map((s) => s.id)] : [];
  const reach = limits[limits.length - 1];
  const lo = { x: Infinity, y: Infinity, z: Infinity };
  const hi = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const { box } of target) {
    for (const k of ['x', 'y', 'z'] as const) {
      lo[k] = Math.min(lo[k], box.min[k] - reach);
      hi[k] = Math.max(hi[k], box.max[k] + reach);
    }
  }
  const cell = Math.max(MIN_CELL, Math.max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z) / CELLS);
  // A cell more on every side, which the distance passes leave out.
  const nx = Math.ceil((hi.x - lo.x) / cell) + 3;
  const ny = Math.ceil((hi.y - lo.y) / cell) + 3;
  const nz = Math.ceil((hi.z - lo.z) / cell) + 3;
  const index = (px: number, py: number, pz: number): number => {
    const i = Math.floor((px - lo.x) / cell) + 1;
    const j = Math.floor((py - lo.y) / cell) + 1;
    const k = Math.floor((pz - lo.z) / cell) + 1;
    if (i < 1 || j < 1 || k < 1 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) return -1;
    return (k * ny + j) * nx + i;
  };

  const field = new Float32Array(nx * ny * nz).fill(Infinity);
  for (const shape of target) {
    const p = shape.points();
    for (let n = 0; n + 2 < p.length; n += 3) {
      const at = index(p[n], p[n + 1], p[n + 2]);
      if (at >= 0) field[at] = 0;
    }
  }
  chamfer(field, nx, ny, nz, cell);

  for (const shape of others) {
    const { min, max } = shape.box;
    const outside = max.x < lo.x || max.y < lo.y || max.z < lo.z || min.x > hi.x || min.y > hi.y || min.z > hi.z;
    let d = Infinity;
    if (!outside) {
      const p = shape.points();
      for (let n = 0; n + 2 < p.length; n += 3) {
        const at = index(p[n], p[n + 1], p[n + 2]);
        if (at >= 0 && field[at] < d) d = field[at];
      }
    }
    const ring = limits.findIndex((limit) => d <= limit);
    rings[ring < 0 ? limits.length : ring].push(shape.id);
  }
  return rings.filter((ring) => ring.length);
}

/** Fills every cell with its distance to the nearest cell at 0, in two passes over the grid. */
function chamfer(field: Float32Array, nx: number, ny: number, nz: number, cell: number): void {
  // The 13 neighbours before a cell in the order the grid is stored, as steps in it; the other 13 mirror them.
  const offsets: number[] = [];
  const weights: number[] = [];
  for (let dk = -1; dk <= 0; dk++) {
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (dk === 0 && (dj > 0 || (dj === 0 && di >= 0))) continue;
        offsets.push((dk * ny + dj) * nx + di);
        weights.push(cell * Math.hypot(di, dj, dk));
      }
    }
  }
  const n = offsets.length;
  const off = Int32Array.from(offsets);
  const w = Float32Array.from(weights);
  // The outermost cells are left as they are, so every neighbour is in the grid.
  const pass = (sign: 1 | -1): void => {
    for (let k = 1; k < nz - 1; k++) {
      const kk = sign > 0 ? k : nz - 1 - k;
      for (let j = 1; j < ny - 1; j++) {
        const jj = sign > 0 ? j : ny - 1 - j;
        const row = (kk * ny + jj) * nx;
        for (let i = 1; i < nx - 1; i++) {
          const at = row + (sign > 0 ? i : nx - 1 - i);
          let best = field[at];
          if (best === 0) continue;
          for (let m = 0; m < n; m++) {
            const v = field[at + sign * off[m]] + w[m];
            if (v < best) best = v;
          }
          field[at] = best;
        }
      }
    }
  };
  pass(1);
  pass(-1);
}

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ringsAround, type Shape } from '../src/around';
import type { Layer } from '../src/structures';

/** A cube of points, side `size` metres, its low corner at x y z. */
function cube(id: string, x: number, y = 0, z = 0, size = 0.02): Shape {
  const points: number[] = [];
  const n = 6;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) points.push(x + (size * i) / n, y + (size * j) / n, z + (size * k) / n);
  return { id, box: { min: { x, y, z }, max: { x: x + size, y: y + size, z: z + size } }, points: () => points };
}

describe('Rings around a structure', () => {
  it('puts what touches it first, then each ring further out, and the rest last', () => {
    const rings = ringsAround(
      [cube('target', 0)],
      [cube('far', 1), cube('touching', 0.022), cube('near', 0.045), cube('nearer', 0.03), cube('beside', 0, 0.021)],
    );
    expect(rings).toEqual([['touching', 'beside'], ['nearer'], ['near'], ['far']]);
  });

  it('measures from the nearest of the structure\'s parts', () => {
    const rings = ringsAround([cube('a', 0), cube('b', 0.5)], [cube('by b', 0.522), cube('between', 0.25)]);
    expect(rings).toEqual([['by b'], ['between']]);
  });

  it('leaves out empty rings, and gives everything at once without a structure', () => {
    expect(ringsAround([cube('target', 0)], [])).toEqual([]);
    expect(ringsAround([], [cube('a', 0), cube('b', 1)])).toEqual([['a', 'b']]);
  });
});

describe('Rings around the real body', () => {
  // The model as src/body.ts places it: positions 0..1 over the body's box in mm, the world in metres.
  const manifest = JSON.parse(readFileSync('public/body/manifest.json', 'utf8')) as {
    min: number[];
    size: number[];
    parts: { id: string; name: string; layer: Layer; v: [number, number] }[];
  };
  const [sx, sy, sz] = manifest.size;
  const offset = [-sx / 2000, 0, -sz / 2000];
  const scale = [sx / 1000, sy / 1000, sz / 1000];
  const bins = new Map<Layer, Buffer>();
  const shape = (name: string): Shape => {
    const part = manifest.parts.find((p) => p.name === name)!;
    if (!bins.has(part.layer)) bins.set(part.layer, readFileSync(`public/body/${part.layer}.bin`));
    const bin = bins.get(part.layer)!;
    const raw = new Uint16Array(bin.buffer, bin.byteOffset + part.v[0], part.v[1] * 3);
    const points = Float32Array.from(raw, (u, i) => (u / 65535) * scale[i % 3] + offset[i % 3]);
    const min = { x: Infinity, y: Infinity, z: Infinity };
    const max = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (let i = 0; i < points.length; i += 3) {
      min.x = Math.min(min.x, points[i]); max.x = Math.max(max.x, points[i]);
      min.y = Math.min(min.y, points[i + 1]); max.y = Math.max(max.y, points[i + 1]);
      min.z = Math.min(min.z, points[i + 2]); max.z = Math.max(max.z, points[i + 2]);
    }
    return { id: name, box: { min, max }, points: () => points };
  };

  it('finds the bones at either end of the thigh bone before the other leg', () => {
    const rings = ringsAround(
      [shape('left femur')],
      ['left hip bone', 'left tibia', 'left patella', 'right femur', 'liver'].map(shape),
    );
    expect(rings).toEqual([['left hip bone', 'left tibia', 'left patella'], ['right femur'], ['liver']]);
  });

  it('finds the gallbladder against the liver', () => {
    expect(ringsAround([shape('liver')], ['gallbladder', 'left femur'].map(shape))[0]).toEqual(['gallbladder']);
  });
});

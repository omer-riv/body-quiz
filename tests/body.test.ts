import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Body, type Part } from '../src/body';

// A body with a few bare parts, enough to peel and put back.
function body(...ids: string[]): Body {
  const b = new Body();
  for (const id of ids) {
    const mesh = new THREE.Mesh();
    const material = new THREE.MeshStandardMaterial();
    const part = { id, name: id, layer: 'muscle', kind: 'muscle', mesh, box: new THREE.Box3(), material, color: new THREE.Color() } as unknown as Part;
    b.parts.set(id, part);
  }
  b.setLayers(['muscle']);
  return b;
}
const peeled = (b: Body) => [...b.parts.values()].filter((p) => !b.isSolid(p)).map((p) => p.id);

describe('Glass', () => {
  it('draws the parts around a focus as glass, which cannot be tapped, and ends with the focus', () => {
    const b = body('a', 'b', 'c');
    b.setFocus(['a'], ['b']);
    const part = (id: string) => b.parts.get(id)!;
    expect(['a', 'b', 'c'].map((id) => b.isSolid(part(id)))).toEqual([true, false, false]);
    expect(['a', 'b', 'c'].map((id) => part(id).mesh.visible)).toEqual([true, true, false]);
    expect((part('b').mesh.material as THREE.Material).transparent).toBe(true);
    b.setFocus(['a']);
    expect(part('b').mesh.visible).toBe(false);
  });
});

describe('Peeling', () => {
  it('undoes the latest peel first, a whole group at a time', () => {
    const b = body('a', 'b', 'c', 'd');
    b.peel(['a', 'b']);
    b.peel(['c']);
    b.undoPeel();
    expect(peeled(b)).toEqual(['a', 'b']);
    b.undoPeel();
    expect(peeled(b)).toEqual([]);
    b.undoPeel();
    expect(b.peeledCount).toBe(0);
  });

  it('forgets what Put back and Find bring back', () => {
    const b = body('a', 'b', 'c');
    b.peel(['a']);
    b.peel(['b', 'c']);
    b.unpeel(['b', 'c']);
    b.undoPeel();
    expect(b.peeledCount).toBe(0);

    b.peel(['a']);
    b.restore();
    b.peel(['b']);
    b.undoPeel();
    expect(b.peeledCount).toBe(0);
  });

  it('keeps only parts not already taken away in a peel', () => {
    const b = body('a', 'b');
    b.peel(['a']);
    b.peel(['a', 'b']);
    b.undoPeel();
    expect(peeled(b)).toEqual(['a']);
  });
});

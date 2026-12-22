import * as THREE from 'three';

/**
 * Headless stand-in for `renderer.info.memory` (ADR-0001): WebGLRenderer
 * counts a geometry or texture once it first draws it and forgets it on
 * its `dispose` event. `observe(scene)` plays the renderer's part for one
 * frame, registering everything reachable; `live` is then
 * created-minus-disposed, so anything dropped from the scene without
 * being disposed (a GPU leak in the real game) stays counted.
 */
export class ResourceTracker {
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly textures = new Set<THREE.Texture>();

  observe(root: THREE.Object3D): void {
    root.traverse((node) => {
      if (!(node instanceof THREE.Mesh || node instanceof THREE.Sprite)) return;
      const mesh = node as THREE.Mesh;
      this.track(this.geometries, mesh.geometry);
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) this.track(this.textures, value);
        }
      }
    });
  }

  get live(): { geometries: number; textures: number } {
    return { geometries: this.geometries.size, textures: this.textures.size };
  }

  private track<T extends THREE.EventDispatcher<{ dispose: object }>>(set: Set<T>, item: T): void {
    if (set.has(item)) return;
    set.add(item);
    const onDispose = (): void => {
      set.delete(item);
      item.removeEventListener('dispose', onDispose);
    };
    item.addEventListener('dispose', onDispose);
  }
}

/**
 * No-growth check: `rounds[0]` is the warmed-up level; every later round
 * must stay at or below it. Exact counts are not asserted, so lazily
 * shared resources and retunes don't break the test, but a per-round
 * leak does.
 */
export function growthOver(rounds: readonly { geometries: number; textures: number }[]): {
  geometries: number;
  textures: number;
} {
  const [first, ...rest] = rounds;
  if (!first || rest.length === 0) throw new Error('growthOver needs at least two rounds');
  return {
    geometries: Math.max(...rest.map((round) => round.geometries)) - first.geometries,
    textures: Math.max(...rest.map((round) => round.textures)) - first.textures,
  };
}

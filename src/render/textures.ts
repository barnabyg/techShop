import * as THREE from 'three';

/**
 * Shared texture/material home for the rendering layer (#15).
 *
 * Every procedural texture is drawn once on a 2D canvas with a seeded
 * random generator, so patterns are deterministic for a given seed but
 * different seeds do not look stamped when repeated across the shop.
 * All textures use sRGB colour space, repeat wrapping and anisotropy 8.
 */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(
  size: number,
  seed: number,
  draw: (ctx: CanvasRenderingContext2D, size: number, rand: () => number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  draw(ctx, size, mulberry32(seed));
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function speckle(
  ctx: CanvasRenderingContext2D,
  size: number,
  rand: () => number,
  count: number,
  alpha: number,
  dark: boolean,
): void {
  for (let i = 0; i < count; i++) {
    const shade = dark ? Math.floor(rand() * 60) : 200 + Math.floor(rand() * 55);
    ctx.fillStyle = `rgba(${String(shade)},${String(shade)},${String(shade + 5)},${String(alpha)})`;
    ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
  }
}

/** Large floor tiles with grout lines and per-tile shade variation. */
export function makeFloorTexture(seed = 1): THREE.CanvasTexture {
  const texture = canvasTexture(256, seed, (ctx, size, rand) => {
    ctx.fillStyle = '#9aa0a6';
    ctx.fillRect(0, 0, size, size);
    const tile = size / 2;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const shade = 145 + Math.floor(rand() * 25);
        ctx.fillStyle = `rgb(${String(shade)},${String(shade + 5)},${String(shade + 12)})`;
        ctx.fillRect(col * tile + 2, row * tile + 2, tile - 4, tile - 4);
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(col * tile + 2, row * tile + 2, tile - 4, 6);
      }
    }
    ctx.strokeStyle = '#6f757c';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, size, size);
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
    speckle(ctx, size, rand, 900, 0.08, false);
    speckle(ctx, size, rand, 700, 0.08, true);
  });
  texture.repeat.set(5, 3.5);
  return texture;
}

/** Flat plaster wall with speckle and faint vertical streaks. */
export function makeWallTexture(seed = 2): THREE.CanvasTexture {
  const texture = canvasTexture(256, seed, (ctx, size, rand) => {
    ctx.fillStyle = '#e8e6df';
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, rand, 1600, 0.06, true);
    speckle(ctx, size, rand, 900, 0.05, false);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = `rgba(120,115,100,${String(0.04 + rand() * 0.04)})`;
      ctx.fillRect(rand() * size, 0, 4 + rand() * 10, size);
    }
  });
  texture.repeat.set(4, 1.4);
  return texture;
}

/** Horizontal wood grain: banded streaks with occasional knots. */
export function makeWoodTexture(seed = 3): THREE.CanvasTexture {
  const texture = canvasTexture(256, seed, (ctx, size, rand) => {
    ctx.fillStyle = '#8a6d4d';
    ctx.fillRect(0, 0, size, size);
    const phase = rand() * Math.PI * 2;
    for (let y = 0; y < size; y += 2) {
      const wave = Math.sin(y * 0.11 + phase) * 14 + Math.sin(y * 0.031 + phase * 2) * 10;
      const shade = 128 + wave + (rand() - 0.5) * 10;
      ctx.fillStyle = `rgb(${String(Math.floor(shade + 18))},${String(Math.floor(shade))},${String(Math.floor(shade * 0.62))})`;
      ctx.fillRect(0, y, size, 2);
    }
    for (let i = 0; i < 3; i++) {
      const kx = rand() * size;
      const ky = rand() * size;
      ctx.strokeStyle = 'rgba(70,48,26,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(kx, ky, 9 + rand() * 7, 5 + rand() * 4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,235,200,0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 8; i++) {
      const y = rand() * size;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y + (rand() - 0.5) * 8);
      ctx.stroke();
    }
  });
  texture.repeat.set(2, 1);
  return texture;
}

/** Dark speckled countertop. */
export function makeCountertopTexture(seed = 4): THREE.CanvasTexture {
  const texture = canvasTexture(256, seed, (ctx, size, rand) => {
    ctx.fillStyle = '#37414a';
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, rand, 1400, 0.12, false);
    speckle(ctx, size, rand, 1200, 0.15, true);
    ctx.strokeStyle = 'rgba(200,215,230,0.08)';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(rand() * size, 0);
      ctx.lineTo(rand() * size, size);
      ctx.stroke();
    }
  });
  texture.repeat.set(2, 1);
  return texture;
}

/** Suspended ceiling tiles: grid, border and acoustic dot pattern. */
export function makeCeilingTexture(seed = 5): THREE.CanvasTexture {
  const texture = canvasTexture(256, seed, (ctx, size, rand) => {
    ctx.fillStyle = '#d9d9d4';
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, rand, 500, 0.05, true);
    ctx.fillStyle = 'rgba(110,110,105,0.7)';
    for (let y = 16; y < size; y += 16) {
      for (let x = 16; x < size; x += 16) {
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = '#8f8f88';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, size, size);
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  });
  texture.repeat.set(10, 7);
  return texture;
}

/**
 * Retail slatwall (#29): pale panel with evenly spaced horizontal slat
 * grooves, so gondola backs read as shop fixtures rather than bookcases.
 */
export function makeSlatwallTexture(seed = 6): THREE.CanvasTexture {
  const texture = canvasTexture(256, seed, (ctx, size, rand) => {
    ctx.fillStyle = '#e4e6e8';
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, rand, 500, 0.08, true);
    // Four slats per tile: dark groove, then a lit lip under it.
    for (let i = 0; i < 4; i++) {
      const y = i * (size / 4);
      ctx.fillStyle = '#7d848c';
      ctx.fillRect(0, y, size, 7);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, y + 7, size, 2);
    }
  });
  // One tile ≈ 0.6 m tall on a 2.4 × 1.6 m panel.
  texture.repeat.set(4, 2.6);
  return texture;
}

/**
 * Finished gondola back (#29), the face seen from the shopfront window:
 * smooth blue-grey powder-coated steel, split into flush panels by fine seams.
 */
export function makeGondolaBackTexture(seed = 7): THREE.CanvasTexture {
  const texture = canvasTexture(256, seed, (ctx, size, rand) => {
    ctx.fillStyle = '#9aa6b2';
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, rand, 700, 0.06, false);
    ctx.fillStyle = 'rgba(20,24,28,0.7)';
    ctx.fillRect(0, 0, 3, size);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(3, 0, 2, size);
  });
  texture.repeat.set(3, 1);
  return texture;
}

/** Shared materials — the single home for shop surfaces. */
export const FLOOR_MAT = new THREE.MeshStandardMaterial({
  map: makeFloorTexture(),
  roughness: 0.9,
});
export const WALL_MAT = new THREE.MeshStandardMaterial({
  map: makeWallTexture(),
  roughness: 0.95,
});
export const SHELF_MAT = new THREE.MeshStandardMaterial({
  map: makeWoodTexture(11),
  roughness: 0.7,
});
export const BOARD_MAT = new THREE.MeshStandardMaterial({
  map: makeWoodTexture(12),
  roughness: 0.8,
});
export const COUNTER_MAT = new THREE.MeshStandardMaterial({
  map: makeCountertopTexture(),
  roughness: 0.5,
  metalness: 0.3,
});
export const CEILING_MAT = new THREE.MeshStandardMaterial({
  map: makeCeilingTexture(),
  roughness: 0.95,
});
export const BACK_ROOM_FLOOR_MAT = new THREE.MeshStandardMaterial({
  map: makeWoodTexture(13),
  color: 0x8a7d6e,
  roughness: 1,
});
export const HOUSING_MAT = new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.6 });
/* Retail gondola shelving (#29). */
export const SLATWALL_MAT = new THREE.MeshStandardMaterial({
  map: makeSlatwallTexture(),
  roughness: 0.55,
  metalness: 0.1,
});
export const GONDOLA_BACK_MAT = new THREE.MeshStandardMaterial({
  map: makeGondolaBackTexture(),
  roughness: 0.5,
  metalness: 0.15,
});
/** Uprights, base plinth and end panels: dark powder-coated steel. */
export const GONDOLA_FRAME_MAT = new THREE.MeshStandardMaterial({
  color: 0x2c3137,
  roughness: 0.4,
  metalness: 0.6,
});
/** Shelf decks: pale grey steel. */
export const GONDOLA_DECK_MAT = new THREE.MeshStandardMaterial({
  color: 0xc9cdd2,
  roughness: 0.35,
  metalness: 0.5,
});

/** Materials owned by this module; disposal must never release them. */
const sharedMaterialSet = new Set<THREE.Material>([
  FLOOR_MAT,
  WALL_MAT,
  SHELF_MAT,
  BOARD_MAT,
  COUNTER_MAT,
  CEILING_MAT,
  BACK_ROOM_FLOOR_MAT,
  HOUSING_MAT,
  SLATWALL_MAT,
  GONDOLA_BACK_MAT,
  GONDOLA_FRAME_MAT,
  GONDOLA_DECK_MAT,
]);
export const sharedMaterials: ReadonlySet<THREE.Material> = sharedMaterialSet;

/* Geometry cache: primitive geometry is shared so refreshes do not
 * allocate new GPU buffers for the same shape. */

const boxGeometryCache = new Map<string, THREE.BoxGeometry>();
const planeGeometryCache = new Map<string, THREE.PlaneGeometry>();

export function cachedBoxGeometry(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${String(w)}:${String(h)}:${String(d)}`;
  const cached = boxGeometryCache.get(key);
  if (cached) return cached;
  const geometry = new THREE.BoxGeometry(w, h, d);
  boxGeometryCache.set(key, geometry);
  allCachedGeometries.add(geometry);
  return geometry;
}

export function cachedPlaneGeometry(w: number, h: number): THREE.PlaneGeometry {
  const key = `${String(w)}:${String(h)}`;
  const cached = planeGeometryCache.get(key);
  if (cached) return cached;
  const geometry = new THREE.PlaneGeometry(w, h);
  planeGeometryCache.set(key, geometry);
  allCachedGeometries.add(geometry);
  return geometry;
}

const allCachedGeometries = new Set<THREE.BufferGeometry>();

export function isCachedGeometry(geometry: THREE.BufferGeometry): boolean {
  return allCachedGeometries.has(geometry);
}

/**
 * Mark every geometry and material under `object` as shared, so
 * disposeGroupContents never releases them. For long-lived templates
 * whose clones (which share geometry and materials) are rebuilt often.
 */
export function retainShared(object: THREE.Object3D): void {
  object.traverse((node) => {
    if (node instanceof THREE.Mesh || node instanceof THREE.Sprite) {
      const mesh = node as THREE.Mesh;
      allCachedGeometries.add(mesh.geometry);
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) sharedMaterialSet.add(material);
    }
  });
}

/**
 * Remove every child of `group`, disposing non-cached geometry and any
 * material/texture that is not a shared singleton. Cached geometry and
 * shared materials stay alive for the next refresh.
 */
export function disposeGroupContents(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children.pop();
    if (!child) continue;
    group.remove(child);
    child.traverse((node) => {
      if (node instanceof THREE.Mesh || node instanceof THREE.Sprite) {
        const mesh = node as THREE.Mesh;
        if (!isCachedGeometry(mesh.geometry)) mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          if (sharedMaterials.has(material)) continue;
          const withMap = material as THREE.Material & { map?: THREE.Texture | null };
          if (withMap.map) withMap.map.dispose();
          material.dispose();
        }
      }
    });
  }
}

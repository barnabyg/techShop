import * as THREE from 'three';
import type { GameState, ShelfSlot } from '../core/state.js';
import { productById } from '../core/catalogue.js';
import { stockLevel } from '../core/inventory.js';
import { buildProduct } from './products.js';

export interface Interactable {
  readonly id: string;
  readonly kind: 'computer' | 'till' | 'shelf' | 'crate';
  readonly label: string;
  readonly position: THREE.Vector3;
  readonly radius: number;
  readonly crateId?: string;
}

export interface ShopBuild {
  readonly scene: THREE.Scene;
  readonly interactables: Interactable[];
  /** Crate interactables rebuilt by refreshStorage from current storage. */
  readonly crateInteractables: Interactable[];
  readonly colliders: {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
  }[];
  /** Rebuilds product meshes on each shelf board from current stock levels. */
  refreshShelves(state: GameState): void;
  /** Rebuilds back-room crate meshes and crate interactables from storage. */
  refreshStorage(state: GameState): void;
}

const FLOOR = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.9 });
const WALL = new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.95 });
const SHELF_MAT = new THREE.MeshStandardMaterial({ color: 0x5b4a36, roughness: 0.7 });
const BOARD_MAT = new THREE.MeshStandardMaterial({ color: 0x8a6d4d, roughness: 0.8 });
const COUNTER_MAT = new THREE.MeshStandardMaterial({
  color: 0x37414a,
  roughness: 0.5,
  metalness: 0.3,
});

function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function textSprite(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 48;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#f5f2ea';
  ctx.fillRect(0, 0, 256, 48);
  ctx.fillStyle = '#22262b';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 25);
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture }));
  sprite.scale.set(0.9, 0.17, 1);
  return sprite;
}

const CRATE_MAT = new THREE.MeshStandardMaterial({ color: 0xa67c44, roughness: 0.85 });
const CRATE_LID_MAT = new THREE.MeshStandardMaterial({ color: 0x8a6536, roughness: 0.85 });

/** A delivery crate for one product, base at local origin, ~0.9 m wide. */
export function buildCrateVisual(productId: string, quantity: number): THREE.Group {
  const group = new THREE.Group();
  group.add(box(0.9, 0.65, 0.9, CRATE_MAT, 0, 0.33, 0));
  group.add(box(0.96, 0.08, 0.96, CRATE_LID_MAT, 0, 0.68, 0));
  const label = textSprite(`${productById(productId).name} x${String(quantity)}`);
  label.position.set(0, 1.02, 0);
  group.add(label);
  return group;
}

/** Shop floor x: -10..10, z: -7..7. Back room is z > 3.5, entered via a central doorway. */
export const SHELF_X = [-7.5, -2.5, 2.5, 7.5] as const;
export const SHELF_Z = -4;

export function buildShop(state: GameState): ShopBuild {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x11151c);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x556677, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d9, 1.9);
  sun.position.set(4, 10, 2);
  sun.castShadow = true;
  scene.add(sun);
  for (const x of [-7, -2.5, 2.5, 7]) {
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.08, 0.8),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 0.9,
      }),
    );
    panel.position.set(x, 3.4, -2);
    scene.add(panel);
    const light = new THREE.PointLight(0xffffff, 12, 12, 1.8);
    light.position.set(x, 3.1, -2);
    scene.add(light);
  }
  // Warm accent lights over each shelf bay so stocked products read clearly.
  for (const x of SHELF_X) {
    const accent = new THREE.PointLight(0xffe6b8, 6, 6, 1.8);
    accent.position.set(x, 2.6, -3.2);
    scene.add(accent);
  }

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 14), FLOOR);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const backRoomFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 3.5),
    new THREE.MeshStandardMaterial({ color: 0x6b655c, roughness: 1 }),
  );
  backRoomFloor.rotation.x = -Math.PI / 2;
  backRoomFloor.position.set(0, 0.01, 5.25);
  backRoomFloor.receiveShadow = true;
  scene.add(backRoomFloor);
  scene.add(box(20, 3.5, 0.3, WALL, 0, 1.75, -7.15));
  scene.add(box(20, 3.5, 0.3, WALL, 0, 1.75, 7.15));
  scene.add(box(0.3, 3.5, 14, WALL, -10.15, 1.75, 0));
  scene.add(box(0.3, 3.5, 14, WALL, 10.15, 1.75, 0));
  // Partition with doorway gap |x| < 1.
  scene.add(box(9, 3.5, 0.3, WALL, -5.5, 1.75, 3.5));
  scene.add(box(9, 3.5, 0.3, WALL, 5.5, 1.75, 3.5));

  const interactables: Interactable[] = [];
  const colliders: ShopBuild['colliders'] = [
    { minX: -10.1, maxX: -9.9, minZ: -7.1, maxZ: 7.1 },
    { minX: 9.9, maxX: 10.1, minZ: -7.1, maxZ: 7.1 },
    { minX: -9.9, maxX: 9.9, minZ: -7.1, maxZ: -6.9 },
    { minX: -9.9, maxX: 9.9, minZ: 6.9, maxZ: 7.1 },
    { minX: -10, maxX: -1, minZ: 3.35, maxZ: 3.65 },
    { minX: 1, maxX: 10, minZ: 3.35, maxZ: 3.65 },
  ];

  const shelfBoards: {
    group: THREE.Group;
    slot: ShelfSlot;
    statusMat: THREE.MeshStandardMaterial;
  }[] = [];
  state.shelves.forEach((slot, index) => {
    const x = SHELF_X[index % SHELF_X.length] ?? 0;
    const z = SHELF_Z;
    scene.add(box(2.4, 1.9, 0.08, SHELF_MAT, x, 0.95, z - 0.3)); // back panel
    scene.add(box(0.08, 1.9, 0.7, SHELF_MAT, x - 1.16, 0.95, z)); // side posts
    scene.add(box(0.08, 1.9, 0.7, SHELF_MAT, x + 1.16, 0.95, z));
    scene.add(box(2.4, 0.06, 0.7, BOARD_MAT, x, 1.2, z)); // upper board
    scene.add(box(2.4, 0.06, 0.7, BOARD_MAT, x, 0.55, z)); // lower board
    const board = new THREE.Group();
    board.position.set(x, 1.23, z + 0.05);
    scene.add(board);
    const statusMat = new THREE.MeshStandardMaterial({ emissive: 0x000000 });
    scene.add(box(1.2, 0.09, 0.04, statusMat, x, 1.98, z + 0.42)); // stock-level cue
    const label = textSprite(productById(slot.productId).name);
    label.position.set(x, 2.15, z + 0.4);
    scene.add(label);
    shelfBoards.push({ group: board, slot, statusMat });
    interactables.push({
      id: `shelf:${slot.id}`,
      kind: 'shelf',
      label: `Shelf — ${productById(slot.productId).name}`,
      position: new THREE.Vector3(x, 1.2, z + 0.6),
      radius: 2.2,
    });
    colliders.push({ minX: x - 1.2, maxX: x + 1.2, minZ: z - 0.35, maxZ: z + 0.35 });
  });

  // Till counter (south-west of the shop floor).
  scene.add(box(2.6, 1.05, 1.0, COUNTER_MAT, -8.2, 0.53, 1.8));
  const tillScreen = box(
    0.5,
    0.35,
    0.08,
    new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x3a8fc2, emissiveIntensity: 0.8 }),
    -8.2,
    1.25,
    1.8,
  );
  tillScreen.rotation.x = -0.3;
  scene.add(tillScreen);
  interactables.push({
    id: 'till',
    kind: 'till',
    label: 'Till',
    position: new THREE.Vector3(-8.2, 1.1, 1.8),
    radius: 2.4,
  });
  colliders.push({ minX: -9.5, maxX: -6.9, minZ: 1.3, maxZ: 2.3 });

  // Shop computer desk (south-east of the shop floor).
  scene.add(box(2.6, 0.75, 1.0, COUNTER_MAT, 8.2, 0.38, 1.8));
  const monitor = box(
    0.8,
    0.5,
    0.06,
    new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x3a8fc2, emissiveIntensity: 0.8 }),
    8.2,
    1.25,
    1.9,
  );
  monitor.rotation.x = -0.15;
  scene.add(monitor);
  const deskKeyboard = box(
    0.45,
    0.03,
    0.16,
    new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.6 }),
    8.2,
    0.78,
    2.05,
  );
  scene.add(deskKeyboard);
  interactables.push({
    id: 'computer',
    kind: 'computer',
    label: 'Shop computer',
    position: new THREE.Vector3(8.2, 1.1, 1.8),
    radius: 2.4,
  });
  colliders.push({ minX: 6.9, maxX: 9.5, minZ: 1.3, maxZ: 2.3 });

  function refreshShelves(current: GameState): void {
    for (const { group, slot, statusMat } of shelfBoards) {
      const live = current.shelves.find((entry) => entry.id === slot.id);
      while (group.children.length > 0) {
        const child = group.children.pop();
        if (child) group.remove(child);
      }
      const count = live?.stock ?? 0;
      for (let i = 0; i < count; i++) {
        const item = buildProduct(productById(slot.productId).shape);
        item.position.set(-0.85 + (i % 4) * 0.55, 0, Math.floor(i / 4) * 0.28);
        group.add(item);
      }
      const level = stockLevel(count, live?.capacity ?? slot.capacity);
      // Red = empty, amber = low, grey = partial, green = full.
      statusMat.color.setHex(
        level === 'empty'
          ? 0xd33a2c
          : level === 'low'
            ? 0xe8a013
            : level === 'full'
              ? 0x2fa84f
              : 0xb9c0c9,
      );
      statusMat.emissive.setHex(statusMat.color.getHex());
      statusMat.emissiveIntensity = level === 'partial' ? 0.1 : 0.7;
    }
  }
  refreshShelves(state);

  const storageGroup = new THREE.Group();
  scene.add(storageGroup);
  const crateInteractables: Interactable[] = [];
  function refreshStorage(current: GameState): void {
    while (storageGroup.children.length > 0) {
      const child = storageGroup.children.pop();
      if (child) storageGroup.remove(child);
    }
    crateInteractables.length = 0;
    current.storage.forEach((crate, index) => {
      const x = -8 + (index % 6) * 1.6;
      const z = 5.3 + Math.floor(index / 6) * 1.15;
      const visual = buildCrateVisual(crate.productId, crate.quantity);
      visual.position.set(x, 0, z);
      if (current.carriedCrateId === crate.id) visual.visible = false;
      storageGroup.add(visual);
      crateInteractables.push({
        id: `crate:${crate.id}`,
        kind: 'crate',
        label: `Crate — ${productById(crate.productId).name} x${String(crate.quantity)}`,
        position: new THREE.Vector3(x, 0.7, z),
        radius: 1.9,
        crateId: crate.id,
      });
    });
  }
  refreshStorage(state);

  return { scene, interactables, crateInteractables, colliders, refreshShelves, refreshStorage };
}

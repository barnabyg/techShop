import * as THREE from 'three';
import {
  shelfFrontPosition,
  shelfPosition,
  type GameState,
  type ShelfSlot,
} from '../core/state.js';
import { TIERS, productById, type Product, type Tier } from '../core/catalogue.js';
import { stockLevel } from '../core/inventory.js';
import {
  BACK_ROOM_DOOR_HINGE,
  BACK_ROOM_DOOR_LENGTH,
  BACK_ROOM_DOOR_OPEN_RADIANS,
  SHOPFRONT_DOOR_HALF_WIDTH,
  SHOPFRONT_DOOR_X,
} from '../core/layout.js';
import { buildProduct } from './products.js';
import { createScreenUiMaterial } from './screenUi.js';
import {
  BACK_ROOM_FLOOR_MAT,
  BOARD_MAT,
  CEILING_MAT,
  COUNTER_MAT,
  FLOOR_MAT,
  HOUSING_MAT,
  SHELF_MAT,
  WALL_MAT,
  cachedBoxGeometry,
  cachedPlaneGeometry,
  disposeGroupContents,
  makeWoodTexture,
} from './textures.js';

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
  /** Rebuilds product meshes on each shelf board from current stock levels. */
  refreshShelves(state: GameState): void;
  /** Rebuilds back-room crate meshes and crate interactables from storage. */
  refreshStorage(state: GameState): void;
}

function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(cachedBoxGeometry(w, h, d), mat);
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

/** Tier-colour encoding, shared by the header rule and the back-panel stripe. */
const TIER_COLOURS: Record<Tier, number> = {
  1: 0x2fa84f,
  2: 0x2f7fd6,
  3: 0xe8a013,
  4: 0x9b59b6,
};

/**
 * Shelf header: product name on one line, current price and tier on the
 * second. A fresh material/texture per call, so refreshShelves can swap
 * it in on price changes and dispose the previous one.
 */
function shelfHeaderMaterial(product: Product, price: number): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#22262b';
  ctx.fillRect(0, 0, 1024, 160);
  ctx.fillStyle = `#${TIER_COLOURS[product.tier].toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 148, 1024, 12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f5f2ea';
  let fontSize = 64;
  ctx.font = `bold ${String(fontSize)}px sans-serif`;
  while (ctx.measureText(product.name).width > 960 && fontSize > 32) {
    fontSize -= 4;
    ctx.font = `bold ${String(fontSize)}px sans-serif`;
  }
  ctx.fillText(product.name, 512, 58);
  const tierLabel = TIERS.find((entry) => entry.tier === product.tier)?.label ?? '';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(`£${price.toFixed(2)}  ·  Tier ${String(product.tier)} — ${tierLabel}`, 512, 118);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 });
}

/** Fascia banner: the shop name in large letters above the shopfront window. */
function fasciaMaterial(): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 100;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#173a4d';
  ctx.fillRect(0, 0, 1200, 100);
  ctx.fillStyle = '#e8a013';
  ctx.fillRect(0, 88, 1200, 12);
  ctx.fillStyle = '#f5f2ea';
  ctx.font = 'bold 68px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TECH SHOP', 600, 46);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 });
}

/**
 * Wood for one crate. Created per crate (rather than shared module
 * singletons) so disposeGroupContents can release the material and its
 * texture when a refresh rebuilds the back-room crates, as it does for
 * the per-build text sprites. Each seed gives a distinct grain.
 */
function crateWoodMaterial(seed: number, tint = 0xffffff): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: makeWoodTexture(seed),
    color: tint,
    roughness: 0.85,
  });
}

/** Stencilled front label: product name and quantity on a pale board. */
function crateFrontLabel(name: string, quantity: number): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#e9dfc6';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#332612';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, 464, 112);
  // Deterministic speckle so the stencil reads as painted, not printed.
  ctx.fillStyle = 'rgba(51,38,18,0.08)';
  for (let i = 0; i < 24; i++) {
    ctx.fillRect((i * 37 + 13) % 512, (i * 53 + 7) % 160, 4, 2);
  }
  ctx.fillStyle = '#2b2013';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let fontSize = 62;
  ctx.font = `bold ${String(fontSize)}px sans-serif`;
  while (ctx.measureText(name.toUpperCase()).width > 440 && fontSize > 28) {
    fontSize -= 4;
    ctx.font = `bold ${String(fontSize)}px sans-serif`;
  }
  ctx.fillText(name.toUpperCase(), 256, 58);
  ctx.font = 'bold 46px sans-serif';
  ctx.fillText(`QTY ${String(quantity)}`, 256, 116);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const mesh = new THREE.Mesh(
    cachedPlaneGeometry(0.68, 0.22),
    new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9 }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

/** A delivery crate for one product, base at local origin, ~0.9 m wide. */
export function buildCrateVisual(productId: string, quantity: number): THREE.Group {
  const product = productById(productId);
  const bodyMat = crateWoodMaterial(21);
  const lidMat = crateWoodMaterial(22, 0xd9c8ac);
  const battenMat = crateWoodMaterial(23, 0xb8a68a);
  const seamMat = new THREE.MeshStandardMaterial({ color: 0x2f2013, roughness: 1 });
  const group = new THREE.Group();
  group.add(box(0.9, 0.65, 0.9, bodyMat, 0, 0.33, 0));
  // Corner battens, proud of the body on both faces they straddle.
  for (const x of [-0.43, 0.43]) {
    for (const z of [-0.43, 0.43]) {
      group.add(box(0.1, 0.65, 0.1, battenMat, x, 0.33, z));
    }
  }
  // Horizontal rails between the corners, framing the front label.
  for (const y of [0.13, 0.53]) {
    group.add(box(0.76, 0.09, 0.04, battenMat, 0, y, 0.46));
    group.add(box(0.76, 0.09, 0.04, battenMat, 0, y, -0.46));
    group.add(box(0.04, 0.09, 0.76, battenMat, 0.46, y, 0));
    group.add(box(0.04, 0.09, 0.76, battenMat, -0.46, y, 0));
  }
  // Dark lid seam, then the lid overhanging it.
  group.add(box(0.94, 0.04, 0.94, seamMat, 0, 0.67, 0));
  group.add(box(0.96, 0.08, 0.96, lidMat, 0, 0.73, 0));
  const frontLabel = crateFrontLabel(product.name, quantity);
  frontLabel.position.set(0, 0.33, 0.455);
  group.add(frontLabel);
  // Floating label retained for distance readability.
  const label = textSprite(`${product.name} x${String(quantity)}`);
  label.position.set(0, 1.09, 0);
  group.add(label);
  return group;
}

/** Shop floor x: -10..10, z: -7..7. Back room is z > 3.5, entered via a central doorway.
 * Shelf bays come from SHELF_POSITIONS in core/state.ts — one per product.
 * The floor plan and every collider live in core/layout.ts; keep meshes in step. */

export function buildShop(state: GameState): ShopBuild {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x11151c);
  scene.fog = new THREE.Fog(0x11151c, 15, 45);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x556677, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d9, 1.9);
  sun.position.set(4, 10, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -12;
  sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 10;
  sun.shadow.camera.bottom = -10;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 30;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  for (const x of [-7, -2.5, 2.5, 7]) {
    // Recessed housing flush with the ceiling, panel inset below it.
    scene.add(box(2.4, 0.05, 1.0, HOUSING_MAT, x, 3.5, -2));
    const panel = new THREE.Mesh(
      cachedBoxGeometry(2.2, 0.08, 0.8),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 0.9,
      }),
    );
    panel.position.set(x, 3.47, -2);
    scene.add(panel);
    const light = new THREE.PointLight(0xffffff, 12, 12, 1.8);
    light.position.set(x, 3.1, -2);
    scene.add(light);
  }
  const floor = new THREE.Mesh(cachedPlaneGeometry(20, 14), FLOOR_MAT);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const backRoomFloor = new THREE.Mesh(cachedPlaneGeometry(20, 3.5), BACK_ROOM_FLOOR_MAT);
  backRoomFloor.rotation.x = -Math.PI / 2;
  backRoomFloor.position.set(0, 0.01, 5.25);
  backRoomFloor.receiveShadow = true;
  scene.add(backRoomFloor);
  const ceiling = new THREE.Mesh(cachedPlaneGeometry(20, 14), CEILING_MAT);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 3.5;
  ceiling.receiveShadow = true;
  scene.add(ceiling);
  // North (shopfront) wall, split around the customer door opening; a
  // lintel closes the wall above the 2.4 m door height.
  const doorWest = SHOPFRONT_DOOR_X - SHOPFRONT_DOOR_HALF_WIDTH;
  const doorEast = SHOPFRONT_DOOR_X + SHOPFRONT_DOOR_HALF_WIDTH;
  scene.add(box(doorWest + 10, 3.5, 0.3, WALL_MAT, (doorWest - 10) / 2, 1.75, -7.15));
  scene.add(box(10 - doorEast, 3.5, 0.3, WALL_MAT, (doorEast + 10) / 2, 1.75, -7.15));
  scene.add(box(doorEast - doorWest, 1.1, 0.3, WALL_MAT, SHOPFRONT_DOOR_X, 2.95, -7.15));
  // Door frame: posts flush with the opening and a header under the lintel.
  scene.add(box(0.12, 2.4, 0.36, HOUSING_MAT, doorWest + 0.06, 1.2, -7.15));
  scene.add(box(0.12, 2.4, 0.36, HOUSING_MAT, doorEast - 0.06, 1.2, -7.15));
  scene.add(box(doorEast - doorWest, 0.12, 0.36, HOUSING_MAT, SHOPFRONT_DOOR_X, 2.4, -7.15));
  // Door panel swung open outwards, flat against the street face of the wall.
  scene.add(box(doorEast - doorWest - 0.24, 2.3, 0.04, HOUSING_MAT, doorEast + 0.48, 1.15, -7.34));
  const openSign = textSprite('OPEN');
  openSign.scale.set(0.6, 0.12, 1);
  openSign.position.set(SHOPFRONT_DOOR_X, 2.62, -6.9);
  scene.add(openSign);
  scene.add(box(20, 3.5, 0.3, WALL_MAT, 0, 1.75, 7.15));
  scene.add(box(0.3, 3.5, 14, WALL_MAT, -10.15, 1.75, 0));
  scene.add(box(0.3, 3.5, 14, WALL_MAT, 10.15, 1.75, 0));
  // Partition with doorway gap |x| < 1.
  scene.add(box(9, 3.5, 0.3, WALL_MAT, -5.5, 1.75, 3.5));
  scene.add(box(9, 3.5, 0.3, WALL_MAT, 5.5, 1.75, 3.5));
  // Door frame: posts flush with the wall ends and a lintel across the top.
  scene.add(box(0.14, 2.4, 0.36, SHELF_MAT, -1.0, 1.2, 3.5));
  scene.add(box(0.14, 2.4, 0.36, SHELF_MAT, 1.0, 1.2, 3.5));
  scene.add(box(2.14, 0.15, 0.36, SHELF_MAT, 0, 2.475, 3.5));
  // Solid door panel hinged at the west post, ajar (~35°) into the back room.
  // Its footprint is the BACK_ROOM_DOOR_PANEL collider in core/layout.ts.
  const doorGroup = new THREE.Group();
  doorGroup.position.set(BACK_ROOM_DOOR_HINGE.x, 0, BACK_ROOM_DOOR_HINGE.z);
  doorGroup.rotation.y = -BACK_ROOM_DOOR_OPEN_RADIANS;
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x6b4f33, roughness: 0.7 });
  const doorPanel = box(
    BACK_ROOM_DOOR_LENGTH,
    2.4,
    0.05,
    doorMat,
    BACK_ROOM_DOOR_LENGTH / 2,
    1.2,
    0,
  );
  doorGroup.add(doorPanel);
  doorGroup.add(box(0.05, 0.05, 0.05, HOUSING_MAT, 1.72, 1.05, 0.05));
  scene.add(doorGroup);

  // Shopfront window on the north wall interior face (z = -6.9), proud of
  // the wall, with a display ledge flush against it (z -7.1..-6.9).
  const frameMat = HOUSING_MAT;
  scene.add(box(4.2, 0.12, 0.08, frameMat, 0, 2.76, -6.88)); // top rail
  scene.add(box(4.2, 0.12, 0.08, frameMat, 0, 0.9, -6.88)); // bottom rail
  scene.add(box(0.12, 1.86, 0.08, frameMat, -2.04, 1.83, -6.88));
  scene.add(box(0.12, 1.86, 0.08, frameMat, 2.04, 1.83, -6.88));
  scene.add(box(0.08, 1.74, 0.06, frameMat, 0, 1.83, -6.87)); // centre mullion
  scene.add(box(3.96, 0.08, 0.06, frameMat, 0, 1.83, -6.87));
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbfe3f5,
    transparent: true,
    opacity: 0.25,
    roughness: 0.1,
    metalness: 0.3,
    depthWrite: false,
  });
  scene.add(box(3.96, 1.74, 0.02, glassMat, 0, 1.83, -6.89));
  scene.add(box(4.2, 0.08, 0.2, BOARD_MAT, 0, 0.86, -7.0)); // display ledge
  const heroLaptop = buildProduct('laptop');
  heroLaptop.position.set(-1.3, 0.9, -6.88);
  scene.add(heroLaptop);
  const heroMonitor = buildProduct('monitor');
  heroMonitor.position.set(0, 0.9, -6.95);
  scene.add(heroMonitor);
  const heroConsole = buildProduct('console');
  heroConsole.position.set(1.3, 0.9, -6.92);
  scene.add(heroConsole);

  // Fascia signage above the window.
  const fascia = new THREE.Mesh(cachedPlaneGeometry(6, 0.5), fasciaMaterial());
  fascia.position.set(0, 3.15, -6.88);
  fascia.receiveShadow = true;
  scene.add(fascia);

  // Back-room racks flush against the side walls, clear of the crate grid
  // (x -8..0, z 5.3..6.45) and the doorway. Depth 0.35, height 2.2, 3 shelves.
  for (const rackX of [-9.825, 9.825]) {
    const wallSide = rackX < 0 ? -1 : 1;
    scene.add(box(0.04, 2.2, 2.6, SHELF_MAT, rackX + wallSide * 0.155, 1.1, 5.5));
    scene.add(box(0.35, 2.2, 0.06, SHELF_MAT, rackX, 1.1, 4.23));
    scene.add(box(0.35, 2.2, 0.06, SHELF_MAT, rackX, 1.1, 6.77));
    for (const shelfY of [0.4, 1.1, 1.8]) {
      scene.add(box(0.35, 0.05, 2.6, BOARD_MAT, rackX, shelfY, 5.5));
    }
  }

  const interactables: Interactable[] = [];

  const shelfBoards: {
    upperGroup: THREE.Group;
    lowerGroup: THREE.Group;
    slot: ShelfSlot;
    statusMat: THREE.MeshStandardMaterial;
    header: THREE.Mesh;
  }[] = [];
  state.shelves.forEach((slot, index) => {
    const { x, z } = shelfPosition(index);
    const product = productById(slot.productId);
    scene.add(box(2.4, 1.9, 0.08, SHELF_MAT, x, 0.95, z - 0.3)); // back panel
    scene.add(box(0.08, 1.9, 0.7, SHELF_MAT, x - 1.16, 0.95, z)); // side posts
    scene.add(box(0.08, 1.9, 0.7, SHELF_MAT, x + 1.16, 0.95, z));
    scene.add(box(2.4, 0.06, 0.7, BOARD_MAT, x, 1.2, z)); // upper board
    scene.add(box(2.4, 0.06, 0.7, BOARD_MAT, x, 0.55, z)); // lower board
    // End caps capping each board end.
    for (const boardTop of [1.23, 0.58]) {
      for (const endX of [x - 1.2, x + 1.2]) {
        scene.add(box(0.06, 0.28, 0.7, SHELF_MAT, endX, boardTop + 0.14, z));
      }
    }
    // Tier-colour stripe on the back panel, above the upper board.
    const stripeMat = new THREE.MeshStandardMaterial({
      color: TIER_COLOURS[product.tier],
      roughness: 0.6,
    });
    scene.add(box(2.4, 0.09, 0.03, stripeMat, x, 1.85, z - 0.245));
    const upperGroup = new THREE.Group();
    upperGroup.position.set(x, 1.23, z + 0.05);
    scene.add(upperGroup);
    const lowerGroup = new THREE.Group();
    lowerGroup.position.set(x, 0.58, z + 0.05);
    scene.add(lowerGroup);
    const statusMat = new THREE.MeshStandardMaterial({ emissive: 0x000000 });
    scene.add(box(1.2, 0.09, 0.04, statusMat, x, 1.98, z + 0.42)); // stock-level cue
    const header = new THREE.Mesh(
      cachedPlaneGeometry(2.2, 0.34),
      shelfHeaderMaterial(product, state.prices[product.id] ?? product.defaultSellPrice),
    );
    header.position.set(x, 2.25, z + 0.42);
    header.receiveShadow = true;
    scene.add(header);
    shelfBoards.push({ upperGroup, lowerGroup, slot, statusMat, header });
    interactables.push({
      id: `shelf:${slot.id}`,
      kind: 'shelf',
      label: `Shelf — ${productById(slot.productId).name}`,
      position: new THREE.Vector3(shelfFrontPosition(index).x, 1.2, shelfFrontPosition(index).z),
      radius: 2.2,
    });
  });

  const furnitureDark = new THREE.MeshStandardMaterial({
    color: 0x22262b,
    roughness: 0.55,
    metalness: 0.25,
  });
  const furnitureLight = new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.5 });
  const furnitureMetal = new THREE.MeshStandardMaterial({
    color: 0xb8bec6,
    roughness: 0.3,
    metalness: 0.85,
  });
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xf5f2ea, roughness: 0.95 });

  // Till counter (south-west of the shop floor). Top at y = 1.05.
  scene.add(box(2.6, 1.05, 1.0, COUNTER_MAT, -8.2, 0.53, 1.8));
  // Cash drawer at the west end, with a handle bar on its front edge.
  scene.add(box(0.55, 0.08, 0.65, furnitureDark, -8.85, 1.09, 1.8));
  scene.add(box(0.3, 0.025, 0.025, furnitureMetal, -8.85, 1.14, 2.14));
  // Checkout display on a stand, facing south.
  scene.add(box(0.34, 0.02, 0.24, furnitureDark, -7.9, 1.06, 1.75));
  scene.add(box(0.06, 0.18, 0.04, furnitureDark, -7.9, 1.15, 1.78));
  const tillBezel = box(0.62, 0.42, 0.05, furnitureDark, -7.9, 1.4, 1.78);
  tillBezel.rotation.x = -0.2;
  scene.add(tillBezel);
  const tillScreen = box(
    0.54,
    0.34,
    0.02,
    createScreenUiMaterial({ hue: 145, seed: 7, orientation: 'landscape', layout: 'desktop' }),
    -7.9,
    1.4,
    1.82,
  );
  tillScreen.rotation.x = -0.2;
  scene.add(tillScreen);
  // Receipt printer with a paper slot and a strip trailing over the top.
  scene.add(box(0.42, 0.14, 0.36, furnitureLight, -7.1, 1.12, 1.8));
  scene.add(box(0.36, 0.015, 0.04, furnitureDark, -7.1, 1.2, 1.78));
  scene.add(box(0.28, 0.005, 0.25, paperMat, -7.1, 1.195, 1.62));
  // Card reader: small tilted body with a dark keypad face, south-east corner.
  const cardReader = new THREE.Group();
  cardReader.position.set(-7.45, 1.07, 2.05);
  cardReader.rotation.x = 0.35;
  cardReader.add(box(0.12, 0.03, 0.18, furnitureDark, 0, 0, 0));
  cardReader.add(box(0.09, 0.012, 0.13, furnitureMetal, 0, 0.018, 0));
  scene.add(cardReader);
  interactables.push({
    id: 'till',
    kind: 'till',
    label: 'Till',
    position: new THREE.Vector3(-8.2, 1.1, 1.8),
    radius: 2.4,
  });

  // Shop computer desk (south-east of the shop floor). Top at y = 0.75.
  scene.add(box(2.6, 0.75, 1.0, COUNTER_MAT, 8.2, 0.38, 1.8));
  // Monitor on a stand (base, neck, bezel and screen), facing south.
  scene.add(box(0.36, 0.025, 0.26, furnitureDark, 8.2, 0.765, 1.6));
  scene.add(box(0.06, 0.22, 0.05, furnitureDark, 8.2, 0.89, 1.65));
  const monitorBezel = box(0.9, 0.55, 0.05, furnitureDark, 8.2, 1.22, 1.68);
  monitorBezel.rotation.x = -0.12;
  scene.add(monitorBezel);
  const monitorScreen = box(
    0.82,
    0.47,
    0.02,
    createScreenUiMaterial({ hue: 215, seed: 11, orientation: 'landscape', layout: 'desktop' }),
    8.2,
    1.22,
    1.71,
  );
  monitorScreen.rotation.x = -0.12;
  scene.add(monitorScreen);
  // Keyboard: base, 3 rows of 9 keycaps and a spacebar.
  scene.add(box(0.62, 0.03, 0.26, furnitureDark, 8.05, 0.765, 2.0));
  const keyAccent = new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.45 });
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 9; col++) {
      scene.add(
        box(
          0.055,
          0.02,
          0.05,
          row === 0 && col === 0 ? keyAccent : furnitureLight,
          8.05 + (col - 4) * 0.065,
          0.79,
          1.9 + row * 0.06,
        ),
      );
    }
  }
  scene.add(box(0.3, 0.02, 0.055, furnitureMetal, 8.05, 0.79, 2.09));
  // Mouse beside the keyboard: two-tone top and a scroll-wheel nub.
  scene.add(box(0.09, 0.05, 0.15, furnitureLight, 8.75, 0.78, 2.0));
  scene.add(box(0.09, 0.02, 0.07, furnitureDark, 8.75, 0.815, 1.97));
  scene.add(box(0.02, 0.02, 0.035, furnitureMetal, 8.75, 0.82, 1.97));
  interactables.push({
    id: 'computer',
    kind: 'computer',
    label: 'Shop computer',
    position: new THREE.Vector3(8.2, 1.1, 1.8),
    radius: 2.4,
  });

  function refreshShelves(current: GameState): void {
    for (const { upperGroup, lowerGroup, slot, statusMat, header } of shelfBoards) {
      const live = current.shelves.find((entry) => entry.id === slot.id);
      disposeGroupContents(upperGroup);
      disposeGroupContents(lowerGroup);
      const count = live?.stock ?? 0;
      // Upper board gets the ceil half, lower the floor half (8 -> 4 + 4),
      // each in a 4-column grid.
      const upperCount = Math.ceil(count / 2);
      const lowerCount = count - upperCount;
      const product = productById(slot.productId);
      for (let i = 0; i < upperCount; i++) {
        const item = buildProduct(product.shape);
        item.position.set(-0.85 + (i % 4) * 0.55, 0, Math.floor(i / 4) * 0.28);
        upperGroup.add(item);
      }
      for (let i = 0; i < lowerCount; i++) {
        const item = buildProduct(product.shape);
        item.position.set(-0.85 + (i % 4) * 0.55, 0, Math.floor(i / 4) * 0.28);
        lowerGroup.add(item);
      }
      // Redraw the header so a price change shows without rebuilding the shop.
      const oldMaterial = header.material as THREE.MeshStandardMaterial;
      const newMaterial = shelfHeaderMaterial(
        product,
        current.prices[product.id] ?? product.defaultSellPrice,
      );
      if (oldMaterial.map) oldMaterial.map.dispose();
      oldMaterial.dispose();
      header.material = newMaterial;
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
    disposeGroupContents(storageGroup);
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

  return { scene, interactables, crateInteractables, refreshShelves, refreshStorage };
}

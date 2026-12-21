import * as THREE from 'three';
import type { Customer } from '../core/customers.js';
import type { GameState } from '../core/state.js';
import { textSprite } from './shop.js';

const PALETTE = [0x3a6ea5, 0xb8543a, 0x4d9e57, 0x8e6fc2, 0xc9a227, 0x4a9e94];

function colourFor(customerId: string): number {
  let hash = 0;
  for (const char of customerId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length] ?? 0x3a6ea5;
}

/*
 * Geometry and materials are shared by every customer (#30): ~40 customers
 * a day each allocating their own would grow GPU memory all session. They
 * live for the page's lifetime and are never disposed.
 */
const BODY_GEOMETRY = new THREE.CapsuleGeometry(0.27, 0.65, 6, 12);
const HEAD_GEOMETRY = new THREE.SphereGeometry(0.18, 16, 12);
const LEG_GEOMETRY = new THREE.BoxGeometry(0.14, 0.55, 0.16);
const HEAD_MATERIAL = new THREE.MeshStandardMaterial({ color: 0xe8c39e, roughness: 0.6 });
const LEG_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.8 });
const BODY_MATERIALS = new Map(
  PALETTE.map((colour) => [
    colour,
    new THREE.MeshStandardMaterial({ color: colour, roughness: 0.7 }),
  ]),
);

function bodyMaterialFor(customerId: string): THREE.MeshStandardMaterial {
  const colour = colourFor(customerId);
  let material = BODY_MATERIALS.get(colour);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.7 });
    BODY_MATERIALS.set(colour, material);
  }
  return material;
}

export function buildCustomerVisual(customer: Customer): THREE.Group {
  const group = new THREE.Group();
  const body = new THREE.Mesh(BODY_GEOMETRY, bodyMaterialFor(customer.id));
  body.position.y = 0.95;
  body.castShadow = true;
  const head = new THREE.Mesh(HEAD_GEOMETRY, HEAD_MATERIAL);
  head.position.y = 1.72;
  head.castShadow = true;
  const leftLeg = new THREE.Mesh(LEG_GEOMETRY, LEG_MATERIAL);
  leftLeg.position.set(-0.13, 0.28, 0);
  const rightLeg = new THREE.Mesh(LEG_GEOMETRY, LEG_MATERIAL);
  rightLeg.position.set(0.13, 0.28, 0);
  group.add(body, head, leftLeg, rightLeg);
  return group;
}

/**
 * Patience sprites are per-customer (their canvas texture holds the text),
 * so release the material and texture. The sprite geometry is three.js's
 * shared module-level quad and must not be disposed.
 */
function disposeSprite(sprite: THREE.Sprite): void {
  sprite.removeFromParent();
  sprite.material.map?.dispose();
  sprite.material.dispose();
}

interface VisualEntry {
  group: THREE.Group;
  patienceSprite: THREE.Sprite | null;
  lastPatienceSecond: number;
}

/** Owns customer meshes in the scene; call update(state) each frame. */
export class CustomerRenderer {
  private readonly visuals = new Map<string, VisualEntry>();

  constructor(private readonly scene: THREE.Scene) {}

  update(state: GameState): void {
    const alive = new Set(state.customers.map((customer) => customer.id));
    for (const [id, entry] of this.visuals) {
      if (!alive.has(id)) {
        if (entry.patienceSprite) disposeSprite(entry.patienceSprite);
        this.scene.remove(entry.group);
        this.visuals.delete(id);
      }
    }
    for (const customer of state.customers) {
      let entry = this.visuals.get(customer.id);
      if (!entry) {
        entry = {
          group: buildCustomerVisual(customer),
          patienceSprite: null,
          lastPatienceSecond: -1,
        };
        this.visuals.set(customer.id, entry);
        this.scene.add(entry.group);
      }
      entry.group.position.set(customer.position.x, 0, customer.position.z);
      entry.group.rotation.y = customer.facing;
      if (customer.phase === 'queued') {
        const seconds = Math.ceil(customer.patience);
        if (entry.patienceSprite === null || entry.lastPatienceSecond !== seconds) {
          if (entry.patienceSprite) disposeSprite(entry.patienceSprite);
          const sprite = textSprite(`${String(seconds)}s`);
          sprite.scale.set(0.55, 0.1, 1);
          sprite.position.set(0, 2.1, 0);
          sprite.material.color.setHex(customer.patience < 10 ? 0xff9d8a : 0xffffff);
          entry.patienceSprite = sprite;
          entry.lastPatienceSecond = seconds;
          entry.group.add(sprite);
        }
      } else if (entry.patienceSprite) {
        disposeSprite(entry.patienceSprite);
        entry.patienceSprite = null;
        entry.lastPatienceSecond = -1;
      }
    }
  }
}

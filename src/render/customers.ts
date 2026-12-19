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

export function buildCustomerVisual(customer: Customer): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: colourFor(customer.id),
    roughness: 0.7,
  });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.65, 6, 12), bodyMat);
  body.position.y = 0.95;
  body.castShadow = true;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xe8c39e, roughness: 0.6 }),
  );
  head.position.y = 1.72;
  head.castShadow = true;
  const legMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.8 });
  const legGeo = new THREE.BoxGeometry(0.14, 0.55, 0.16);
  const leftLeg = new THREE.Mesh(legGeo, legMat);
  leftLeg.position.set(-0.13, 0.28, 0);
  const rightLeg = new THREE.Mesh(legGeo, legMat);
  rightLeg.position.set(0.13, 0.28, 0);
  group.add(body, head, leftLeg, rightLeg);
  return group;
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
          if (entry.patienceSprite) entry.group.remove(entry.patienceSprite);
          const sprite = textSprite(`${String(seconds)}s`);
          sprite.scale.set(0.55, 0.1, 1);
          sprite.position.set(0, 2.1, 0);
          sprite.material.color.setHex(customer.patience < 10 ? 0xff9d8a : 0xffffff);
          entry.patienceSprite = sprite;
          entry.lastPatienceSecond = seconds;
          entry.group.add(sprite);
        }
      } else if (entry.patienceSprite) {
        entry.group.remove(entry.patienceSprite);
        entry.patienceSprite = null;
        entry.lastPatienceSecond = -1;
      }
    }
  }
}

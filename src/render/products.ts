import * as THREE from 'three';
import type { ProductShape } from '../core/catalogue.js';

const MAT = new THREE.MeshStandardMaterial({ color: 0x2f6f4f, roughness: 0.5, metalness: 0.1 });
const MAT_DARK = new THREE.MeshStandardMaterial({
  color: 0x22262b,
  roughness: 0.6,
  metalness: 0.2,
});
const MAT_LIGHT = new THREE.MeshStandardMaterial({
  color: 0xd8dde2,
  roughness: 0.4,
  metalness: 0.1,
});

function box(w: number, h: number, d: number, mat: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Small recognisable procedural product, ~0.25 m wide, sitting on a shelf board. */
export function buildProduct(shape: ProductShape): THREE.Group {
  const group = new THREE.Group();
  switch (shape) {
    case 'mouse': {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), MAT);
      body.scale.set(1, 0.55, 1.4);
      body.position.y = 0.06;
      body.castShadow = true;
      group.add(body);
      break;
    }
    case 'keyboard': {
      const base = box(0.42, 0.03, 0.16, MAT_DARK);
      base.position.y = 0.015;
      group.add(base);
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 6; col++) {
          const key = box(0.05, 0.02, 0.04, MAT_LIGHT);
          key.position.set(-0.175 + col * 0.07, 0.045, -0.05 + row * 0.05);
          group.add(key);
        }
      }
      break;
    }
    case 'cable': {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 8, 24), MAT_DARK);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 0.03;
      coil.castShadow = true;
      group.add(coil);
      break;
    }
    case 'headset': {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.02, 8, 24, Math.PI), MAT_DARK);
      band.position.y = 0.13;
      band.castShadow = true;
      group.add(band);
      const left = box(0.06, 0.12, 0.08, MAT);
      left.position.set(-0.13, 0.08, 0);
      const right = left.clone();
      right.position.x = 0.13;
      group.add(left, right);
      break;
    }
  }
  return group;
}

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
/** Backlit display: pale screen with a cool emissive glow. */
const MAT_SCREEN = new THREE.MeshStandardMaterial({
  color: 0xbfe3f5,
  emissive: 0x7ec8e8,
  emissiveIntensity: 0.55,
  roughness: 0.25,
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
      const wheel = box(0.03, 0.05, 0.02, MAT_DARK);
      wheel.position.set(0, 0.13, 0.02);
      group.add(body, wheel);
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
      const spacebar = box(0.2, 0.02, 0.045, MAT_LIGHT);
      spacebar.position.set(0, 0.045, 0.11);
      group.add(spacebar);
      break;
    }
    case 'cable': {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 8, 24), MAT_DARK);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 0.03;
      coil.castShadow = true;
      const plug = box(0.05, 0.06, 0.09, MAT_LIGHT);
      plug.position.set(0.12, 0.03, 0);
      group.add(coil, plug);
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
      const mic = box(0.1, 0.02, 0.02, MAT_DARK);
      mic.position.set(-0.07, 0.05, 0.05);
      group.add(left, right, mic);
      break;
    }
    case 'gpu': {
      const board = box(0.5, 0.06, 0.18, MAT_DARK);
      board.position.y = 0.03;
      group.add(board);
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 16), MAT);
      fan.position.set(-0.1, 0.075, 0);
      fan.castShadow = true;
      const fan2 = fan.clone();
      fan2.position.x = 0.05;
      const bracket = box(0.04, 0.12, 0.18, MAT_LIGHT);
      bracket.position.set(0.23, 0.06, 0);
      group.add(fan, fan2, bracket);
      break;
    }
    case 'cpu': {
      const chip = box(0.16, 0.05, 0.16, MAT_LIGHT);
      chip.position.y = 0.025;
      group.add(chip);
      const top = box(0.11, 0.03, 0.11, MAT_DARK);
      top.position.y = 0.065;
      group.add(top);
      break;
    }
    case 'ram': {
      const stick = box(0.42, 0.03, 0.07, MAT_DARK);
      stick.position.y = 0.015;
      group.add(stick);
      for (let i = 0; i < 5; i++) {
        const cell = box(0.06, 0.05, 0.06, MAT);
        cell.position.set(-0.16 + i * 0.08, 0.04, 0);
        group.add(cell);
      }
      break;
    }
    case 'laptop': {
      const base = box(0.42, 0.03, 0.3, MAT_DARK);
      base.position.y = 0.015;
      group.add(base);
      const screen = box(0.42, 0.27, 0.02, MAT_DARK);
      screen.position.set(0, 0.15, -0.14);
      screen.rotation.x = -0.15;
      group.add(screen);
      const display = box(0.36, 0.21, 0.01, MAT_SCREEN);
      display.position.set(0, 0.15, -0.125);
      display.rotation.x = -0.15;
      group.add(display);
      break;
    }
    case 'phone': {
      const body = box(0.11, 0.24, 0.02, MAT_DARK);
      body.position.y = 0.12;
      group.add(body);
      const screen = box(0.09, 0.2, 0.01, MAT_SCREEN);
      screen.position.set(0, 0.12, 0.012);
      group.add(screen);
      break;
    }
    case 'console': {
      const body = box(0.42, 0.09, 0.2, MAT_DARK);
      body.position.y = 0.045;
      group.add(body);
      const leftPad = box(0.08, 0.05, 0.14, MAT);
      leftPad.position.set(-0.28, 0.025, 0);
      const rightPad = leftPad.clone();
      rightPad.position.x = 0.28;
      const lightStrip = box(0.3, 0.02, 0.02, MAT_SCREEN);
      lightStrip.position.set(0, 0.095, 0.11);
      group.add(leftPad, rightPad, lightStrip);
      break;
    }
    case 'monitor': {
      const screen = box(0.48, 0.3, 0.03, MAT_DARK);
      screen.position.y = 0.22;
      group.add(screen);
      const display = box(0.43, 0.25, 0.01, MAT_SCREEN);
      display.position.set(0, 0.22, 0.018);
      group.add(display);
      const stand = box(0.04, 0.12, 0.04, MAT_DARK);
      stand.position.y = 0.06;
      const base = box(0.18, 0.02, 0.12, MAT_DARK);
      base.position.y = 0.01;
      group.add(stand, base);
      break;
    }
  }
  return group;
}

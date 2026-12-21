import * as THREE from 'three';
import type { ProductShape } from '../core/catalogue.js';
import { createScreenUiMaterial } from './screenUi.js';
import { retainShared } from './textures.js';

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

interface ProductTemplate {
  readonly group: THREE.Group;
  /** Bounding-box width (x) and depth (z) of the unscaled model, in metres. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** Bounding-box centre z, so facings can align models by their front. */
  readonly centreZ: number;
}

/*
 * One template per shape (#29). Shelves show up to 16 units per bay and
 * are rebuilt on every pick, so each unit is a clone that shares the
 * template's geometry, materials and screen textures; retainShared keeps
 * disposeGroupContents from releasing them.
 */
const templates = new Map<ProductShape, ProductTemplate>();

function template(shape: ProductShape): ProductTemplate {
  const cached = templates.get(shape);
  if (cached) return cached;
  const group = buildProductModel(shape);
  retainShared(group);
  const bounds = new THREE.Box3().setFromObject(group);
  const size = bounds.getSize(new THREE.Vector3());
  const centre = bounds.getCenter(new THREE.Vector3());
  const built = { group, width: size.x, height: size.y, depth: size.z, centreZ: centre.z };
  templates.set(shape, built);
  return built;
}

/** Small recognisable procedural product sitting at local y = 0. */
export function buildProduct(shape: ProductShape): THREE.Group {
  return template(shape).group.clone();
}

/**
 * One shelf facing: the product enlarged (up to 1.6×) to fill a slot
 * `maxWidth` wide and `maxHeight` tall, with a duplicate behind it when two
 * fit in `boardDepth`, so a full board reads as full (#29). The facing's
 * front edge sits at local z = boardDepth / 2.
 */
export function buildShelfFacing(
  shape: ProductShape,
  maxWidth: number,
  maxHeight: number,
  boardDepth: number,
): THREE.Group {
  const { width, height, depth } = template(shape);
  const fitted = Math.min(1.6, maxWidth / width, maxHeight / height);
  const rows = depth * fitted <= boardDepth / 2 ? 2 : 1;
  const scale = Math.min(fitted, boardDepth / rows / depth);
  const rowDepth = depth * scale;
  const facing = new THREE.Group();
  for (let row = 0; row < rows; row++) {
    const item = buildProduct(shape);
    item.scale.setScalar(scale);
    item.position.z = boardDepth / 2 - rowDepth * (row + 0.5) - template(shape).centreZ * scale;
    facing.add(item);
  }
  return facing;
}

function buildProductModel(shape: ProductShape): THREE.Group {
  const group = new THREE.Group();
  switch (shape) {
    case 'mouse': {
      const matShellLower = new THREE.MeshStandardMaterial({
        color: 0x2e3a45,
        roughness: 0.45,
        metalness: 0.3,
      });
      const matShellUpper = new THREE.MeshStandardMaterial({
        color: 0xe8e6e0,
        roughness: 0.35,
        metalness: 0.1,
      });
      const matAccent = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.4 });
      const matWheel = new THREE.MeshStandardMaterial({
        color: 0x111417,
        roughness: 0.5,
        metalness: 0.4,
      });
      const lower = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), matShellLower);
      lower.scale.set(1, 0.55, 1.4);
      lower.position.y = 0.06;
      lower.castShadow = true;
      const upper = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), matShellUpper);
      upper.scale.set(0.82, 0.42, 1.05);
      upper.position.set(0, 0.075, 0.015);
      upper.castShadow = true;
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.028, 12), matWheel);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(0, 0.125, 0.02);
      wheel.castShadow = true;
      const accentLeft = box(0.012, 0.02, 0.09, matAccent);
      accentLeft.position.set(-0.105, 0.05, -0.02);
      const accentRight = accentLeft.clone();
      accentRight.position.x = 0.105;
      group.add(lower, upper, wheel, accentLeft, accentRight);
      break;
    }
    case 'keyboard': {
      const matBase = new THREE.MeshStandardMaterial({
        color: 0x1d3557,
        roughness: 0.55,
        metalness: 0.2,
      });
      const matKey = new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.5 });
      const matAccent = new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.45 });
      const matSpacebar = new THREE.MeshStandardMaterial({ color: 0x00a896, roughness: 0.45 });
      const base = box(0.42, 0.03, 0.16, matBase);
      base.position.y = 0.015;
      group.add(base);
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 5; col++) {
          const key = box(0.06, 0.02, 0.04, row === 0 && col === 0 ? matAccent : matKey);
          key.position.set(-0.15 + col * 0.075, 0.045, -0.05 + row * 0.05);
          group.add(key);
        }
      }
      const spacebar = box(0.24, 0.02, 0.045, matSpacebar);
      spacebar.position.set(0, 0.045, 0.11);
      group.add(spacebar);
      break;
    }
    case 'cable': {
      const matCoil = new THREE.MeshStandardMaterial({ color: 0xffc61a, roughness: 0.55 });
      const matCoilInner = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.55 });
      const matPlug = new THREE.MeshStandardMaterial({
        color: 0xd8dde2,
        roughness: 0.3,
        metalness: 0.8,
      });
      const matTip = new THREE.MeshStandardMaterial({
        color: 0x6b7280,
        roughness: 0.35,
        metalness: 0.9,
      });
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 8, 24), matCoil);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 0.03;
      coil.castShadow = true;
      const innerCoil = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 8, 24), matCoilInner);
      innerCoil.rotation.x = Math.PI / 2;
      innerCoil.position.set(0, 0.038, 0.012);
      innerCoil.castShadow = true;
      const plug = box(0.08, 0.045, 0.05, matPlug);
      plug.position.set(0.115, 0.025, 0);
      const tip = box(0.03, 0.024, 0.03, matTip);
      tip.position.set(0.17, 0.025, 0);
      group.add(coil, innerCoil, plug, tip);
      break;
    }
    case 'headset': {
      const matBand = new THREE.MeshStandardMaterial({
        color: 0x5b2d8e,
        roughness: 0.5,
        metalness: 0.1,
      });
      const matCup = new THREE.MeshStandardMaterial({
        color: 0x4c1d95,
        roughness: 0.45,
        metalness: 0.2,
      });
      const matPad = new THREE.MeshStandardMaterial({ color: 0xd63384, roughness: 0.9 });
      const matMic = new THREE.MeshStandardMaterial({
        color: 0x1f2937,
        roughness: 0.5,
        metalness: 0.3,
      });
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.02, 8, 24, Math.PI), matBand);
      band.position.y = 0.13;
      band.castShadow = true;
      group.add(band);
      const left = box(0.06, 0.12, 0.08, matCup);
      left.position.set(-0.13, 0.08, 0);
      const right = left.clone();
      right.position.x = 0.13;
      const leftPad = box(0.045, 0.09, 0.03, matPad);
      leftPad.position.set(-0.13, 0.08, 0.055);
      const rightPad = leftPad.clone();
      rightPad.position.x = 0.13;
      const mic = box(0.11, 0.018, 0.018, matMic);
      mic.position.set(-0.07, 0.05, 0.06);
      const micTip = box(0.035, 0.025, 0.025, matPad);
      micTip.position.set(-0.01, 0.05, 0.06);
      group.add(left, right, leftPad, rightPad, mic, micTip);
      break;
    }
    case 'gpu': {
      const matBackplate = new THREE.MeshStandardMaterial({
        color: 0x8c4a1f,
        roughness: 0.4,
        metalness: 0.7,
      });
      const matHub = new THREE.MeshStandardMaterial({
        color: 0x1f2937,
        roughness: 0.5,
        metalness: 0.3,
      });
      const matBlade = new THREE.MeshStandardMaterial({ color: 0xd9480f, roughness: 0.45 });
      const matBracket = new THREE.MeshStandardMaterial({
        color: 0xd1d5db,
        roughness: 0.3,
        metalness: 0.85,
      });
      const backplate = box(0.5, 0.03, 0.18, matBackplate);
      backplate.position.y = 0.015;
      group.add(backplate);
      for (const fanX of [-0.12, 0.04]) {
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.025, 16), matHub);
        hub.position.set(fanX, 0.0425, 0);
        hub.castShadow = true;
        group.add(hub);
        for (let blade = 0; blade < 4; blade++) {
          const angle = blade * (Math.PI / 2) + (fanX < 0 ? 0 : Math.PI / 4);
          const bladeMesh = box(0.09, 0.012, 0.03, matBlade);
          bladeMesh.position.set(fanX + Math.cos(angle) * 0.035, 0.055, Math.sin(angle) * 0.035);
          bladeMesh.rotation.y = -angle;
          group.add(bladeMesh);
        }
      }
      const bracket = box(0.04, 0.12, 0.18, matBracket);
      bracket.position.set(0.23, 0.06, 0);
      group.add(bracket);
      break;
    }
    case 'cpu': {
      const matSubstrate = new THREE.MeshStandardMaterial({
        color: 0x1e3a5f,
        roughness: 0.6,
        metalness: 0.2,
      });
      const matSpreader = new THREE.MeshStandardMaterial({
        color: 0xc9ced6,
        roughness: 0.25,
        metalness: 0.9,
      });
      const matPin = new THREE.MeshStandardMaterial({
        color: 0xd4a017,
        roughness: 0.35,
        metalness: 0.85,
      });
      const substrate = box(0.16, 0.02, 0.16, matSubstrate);
      substrate.position.y = 0.01;
      group.add(substrate);
      const heatSpreader = box(0.12, 0.035, 0.12, matSpreader);
      heatSpreader.position.y = 0.0375;
      group.add(heatSpreader);
      for (const pinX of [-0.065, 0.065]) {
        for (const pinZ of [-0.065, 0.065]) {
          const pin = box(0.015, 0.02, 0.015, matPin);
          pin.position.set(pinX, 0.02, pinZ);
          group.add(pin);
        }
      }
      break;
    }
    case 'ram': {
      const matPcb = new THREE.MeshStandardMaterial({
        color: 0x14854d,
        roughness: 0.55,
        metalness: 0.1,
      });
      const matCell = new THREE.MeshStandardMaterial({
        color: 0xd0d6dc,
        roughness: 0.3,
        metalness: 0.85,
      });
      const matContact = new THREE.MeshStandardMaterial({
        color: 0xd4a017,
        roughness: 0.35,
        metalness: 0.9,
      });
      const stick = box(0.42, 0.03, 0.07, matPcb);
      stick.position.y = 0.015;
      group.add(stick);
      for (let i = 0; i < 6; i++) {
        const cell = box(0.06, 0.05, 0.05, matCell);
        cell.position.set(-0.175 + i * 0.07, 0.055, 0);
        group.add(cell);
      }
      const contactStrip = box(0.42, 0.008, 0.015, matContact);
      contactStrip.position.set(0, 0.032, 0.032);
      group.add(contactStrip);
      break;
    }
    case 'laptop': {
      const base = box(0.42, 0.03, 0.3, MAT_DARK);
      base.position.y = 0.015;
      group.add(base);
      const lid = box(0.42, 0.27, 0.02, MAT_DARK);
      lid.position.set(0, 0.15, -0.14);
      lid.rotation.x = -0.15;
      group.add(lid);
      const display = box(
        0.36,
        0.21,
        0.01,
        createScreenUiMaterial({ hue: 215, seed: 17, orientation: 'landscape', layout: 'desktop' }),
      );
      display.position.set(0, 0.15, -0.125);
      display.rotation.x = -0.15;
      group.add(display);
      const hinge = box(0.3, 0.03, 0.03, MAT_DARK);
      hinge.position.set(0, 0.035, -0.135);
      const deckMat = new THREE.MeshStandardMaterial({
        color: 0x3a4046,
        roughness: 0.55,
        metalness: 0.15,
      });
      const keyboard = box(0.34, 0.008, 0.14, deckMat);
      keyboard.position.set(0, 0.034, 0);
      const trackpad = box(0.12, 0.008, 0.07, MAT_LIGHT);
      trackpad.position.set(0, 0.034, 0.095);
      group.add(hinge, keyboard, trackpad);
      break;
    }
    case 'phone': {
      const body = box(0.11, 0.24, 0.02, MAT_DARK);
      body.position.y = 0.12;
      group.add(body);
      const display = box(
        0.095,
        0.215,
        0.008,
        createScreenUiMaterial({ hue: 285, seed: 29, orientation: 'portrait', layout: 'feed' }),
      );
      display.position.set(0, 0.12, 0.011);
      group.add(display);
      const camera = box(0.06, 0.06, 0.01, MAT_DARK);
      camera.position.set(-0.02, 0.2, -0.015);
      const lensMat = new THREE.MeshStandardMaterial({
        color: 0x0b1220,
        roughness: 0.15,
        metalness: 0.6,
      });
      const lens = box(0.026, 0.026, 0.012, lensMat);
      lens.position.set(-0.02, 0.2, -0.022);
      group.add(camera, lens);
      break;
    }
    case 'console': {
      const body = box(0.42, 0.09, 0.2, MAT_DARK);
      body.position.y = 0.045;
      group.add(body);
      const ventMat = new THREE.MeshStandardMaterial({
        color: 0x15181c,
        roughness: 0.85,
        metalness: 0.1,
      });
      const vent = box(0.3, 0.055, 0.012, ventMat);
      vent.position.set(0, 0.05, 0.104);
      const lightStrip = box(0.3, 0.015, 0.012, MAT_SCREEN);
      lightStrip.position.set(0, 0.088, 0.105);
      const leftPad = box(0.09, 0.04, 0.16, MAT);
      leftPad.position.set(-0.27, 0.02, 0.02);
      leftPad.rotation.y = 0.28;
      const rightPad = leftPad.clone();
      rightPad.position.x = 0.27;
      rightPad.rotation.y = -0.28;
      const hub = box(0.12, 0.02, 0.12, MAT_DARK);
      hub.position.set(0, 0.1, 0);
      group.add(vent, lightStrip, leftPad, rightPad, hub);
      break;
    }
    case 'monitor': {
      const bezel = box(0.48, 0.3, 0.025, MAT_DARK);
      bezel.position.y = 0.22;
      group.add(bezel);
      const display = box(
        0.44,
        0.26,
        0.01,
        createScreenUiMaterial({ hue: 165, seed: 43, orientation: 'landscape', layout: 'media' }),
      );
      display.position.set(0, 0.22, 0.014);
      group.add(display);
      const neck = box(0.05, 0.13, 0.05, MAT_DARK);
      neck.position.y = 0.06;
      const base = box(0.22, 0.02, 0.14, MAT_DARK);
      base.position.y = 0.01;
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x2fa84f,
        emissive: 0x2fa84f,
        emissiveIntensity: 1,
        roughness: 0.3,
      });
      const powerLed = box(0.02, 0.008, 0.008, ledMat);
      powerLed.position.set(0.21, 0.085, 0.014);
      group.add(neck, base, powerLed);
      break;
    }
  }
  return group;
}

import * as THREE from 'three';
import { createInitialState, type GameState } from './core/state.js';
import { carriedCrate, pickUpCrate, placeCrateAtShelf, stockLevel } from './core/inventory.js';
import { productById } from './core/catalogue.js';
import { MAX_CUSTOMERS, queuedCustomers, spawnCustomer, tickCustomers } from './core/customers.js';
import { buildCrateVisual, buildShop, type Interactable } from './render/shop.js';
import { CustomerRenderer } from './render/customers.js';
import { createOrderScreen } from './ui/orderScreen.js';
import { createCheckoutScreen } from './ui/checkoutScreen.js';
import { applyEmptyShelfDrag, applyPatienceDeparture } from './core/checkout.js';
import './style.css';

const state: GameState = createInitialState();
const canvas = document.getElementById('game');
const hud = document.getElementById('hud');
const promptEl = document.getElementById('prompt');
const captureEl = document.getElementById('capture');
const toastEl = document.getElementById('toast');
const orderScreenEl = document.getElementById('order-screen');
const checkoutScreenEl = document.getElementById('checkout-screen');
const queueEl = document.getElementById('queue');
if (
  !(canvas instanceof HTMLCanvasElement) ||
  !hud ||
  !promptEl ||
  !captureEl ||
  !toastEl ||
  !orderScreenEl ||
  !checkoutScreenEl ||
  !queueEl
) {
  throw new Error('Missing required DOM elements');
}
const gameCanvas: HTMLCanvasElement = canvas;
const hudEl: HTMLElement = hud;
const promptNode: HTMLElement = promptEl;
const captureNode: HTMLElement = captureEl;
const toastNode: HTMLElement = toastEl;
const orderRoot: HTMLElement = orderScreenEl;
const checkoutRoot: HTMLElement = checkoutScreenEl;
const queueNode: HTMLElement = queueEl;

const renderer = new THREE.WebGLRenderer({ canvas: gameCanvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 1.6, 2.5);
let yaw = Math.PI; // face -z, into the shop floor
let pitch = 0;

const built = buildShop(state);
const scene = built.scene;
scene.add(camera);

const carriedGroup = new THREE.Group();
carriedGroup.position.set(0.38, -0.34, -0.62);
carriedGroup.rotation.set(-0.1, -0.15, 0);
carriedGroup.visible = false;
camera.add(carriedGroup);
let carriedKey: string | null = null;

function syncCarriedVisual(): void {
  const crate = carriedCrate(state);
  const key = crate ? `${crate.id}:${String(crate.quantity)}` : null;
  if (key === carriedKey) return;
  carriedKey = key;
  while (carriedGroup.children.length > 0) {
    const child = carriedGroup.children.pop();
    if (child) carriedGroup.remove(child);
  }
  if (!crate) {
    carriedGroup.visible = false;
    return;
  }
  carriedGroup.add(buildCrateVisual(crate.productId, crate.quantity));
  carriedGroup.visible = true;
}

function refreshAll(): void {
  built.refreshShelves(state);
  built.refreshStorage(state);
  syncCarriedVisual();
  renderHud();
}

function renderHud(): void {
  hudEl.textContent = '';
  const entries: [string, string][] = [
    ['Cash', `£${state.cash.toFixed(2)}`],
    ['Day', String(state.day)],
    ['Reputation', `${state.reputation.toFixed(1)} / 5`],
  ];
  for (const [label, value] of entries) {
    const item = document.createElement('div');
    const name = document.createElement('span');
    name.className = 'hud-label';
    name.textContent = label;
    const val = document.createElement('span');
    val.textContent = value;
    item.append(name, val);
    hudEl.append(item);
  }
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(message: string): void {
  toastNode.textContent = message;
  toastNode.classList.add('show');
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastNode.classList.remove('show');
  }, 2500);
}

const orderScreen = createOrderScreen(orderRoot, {
  state,
  onStateChanged: () => {
    refreshAll();
  },
  onClose: () => {
    void gameCanvas.requestPointerLock();
  },
  toast,
});

const checkoutScreen = createCheckoutScreen(checkoutRoot, {
  state,
  onStateChanged: () => {
    refreshAll();
  },
  onClose: () => {
    void gameCanvas.requestPointerLock();
  },
  toast,
});

function nearestInteractable(): Interactable | null {
  let best: Interactable | null = null;
  let bestDistance = Infinity;
  for (const target of [...built.interactables, ...built.crateInteractables]) {
    const distance = camera.position.distanceTo(target.position);
    if (distance <= target.radius && distance < bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}

function handleInteract(target: Interactable): void {
  switch (target.kind) {
    case 'computer':
      orderScreen.open();
      break;
    case 'till':
      checkoutScreen.open();
      break;
    case 'shelf': {
      const slot = state.shelves.find((entry) => `shelf:${entry.id}` === target.id);
      const crate = carriedCrate(state);
      if (!slot || !crate) {
        const level = slot ? stockLevel(slot.stock, slot.capacity) : 'empty';
        toast(
          `${target.label}: ${level} (${slot ? String(slot.stock) : '0'}/${slot ? String(slot.capacity) : '?'})`,
        );
        break;
      }
      const result = placeCrateAtShelf(state, slot.id);
      if (!result.ok) {
        toast(result.reason);
        break;
      }
      toast(
        result.value.remainingInCrate > 0
          ? `Restocked ${String(result.value.moved)} ${productById(crate.productId).name}(s); ${String(result.value.remainingInCrate)} left in the crate.`
          : `Restocked ${String(result.value.moved)} ${productById(crate.productId).name}(s). Crate emptied.`,
      );
      refreshAll();
      break;
    }
    case 'crate': {
      if (target.crateId === undefined) {
        toast('That crate cannot be picked up.');
        break;
      }
      const result = pickUpCrate(state, target.crateId);
      if (!result.ok) {
        toast(result.reason);
        break;
      }
      const crate = carriedCrate(state);
      toast(
        crate
          ? `Carrying ${productById(crate.productId).name} x${String(crate.quantity)}.`
          : 'Crate picked up.',
      );
      refreshAll();
      break;
    }
  }
}

const keys = new Set<string>();
window.addEventListener('keydown', (event) => {
  keys.add(event.code);
  if (event.code === 'KeyE' && document.pointerLockElement === gameCanvas) {
    const target = nearestInteractable();
    if (target) handleInteract(target);
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
document.addEventListener('mousemove', (event) => {
  if (document.pointerLockElement !== gameCanvas) return;
  yaw -= event.movementX * 0.0022;
  pitch = Math.max(-1.4, Math.min(1.4, pitch - event.movementY * 0.0022));
});
document.addEventListener('pointerlockchange', () => {
  captureNode.classList.toggle('hidden', document.pointerLockElement === gameCanvas);
});
gameCanvas.addEventListener('click', () => {
  if (document.pointerLockElement !== gameCanvas) {
    void gameCanvas.requestPointerLock();
  }
});
captureNode.addEventListener('click', () => {
  if (document.pointerLockElement !== gameCanvas) {
    void gameCanvas.requestPointerLock();
  }
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const customerRenderer = new CustomerRenderer(scene);
let spawnTimer = 0;
let nextSpawnIn = 3;

function renderQueue(): void {
  const queued = queuedCustomers(state);
  queueNode.textContent = '';
  queueNode.classList.toggle('hidden', queued.length === 0);
  if (queued.length === 0) return;
  const heading = document.createElement('div');
  heading.className = 'queue-heading';
  heading.textContent = 'Till queue';
  queueNode.append(heading);
  queued.forEach((customer, index) => {
    const row = document.createElement('div');
    if (customer.patience < 10) row.className = 'queue-low';
    const seconds = Math.ceil(customer.patience);
    row.textContent = `${String(index + 1)}. ${customer.id} — ${String(seconds)}s`;
    queueNode.append(row);
  });
}

const clock = new THREE.Clock();
function tick(): void {
  requestAnimationFrame(tick);
  const delta = Math.min(clock.getDelta(), 0.05);
  spawnTimer += delta;
  if (spawnTimer >= nextSpawnIn) {
    spawnTimer = 0;
    nextSpawnIn = 8 + Math.random() * 7;
    if (state.customers.length < MAX_CUSTOMERS) spawnCustomer(state, Math.random);
  }
  const customerEvents = tickCustomers(state, delta, Math.random);
  for (const event of customerEvents) {
    if (event.type === 'left' && event.reason === 'patience') {
      applyPatienceDeparture(state, event.customerId);
    }
  }
  if (customerEvents.some((event) => event.type === 'picked')) built.refreshShelves(state);
  applyEmptyShelfDrag(state, delta);
  renderQueue();
  customerRenderer.update(state);
  const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6 : 3.2;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(-forward.z, 0, forward.x);
  const move = new THREE.Vector3();
  if (keys.has('KeyW')) move.add(forward);
  if (keys.has('KeyS')) move.sub(forward);
  if (keys.has('KeyD')) move.add(right);
  if (keys.has('KeyA')) move.sub(right);
  if (move.lengthSq() > 0) {
    move.normalize().multiplyScalar(speed * delta);
    camera.position.add(move);
    camera.position.x = Math.max(-9.6, Math.min(9.6, camera.position.x));
    camera.position.z = Math.max(-6.6, Math.min(6.6, camera.position.z));
    for (const box of built.colliders) {
      const inside =
        camera.position.x > box.minX - 0.35 &&
        camera.position.x < box.maxX + 0.35 &&
        camera.position.z > box.minZ - 0.35 &&
        camera.position.z < box.maxZ + 0.35;
      if (!inside) continue;
      const push = Math.min(
        camera.position.x - (box.minX - 0.35),
        box.maxX + 0.35 - camera.position.x,
        camera.position.z - (box.minZ - 0.35),
        box.maxZ + 0.35 - camera.position.z,
      );
      // Push out along the smallest penetration.
      if (push === camera.position.x - (box.minX - 0.35)) camera.position.x = box.minX - 0.35;
      else if (push === box.maxX + 0.35 - camera.position.x) camera.position.x = box.maxX + 0.35;
      else if (push === camera.position.z - (box.minZ - 0.35)) camera.position.z = box.minZ - 0.35;
      else camera.position.z = box.maxZ + 0.35;
    }
  }
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  const target = document.pointerLockElement === gameCanvas ? nearestInteractable() : null;
  promptNode.textContent = target ? `Press E — ${target.label}` : '';
  promptNode.classList.toggle('hidden', target === null);
  renderHud();
  renderer.render(scene, camera);
}

refreshAll();
tick();

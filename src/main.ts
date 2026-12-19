import * as THREE from 'three';
import { createInitialState, type GameState } from './core/state.js';
import { buildShop, type Interactable } from './render/shop.js';
import './style.css';

const state: GameState = createInitialState();
const canvas = document.getElementById('game');
const hud = document.getElementById('hud');
const promptEl = document.getElementById('prompt');
const captureEl = document.getElementById('capture');
const toastEl = document.getElementById('toast');
if (!(canvas instanceof HTMLCanvasElement) || !hud || !promptEl || !captureEl || !toastEl) {
  throw new Error('Missing required DOM elements');
}
const gameCanvas: HTMLCanvasElement = canvas;
const hudEl: HTMLElement = hud;
const promptNode: HTMLElement = promptEl;
const captureNode: HTMLElement = captureEl;
const toastNode: HTMLElement = toastEl;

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

function nearestInteractable(): Interactable | null {
  let best: Interactable | null = null;
  let bestDistance = Infinity;
  for (const target of built.interactables) {
    const distance = camera.position.distanceTo(target.position);
    if (distance <= target.radius && distance < bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}

function handleInteract(target: Interactable): void {
  // Ordering (#3) and checkout (#5) wire their screens in later tickets.
  // The spike gives every interactable a consistent, visible response.
  switch (target.kind) {
    case 'computer':
      toast('Shop computer — ordering screen arrives with the next stage.');
      break;
    case 'till':
      toast('Till — checkout arrives with a later stage.');
      break;
    case 'shelf':
      toast(`${target.label}: empty. Stock it from the back room.`);
      break;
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

const clock = new THREE.Clock();
function tick(): void {
  requestAnimationFrame(tick);
  const delta = Math.min(clock.getDelta(), 0.05);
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

renderHud();
tick();

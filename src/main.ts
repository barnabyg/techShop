import * as THREE from 'three';
import { createInitialState, type GameState } from './core/state.js';
import {
  carriedCrate,
  pickUpCrate,
  placeCrateAtShelf,
  putDownCrate,
  stockLevel,
} from './core/inventory.js';
import { productById } from './core/catalogue.js';
import {
  FIRST_SPAWN_SECONDS,
  MAX_CUSTOMERS,
  SPAWN_INTERVAL_MAX_SECONDS,
  SPAWN_INTERVAL_MIN_SECONDS,
  queuedCustomers,
  spawnCustomer,
  tickCustomers,
} from './core/customers.js';
import { PLAYER_START, resolvePlayerPosition } from './core/layout.js';
import { buildCrateVisual, buildShop, type Interactable } from './render/shop.js';
import { CustomerRenderer } from './render/customers.js';
import { createOrderScreen } from './ui/orderScreen.js';
import { createCheckoutScreen } from './ui/checkoutScreen.js';
import {
  applyEmptyShelfDrag,
  applyOutOfStockDeparture,
  applyPatienceDeparture,
} from './core/checkout.js';
import { nextRentDay, rentDueInDays, tickDay, type DailySummary } from './core/day.js';
import { isSimulationPaused } from './core/pause.js';
import { loadGame, saveGame, type SaveStorage } from './core/save.js';
import { departureMessage, queueRowText } from './core/feedback.js';
import { createSfx, createWebAudioContext } from './audio/sfx.js';
import './style.css';

/** localStorage can throw on access in private mode; fall back to a fresh game. */
function safeStorage(): SaveStorage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function loadInitialState(): GameState {
  const storage = safeStorage();
  if (!storage) return createInitialState();
  try {
    return loadGame(storage);
  } catch {
    return createInitialState();
  }
}

const state: GameState = loadInitialState();

/** Sound effects (#28): silent until the first user gesture. */
const sfx = createSfx({ storage: safeStorage(), createContext: createWebAudioContext });

function autosave(): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    saveGame(state, storage);
  } catch {
    // Autosave is best-effort; never break the game loop for storage errors.
  }
}
const canvas = document.getElementById('game');
const hud = document.getElementById('hud');
const promptEl = document.getElementById('prompt');
const captureEl = document.getElementById('capture');
const toastEl = document.getElementById('toast');
const orderScreenEl = document.getElementById('order-screen');
const checkoutScreenEl = document.getElementById('checkout-screen');
const queueEl = document.getElementById('queue');
const daySummaryEl = document.getElementById('day-summary');
const gameOverEl = document.getElementById('game-over');
const alertsEl = document.getElementById('alerts');
const muteEl = document.getElementById('mute');
if (
  !(canvas instanceof HTMLCanvasElement) ||
  !hud ||
  !promptEl ||
  !captureEl ||
  !toastEl ||
  !orderScreenEl ||
  !checkoutScreenEl ||
  !queueEl ||
  !daySummaryEl ||
  !gameOverEl ||
  !alertsEl ||
  !(muteEl instanceof HTMLButtonElement)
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
const daySummaryNode: HTMLElement = daySummaryEl;
const gameOverNode: HTMLElement = gameOverEl;
const alertsNode: HTMLElement = alertsEl;
const muteButton: HTMLButtonElement = muteEl;

function syncMuteButton(): void {
  muteButton.textContent = sfx.muted ? 'Sound: off (M)' : 'Sound: on (M)';
  muteButton.setAttribute('aria-pressed', String(sfx.muted));
}
function toggleMute(): void {
  sfx.unlock();
  sfx.toggleMuted();
  syncMuteButton();
}
syncMuteButton();
muteButton.addEventListener('click', toggleMute);
// Any gesture may create the audio context; browsers refuse before one.
for (const type of ['pointerdown', 'keydown'] as const) {
  window.addEventListener(type, () => {
    sfx.unlock();
  });
}

const renderer = new THREE.WebGLRenderer({ canvas: gameCanvas, antialias: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(PLAYER_START.x, 1.6, PLAYER_START.z);
let yaw = PLAYER_START.yaw; // face -z, up the central aisle into the shop floor
let pitch = 0;

const built = buildShop(state);
const scene = built.scene;
scene.add(camera);

// Procedural environment map (#15): a small emissive-room scene run
// through a PMREM generator, so standard materials get believable
// reflections without any downloaded HDR asset.
{
  const envScene = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(10, 6, 10),
    new THREE.MeshBasicMaterial({ color: 0x404650, side: THREE.BackSide }),
  );
  envScene.add(room);
  const ceilingLight = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 3),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  ceilingLight.position.y = 3;
  ceilingLight.rotation.x = Math.PI / 2;
  envScene.add(ceilingLight);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
}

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

/**
 * While the simulation is paused nothing in the scene moves, so frames are
 * only redrawn when something marks the scene dirty. Software-rendered CI
 * runners spend seconds per frame on the full shop; skipping identical
 * frames behind menus keeps the page responsive there (and saves battery).
 */
let sceneDirty = true;

function refreshAll(): void {
  sceneDirty = true;
  built.refreshShelves(state);
  built.refreshStorage(state);
  syncCarriedVisual();
  renderHud();
}

/** Last rendered HUD/queue content: skip DOM rebuilds when unchanged (#30). */
let lastHudKey = '';
let lastQueueKey = '';

function renderHud(): void {
  const rentText =
    rentDueInDays(state) === 1 ? 'Due tomorrow' : `Due Day ${String(nextRentDay(state))}`;
  const entries: [string, string][] = [
    ['Cash', `£${state.cash.toFixed(2)}`],
    ['Day', String(state.day)],
    ['Reputation', `${state.reputation.toFixed(1)} / 5`],
    ['Rent', rentText],
  ];
  const carried = carriedCrate(state);
  if (carried) {
    entries.push([
      'Carrying',
      `${productById(carried.productId).name} x${String(carried.quantity)}`,
    ]);
  }
  const key = JSON.stringify(entries);
  if (key === lastHudKey) return;
  lastHudKey = key;
  hudEl.textContent = '';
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

const ALERT_SECONDS = 4;
const MAX_ALERTS = 3;
/** Customer departure alerts (#28), kept apart from the action toast. */
function showAlert(message: string): void {
  const item = document.createElement('div');
  item.className = 'alert';
  item.textContent = message;
  alertsNode.append(item);
  while (alertsNode.children.length > MAX_ALERTS) alertsNode.firstElementChild?.remove();
  setTimeout(() => {
    item.remove();
  }, ALERT_SECONDS * 1000);
}

let summaryOpen = false;
let gameOverOpen = false;
let gameOverShown = false;

function overlayButton(text: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
}

function showDaySummary(summary: DailySummary): void {
  summaryOpen = true;
  daySummaryNode.textContent = '';
  const heading = document.createElement('h2');
  heading.textContent = `Day ${String(summary.day)} complete`;
  daySummaryNode.append(heading);
  const lines: string[] = [
    `Sales: £${summary.salesAmount.toFixed(2)} from ${String(summary.salesUnits)} unit(s).`,
    `Stock: ${String(summary.stock.stocked)} stocked, ${String(summary.stock.empty)} empty (of ${String(summary.stock.total)} shelves).`,
    `Reputation: ${summary.reputationStart.toFixed(1)} → ${summary.reputationEnd.toFixed(1)} (${summary.reputationChange >= 0 ? '+' : ''}${summary.reputationChange.toFixed(1)}).`,
  ];
  if (summary.rentCharged > 0) {
    lines.push(`Rent charged: £${summary.rentCharged.toFixed(2)}.`);
  }
  if (summary.bankrupt) {
    lines.push('Rent has pushed cash below zero — the shop is bankrupt.');
  }
  for (const line of lines) {
    const p = document.createElement('p');
    p.textContent = line;
    daySummaryNode.append(p);
  }
  daySummaryNode.append(
    overlayButton('Continue (Esc)', () => {
      dismissDaySummary();
    }),
  );
  daySummaryNode.classList.remove('hidden');
  document.exitPointerLock();
}

function dismissDaySummary(): void {
  if (!summaryOpen) return;
  summaryOpen = false;
  daySummaryNode.classList.add('hidden');
  if (state.bankrupt) {
    showGameOver();
    return;
  }
  void gameCanvas.requestPointerLock();
}

function showGameOver(): void {
  gameOverOpen = true;
  gameOverShown = true;
  gameOverNode.textContent = '';
  const heading = document.createElement('h2');
  heading.textContent = 'Bankrupt';
  gameOverNode.append(heading);
  const p = document.createElement('p');
  p.textContent = `Cash fell below zero on Day ${String(state.day)}. No new customers will arrive.`;
  gameOverNode.append(p);
  gameOverNode.append(
    overlayButton('Continue viewing (Esc)', () => {
      gameOverOpen = false;
      gameOverNode.classList.add('hidden');
      void gameCanvas.requestPointerLock();
    }),
  );
  gameOverNode.classList.remove('hidden');
  document.exitPointerLock();
}

window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && summaryOpen) dismissDaySummary();
  else if (event.code === 'Escape' && gameOverOpen) {
    gameOverOpen = false;
    gameOverNode.classList.add('hidden');
    void gameCanvas.requestPointerLock();
  }
});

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
  onSale: () => {
    sfx.play('sale');
  },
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
      toast('Shop computer opened — order stock or change sell prices.');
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
        toast(
          crate.productId !== slot.productId
            ? `${result.reason} Press Q to put the crate down.`
            : result.reason,
        );
        break;
      }
      sfx.play('restock');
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
      sfx.play('pickUp');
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

function handlePutDown(): void {
  const result = putDownCrate(state);
  if (!result.ok) {
    toast(result.reason);
    return;
  }
  sfx.play('putDown');
  toast(`Put down ${productById(result.value.productId).name} x${String(result.value.quantity)}.`);
  refreshAll();
}

const keys = new Set<string>();
window.addEventListener('keydown', (event) => {
  keys.add(event.code);
  if (document.pointerLockElement !== gameCanvas) return;
  if (event.code === 'KeyE') {
    const target = nearestInteractable();
    if (target) handleInteract(target);
  } else if (event.code === 'KeyQ') {
    handlePutDown();
  }
});
window.addEventListener('keydown', (event) => {
  // Mute works whether or not the mouse is captured, but not while typing.
  if (event.code !== 'KeyM' || event.repeat) return;
  if (event.target instanceof HTMLInputElement) return;
  toggleMute();
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
document.addEventListener('mousemove', (event) => {
  if (document.pointerLockElement !== gameCanvas) return;
  yaw -= event.movementX * 0.0022;
  pitch = Math.max(-1.4, Math.min(1.4, pitch - event.movementY * 0.0022));
  sceneDirty = true;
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
  sceneDirty = true;
});

const customerRenderer = new CustomerRenderer(scene);
let spawnTimer = 0;
let nextSpawnIn = FIRST_SPAWN_SECONDS;
const AUTOSAVE_INTERVAL_SECONDS = 15;
let autosaveTimer = 0;

function renderQueue(): void {
  const rows = queuedCustomers(state).map((customer, index) => ({
    low: customer.patience < 10,
    text: queueRowText(state, customer, index),
  }));
  const key = JSON.stringify(rows);
  if (key === lastQueueKey) return;
  lastQueueKey = key;
  queueNode.textContent = '';
  queueNode.classList.toggle('hidden', rows.length === 0);
  if (rows.length === 0) return;
  const heading = document.createElement('div');
  heading.className = 'queue-heading';
  heading.textContent = 'Till queue';
  queueNode.append(heading);
  for (const { low, text } of rows) {
    const row = document.createElement('div');
    if (low) row.className = 'queue-low';
    row.textContent = text;
    queueNode.append(row);
  }
}

const STRIDE_METRES = 0.75;
let strideDistance = 0;

const clock = new THREE.Clock();
/**
 * Cap a frame's delta so a backgrounded tab cannot warp the day forward
 * on return, but high enough that the game clock still tracks wall-clock
 * time on slow (e.g. software-rendered headless) machines: a 0.05s cap
 * made the game run at roughly half speed at ~10 fps, which also starved
 * the e2e suite's wall-clock queue wait.
 */
const MAX_FRAME_DELTA_SECONDS = 0.25;
/** Advance the headless simulation one frame; skipped while paused (#25). */
function simulate(delta: number): void {
  for (const dayEvent of tickDay(state, delta)) {
    if (dayEvent.type === 'dayComplete') {
      showDaySummary(dayEvent.summary);
      autosave();
    } else {
      toast(`Rent charged: £${dayEvent.amount.toFixed(2)} on Day ${String(dayEvent.day)}.`);
    }
  }
  autosaveTimer += delta;
  if (autosaveTimer >= AUTOSAVE_INTERVAL_SECONDS) {
    autosaveTimer = 0;
    autosave();
  }
  spawnTimer += delta;
  if (spawnTimer >= nextSpawnIn) {
    spawnTimer = 0;
    nextSpawnIn =
      SPAWN_INTERVAL_MIN_SECONDS +
      Math.random() * (SPAWN_INTERVAL_MAX_SECONDS - SPAWN_INTERVAL_MIN_SECONDS);
    if (!state.bankrupt && state.customers.length < MAX_CUSTOMERS) {
      spawnCustomer(state, Math.random);
    }
  }
  const customerEvents = tickCustomers(state, delta, Math.random);
  for (const event of customerEvents) {
    if (event.type !== 'left') continue;
    if (event.reason === 'patience') applyPatienceDeparture(state, event.customerId);
    if (event.reason === 'out-of-stock') applyOutOfStockDeparture(state, event.customerId);
    showAlert(departureMessage(event));
    sfx.play('walkOut');
  }
  if (customerEvents.some((event) => event.type === 'picked')) built.refreshShelves(state);
  applyEmptyShelfDrag(state, delta);
}

function simulationPaused(): boolean {
  return isSimulationPaused({
    pointerLocked: document.pointerLockElement === gameCanvas,
    orderScreenOpen: orderScreen.isOpen,
    checkoutScreenOpen: checkoutScreen.isOpen,
    daySummaryOpen: summaryOpen,
  });
}

function tick(): void {
  requestAnimationFrame(tick);
  // Always read the clock so resuming after a pause does not jump ahead.
  const delta = Math.min(clock.getDelta(), MAX_FRAME_DELTA_SECONDS);
  const paused = simulationPaused();
  if (!paused) simulate(delta);
  if (state.bankrupt && !summaryOpen && !gameOverShown) showGameOver();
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
    const before = { x: camera.position.x, z: camera.position.z };
    camera.position.add(move);
    const resolved = resolvePlayerPosition({ x: camera.position.x, z: camera.position.z });
    camera.position.x = resolved.x;
    camera.position.z = resolved.z;
    sceneDirty = true;
    // One footstep per stride actually walked (not while pushing a wall).
    strideDistance += Math.hypot(resolved.x - before.x, resolved.z - before.z);
    if (strideDistance >= STRIDE_METRES) {
      strideDistance = 0;
      sfx.play('footstep');
    }
  }
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  const target = document.pointerLockElement === gameCanvas ? nearestInteractable() : null;
  const carrying = carriedCrate(state) !== null;
  promptNode.textContent = target
    ? `Press E — ${target.label}${carrying ? ' • Press Q — Put crate down' : ''}`
    : carrying
      ? 'Press Q — Put crate down'
      : '';
  promptNode.classList.toggle('hidden', promptNode.textContent === '');
  renderHud();
  if (paused && !sceneDirty) return;
  sceneDirty = false;
  renderer.render(scene, camera);
}

refreshAll();
tick();

/**
 * E2E seam: only installed when the page is loaded with `?e2e=1` (the
 * Playwright suite). Exposes live state and a teleport for the player so
 * tests can reach interactables deterministically; all actions still go
 * through the real keyboard, pointer-lock and DOM paths.
 */
interface TechShopDebug {
  readonly state: GameState;
  teleport(x: number, z: number): void;
  readonly pointerLocked: boolean;
  /** Renderer statistics (#15 leak check): geometries/textures/calls. */
  readonly rendererInfo: {
    readonly calls: number;
    readonly triangles: number;
    readonly geometries: number;
    readonly textures: number;
  };
  /** Re-run shelf + storage refreshes against current state (e2e only). */
  refresh(): void;
  /**
   * Run the real simulation forward in fixed 0.1s steps until a customer
   * is queued at the till or `maxSeconds` of game time pass; returns the
   * game seconds advanced. Game time otherwise advances with the frame
   * rate (capped per frame), so on a slow software-rendered CI runner it
   * runs well below wall-clock speed and fixed wall-clock waits for
   * customers time out (#31). Throws while the simulation is paused (#25) so a
   * lost pointer lock fails loudly instead of silently stalling.
   */
  advanceUntilQueued(maxSeconds: number): number;
  /**
   * Run the real simulation forward exactly `seconds` of game time in the
   * same fixed 0.1s steps, for tests that need game time to pass (patience
   * running out) without waiting on the frame rate (#31). Throws while the
   * simulation is paused (#25).
   */
  advance(seconds: number): void;
}

/**
 * E2E only: step the real simulation in fixed 0.1s steps for up to
 * `maxSeconds` of game time, stopping early once `done()` holds; returns
 * the game seconds advanced. Refuses to run while paused (#25) so a lost
 * pointer lock fails loudly instead of silently stalling.
 */
function stepSimulation(maxSeconds: number, done: () => boolean): number {
  if (simulationPaused()) throw new Error('e2e step: simulation is paused');
  const step = 0.1;
  let advanced = 0;
  while (advanced < maxSeconds - 1e-9) {
    if (done()) break;
    simulate(step);
    advanced += step;
  }
  return advanced;
}

declare global {
  interface Window {
    __techshop?: TechShopDebug;
  }
}

if (new URLSearchParams(window.location.search).has('e2e')) {
  window.__techshop = {
    state,
    teleport(x: number, z: number): void {
      keys.clear();
      camera.position.set(x, 1.6, z);
      yaw = PLAYER_START.yaw;
      pitch = 0;
      sceneDirty = true;
    },
    get pointerLocked(): boolean {
      return document.pointerLockElement === gameCanvas;
    },
    get rendererInfo() {
      return {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
      };
    },
    refresh(): void {
      refreshAll();
    },
    advanceUntilQueued(maxSeconds: number): number {
      return stepSimulation(maxSeconds, () => queuedCustomers(state).length > 0);
    },
    advance(seconds: number): void {
      stepSimulation(seconds, () => false);
    },
  };
}

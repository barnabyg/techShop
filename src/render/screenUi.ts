import * as THREE from 'three';

/**
 * Shared procedural screen-UI texture generator (#17).
 *
 * One generator for every powered-on display in the shop — laptops,
 * phones, monitors and, later, the till / shop computer — instead of a
 * flat emissive slab or a per-product one-off texture. The drawing is
 * parameterised by hue (the device's accent colour) and a deterministic
 * seed, so the same call always produces the same plausible UI: window
 * chrome, bars, content blocks and a dock / navigation bar.
 *
 * Each call draws a fresh CanvasTexture. That matches how buildProduct
 * creates fresh geometry per instance and how disposeGroupContents
 * disposes non-shared materials and their maps on shelf refresh, so no
 * cached texture can be disposed out from under another instance.
 */

export type ScreenUiOrientation = 'landscape' | 'portrait';
export type ScreenUiLayout = 'desktop' | 'feed' | 'media';

export interface ScreenUiOptions {
  /** Accent hue, 0–359. Normalised, so out-of-range values wrap. */
  readonly hue: number;
  /** Deterministic seed for content-block variation. Defaults to 1. */
  readonly seed?: number;
  /** Defaults to 'landscape'. */
  readonly orientation?: ScreenUiOrientation;
  /** Defaults to 'feed' in portrait and 'desktop' in landscape. */
  readonly layout?: ScreenUiLayout;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hsl(hue: number, saturation: number, lightness: number, alpha = 1): string {
  const h = ((hue % 360) + 360) % 360;
  return `hsla(${String(Math.round(h))},${String(saturation)}%,${String(lightness)}%,${String(alpha)})`;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function fillRound(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  colour: string,
): void {
  roundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = colour;
  ctx.fill();
}

function textLines(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  count: number,
  rand: () => number,
  colour: string,
  spacing = 10,
): void {
  for (let i = 0; i < count; i++) {
    fillRound(ctx, x, y + i * spacing, width * (0.55 + rand() * 0.45), 5, 2.5, colour);
  }
}

function drawChart(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  rand: () => number,
  colour: string,
): void {
  const bars = 6;
  const gap = 4;
  const barWidth = (width - gap * (bars - 1)) / bars;
  for (let i = 0; i < bars; i++) {
    const barHeight = height * (0.35 + rand() * 0.65);
    fillRound(
      ctx,
      x + i * (barWidth + gap),
      y + height - barHeight,
      barWidth,
      barHeight,
      2,
      colour,
    );
  }
}

function drawHero(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  hue: number,
): void {
  const gradient = ctx.createLinearGradient(x, y, x + width, y + height);
  gradient.addColorStop(0, hsl(hue, 80, 58));
  gradient.addColorStop(1, hsl(hue + 45, 80, 42));
  roundRect(ctx, x, y, width, height, 6);
  ctx.fillStyle = gradient;
  ctx.fill();
}

const TRAFFIC_LIGHTS = ['#ff5f57', '#febc2e', '#28c840'];

/** Window chrome: title bar with traffic lights, title and battery. */
function drawTitleBar(ctx: CanvasRenderingContext2D, width: number, hue: number): void {
  ctx.fillStyle = hsl(hue, 30, 15);
  ctx.fillRect(0, 0, width, 26);
  TRAFFIC_LIGHTS.forEach((colour, index) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(13 + index * 17, 13, 5, 0, Math.PI * 2);
    ctx.fill();
  });
  fillRound(ctx, width / 2 - 35, 10, 70, 6, 3, hsl(220, 15, 82, 0.85));
  ctx.strokeStyle = hsl(220, 15, 82, 0.8);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(width - 40, 8, 20, 10);
  ctx.fillStyle = hsl(hue, 80, 62);
  ctx.fillRect(width - 37, 11, 13, 4);
  ctx.fillRect(width - 18, 10, 3, 6);
}

/** Phone status bar: clock on the left, signal / battery cues on the right. */
function drawStatusBar(ctx: CanvasRenderingContext2D, width: number, hue: number): void {
  ctx.fillStyle = hsl(hue, 30, 15);
  ctx.fillRect(0, 0, width, 18);
  fillRound(ctx, 10, 6, 28, 6, 3, hsl(220, 15, 88, 0.9));
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = hsl(220, 15, 88, 0.85);
    ctx.beginPath();
    ctx.arc(width - 34 + i * 8, 9, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = hsl(hue, 80, 62);
  ctx.fillRect(width - 18, 6, 11, 6);
}

/** Bottom dock (landscape) or navigation bar (portrait). */
function drawDock(
  ctx: CanvasRenderingContext2D,
  width: number,
  y: number,
  hue: number,
  rand: () => number,
): void {
  ctx.fillStyle = hsl(hue, 30, 13);
  ctx.fillRect(0, y, width, 28);
  const icons = 5;
  const iconSize = 18;
  const gap = 8;
  const total = icons * iconSize + gap * (icons - 1);
  const startX = (width - total) / 2;
  for (let i = 0; i < icons; i++) {
    const colour = i === 0 ? hsl(hue, 85, 60) : hsl(hue, 25, 32 + rand() * 12);
    fillRound(ctx, startX + i * (iconSize + gap), y + 3, iconSize, iconSize, 5, colour);
    if (i === 0)
      fillRound(ctx, startX + i * (iconSize + gap) + 6, y + 23, 6, 3, 1.5, hsl(hue, 85, 70));
  }
}

function drawDesktop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  hue: number,
  rand: () => number,
): void {
  drawTitleBar(ctx, width, hue);
  const sidebarWidth = Math.min(42, Math.floor(width * 0.2));
  ctx.fillStyle = hsl(hue, 25, 18);
  ctx.fillRect(0, 26, sidebarWidth, height - 54);
  for (let i = 0; i < 4; i++) {
    const colour = i === 0 ? hsl(hue, 85, 60) : hsl(hue, 20, 34 + rand() * 10);
    fillRound(ctx, 8, 38 + i * 26, sidebarWidth - 16, 18, 4, colour);
  }
  const mainX = sidebarWidth + 8;
  const mainWidth = width - mainX - 10;
  const heroHeight = 48;
  drawHero(ctx, mainX, 36, mainWidth, heroHeight, hue);
  textLines(ctx, mainX + 10, 50, mainWidth - 24, 2, rand, 'hsla(0,0%,100%,0.9)');
  fillRound(ctx, mainX + mainWidth - 34, 68, 24, 10, 5, 'hsla(0,0%,100%,0.9)');
  const cardTop = 36 + heroHeight + 8;
  const cardHeight = height - 28 - cardTop - 8;
  for (let col = 0; col < 2; col++) {
    const cardX = mainX + col * (mainWidth / 2 + 4);
    const cardWidth = Math.floor(mainWidth / 2) - 4;
    fillRound(ctx, cardX, cardTop, cardWidth, cardHeight, 5, hsl(hue, 18, 24));
    fillRound(ctx, cardX + 8, cardTop + 7, cardWidth * 0.45, 6, 3, hsl(hue + 30, 70, 62));
    if (col === 1) {
      drawChart(
        ctx,
        cardX + 8,
        cardTop + 20,
        cardWidth - 16,
        cardHeight - 28,
        rand,
        hsl(hue, 80, 62),
      );
    } else {
      textLines(ctx, cardX + 8, cardTop + 20, cardWidth - 16, 3, rand, hsl(220, 15, 78, 0.8));
    }
  }
  drawDock(ctx, width, height - 28, hue, rand);
}

function drawFeed(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  hue: number,
  rand: () => number,
): void {
  drawStatusBar(ctx, width, hue);
  fillRound(ctx, 10, 26, width - 20, 22, 11, hsl(hue, 20, 26));
  fillRound(ctx, 20, 34, (width - 40) * 0.6, 6, 3, hsl(220, 15, 72, 0.75));
  const cardsTop = 56;
  const cardHeight = Math.floor((height - 28 - cardsTop - 16) / 3);
  for (let i = 0; i < 3; i++) {
    const cardY = cardsTop + i * (cardHeight + 8);
    fillRound(ctx, 10, cardY, width - 20, cardHeight, 6, hsl(hue, 18, 24));
    drawHero(ctx, 10, cardY, width - 20, 18, hue + i * 25);
    textLines(ctx, 18, cardY + 26, width - 36, 1, rand, hsl(220, 15, 85, 0.9));
    textLines(ctx, 18, cardY + 38, width - 60, 1, rand, hsl(220, 15, 70, 0.65));
    fillRound(ctx, width - 44, cardY + cardHeight - 16, 26, 9, 4.5, hsl(hue + i * 25, 80, 60));
  }
  drawDock(ctx, width, height - 28, hue, rand);
}

function drawMedia(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  hue: number,
  rand: () => number,
): void {
  drawTitleBar(ctx, width, hue);
  const heroHeight = 72;
  drawHero(ctx, 10, 36, width - 20, heroHeight, hue);
  ctx.fillStyle = 'hsla(0,0%,100%,0.95)';
  ctx.beginPath();
  ctx.moveTo(width / 2 - 14, 36 + heroHeight / 2 - 16);
  ctx.lineTo(width / 2 - 14, 36 + heroHeight / 2 + 16);
  ctx.lineTo(width / 2 + 18, 36 + heroHeight / 2);
  ctx.closePath();
  ctx.fill();
  textLines(ctx, 18, 36 + heroHeight / 2 - 4, width / 2 - 40, 1, rand, 'hsla(0,0%,100%,0.9)');
  const rowsTop = 36 + heroHeight + 8;
  const rowHeight = Math.floor((height - 28 - rowsTop - 6) / 2);
  for (let i = 0; i < 2; i++) {
    const rowY = rowsTop + i * (rowHeight + 6);
    fillRound(ctx, 14, rowY, 18, 18, 4, hsl(hue + i * 30, 75, 55));
    textLines(ctx, 42, rowY + 3, width - 60, 1, rand, hsl(220, 15, 82, 0.85));
    textLines(ctx, 42, rowY + 13, width - 90, 1, rand, hsl(220, 15, 68, 0.6));
  }
  drawDock(ctx, width, height - 28, hue, rand);
}

/** Draw a plausible UI surface on a fresh canvas texture. */
export function createScreenUiTexture(options: ScreenUiOptions): THREE.CanvasTexture {
  const hue = ((options.hue % 360) + 360) % 360;
  const orientation = options.orientation ?? 'landscape';
  const layout = options.layout ?? (orientation === 'portrait' ? 'feed' : 'desktop');
  const width = orientation === 'portrait' ? 192 : 256;
  const height = orientation === 'portrait' ? 256 : 192;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const rand = mulberry32(options.seed ?? 1);

  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, hsl(hue, 35, 16));
  background.addColorStop(1, hsl(hue + 30, 40, 10));
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  if (layout === 'feed') {
    drawFeed(ctx, width, height, hue, rand);
  } else if (layout === 'media') {
    drawMedia(ctx, width, height, hue, rand);
  } else {
    drawDesktop(ctx, width, height, hue, rand);
  }

  // Faint glass sheen so the surface reads as a lit screen, not a print.
  ctx.fillStyle = 'hsla(0,0%,100%,0.05)';
  ctx.beginPath();
  ctx.moveTo(width * 0.55, 0);
  ctx.lineTo(width * 0.85, 0);
  ctx.lineTo(width * 0.45, height);
  ctx.lineTo(width * 0.15, height);
  ctx.closePath();
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Self-lit material for a screen: the UI texture is both map and emissive. */
export function createScreenUiMaterial(options: ScreenUiOptions): THREE.MeshStandardMaterial {
  const texture = createScreenUiTexture(options);
  return new THREE.MeshStandardMaterial({
    map: texture,
    emissive: 0xffffff,
    emissiveMap: texture,
    emissiveIntensity: 0.85,
    roughness: 0.25,
    metalness: 0.05,
  });
}

# TechShop

A first-person technology shop simulator built with Three.js, TypeScript, and Vite.

## Launch

Double-click `run.bat` (or run `.\run.bat` in PowerShell). It installs dependencies on first run, starts the dev server, and opens the browser. Set the `PORT` environment variable to use a port other than 5173.

Or install once and launch with a single command:

```powershell
npm.cmd install
npm.cmd run dev
```

Then open the URL Vite prints (default <http://localhost:5173/>). Click the shop to capture the mouse, walk with **WASD** (hold **Shift** to run), look with the mouse, press **E** near an interactable and **Q** to put a carried crate down. Press **M** or use the **Sound** button (top right) to mute or unmute; the setting is remembered. Press **Esc** to release the pointer lock (the game pauses); click to re-capture.

## Verify

```powershell
npm.cmd install
npx.cmd playwright install chromium
npm.cmd run verify
```

Runs formatting check, lint, type checking, the headless Vitest suite, a production build, and the Playwright end-to-end tests (`e2e/*.spec.ts`) against the built app. CI runs the same command (installing Chromium first). The browser install is a one-time step per machine.

## Status

MVP complete (#2–#8): walkable procedural shop, ordering, crate carrying and restocking, customer browsing and queueing, one-click till checkout with reputation, day cycle with rent and tier unlocks, versioned autosave, and Playwright end-to-end verification.

Post-MVP (#24–#30): pause behind the start prompt and menus, latched tier unlocks, collision and aisle pathing through the shopfront door, a balance retune (earned reputation, rent every five days, risky expansion), retail gondola shelving, render hygiene, and game feel (sound effects with mute, multi-item baskets, departure alerts, queue and demand hints).

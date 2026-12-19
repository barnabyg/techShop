# TechShop

A first-person technology shop simulator built with Three.js, TypeScript, and Vite.

## Launch

Double-click `run.bat` (or run `.\run.bat` in PowerShell). It installs dependencies on first run, starts the dev server, and opens the browser. Set the `PORT` environment variable to use a port other than 5173.

Or install once and launch with a single command:

```powershell
npm.cmd install
npm.cmd run dev
```

Then open the URL Vite prints (default <http://localhost:5173/>). Click the shop to capture the mouse, walk with **WASD**, look with the mouse, and press **E** near an interactable. Click again to release the pointer lock; click to re-capture.

## Verify

```powershell
npm.cmd install
npx.cmd playwright install chromium
npm.cmd run verify
```

Runs formatting check, lint, type checking, the headless Vitest suite, a production build, and the Playwright end-to-end test against the built app. CI runs the same command (installing Chromium first). The browser install is a one-time step per machine.

## Status

MVP complete (#2–#8): walkable procedural shop, ordering, crate carrying and restocking, customer browsing and queueing, one-click till checkout with reputation, day cycle with rent and tier unlocks, versioned autosave, and Playwright end-to-end verification.

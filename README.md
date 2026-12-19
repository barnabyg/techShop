# TechShop

A first-person technology shop simulator built with Three.js, TypeScript, and Vite.

## Launch

```powershell
npm.cmd install
npm.cmd run dev
```

Then open the URL Vite prints (default <http://localhost:5173/>). Click the shop to capture the mouse, walk with **WASD**, look with the mouse, and press **E** near an interactable. Click again to release the pointer lock; click to re-capture.

## Verify

```powershell
npm.cmd run verify
```

Runs formatting check, lint, type checking, the headless Vitest suite, and a production build. CI runs the same command.

## Status

Stage 1 (issue #2): walkable procedural shop, HUD, starting state. Ordering, customers, checkout, day cycle, and autosave land in subsequent tickets.

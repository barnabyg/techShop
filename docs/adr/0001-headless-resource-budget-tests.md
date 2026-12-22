# 0001. Headless resource-budget tests and the shape of the Playwright suite

Date: 2026-12-22. Status: accepted. Amends the Testing Decisions in issue #1.

## Context

Issue #1 sets two testing rules. Tests assert external behaviour, never Three.js scene internals or DOM structure. One Playwright test drives the full loop and is the only test that touches the rendered game.

The post-MVP work (#24, #30) added checks that the rules don't cover. Customer visuals and shelf refreshes must not leak GPU geometries or textures over a session, and the HUD and till queue must not be rebuilt every frame. These checks were first written as Playwright specs (`render-hygiene`, `game-feel`). They read `renderer.info`, counted DOM mutations over a wall-clock second and asserted exact counts. One of them flaked at a single SHA (143 → 144 geometries). On Windows, every spec also captured the real pointer lock, which clips the user's actual mouse cursor, so none of them could run locally.

## Decision

1. **Resource-budget invariants are an accepted test category.** Examples are bounded live geometries and textures, and no DOM rebuild when the displayed content is unchanged. They are allowed when all of these hold:
   - They run **headless in Vitest** at a render or UI module seam (`CustomerRenderer`, `buildShop().refreshShelves`, `src/ui/hud.ts`), not in Playwright.
   - They assert **no growth or no change** after a warm-up round. They never assert exact counts. Live resources are counted as created minus disposed, the way `renderer.info.memory` counts them (`tests/support/resources.ts`).
   - A comment in the test says why the budget matters.
2. **The Playwright suite is the full loop plus a minimal feedback check.**
   - `real-lock` project: `e2e/full-loop.spec.ts` with the browser's real pointer lock. It runs on Linux CI only, and the shared fixture refuses to run it on Windows.
   - `fake-lock` project: an explicit list of specs loaded with `?e2e=1&fakelock=1`. In this mode the input layer keeps a lock flag and never calls the Pointer Lock API. The page's `requestPointerLock` is replaced before app code runs, and specs assert `document.pointerLockElement` stays `null`. CI runs only the specs that the real-lock project does not cover. `npm run test:e2e:local` runs them all, including the full loop, and is safe on Windows.

## Consequences

- The leak and redraw checks are deterministic and take milliseconds. They no longer need a GPU or a browser.
- The headless checks see only what the seam exposes. A leak in code that is never handed to the tracked scene (for example a texture created and dropped without being drawn) is not caught. The real renderer would not count it either.
- The real-lock path is exercised only in CI. A regression specific to real pointer lock shows up there, not in local runs.

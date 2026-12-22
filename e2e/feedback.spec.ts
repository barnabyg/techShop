import {
  clickIn,
  debugHandle,
  expect,
  expectRealLockUntouched,
  makeCustomer,
  test,
} from './support.js';

/**
 * Player feedback wiring (#28), one user-visible check each: the mute
 * button and its persistence across a reload plus the M key, an
 * out-of-stock walk-out alert, and the ordering screen's pricing hint.
 * The rules behind them are unit-tested (sfx, controls, feedback and
 * simulation tests); this proves the DOM is wired to them. Runs with the
 * fake pointer lock, in CI and locally.
 */

test('mute, walk-out alert and pricing hint reach the player', async ({
  page,
  fakeLock,
  shopUrl,
}) => {
  await page.goto(shopUrl);

  // Mute: the button toggles it and the choice survives a reload.
  const mute = page.getByRole('button', { name: /^Sound: / });
  await expect(mute).toHaveText('Sound: on (M)');
  await mute.click();
  await expect(mute).toHaveText('Sound: off (M)');
  await page.reload();
  await expect(mute).toHaveText('Sound: off (M)');
  // ...and the M key toggles it back while playing.
  await clickIn(page, fakeLock);
  await page.keyboard.press('m');
  await expect(mute).toHaveText('Sound: on (M)');

  // A customer at the (empty) headset shelf, about to try to pick.
  const front = { x: 1.7, z: -3.6 };
  const customer = makeCustomer({
    id: 'e2e-headset',
    wantedProductId: 'headset',
    position: { ...front },
    waypoints: [{ ...front, shelfId: 'shelf-4' }],
  });
  const alerts = await (
    await debugHandle(page)
  ).evaluate((debug, fixture) => {
    debug.state.customers = [fixture];
    debug.advance(1);
    // Read the alert in the same task: alerts expire after a few
    // wall-clock seconds, which a software-rendered CI runner can spend
    // on one frame before a polling assertion first looks (#24).
    return document.getElementById('alerts')?.textContent ?? '';
  }, customer);
  expect(alerts).toContain('A customer left — Stereo Headset out of stock');

  // Pricing: the ordering screen explains how price and reputation cut demand.
  await (
    await debugHandle(page)
  ).evaluate((debug) => {
    // The walk-out above cost reputation; restore the fresh shop's neutral
    // 3/5 so the hint text below is exact (the screen freezes the clock).
    debug.state.reputation = 3;
    debug.teleport(7.3, 1.8);
  });
  await clickIn(page, fakeLock);
  await page.keyboard.press('e');
  await expect(page.getByText(/below the default does not attract more customers/)).toBeVisible();
  const mouseRow = page.locator('[data-product-id="mouse"]');
  // A fresh shop's neutral reputation (3/5) converts 80% of willing buyers.
  await expect(
    mouseRow.getByText('Demand 80% — at default price; reputation cuts 20%'),
  ).toBeVisible();
  const price = mouseRow.getByLabel('Wireless Mouse sell price');
  await price.fill('22.5');
  await price.dispatchEvent('change');
  await expect(mouseRow.getByText('Demand 32% — above default; reputation cuts 20%')).toBeVisible();

  await expectRealLockUntouched(page, fakeLock);
});

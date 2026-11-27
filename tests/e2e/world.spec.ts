/**
 * The diorama (M3): the frame budget on every curated island, visual
 * regression snapshots of every curated island, and the camera controls.
 */

import { expect, type Page, test } from '@playwright/test';
import { curatedIslands } from '../../src/maps/index.ts';

/** Development plan §2: at most 150 draw calls and 300,000 triangles per frame. */
const MAX_CALLS = 150;
const MAX_TRIANGLES = 300_000;

async function open(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => window.__atom !== undefined);
  // The top tier, and ambient motion stopped so every frame is the same.
  await page.evaluate(() => {
    window.__atom.setQuality('high');
    window.__atom.setAmbientTime(14);
  });
}

async function island(page: Page, mapId: string): Promise<void> {
  await page.evaluate((mapId) => window.__atom.newMatch({ mapId, players: 2, seed: 1 }), mapId);
  await expect(page.getByTestId('turn')).toBeVisible();
  await page.evaluate(() => window.__atom.idle());
}

for (const map of curatedIslands) {
  test(`${map.name} stays within the frame budget, full of pawns, with shadows @desktop`, async ({
    page,
  }) => {
    await open(page);
    await island(page, map.id);
    // Every cell full (cells without outlets hold five, the most orbs a cell shows).
    await page.evaluate((mapId) => {
      const s = window.__atom.state();
      if (!s) throw new Error('no match');
      const cells = s.limit.map((limit, cell) => ({
        cell,
        owner: cell % 2,
        count: Math.max(1, Math.min(limit, 5)),
      }));
      window.__atom.loadPosition(mapId, { playerCount: 2, cells });
    }, map.id);
    await page.evaluate(() => window.__atom.idle());
    for (const pose of [
      { yaw: Math.PI / 4, pitch: 1.0, zoom: 1 },
      { yaw: (Math.PI * 5) / 4, pitch: 0.7, zoom: 1 },
    ]) {
      await page.evaluate((pose) => window.__atom.setCamera(pose), pose);
      const mapId = map.id;
      const stats = await page.evaluate(() => window.__atom.frameStats());
      console.log(`${mapId} yaw ${pose.yaw.toFixed(2)}: ${JSON.stringify(stats)}`);
      expect(stats).not.toBeNull();
      expect(stats?.tier).toBe('high');
      expect(stats?.calls ?? Infinity).toBeLessThanOrEqual(MAX_CALLS);
      expect(stats?.triangles ?? Infinity).toBeLessThanOrEqual(MAX_TRIANGLES);
    }
  });

  test(`${map.name} looks as approved @desktop`, async ({ page }) => {
    await open(page);
    await island(page, map.id);
    await expect(page).toHaveScreenshot(`${map.id}.png`, {
      maxDiffPixelRatio: 0.01,
      // Each capture of the full scene takes seconds in the pipeline's software renderer.
      timeout: process.env.CI ? 90_000 : 5_000,
    });
  });
}

test('the reset button brings the camera back after turning and zooming @desktop', async ({
  page,
}) => {
  await open(page);
  await island(page, 'terraces');
  const start = await page.evaluate(() => window.__atom.camera());
  const box = await page.getByTestId('board').boundingBox();
  if (!box) throw new Error('no board');
  // Turn with a drag, then zoom in with the wheel.
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.7, { steps: 6 });
  await page.mouse.up();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  await page.evaluate(() => window.__atom.idle());
  const moved = await page.evaluate(() => window.__atom.camera());
  expect(moved?.yaw).not.toBeCloseTo(start?.yaw ?? 0, 2);
  expect(moved?.zoom ?? 1).toBeGreaterThan(1.2);
  await page.getByTestId('reset-view').click();
  await page.evaluate(() => window.__atom.idle());
  const back = await page.evaluate(() => window.__atom.camera());
  expect(back?.yaw).toBeCloseTo(start?.yaw ?? 0, 3);
  expect(back?.pitch).toBeCloseTo(start?.pitch ?? 0, 3);
  expect(back?.zoom).toBeCloseTo(1, 3);
});

test('the camera keeps its tilt and zoom within limits @desktop', async ({ page }) => {
  await open(page);
  await island(page, 'citadel');
  await page.evaluate(() => window.__atom.setCamera({ pitch: 5, zoom: 50 }));
  const high = await page.evaluate(() => window.__atom.camera());
  await page.evaluate(() => window.__atom.setCamera({ pitch: -5, zoom: 0.01 }));
  const low = await page.evaluate(() => window.__atom.camera());
  expect(high?.pitch).toBeLessThan(1.4);
  expect(high?.zoom).toBeLessThanOrEqual(3.2);
  expect(low?.pitch).toBeGreaterThan(0.6);
  expect(low?.zoom).toBeGreaterThanOrEqual(0.8);
});

test('the terrain marks the hovered cell and the pressed cell, and a press that drags away places nothing @desktop', async ({
  page,
}) => {
  await open(page);
  await island(page, 'citadel');
  const cell = await page.evaluate(() => {
    const s = window.__atom.state();
    return s ? s.x.findIndex((x, i) => x === 5 && s.z[i] === 4) : -1;
  });
  const p = await page.evaluate((c) => window.__atom.cellScreenPoint(c), cell);
  if (!p) throw new Error('cell off screen');
  await page.mouse.move(p.x, p.y);
  expect(await page.evaluate(() => window.__atom.pointerMarks())).toMatchObject({
    hovered: cell,
    pressed: -1,
  });
  await page.mouse.down();
  expect((await page.evaluate(() => window.__atom.pointerMarks()))?.pressed).toBe(cell);
  await page.mouse.move(p.x + 200, p.y + 40, { steps: 4 });
  expect((await page.evaluate(() => window.__atom.pointerMarks()))?.pressed).toBe(-1);
  await page.mouse.up();
  await page.evaluate(() => window.__atom.idle());
  const count = await page.evaluate((c) => window.__atom.state()?.count[c], cell);
  expect(count).toBe(0);
});

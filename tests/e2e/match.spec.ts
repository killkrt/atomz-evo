import { expect, type Page, test } from '@playwright/test';
import { scriptedMatch } from './scripted.ts';

async function openSetup(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => window.__atom !== undefined);
}

async function startFromSetup(page: Page, mapId: string, players: number): Promise<void> {
  await page.getByTestId(`players-${players}`).click();
  await page.getByTestId(`map-${mapId}`).click();
  await page.getByTestId('start').click();
  await expect(page.getByTestId('turn')).toBeVisible();
  await page.evaluate(() => window.__atom.idle());
}

/** Places a pawn by clicking (or tapping) the cell on the canvas, then waits for the animation. */
async function placeByPointer(page: Page, cell: number, touch: boolean): Promise<void> {
  await page.evaluate(() => window.__atom.idle());
  const point = await page.evaluate((c) => window.__atom.cellScreenPoint(c), cell);
  if (!point) throw new Error(`Cell ${cell} is not on screen`);
  if (touch) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await page.evaluate(() => window.__atom.idle());
}

test('a scripted match is played to victory through the interface', async ({ page }, info) => {
  const touch = info.project.name === 'tablet';
  const { moves, winner } = scriptedMatch('flat', 2, 3);
  await openSetup(page);
  await startFromSetup(page, 'flat', 2);
  await page.evaluate(() => window.__atom.setSpeed(12));
  for (const [i, cell] of moves.entries()) {
    const before = await page.evaluate(() => window.__atom.state()?.turn);
    expect(before).toBe(i);
    await placeByPointer(page, cell, touch);
    const after = await page.evaluate(() => window.__atom.state()?.turn);
    expect(after, `move ${i} on cell ${cell} was not accepted`).toBe(i + 1);
  }
  const victory = page.getByTestId('victory');
  await expect(victory).toBeVisible();
  await expect(victory).toContainText(`Player ${winner + 1} wins`);
  await expect(page.getByTestId(`seat-${1 - winner}`)).toHaveAttribute('data-out', 'true');

  // Play again starts a fresh match on the same map.
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(victory).toBeHidden();
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(0);
});

test('an opponent cell cannot be chosen and the turn passes in order', async ({ page }, info) => {
  const touch = info.project.name === 'tablet';
  await openSetup(page);
  await startFromSetup(page, 'two-levels', 3);
  await page.evaluate(() => window.__atom.setSpeed(0));
  await placeByPointer(page, 10, touch);
  await expect(page.getByTestId('turn')).toContainText('Player 2');
  await placeByPointer(page, 10, touch);
  const state = await page.evaluate(() => window.__atom.state());
  expect(state?.turn).toBe(1);
  expect(state?.current).toBe(1);
  await placeByPointer(page, 20, touch);
  await expect(page.getByTestId('turn')).toContainText('Player 3');
  await expect(page.getByTestId('seat-2')).toHaveAttribute('data-active', 'true');
});

test('dragging rotates the camera without placing a pawn @mouse', async ({ page }) => {
  await openSetup(page);
  await startFromSetup(page, 'basin-ridge', 2);
  const before = await page.evaluate(() => window.__atom.camera());
  const point = await page.evaluate(() => window.__atom.cellScreenPoint(20));
  if (!point || !before) throw new Error('No board');
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 120, point.y + 40, { steps: 8 });
  await page.mouse.up();
  const after = await page.evaluate(() => window.__atom.camera());
  expect(after?.yaw).not.toBeCloseTo(before.yaw, 2);
  expect(after?.pitch).not.toBeCloseTo(before.pitch, 2);
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(0);
});

test('restart and new match return to a fresh game', async ({ page }) => {
  await openSetup(page);
  await startFromSetup(page, 'flat', 4);
  await page.evaluate(() => window.__atom.setSpeed(0));
  await page.evaluate(() => window.__atom.play(0));
  await page.getByRole('button', { name: 'Restart' }).click();
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(0);
  await expect(page.getByTestId('seat-3')).toBeVisible();
  await page.evaluate(() => window.__atom.play(5));
  await page.getByRole('button', { name: 'New match' }).click();
  await expect(page.getByTestId('start')).toBeVisible();
  // The old match is over: tapping the board behind the setup panel does nothing.
  expect(await page.evaluate(() => window.__atom.state())).toBeNull();
  await page.evaluate(() => window.__atom.idle());
  for (const cell of [0, 7, 30]) {
    const p = await page.evaluate((c) => window.__atom.cellScreenPoint(c), cell);
    if (!p) continue;
    const covered = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName !== 'CANVAS',
      p,
    );
    if (covered) continue;
    await page.mouse.click(p.x, p.y);
  }
  await expect(page.getByTestId('start')).toBeVisible();
  expect(await page.evaluate(() => window.__atom.state())).toBeNull();
});

test('touch targets are at least 44 px', async ({ page }) => {
  await openSetup(page);
  const sizes = await page.locator('button').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { text: el.textContent, w: r.width, h: r.height };
    }),
  );
  for (const s of sizes) {
    expect(s.h, `${s.text}`).toBeGreaterThanOrEqual(44);
    expect(s.w, `${s.text}`).toBeGreaterThanOrEqual(44);
  }
  await startFromSetup(page, 'flat', 2);
  for (const b of await page.locator('button').all()) {
    const r = await b.boundingBox();
    expect(r?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});

test('touch: one finger rotates, two fingers zoom, neither places a pawn @touch', async ({
  page,
}) => {
  await openSetup(page);
  await startFromSetup(page, 'two-levels', 2);
  const before = await page.evaluate(() => window.__atom.camera());
  const p = await page.evaluate(() => window.__atom.cellScreenPoint(15));
  if (!p || !before) throw new Error('No board');
  // Pointer Events as a touch screen sends them.
  await page.evaluate(({ x, y }) => {
    const canvas = document.querySelector('canvas') as HTMLCanvasElement;
    const send = (type: string, id: number, cx: number, cy: number) =>
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId: id,
          pointerType: 'touch',
          clientX: cx,
          clientY: cy,
          bubbles: true,
          isPrimary: id === 1,
        }),
      );
    send('pointerdown', 1, x, y);
    for (let i = 1; i <= 10; i++) send('pointermove', 1, x + i * 12, y + i * 3);
    send('pointerup', 1, x + 120, y + 30);
  }, p);
  const rotated = await page.evaluate(() => window.__atom.camera());
  expect(rotated?.yaw).not.toBeCloseTo(before.yaw, 2);
  await page.evaluate(({ x, y }) => {
    const canvas = document.querySelector('canvas') as HTMLCanvasElement;
    const send = (type: string, id: number, cx: number, cy: number) =>
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId: id,
          pointerType: 'touch',
          clientX: cx,
          clientY: cy,
          bubbles: true,
          isPrimary: id === 1,
        }),
      );
    send('pointerdown', 1, x - 40, y);
    send('pointerdown', 2, x + 40, y);
    for (let i = 1; i <= 10; i++) {
      send('pointermove', 1, x - 40 - i * 8, y);
      send('pointermove', 2, x + 40 + i * 8, y);
    }
    send('pointerup', 1, x - 120, y);
    send('pointerup', 2, x + 120, y);
  }, p);
  const zoomed = await page.evaluate(() => window.__atom.camera());
  expect(zoomed?.zoom ?? 0).toBeGreaterThan((rotated?.zoom ?? 1) * 1.5);
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(0);
});

test('an endless chain in the basin is cut and the player is told', async ({ page }) => {
  await openSetup(page);
  await startFromSetup(page, 'basin-ridge', 2);
  // Fill the closed basin floor of player 1 to capacity; player 2 sits on the far plain.
  await page.evaluate(() => {
    const s = window.__atom.state();
    if (!s) throw new Error('no match');
    const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
    const floor = [6, 7].flatMap((x) => [1, 2, 3].map((z) => at(x, z)));
    window.__atom.loadPosition('basin-ridge', {
      playerCount: 2,
      cells: [
        ...floor.map((cell) => ({ cell, owner: 0, count: s.capacity[cell] as number })),
        { cell: at(0, 2), owner: 1, count: 1 },
      ],
    });
  });
  await page.evaluate(() => window.__atom.setSpeed(8));
  const cell = await page.evaluate(() => {
    const s = window.__atom.state();
    return s ? s.x.findIndex((x, i) => x === 6 && s.z[i] === 2) : -1;
  });
  await page.evaluate((c) => window.__atom.play(c), cell);
  await page.evaluate(() => window.__atom.idle());
  await expect(page.getByTestId('notice')).toContainText('Endless chain stopped');
  const s = await page.evaluate(() => window.__atom.state());
  expect(s?.winner).toBe(-1);
  expect(s?.current).toBe(1);
});

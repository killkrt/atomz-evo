/**
 * After M5 (user requests): the match report over the board, the change of
 * turn marked for every player, and the tension of a board full of cells about
 * to burst. Every test runs at the desktop and the tablet viewport.
 */

import { expect, test } from '@playwright/test';
import { cellAt, open, placeByPointer, slow } from './helpers.ts';

test('the match report opens during a match, holds the bots, and matches the engine', async ({
  page,
}, info) => {
  test.setTimeout(slow(120_000));
  const touch = info.project.name === 'tablet';
  await open(page);
  await page.evaluate(async () => {
    const a = window.__atom;
    a.setSpeed(0);
    a.newMatch({
      mapId: 'citadel',
      seats: ['human', 'greedy', 'greedy'],
      spells: 'frequent',
      seed: 3,
    });
    for (let i = 0; i < 45 && (a.state()?.winner ?? 0) < 0; i++) await a.force(a.suggest());
    await a.idle();
    a.setSpeed(4);
    a.setBotDelay(300);
  });
  // Wait for the human's turn, then open the report from the match bar.
  await expect
    .poll(() => page.evaluate(() => window.__atom.state()?.current), { timeout: slow(20_000) })
    .toBe(0);
  const toggle = page.getByTestId('report-toggle');
  if (touch) await toggle.tap();
  else await toggle.click();
  const report = page.getByTestId('report');
  await expect(report).toBeVisible();
  await expect(report).toContainText('Match report');
  // The HUD fades out under it, and the board cannot be played through it.
  await expect(page.getByTestId('match-hud')).toHaveCSS('opacity', '0');
  const s = await page.evaluate(() => window.__atom.state());
  if (!s) throw new Error('no match');
  await expect(page.getByTestId('figure-turns')).toHaveAttribute('data-value', String(s.turn));
  const captured = s.captured.reduce((a, b) => a + b, 0);
  await expect(page.getByTestId('figure-captured')).toHaveAttribute('data-value', String(captured));
  for (let p = 0; p < 3; p++) {
    await expect(page.getByTestId(`chart-line-${p}`)).toHaveAttribute(
      'data-final',
      String(s.captured[p]),
    );
    await expect(page.getByTestId(`summary-row-${p}`)).toHaveAttribute(
      'data-captured',
      String(s.captured[p]),
    );
  }
  for (const id of ['territory-chart', 'instability-chart', 'chains-chart', 'heat-map'])
    await expect(page.getByTestId(id)).toBeAttached();
  // Pointing at a chart puts the same turn on every chart.
  if (!touch) {
    const box = await page.getByTestId('territory-chart').boundingBox();
    if (box) await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect(page.getByTestId('territory-chart-cursor')).toBeAttached();
    await expect(page.getByTestId('captured-chart-cursor')).toBeAttached();
  }
  // The match waits while the report is open: the human's turn is kept.
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(s.turn);
  // Escape closes it, and the match goes on.
  await page.keyboard.press('Escape');
  await expect(report).toBeHidden();
  await expect(page.getByTestId('pause-menu')).toBeHidden();
  await expect(page.getByTestId('match-hud')).toHaveCSS('opacity', '1');
  await placeByPointer(page, (await page.evaluate(() => window.__atom.suggest())) as number, touch);
  await expect
    .poll(() => page.evaluate(() => window.__atom.state()?.turn), { timeout: slow(20_000) })
    .toBeGreaterThan(s.turn);
});

test('a won match opens the report by itself; closed, it leaves the winner and the way back', async ({
  page,
}, info) => {
  test.setTimeout(slow(120_000));
  const touch = info.project.name === 'tablet';
  await open(page);
  await page.evaluate(async () => {
    const a = window.__atom;
    a.setSpeed(0);
    a.newMatch({ mapId: 'lattice', seats: ['greedy', 'greedy', 'human'], mode: 'points', seed: 5 });
    while ((a.state()?.winner ?? 0) < 0) await a.force(a.suggest());
    await a.idle();
  });
  const report = page.getByTestId('report');
  await expect(report).toBeVisible({ timeout: slow(8000) });
  await expect(page.getByTestId('victory')).toBeVisible();
  await expect(page.getByTestId('win-reason')).toHaveAttribute('data-reason', 'points');
  await expect(page.getByTestId('chart-target')).toBeAttached();
  // It opens at its top, on the winner, though its main action is at its foot.
  await expect(page.getByTestId('play-again')).toBeFocused();
  expect(await report.evaluate((el) => el.scrollTop)).toBe(0);
  const close = page.getByTestId('report-close');
  if (touch) await close.tap();
  else await close.click();
  await expect(report).toBeHidden();
  const bar = page.getByTestId('end-bar');
  await expect(bar).toBeVisible();
  const again = page.getByTestId('open-report');
  if (touch) await again.tap();
  else await again.click();
  await expect(report).toBeVisible();
  await expect(page.getByTestId('play-again')).toBeVisible();
  // New match: the report closes and the setup comes in.
  const fresh = page.getByTestId('summary-new-match');
  if (touch) await fresh.tap();
  else await fresh.click();
  await expect(report).toBeHidden();
  await expect(page.getByTestId('setup')).toBeVisible();
});

test('after a won match the main menu is in view in the report and on the end bar', async ({
  page,
}, info) => {
  test.setTimeout(slow(120_000));
  const touch = info.project.name === 'tablet';
  await open(page);
  for (const from of ['summary-menu', 'end-menu'] as const) {
    await page.evaluate(async () => {
      const a = window.__atom;
      a.setSpeed(0);
      a.newMatch({ mapId: 'lattice', seats: ['greedy', 'greedy'], mode: 'points', seed: 5 });
      while ((a.state()?.winner ?? 0) < 0) await a.force(a.suggest());
      await a.idle();
    });
    await expect(page.getByTestId('report')).toBeVisible({ timeout: slow(8000) });
    // Without scrolling the report.
    await expect(page.getByTestId('summary-menu')).toBeInViewport({ ratio: 1 });
    if (from === 'end-menu') await page.getByTestId('report-close').click();
    const menu = page.getByTestId(from);
    if (touch) await menu.tap();
    else await menu.click();
    await expect(page.getByTestId('report')).toBeHidden();
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await expect(page.getByTestId('match-hud')).toBeHidden();
  }
});

test('the page opts out of browser translation', async ({ page }) => {
  await open(page);
  expect(
    await page.evaluate(() => document.querySelector('#root')?.matches('[translate=no] *')),
  ).toBe(true);
  await expect(page.locator('meta[name=google]')).toHaveAttribute('content', 'notranslate');
});

test('every change of turn is marked in the bar and on the island', async ({ page }, info) => {
  const touch = info.project.name === 'tablet';
  await open(page);
  await page.evaluate(() => {
    window.__atom.newMatch({ mapId: 'citadel', seats: ['human', 'greedy'], seed: 2 });
    window.__atom.setBotDelay(3_600_000);
  });
  await expect(page.getByTestId('seat-0').getByTestId('active-seat')).toBeVisible();
  await expect(page.getByTestId('turn')).toHaveAttribute('data-player', '0');
  // The light of the turn on the island, sampled every frame from here on.
  await page.evaluate(() => {
    const w = window as unknown as { __turnGlow: number };
    w.__turnGlow = 0;
    const sample = () => {
      w.__turnGlow = Math.max(w.__turnGlow, window.__atom.look()?.turnGlow ?? 0);
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await placeByPointer(page, await cellAt(page, 0, 3), touch);
  // The bot's turn: the ring moves to its seat and the bar takes its colour.
  await expect(page.getByTestId('seat-1').getByTestId('active-seat')).toBeVisible();
  await expect(page.getByTestId('seat-0').getByTestId('active-seat')).toHaveCount(0);
  await expect(page.getByTestId('turn')).toHaveAttribute('data-player', '1');
  // On the island the new player's cells light up with the turn, and the light fades.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __turnGlow: number }).__turnGlow))
    .toBeGreaterThan(0.5);
  await expect
    .poll(() => page.evaluate(() => window.__atom.look()?.turnGlow), { timeout: slow(6000) })
    .toBe(0);
});

test('a board full of cells about to burst grows tense, and calms again @desktop', async ({
  page,
}) => {
  await open(page);
  const tension = () => page.evaluate(() => window.__atom.look()?.tension ?? -1);
  // Lattice with every cell one pawn from bursting, split between two players.
  await page.evaluate(() => {
    const a = window.__atom;
    a.newMatch({ mapId: 'lattice', players: 2, seed: 1 });
    const s = a.state();
    if (!s) return;
    const cells = s.owner
      .map((_, c) => c)
      .filter((c) => s.alive[c] && (s.capacity[c] as number) > 0)
      .map((c, i) => ({ cell: c, owner: i % 2, count: s.limit[c] as number }));
    a.loadPosition('lattice', { playerCount: 2, cells, turn: 2 });
  });
  await expect.poll(tension, { timeout: slow(8000) }).toBeGreaterThan(0.95);
  // A calm board: one pawn each.
  await page.evaluate(() => {
    const a = window.__atom;
    a.loadPosition('lattice', {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 5, owner: 1, count: 1 },
      ],
      turn: 2,
    });
  });
  await expect.poll(tension, { timeout: slow(8000) }).toBe(0);
  // The world grade is untouched without tension: saturation as painted.
  expect(await page.evaluate(() => window.__atom.look()?.saturation)).toBe(1);
});

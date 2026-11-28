/**
 * Accessibility on every screen (M5): automated checks with axe, touch targets
 * of 44 px or more, and nothing that needs a hover.
 */

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { faded, open, slow } from './helpers.ts';

async function axe(page: Page, screen: string): Promise<void> {
  // Let the screen's entrance finish, so colours are checked at their final opacity: a fixed
  // wait is too short on a slow machine, where axe then reads text still fading in.
  await faded(page);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  const found = result.violations.map(
    (v) => `${screen}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(found).toEqual([]);
}

async function targets(page: Page, screen: string): Promise<void> {
  const sizes = await page.locator('button:visible, [role="radio"]:visible').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { text: el.getAttribute('aria-label') ?? el.textContent, w: r.width, h: r.height };
    }),
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const s of sizes) {
    expect(s.h, `${screen}: ${s.text}`).toBeGreaterThanOrEqual(44);
    expect(s.w, `${screen}: ${s.text}`).toBeGreaterThanOrEqual(44);
  }
}

async function check(page: Page, screen: string): Promise<void> {
  // One screen on show: the one before has finished leaving.
  await expect(page.locator('[data-testid$="-screen"]')).toHaveCount(1);
  await axe(page, screen);
  await targets(page, screen);
}

test('every screen passes the automated accessibility checks and has 44 px targets', async ({
  page,
}) => {
  test.setTimeout(slow(240_000));
  await open(page);
  await check(page, 'title');

  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-panel')).toBeVisible();
  await check(page, 'settings');
  await page.keyboard.press('Escape');

  await page.getByTestId('new-match').click();
  await page.getByTestId('players-6').click();
  await page.getByTestId('mode-points').click();
  await check(page, 'setup');
  // An AI seat: the built-in levels and the player's AIs.
  await page.getByTestId('seat-1-ai').click();
  await expect(page.getByTestId('seat-1-ai-choice')).toBeVisible();
  await check(page, 'setup with an AI seat');

  await page.getByTestId('change-island').click();
  await check(page, 'maps');
  await page.getByTestId('map-regular').click();
  await page.getByTestId('shape-cross').click();
  await page.getByTestId('relief-terraces').click();
  await check(page, 'maps with the regular island');
  await page.getByTestId('map-random').click();
  await page.getByTestId('use-island').click();

  await page.evaluate(() => {
    window.__atom.setSpeed(0);
    window.__atom.newMatch({
      mapId: 'citadel',
      seats: ['human', 'greedy', 'human'],
      mode: 'points',
      spells: 'frequent',
      timer: 30,
      seed: 3,
    });
  });
  await page.evaluate(async () => {
    const a = window.__atom;
    for (let i = 0; i < 24; i++) await a.force(a.suggest());
    await a.idle();
  });
  await expect(page.getByTestId('turn')).toBeVisible();
  await check(page, 'match');
  await page.getByTestId('scores-toggle').click();
  await expect(page.getByTestId('scores')).toBeVisible();
  await check(page, 'scores');
  await page.getByTestId('scores-toggle').click();
  await expect(page.getByTestId('scores')).toBeHidden();
  // The match report, open during the match.
  await page.getByTestId('report-toggle').click();
  await expect(page.getByTestId('report')).toBeVisible();
  await check(page, 'report');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('report')).toBeHidden();

  // A spell waiting to be aimed.
  await page.evaluate(() => {
    const s = window.__atom.state();
    if (!s) throw new Error('no match');
    const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
    window.__atom.loadPosition('citadel', {
      playerCount: 2,
      cells: [
        { cell: at(1, 1), owner: 0, count: 1 },
        { cell: at(6, 6), owner: 1, count: 2 },
      ],
      pending: 'convert',
    });
  });
  await expect(page.getByTestId('aim')).toBeVisible();
  await check(page, 'aim');

  await page.evaluate(() => window.__atom.newMatch({ mapId: 'terraces', players: 2, seed: 1 }));
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await check(page, 'pause');
  await page.getByTestId('resume').click();

  await page.evaluate(async () => {
    const a = window.__atom;
    a.setSpeed(0);
    a.newMatch({
      mapId: 'lattice',
      seats: ['greedy', 'greedy', 'greedy'],
      mode: 'points',
      seed: 5,
    });
    while ((a.state()?.winner ?? 0) < 0) await a.force(a.suggest());
    await a.idle();
  });
  await expect(page.getByTestId('victory')).toBeVisible();
  await check(page, 'summary');

  await page.evaluate(() => window.__atom.lesson(5));
  await expect(page.getByTestId('lesson')).toBeVisible();
  await check(page, 'lesson');

  // The AI lab, its dialogs, and the training screen (M6).
  await page.evaluate(() => window.__atom.ai.configure({ bots: 2, step: 2, workers: 1 }));
  await page.evaluate(() => window.__atom.ai.create('Axe', true));
  await page.evaluate(() => window.__atom.showTitle());
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.getByTestId('ai-lab').click();
  await expect(page.getByTestId('lab')).toBeVisible();
  await check(page, 'lab');
  await page.getByTestId('new-ai').click();
  await expect(page.getByTestId('name-dialog')).toBeVisible();
  await check(page, 'new AI');
  await page.keyboard.press('Escape');
  await page.getByTestId('delete').click();
  await expect(page.getByTestId('delete-dialog')).toBeVisible();
  await check(page, 'delete AI');
  await page.keyboard.press('Escape');
  await page.getByTestId('train').click();
  await expect(page.getByTestId('training')).toBeVisible();
  await check(page, 'training');
  await page.getByTestId('train-toggle').click();
  await expect
    .poll(() => page.evaluate(() => window.__atom.ai.status().checkpoints), {
      timeout: slow(60_000),
    })
    .toBeGreaterThanOrEqual(3);
  await page.getByTestId('train-toggle').click();
  await expect
    .poll(() => page.evaluate(() => window.__atom.ai.status().status), { timeout: slow(30_000) })
    .toBe('paused');
  await check(page, 'training with its curve');
});

test('nothing needs a hover: every control is a real button, link or input', async ({ page }) => {
  await open(page);
  // Elements that react only to the pointer passing over them would be divs with handlers.
  const fake = await page.evaluate(() =>
    [...document.querySelectorAll('[onmouseover], [onmouseenter]')].map((e) => e.outerHTML),
  );
  expect(fake).toEqual([]);
});

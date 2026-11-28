/**
 * The learning AI (M6): an AI is created, trained while it is watched, paused,
 * kept over a reload, exported, deleted and imported again; what is watched
 * matches the engine at every speed; AI seats play in matches and resume; and
 * one profile file goes from the game through the headless command and back.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mismatches, open, placeByPointer, settled, slow } from './helpers.ts';

/** A fixed position on the Citadel, to compare an AI's choice before and after a round trip. */
const POSITION = {
  playerCount: 2,
  seed: 5,
  cells: [
    { cell: 10, owner: 0, count: 2 },
    { cell: 11, owner: 1, count: 1 },
    { cell: 20, owner: 1, count: 3 },
    { cell: 30, owner: 0, count: 1 },
  ],
};

/** Small checkpoints and two workers: the AI trains for seconds, not minutes. */
async function quickTraining(page: Page): Promise<void> {
  await page.evaluate(() => window.__atom.ai.configure({ bots: 2, step: 2, workers: 2 }));
}

async function status(page: Page) {
  return page.evaluate(() => window.__atom.ai.status());
}

async function toLab(page: Page): Promise<void> {
  await page.getByTestId('ai-lab').click();
  await expect(page.getByTestId('lab')).toBeVisible();
  await settled(page);
}

test('an AI is created, trained while watched, paused, kept over a reload, exported, deleted, imported and played at a step', async ({
  page,
}, info) => {
  test.setTimeout(slow(300_000));
  const touch = info.project.name === 'tablet';
  await open(page);
  await quickTraining(page);
  // A small AI, made for tests: a tiny network on small islands, a checkpoint every few matches.
  const id = await page.evaluate(() => window.__atom.ai.create('Pebble', true));
  await toLab(page);
  const card = page.getByTestId(`ai-${id}`);
  await expect(card.getByTestId('ai-name')).toHaveText('Pebble');

  // Training: started from its screen, watched, its curve and counters growing.
  await card.getByTestId('train').click();
  await expect(page.getByTestId('training-screen')).toBeVisible();
  await settled(page);
  await page.getByTestId('train-toggle').click();
  await expect
    .poll(async () => (await status(page)).checkpoints, { timeout: slow(60_000) })
    .toBeGreaterThanOrEqual(3);
  await expect
    .poll(async () => (await status(page)).watched !== null, { timeout: slow(30_000) })
    .toBe(true);
  expect(
    Number((await page.getByTestId('strength-curve').getAttribute('data-points')) ?? 0),
  ).toBeGreaterThanOrEqual(3);
  await expect(page.getByTestId('stat-matches')).not.toHaveText('0');

  // The speed: a step up from the keyboard, then the end of the slider is the maximum.
  const speed = page.getByTestId('watch-speed');
  await speed.focus();
  await page.keyboard.press('PageUp');
  await expect(page.getByTestId('watch-speed-value')).not.toHaveText('1×');
  await page.keyboard.press('End');
  await expect(page.getByTestId('watch-speed-value')).toHaveText('Max');
  expect((await status(page)).speed).toBe(Number.POSITIVE_INFINITY);

  // Pause: the profile is saved where it stopped.
  await page.getByTestId('train-toggle').click();
  await expect
    .poll(async () => (await status(page)).status, { timeout: slow(30_000) })
    .toBe('paused');
  const before = await status(page);
  const choice = await page.evaluate(
    ({ id, spec }) => window.__atom.ai.choose(id, 'citadel', spec),
    { id, spec: POSITION },
  );
  expect(choice).toBeGreaterThanOrEqual(0);

  // A reload keeps it, and training goes on from the saved round.
  await page.reload();
  await page.waitForFunction(() => window.__atom !== undefined);
  await quickTraining(page);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await settled(page);
  await toLab(page);
  await expect(card.getByTestId('ai-name')).toHaveText('Pebble');
  await card.getByTestId('train').click();
  await expect(page.getByTestId('stat-matches')).toHaveText(before.matches.toLocaleString('en'));
  await page.getByTestId('train-toggle').click();
  await expect
    .poll(async () => (await status(page)).matches, { timeout: slow(30_000) })
    .toBeGreaterThan(before.matches);
  await page.getByTestId('train-toggle').click();
  await expect
    .poll(async () => (await status(page)).status, { timeout: slow(30_000) })
    .toBe('paused');
  const kept = await status(page);
  const keptChoice = await page.evaluate(
    ({ id, spec }) => window.__atom.ai.choose(id, 'citadel', spec),
    { id, spec: POSITION },
  );

  // Export by the interface, delete with confirmation, import the file again.
  await page.getByTestId('back').click();
  await expect(page.getByTestId('lab')).toBeVisible();
  await settled(page);
  const download = page.waitForEvent('download');
  await card.getByTestId('export').click();
  const file = await (await download).path();
  const text = readFileSync(file, 'utf8');
  await card.getByTestId('delete').click();
  await page.getByTestId('confirm-delete').click();
  await expect(card).toHaveCount(0);
  await page.getByTestId('import-file').setInputFiles({
    name: 'pebble.atomz-ai.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
  await expect(page.getByTestId('lab-toast')).toContainText('Pebble');
  await expect(card.getByTestId('ai-name')).toHaveText('Pebble');
  const back = await page.evaluate(async (id) => {
    const list = await window.__atom.ai.list();
    return list.find((a) => a.id === id) ?? null;
  }, id);
  expect(back?.matches).toBe(kept.matches);
  expect(back?.steps).toEqual(kept.steps);
  // The history too: the strength curve read from the imported file is the one it left with.
  const curve = JSON.parse(text).history.map((c: { rating: number }) => c.rating);
  expect(curve).toEqual(kept.curve);
  await card.getByTestId('train').click();
  await expect(page.getByTestId('strength-curve')).toHaveAttribute(
    'data-points',
    String(kept.checkpoints),
  );
  expect((await status(page)).curve).toEqual(kept.curve);
  await page.getByTestId('back').click();
  await expect(page.getByTestId('lab')).toBeVisible();
  await settled(page);
  const imported = await page.evaluate(
    ({ id, spec }) => window.__atom.ai.choose(id, 'citadel', spec),
    { id, spec: POSITION },
  );
  expect(imported).toBe(keptChoice);
  // The same file once more: it is already here, so the player chooses.
  await page.getByTestId('import-file').setInputFiles({
    name: 'pebble.atomz-ai.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
  await expect(page.getByTestId('clash-dialog')).toBeVisible();
  await page.getByTestId('import-keep').click();
  await expect(page.locator('[data-testid^="ai-ai-"]')).toHaveCount(2);

  // Seated in a match at one of its steps, not the latest, and played against.
  await page.getByTestId('back').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await settled(page);
  await page.getByTestId('new-match').click();
  await expect(page.getByTestId('setup')).toBeVisible();
  await settled(page);
  await page.getByTestId('seat-1-ai').click();
  await page.getByTestId('seat-1-ai-choice').selectOption(id);
  const steps = kept.steps;
  const earlier = steps[steps.length - 2] ?? (steps[0] as number);
  await page.getByTestId('seat-1-step-choice').selectOption(String(earlier));
  await expect(page.getByTestId('seat-1-rating')).toContainText('Rating');
  await page.evaluate(() => window.__atom.setBotDelay(0));
  await page.getByTestId('start').click();
  await expect(page.getByTestId('turn')).toBeVisible();
  expect((await page.evaluate(() => window.__atom.state()))?.seats[1]).toBe(`ai:${id}@${earlier}`);
  await placeByPointer(page, await page.evaluate(() => window.__atom.suggest()), touch);
  await expect
    .poll(() => page.evaluate(() => window.__atom.moves().length), { timeout: slow(20_000) })
    .toBe(2);
});

test('an AI is created and renamed by the interface', async ({ page }) => {
  await open(page);
  await toLab(page);
  await expect(page.getByTestId('no-ais')).toBeVisible();
  await page.getByTestId('new-ai').click();
  await page.getByTestId('ai-name-input').fill('Quartz');
  await page.getByTestId('name-done').click();
  await expect(page.getByTestId('ai-name')).toHaveText('Quartz');
  await page.getByTestId('rename').click();
  await page.getByTestId('ai-name-input').fill('Basalt');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('ai-name')).toHaveText('Basalt');
  await expect(page.getByTestId('ai-steps')).toHaveCount(0);
});

test('what is watched matches the engine at 1×, at a high speed and at the maximum @desktop', async ({
  page,
}) => {
  test.setTimeout(slow(300_000));
  await open(page);
  await quickTraining(page);
  await page.evaluate(() => window.__atom.setBotDelay(0));
  const id = await page.evaluate(() => window.__atom.ai.create('Watch', true));
  await page.evaluate((id) => window.__atom.ai.train(id), id);
  await expect(page.getByTestId('training-screen')).toBeVisible();
  await page.evaluate(() => window.__atom.ai.start());
  // The first match is watched at 1× from its start; at the other speeds the match under
  // way when the speed changes ends first, and the next is watched whole at that speed.
  for (const speed of [1, 8, 'max'] as const) {
    await page.evaluate((v) => window.__atom.ai.setWatchSpeed(v), speed);
    if (speed !== 1) await page.evaluate(() => window.__atom.ai.watchedEnd());
    await page.evaluate(() => window.__atom.ai.watchedEnd());
    expect(await mismatches(page), `at ${speed}`).toEqual([]);
  }
  await page.evaluate(() => window.__atom.ai.pause());
});

test('a human plays a built-in level from the setup; the match resumes after a reload', async ({
  page,
}, info) => {
  test.setTimeout(slow(180_000));
  const touch = info.project.name === 'tablet';
  await open(page);
  await page.getByTestId('new-match').click();
  await expect(page.getByTestId('setup')).toBeVisible();
  await settled(page);
  await page.getByTestId('seat-1-ai').click();
  const select = page.getByTestId('seat-1-ai-choice');
  await select.selectOption('level4');
  await expect(page.getByTestId('seat-1-rating')).toContainText('Rating');
  await page.evaluate(() => {
    window.__atom.setNextSeed(21);
    window.__atom.setBotDelay(0);
  });
  await page.getByTestId('start').click();
  await expect(page.getByTestId('turn')).toBeVisible();
  for (let i = 0; i < 3; i++) {
    const cell = await page.evaluate(() => window.__atom.suggest());
    await placeByPointer(page, cell, touch);
    // The AI answers.
    await expect
      .poll(() => page.evaluate(() => window.__atom.state()?.current), { timeout: slow(20_000) })
      .toBe(0);
    await page.evaluate(() => window.__atom.idle());
  }
  const moves = await page.evaluate(() => window.__atom.moves());
  expect(moves.length).toBe(6);
  await page.reload();
  await page.waitForFunction(() => window.__atom !== undefined);
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('turn')).toBeVisible();
  expect(await page.evaluate(() => window.__atom.moves())).toEqual(moves);
  expect((await page.evaluate(() => window.__atom.state()))?.seats).toEqual(['human', 'level4']);
  await expect(page.getByTestId('seat-1')).toContainText('AI');
});

test('two AIs play each other to the end @desktop', async ({ page }) => {
  test.setTimeout(slow(180_000));
  await open(page);
  await page.evaluate(() => {
    window.__atom.setBotDelay(0);
    window.__atom.setSpeed(0);
    window.__atom.newMatch({ mapId: 'terraces', seats: ['level1', 'level5'], seed: 3 });
  });
  await expect
    .poll(() => page.evaluate(() => window.__atom.state()?.winner ?? -1), {
      timeout: slow(150_000),
    })
    .toBeGreaterThanOrEqual(0);
});

test('one AI file goes from the game through the headless command and back @desktop', async ({
  page,
}) => {
  test.setTimeout(slow(300_000));
  const dir = mkdtempSync(join(tmpdir(), 'atomz-ai-'));
  const tiny =
    'hidden=6,rounds=1,readout=6,round=4,small=1,curated=0,random=0,smallMax=5,first=8,every=16';
  const train = (...args: string[]) =>
    execFileSync('node', ['tools/train.ts', '--workers', '2', '--eval', '2,2', ...args], {
      encoding: 'utf8',
    });

  // Made headless, imported and trained further in the game.
  const made = join(dir, 'made.json');
  train('--out', made, '--name', 'Granite', '--seed', '9', '--set', tiny, '--matches', '16');
  await open(page);
  await quickTraining(page);
  const id = await page.evaluate(
    (text) => window.__atom.ai.import(text, 'keep'),
    readFileSync(made, 'utf8'),
  );
  const headless = await page.evaluate(
    async (id) => (await window.__atom.ai.list()).find((a) => a.id === id),
    id,
  );
  expect(headless?.name).toBe('Granite');
  expect(headless?.matches).toBe(16);
  await page.evaluate((id) => window.__atom.ai.train(id), id);
  await page.evaluate(() => window.__atom.ai.start());
  await expect
    .poll(async () => (await status(page)).matches, { timeout: slow(30_000) })
    .toBeGreaterThan(24);
  await page.evaluate(() => window.__atom.ai.pause());
  const inGame = await status(page);

  // Exported from the game, trained further headless, imported back over itself.
  const carried = join(dir, 'carried.json');
  writeFileSync(carried, (await page.evaluate((id) => window.__atom.ai.file(id), id)) ?? '');
  const out = train('--in', carried, '--out', carried, '--matches', '16');
  expect(out).toContain('Granite');
  await page.evaluate(
    (text) => window.__atom.ai.import(text, 'replace'),
    readFileSync(carried, 'utf8'),
  );
  const back = await page.evaluate(
    async (id) => (await window.__atom.ai.list()).find((a) => a.id === id),
    id,
  );
  expect(back?.matches).toBe(inGame.matches + 16);
  const file = JSON.parse(readFileSync(carried, 'utf8')) as { history: unknown[]; seconds: number };
  expect(file.history.length).toBeGreaterThan(inGame.checkpoints);
});

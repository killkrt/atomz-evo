/**
 * Interface and game flow (M5): the points mode from setup to a victory on
 * points, the match summary against the engine, autosave and resume, pause,
 * the hand-over between humans, the lesson, the keyboard, and the camera
 * moving between menu and match. Every test runs at the desktop and the tablet viewport.
 */

import { expect, test } from '@playwright/test';
import { LESSON } from '../../src/app/lesson.ts';
import {
  cellAt,
  chooseIsland,
  hotSeat,
  open,
  placeByPointer,
  playToVictory,
  slow,
  toSetup,
} from './helpers.ts';
import { quickPointsMatchSeed } from './scripted.ts';

test('a points-mode match is played from setup to a victory on points, and the summary matches the engine', async ({
  page,
}, info) => {
  test.setTimeout(slow(240_000));
  const touch = info.project.name === 'tablet';
  const { seed } = quickPointsMatchSeed('lattice');
  await open(page);
  await toSetup(page);
  await page.getByTestId('mode-points').click();
  await expect(page.getByTestId('mode-hint')).toContainText('capture');
  await page.getByTestId('players-2').click();
  await page.getByTestId('seat-0-human').click();
  await page.getByTestId('seat-1-greedy').click();
  await chooseIsland(page, 'lattice');
  await expect(page.getByTestId('setup')).toContainText('108 points to win');
  await page.getByTestId('spells-normal').click();
  await page.evaluate((seed) => {
    window.__atom.setNextSeed(seed);
    window.__atom.setSpeed(20);
    window.__atom.setBotDelay(0);
  }, seed);
  await page.getByTestId('start').click();
  await expect(page.getByTestId('target')).toHaveText('108 points to win');
  await playToVictory(page, touch);

  const s = await page.evaluate(() => window.__atom.state());
  expect(s?.rules.mode).toBe('points');
  expect(s?.winReason).toBe('points');
  expect(s?.captured[s?.winner ?? 0]).toBeGreaterThanOrEqual(108);
  const victory = page.getByTestId('victory');
  await expect(victory).toBeVisible();
  await expect(page.getByTestId('win-reason')).toHaveText('Won on points');
  // The summary's chart and table hold the counts the engine reports.
  await expect(page.getByTestId('chart-target')).toBeVisible();
  for (let p = 0; p < 2; p++) {
    const captured = String(s?.captured[p]);
    await expect(page.getByTestId(`chart-line-${p}`)).toHaveAttribute('data-final', captured);
    await expect(page.getByTestId(`summary-row-${p}`)).toHaveAttribute('data-captured', captured);
  }
  // Every point of every line: the chart's path ends at the final count, and the record
  // the chart is drawn from follows the engine turn by turn (checked in record.test.ts).
  const lineEnds = await page.evaluate(() =>
    [0, 1].map((p) => {
      const path = document
        .querySelector(`[data-testid="chart-line-${p}"] path:last-child`)
        ?.getAttribute('d');
      return path?.split('L').length ?? 0;
    }),
  );
  for (const n of lineEnds) expect(n).toBeGreaterThan(10);
  // A finished match is not offered to continue.
  await page.getByTestId('summary-menu').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('continue')).toBeHidden();
});

test('the match in progress is saved after every move and resumed after a reload', async ({
  page,
}, info) => {
  const touch = info.project.name === 'tablet';
  await open(page);
  await toSetup(page);
  await page.getByTestId('players-3').click();
  await page.getByTestId('seat-0-human').click();
  await page.getByTestId('seat-1-greedy').click();
  await page.getByTestId('seat-2-random').click();
  await page.getByTestId('mode-points').click();
  await page.getByTestId('spells-frequent').click();
  await page.getByTestId('timer-30').click();
  await page.evaluate(() => {
    window.__atom.setSpeed(20);
    window.__atom.setBotDelay(0);
  });
  await page.getByTestId('start').click();
  // A few rounds: the human by pointer, the bots on their own.
  for (let round = 0; round < 4; round++) {
    await page.waitForFunction(() => {
      const s = window.__atom.state();
      return !!s && s.current === 0 && !window.__atom.busy();
    });
    const saved = page.evaluate(() => window.__atom.saved());
    await placeByPointer(page, await page.evaluate(() => window.__atom.suggest()), touch);
    await saved;
  }
  await page.waitForFunction(() => {
    const s = window.__atom.state();
    return !!s && s.current === 0 && !window.__atom.busy();
  });
  const before = await page.evaluate(() => ({
    state: window.__atom.state(),
    moves: window.__atom.moves(),
  }));
  expect(before.moves.length).toBeGreaterThanOrEqual(6);

  await page.reload();
  await page.waitForFunction(() => window.__atom !== undefined);
  const resume = page.getByTestId('continue');
  await expect(resume).toBeVisible();
  await expect(resume).toContainText(`turn ${(before.state?.turn ?? 0) + 1}`);
  await page.evaluate(() => {
    window.__atom.setSpeed(20);
    window.__atom.setBotDelay(0);
  });
  await resume.click();
  await expect(page.getByTestId('turn')).toBeVisible();
  const after = await page.evaluate(() => ({
    state: window.__atom.state(),
    moves: window.__atom.moves(),
  }));
  expect(after.moves).toEqual(before.moves);
  for (const key of ['owner', 'count', 'captured', 'spell', 'current', 'turn', 'seats'] as const)
    expect(after.state?.[key], key).toEqual(before.state?.[key]);
  expect(after.state?.rules).toEqual(before.state?.rules);
  // The match goes on: the next move is accepted and the bots answer.
  await placeByPointer(page, await page.evaluate(() => window.__atom.suggest()), touch);
  await page.waitForFunction(
    (turn) => (window.__atom.state()?.turn ?? 0) >= turn + 3,
    before.state?.turn ?? 0,
  );
});

test('pause stops the turn timer and the bots, and resume carries on with the time left', async ({
  page,
}) => {
  await open(page);
  await page.evaluate((ms) => {
    window.__atom.setTimerMs(ms);
    window.__atom.newMatch({ mapId: 'terraces', seats: ['human', 'greedy'], timer: 15, seed: 4 });
  }, slow(7000));
  await expect(page.getByTestId('countdown')).toBeVisible();
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await expect(page.getByTestId('resume')).toBeFocused();
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(0);
  // Longer than the whole timer: nothing happens while paused.
  await page.waitForTimeout(slow(7500));
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(0);
  // Escape closes the menu and resumes; the rest of the time then runs out.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause-menu')).toBeHidden();
  await expect(page.getByTestId('countdown')).toBeVisible();
  await page.waitForFunction(() => (window.__atom.state()?.turn ?? 0) >= 1, undefined, {
    timeout: slow(9000),
  });
  await expect(page.getByTestId('notice')).toContainText('Time ran out');
  await page.evaluate(() => window.__atom.setTimerMs(null));
  // Escape pauses again; a bot's turn waits too.
  await page.evaluate((ms) => window.__atom.setBotDelay(ms), slow(1500));
  await page.waitForFunction(() => window.__atom.state()?.current === 1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  const turn = await page.evaluate(() => window.__atom.state()?.turn);
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(turn);
  await page.getByTestId('resume').click();
  await page.waitForFunction((t) => (window.__atom.state()?.turn ?? 0) > (t ?? 0), turn);
});

test('two humans on one device get a hand-over cue; a bot turn gives none', async ({
  page,
}, info) => {
  const touch = info.project.name === 'tablet';
  await open(page);
  await page.evaluate(() =>
    window.__atom.newMatch({ mapId: 'citadel', seats: ['human', 'human', 'greedy'], seed: 2 }),
  );
  await page.evaluate(() => {
    window.__atom.setSpeed(4);
    // Long enough that the bot cannot play before its turn is read, even on a slow machine.
    window.__atom.setBotDelay(3_600_000);
  });
  const handover = page.getByTestId('handover');
  await expect(handover).toBeHidden();
  await placeByPointer(page, await cellAt(page, 0, 3), touch);
  await expect(handover).toBeVisible();
  await expect(handover).toHaveAttribute('data-player', '1');
  await expect(handover).toContainText('Player 2');
  await expect(handover).toBeHidden({ timeout: slow(4000) });
  // Player 2 hands over to the bot: no cue.
  await placeByPointer(page, await cellAt(page, 7, 3), touch);
  await expect(page.getByTestId('turn')).toContainText('Player 3');
  await expect(handover).toBeHidden();
});

test('the lesson teaches every rule on a tiny island, by playing it', async ({ page }, info) => {
  test.setTimeout(slow(180_000));
  const touch = info.project.name === 'tablet';
  await open(page);
  await page.getByTestId('how-to-play').click();
  const lesson = page.getByTestId('lesson');
  await expect(lesson).toBeVisible();
  await page.evaluate(() => window.__atom.setSpeed(6));
  for (const [i, step] of LESSON.entries()) {
    await expect(lesson).toHaveAttribute('data-step', step.id);
    await expect(page.getByTestId('lesson-next')).toBeDisabled();
    const before = await page.evaluate(() => window.__atom.state());
    if (!before) throw new Error('no lesson position');
    // A cell the step does not ask for is refused.
    if (step.cells) {
      const other = before.owner.findIndex(
        (o, c) => o === -1 && before.alive[c] && !step.cells?.includes(c),
      );
      if (other >= 0) {
        await placeByPointer(page, other, touch);
        expect((await page.evaluate(() => window.__atom.state()))?.turn).toBe(before.turn);
      }
    }
    const cell = step.cells?.[0] ?? before.owner.findIndex((o, c) => o === -1 && before.alive[c]);
    await placeByPointer(page, cell, touch);
    if (step.id === 'spell') {
      await expect(page.getByTestId('lesson-text')).toContainText('choose a blue cell');
      const s = await page.evaluate(() => window.__atom.state());
      const target = s?.owner.indexOf(1) ?? -1;
      await placeByPointer(page, target, touch);
    }
    await expect(lesson).toHaveAttribute('data-done', 'true');
    await expect(page.getByTestId('lesson-text')).toContainText('Well done');
    if (i === LESSON.length - 1) {
      expect((await page.evaluate(() => window.__atom.state()))?.winner).toBe(0);
      await expect(page.getByTestId('lesson-next')).toHaveText('Finish');
    }
    await page.getByTestId('lesson-next').click();
  }
  await expect(page.getByTestId('title-screen')).toBeVisible();
});

test('the game is played with the keyboard alone, with focus always visible', async ({ page }) => {
  await open(page);
  // Title: Tab reaches the menu, Enter opens the setup.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('new-match')).toBeFocused();
  const ring = await page
    .getByTestId('new-match')
    .evaluate((el) => getComputedStyle(el).outlineStyle !== 'none');
  expect(ring).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('setup')).toBeVisible();
  // Back, mode: arrow keys move the choice inside a group.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('back')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('mode-classic')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('mode-points')).toHaveAttribute('aria-checked', 'true');
  // Players: 2, then seat 1 human and seat 2 human.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('players-2')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('seat-0-human')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('seat-1-bot')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('seat-1-human')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('start').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('turn')).toBeVisible();
  await page.evaluate(() => window.__atom.idle());
  // The board takes the focus; the arrow keys move a cursor over the cells, Enter places.
  const board = page.getByTestId('board');
  await board.focus();
  const first = (await page.evaluate(() => window.__atom.pointerMarks()))?.cursor ?? -1;
  expect(first).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('ArrowRight');
  const second = (await page.evaluate(() => window.__atom.pointerMarks()))?.cursor ?? -1;
  expect(second).toBeGreaterThanOrEqual(0);
  expect(second).not.toBe(first);
  await page.keyboard.press('ArrowDown');
  const third = (await page.evaluate(() => window.__atom.pointerMarks()))?.cursor ?? -1;
  expect(third).toBeGreaterThanOrEqual(0);
  expect(third).not.toBe(second);
  await page.keyboard.press('Enter');
  await page.evaluate(() => window.__atom.idle());
  const s = await page.evaluate(() => window.__atom.state());
  expect(s?.turn).toBe(1);
  expect(s?.owner[third]).toBe(0);
  // Escape pauses; Tab moves through the menu; Escape resumes.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await expect(page.getByTestId('resume')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('restart')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause-menu')).toBeHidden();
});

test('the camera moves from the slow turn behind the menus to the match view', async ({ page }) => {
  await open(page);
  const menu = await page.evaluate(() => window.__atom.camera());
  expect(menu?.zoom).toBeLessThan(0.95);
  // The title island turns slowly on its own.
  await page.waitForTimeout(600);
  const turned = await page.evaluate(() => window.__atom.camera());
  expect(turned?.yaw).not.toBeCloseTo(menu?.yaw ?? 0, 3);
  await hotSeat(page, 'citadel', 2);
  const match = await page.evaluate(() => window.__atom.camera());
  expect(match?.zoom).toBeCloseTo(1, 3);
  expect(match?.pitch).toBeCloseTo(1, 3);
  // Back to the menu: the view eases out again.
  await page.getByTestId('pause').click();
  await page.getByTestId('quit').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect
    .poll(async () => (await page.evaluate(() => window.__atom.camera()))?.zoom ?? 1)
    .toBeLessThan(0.95);
});

test('the music streams one track, and only from the first gesture; the sound button sets music and effects', async ({
  page,
}) => {
  const tracks: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    // The dev server's `?import` modules only hold a track's URL: they are not the track.
    if (url.searchParams.has('import')) return;
    if (/\.(mp3|m4a)$/i.test(decodeURIComponent(url.pathname))) tracks.push(r.url());
  });
  await open(page);
  await page.waitForTimeout(800);
  // Nothing is downloaded when the page opens.
  expect(tracks).toEqual([]);
  expect((await page.evaluate(() => window.__atom.music())).track).toBeNull();
  // A gesture anywhere: a tap on the sky.
  await page.getByTestId('board').click({ position: { x: 12, y: 12 } });
  await expect
    .poll(async () => (await page.evaluate(() => window.__atom.music())).playing)
    .toBe(true);
  const state = await page.evaluate(() => window.__atom.music());
  // One track, at half volume.
  expect(state.requested).toHaveLength(1);
  await expect.poll(() => new Set(tracks.map((t) => new URL(t).pathname)).size).toBe(1);
  expect(state.paused).toBe(false);
  expect(state.level).toBeCloseTo(0.25, 3);
  // The sound button: music and effects each have their own volume.
  await page.getByTestId('sound-button').click();
  await expect(page.getByTestId('sound-panel')).toBeVisible();
  const musicVolume = page.getByTestId('quick-music-volume');
  await expect(musicVolume).toHaveAttribute('aria-valuenow', '50');
  await musicVolume.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(musicVolume).toHaveAttribute('aria-valuenow', '45');
  await expect(page.getByTestId('quick-volume')).toHaveAttribute('aria-valuenow', '70');
  expect((await page.evaluate(() => window.__atom.music())).level).toBeCloseTo(0.45 * 0.45, 3);
  // The panel names the track, skips to the next one and pauses the music.
  const title = page.getByTestId('quick-music-title');
  await expect(title).toHaveText(`Now playing: ${state.title}`);
  await page.getByTestId('quick-music-next').click();
  const skipped = await page.evaluate(() => window.__atom.music());
  expect(skipped.requested).toHaveLength(2);
  expect(skipped.title).not.toBe(state.title);
  await expect(title).toHaveText(`Now playing: ${skipped.title}`);
  await expect
    .poll(async () => (await page.evaluate(() => window.__atom.music())).playing)
    .toBe(true);
  await page.getByTestId('quick-music-pause').click();
  await expect(page.getByTestId('quick-music-pause')).toHaveAttribute(
    'aria-label',
    'Play the music',
  );
  await expect
    .poll(async () => (await page.evaluate(() => window.__atom.music())).playing)
    .toBe(false);
  await page.getByTestId('quick-music-pause').click();
  await expect
    .poll(async () => (await page.evaluate(() => window.__atom.music())).playing)
    .toBe(true);
  // Sound off silences the music too, and stops it.
  await page.getByTestId('quick-sound-on').click();
  await expect(musicVolume).toBeDisabled();
  await expect(page.getByTestId('quick-music-next')).toBeDisabled();
  await expect
    .poll(async () => (await page.evaluate(() => window.__atom.music())).playing)
    .toBe(false);
  expect((await page.evaluate(() => window.__atom.music())).level).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sound-panel')).toBeHidden();
});

test('the title reel moves from island to island through scene changes, and stops when the menu is left', async ({
  page,
}) => {
  await open(page);
  // The reel's own changes are held, so on a slow machine none starts while the test
  // steps one: the reel would then still be changing when the test looks.
  await page.evaluate(() => window.__atom.setTitleReel(false));
  const first = await page.evaluate(() => window.__atom.titleReel());
  expect(first.scene).toBe(0);
  await page.evaluate(() => window.__atom.nextTitleScene());
  const second = await page.evaluate(() => window.__atom.titleReel());
  expect(second.scene).toBe(1);
  expect(second.island).not.toBe(first.island);
  expect(second.changing).toBe(false);
  // Leaving the menu during a change: the change clears off the next screen, and the next
  // island of the reel never replaces the island of the setup (the reel's first one).
  await page.evaluate(() => void window.__atom.nextTitleScene());
  await toSetup(page);
  await expect
    .poll(async () => (await page.evaluate(() => window.__atom.titleReel())).changing)
    .toBe(false);
  const after = await page.evaluate(() => window.__atom.titleReel());
  expect(after.scene).toBe(1);
  expect(after.island).toBe(first.island);
  await expect(page.getByTestId('setup')).toBeVisible();
});

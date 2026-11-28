import { expect, test } from '@playwright/test';
import { curatedIslands } from '../../src/maps/index.ts';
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
import { quickBotMatchSeed, scriptedMatch } from './scripted.ts';

test('a scripted hot-seat match is played to victory through the interface', async ({
  page,
}, info) => {
  const touch = info.project.name === 'tablet';
  const { moves, winner } = scriptedMatch('flat', 2, 3);
  await open(page);
  await hotSeat(page, 'flat', 2);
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
  await expect(page.getByTestId('win-reason')).toHaveAttribute('data-reason', 'last');
  await expect(page.getByTestId(`seat-${1 - winner}`)).toHaveAttribute('data-out', 'true');
  await expect(page.getByTestId(`summary-row-${1 - winner}`)).toContainText('Out on turn');

  // Play again starts a fresh match on the same map.
  await page.getByTestId('play-again').click();
  await expect(victory).toBeHidden();
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(0);
});

// A whole match against a bot through the real interface, from the setup panel to the victory,
// on one island (mouse on desktop, touch on tablet). The interface path is the same on every
// island, so the others get a short start-and-play test below, and the unit tests play whole
// bot matches on every curated island without a browser (src/bots/bots.test.ts).
const island = curatedIslands.find((m) => m.id === 'lattice') as (typeof curatedIslands)[number];

test('a match against a bot is played from setup to victory', async ({ page }, info) => {
  const touch = info.project.name === 'tablet';
  const { seed } = quickBotMatchSeed(island.id);
  await open(page);
  await toSetup(page);
  await page.getByTestId('players-2').click();
  await page.getByTestId('seat-0-human').click();
  await page.getByTestId('seat-1-random').click();
  await chooseIsland(page, island.id);
  await page.getByTestId('spells-normal').click();
  await page.evaluate((seed) => {
    window.__atom.setNextSeed(seed);
    window.__atom.setSpeed(20);
    window.__atom.setBotDelay(0);
  }, seed);
  await page.getByTestId('start').click();
  await expect(page.getByTestId('seat-1')).toHaveAttribute('data-bot', 'true');
  const humanMoves = await playToVictory(page, touch);
  await expect(page.getByTestId('victory')).toBeVisible();
  const end = await page.evaluate(() => window.__atom.state());
  expect(humanMoves).toBeGreaterThan(5);
  // The bot played every other turn (a Skip can give a player two turns in a row).
  expect((end?.turn ?? 0) - humanMoves).toBeGreaterThan(5);
});

test('every curated island starts from the setup and takes moves by pointer @desktop', async ({
  page,
}) => {
  // Five islands, each from the title screen through the map browser.
  test.setTimeout(slow(300_000));
  for (const other of curatedIslands) {
    if (other.id === island.id) continue;
    await test.step(other.name, async () => {
      await open(page);
      await toSetup(page);
      await page.getByTestId('players-2').click();
      await page.getByTestId('seat-0-human').click();
      await page.getByTestId('seat-1-random').click();
      await chooseIsland(page, other.id);
      await page.evaluate(() => {
        window.__atom.setNextSeed(1);
        window.__atom.setSpeed(20);
        window.__atom.setBotDelay(0);
      });
      await page.getByTestId('start').click();
      await expect(page.getByTestId('turn')).toBeVisible();
      expect(await page.evaluate(() => window.__atom.state()?.mapId)).toBe(other.id);
      // Three human moves, each answered by the bot.
      for (let move = 0; move < 3; move++) {
        await page.waitForFunction(() => {
          const s = window.__atom.state();
          return !!s && s.current === 0 && !window.__atom.busy();
        });
        const before = await page.evaluate(() => window.__atom.state()?.turn ?? 0);
        const cell = await page.evaluate(() => window.__atom.suggest());
        await placeByPointer(page, cell, false);
        const after = await page.evaluate(() => window.__atom.state()?.turn ?? 0);
        expect(after, `move on cell ${cell} was not accepted`).toBeGreaterThan(before);
      }
    });
  }
});

test('a spell is claimed by placing on it and aimed by choosing a cell', async ({ page }, info) => {
  const touch = info.project.name === 'tablet';
  await open(page);
  await hotSeat(page, 'citadel', 2);
  await page.evaluate(() => window.__atom.setSpeed(8));
  const [own, enemy, spellCell, target] = await Promise.all([
    cellAt(page, 1, 1),
    cellAt(page, 6, 6),
    cellAt(page, 2, 1),
    cellAt(page, 5, 6),
  ]);
  await page.evaluate(
    ({ own, enemy, spellCell, target }) =>
      window.__atom.loadPosition('citadel', {
        playerCount: 2,
        cells: [
          { cell: own, owner: 0, count: 1 },
          { cell: enemy, owner: 1, count: 1 },
          { cell: target, owner: 1, count: 2 },
        ],
        spells: [{ cell: spellCell, spell: 'pulverize' }],
        rules: {
          threshold: 'over',
          spellInterval: 0,
          spellLifetime: 0,
          maxSpells: 3,
          skipWithTwo: true,
          spellRamp: 0,
          mode: 'classic',
        },
      }),
    { own, enemy, spellCell, target },
  );
  expect((await page.evaluate(() => window.__atom.shown()))[spellCell]?.spell).toBe('pulverize');
  await placeByPointer(page, spellCell, touch);
  await expect(page.getByTestId('aim')).toHaveText('Aim Pulverize');
  // Aiming is a mode of its own: a frame round the view and a muted world.
  await expect(page.getByTestId('aim-frame')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__atom.look()?.saturation ?? 1))
    .toBeLessThan(0.6);
  expect(await page.evaluate(() => window.__atom.state()?.pending)).toBe('pulverize');
  // The spell, large, and its magic over the world.
  await expect(page.getByTestId('spell-medallion')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__atom.look()?.magic ?? 0))
    .toBeGreaterThan(0.9);
  // The turn is still player 1's until the target is chosen.
  expect(await page.evaluate(() => window.__atom.state()?.current)).toBe(0);
  if (!touch) {
    // Pointing at a target previews the spell's effect there.
    const point = await page.evaluate((c) => window.__atom.cellScreenPoint(c), target);
    if (!point) throw new Error('target off screen');
    await page.mouse.move(point.x, point.y);
    await expect.poll(() => page.evaluate(() => window.__atom.look()?.preview)).toBe(target);
    // Its column falls out of the island and comes back, in a loop.
    await expect.poll(() => page.evaluate(() => window.__atom.look()?.sinking)).toBe(target);
    await expect
      .poll(() => page.evaluate(() => window.__atom.look()?.drop ?? 0))
      .toBeGreaterThan(1);
    // Pointing away puts it back.
    const size = page.viewportSize();
    await page.mouse.move((size?.width ?? 1000) - 2, (size?.height ?? 800) / 2);
    await expect.poll(() => page.evaluate(() => window.__atom.look()?.sinking)).toBe(-1);
    expect(await page.evaluate(() => window.__atom.look()?.drop)).toBe(0);
  }
  await placeByPointer(page, target, touch);
  const s = await page.evaluate(() => window.__atom.state());
  expect(s?.alive[target]).toBe(false);
  expect(s?.pending).toBeNull();
  expect(s?.current).toBe(1);
  await expect(page.getByTestId('aim-frame')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__atom.look()?.saturation)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__atom.look()?.magic)).toBe(0);
  expect(await page.evaluate(() => window.__atom.look()?.preview)).toBe(-1);
  // The cell beside it lost an outlet.
  expect(s?.capacity[enemy]).toBe(1);
  expect((await page.evaluate(() => window.__atom.shown()))[spellCell]?.spell).toBeNull();
});

test('the scores of every player over the turns open from the players bar', async ({
  page,
}, info) => {
  const touch = info.project.name === 'tablet';
  await open(page);
  await page.evaluate(async () => {
    const a = window.__atom;
    a.setSpeed(0);
    a.newMatch({ mapId: 'terraces', seats: ['human', 'greedy', 'human'], mode: 'points', seed: 6 });
    for (let i = 0; i < 40; i++) await a.force(a.suggest());
    await a.idle();
  });
  const chart = page.getByTestId('scores');
  await expect(chart).toBeHidden();
  if (touch) {
    // A tap on the bar keeps it open; a tap elsewhere closes it.
    await page.getByTestId('seat-1').tap();
    await expect(chart).toBeVisible();
    await page.getByTestId('pause').tap();
    await expect(chart).toBeHidden();
    await page.getByTestId('resume').tap();
  } else {
    // Pointing at a player shows it; moving away hides it.
    await page.getByTestId('seat-1').hover();
    await expect(chart).toBeVisible();
    await page.mouse.move(700, 600);
    await expect(chart).toBeHidden();
  }
  // The button beside pause keeps it open, for every pointer and the keyboard.
  await page.getByTestId('scores-toggle').click();
  await expect(chart).toBeVisible();
  await expect(page.getByTestId('scores-toggle')).toHaveAttribute('aria-pressed', 'true');
  const captured = await page.evaluate(() => window.__atom.state()?.captured ?? []);
  for (const [p, n] of captured.entries())
    await expect(chart.getByTestId(`chart-line-${p}`)).toHaveAttribute('data-final', String(n));
  await page.getByTestId('scores-toggle').click();
  await expect(chart).toBeHidden();
});

test('the turn timer plays a random pawn when it runs out', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    window.__atom.setTimerMs(1200);
    window.__atom.newMatch({ mapId: 'terraces', players: 2, timer: 15, seed: 4 });
  });
  await expect(page.getByTestId('countdown')).toBeVisible();
  await page.waitForFunction(() => window.__atom.state()?.turn === 1, undefined, {
    timeout: slow(10_000),
  });
  await expect(page.getByTestId('notice')).toContainText('Time ran out');
  const s = await page.evaluate(() => window.__atom.state());
  expect(s?.owner.filter((o) => o === 0)).toHaveLength(1);
  await page.evaluate(() => window.__atom.setTimerMs(null));
});

test('the setup offers random islands and keeps the island fit for the players', async ({
  page,
}) => {
  await open(page);
  await toSetup(page);
  await page.getByTestId('change-island').click();
  await page.getByTestId('map-random').click();
  const first = await page.getByTestId('random-name').textContent();
  await page.getByTestId('new-island').click();
  await expect(page.getByTestId('random-name')).not.toHaveText(first ?? '');
  // The island on show behind the browser follows the choice.
  await page.getByTestId('map-archipelago').click();
  await expect.poll(() => page.evaluate(() => window.__atom.state())).toBeNull();
  // Six players: the islands made for four give way.
  await page.getByTestId('map-citadel').click();
  await page.getByTestId('use-island').click();
  await page.getByTestId('players-6').click();
  await expect(page.getByTestId('island-name')).toHaveText('Terraces');
  await page.getByTestId('change-island').click();
  await expect(page.getByTestId('map-citadel')).toBeDisabled();
  await expect(page.getByTestId('map-terraces')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('map-random').click();
  await page.getByTestId('use-island').click();
  await page.getByTestId('spells-frequent').click();
  await page.getByTestId('start').click();
  const s = await page.evaluate(() => window.__atom.state());
  expect(s?.playerCount).toBe(6);
  expect(s?.mapId).toMatch(/^random-6-/);
  expect(s?.rules).toMatchObject({ spellInterval: 4, spellLifetime: 18, spellRamp: 60 });
});

test('the browser builds a regular island of the shape, size and relief set', async ({ page }) => {
  await open(page);
  await toSetup(page);
  await page.getByTestId('change-island').click();
  await expect(page.getByTestId('regular-editor')).toHaveCount(0);
  await page.getByTestId('map-regular').click();
  await expect(page.getByTestId('regular-editor')).toBeVisible();
  await expect(page.getByTestId('regular-name')).toHaveText('Rectangle 8 × 6');
  // A large pyramid warns that classic matches can stall.
  await expect(page.getByTestId('stall-risk')).toHaveCount(0);
  await page.getByTestId('relief-pyramid').click();
  await page.getByTestId('regular-width').focus();
  await page.keyboard.press('End');
  await page.getByTestId('regular-depth').focus();
  await page.keyboard.press('End');
  await expect(page.getByTestId('regular-name')).toHaveText('Square 14 × 14');
  await expect(page.getByTestId('stall-risk')).toBeVisible();
  await page.getByTestId('relief-flat').click();
  await expect(page.getByTestId('stall-risk')).toHaveCount(0);
  // Width to 9, depth to 4, by keyboard on the sliders.
  await page.getByTestId('regular-width').focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await page.getByTestId('regular-depth').focus();
  await page.keyboard.press('Home');
  await expect(page.getByTestId('regular-name')).toHaveText('Rectangle 9 × 4');
  // A ring: its walls get a slider; a ring this thin has no middle to rise to.
  await page.getByTestId('shape-ring').click();
  await expect(page.getByTestId('regular-thickness')).toBeVisible();
  await expect(page.getByTestId('relief-pyramid')).toBeDisabled();
  await page.getByTestId('regular-depth').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('regular-thickness-value')).toHaveText('2');
  await page.getByTestId('relief-pyramid').click();
  await expect(page.getByTestId('regular-levels')).toBeVisible();
  await expect(page.getByTestId('regular-name')).toHaveText('Ring 9 × 8');
  // The island on show behind the browser follows the choice.
  await expect
    .poll(() => page.evaluate(() => window.__atom.titleReel().island))
    .toBe('regular-ring-9x8-t2-pyramid2');
  await page.getByTestId('use-island').click();
  await expect(page.getByTestId('island-name')).toHaveText('Ring 9 × 8');
  await page.getByTestId('players-6').click();
  await expect(page.getByTestId('island-name')).toHaveText('Ring 9 × 8');
  await page.getByTestId('start').click();
  const s = await page.evaluate(() => window.__atom.state());
  expect(s?.playerCount).toBe(6);
  expect(s?.mapId).toBe('regular-ring-9x8-t2-pyramid2');
  expect(new Set(s?.height)).toEqual(new Set([0, 1]));
});

test('an opponent cell cannot be chosen and the turn passes in order', async ({ page }, info) => {
  const touch = info.project.name === 'tablet';
  await open(page);
  await hotSeat(page, 'two-levels', 3);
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
  await open(page);
  await hotSeat(page, 'basin-ridge', 2);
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

test('the pause menu restarts, and the main menu leaves a match that cannot be played', async ({
  page,
}) => {
  await open(page);
  await toSetup(page);
  await page.getByTestId('players-4').click();
  for (const seat of [0, 1, 2, 3]) await page.getByTestId(`seat-${seat}-human`).click();
  await chooseIsland(page, 'terraces');
  await page.getByTestId('start').click();
  await page.evaluate(() => window.__atom.setSpeed(0));
  await page.evaluate(() => window.__atom.play(0));
  await page.getByTestId('pause').click();
  await page.getByTestId('restart').click();
  await expect(page.getByTestId('pause-menu')).toBeHidden();
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(0);
  await expect(page.getByTestId('seat-3')).toBeVisible();
  await page.evaluate(() => window.__atom.play(5));
  await page.getByTestId('pause').click();
  await page.getByTestId('quit').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('continue')).toBeVisible();
  await page.getByTestId('new-match').click();
  await expect(page.getByTestId('start')).toBeVisible();
  // The old match is not on show: tapping the board behind the setup panel does nothing.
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

test('touch: one finger rotates, two fingers zoom, neither places a pawn @touch', async ({
  page,
}) => {
  await open(page);
  await hotSeat(page, 'two-levels', 2);
  const before = await page.evaluate(() => window.__atom.camera());
  const p = await page.evaluate(() => window.__atom.cellScreenPoint(15));
  if (!p || !before) throw new Error('No board');
  // Pointer Events as a touch screen sends them.
  const send = (moves: [string, number, number, number][]) =>
    page.evaluate((moves) => {
      const canvas = document.querySelector('canvas') as HTMLCanvasElement;
      for (const [type, id, x, y] of moves)
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: id,
            pointerType: 'touch',
            clientX: x,
            clientY: y,
            bubbles: true,
            isPrimary: id === 1,
          }),
        );
    }, moves);
  const rotate: [string, number, number, number][] = [['pointerdown', 1, p.x, p.y]];
  for (let i = 1; i <= 10; i++) rotate.push(['pointermove', 1, p.x + i * 12, p.y + i * 3]);
  rotate.push(['pointerup', 1, p.x + 120, p.y + 30]);
  await send(rotate);
  const rotated = await page.evaluate(() => window.__atom.camera());
  expect(rotated?.yaw).not.toBeCloseTo(before.yaw, 2);
  const pinch: [string, number, number, number][] = [
    ['pointerdown', 1, p.x - 40, p.y],
    ['pointerdown', 2, p.x + 40, p.y],
  ];
  for (let i = 1; i <= 10; i++) {
    pinch.push(['pointermove', 1, p.x - 40 - i * 8, p.y]);
    pinch.push(['pointermove', 2, p.x + 40 + i * 8, p.y]);
  }
  pinch.push(['pointerup', 1, p.x - 120, p.y], ['pointerup', 2, p.x + 120, p.y]);
  await send(pinch);
  const zoomed = await page.evaluate(() => window.__atom.camera());
  expect(zoomed?.zoom ?? 0).toBeGreaterThan((rotated?.zoom ?? 1) * 1.5);
  expect(await page.evaluate(() => window.__atom.state()?.turn)).toBe(0);
});

test('an endless chain in the basin is cut and the player is told', async ({ page }) => {
  await open(page);
  await hotSeat(page, 'basin-ridge', 2);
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
  const cell = await cellAt(page, 6, 2);
  await page.evaluate((c) => window.__atom.play(c), cell);
  await page.evaluate(() => window.__atom.idle());
  await expect(page.getByTestId('notice')).toContainText('Endless chain stopped');
  const s = await page.evaluate(() => window.__atom.state());
  expect(s?.winner).toBe(-1);
  expect(s?.current).toBe(1);
});

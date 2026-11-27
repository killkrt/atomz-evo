/**
 * Energy and chain reactions (M4): what the board shows after every animation
 * matches the engine exactly, moves are heard, fast-forward shortens a chain,
 * the settings work and are kept, and every player has a symbol of their own.
 */

import { expect, type Page, test } from '@playwright/test';
import { open, slow } from './helpers.ts';
import { longChain, scriptedMatch } from './scripted.ts';

/** Compares what the board shows with the engine state; returns the differences found. */
async function mismatches(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const s = window.__atom.state();
    const shown = window.__atom.shown();
    if (!s) return ['no match'];
    const out: string[] = [];
    s.alive.forEach((alive, c) => {
      const v = shown[c];
      if (!v) {
        out.push(`cell ${c}: not shown`);
        return;
      }
      const want = {
        alive,
        count: alive ? s.count[c] : 0,
        owner: alive && (s.count[c] as number) > 0 ? s.owner[c] : -1,
        spell: alive ? s.spell[c] : null,
        outlets: alive ? s.capacity[c] : 0,
        full:
          alive &&
          s.winner < 0 &&
          (s.owner[c] as number) >= 0 &&
          (s.capacity[c] as number) > 0 &&
          (s.count[c] as number) >= (s.limit[c] as number),
      };
      const got = {
        alive: v.alive,
        count: v.alive ? v.count : 0,
        owner: v.alive ? v.owner : -1,
        spell: v.alive ? v.spell : null,
        outlets: v.alive ? v.outlets : 0,
        full: v.alive && v.full,
      };
      if (JSON.stringify(want) !== JSON.stringify(got)) {
        out.push(`cell ${c}: engine ${JSON.stringify(want)}, board ${JSON.stringify(got)}`);
      }
    });
    return out;
  });
}

test('what the board shows after every animation matches the engine state @desktop', async ({
  page,
}) => {
  test.setTimeout(slow(240_000));
  await open(page);
  // Spells often, three players: bursts, captures, cuts, every spell and Pulverize come up.
  await page.evaluate(() => {
    window.__atom.setBotDelay(0);
    window.__atom.newMatch({ mapId: 'lattice', players: 3, spells: 'frequent', seed: 5 });
  });
  await page.evaluate(() => window.__atom.idle());
  const seen = new Set<string>();
  for (let move = 0; move < 70; move++) {
    const state = await page.evaluate(() => window.__atom.state());
    if (!state || state.winner >= 0) break;
    // Animated at a quick speed; now and then fast-forwarded, or with reduced motion, or instant.
    const mode =
      move % 7 === 3
        ? 'fast-forward'
        : move % 5 === 2
          ? 'reduced'
          : move % 9 === 4
            ? 'instant'
            : 'animated';
    await page.evaluate(async (mode) => {
      const atom = window.__atom;
      atom.setSpeed(mode === 'instant' ? 0 : 8);
      atom.setReducedMotion(mode === 'reduced');
      const done = atom.force(atom.suggest());
      if (mode === 'fast-forward') atom.fastForward();
      await done;
      await atom.idle();
    }, mode);
    for (const e of (await page.evaluate(() => window.__atom.lastEvents())) as { type: string }[]) {
      seen.add(e.type);
    }
    const diff = await mismatches(page);
    expect(diff, `after move ${move} (${mode})`).toEqual([]);
  }
  // The run went through bursts, captures and spells, not only quiet placements.
  for (const type of ['burst', 'captured', 'spellActivated']) expect([...seen]).toContain(type);
});

test('moves are heard: a placement, a burst and a capture each play their sound @desktop', async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    window.__atom.newMatch({ mapId: 'flat', players: 2, seed: 1 });
    const s = window.__atom.state();
    if (!s) throw new Error('no match');
    const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
    window.__atom.loadPosition('flat', {
      playerCount: 2,
      cells: [
        { cell: at(0, 0), owner: 0, count: 2 },
        { cell: at(1, 0), owner: 1, count: 1 },
        { cell: at(5, 5), owner: 1, count: 1 },
      ],
    });
  });
  const before = await page.evaluate(() => window.__atom.sounds().length);
  await page.evaluate(async () => {
    const s = window.__atom.state();
    if (!s) throw new Error('no match');
    window.__atom.setSpeed(4);
    await window.__atom.play(s.x.findIndex((cx, i) => cx === 0 && s.z[i] === 0));
    await window.__atom.idle();
  });
  const played = (await page.evaluate(() => window.__atom.sounds())).slice(before);
  expect(played).toContain('place');
  expect(played).toContain('burst');
  expect(played).toContain('capture');
});

test('fast-forward appears during a chain reaction and shortens it @desktop', async ({ page }) => {
  test.setTimeout(slow(180_000));
  const chain = longChain('flat', 3, 9);
  // Timed against the length of the chain: at the tier a player gets, as the drawing costs.
  await open(page, 'auto');
  const timeChain = async (fastForward: boolean): Promise<number> => {
    await page.evaluate(async (moves) => {
      window.__atom.setSpeed(0);
      window.__atom.newMatch({ mapId: 'flat', players: 3, seed: 1 });
      for (const m of moves) await window.__atom.play(m);
      await window.__atom.idle();
      window.__atom.setSpeed(1);
    }, chain.moves);
    const point = await page.evaluate((c) => window.__atom.cellScreenPoint(c), chain.cell);
    if (!point) throw new Error('chain cell off screen');
    const start = Date.now();
    await page.mouse.click(point.x, point.y);
    const button = page.getByTestId('fast-forward');
    await expect(button).toBeVisible();
    if (!fastForward) {
      // A long chain charges the scene: richer colour and a shake, gone once it ends.
      await expect
        .poll(() => page.evaluate(() => window.__atom.look()?.heat ?? 0), { timeout: slow(10_000) })
        .toBeGreaterThan(0.3);
      expect(await page.evaluate(() => window.__atom.look()?.saturation ?? 1)).toBeGreaterThan(1);
    }
    if (fastForward) await button.click();
    await page.evaluate(() => window.__atom.idle());
    const ms = Date.now() - start;
    await expect(button).toBeHidden();
    expect(await mismatches(page)).toEqual([]);
    await expect.poll(() => page.evaluate(() => window.__atom.look()?.heat)).toBe(0);
    expect(await page.evaluate(() => window.__atom.look()?.saturation)).toBe(1);
    return ms;
  };
  const normal = await timeChain(false);
  const quick = await timeChain(true);
  console.log(`chain of ${chain.waves} waves: ${normal} ms, fast-forwarded ${quick} ms`);
  expect(quick).toBeLessThan(normal * 0.7);
});

test('settings change animation, motion and sound, and are kept after a reload', async ({
  page,
}) => {
  await open(page);
  await page.getByTestId('open-settings').click();
  const panel = page.getByTestId('settings-panel');
  await expect(panel).toBeVisible();
  await page.getByTestId('speed-fast').click();
  const reduced = page.getByTestId('reduced-motion');
  const startReduced = (await reduced.getAttribute('aria-checked')) === 'true';
  await reduced.click();
  await expect(reduced).toHaveAttribute('aria-checked', String(!startReduced));
  await page.getByTestId('sound-on').click();
  await expect(page.getByTestId('sound-on')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('volume')).toBeDisabled();
  // Settings are written to IndexedDB as they change.
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForFunction(() => window.__atom !== undefined);
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('speed-fast')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('reduced-motion')).toHaveAttribute(
    'aria-checked',
    String(!startReduced),
  );
  await expect(page.getByTestId('sound-on')).toHaveAttribute('aria-checked', 'false');
  // Escape closes the panel.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-panel')).toBeHidden();
});

test('each of six players has a symbol of their own in the HUD', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.__atom.newMatch({ mapId: 'flat', players: 6, seed: 1 }));
  const symbols: string[] = [];
  for (let p = 0; p < 6; p++) {
    const symbol = await page
      .getByTestId(`seat-${p}`)
      .locator('svg[data-symbol]')
      .getAttribute('data-symbol');
    symbols.push(symbol ?? '');
  }
  expect(new Set(symbols).size).toBe(6);
  expect(symbols).not.toContain('');
});

test('a big stack shows its number, and the board matches the engine after a victory @desktop', async ({
  page,
}) => {
  test.setTimeout(slow(180_000));
  await open(page);
  // A cell left without outlets holds nine pawns: five orbs and the number.
  await page.evaluate(() => {
    window.__atom.newMatch({ mapId: 'flat', players: 2, seed: 1 });
    const s = window.__atom.state();
    if (!s) throw new Error('no match');
    const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
    window.__atom.loadPosition('flat', {
      playerCount: 2,
      cells: [
        { cell: at(4, 4), owner: 1, count: 9 },
        { cell: at(0, 0), owner: 0, count: 1 },
      ],
      removed: [at(4, 3), at(3, 4), at(5, 4), at(4, 5)],
    });
  });
  await page.evaluate(() => window.__atom.idle());
  const big = await page.evaluate(() => {
    const s = window.__atom.state();
    const c = s ? s.x.findIndex((cx, i) => cx === 4 && s.z[i] === 4) : -1;
    return window.__atom.shown()[c];
  });
  expect(big).toMatchObject({ count: 9, orbs: 5, owner: 1 });
  expect(await mismatches(page)).toEqual([]);
  // A scripted match played to its end, animated: the final board matches the engine.
  const { moves } = scriptedMatch('flat', 2, 3);
  await page.evaluate(async (moves) => {
    const atom = window.__atom;
    atom.setSpeed(0);
    atom.newMatch({ mapId: 'flat', players: 2, seed: 1 });
    for (const m of moves.slice(0, -1)) await atom.play(m);
    await atom.idle();
    atom.setSpeed(6);
    await atom.play(moves[moves.length - 1] as number);
    await atom.idle();
  }, moves);
  expect((await page.evaluate(() => window.__atom.state()))?.winner).toBeGreaterThanOrEqual(0);
  expect(await mismatches(page)).toEqual([]);
});

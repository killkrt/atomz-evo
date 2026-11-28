/** Shared steps of the end-to-end tests. */

import { expect, type Page } from '@playwright/test';

/** A time limit, longer on the pipeline's slower machine. */
export function slow(ms: number): number {
  return process.env.CI ? ms * 3 : ms;
}

/**
 * Waits until the interface has stopped fading: no finite animation running and every
 * element's opacity unchanged over three reads. On a slow machine a fixed wait ends while
 * text is still fading in.
 */
export async function faded(page: Page): Promise<void> {
  const opacities = () =>
    page.evaluate(() => {
      const running = document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY)
        .some((a) => a.playState === 'running' || a.pending);
      if (running) return null;
      return [...document.querySelectorAll('body *')]
        .map((el) => getComputedStyle(el).opacity)
        .join(',');
    });
  let before: string | null = null;
  let same = 0;
  for (let i = 0; i < 100 && same < 2; i++) {
    await page.waitForTimeout(200);
    const now = await opacities();
    same = now !== null && now === before ? same + 1 : 0;
    before = now;
  }
  expect(same, 'the interface kept fading').toBe(2);
}

/**
 * Opens the game on the title screen, with its font loaded and its panels at rest. The
 * low quality tier draws the scene several times faster in a software-rendered browser:
 * these tests check behaviour, while the look is checked at the top tier in world.spec.ts.
 * A test that times the animations passes `auto`, the tier a player gets.
 */
export async function open(page: Page, quality: 'low' | 'auto' = 'low'): Promise<void> {
  await page.goto(quality === 'low' ? '/?quality=low' : '/');
  await page.waitForFunction(() => window.__atom !== undefined);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await settled(page);
}

/** From the title screen to the match setup, by the interface. */
export async function toSetup(page: Page): Promise<void> {
  await page.getByTestId('new-match').click();
  await expect(page.getByTestId('setup')).toBeVisible();
  await settled(page);
}

/** Waits for the screen transition to end: one screen on show, its panel at rest. */
export async function settled(page: Page): Promise<void> {
  await expect(page.locator('[data-testid$="-screen"]')).toHaveCount(1);
  // Panels slide in; a click while one still moves can land beside its target. Wait until
  // every button stays put over two reads.
  const rects = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('button')]
        .map((b) => {
          const r = b.getBoundingClientRect();
          return `${r.x.toFixed(1)},${r.y.toFixed(1)}`;
        })
        .join(';'),
    );
  let before = await rects();
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    const now = await rects();
    if (now === before) break;
    before = now;
  }
}

/** Chooses an island in the map browser and comes back to the setup. */
export async function chooseIsland(page: Page, mapId: string): Promise<void> {
  await page.getByTestId('change-island').click();
  await expect(page.getByTestId('maps')).toBeVisible();
  await page.getByTestId(`map-${mapId}`).click();
  await page.getByTestId('use-island').click();
  await expect(page.getByTestId('setup')).toBeVisible();
  await settled(page);
}

/** Starts a hot-seat match of human seats through the debug interface. */
export async function hotSeat(page: Page, mapId: string, players: number): Promise<void> {
  await page.evaluate(({ mapId, players }) => window.__atom.newMatch({ mapId, players, seed: 1 }), {
    mapId,
    players,
  });
  await expect(page.getByTestId('turn')).toBeVisible();
  await page.evaluate(() => window.__atom.idle());
}

/** Clicks (or taps) a cell on the canvas, then waits for the animation. */
export async function placeByPointer(page: Page, cell: number, touch: boolean): Promise<void> {
  await page.evaluate(() => window.__atom.idle());
  const point = await page.evaluate((c) => window.__atom.cellScreenPoint(c), cell);
  if (!point) throw new Error(`Cell ${cell} is not on screen`);
  if (touch) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await page.evaluate(() => window.__atom.idle());
}

export const cellAt = (page: Page, x: number, z: number) =>
  page.evaluate(
    ({ x, z }) => {
      const s = window.__atom.state();
      return s ? s.x.findIndex((cx, i) => cx === x && s.z[i] === z) : -1;
    },
    { x, z },
  );

/**
 * Plays the human seat 0 by pointer, following the greedy suggestion, while the
 * bot plays its own turns, until the match is won. Returns the human moves made.
 */
export async function playToVictory(page: Page, touch: boolean, limit = 800): Promise<number> {
  let humanMoves = 0;
  for (let guard = 0; guard < limit; guard++) {
    await page.evaluate(() => window.__atom.idle());
    const s = await page.evaluate(() => window.__atom.state());
    if (!s || s.winner >= 0) break;
    if (s.seats[s.current] !== 'human') {
      await page.waitForFunction((turn) => {
        const t = window.__atom.state();
        return !t || t.turn !== turn || t.winner >= 0 || t.seats[t.current] === 'human';
      }, s.turn);
      continue;
    }
    if (s.pending) await expect(page.getByTestId('aim')).toBeVisible();
    const cell = await page.evaluate(() => window.__atom.suggest());
    await placeByPointer(page, cell, touch);
    humanMoves++;
  }
  return humanMoves;
}

/** Compares what the board shows with the engine state; returns the differences found. */
export async function mismatches(page: Page): Promise<string[]> {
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

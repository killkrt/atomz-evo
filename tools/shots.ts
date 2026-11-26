/**
 * Captures the screenshot set for visual review into `shots/`.
 * Starts its own Vite dev server, drives the game through `window.__atom`.
 */

import { mkdir, rm } from 'node:fs/promises';
import { chromium, type Page } from '@playwright/test';
import { createServer } from 'vite';
import {
  applyMove,
  cloneMatch,
  createMatch,
  legalMoves,
  type MatchEvent,
  nextInt,
} from '../src/engine/index.ts';
import { boardFromMap, findMap, testMaps } from '../src/maps/index.ts';

const OUT = 'shots';

interface Viewport {
  name: string;
  width: number;
  height: number;
  touch: boolean;
}

const desktop: Viewport = { name: 'desktop', width: 1440, height: 900, touch: false };
const tabletPortrait: Viewport = { name: 'tablet-portrait', width: 820, height: 1180, touch: true };
const tabletLandscape: Viewport = {
  name: 'tablet-landscape',
  width: 1180,
  height: 820,
  touch: true,
};

/** Seeded moves that keep a match running for `count` turns, preferring moves that do not end it. */
function movesFor(mapId: string, players: number, count: number, seed: number): number[] {
  const map = findMap(mapId);
  if (!map) throw new Error(mapId);
  const board = boardFromMap(map);
  const s = createMatch(board, players, seed);
  const random = { rng: seed * 7919 + 13 };
  const buf = new Int32Array(board.cellCount);
  const moves: number[] = [];
  while (moves.length < count && s.winner < 0) {
    const n = legalMoves(s, buf);
    const cell = buf[nextInt(random, n)] as number;
    applyMove(s, cell, null);
    moves.push(cell);
  }
  return moves;
}

async function setup(page: Page, mapId: string, players: number, moves: number[]): Promise<void> {
  await page.evaluate(
    async ({ mapId, players, moves }) => {
      const atom = window.__atom;
      atom.setSpeed(0);
      atom.newMatch({ mapId, players, seed: 1 });
      for (const m of moves) await atom.play(m);
      await atom.idle();
      atom.setSpeed(1);
    },
    { mapId, players, moves },
  );
  await settle(page);
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))),
  );
  await page.waitForTimeout(250);
}

async function shoot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`  ${name}.png`);
}

async function main(): Promise<void> {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  const server = await createServer({
    server: { port: 5174, strictPort: false },
    logLevel: 'error',
  });
  await server.listen();
  const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5174/';
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    for (const vp of [desktop, tabletPortrait, tabletLandscape]) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => console.error('page error:', e.message));
      await page.goto(url);
      await page.waitForFunction(() => window.__atom !== undefined);
      await settle(page);
      await shoot(page, `${vp.name}-01-setup`);

      const maps = vp === desktop ? testMaps : testMaps.slice(1, 3);
      for (const map of maps) {
        await setup(page, map.id, 2, []);
        if (vp === desktop) await shoot(page, `${vp.name}-02-${map.id}-start`);
        await setup(page, map.id, 4, movesFor(map.id, 4, 40, 3));
        await shoot(page, `${vp.name}-03-${map.id}-midgame`);
        if (vp === desktop) {
          const angles = [
            { yaw: Math.PI * 0.75, pitch: 0.5 },
            { yaw: Math.PI * 1.25, pitch: 1.15 },
          ];
          for (const [i, pose] of angles.entries()) {
            await page.evaluate((pose) => window.__atom.setCamera(pose), pose);
            await settle(page);
            await shoot(page, `${vp.name}-04-${map.id}-angle${i + 1}`);
          }
          await page.evaluate(() =>
            window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 0.82, zoom: 1 }),
          );
        }
      }

      if (vp === desktop) {
        // A full board with six players.
        await setup(page, 'two-levels', 6, movesFor('two-levels', 6, 120, 5));
        await shoot(page, `${vp.name}-05-six-players-full`);

        // A long chain caught mid-flight.
        const chain = findChainSetup('flat', 3);
        if (chain) {
          await setup(page, 'flat', 3, chain.moves);
          await page.evaluate(() => window.__atom.setSpeed(0.5));
          await page.evaluate((cell) => void window.__atom.play(cell), chain.cell);
          await page.waitForTimeout(1700);
          await shoot(page, `${vp.name}-06-chain-midflight`);
          await page.evaluate(() => window.__atom.setSpeed(0));
          await page.evaluate(() => window.__atom.idle());
        } else {
          console.error('  no chain found for the mid-flight shot');
        }

        // A chain on two levels that loops and is cut, frame by frame.
        const loop = findChainSetup('basin-ridge', 2, 5, true);
        if (loop) {
          await setup(page, 'basin-ridge', 2, loop.moves);
          await page.evaluate(() => window.__atom.setSpeed(0.25));
          await page.evaluate((cell) => void window.__atom.play(cell), loop.cell);
          for (let f = 0; f < 8; f++) {
            await page.waitForTimeout(450);
            await shoot(page, `${vp.name}-08-loop-frame${f}`);
          }
          await page.evaluate(() => window.__atom.setSpeed(0));
          await page.evaluate(() => window.__atom.idle());
        } else {
          console.error('  no cut chain found for the frame sequence');
        }

        // Victory.
        const win = movesToVictory('flat', 2, 11);
        await setup(page, 'flat', 2, win);
        await shoot(page, `${vp.name}-07-victory`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

/** Finds a seeded position where one legal move starts a long chain that does not end the match. */
function findChainSetup(
  mapId: string,
  players: number,
  minWaves = 7,
  needCut = false,
): { moves: number[]; cell: number } | null {
  const map = findMap(mapId);
  if (!map) return null;
  const board = boardFromMap(map);
  const buf = new Int32Array(board.cellCount);
  for (let seed = 1; seed < 400; seed++) {
    const s = createMatch(board, players, seed);
    const random = { rng: seed * 31 + 7 };
    const moves: number[] = [];
    while (s.winner < 0 && moves.length < 200) {
      const n = legalMoves(s, buf);
      if (moves.length > 30) {
        for (let i = 0; i < n; i++) {
          const copy = cloneMatch(s);
          const events: MatchEvent[] = [];
          const waves = applyMove(copy, buf[i] as number, events);
          const cut = events.some((e) => e.type === 'chainCut');
          if (waves >= minWaves && copy.winner < 0 && (cut || !needCut)) {
            return { moves, cell: buf[i] as number };
          }
        }
      }
      const cell = buf[nextInt(random, n)] as number;
      applyMove(s, cell, null);
      moves.push(cell);
    }
  }
  return null;
}

function movesToVictory(mapId: string, players: number, seed: number): number[] {
  const map = findMap(mapId);
  if (!map) throw new Error(mapId);
  const board = boardFromMap(map);
  const s = createMatch(board, players, seed);
  const random = { rng: seed };
  const buf = new Int32Array(board.cellCount);
  const moves: number[] = [];
  while (s.winner < 0) {
    const n = legalMoves(s, buf);
    const cell = buf[nextInt(random, n)] as number;
    applyMove(s, cell, null);
    moves.push(cell);
  }
  return moves;
}

await main();

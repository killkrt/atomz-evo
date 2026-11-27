/**
 * Captures the screenshot set for visual review into `shots/`.
 * Starts its own Vite dev server, drives the game through `window.__atom`.
 *
 * Every shot is kept at full size in `shots/`, and the whole set is also laid out on a few
 * contact sheets in `shots/sheets/`: stills four to a sheet, frame sequences nine to a sheet,
 * each tile captioned with its file name. A review reads the sheets first and opens a
 * full-size shot only where a tile needs a closer look.
 */

import { mkdir, readFile, rm } from 'node:fs/promises';
import { type Browser, chromium, type Page } from '@playwright/test';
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
const SHEETS = `${OUT}/sheets`;

/** Every shot taken, in capture order, for the contact sheets. */
const captured: { name: string; viewport: Viewport; sequence: boolean }[] = [];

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

async function shoot(page: Page, vp: Viewport, name: string, sequence = false): Promise<void> {
  const full = `${vp.name}-${name}`;
  await page.screenshot({ path: `${OUT}/${full}.png` });
  captured.push({ name: full, viewport: vp, sequence });
  console.log(`  ${full}.png`);
}

/** Lays the captured shots out on contact sheets, one set per viewport. */
async function writeSheets(browser: Browser): Promise<void> {
  await mkdir(SHEETS, { recursive: true });
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const viewports = [...new Set(captured.map((c) => c.viewport))];
  for (const vp of viewports) {
    for (const sequence of [false, true]) {
      const shots = captured.filter((c) => c.viewport === vp && c.sequence === sequence);
      const columns = sequence ? 3 : 2;
      const perSheet = columns * columns;
      for (let i = 0; i < shots.length; i += perSheet) {
        const tiles: string[] = [];
        for (const shot of shots.slice(i, i + perSheet)) {
          const data = (await readFile(`${OUT}/${shot.name}.png`)).toString('base64');
          tiles.push(
            `<figure><img src="data:image/png;base64,${data}"><figcaption>${shot.name}.png</figcaption></figure>`,
          );
        }
        // Sized so a sheet stays close to 1,600 px on its long side: read at full sharpness.
        const tileWidth = Math.round((vp.width >= vp.height ? 1600 : 1100) / columns);
        await page.setViewportSize({ width: tileWidth * columns, height: 600 });
        await page.setContent(
          `<style>
            body { margin: 0; background: #111; display: grid; grid-template-columns: repeat(${columns}, ${tileWidth}px); }
            figure { margin: 0; }
            img { display: block; width: 100%; }
            figcaption { font: 13px/24px ui-monospace, monospace; color: #fff; padding: 0 8px; }
          </style>${tiles.join('')}`,
        );
        const kind = sequence ? 'frames' : 'stills';
        const file = `${vp.name}-${kind}-${String(i / perSheet + 1).padStart(2, '0')}.png`;
        await page.screenshot({ path: `${SHEETS}/${file}`, fullPage: true });
        console.log(`  sheets/${file}`);
      }
    }
  }
  await page.close();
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
      await shoot(page, vp, `01-setup`);

      const maps = vp === desktop ? testMaps : testMaps.slice(1, 3);
      for (const map of maps) {
        await setup(page, map.id, 2, []);
        if (vp === desktop) await shoot(page, vp, `02-${map.id}-start`);
        await setup(page, map.id, 4, movesFor(map.id, 4, 40, 3));
        await shoot(page, vp, `03-${map.id}-midgame`);
        if (vp === desktop || map.id === 'basin-ridge') {
          const angles = [
            { yaw: Math.PI * 0.75, pitch: 0.72 },
            { yaw: Math.PI * 1.25, pitch: 1.15 },
          ];
          for (const [i, pose] of angles.entries()) {
            await page.evaluate((pose) => window.__atom.setCamera(pose), pose);
            await settle(page);
            await shoot(page, vp, `04-${map.id}-angle${i + 1}`);
          }
          await page.evaluate(() =>
            window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 1.0, zoom: 1 }),
          );
        }
      }

      // Six players, all still in, side by side.
      await setup(page, 'two-levels', 6, sixPlayersAllIn());
      await shoot(page, vp, `05-six-players`);

      // Count badges in every colour: positions with stacks above the orb layout.
      await page.evaluate(() => {
        const cells = [0, 2, 4, 13, 15, 17].map((cell, owner) => ({
          cell,
          owner,
          count: 5 + owner,
        }));
        const others = [7, 9, 11, 20, 22, 24, 26, 28, 30, 32, 34].map((cell, i) => ({
          cell,
          owner: i % 6,
          count: 1 + (i % 3),
        }));
        window.__atom.loadPosition('flat', { playerCount: 6, cells: [...cells, ...others] });
      });
      await page.evaluate(() => window.__atom.idle());
      await settle(page);
      await shoot(page, vp, `05-count-badges`);

      // Long chains caught mid-flight, on flat ground and across two levels.
      for (const [mapId, players] of [
        ['flat', 3],
        ['two-levels', 2],
      ] as const) {
        const chain = findChainSetup(mapId, players, mapId === 'flat' ? 7 : 4);
        if (!chain) {
          console.error(`  no chain found on ${mapId} for the mid-flight shot`);
          continue;
        }
        await setup(page, mapId, players, chain.moves);
        // The animation clock is stopped and stepped to the middle of waves 1, 2 and 3.
        await page.evaluate(() => {
          window.__atom.setSpeed(1);
          window.__atom.setManualClock(true);
        });
        await page.evaluate((cell) => void window.__atom.play(cell), chain.cell);
        for (const [i, ms] of [450, 403, 371].entries()) {
          await page.evaluate((ms) => window.__atom.stepAnimation(ms), ms);
          await shoot(page, vp, `06-${mapId}-chain-midflight${i + 1}`);
        }
        await page.evaluate(() => {
          window.__atom.setManualClock(false);
          window.__atom.setSpeed(0);
        });
        await page.evaluate(() => window.__atom.idle());
      }

      {
        // A chain in the basin that loops and is cut: frame by frame on desktop, then the notice.
        const loop = findChainSetup('basin-ridge', 2, 5, true);
        if (loop) {
          await setup(page, 'basin-ridge', 2, loop.moves);
          await page.evaluate(() => {
            window.__atom.setSpeed(1);
            window.__atom.setManualClock(true);
          });
          await page.evaluate((cell) => void window.__atom.play(cell), loop.cell);
          // Frames until the chain is over, including the cut at the end.
          for (let f = 0; f < 40; f++) {
            await page.evaluate(() => window.__atom.stepAnimation(200));
            if (vp === desktop) {
              await shoot(page, vp, `08-loop-frame${String(f).padStart(2, '0')}`, true);
            }
            if (!(await page.evaluate(() => window.__atom.busy()))) break;
          }
          await page.evaluate(() => window.__atom.setManualClock(false));
          await page.evaluate(() => window.__atom.idle());
          await settle(page);
          await shoot(page, vp, `08-loop-after`);
        } else {
          console.error('  no cut chain found for the frame sequence');
        }
      }

      // Victory.
      await setup(page, 'flat', 2, movesToVictory('flat', 2, 11));
      await shoot(page, vp, `07-victory`);
      await context.close();
    }
    await writeSheets(browser);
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

/** Moves on Two Levels with six players where nobody has been eliminated yet. */
function sixPlayersAllIn(): number[] {
  const map = findMap('two-levels');
  if (!map) throw new Error('two-levels');
  const board = boardFromMap(map);
  for (let count = 90; count > 6; count -= 4) {
    const moves = movesFor('two-levels', 6, count, 5);
    const s = createMatch(board, 6, 1);
    for (const m of moves) applyMove(s, m, null);
    if (s.eliminated.every((e) => e === 0)) return moves;
  }
  return movesFor('two-levels', 6, 12, 5);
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

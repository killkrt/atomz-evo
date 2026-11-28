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
import { rulesFor } from '../src/app/controller.ts';
import { defaultSetup } from '../src/app/store.ts';
import { botSeed, createBot } from '../src/bots/index.ts';
import {
  applyMove,
  cloneMatch,
  coreRules,
  createMatch,
  legalMoves,
  type MatchEvent,
  nextInt,
} from '../src/engine/index.ts';
import { boardFromMap, curatedIslands, findMap } from '../src/maps/index.ts';

/**
 * `--only=islands,random` keeps only those sections; `--viewport=desktop` only that viewport.
 * Sections: screens, islands, angles, closeup, ambient, midgame, random, spells, lattice, hud,
 * players, orbs, burst, chain, effects (one frame sequence per spell), victory, reel (the
 * scene changes of the title reel, desktop only), regular (the regular island's editor and
 * regular islands in play), report (the match report during a match and after it, scrolled),
 * tension (a calm and a tense board, and the turn passing), training (the AI lab, the
 * setup with AI seats, and the training screen: idle, watched at 1×, 4× and the maximum as
 * frame sequences, a long curve, a new step).
 */
const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k as string, v ?? ''];
  }),
);
const only = args.get('only')?.split(',').filter(Boolean) ?? [];
const want = (section: string) => only.length === 0 || only.includes(section);
const onlyViewport = args.get('viewport');

/** Camera angles for the four views of every island: yaw and tilt. */
const ANGLES = [
  { yaw: Math.PI / 4, pitch: 1.0 },
  { yaw: (Math.PI * 3) / 4, pitch: 0.8 },
  { yaw: (Math.PI * 5) / 4, pitch: 1.2 },
  { yaw: (Math.PI * 7) / 4, pitch: 0.72 },
];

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
  const s = createMatch(board, players, seed, coreRules);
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

/**
 * Plays a cell with the animation clock stopped, then steps the clock and
 * takes `frames` shots `stepMs` apart: a frame sequence of one move.
 */
async function sequence(
  page: Page,
  vp: Viewport,
  name: string,
  cell: number,
  frames: number,
  stepMs: number,
): Promise<void> {
  await page.evaluate(() => {
    window.__atom.setSpeed(1);
    window.__atom.setManualClock(true);
  });
  await page.evaluate((cell) => void window.__atom.play(cell), cell);
  for (let f = 0; f < frames; f++) {
    await page.evaluate((ms) => window.__atom.stepAnimation(ms), f === 0 ? 40 : stepMs);
    await shoot(page, vp, `${name}-frame${f}`, true);
  }
  await page.evaluate(() => window.__atom.setManualClock(false));
  await page.evaluate(() => window.__atom.idle());
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))),
  );
  await page.waitForTimeout(350);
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

/** Rules of a match set up with spells every 8 turns. */
function spellRules(players: number) {
  return rulesFor({
    ...defaultSetup,
    seats: new Array(players).fill('human'),
    spells: 'normal',
  });
}

/** Greedy bot moves on a curated island under spell rules, `count` turns in. */
function botMoves(mapId: string, players: number, count: number, seed: number): number[] {
  const map = findMap(mapId);
  if (!map) throw new Error(mapId);
  const s = createMatch(boardFromMap(map), players, seed, spellRules(players));
  const bots = Array.from({ length: players }, (_, p) => createBot('greedy', botSeed(seed, p)));
  const moves: number[] = [];
  while (moves.length < count && s.winner < 0) {
    const cell = (bots[s.current] as ReturnType<typeof createBot>).choose(s);
    applyMove(s, cell, null);
    moves.push(cell);
  }
  return moves;
}

/** A greedy match with spells, and a calm turn and the tensest turn of it (no spell to aim). */
function tensionTurns(
  mapId: string,
  players: number,
  seed: number,
): { moves: number[]; calm: number; tense: number } {
  const map = findMap(mapId);
  if (!map) throw new Error(mapId);
  const s = createMatch(boardFromMap(map), players, seed, spellRules(players));
  const bots = Array.from({ length: players }, (_, p) => createBot('greedy', botSeed(seed, p)));
  const moves: number[] = [];
  let calm = -1;
  let tense = 0;
  let best = -1;
  while (moves.length < 400 && s.winner < 0) {
    const cell = (bots[s.current] as ReturnType<typeof createBot>).choose(s);
    applyMove(s, cell, null);
    moves.push(cell);
    if (s.pending >= 0 || s.winner >= 0) continue;
    let full = 0;
    let alive = 0;
    for (let c = 0; c < s.board.cellCount; c++) {
      if (!s.alive[c]) continue;
      alive++;
      if ((s.owner[c] as number) >= 0 && (s.count[c] as number) >= (s.limit[c] as number)) full++;
    }
    const share = full / Math.max(1, alive);
    if (calm < 0 && moves.length > 24 && share > 0 && share <= 0.05) calm = moves.length;
    if (share > best && s.winner < 0) {
      best = share;
      tense = moves.length;
    }
  }
  return { moves, calm: Math.max(calm, 20), tense };
}

async function setupWithSpells(
  page: Page,
  mapId: string,
  players: number,
  moves: number[],
  seed: number,
): Promise<void> {
  await page.evaluate(
    async ({ mapId, players, moves, seed }) => {
      const atom = window.__atom;
      atom.setSpeed(0);
      atom.newMatch({ mapId, players, seed, spells: 'normal' });
      for (const m of moves) await atom.play(m);
      await atom.idle();
      atom.setSpeed(1);
    },
    { mapId, players, moves, seed },
  );
  await settle(page);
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
    for (const vp of [desktop, tabletPortrait, tabletLandscape].filter(
      (v) => !onlyViewport || v.name === onlyViewport,
    )) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => console.error('page error:', e.message));
      await page.goto(url);
      await page.waitForFunction(() => window.__atom !== undefined);
      // Tablets are shown on the tier they start on; ambient motion is stopped for stills,
      // and so is the title reel (its own section shows it).
      await page.evaluate(
        ({ tier }) => {
          window.__atom.setQuality(tier);
          window.__atom.setAmbientTime(14);
          window.__atom.setTitleReel(false);
        },
        { tier: vp.touch ? ('medium' as const) : ('high' as const) },
      );
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await settle(page);
      if (want('screens')) await screens(page, vp);
      if (want('reel') && vp === desktop) await reel(page, vp);
      if (want('training')) await trainingShots(page, vp);

      // Every curated island from four angles (desktop), or from the default one (tablets).
      const islands =
        vp === desktop
          ? curatedIslands
          : curatedIslands.filter((m) => ['citadel', 'archipelago'].includes(m.id));
      if (want('islands') || want('angles')) {
        for (const island of islands) {
          await setupWithSpells(page, island.id, 2, [], 1);
          const angles = vp === desktop && want('angles') ? ANGLES : ANGLES.slice(0, 1);
          for (const [i, pose] of angles.entries()) {
            await page.evaluate((pose) => window.__atom.setCamera({ ...pose, zoom: 1 }), pose);
            await settle(page);
            await shoot(page, vp, `02-${island.id}-angle${i + 1}`);
          }
          await page.evaluate(() =>
            window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 1.0, zoom: 1 }),
          );
        }
      }
      // Close-ups, to judge the blocks, the scenery and the water up close.
      if (want('closeup') && vp === desktop) {
        for (const [id, pose] of [
          ['terraces', { yaw: Math.PI / 4, pitch: 0.85, zoom: 2.6 }],
          ['basin', { yaw: (Math.PI * 5) / 4, pitch: 0.95, zoom: 2.4 }],
          ['citadel', { yaw: (Math.PI * 3) / 4, pitch: 0.75, zoom: 2.4 }],
        ] as const) {
          await setupWithSpells(page, id, 2, [], 1);
          await page.evaluate((pose) => window.__atom.setCamera(pose), pose);
          await settle(page);
          await shoot(page, vp, `04-${id}-closeup`);
        }
        await page.evaluate(() =>
          window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 1.0, zoom: 1 }),
        );
      }
      // Ambient motion: the same view at nine moments (water, waterfalls, clouds, trees, birds).
      if (want('ambient') && vp === desktop) {
        await setupWithSpells(page, 'terraces', 2, [], 1);
        await page.evaluate(() =>
          window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 0.8, zoom: 1.6 }),
        );
        for (let f = 0; f < 9; f++) {
          await page.evaluate((t) => window.__atom.setAmbientTime(t), 14 + f * 0.7);
          await settle(page);
          await shoot(page, vp, `04-ambient-frame${f}`, true);
        }
        await page.evaluate(() => {
          window.__atom.setAmbientTime(14);
          window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 1.0, zoom: 1 });
        });
      }
      // Mid-game with spells: pawns on the diorama.
      if (want('midgame')) {
        for (const island of islands) {
          await setupWithSpells(page, island.id, 4, botMoves(island.id, 4, 44, 3), 3);
          await shoot(page, vp, `03-${island.id}-midgame`);
        }
      }

      // Random islands: ten on desktop.
      const seeds = vp === desktop ? [11, 12, 13, 14, 15, 16, 17, 18, 19, 20] : [11];
      for (const [i, seed] of (want('random') ? seeds : []).entries()) {
        const players = 2 + (i % 5);
        await page.evaluate(
          ({ seed, players }) =>
            window.__atom.newMatch({ mapId: 'random', islandSeed: seed, players, seed: 1 }),
          { seed, players },
        );
        await settle(page);
        await shoot(page, vp, `05-random-${seed}-${players}p`);
      }

      // Regular islands: the browser with the regular island's editor open, then islands in play.
      if (want('regular')) {
        await page.evaluate(() =>
          window.__atom.showMaps({
            seats: ['human', 'greedy', 'human'],
            mapId: 'regular-ring-10x10-t3-pyramid3',
            mode: 'points',
          }),
        );
        await page.waitForTimeout(450);
        await page.evaluate(() => window.__atom.idle());
        await settle(page);
        await shoot(page, vp, '06-maps-regular');
        // A large basin in the classic mode: the editor warns that matches can stall.
        await page.evaluate(() =>
          window.__atom.showMaps({
            seats: ['human', 'greedy'],
            mapId: 'regular-rectangle-14x14-basin3',
            mode: 'classic',
          }),
        );
        await page.waitForTimeout(450);
        await page.evaluate(() => window.__atom.idle());
        await settle(page);
        await shoot(page, vp, '06-maps-regular-stall');
        const regulars =
          vp === desktop
            ? [
                'regular-rectangle-8x6-flat',
                'regular-oval-11x9-pyramid4',
                'regular-diamond-9x9-basin3',
                'regular-cross-11x11-t3-terraces3',
                'regular-ring-10x10-t3-pyramid3',
                'regular-rectangle-14x14-terraces5',
                'regular-rectangle-4x4-flat',
              ].filter((id) => findMap(id) !== undefined)
            : ['regular-ring-10x10-t3-pyramid3'];
        for (const id of regulars) {
          await setupWithSpells(page, id, 3, botMoves(id, 3, 24, 5), 2);
          await shoot(page, vp, `06-${id}`);
        }
      }

      if (want('spells')) {
        // The four spells on the board, then the aim step of Pulverize.
        const spellPosition = await page.evaluate(() => {
          window.__atom.newMatch({ mapId: 'citadel', players: 2, seed: 1 });
          const s = window.__atom.state();
          if (!s) throw new Error('no match');
          const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
          return {
            cells: [
              { cell: at(1, 1), owner: 0, count: 2 },
              { cell: at(2, 2), owner: 0, count: 1 },
              { cell: at(6, 5), owner: 1, count: 2 },
              { cell: at(5, 6), owner: 1, count: 3 },
              { cell: at(3, 3), owner: 1, count: 1 },
            ],
            spells: [
              { cell: at(1, 5), spell: 'skip' as const },
              { cell: at(4, 1), spell: 'remove' as const },
              { cell: at(6, 2), spell: 'pulverize' as const },
              { cell: at(2, 6), spell: 'convert' as const },
            ],
            aim: at(6, 2),
            target: at(5, 6),
          };
        });
        await page.evaluate(
          (p) =>
            window.__atom.loadPosition('citadel', {
              playerCount: 2,
              cells: p.cells,
              spells: p.spells,
            }),
          spellPosition,
        );
        await settle(page);
        await shoot(page, vp, '06-spells-on-board');
        await page.evaluate(async (cell) => {
          window.__atom.setSpeed(0);
          await window.__atom.play(cell);
          await window.__atom.idle();
          window.__atom.setSpeed(1);
        }, spellPosition.aim);
        await settle(page);
        await shoot(page, vp, '07-aim-pulverize');
      }

      if (want('lattice')) {
        // A lattice broken in pieces by several Pulverize.
        await page.evaluate(() => {
          window.__atom.newMatch({ mapId: 'lattice', players: 3, seed: 1 });
          const s = window.__atom.state();
          if (!s) throw new Error('no match');
          const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
          window.__atom.loadPosition('lattice', {
            playerCount: 3,
            cells: [
              { cell: at(1, 0), owner: 0, count: 1 },
              { cell: at(1, 1), owner: 0, count: 2 },
              { cell: at(7, 8), owner: 1, count: 1 },
              { cell: at(7, 7), owner: 1, count: 2 },
              { cell: at(7, 0), owner: 2, count: 1 },
              { cell: at(4, 4), owner: 2, count: 3 },
            ],
            removed: [at(4, 1), at(2, 4), at(6, 4), at(4, 7), at(3, 4)],
          });
        });
        await settle(page);
        await shoot(page, vp, '09-lattice-broken');
      }

      if (want('hud')) {
        // HUD: a bot thinking, and the turn timer.
        await page.evaluate(() => {
          window.__atom.setBotDelay(60_000);
          window.__atom.newMatch({ mapId: 'terraces', seats: ['greedy', 'human'], seed: 2 });
        });
        await settle(page);
        await shoot(page, vp, '10-bot-thinking');
        await page.evaluate(() => {
          window.__atom.setBotDelay(650);
          window.__atom.newMatch({ mapId: 'terraces', players: 2, timer: 15, seed: 2 });
        });
        await settle(page);
        await shoot(page, vp, '10-turn-timer');
        // The pause menu, and the settings opened from it.
        await page.getByTestId('pause').click();
        await settle(page);
        await shoot(page, vp, '10-pause');
        await page.getByTestId('pause-settings').click();
        await settle(page);
        await shoot(page, vp, '10-settings');
        await page.keyboard.press('Escape');
        await page.getByTestId('resume').click();
        if (!vp.touch) {
          // Hover, then press, shown on the terrain (no pawn is placed: the press ends in a drag).
          await page.evaluate(() =>
            window.__atom.newMatch({ mapId: 'citadel', players: 2, seed: 1 }),
          );
          await settle(page);
          const grass = await page.evaluate(() => {
            const s = window.__atom.state();
            if (!s) throw new Error('no match');
            const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
            return window.__atom.cellScreenPoint(at(1, 5));
          });
          if (grass) {
            // Hover on grass too, not only on stone.
            await page.mouse.move(grass.x, grass.y);
            await settle(page);
            await shoot(page, vp, '10-hover-grass');
          }
          const p = await page.evaluate(() => {
            const s = window.__atom.state();
            if (!s) throw new Error('no match');
            const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
            return window.__atom.cellScreenPoint(at(5, 4));
          });
          if (p) {
            await page.mouse.move(p.x, p.y);
            await settle(page);
            await shoot(page, vp, '10-hover');
            await page.mouse.down();
            await settle(page);
            await shoot(page, vp, '10-press');
            await page.mouse.move(p.x + 200, p.y + 40, { steps: 4 });
            await page.mouse.up();
            await page.mouse.move(5, 5);
          }
        }
      }

      if (want('players')) {
        // Six players, all still in, side by side, and count badges in every colour.
        await setup(page, 'two-levels', 6, sixPlayersAllIn());
        await shoot(page, vp, '11-six-players');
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
        await shoot(page, vp, '11-count-badges');
      }

      if (want('orbs')) {
        // Orbs at rest, close up: one to four on a cell, full cells, and a big stack on a cell
        // left without outlets (its count shown as a number).
        await page.evaluate(() => {
          window.__atom.newMatch({ mapId: 'flat', players: 3, seed: 1 });
          const s = window.__atom.state();
          if (!s) throw new Error('no match');
          const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
          window.__atom.loadPosition('flat', {
            playerCount: 3,
            cells: [
              { cell: at(1, 1), owner: 0, count: 1 },
              { cell: at(2, 1), owner: 1, count: 2 },
              { cell: at(3, 1), owner: 2, count: 3 },
              { cell: at(1, 2), owner: 1, count: 3 },
              { cell: at(2, 2), owner: 0, count: 4 },
              { cell: at(3, 2), owner: 2, count: 4 },
              { cell: at(0, 0), owner: 0, count: 2 },
              { cell: at(5, 0), owner: 2, count: 1 },
              { cell: at(4, 4), owner: 1, count: 9 },
              { cell: at(1, 4), owner: 0, count: 1 },
            ],
            removed: [at(4, 3), at(3, 4), at(5, 4), at(4, 5)],
          });
          window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 0.95, zoom: 1.9 });
        });
        await page.evaluate(() => window.__atom.idle());
        await settle(page);
        await shoot(page, vp, '14-orbs-closeup');
        if (vp === desktop) {
          await page.evaluate(() =>
            window.__atom.setCamera({ yaw: (Math.PI * 5) / 4, pitch: 0.75, zoom: 1.9 }),
          );
          await settle(page);
          await shoot(page, vp, '14-orbs-closeup-back');
        }
        await page.evaluate(() =>
          window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 1.0, zoom: 1 }),
        );
      }

      if (want('burst') && vp === desktop) {
        // A small burst: a corner cell spills onto its two neighbours, one of them an opponent's.
        await page.evaluate(() => {
          window.__atom.newMatch({ mapId: 'flat', players: 2, seed: 1 });
          const s = window.__atom.state();
          if (!s) throw new Error('no match');
          const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
          window.__atom.loadPosition('flat', {
            playerCount: 2,
            cells: [
              { cell: at(2, 2), owner: 0, count: 4 },
              { cell: at(3, 2), owner: 1, count: 2 },
              { cell: at(2, 3), owner: 1, count: 1 },
              { cell: at(4, 4), owner: 1, count: 2 },
              { cell: at(0, 5), owner: 0, count: 1 },
            ],
          });
          window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 0.95, zoom: 1.9 });
        });
        await page.evaluate(() => window.__atom.idle());
        const cell = await page.evaluate(() => {
          const s = window.__atom.state();
          return s ? s.x.findIndex((cx, i) => cx === 2 && s.z[i] === 2) : -1;
        });
        await sequence(page, vp, '15-burst', cell, 9, 110);
      }

      if (want('chain')) {
        // A long chain: caught mid-flight, then frame by frame.
        const chain = findChainSetup('flat', 3, 9);
        if (chain) {
          await setup(page, 'flat', 3, chain.moves);
          await page.evaluate(() => {
            window.__atom.setSpeed(1);
            window.__atom.setManualClock(true);
          });
          // Closer in, so the orbs in flight and the shockwaves read.
          await page.evaluate(() =>
            window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 0.95, zoom: 1.6 }),
          );
          await page.evaluate((cell) => void window.__atom.play(cell), chain.cell);
          for (const [i, ms] of [450, 403, 371].entries()) {
            await page.evaluate((ms) => window.__atom.stepAnimation(ms), ms);
            await shoot(page, vp, `12-chain-midflight${i + 1}`);
          }
          if (vp === desktop) {
            for (let f = 0; f < 9; f++) {
              await page.evaluate(() => window.__atom.stepAnimation(170));
              await shoot(page, vp, `16-chain-frame${f}`, true);
            }
            // Late in the chain, closer together: the ring each wave sends out, the charge.
            for (let f = 0; f < 6; f++) {
              await page.evaluate(() => window.__atom.stepAnimation(60));
              await shoot(page, vp, `16-chain-ripple${f}`, true);
            }
          }
          await page.evaluate(() => {
            window.__atom.setManualClock(false);
            window.__atom.setSpeed(0);
          });
          await page.evaluate(() => window.__atom.idle());
          await page.evaluate(() =>
            window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 1.0, zoom: 1 }),
          );
        } else console.error('  no chain found for the chain shots');
      }

      if (want('effects') && vp === desktop) {
        // Each spell from the claim to its effect, on a small open board, close up.
        for (const spell of ['skip', 'remove', 'convert', 'pulverize'] as const) {
          await page.evaluate((spell) => {
            window.__atom.newMatch({ mapId: 'flat', players: 2, seed: 1 });
            const s = window.__atom.state();
            if (!s) throw new Error('no match');
            const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
            window.__atom.loadPosition('flat', {
              playerCount: 2,
              cells: [
                { cell: at(1, 1), owner: 0, count: 2 },
                { cell: at(2, 3), owner: 0, count: 1 },
                { cell: at(3, 3), owner: 1, count: 3 },
                { cell: at(4, 2), owner: 1, count: 2 },
                { cell: at(3, 4), owner: 1, count: 1 },
              ],
              spells: [{ cell: at(2, 2), spell }],
            });
            window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 0.95, zoom: 1.9 });
          }, spell);
          await page.evaluate(() => window.__atom.idle());
          await settle(page);
          const cells = await page.evaluate(() => {
            const s = window.__atom.state();
            const at = (x: number, z: number) =>
              s ? s.x.findIndex((cx, i) => cx === x && s.z[i] === z) : -1;
            return { spell: at(2, 2), target: at(3, 3) };
          });
          if (spell === 'skip') {
            await sequence(page, vp, `17-spell-${spell}`, cells.spell, 9, 150);
          } else {
            // Claim at full speed, then show the aim and its effect frame by frame.
            await page.evaluate(async (cell) => {
              window.__atom.setSpeed(0);
              await window.__atom.play(cell);
              await window.__atom.idle();
              window.__atom.setSpeed(1);
            }, cells.spell);
            await settle(page);
            await shoot(page, vp, `17-spell-${spell}-aim`);
            // The pointer on the target: the spell's effect previewed.
            const point = await page.evaluate(
              (c) => window.__atom.cellScreenPoint(c),
              cells.target,
            );
            if (point) {
              await page.mouse.move(point.x, point.y);
              await settle(page);
              await shoot(page, vp, `17-spell-${spell}-preview`);
              if (spell === 'pulverize') {
                // The preview is a loop: the column falls away and comes back.
                await page.mouse.move(vp.width - 2, vp.height / 2);
                await settle(page);
                await page.mouse.move(point.x, point.y);
                for (let f = 0; f < 9; f++) {
                  await page.waitForTimeout(f === 0 ? 120 : 270);
                  await shoot(page, vp, `17-spell-${spell}-preview-loop${f}`, true);
                }
              }
              await page.mouse.move(vp.width - 2, vp.height / 2);
            }
            await sequence(page, vp, `17-spell-${spell}`, cells.target, 9, 130);
          }
        }
        await page.evaluate(() =>
          window.__atom.setCamera({ yaw: Math.PI / 4, pitch: 1.0, zoom: 1 }),
        );
      }

      if (want('report')) await reportShots(page, vp);

      if (want('tension')) {
        // The same match calm and tense: few cells one pawn from bursting, then many.
        const { moves, calm, tense } = tensionTurns('citadel', 3, 3);
        await setupWithSpells(page, 'citadel', 3, moves.slice(0, calm), 3);
        await page.waitForTimeout(2500);
        await shoot(page, vp, '20-tension-calm');
        await setupWithSpells(page, 'citadel', 3, moves.slice(0, tense), 3);
        await page.waitForTimeout(2500);
        await shoot(page, vp, '20-tension-high');
        const look = await page.evaluate(() => window.__atom.look());
        console.log(`  tension at turn ${tense}: ${look?.tension.toFixed(2)}`);
        // The turn passing, on the calm board: the next player's cells light up, the bar sweeps.
        await setupWithSpells(page, 'citadel', 3, moves.slice(0, calm), 3);
        await sequence(page, vp, '20-turn-pass', moves[calm] as number, 6, 170);
      }

      if (want('victory')) {
        // Victory: the last move, then the celebration frame by frame (desktop), then at rest.
        const moves = movesToVictory('flat', 2, 11);
        const last = moves.pop() as number;
        await setup(page, 'flat', 2, moves);
        if (vp === desktop) {
          // Run the winning chain, then show the celebration frame by frame.
          await page.evaluate(async (cell) => {
            window.__atom.setSpeed(1);
            window.__atom.setManualClock(true);
            const won = () => window.__atom.sounds().filter((n) => n === 'victory').length;
            const before = won();
            void window.__atom.play(cell);
            for (let i = 0; i < 400 && won() === before; i++) {
              await window.__atom.stepAnimation(40);
            }
          }, last);
          for (let f = 0; f < 9; f++) {
            await page.evaluate((ms) => window.__atom.stepAnimation(ms), f === 0 ? 60 : 220);
            await shoot(page, vp, `18-victory-frame${f}`, true);
          }
          await page.evaluate(() => window.__atom.setManualClock(false));
        } else {
          await page.evaluate(async (cell) => {
            await window.__atom.play(cell);
            await window.__atom.idle();
          }, last);
        }
        await page.evaluate(() => window.__atom.idle());
        await settle(page);
        await shoot(page, vp, '13-victory');
        // The match summary comes in once the board has celebrated.
        await page.waitForSelector('[data-testid="victory"]');
        await page.waitForTimeout(500);
        await shoot(page, vp, '13-victory-summary');
      }
      await context.close();
    }
    await writeSheets(browser);
  } finally {
    await browser.close();
    await server.close();
  }
}

/** The match report: open during a match, scrolled through; then the one a won match opens. */
async function reportShots(page: Page, vp: Viewport): Promise<void> {
  const scrollShots = async (name: string) => {
    await page.waitForSelector('[data-testid="report"]');
    await page.waitForTimeout(600);
    const steps = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="report"]') as HTMLElement;
      return Math.ceil(el.scrollHeight / el.clientHeight);
    });
    for (let i = 0; i < Math.min(steps, 4); i++) {
      await page.evaluate((i) => {
        const el = document.querySelector('[data-testid="report"]') as HTMLElement;
        el.scrollTop = i * el.clientHeight * 0.85;
      }, i);
      await page.waitForTimeout(250);
      await shoot(page, vp, `19-${name}-${i}`);
    }
  };
  await page.evaluate(async () => {
    const a = window.__atom;
    a.setSpeed(0);
    a.setBotDelay(60_000);
    a.newMatch({
      mapId: 'citadel',
      seats: ['human', 'greedy', 'greedy'],
      spells: 'frequent',
      seed: 3,
    });
    for (let i = 0; i < 70 && (a.state()?.winner ?? 0) < 0; i++) await a.force(a.suggest());
    await a.idle();
    a.setSpeed(1);
  });
  await settle(page);
  await page.getByTestId('report-toggle').click();
  await scrollShots('report-live');
  // A cursor on a turn, on the territory chart.
  const box = await page.getByTestId('territory-chart').boundingBox();
  if (box && !vp.touch) {
    await page.evaluate(() => {
      (document.querySelector('[data-testid="report"]') as HTMLElement).scrollTop = 0;
    });
    const b = await page.getByTestId('territory-chart').boundingBox();
    if (b) await page.mouse.move(b.x + b.width * 0.6, b.y + b.height / 2);
    await page.waitForTimeout(250);
    await shoot(page, vp, '19-report-cursor');
  }
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const a = window.__atom;
    a.setSpeed(0);
    a.newMatch({ mapId: 'lattice', seats: ['greedy', 'greedy', 'human'], mode: 'points', seed: 5 });
    while ((a.state()?.winner ?? 0) < 0) await a.force(a.suggest());
    await a.idle();
    a.setSpeed(1);
  });
  await scrollShots('report-final');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await shoot(page, vp, '19-report-closed');
}

/**
 * The scene changes of the title reel, one after the other: three frames of
 * each on the way in, the swap, and three on the way out.
 */
async function reel(page: Page, vp: Viewport): Promise<void> {
  await page.evaluate(() => {
    window.__atom.showTitle();
    window.__atom.setManualClock(true);
  });
  await settle(page);
  for (const look of ['tv', 'glitch', 'mosaic', 'film', 'whirl']) {
    await page.evaluate(() => void window.__atom.nextTitleScene());
    for (const [f, ms] of [200, 260, 300, 280, 260, 300].entries()) {
      await page.evaluate((ms) => window.__atom.stepAnimation(ms), ms);
      await shoot(page, vp, `06-reel-${look}-frame${f}`, true);
    }
    await page.evaluate(() => window.__atom.stepAnimation(1000));
  }
  await page.evaluate(() => window.__atom.setManualClock(false));
}

/**
 * The learning AI (M6): the AI lab, the setup with AI seats, and the training screen.
 * The long curve is the built-in AI's own history.
 */
async function trainingShots(page: Page, vp: Viewport): Promise<void> {
  const quiet = async () => {
    await page.waitForTimeout(450);
    await settle(page);
  };
  const builtin = await readFile('src/ai/builtin.json', 'utf8');
  const ids = await page.evaluate(async (text) => {
    const a = window.__atom;
    a.ai.configure({});
    for (const old of await a.ai.list()) await a.ai.delete(old.id);
    // The built-in AI's file, imported as an AI of the player's under a name of its own.
    const long = await a.ai.import(
      JSON.stringify({ ...JSON.parse(text), id: 'cedar', name: 'Cedar' }),
      'keep',
    );
    // A new AI with the game's own settings, so its curve and steps are what a player sees.
    const fresh = await a.ai.create('Juniper');
    const step = (await a.ai.list()).find((x) => x.id === long)?.steps.at(-1) ?? 0;
    return { long, fresh, step };
  }, builtin);
  await page.evaluate(() => window.__atom.showTitle());
  await quiet();
  await page.getByTestId('ai-lab').click();
  await quiet();
  await shoot(page, vp, '07-lab');
  await page.evaluate(
    ({ id, step }) =>
      window.__atom.showSetup({
        seats: ['human', 'level3', `ai:${id}@${step}`, 'greedy'],
        mapId: 'citadel',
      }),
    { id: ids.long, step: ids.step },
  );
  await quiet();
  await shoot(page, vp, '07-setup-ai-seats');
  // A match against AI seats: the players bar tags them.
  await page.evaluate(
    async ({ id, step }) => {
      const a = window.__atom;
      a.setSpeed(0);
      a.setBotDelay(0);
      a.newMatch({ mapId: 'terraces', seats: ['human', 'level3', `ai:${id}@${step}`], seed: 4 });
      for (let i = 0; i < 40 && (a.state()?.turn ?? 0) < 6; i++) {
        if (a.state()?.current === 0) await a.play(a.suggest());
        else await new Promise((r) => setTimeout(r, 100));
      }
      await a.idle();
      a.setSpeed(1);
      a.setBotDelay(650);
    },
    { id: ids.long, step: ids.step },
  );
  await quiet();
  await shoot(page, vp, '07-match-ai-seats');
  // A long training: the curve of the built-in AI's run.
  await page.evaluate((id) => window.__atom.ai.train(id), ids.long);
  await quiet();
  await shoot(page, vp, '07-training-curve');
  // A new AI: idle, then watched as it trains.
  await page.evaluate((id) => window.__atom.ai.train(id), ids.fresh);
  await quiet();
  await shoot(page, vp, '07-training-idle');
  await page.evaluate(() => {
    window.__atom.ai.setWatchSpeed(1);
    return window.__atom.ai.start();
  });
  await page.waitForFunction(() => window.__atom.ai.status().watched !== null, null, {
    timeout: 120_000,
  });
  await page.waitForTimeout(2500);
  for (let f = 0; f < 9; f++) {
    await shoot(page, vp, `07-training-1x-frame${f}`, true);
    await page.waitForTimeout(280);
  }
  // A new step, the moment it is reached.
  await page.waitForSelector('[data-testid="new-step"]', { timeout: 120_000 }).catch(() => null);
  await shoot(page, vp, '07-training-new-step');
  await page.evaluate(() => window.__atom.ai.setWatchSpeed(4));
  await page.waitForTimeout(1500);
  for (let f = 0; f < 9; f++) {
    await shoot(page, vp, `07-training-4x-frame${f}`, true);
    await page.waitForTimeout(160);
  }
  await page.evaluate(() => window.__atom.ai.setWatchSpeed('max'));
  await page.waitForTimeout(1500);
  for (let f = 0; f < 9; f++) {
    await shoot(page, vp, `07-training-max-frame${f}`, true);
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => window.__atom.ai.pause());
  await page.evaluate(() => window.__atom.ai.setWatchSpeed(1));
}

/** Every screen of the interface (M5), in the order a player meets them. */
async function screens(page: Page, vp: Viewport): Promise<void> {
  const quiet = async () => {
    await page.waitForTimeout(450);
    await page.evaluate(() => window.__atom.idle());
    await settle(page);
  };
  await page.evaluate(() => window.__atom.showTitle());
  await quiet();
  await shoot(page, vp, '00-title');
  // The sound button's panel: sound on, music and effects.
  await page.getByTestId('sound-button').click();
  await page.waitForTimeout(300);
  await shoot(page, vp, '00-title-sound');
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // A match left in progress is offered to continue.
  await page.evaluate(async () => {
    const a = window.__atom;
    a.setSpeed(0);
    a.newMatch({
      mapId: 'archipelago',
      seats: ['human', 'greedy', 'human'],
      mode: 'points',
      seed: 4,
    });
    const saved = a.saved();
    await a.play(a.suggest());
    await saved;
    a.setSpeed(1);
    a.showTitle();
  });
  await quiet();
  await shoot(page, vp, '00-title-continue');
  await page.evaluate(() =>
    window.__atom.showSetup({
      seats: ['human', 'greedy', 'human'],
      mapId: 'citadel',
      mode: 'points',
      spells: 'normal',
    }),
  );
  await quiet();
  await shoot(page, vp, '01-setup');
  await page.evaluate(() =>
    window.__atom.showSetup({
      seats: ['human', 'greedy', 'random', 'greedy', 'human', 'random'],
      mapId: 'random',
      islandSeed: 7,
      spells: 'frequent',
      timer: 30,
    }),
  );
  await quiet();
  await shoot(page, vp, '01-setup-six-random');
  await page.evaluate(() =>
    window.__atom.showMaps({ seats: ['human', 'greedy'], mapId: 'lattice', mode: 'points' }),
  );
  await quiet();
  await shoot(page, vp, '01-maps');
  await page.evaluate(() =>
    window.__atom.showMaps({
      seats: ['human', 'greedy', 'human', 'greedy', 'human'],
      mapId: 'random',
      islandSeed: 3,
    }),
  );
  await quiet();
  await shoot(page, vp, '01-maps-five-random');
  await page.evaluate(() =>
    window.__atom.showTitle({ seats: ['human', 'greedy'], mapId: 'citadel', spells: 'normal' }),
  );
  await page.getByTestId('open-settings').click();
  await quiet();
  await shoot(page, vp, '01-settings-title');
  await page.keyboard.press('Escape');

  // A points match under way: points against the target, spells on the island.
  await page.evaluate(async () => {
    const a = window.__atom;
    a.setSpeed(0);
    a.newMatch({
      mapId: 'terraces',
      seats: ['human', 'greedy', 'human', 'random'],
      mode: 'points',
      spells: 'frequent',
      timer: 30,
      seed: 6,
    });
    for (let i = 0; i < 44; i++) await a.force(a.suggest());
    await a.idle();
    a.setSpeed(1);
  });
  await quiet();
  await shoot(page, vp, '12-points-match');
  // Every player's points over the turns: pointed at with a mouse, tapped on a touch screen.
  if (vp.touch) await page.getByTestId('scores-toggle').tap();
  else await page.getByTestId('seat-0').hover();
  await quiet();
  await shoot(page, vp, '12-scores');
  if (vp.touch) await page.getByTestId('scores-toggle').tap();
  else await page.mouse.move(vp.width / 2, vp.height - 4);
  await quiet();
  // A spell to aim.
  await page.evaluate(() => {
    window.__atom.newMatch({ mapId: 'citadel', players: 3, seed: 1 });
    const s = window.__atom.state();
    if (!s) throw new Error('no match');
    const at = (x: number, z: number) => s.x.findIndex((cx, i) => cx === x && s.z[i] === z);
    window.__atom.loadPosition('citadel', {
      playerCount: 3,
      cells: [
        { cell: at(1, 1), owner: 0, count: 1 },
        { cell: at(6, 6), owner: 1, count: 2 },
        { cell: at(1, 6), owner: 2, count: 3 },
      ],
      spells: [{ cell: at(5, 1), spell: 'remove' }],
      pending: 'convert',
    });
  });
  await quiet();
  await shoot(page, vp, '12-aim');
  // The hand-over between two humans, as it appears.
  await page.evaluate(async () => {
    const a = window.__atom;
    a.newMatch({ mapId: 'citadel', seats: ['human', 'human'], seed: 2 });
    await a.idle();
    a.setSpeed(0);
    await a.play(a.suggest());
    a.setSpeed(1);
  });
  await page.waitForTimeout(500);
  await shoot(page, vp, '12-handover');
  // The keyboard cursor on the board (desktop).
  if (!vp.touch) {
    await page.waitForTimeout(1500);
    await page.getByTestId('board').focus();
    await page.keyboard.press('ArrowRight');
    await quiet();
    await shoot(page, vp, '12-keyboard');
    await page.getByTestId('board').blur();
  }

  // A points match won on points, and its summary.
  await page.evaluate(async () => {
    const a = window.__atom;
    a.setSpeed(0);
    a.newMatch({ mapId: 'lattice', seats: ['greedy', 'greedy', 'human'], mode: 'points', seed: 5 });
    while ((a.state()?.winner ?? 0) < 0) await a.force(a.suggest());
    await a.idle();
    a.setSpeed(1);
  });
  await page.waitForSelector('[data-testid="victory"]');
  await quiet();
  await shoot(page, vp, '13-summary-points');

  // The lesson: its first step, a step done, and the spell step aiming.
  await page.evaluate(() => window.__atom.lesson(0));
  await quiet();
  await shoot(page, vp, '05-lesson-place');
  // A step that marks the cell to play.
  await page.evaluate(() => window.__atom.lesson(1));
  await quiet();
  await shoot(page, vp, '05-lesson-burst');
  await page.evaluate(async () => {
    window.__atom.lesson(4);
    await window.__atom.idle();
    window.__atom.setSpeed(0);
    await window.__atom.play(5);
    window.__atom.setSpeed(1);
  });
  await quiet();
  await shoot(page, vp, '05-lesson-chain-done');
  await page.evaluate(async () => {
    window.__atom.lesson(5);
    await window.__atom.idle();
    window.__atom.setSpeed(0);
    await window.__atom.play(2);
    window.__atom.setSpeed(1);
  });
  await quiet();
  await shoot(page, vp, '05-lesson-spell-aim');
  await page.evaluate(() => window.__atom.showTitle());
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
    const s = createMatch(board, players, seed, coreRules);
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
    const s = createMatch(board, 6, 1, coreRules);
    for (const m of moves) applyMove(s, m, null);
    if (s.eliminated.every((e) => e === 0)) return moves;
  }
  return movesFor('two-levels', 6, 12, 5);
}

function movesToVictory(mapId: string, players: number, seed: number): number[] {
  const map = findMap(mapId);
  if (!map) throw new Error(mapId);
  const board = boardFromMap(map);
  const s = createMatch(board, players, seed, coreRules);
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

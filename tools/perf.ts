/**
 * Frame rate of a long chain reaction (development plan, M4: a chain of more
 * than fifty bursts holds 60 fps on desktop). Starts its own Vite dev server
 * and a browser on the machine's GPU, plays the chain at normal speed on the
 * high tier and reports the frame times while it is shown.
 *
 * `npm run perf` — fails when the median frame is slower than 60 fps or more
 * than 5% of the frames take longer than 25 ms.
 *
 * `npm run perf -- --training` (M6) — the training screen instead: a new AI
 * trains on every worker while it is watched, once at normal speed and once at
 * the maximum, ten seconds each, under the same limits. The software renderer used by
 * the tests cannot measure this, so this check runs on its own, not in
 * `npm run check`.
 */

import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import {
  applyMove,
  cloneMatch,
  coreRules,
  createPosition,
  legalMoves,
  type MatchEvent,
} from '../src/engine/index.ts';
import { boardFromMap, curatedIslands } from '../src/maps/index.ts';

/** A position on a curated island where one move sets off at least `min` bursts. */
function bigChain(min: number): {
  mapId: string;
  cells: { cell: number; owner: number; count: number }[];
  move: number;
  bursts: number;
  waves: number;
} {
  for (const map of curatedIslands) {
    const board = boardFromMap(map);
    const top = Math.max(...board.height);
    // Player 2 holds the summit, out of reach of any burst; player 1 fills the rest to the brim.
    const base = createPosition(board, { playerCount: 2, cells: [], played: [], rules: coreRules });
    const cells = [] as { cell: number; owner: number; count: number }[];
    for (let c = 0; c < board.cellCount; c++) {
      const limit = base.limit[c] as number;
      if (board.height[c] === top) cells.push({ cell: c, owner: 1, count: 1 });
      else if (limit > 0) cells.push({ cell: c, owner: 0, count: limit });
    }
    const s = createPosition(board, { playerCount: 2, cells, rules: coreRules });
    const buf = new Int32Array(board.cellCount);
    const n = legalMoves(s, buf);
    for (let i = 0; i < n; i++) {
      const copy = cloneMatch(s);
      const events: MatchEvent[] = [];
      const waves = applyMove(copy, buf[i] as number, events);
      const bursts = events.filter((e) => e.type === 'burst').length;
      if (bursts >= min && copy.winner < 0) {
        return { mapId: map.id, cells, move: buf[i] as number, bursts, waves };
      }
    }
  }
  throw new Error(`No chain of ${min} bursts found`);
}

/** Frame times of the page for `ms`, and the CPU time of each frame. */
const measureFrames = (ms: number) =>
  new Promise<{ frames: number[]; cpu: number[] }>((resolve) => {
    const frames: number[] = [];
    let last = performance.now();
    window.__atom.frameCpu();
    const end = performance.now() + ms;
    const loop = (t: number) => {
      frames.push(t - last);
      last = t;
      if (t < end) requestAnimationFrame(loop);
      else resolve({ frames: frames.slice(1), cpu: window.__atom.frameCpu() });
    };
    requestAnimationFrame((t) => {
      last = t;
      requestAnimationFrame(loop);
    });
  });

/** Prints the frame statistics; returns whether they hold the limits. */
function report(label: string, frames: number[], cpu: number[]): boolean {
  const sorted = [...frames].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const slow = frames.filter((f) => f > 25).length / Math.max(1, frames.length);
  const c = [...cpu].sort((a, b) => a - b);
  console.log(
    `${label}: ${frames.length} frames, median ${median.toFixed(1)} ms (${(1000 / Math.max(median, 0.001)).toFixed(0)} fps), 95th percentile ${p95.toFixed(1)} ms, ${(slow * 100).toFixed(1)}% over 25 ms; CPU per frame median ${(c[Math.floor(c.length / 2)] ?? 0).toFixed(1)} ms`,
  );
  return median <= 1000 / 58 && slow <= 0.05;
}

async function main(): Promise<void> {
  const training = process.argv.includes('--training');
  const chain = bigChain(51);
  if (!training) console.log(`${chain.mapId}: ${chain.bursts} bursts in ${chain.waves} waves`);
  const server = await createServer({
    server: { port: 5175, strictPort: false },
    logLevel: 'error',
  });
  await server.listen();
  const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5175/';
  const browser = await chromium.launch({
    args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=metal'],
  });
  let failed = false;
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    await page.goto(`${url}?tier=${process.env.TIER ?? 'high'}`);
    await page.waitForFunction(() => window.__atom !== undefined);
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return info && gl ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    });
    console.log(`GPU: ${gpu}`);
    if (/swiftshader|llvmpipe|software/i.test(gpu)) {
      console.log('No hardware GPU available to the browser: frame rate not measured.');
      process.exitCode = 2;
      return;
    }
    if (training) {
      await page.evaluate(async () => {
        const a = window.__atom;
        a.setQuality('high');
        const id = await a.ai.create('Perf');
        await a.ai.train(id);
        a.ai.setWatchSpeed(1);
        await a.ai.start();
      });
      // Training on every worker, a match on show.
      await page.waitForFunction(() => window.__atom.ai.status().watched !== null, null, {
        timeout: 120_000,
      });
      const workers = await page.evaluate(() => Math.max(1, navigator.hardwareConcurrency - 2));
      console.log(`training on ${workers} workers`);
      let ok = true;
      for (const speed of [1, 'max'] as const) {
        await page.evaluate((v) => window.__atom.ai.setWatchSpeed(v), speed);
        await page.waitForTimeout(1500);
        const r = await page.evaluate(measureFrames, 10_000);
        const st = await page.evaluate(() => window.__atom.ai.status());
        ok =
          report(
            `watching at ${speed === 1 ? '1×' : 'the maximum'} (${st.matches} matches trained)`,
            r.frames,
            r.cpu,
          ) && ok;
      }
      await page.evaluate(() => window.__atom.ai.pause());
      failed = !ok;
      if (failed) {
        console.error('Below 60 fps while training.');
        process.exitCode = 1;
      }
      return;
    }
    const result = await page.evaluate(async ({ mapId, cells, move }) => {
      const atom = window.__atom;
      atom.setQuality(
        (new URLSearchParams(location.search).get('tier') as 'high' | 'medium' | 'low' | null) ??
          'high',
      );
      atom.loadPosition(mapId, { playerCount: 2, cells });
      await atom.idle();
      // Let the page settle before measuring.
      await new Promise((r) => setTimeout(r, 1000));
      atom.setSpeed(1);
      const frames: number[] = [];
      let last = performance.now();
      let running = true;
      const loop = (t: number) => {
        frames.push(t - last);
        last = t;
        if (running) requestAnimationFrame(loop);
      };
      requestAnimationFrame((t) => {
        last = t;
        requestAnimationFrame(loop);
      });
      atom.frameCpu();
      const start = performance.now();
      await atom.play(move);
      running = false;
      return { frames: frames.slice(1), ms: performance.now() - start, cpu: atom.frameCpu() };
    }, chain);
    const sorted = [...result.frames].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const slow = result.frames.filter((f) => f > 25).length / Math.max(1, result.frames.length);
    const fps = 1000 / Math.max(median, 0.001);
    console.log(
      `${result.frames.length} frames over ${(result.ms / 1000).toFixed(1)} s: median ${median.toFixed(1)} ms (${fps.toFixed(0)} fps), 95th percentile ${p95.toFixed(1)} ms, ${(slow * 100).toFixed(1)}% over 25 ms`,
    );
    const cpu = [...result.cpu].sort((a, b) => a - b);
    console.log(
      `CPU per frame: median ${(cpu[Math.floor(cpu.length / 2)] ?? 0).toFixed(1)} ms, 95th percentile ${(cpu[Math.floor(cpu.length * 0.95)] ?? 0).toFixed(1)} ms, worst ${(cpu[cpu.length - 1] ?? 0).toFixed(1)} ms`,
    );
    failed = median > 1000 / 58 || slow > 0.05;
    if (failed) console.error('Below 60 fps during the chain.');
  } finally {
    await browser.close();
    await server.close();
  }
  if (failed) process.exitCode = 1;
}

await main();

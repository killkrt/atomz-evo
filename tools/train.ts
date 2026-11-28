/**
 * Headless AI training: `npm run train`. The same coordinator as the game, on
 * Node worker threads. Needs Node only: no installed package, no browser.
 *
 *   npm run train -- --out my-ai.json --minutes 30          a new AI
 *   npm run train -- --in my-ai.json --out my-ai.json --matches 50000
 *   npm run train -- --accept [--seed n]                    the M6 acceptance run
 *   npm run train -- --levels --in long.json --out src/ai/builtin.json
 *
 * Options:
 *   --in <file>        go on from a profile file (made here or exported from the game)
 *   --out <file>       where to write it; written at every checkpoint (default: --in, or ai.json)
 *   --name <text>      name of a new AI
 *   --seed <n>         seed of a new AI (default 1, the reference seed)
 *   --matches <n>      training matches to play in this run
 *   --minutes <m>      or minutes to train (stops at the next round after)
 *   --steps all        keep every step instead of five (the built-in AI's long run)
 *   --workers <n>      threads (default: the cores less one)
 *   --set k=v,…        a training setting for a new AI (experiments: lr, lambda, epsilon, …)
 *   --eval <b>,<s>     evaluation matches of a checkpoint: per bot, and against the latest step
 *                      (default 60,100; smaller only for tests)
 *   --accept           a new AI with the default settings for ACCEPT_MATCHES matches,
 *                      then the final evaluation and its checks; writes docs/ai-training-data.md
 *   --wide             with --accept or --in: also 3, 4 and 6 players, random islands, points mode
 *   --levels           pick the built-in levels from --in and measure them
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname } from 'node:path';
import { Coordinator, type StepResult } from '../src/ai/coordinator.ts';
import { mix32 } from '../src/ai/curriculum.ts';
import { netShape } from '../src/ai/encode.ts';
import { type EvalTask, evalTasks } from '../src/ai/evaluate.ts';
import {
  defaultSettings,
  matchesOf,
  newProfile,
  type Profile,
  type ProfileSettings,
  pickLevels,
  profileFromFile,
  profileToFile,
  type Step,
} from '../src/ai/profile.ts';
import { randomMapId } from '../src/maps/index.ts';
import { NodePool } from './train-pool.ts';

/** Training matches of the accept run: chosen so that training takes at most seven minutes. */
export const ACCEPT_MATCHES = 12_288;
const ACCEPT_FINAL = 600;
const SALT_FINAL_RANDOM = 0x2001;
const SALT_FINAL_GREEDY = 0x2002;

const args = process.argv.slice(2);
function opt(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
function flag(name: string): boolean {
  return args.includes(`--${name}`);
}

const t0 = performance.now();
const now = () => performance.now() / 1000;
const elapsed = () => (performance.now() - t0) / 1000;
const workers = Number(opt('workers') ?? Math.max(1, availableParallelism() - 1));
const pool = new NodePool(workers);

function settingsWith(patch: string | undefined): ProfileSettings {
  if (!patch) return defaultSettings;
  let s: ProfileSettings = defaultSettings;
  for (const kv of patch.split(',')) {
    const [k, raw] = kv.split('=');
    const v = Number(raw);
    switch (k) {
      case 'lr':
        s = { ...s, adam: { ...s.adam, rate: v } };
        break;
      case 'clip':
        s = { ...s, adam: { ...s.adam, clip: v } };
        break;
      case 'lambda':
      case 'epsilon':
      case 'drawValue':
      case 'turnsPerCell':
      case 'minTurns':
        s = { ...s, learn: { ...s.learn, [k]: v } };
        break;
      case 'round':
        s = { ...s, roundSize: v };
        break;
      case 'hidden':
        s = { ...s, shape: netShape(v, s.shape.rounds, s.shape.readout) };
        break;
      case 'rounds':
        s = { ...s, shape: netShape(s.shape.hidden, v, s.shape.readout) };
        break;
      case 'readout':
        s = { ...s, shape: netShape(s.shape.hidden, s.shape.rounds, v) };
        break;
      case 'small':
      case 'curated':
      case 'random':
      case 'smallMax':
      case 'points':
        s = { ...s, mix: { ...s.mix, [k]: v } };
        break;
      case 'two':
        s = {
          ...s,
          mix: {
            ...s.mix,
            players: [v, ...s.mix.players.slice(1)] as unknown as ProfileSettings['mix']['players'],
          },
        };
        break;
      case 'first':
        s = { ...s, checkpoints: { ...s.checkpoints, first: v } };
        break;
      case 'every':
        s = { ...s, checkpoints: { ...s.checkpoints, every: v } };
        break;
      default:
        throw new Error(`Unknown setting ${k}`);
    }
  }
  return s;
}

function save(p: Profile, file: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, profileToFile(p));
  renameSync(tmp, file);
}

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function logStep(r: StepResult, p: Profile): void {
  if (r.kind !== 'checkpoint' || !r.checkpoint) return;
  const c = r.checkpoint.checkpoint;
  console.log(
    `checkpoint ${String(c.matches).padStart(7)} matches  ${elapsed().toFixed(0).padStart(4)} s  random ${pct(c.vsRandom).padStart(6)}  greedy ${pct(c.vsGreedy).padStart(6)}  step ${c.vsStep < 0 ? '   -  ' : pct(c.vsStep).padStart(6)}  rating ${String(c.rating).padStart(5)}${r.checkpoint.step ? `  → step ${r.checkpoint.step.number}` : ''}  (kept ${p.steps.map((s) => s.number).join(' ')})`,
  );
}

/** Evaluation matches of a checkpoint: `--eval bots,step`, the defaults otherwise. */
function checkpointSize(): { bots: number; step: number } | undefined {
  const v = opt('eval');
  if (!v) return undefined;
  const [bots, step] = v.split(',').map(Number);
  return { bots: bots ?? 60, step: step ?? 100 };
}

async function train(p: Profile, file: string, until: (p: Profile) => boolean): Promise<void> {
  const c = new Coordinator(p, pool, now, checkpointSize());
  let lastLoss = 0;
  let rounds = 0;
  let matchesHere = 0;
  const start = elapsed();
  while (!until(p) || c.checkpointDue()) {
    const r = await c.step();
    if (r.kind === 'round') {
      lastLoss = r.loss;
      rounds++;
      matchesHere += r.matches.length;
    } else {
      logStep(r, p);
      save(p, file);
      if (until(p)) break;
    }
    if (rounds % 200 === 0 && r.kind === 'round')
      console.log(
        `  round ${p.round}  loss ${lastLoss.toFixed(4)}  ${(matchesHere / Math.max(1e-9, (elapsed() - start) / 60)).toFixed(0)} matches/min`,
      );
  }
  save(p, file);
  console.log(
    `trained ${matchesHere} matches in ${(elapsed() - start).toFixed(0)} s (${(matchesHere / Math.max(1e-9, (elapsed() - start) / 60)).toFixed(0)} matches/min)`,
  );
}

/** Spearman rank correlation between position and score. */
function rankCorrelation(scores: readonly number[]): number {
  const n = scores.length;
  if (n < 2) return 1;
  const order = scores.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const rank = new Array<number>(n);
  for (let k = 0; k < n; ) {
    let j = k;
    while (j + 1 < n && (order[j + 1] as { v: number }).v === (order[k] as { v: number }).v) j++;
    const r = (k + j) / 2;
    for (let q = k; q <= j; q++) rank[(order[q] as { i: number }).i] = r;
    k = j + 1;
  }
  const mean = (n - 1) / 2;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const a = i - mean;
    const b = (rank[i] as number) - mean;
    num += a * b;
    da += a * a;
    db += b * b;
  }
  return num / Math.sqrt(da * db);
}

interface Wide {
  readonly label: string;
  readonly random: number;
  readonly greedy: number;
  readonly games: number;
}

/** Results beyond the gate: more players, random islands, the points mode. */
async function wideMeasurements(c: Coordinator, params: Float32Array): Promise<Wide[]> {
  const out: Wide[] = [];
  const base = (opponent: 'random' | 'greedy', salt: number) => evalTasks(opponent, 60, salt);
  const variants: { label: string; f: (t: EvalTask, k: number) => EvalTask }[] = [
    { label: '3 players, curated', f: (t, k) => ({ ...t, players: 3, seat: k % 3 }) },
    { label: '4 players, curated', f: (t, k) => ({ ...t, players: 4, seat: k % 4 }) },
    {
      label: '6 players, curated',
      f: (t, k) => ({ ...t, players: 6, seat: k % 6, mapId: k % 2 ? 'terraces' : 'basin' }),
    },
    {
      label: '2 players, random islands',
      f: (t, k) => ({ ...t, mapId: randomMapId(mix32(77, k), 2) }),
    },
    { label: '2 players, points mode', f: (t) => ({ ...t, mode: 'points' }) },
    {
      label: '4 players, points mode',
      f: (t, k) => ({ ...t, players: 4, seat: k % 4, mode: 'points' }),
    },
  ];
  for (const v of variants) {
    const r = await c.measure(base('random', 0x3001).map(v.f), params, null);
    const g = await c.measure(base('greedy', 0x3002).map(v.f), params, null);
    out.push({
      label: v.label,
      random: r.wins / r.games,
      greedy: g.wins / g.games,
      games: r.games,
    });
    console.log(
      `  ${v.label}: random ${pct(r.wins / r.games)}, greedy ${pct(g.wins / g.games)} (${r.games} each)`,
    );
  }
  return out;
}

function writeTrainingData(
  p: Profile,
  final: { random: number; greedy: number },
  checks: string[],
  wide: Wide[],
  seconds: number,
) {
  const lines = [
    '# AI training data',
    '',
    `Written by \`npm run train -- --accept${p.seed !== 1 ? ` --seed ${p.seed}` : ''}\`. The reading of it is in [ai-training-report.md](ai-training-report.md).`,
    '',
    `Seed ${p.seed}; network ${p.settings.shape.hidden} units × ${p.settings.shape.rounds} rounds, readout ${p.settings.shape.readout}; ${matchesOf(p).toLocaleString('en')} training matches; ${workers} workers; ${seconds.toFixed(0)} s in all.`,
    '',
    '## Strength curve',
    '',
    'Each checkpoint: 60 two-player matches against each bot on the curated islands (fixed seeds), 100 against the latest step.',
    '',
    '| Matches | Time (s) | vs random | vs greedy | vs latest step | Rating | New step |',
    '| ------: | -------: | --------: | --------: | -------------: | -----: | -------: |',
    ...p.history.map(
      (c) =>
        `| ${c.matches} | ${c.seconds.toFixed(0)} | ${pct(c.vsRandom)} | ${pct(c.vsGreedy)} | ${c.vsStep < 0 ? '–' : pct(c.vsStep)} | ${c.rating} | ${c.step < 0 ? '' : c.step} |`,
    ),
    '',
    '## Final evaluation',
    '',
    `${ACCEPT_FINAL} two-player classic matches against each bot (six curated islands × both seats × 50 seeds): **${pct(final.random)}** against random, **${pct(final.greedy)}** against greedy.`,
    '',
    ...checks.map((c) => `- ${c}`),
    '',
  ];
  if (wide.length > 0) {
    lines.push(
      '## Beyond the gate',
      '',
      '| Matches | vs random | vs greedy | Games each |',
      '| --- | ---: | ---: | ---: |',
    );
    for (const w of wide)
      lines.push(`| ${w.label} | ${pct(w.random)} | ${pct(w.greedy)} | ${w.games} |`);
    lines.push(
      '',
      'With n players a seat that plays as well as the others wins 1/n of the matches.',
      '',
    );
  }
  writeFileSync(opt('data') ?? 'docs/ai-training-data.md', lines.join('\n'));
}

async function accept(): Promise<number> {
  const seed = Number(opt('seed') ?? 1);
  const p = newProfile(`accept-${seed}`, `Accept ${seed}`, seed, settingsWith(opt('set')));
  const file = opt('out') ?? `train-runs/accept-${seed}.json`;
  const target = Number(opt('matches') ?? ACCEPT_MATCHES);
  await train(p, file, (q) => matchesOf(q) >= target);
  const trainSeconds = elapsed();
  const c = new Coordinator(p, pool, now);
  const r = await c.measure(evalTasks('random', ACCEPT_FINAL, SALT_FINAL_RANDOM), p.params, null);
  const g = await c.measure(evalTasks('greedy', ACCEPT_FINAL, SALT_FINAL_GREEDY), p.params, null);
  const final = { random: r.wins / r.games, greedy: g.wins / g.games };
  const scores = p.history.map((h) => ((h.vsRandom + h.vsGreedy) / 2) * 100);
  const avg: number[] = [];
  for (let i = 0; i + 2 < scores.length; i++)
    avg.push(((scores[i] as number) + (scores[i + 1] as number) + (scores[i + 2] as number)) / 3);
  let worstFall = 0;
  let peak = -Infinity;
  for (const a of avg) {
    peak = Math.max(peak, a);
    worstFall = Math.max(worstFall, peak - a);
  }
  const rho = rankCorrelation(scores);
  const ok = {
    random: final.random >= 0.95,
    greedy: final.greedy >= 0.6,
    checkpoints: p.history.length >= 10,
    fall: worstFall <= 5,
    rho: rho >= 0.8,
    time: trainSeconds <= 7 * 60,
    command: true,
  };
  const checks = [
    `${ok.random ? 'PASS' : 'FAIL'} against random: ${pct(final.random)} (at least 95%)`,
    `${ok.greedy ? 'PASS' : 'FAIL'} against greedy: ${pct(final.greedy)} (at least 60%)`,
    `${ok.checkpoints ? 'PASS' : 'FAIL'} checkpoints: ${p.history.length} (at least 10)`,
    `${ok.fall ? 'PASS' : 'FAIL'} the score averaged over three checkpoints falls by at most ${worstFall.toFixed(1)} points from its best (at most 5)`,
    `${ok.rho ? 'PASS' : 'FAIL'} rank correlation of checkpoint order and score: ${rho.toFixed(3)} (at least 0.8)`,
    `${ok.time ? 'PASS' : 'FAIL'} training time: ${trainSeconds.toFixed(0)} s (at most 420)`,
  ];
  const gate = elapsed();
  checks.push(
    `${gate <= 9 * 60 ? 'PASS' : 'FAIL'} whole command, final evaluation included: ${gate.toFixed(0)} s (at most 540)`,
  );
  const wide = flag('wide') ? await wideMeasurements(c, p.params) : [];
  const total = elapsed();
  ok.command = gate <= 9 * 60;
  for (const line of checks) console.log(line);
  if (!opt('data') && seed === 1 && !opt('set') && !opt('matches'))
    writeTrainingData(p, final, checks, wide, total);
  else if (opt('data')) writeTrainingData(p, final, checks, wide, total);
  const pass = Object.values(ok).every(Boolean);
  console.log(pass ? 'ACCEPT: PASS' : 'ACCEPT: FAIL');
  return pass ? 0 : 1;
}

async function levels(): Promise<number> {
  const inFile = opt('in');
  if (!inFile) throw new Error('--levels needs --in');
  const p = profileFromFile(readFileSync(inFile, 'utf8'));
  const picked = pickLevels(p.steps, p.lowest);
  if (picked.length < 5) throw new Error(`Only ${picked.length} steps to pick from`);
  console.log(
    `levels: steps ${picked.map((s) => s.number).join(', ')} of ${p.chain + 1} (${p.steps.length} kept)`,
  );
  const c = new Coordinator(p, pool, now);
  const rows: string[] = [];
  const greedy: number[] = [];
  const below: number[] = [];
  const vs = async (a: Step, opponent: 'random' | 'greedy') =>
    c.measure(evalTasks(opponent, 200, 0x4001), a.params, null);
  for (let i = 0; i < picked.length; i++) {
    const s = picked[i] as Step;
    const g = await vs(s, 'greedy');
    const r = await vs(s, 'random');
    greedy.push(g.wins / g.games);
    let shown = '–';
    if (i > 0) {
      const prev = picked[i - 1] as Step;
      const m = await c.measure(evalTasks('step', 200, 0x4002), s.params, prev.params);
      below.push(m.wins / m.games);
      shown = pct(m.wins / m.games);
    }
    rows.push(
      `| ${i + 1} | ${s.number} | ${s.matches.toLocaleString('en')} | ${s.rating} | ${pct(r.wins / r.games)} | ${pct(g.wins / g.games)} | ${shown} |`,
    );
    console.log(rows[rows.length - 1]);
  }
  // The widest margin over greedy the long run reached, from every step's own checkpoint.
  const best = Math.max(...p.steps.map((s) => s.vsGreedy));
  const top = greedy[greedy.length - 1] ?? 0;
  const checks = [
    `${below.every((b) => b >= 0.6) ? 'PASS' : 'FAIL'} every level beats the one below in at least 60% of 200 matches (${below.map(pct).join(', ')})`,
    `${top >= 0.6 && top >= best - 0.05 ? 'PASS' : 'FAIL'} level 5 against greedy: ${pct(top)} in 200 matches (best of any step at its checkpoint: ${pct(best)} in 60; at least 60%)`,
    `${(greedy[0] ?? 1) < 0.5 ? 'PASS' : 'FAIL'} level 1 loses most matches to greedy: it wins ${pct(greedy[0] ?? 0)}`,
  ];
  const out = opt('out');
  if (out) {
    const levelsProfile: Profile = {
      ...p,
      id: 'builtin',
      name: 'Built-in',
      steps: picked,
      keepAll: false,
    };
    save(levelsProfile, out);
  }
  console.log(
    `\nTrained ${matchesOf(p).toLocaleString('en')} matches in ${(p.seconds / 60).toFixed(0)} min; ${p.chain + 1} steps in the chain.`,
  );
  console.log('| Level | Step | Matches | Rating | vs random | vs greedy | vs level below |');
  console.log('| ----: | ---: | ------: | -----: | --------: | --------: | -------------: |');
  for (const r of rows) console.log(r);
  for (const line of checks) console.log(line);
  return checks.every((l) => l.startsWith('PASS')) ? 0 : 1;
}

async function main(): Promise<number> {
  if (flag('accept')) return accept();
  if (flag('levels')) return levels();
  const inFile = opt('in');
  const out = opt('out') ?? inFile ?? 'ai.json';
  let p: Profile;
  if (inFile && existsSync(inFile)) {
    p = profileFromFile(readFileSync(inFile, 'utf8'));
    console.log(
      `${p.name}: ${matchesOf(p)} matches, ${p.seconds.toFixed(0)} s trained, ${p.steps.length} steps kept`,
    );
  } else {
    const seed = Number(opt('seed') ?? 1);
    p = newProfile(
      `ai-${seed}-${Date.now().toString(36)}`,
      opt('name') ?? 'AI',
      seed,
      settingsWith(opt('set')),
      opt('steps') === 'all',
    );
  }
  if (opt('steps') === 'all') p.keepAll = true;
  const startMatches = matchesOf(p);
  const matches = opt('matches');
  const minutes = opt('minutes');
  const stopAt = elapsed() + (minutes ? Number(minutes) * 60 : Infinity);
  const target = matches ? startMatches + Number(matches) : Infinity;
  if (!matches && !minutes) throw new Error('Say how long: --matches or --minutes');
  await train(p, out, (q) => matchesOf(q) >= target || elapsed() >= stopAt);
  if (flag('wide')) await wideMeasurements(new Coordinator(p, pool, now), p.params);
  console.log(
    `wrote ${out}: ${matchesOf(p)} matches, ${p.steps.length} steps kept (${p.steps.map((s) => s.number).join(' ')})`,
  );
  return 0;
}

const code = await main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  return 2;
});
await pool.close();
process.exit(code);

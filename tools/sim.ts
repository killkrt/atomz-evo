/**
 * Balance lab: `npm run sim`. Plays thousands of bot matches on every curated
 * island and on random islands, for each burst threshold, spell frequency and
 * rule variant under study, and writes the tables to `docs/balance-data.md`.
 *
 * Options:
 *   --matches <n>   matches per configuration (default 200)
 *   --out <file>    where to write the report (default docs/balance-data.md)
 *
 * Every configuration plays the same seeds, so two rule variants are compared
 * on the same random islands and the same bot dice.
 */

import { writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { BotKind } from '../src/bots/index.ts';
import { defaultRules, type MatchRules, SPELLS, type SpellKind } from '../src/engine/index.ts';
import { curatedIslands } from '../src/maps/index.ts';
import type { MatchConfig, MatchResult } from './sim-core.ts';
import type { SimReply, SimTask } from './sim-worker.ts';

const args = process.argv.slice(2);
function option(name: string, fallback: string): string {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
}
const MATCHES = Number(option('matches', '200'));
const OUT = option('out', 'docs/balance-data.md');
const TURN_LIMIT = 1500;
const CHUNK = 20;

const MAPS = [...curatedIslands.map((m) => m.id), 'random'];
const MAP_NAMES: Record<string, string> = Object.fromEntries([
  ...curatedIslands.map((m) => [m.id, m.name]),
  ['random', 'Random islands'],
]);

function rules(patch: Partial<MatchRules>): MatchRules {
  return { ...defaultRules, ...patch };
}

function config(map: string, players: number, r: MatchRules, bots?: BotKind[]): MatchConfig {
  return {
    map,
    players,
    rules: r,
    bots: bots ?? new Array<BotKind>(players).fill('greedy'),
    turnLimit: TURN_LIMIT,
  };
}

function keyOf(c: MatchConfig): string {
  return JSON.stringify(c);
}

function spellsLabel(interval: number): string {
  return interval === 0 ? 'off' : `every ${interval}`;
}

interface Row {
  readonly cells: readonly string[];
  readonly config: MatchConfig;
}

interface Table {
  readonly title: string;
  readonly about: string;
  readonly head: readonly string[];
  readonly rows: readonly Row[];
  readonly stats: (s: Stats, c: MatchConfig) => readonly string[];
  readonly statsHead: readonly string[];
}

// ------------------------------------------------------------ statistics

interface Stats {
  matches: number;
  turns: number[];
  unresolved: number;
  winsBySeat: number[];
  spawned: number;
  expired: number;
  claimed: Record<SpellKind, number>;
  claimedByWinner: Record<SpellKind, number>;
  /** Claims made in decided matches, the base of the claimer win share. */
  claimedDecided: Record<SpellKind, number>;
  cutPawns: number;
  /** Matches won before every player had played twice. */
  early: number;
  /** Matches won on points, and their turns. */
  onPoints: number;
  pointsTurns: number[];
}

function summarise(results: readonly MatchResult[], players: number): Stats {
  const s: Stats = {
    matches: results.length,
    turns: results.map((r) => r.turns).sort((a, b) => a - b),
    unresolved: 0,
    winsBySeat: new Array(players).fill(0),
    spawned: 0,
    expired: 0,
    claimed: Object.fromEntries(SPELLS.map((k) => [k, 0])) as Record<SpellKind, number>,
    claimedByWinner: Object.fromEntries(SPELLS.map((k) => [k, 0])) as Record<SpellKind, number>,
    claimedDecided: Object.fromEntries(SPELLS.map((k) => [k, 0])) as Record<SpellKind, number>,
    cutPawns: 0,
    early: 0,
    onPoints: 0,
    pointsTurns: [],
  };
  for (const r of results) {
    if (r.winner < 0) s.unresolved++;
    else s.winsBySeat[r.winner] = (s.winsBySeat[r.winner] as number) + 1;
    s.spawned += r.spawned;
    s.expired += r.expired;
    s.cutPawns += r.cutPawns;
    if (r.winner >= 0 && r.turns <= 2 * players) s.early++;
    if (r.onPoints) {
      s.onPoints++;
      s.pointsTurns.push(r.turns);
    }
    for (const k of SPELLS) {
      s.claimed[k] += r.claimed[k];
      s.claimedByWinner[k] += r.claimedByWinner[k];
      if (r.winner >= 0) s.claimedDecided[k] += r.claimed[k];
    }
  }
  s.pointsTurns.sort((a, b) => a - b);
  return s;
}

const pct = (n: number, d: number) => (d === 0 ? '–' : `${Math.round((100 * n) / d)}%`);
const quantile = (sorted: readonly number[], q: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
const per = (n: number, d: number) => (d === 0 ? '–' : (n / d).toFixed(1));

function lengthCells(s: Stats): string[] {
  const turns = (q: number) => {
    const t = quantile(s.turns, q);
    return t >= TURN_LIMIT ? `${TURN_LIMIT}+` : String(t);
  };
  return [turns(0.5), turns(0.9), pct(s.unresolved, s.matches)];
}

function seatCells(s: Stats): string {
  const decided = s.matches - s.unresolved;
  return s.winsBySeat.map((w) => pct(w, decided)).join(' / ');
}

/** Share of the claims of a spell made by the player who went on to win, among decided matches. */
function claimerWins(s: Stats, k: SpellKind): string {
  return s.claimedDecided[k] === 0 ? '–' : pct(s.claimedByWinner[k], s.claimedDecided[k]);
}

// ------------------------------------------------------------ the tables

/** The remedy for long matches that the first table backs: spells expire after 3 rounds and speed up. */
function remedy(players: number): Partial<MatchRules> {
  return { spellLifetime: 3 * players, spellRamp: 60 };
}

const tables: Table[] = [];

function sumClaims(s: Stats): number {
  return SPELLS.reduce((n, k) => n + s.claimed[k], 0);
}

{
  const variants: { label: string; patch: (players: number) => Partial<MatchRules> }[] = [
    { label: 'spells off', patch: () => ({ spellInterval: 0 }) },
    { label: 'none', patch: () => ({}) },
    { label: 'expire after 3 rounds', patch: (p) => ({ spellLifetime: 3 * p }) },
    { label: 'expire after 6 rounds', patch: (p) => ({ spellLifetime: 6 * p }) },
    { label: 'ramp every 60', patch: () => ({ spellRamp: 60 }) },
    { label: 'expire 3 rounds + ramp 60', patch: remedy },
    { label: 'expire 6 rounds + ramp 60', patch: (p) => ({ spellLifetime: 6 * p, spellRamp: 60 }) },
  ];
  const rows: Row[] = [];
  for (const map of MAPS)
    for (const players of [2, 4])
      for (const v of variants)
        rows.push({
          cells: [MAP_NAMES[map] as string, String(players), v.label],
          config: config(map, players, rules(v.patch(players))),
        });
  tables.push({
    title: 'Long matches, and spells that stay or expire',
    about:
      'Greedy bots, threshold `over`, spells every 8 turns at the start. "none" is the current rule: a spell stays until someone claims it. Candidates: spells vanish after 3 or 6 rounds (a round is one turn per player), so spells nobody wants stop filling the map; a ramp, where the mean gap between spells halves every 60 turns (never below one turn); and both. "spells off" shows the islands without spells.',
    head: ['Map', 'Players', 'Remedy'],
    rows,
    statsHead: [
      'Median turns',
      '90th pct',
      'Not resolved',
      'Spells claimed',
      'Spells expired',
      'Pawns lost to cuts',
    ],
    stats: (s) => [
      ...lengthCells(s),
      per(sumClaims(s), s.matches),
      per(s.expired, s.matches),
      per(s.cutPawns, s.matches),
    ],
  });
}

{
  const rows: Row[] = [];
  for (const map of MAPS)
    for (const players of [2, 4])
      for (const interval of [16, 12, 8, 4])
        rows.push({
          cells: [MAP_NAMES[map] as string, String(players), spellsLabel(interval)],
          config: config(map, players, rules({ spellInterval: interval, ...remedy(players) })),
        });
  tables.push({
    title: 'Spell frequency',
    about:
      'Greedy bots, threshold `over`, with the remedy above (spells expire after 3 rounds, ramp every 60). The frequency is the mean number of turns between two spells at the start of the match.',
    head: ['Map', 'Players', 'Spells'],
    rows,
    statsHead: ['Median turns', '90th pct', 'Not resolved', 'Spells claimed', 'Wins by seat'],
    stats: (s) => [...lengthCells(s), per(sumClaims(s), s.matches), seatCells(s)],
  });
}

{
  const rows: Row[] = [];
  for (const map of MAPS)
    for (const players of [2, 3, 4])
      for (const threshold of ['over', 'at'] as const)
        rows.push({
          cells: [MAP_NAMES[map] as string, String(players), threshold],
          config: config(map, players, rules({ threshold, ...remedy(players) })),
        });
  tables.push({
    title: 'Burst threshold',
    about:
      'Greedy bots, spells every 8 turns with the remedy. `over`: a cell bursts when its pawns exceed its outlets (current rule); `at`: as soon as they equal them. "Over in 2 rounds": share of matches won before every player has played twice.',
    head: ['Map', 'Players', 'Threshold'],
    rows,
    statsHead: ['Median turns', '90th pct', 'Not resolved', 'Over in 2 rounds', 'Wins by seat'],
    stats: (s) => [...lengthCells(s), pct(s.early, s.matches), seatCells(s)],
  });
}

{
  const rows: Row[] = [];
  for (const players of [2, 3, 4, 6])
    for (const spells of [false, true])
      for (const map of MAPS) {
        if (players > 4 && !['terraces', 'archipelago', 'random'].includes(map)) continue;
        rows.push({
          cells: [MAP_NAMES[map] as string, String(players), spells ? 'every 8 + remedy' : 'off'],
          config: config(map, players, rules(spells ? remedy(players) : { spellInterval: 0 })),
        });
      }
  tables.push({
    title: 'First-player advantage',
    about:
      'Greedy bots, threshold `over`. Share of decided matches won by each seat, seat 1 first. With equal bots an even split is 50% for two players, 33% for three, 25% for four, 17% for six; with 200 matches a seat share is within about ±7 points of its true value (±5 for four players).',
    head: ['Map', 'Players', 'Spells'],
    rows,
    statsHead: ['Decided', 'Wins by seat'],
    stats: (s) => [String(s.matches - s.unresolved), seatCells(s)],
  });
}

{
  const rows: Row[] = [];
  for (const map of MAPS)
    for (const skipWithTwo of [true, false])
      rows.push({
        cells: [MAP_NAMES[map] as string, skipWithTwo ? 'yes' : 'no'],
        config: config(map, 2, rules({ skipWithTwo, ...remedy(2) })),
      });
  tables.push({
    title: 'Skip in two-player matches',
    about:
      'Two greedy bots, spells every 8 turns with the remedy. With two players, Skip gives its claimer a second turn in a row. "Claimer wins": among decided matches, the share of the claims of a spell made by the player who went on to win; 50% means claiming it does not decide matches.',
    head: ['Map', 'Skip with two'],
    rows,
    statsHead: [
      'Median turns',
      'Not resolved',
      'Wins by seat',
      ...SPELLS.map((k) => `Claimer wins: ${k}`),
    ],
    stats: (s) => [
      lengthCells(s)[0] as string,
      lengthCells(s)[2] as string,
      seatCells(s),
      ...SPELLS.map((k) => claimerWins(s, k)),
    ],
  });
}

{
  const rows: Row[] = [];
  for (const map of MAPS)
    for (const bots of [
      ['greedy', 'random'],
      ['random', 'greedy'],
    ] as BotKind[][])
      rows.push({
        cells: [MAP_NAMES[map] as string, bots.join(' vs ')],
        config: config(map, 2, rules(remedy(2)), bots),
      });
  tables.push({
    title: 'Reference bots',
    about:
      'Threshold `over`, spells every 8 turns with the remedy. The greedy bot should beat the random one.',
    head: ['Map', 'Seats'],
    rows,
    statsHead: ['Median turns', 'Not resolved', 'Wins by seat'],
    stats: (s) => [lengthCells(s)[0] as string, lengthCells(s)[2] as string, seatCells(s)],
  });
}

{
  const rows: Row[] = [];
  for (const map of MAPS)
    for (const players of [2, 3, 4, 6]) {
      if (players > 4 && !['terraces', 'archipelago', 'random'].includes(map)) continue;
      for (const mode of ['classic', 'points'] as const)
        rows.push({
          cells: [MAP_NAMES[map] as string, String(players), mode],
          config: config(map, players, rules({ mode, ...remedy(players) })),
        });
    }
  tables.push({
    title: 'Points mode',
    about:
      'Greedy bots, the game rules (threshold `over`, spells every 8 turns, expiring after 3 rounds and coming faster every 60 turns). In the points mode the first player to capture as many enemy pawns as the island holds at rest wins too (concept §3.6); the target is each island\'s own. "Won on points" is the share of all matches; "Median turn on points" is the median turn of the matches won on points. The greedy bot does not play for points, so real players may reach the target sooner.',
    head: ['Map', 'Players', 'Mode'],
    rows,
    statsHead: [
      'Median turns',
      '90th pct',
      'Not resolved',
      'Won on points',
      'Median turn on points',
      'Wins by seat',
    ],
    stats: (s, c) => [
      ...lengthCells(s),
      c.rules.mode === 'points' ? pct(s.onPoints, s.matches) : '–',
      c.rules.mode === 'points' && s.pointsTurns.length > 0
        ? String(quantile(s.pointsTurns, 0.5))
        : '–',
      seatCells(s),
    ],
  });
}

// ------------------------------------------------------------ running

async function runAll(configs: MatchConfig[]): Promise<Map<string, MatchResult[]>> {
  const results = new Map<string, MatchResult[]>();
  const tasks: SimTask[] = [];
  for (const c of configs) {
    results.set(keyOf(c), []);
    for (let from = 1; from <= MATCHES; from += CHUNK) {
      const seeds: number[] = [];
      for (let s = from; s < Math.min(MATCHES + 1, from + CHUNK); s++) seeds.push(s);
      tasks.push({ id: tasks.length, config: c, seeds });
    }
  }
  const total = tasks.length;
  let next = 0;
  let done = 0;
  const threads = Math.max(1, availableParallelism() - 1);
  const started = Date.now();
  await Promise.all(
    Array.from({ length: threads }, async () => {
      const worker = new Worker(new URL('./sim-worker.ts', import.meta.url));
      worker.setMaxListeners(0);
      try {
        while (next < total) {
          const task = tasks[next++] as SimTask;
          const reply = await new Promise<SimReply>((resolve, reject) => {
            const fail = (e: Error) => reject(e);
            worker.once('error', fail);
            worker.once('message', (m: SimReply) => {
              worker.off('error', fail);
              resolve(m);
            });
            worker.postMessage(task);
          });
          (results.get(keyOf(task.config)) as MatchResult[]).push(...reply.results);
          done++;
          if (done % 50 === 0 || done === total) {
            const s = Math.round((Date.now() - started) / 1000);
            process.stdout.write(`\r  ${done}/${total} batches, ${s} s`);
          }
        }
      } finally {
        await worker.terminate();
      }
    }),
  );
  process.stdout.write('\n');
  return results;
}

function markdownTable(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

async function main(): Promise<void> {
  const unique = new Map<string, MatchConfig>();
  for (const t of tables) for (const r of t.rows) unique.set(keyOf(r.config), r.config);
  const configs = [...unique.values()];
  console.log(
    `balance lab: ${configs.length} configurations × ${MATCHES} matches on ${Math.max(1, availableParallelism() - 1)} threads`,
  );
  const started = Date.now();
  const results = await runAll(configs);
  const seconds = Math.round((Date.now() - started) / 1000);

  const parts: string[] = [
    '# Atomz Evo — Balance lab data',
    '',
    `> Generated by \`npm run sim -- --matches ${MATCHES}\`: ${configs.length} configurations, ${MATCHES} matches each, ${(configs.length * MATCHES).toLocaleString('en')} matches in ${seconds} s. Do not edit by hand; the reading of these numbers is in [balance-report.md](balance-report.md).`,
    '',
    `Every match is played by reference bots (\`src/bots/\`). A match that reaches ${TURN_LIMIT} turns counts as not resolved; its turns count as ${TURN_LIMIT} in the medians. Win shares are taken over decided matches. Maps: ${MAPS.map((m) => MAP_NAMES[m]).join(', ')}; random islands are a new island for every match, the same ones for every variant.`,
  ];
  for (const t of tables) {
    const rows = t.rows.map((r) => {
      const res = results.get(keyOf(r.config)) as MatchResult[];
      return [...r.cells, ...t.stats(summarise(res, r.config.players), r.config)];
    });
    parts.push(
      '',
      `## ${t.title}`,
      '',
      t.about,
      '',
      markdownTable([...t.head, ...t.statsHead], rows),
    );
  }
  await writeFile(OUT, `${parts.join('\n')}\n`);
  console.log(`balance lab: wrote ${OUT} in ${seconds} s`);
}

await main();

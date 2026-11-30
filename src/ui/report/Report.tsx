import { motion } from 'motion/react';
import { Dialog as Radix } from 'radix-ui';
import { type ReactNode, useMemo, useState } from 'react';
import { controller } from '../../app/controller.ts';
import { playerColors } from '../../app/palette.ts';
import type { MatchRecord } from '../../app/record.ts';
import { useHud } from '../../app/store.ts';
import { strings } from '../../app/strings.ts';
import { SPELLS } from '../../engine/index.ts';
import { Button } from '../kit/Button.tsx';
import { Icon, SpellIcon } from '../kit/Icon.tsx';
import { PlayerDot } from '../kit/PlayerDot.tsx';
import {
  CHART,
  niceStep,
  PAD,
  PlayerLines,
  PlayerReadout,
  sampleTurns,
  TurnFrame,
} from './charts.tsx';
import { HeatMap } from './HeatMap.tsx';

/**
 * The match report: infographics of the match so far, full screen over the
 * board, which shows through drained of its colour. It opens from the match
 * bar at any time (the bots and the timer wait while it is open) and by itself
 * once a match is won, with the ways on from there.
 */
export function Report() {
  const open = useHud((s) => s.reportOpen);
  const over = useHud((s) => s.phase === 'over');
  return (
    <Radix.Root
      open={open}
      onOpenChange={(o) => {
        if (!o) controller.closeReport();
      }}
    >
      <Radix.Portal>
        <Radix.Overlay className="report-field fixed inset-0 z-30 data-[state=open]:animate-scrim-in" />
        <Radix.Content
          data-testid="report"
          data-over={over || undefined}
          aria-describedby={undefined}
          className="report-scroll fixed inset-0 z-30 overflow-y-auto scroll-pt-32 scroll-pb-20 text-night-ink outline-none"
          onOpenAutoFocus={(e) => {
            const main = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(
              '[data-autofocus]',
            );
            if (main) {
              e.preventDefault();
              // Without scrolling: the report opens at its top, whatever its main action.
              main.focus({ preventScroll: true });
            }
          }}
        >
          <ReportBody over={over} />
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

function ReportBody({ over }: { over: boolean }) {
  // Drawn again whenever the record changes (a move shown while the report is open).
  useHud((s) => s.recordVersion);
  const hud = useHud();
  const record = controller.matchRecord;
  const island = controller.board;
  const alive = controller.match?.alive ?? null;
  const [cursor, setCursor] = useState<number | null>(null);
  if (!record || !island) return null;
  const turns = Math.max(0, record.history.length - 1);
  const shown = cursor === null ? turns : Math.min(cursor, turns);
  const players = record.players;
  const eliminated = hud.eliminated;
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="flex min-h-full flex-col"
    >
      <Header over={over} turns={turns} players={players} />
      <div className="mx-auto flex w-full max-w-[1240px] flex-col px-5 pt-4 pb-10 sm:px-8">
        {over && <Verdict />}
        <Figures record={record} turns={turns} />
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Section
            index={1}
            title={strings.report.territory}
            note={strings.report.territoryNote}
            className="lg:col-span-8"
            turn={shown}
          >
            <Territory
              record={record}
              turns={turns}
              cursor={cursor}
              onCursor={setCursor}
              shown={shown}
              eliminated={eliminated}
            />
          </Section>
          <Section
            index={2}
            title={strings.report.heat}
            note={strings.report.heatNote}
            className="lg:col-span-4"
            chip={strings.report.allTurns}
          >
            <HeatMap island={island} heat={record.heat} alive={alive} />
          </Section>
          <Section
            index={3}
            title={strings.report.captured}
            note={strings.report.capturedNote}
            className="lg:col-span-6"
            turn={shown}
          >
            <Captured
              record={record}
              turns={turns}
              cursor={cursor}
              onCursor={setCursor}
              shown={shown}
              eliminated={eliminated}
              target={hud.mode === 'points' ? hud.target : null}
            />
          </Section>
          <Section
            index={4}
            title={strings.report.instability}
            note={strings.report.instabilityNote}
            className="lg:col-span-6"
            turn={shown}
          >
            <Instability
              record={record}
              turns={turns}
              cursor={cursor}
              onCursor={setCursor}
              shown={shown}
            />
          </Section>
          <Section
            index={5}
            title={strings.report.chains}
            note={strings.report.chainsNote}
            className="lg:col-span-12"
            turn={shown}
          >
            <Chains record={record} turns={turns} cursor={cursor} onCursor={setCursor} />
          </Section>
          <Section index={6} title={strings.report.players} className="lg:col-span-12">
            <Players record={record} />
          </Section>
        </div>
      </div>
      {over && <Actions />}
    </motion.div>
  );
}

/** The top of the report: what it is, which island, where the match stands, and the way back. */
function Header({ over, turns, players }: { over: boolean; turns: number; players: number }) {
  const { islandName, mode, current, seats } = useHud();
  return (
    <header className="sticky top-0 z-10 border-b border-night-line bg-[rgb(12_19_17/0.94)] backdrop-blur-md">
      <div className="mx-auto flex max-w-[1240px] items-start justify-between gap-4 px-5 pt-5 pb-4 sm:px-8 sm:pt-6">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-caption font-semibold uppercase tracking-[0.18em] text-night-soft">
            <span
              aria-hidden="true"
              className={`inline-block size-1.5 rounded-full ${over ? 'bg-night-soft' : 'bg-[#7ee0b5]'}`}
            />
            {over ? strings.report.final : strings.report.live}
            <span aria-hidden="true" className="text-night-faint">
              /
            </span>
            {strings.report.kicker}
          </p>
          <Radix.Title className="mt-1.5 text-headline font-bold tracking-tight">
            {strings.report.heading(islandName)}
          </Radix.Title>
          <p className="mt-0.5 text-small text-night-soft tabular-nums">
            {strings.report.meta(turns, players, mode)}
            {!over && seats.length > 0 && (
              <>
                {' · '}
                <span className="inline-flex items-center gap-1 align-middle">
                  <PlayerDot player={current} size={11} />
                  {strings.report.toPlay(strings.playerName(current))}
                </span>
              </>
            )}
          </p>
        </div>
        <Radix.Close asChild>
          <button
            type="button"
            data-testid="report-close"
            data-autofocus={over ? undefined : true}
            aria-label={over ? strings.report.closeOver : strings.report.close}
            title={over ? strings.report.closeOver : strings.report.close}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-night-soft ring-1 ring-night-line hover:bg-white/8 hover:text-night-ink focus-visible:outline-night-ink"
          >
            <Icon name="close" />
          </button>
        </Radix.Close>
      </div>
    </header>
  );
}

/** Who won and how, at the end of a match. */
function Verdict() {
  const { winner, winReason, turn } = useHud();
  if (winner < 0) return null;
  return (
    <section
      data-testid="victory"
      aria-labelledby="victory-heading"
      className="mb-2 flex flex-wrap items-center gap-5 border-y border-night-line py-6"
    >
      <span
        className="grid size-[76px] place-items-center rounded-full ring-1 ring-night-line"
        style={{
          background: `radial-gradient(circle at 50% 50%, ${playerColors[winner]}2e, transparent 70%)`,
        }}
      >
        <PlayerDot player={winner} size={42} />
      </span>
      <div className="min-w-0">
        <h2
          id="victory-heading"
          className="text-[44px] leading-[48px] font-extrabold tracking-[-0.035em]"
        >
          {strings.wins(strings.playerName(winner))}
        </h2>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-body text-night-soft">
          <span
            data-testid="win-reason"
            data-reason={winReason ?? undefined}
            className="inline-flex rounded-full px-2.5 py-0.5 text-small font-semibold text-night-ink ring-1 ring-night-line"
          >
            {winReason ? strings.winReason[winReason] : ''}
          </span>
          {strings.afterTurns(turn)}
        </p>
      </div>
    </section>
  );
}

/** The headline numbers of the match. */
function Figures({ record, turns }: { record: MatchRecord; turns: number }) {
  const longest = record.chains.reduce<(typeof record.chains)[number] | null>(
    (a, c) => (a === null || c.waves > a.waves ? c : a),
    null,
  );
  const largest = record.chains.reduce<(typeof record.chains)[number] | null>(
    (a, c) => (a === null || c.bursts > a.bursts ? c : a),
    null,
  );
  const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
  const where = (c: { turn: number; player: number } | null) =>
    c ? strings.report.onTurn(c.turn, strings.playerName(c.player)) : strings.report.none;
  const f = strings.report.figures;
  const items: { id: string; label: string; value: string; sub?: string }[] = [
    { id: 'turns', label: f.turns, value: String(turns) },
    { id: 'bursts', label: f.bursts, value: String(sum(record.bursts)) },
    {
      id: 'longest',
      label: f.longest,
      value: String(longest?.waves ?? 0),
      sub: longest ? `${strings.report.waves(longest.waves)} · ${where(longest)}` : where(null),
    },
    {
      id: 'largest',
      label: f.largest,
      value: String(largest?.bursts ?? 0),
      sub: largest ? `${strings.report.burstsOf(largest.bursts)} · ${where(largest)}` : where(null),
    },
    {
      id: 'captured',
      label: f.captured,
      value: String(sum(record.captured)),
      ...(record.lostToCuts > 0 ? { sub: strings.report.lost(record.lostToCuts) } : {}),
    },
    {
      id: 'spells',
      label: f.spells,
      value: String(sum(record.claims)),
      ...(record.pulverized > 0 ? { sub: strings.report.pulverized(record.pulverized) } : {}),
    },
  ];
  return (
    <dl className="mt-4 grid grid-cols-2 border-night-line sm:grid-cols-3 xl:grid-cols-6">
      {items.map((it) => (
        <div
          key={it.id}
          data-testid={`figure-${it.id}`}
          data-value={it.value}
          className="flex min-w-0 flex-col gap-1 border-t border-night-line py-4 pr-4"
        >
          <dt className="text-caption font-semibold uppercase tracking-[0.14em] text-night-faint">
            {it.label}
          </dt>
          <dd className="report-figure m-0 text-night-ink">{it.value}</dd>
          <dd className="m-0 min-h-[18px] truncate text-small text-night-soft">{it.sub ?? ''}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A card of the report: a number, a title, a note, and the turn it shows. */
function Section({
  index,
  title,
  note,
  turn,
  chip,
  className = '',
  children,
}: {
  index: number;
  title: string;
  note?: string;
  turn?: number;
  /** A chip instead of the turn shown, for a card that does not follow the turn cursor. */
  chip?: string;
  className?: string;
  children: ReactNode;
}) {
  const id = `report-section-${index}`;
  return (
    <section
      aria-labelledby={id}
      className={`flex min-w-0 flex-col rounded-card bg-night-raised p-4 ring-1 ring-night-line sm:p-5 ${className}`}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={id} className="flex items-baseline gap-2.5 text-lead font-semibold">
            <span className="text-caption font-semibold tabular-nums tracking-[0.12em] text-night-faint">
              {String(index).padStart(2, '0')}
            </span>
            {title}
          </h3>
          {note && <p className="mt-0.5 text-small text-night-soft">{note}</p>}
        </div>
        {(turn !== undefined || chip) && (
          <span className="shrink-0 rounded-full px-2.5 py-0.5 text-caption font-semibold uppercase tracking-[0.1em] tabular-nums text-night-soft ring-1 ring-night-line">
            {chip ?? strings.report.cursor(turn ?? 0)}
          </span>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

interface TurnChartProps {
  record: MatchRecord;
  turns: number;
  cursor: number | null;
  onCursor: (turn: number | null) => void;
}

/** The share of the island each player holds, stacked, turn by turn. */
function Territory({
  record,
  turns,
  cursor,
  onCursor,
  shown,
  eliminated,
}: TurnChartProps & { shown: number; eliminated: readonly boolean[] }) {
  const players = record.players;
  const at = useMemo(() => sampleTurns(turns), [turns]);
  const share = (t: number, p: number) => {
    const b = record.boards[t];
    return b && b.alive > 0 ? (b.cells[p] ?? 0) / b.alive : 0;
  };
  const now = Array.from({ length: players }, (_, p) => Math.round(share(shown, p) * 100));
  const label = strings.report.territoryLabel(
    now.map((v, p) => `${strings.playerName(p)} ${v}%`).join(', '),
  );
  return (
    <>
      <div className="mb-2">
        <PlayerReadout values={now} format={(v) => `${v}%`} eliminated={eliminated} />
      </div>
      <TurnFrame
        turns={turns}
        yMax={1}
        yTicks={[0, 0.25, 0.5, 0.75, 1]}
        yFormat={(v) => `${Math.round(v * 100)}%`}
        height={220}
        cursor={cursor}
        onCursor={onCursor}
        label={label}
        testId="territory-chart"
      >
        {({ x, y }) => {
          const base = at.map(() => 0);
          const bands: ReactNode[] = [];
          for (let p = 0; p < players; p++) {
            const lower = base.slice();
            const upper = at.map((t, i) => (base[i] as number) + share(t, p));
            for (let i = 0; i < at.length; i++) base[i] = upper[i] as number;
            const top = at.map((t, i) => `${x(t).toFixed(1)},${y(upper[i] as number).toFixed(1)}`);
            const bottom = at
              .map((t, i) => `${x(t).toFixed(1)},${y(lower[i] as number).toFixed(1)}`)
              .reverse();
            bands.push(
              <g key={p} data-testid={`territory-band-${p}`}>
                <path
                  d={`M${top.join('L')}L${bottom.join('L')}Z`}
                  fill={playerColors[p]}
                  fillOpacity={0.3}
                />
                <path
                  d={`M${top.join('L')}`}
                  fill="none"
                  stroke={CHART.field}
                  strokeWidth={3}
                  strokeLinejoin="round"
                />
                <path
                  d={`M${top.join('L')}`}
                  fill="none"
                  stroke={playerColors[p]}
                  strokeWidth={1.6}
                  strokeLinejoin="round"
                />
              </g>,
            );
          }
          return bands;
        }}
      </TurnFrame>
    </>
  );
}

/** Enemy pawns each player has captured, turn by turn; the target in the points mode. */
function Captured({
  record,
  turns,
  cursor,
  onCursor,
  shown,
  eliminated,
  target,
}: TurnChartProps & { shown: number; eliminated: readonly boolean[]; target: number | null }) {
  const players = record.players;
  const at = useMemo(() => sampleTurns(turns), [turns]);
  const series = Array.from({ length: players }, (_, p) => record.history.map((h) => h[p] ?? 0));
  const best = Math.max(1, ...record.captured);
  const top = Math.max(best, target ?? 0);
  const yStep = niceStep(top, 4);
  const yMax = Math.ceil(top / yStep) * yStep;
  const ticks: number[] = [];
  for (let v = 0; v <= yMax; v += yStep) ticks.push(v);
  const now = series.map((s) => s[shown] ?? 0);
  return (
    <>
      <div className="mb-2">
        <PlayerReadout values={now} eliminated={eliminated} />
      </div>
      <TurnFrame
        turns={turns}
        yMax={yMax}
        yTicks={ticks}
        height={200}
        cursor={cursor}
        onCursor={onCursor}
        label={strings.chartDescription(
          record.captured.map((v, p) => `${strings.playerName(p)} ${v}`).join(', '),
        )}
        testId="captured-chart"
      >
        {(s) => (
          <>
            {target !== null && (
              <g data-testid="chart-target">
                <line
                  x1={PAD.left}
                  x2={s.W - PAD.right}
                  y1={s.y(target)}
                  y2={s.y(target)}
                  stroke="rgb(233 240 234 / 0.6)"
                  strokeWidth={1}
                  strokeDasharray="3 4"
                />
                <text
                  x={PAD.left + 6}
                  y={s.y(target) - 6}
                  className="fill-night-ink text-[11px] font-semibold"
                >
                  {strings.chartTarget(target)}
                </text>
              </g>
            )}
            <PlayerLines
              series={series}
              turns={at}
              scales={s}
              eliminated={eliminated}
              testIdPrefix="chart-line-"
            />
          </>
        )}
      </TurnFrame>
    </>
  );
}

/** Cells one pawn away from bursting, as a share of the island. */
function Instability({
  record,
  turns,
  cursor,
  onCursor,
  shown,
}: TurnChartProps & { shown: number }) {
  const at = useMemo(() => sampleTurns(turns), [turns]);
  const pct = (t: number) => {
    const b = record.boards[t];
    return b && b.alive > 0 ? (b.unstable / b.alive) * 100 : 0;
  };
  let peak = 0;
  let peakTurn = 0;
  for (let t = 0; t <= turns; t++) {
    const v = pct(t);
    if (v > peak) {
      peak = v;
      peakTurn = t;
    }
  }
  const yMax = Math.max(10, Math.ceil(peak / 10) * 10);
  const yStep = niceStep(yMax, 4);
  const ticks: number[] = [];
  for (let v = 0; v <= yMax; v += yStep) ticks.push(v);
  const now = Math.round(pct(shown));
  return (
    <>
      <div className="mb-2 flex items-baseline gap-3">
        <span className="text-title font-semibold tabular-nums">{now}%</span>
        <span className="text-small text-night-soft">
          {strings.report.peak(Math.round(peak), peakTurn)}
        </span>
      </div>
      <TurnFrame
        turns={turns}
        yMax={yMax}
        yTicks={ticks}
        yFormat={(v) => `${v}%`}
        height={200}
        cursor={cursor}
        onCursor={onCursor}
        label={strings.report.instabilityLabel(now, Math.round(peak))}
        testId="instability-chart"
      >
        {({ x, y }) => {
          const pts = at.map((t) => `${x(t).toFixed(1)},${y(pct(t)).toFixed(1)}`);
          const floor = y(0).toFixed(1);
          const first = x(at[0] ?? 0).toFixed(1);
          const last = x(at.at(-1) ?? 0).toFixed(1);
          return (
            <>
              <path
                d={`M${first},${floor}L${pts.join('L')}L${last},${floor}Z`}
                fill={CHART.ember}
                fillOpacity={0.14}
              />
              <path
                d={`M${pts.join('L')}`}
                fill="none"
                stroke={CHART.ember}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {peak > 0 && (
                <circle
                  cx={x(peakTurn)}
                  cy={y(peak)}
                  r={4.5}
                  fill={CHART.ember}
                  stroke={CHART.field}
                  strokeWidth={2}
                />
              )}
            </>
          );
        }}
      </TurnFrame>
    </>
  );
}

/** Every chain reaction along the turns, as a seismograph: one bar per move, its bursts. */
function Chains({ record, turns, cursor, onCursor }: TurnChartProps) {
  const chains = record.chains;
  const biggest = chains.reduce((a, c) => Math.max(a, c.bursts), 0);
  const yMax = Math.max(4, Math.ceil(biggest / niceStep(biggest, 4)) * niceStep(biggest, 4));
  const yStep = niceStep(yMax, 4);
  const ticks: number[] = [];
  for (let v = 0; v <= yMax; v += yStep) ticks.push(v);
  const record0 = chains.find((c) => c.bursts === biggest) ?? null;
  const atCursor = cursor !== null ? chains.find((c) => c.turn === cursor) : undefined;
  const pick = atCursor ?? null;
  return (
    <>
      <p className="mb-2 min-h-[18px] text-small text-night-soft tabular-nums">
        {pick ? (
          <span className="inline-flex items-center gap-1.5">
            <PlayerDot player={pick.player} size={11} />
            <span className="font-semibold text-night-ink">{strings.playerName(pick.player)}</span>
            {` · ${strings.report.burstsOf(pick.bursts)} · ${strings.report.waves(pick.waves)}`}
          </span>
        ) : record0 && biggest > 0 ? (
          `${strings.report.figures.largest}: ${strings.report.burstsOf(biggest)} · ${strings.report.onTurn(record0.turn, strings.playerName(record0.player))}`
        ) : (
          strings.report.none
        )}
      </p>
      <TurnFrame
        turns={turns}
        yMax={yMax}
        yTicks={ticks}
        height={170}
        cursor={cursor}
        onCursor={onCursor}
        label={strings.report.chainsLabel(chains.length, biggest)}
        testId="chains-chart"
      >
        {({ W, x, y }) => {
          const span = Math.max(1, turns);
          const slot = (W - PAD.left - PAD.right) / span;
          const bw = Math.max(1.5, Math.min(7, slot * 0.62));
          const floor = y(0);
          return chains.map((c) => {
            const h = Math.max(1.5, floor - y(c.bursts));
            const lit = cursor === null || cursor === c.turn;
            return (
              <rect
                key={`${c.turn}-${c.player}`}
                x={x(c.turn) - bw / 2}
                y={floor - h}
                width={bw}
                height={h}
                rx={Math.min(2, bw / 2)}
                fill={playerColors[c.player]}
                opacity={lit ? 1 : 0.4}
              />
            );
          });
        }}
      </TurnFrame>
    </>
  );
}

/** One row per player: how they stand, and what they did. */
function Players({ record }: { record: MatchRecord }) {
  const { winner, outOnTurn, pawns, points, seats } = useHud();
  const last = record.boards.at(-1);
  const head = 'pb-2 pr-3 text-caption font-semibold uppercase tracking-[0.12em] text-night-faint';
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table
        className="w-full min-w-[640px] border-collapse whitespace-nowrap text-small"
        data-testid="summary-table"
      >
        <thead>
          <tr className="text-left">
            <th scope="col" className={head}>
              {strings.columnPlayer}
            </th>
            <th scope="col" className={head}>
              {strings.columnResult}
            </th>
            <th scope="col" className={`${head} text-right`}>
              {strings.report.columnCells}
            </th>
            <th scope="col" className={`${head} text-right`}>
              {strings.columnPawns}
            </th>
            <th scope="col" className={`${head} text-right`}>
              {strings.columnCaptured}
            </th>
            <th scope="col" className={`${head} text-right`}>
              {strings.report.columnBursts}
            </th>
            <th scope="col" className={`${head} text-right`}>
              {strings.report.columnBest}
            </th>
            <th scope="col" className={head}>
              {strings.columnSpells}
            </th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: record.players }, (_, p) => {
            const best = record.best(p);
            const cells = last?.cells[p] ?? 0;
            const share = last && last.alive > 0 ? cells / last.alive : 0;
            const bot = seats[p] !== undefined && seats[p] !== 'human';
            const isAi = bot && seats[p] !== 'random' && seats[p] !== 'greedy';
            return (
              <tr
                // biome-ignore lint/suspicious/noArrayIndexKey: one row per seat
                key={p}
                data-testid={`summary-row-${p}`}
                data-captured={points[p] ?? 0}
                className="border-t border-night-line"
              >
                <th scope="row" className="py-2.5 pr-3 text-left font-semibold">
                  <span className="flex items-center gap-2">
                    <PlayerDot player={p} size={13} />
                    {strings.playerName(p)}
                    {bot && (
                      <span className="rounded-full px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide text-night-soft ring-1 ring-night-line">
                        {isAi ? strings.aiTag : strings.botTag}
                      </span>
                    )}
                  </span>
                </th>
                <td className="py-2.5 pr-3 text-night-soft">
                  {p === winner
                    ? strings.resultWinner
                    : (outOnTurn[p] ?? -1) >= 0
                      ? strings.resultOut(outOnTurn[p] as number)
                      : strings.resultIn}
                </td>
                <td className="py-2.5 pr-3 text-right tabular-nums">
                  <span className="inline-flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="relative hidden h-1 w-10 overflow-hidden rounded-full bg-white/8 lg:inline-block"
                    >
                      <span
                        className="absolute inset-y-0 left-0 rounded-full"
                        style={{ width: `${share * 100}%`, background: playerColors[p] }}
                      />
                    </span>
                    {cells}
                  </span>
                </td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{pawns[p] ?? 0}</td>
                <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                  {points[p] ?? 0}
                </td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{record.bursts[p] ?? 0}</td>
                <td className="py-2.5 pr-3 text-right tabular-nums text-night-soft">
                  {best.bursts > 0 ? (
                    <>
                      <span className="font-semibold text-night-ink">{best.bursts}</span>
                      {` · ${strings.report.waves(best.waves)}`}
                    </>
                  ) : (
                    '–'
                  )}
                </td>
                <td className="py-2.5">
                  <span className="flex items-center gap-1.5" data-spells={record.claims[p] ?? 0}>
                    {(record.claims[p] ?? 0) === 0 && <span className="text-night-faint">–</span>}
                    {SPELLS.map((k) => {
                      const n = record.claimsByKind[p]?.[k] ?? 0;
                      if (n === 0) return null;
                      return (
                        <span key={k} className="inline-flex items-center gap-0.5 tabular-nums">
                          <SpellIcon spell={k} size={18} />
                          <span className="sr-only">{strings.spellName(k)}</span>
                          {n}
                        </span>
                      );
                    })}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Closes the report, then goes on to another screen once it is gone: a screen
 * leaving while the report's modal layer is still up never finishes its exit.
 */
function leave(go: () => void): void {
  controller.closeReport();
  requestAnimationFrame(() => requestAnimationFrame(go));
}

/** The ways on from a match that is over, in view wherever the report is scrolled to. */
function Actions() {
  return (
    <footer className="sticky bottom-0 z-10 mt-auto border-t border-night-line bg-[rgb(12_19_17/0.94)] backdrop-blur-md">
      <div className="mx-auto flex max-w-[1240px] flex-wrap justify-end gap-2 px-5 py-3 sm:px-8">
        <Button
          variant="quiet"
          className="!text-night-ink hover:!bg-white/8 max-sm:px-3"
          data-testid="summary-menu"
          onClick={() => leave(() => controller.quit())}
        >
          {strings.mainMenu}
        </Button>
        <Button
          className="!bg-white/6 !text-night-ink !ring-night-line hover:!bg-white/12 max-sm:px-4"
          data-testid="summary-new-match"
          onClick={() => leave(() => controller.showSetup())}
        >
          {strings.newMatch}
        </Button>
        <Button
          variant="primary"
          className="!bg-night-ink !text-night hover:!bg-white max-sm:px-4 sm:min-w-[160px]"
          data-testid="play-again"
          data-autofocus
          onClick={() => controller.restart()}
        >
          <span className="contents max-sm:hidden">
            <Icon name="restart" />
          </span>
          {strings.playAgain}
        </Button>
      </div>
    </footer>
  );
}

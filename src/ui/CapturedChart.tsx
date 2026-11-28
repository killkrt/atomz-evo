import { useLayoutEffect, useRef, useState } from 'react';
import { playerColors, playerSymbols } from '../app/palette.ts';
import { strings } from '../app/strings.ts';
import { SYMBOL_PATHS } from '../render/symbols.ts';

const PAD = { left: 34, right: 22, top: 14, bottom: 34 };

/** A round step for the axis: 1, 2, 5, 10, 20, 50 … giving about `ticks` divisions. */
function niceStep(max: number, ticks: number): number {
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  for (const m of [1, 2, 5, 10]) if (raw <= m * mag) return m * mag;
  return 10 * mag;
}

/**
 * Enemy pawns captured over the turns, one line per player in their colour,
 * ending in their symbol (concept §3.7). In the points mode a dashed line marks
 * the target. Drawn in code as SVG; the numbers are also in the table beside it.
 */
export function CapturedChart({
  history,
  players,
  target,
  title = strings.capturedChartTitle,
  descriptionOf = strings.chartDescription,
  testId = 'captured-chart',
  height = 180,
  eliminated,
  current = -1,
}: {
  history: readonly (readonly number[])[];
  players: number;
  target: number | null;
  title?: string;
  descriptionOf?: (rows: string) => string;
  testId?: string;
  /** Height in pixels. */
  height?: number;
  /** Players out of the match: their lines are drawn first, fainter and dashed. */
  eliminated?: readonly boolean[];
  /** The player to play: drawn last, so a line on top of theirs never hides it. */
  current?: number;
}) {
  const H = height;
  // Drawn at the width it is shown at, so its text keeps the size of the interface's.
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(400);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(240, Math.round(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const turns = Math.max(1, history.length - 1);
  const final = history.at(-1) ?? [];
  const top = Math.max(1, ...final.map((v) => v ?? 0), target ?? 0);
  const yStep = niceStep(top, 4);
  const yMax = Math.ceil(top / yStep) * yStep;
  const xStep = niceStep(turns, 5);
  const x = (t: number) => PAD.left + (t / turns) * (W - PAD.left - PAD.right);
  const y = (v: number) => H - PAD.bottom - (v / yMax) * (H - PAD.top - PAD.bottom);
  // Long matches: one point in every few turns keeps the path light; the last turn is always kept.
  const every = Math.max(1, Math.floor(history.length / 160));
  const paths = Array.from({ length: players }, (_, p) => {
    const pts: string[] = [];
    for (let t = 0; t < history.length; t += every)
      pts.push(`${x(t).toFixed(1)},${y(history[t]?.[p] ?? 0).toFixed(1)}`);
    const last = history.length - 1;
    if (last % every !== 0)
      pts.push(`${x(last).toFixed(1)},${y(history[last]?.[p] ?? 0).toFixed(1)}`);
    return `M${pts.join('L')}`;
  });
  const description = descriptionOf(
    final.map((v, p) => `${strings.playerName(p)} ${v ?? 0}`).join(', '),
  );
  // Out players first, the player to play last: the one that matters most is never hidden.
  const order = Array.from({ length: players }, (_, p) => p).sort((a, b) => rank(a) - rank(b));
  function rank(p: number): number {
    if (p === current) return 2;
    return eliminated?.[p] ? 0 : 1;
  }
  const yTicks: number[] = [];
  for (let v = 0; v <= yMax; v += yStep) yTicks.push(v);
  // Round turns along the axis, and the last turn at its end; a round one too close to it gives way.
  const xTicks: number[] = [];
  for (let t = 0; t < turns - xStep * 0.4; t += xStep) xTicks.push(t);
  xTicks.push(turns);

  return (
    <figure className="m-0" ref={ref}>
      <figcaption className="mb-1 text-small font-semibold">{title}</figcaption>
      <svg
        role="img"
        aria-label={description}
        data-testid={testId}
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block overflow-visible"
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(v)}
              y2={y(v)}
              stroke="rgb(34 48 44 / 0.1)"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 8}
              y={y(v) + 4}
              textAnchor="end"
              className="fill-ink-soft text-[11px] tabular-nums"
            >
              {v}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text
            key={t}
            x={x(t)}
            y={H - 18}
            textAnchor="middle"
            className="fill-ink-soft text-[11px] tabular-nums"
          >
            {t}
          </text>
        ))}
        {target !== null && (
          <g data-testid="chart-target">
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(target)}
              y2={y(target)}
              stroke="rgb(34 48 44 / 0.55)"
              strokeWidth={1.2}
              strokeDasharray="4 4"
            />
            <text x={PAD.left + 4} y={y(target) - 5} className="fill-ink text-[11px] font-semibold">
              {strings.chartTarget(target)}
            </text>
          </g>
        )}
        {order.map((p) => {
          const d = paths[p] as string;
          const out = eliminated?.[p] === true;
          return (
            <g
              key={p}
              data-testid={`chart-line-${p}`}
              data-final={final[p] ?? 0}
              opacity={out ? 0.5 : 1}
            >
              {/* A darker edge under every line, so light colours read on the light panel. */}
              <path
                d={d}
                fill="none"
                stroke="rgb(34 48 44 / 0.35)"
                strokeWidth={4.2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={d}
                fill="none"
                stroke={playerColors[p]}
                strokeWidth={2.6}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={out ? '5 4' : undefined}
              />
            </g>
          );
        })}
        {order.map((p) => {
          const v = final[p] ?? 0;
          const symbol = playerSymbols[p] ?? 'circle';
          return (
            <path
              key={p}
              opacity={eliminated?.[p] ? 0.5 : 1}
              d={SYMBOL_PATHS[symbol]}
              transform={`translate(${x(turns) - 7.5} ${y(v ?? 0) - 7.5}) scale(0.625)`}
              fill={playerColors[p]}
              stroke="rgb(34 48 44 / 0.55)"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
          );
        })}
        <text
          x={(PAD.left + W - PAD.right) / 2}
          y={H - 2}
          textAnchor="middle"
          className="fill-ink-soft text-[11px]"
        >
          {strings.capturedChartAxis}
        </text>
      </svg>
    </figure>
  );
}

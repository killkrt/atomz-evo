/**
 * The charts of the match report, drawn in code as SVG (no charting library).
 * They share one turn axis and one turn cursor: pointing at, or dragging
 * along, any of them marks the same turn on all of them, and each says what it
 * shows at that turn. Without a cursor they show the latest turn, so nothing
 * depends on hover.
 */

import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { playerColors, playerSymbols } from '../../app/palette.ts';
import { strings } from '../../app/strings.ts';
import { SYMBOL_PATHS } from '../../render/symbols.ts';

/** Room for the axis labels round the plot. */
export const PAD = { left: 40, right: 18, top: 12, bottom: 28 };

/** The ink of the report's dark field, for the parts of a chart that are not data. */
export const CHART = {
  grid: 'rgb(233 240 234 / 0.07)',
  axis: 'rgb(233 240 234 / 0.18)',
  cursor: 'rgb(233 240 234 / 0.55)',
  /** The field behind the plots: the ring round marks and the gap between bands. */
  field: '#101917',
  /** The one hue of the instability chart and of the hot spots: embers. */
  ember: '#ff8a4c',
};

/** A round step for an axis: 1, 2, 5, 10, 20, 50 … giving about `ticks` divisions. */
export function niceStep(max: number, ticks: number): number {
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  for (const m of [1, 2, 5, 10]) if (raw <= m * mag) return m * mag;
  return 10 * mag;
}

/** The width an element is shown at, kept up to date. */
export function useWidth(min = 240): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(560);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(min, Math.round(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return [ref, w];
}

/** The turns a long match is drawn at: every few turns, the first and last always. */
export function sampleTurns(turns: number, most = 260): number[] {
  const every = Math.max(1, Math.ceil((turns + 1) / most));
  const out: number[] = [];
  for (let t = 0; t <= turns; t += every) out.push(t);
  if (out.at(-1) !== turns) out.push(turns);
  return out;
}

export interface Scales {
  readonly W: number;
  readonly H: number;
  readonly x: (turn: number) => number;
  readonly y: (value: number) => number;
}

/**
 * The frame of a chart along the turns: hairline grid, axis labels, and the
 * turn cursor. `children` draws the data with the scales it is given.
 */
export function TurnFrame({
  turns,
  yMax,
  yTicks,
  yFormat = (v) => String(v),
  height,
  cursor,
  onCursor,
  label,
  testId,
  children,
}: {
  turns: number;
  yMax: number;
  yTicks: readonly number[];
  yFormat?: (v: number) => string;
  height: number;
  cursor: number | null;
  onCursor: (turn: number | null) => void;
  label: string;
  testId?: string;
  children: (s: Scales) => ReactNode;
}) {
  const [ref, W] = useWidth();
  const H = height;
  const span = Math.max(1, turns);
  const plotW = W - PAD.left - PAD.right;
  const x = (t: number) => PAD.left + (t / span) * plotW;
  const y = (v: number) => H - PAD.bottom - (v / Math.max(1e-9, yMax)) * (H - PAD.top - PAD.bottom);
  const xStep = niceStep(span, Math.max(2, Math.floor(plotW / 90)));
  const xTicks: number[] = [];
  for (let t = 0; t < span - xStep * 0.4; t += xStep) xTicks.push(t);
  xTicks.push(span);
  const at = (clientX: number, el: Element) => {
    const r = el.getBoundingClientRect();
    const k = (clientX - r.left - PAD.left) / Math.max(1, plotW);
    return Math.round(Math.min(1, Math.max(0, k)) * span);
  };
  return (
    <div ref={ref} className="relative">
      <svg
        role="img"
        aria-label={label}
        data-testid={testId}
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block touch-pan-y overflow-visible"
        onPointerMove={(e) => onCursor(at(e.clientX, e.currentTarget))}
        onPointerDown={(e) => onCursor(at(e.clientX, e.currentTarget))}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') onCursor(null);
        }}
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(v)}
              y2={y(v)}
              stroke={v === 0 ? CHART.axis : CHART.grid}
              strokeWidth={1}
            />
            <text
              x={PAD.left - 10}
              y={y(v) + 3.5}
              textAnchor="end"
              className="fill-night-faint text-[10.5px] tabular-nums"
            >
              {yFormat(v)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <g key={t}>
            <line
              x1={x(t)}
              x2={x(t)}
              y1={H - PAD.bottom}
              y2={H - PAD.bottom + 4}
              stroke={CHART.axis}
            />
            <text
              x={x(t)}
              y={H - PAD.bottom + 17}
              textAnchor="middle"
              className="fill-night-faint text-[10.5px] tabular-nums"
            >
              {t}
            </text>
          </g>
        ))}
        {children({ W, H, x, y })}
        {cursor !== null && (
          <line
            data-testid={testId ? `${testId}-cursor` : undefined}
            x1={x(cursor)}
            x2={x(cursor)}
            y1={PAD.top - 4}
            y2={H - PAD.bottom}
            stroke={CHART.cursor}
            strokeWidth={1}
          />
        )}
      </svg>
    </div>
  );
}

/** A player's symbol at a point of a chart, ringed in the field colour. */
export function SymbolMark({
  player,
  cx,
  cy,
  size = 14,
  opacity = 1,
}: {
  player: number;
  cx: number;
  cy: number;
  size?: number;
  opacity?: number;
}) {
  const symbol = playerSymbols[player] ?? 'circle';
  const k = size / 24;
  return (
    <path
      opacity={opacity}
      d={SYMBOL_PATHS[symbol]}
      transform={`translate(${cx - size / 2} ${cy - size / 2}) scale(${k})`}
      fill={playerColors[player]}
      stroke={CHART.field}
      strokeWidth={2 / k}
      strokeLinejoin="round"
      paintOrder="stroke"
    />
  );
}

/**
 * Lines along the turns, one per player in their colour, each ringed in the
 * field colour so crossings stay readable, ending in the player's symbol.
 */
export function PlayerLines({
  series,
  turns,
  scales,
  eliminated,
  testIdPrefix,
}: {
  /** series[p][t]: the value of player p after turn t. */
  series: readonly (readonly number[])[];
  turns: readonly number[];
  scales: Scales;
  eliminated: readonly boolean[];
  /** Test id of each line's group, followed by the player's index. */
  testIdPrefix?: string;
}) {
  const { x, y } = scales;
  const order = series.map((_, p) => p).sort((a, b) => rank(a) - rank(b));
  function rank(p: number): number {
    return eliminated[p] ? 0 : 1;
  }
  const last = turns.at(-1) ?? 0;
  return (
    <>
      {order.map((p) => {
        const s = series[p] ?? [];
        const d = `M${turns.map((t) => `${x(t).toFixed(1)},${y(s[t] ?? 0).toFixed(1)}`).join('L')}`;
        const out = eliminated[p] === true;
        return (
          <g
            key={p}
            data-testid={testIdPrefix ? `${testIdPrefix}${p}` : undefined}
            data-final={s[last] ?? 0}
            opacity={out ? 0.45 : 1}
          >
            <path
              d={d}
              fill="none"
              stroke={CHART.field}
              strokeWidth={5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={d}
              fill="none"
              stroke={playerColors[p]}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={out ? '5 4' : undefined}
            />
          </g>
        );
      })}
      {order.map((p) => (
        <SymbolMark
          key={p}
          player={p}
          cx={x(last)}
          cy={y(series[p]?.[last] ?? 0)}
          opacity={eliminated[p] ? 0.45 : 1}
        />
      ))}
    </>
  );
}

/** The values of every player at one turn, as a row of marks and numbers: the chart's legend. */
export function PlayerReadout({
  values,
  format = (v) => String(v),
  eliminated,
}: {
  values: readonly number[];
  format?: (v: number) => string;
  eliminated: readonly boolean[];
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {values.map((v, p) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: one entry per seat
          key={p}
          className={`flex items-center gap-1.5 text-small ${eliminated[p] ? 'opacity-50' : ''}`}
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="-2 -2 28 28">
            <path
              d={SYMBOL_PATHS[playerSymbols[p] ?? 'circle']}
              fill={playerColors[p]}
              stroke={CHART.field}
              strokeWidth={2}
            />
          </svg>
          <span className="text-night-soft">{strings.playerShort(p)}</span>
          <span className="font-semibold tabular-nums text-night-ink">{format(v)}</span>
        </li>
      ))}
    </ul>
  );
}

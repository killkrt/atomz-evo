import { useMemo } from 'react';
import { strings } from '../../app/strings.ts';
import type { Island } from '../../maps/index.ts';

/** Half width and half height of a block top in the drawing, and the height of one level. */
const W = 10;
const H = 5;
const LEVEL = 6;
const BASE = 3;

/**
 * The heat scale, from a cell that never burst to the hottest: dark slate
 * through embers to a pale flame. One warm run of hues, with its scale below.
 */
const STOPS: readonly [number, readonly [number, number, number]][] = [
  [0, [46, 60, 56]],
  [0.25, [122, 58, 40]],
  [0.6, [255, 138, 76]],
  [1, [255, 228, 170]],
];

export function heatColour(k: number): string {
  const v = Math.min(1, Math.max(0, k));
  for (let i = 1; i < STOPS.length; i++) {
    const [b, cb] = STOPS[i] as (typeof STOPS)[number];
    const [a, ca] = STOPS[i - 1] as (typeof STOPS)[number];
    if (v <= b) {
      const t = (v - a) / (b - a);
      const ch = (j: number) =>
        Math.round((ca[j] as number) + ((cb[j] as number) - (ca[j] as number)) * t);
      return `rgb(${ch(0)} ${ch(1)} ${ch(2)})`;
    }
  }
  return 'rgb(255 228 170)';
}

/**
 * The island drawn small, as the default camera sees it, each cell's top in
 * the colour of how often it burst. Scenery is drawn dark; a pulverized cell
 * is left as an outline.
 */
export function HeatMap({
  island,
  heat,
  alive,
}: {
  island: Island;
  heat: Int32Array;
  alive: Uint8Array | null;
}) {
  let max = 0;
  for (const v of heat) max = Math.max(max, v);
  const drawn = useMemo(() => layout(island), [island]);
  return (
    <figure className="m-0 flex min-h-0 flex-1 flex-col">
      <svg
        role="img"
        aria-label={strings.report.heatLabel(max)}
        data-testid="heat-map"
        data-max={max}
        viewBox={`${drawn.box.x} ${drawn.box.y} ${drawn.box.w} ${drawn.box.h}`}
        className="block max-h-[280px] min-h-[160px] w-full flex-1"
        preserveAspectRatio="xMidYMid meet"
      >
        {drawn.blocks.map((b) => {
          const gone = b.cell >= 0 && alive !== null && alive[b.cell] === 0;
          const v = b.cell >= 0 ? (heat[b.cell] ?? 0) : 0;
          const top =
            b.cell < 0 ? 'rgb(26 36 33)' : gone ? 'none' : heatColour(max > 0 ? v / max : 0);
          return (
            <g key={b.key}>
              {!gone && (
                <>
                  <polygon points={b.left} fill="rgb(16 24 22)" />
                  <polygon points={b.right} fill="rgb(22 32 29)" />
                </>
              )}
              <polygon
                points={b.top}
                fill={top}
                stroke={gone ? 'rgb(233 240 234 / 0.25)' : 'rgb(12 19 17 / 0.6)'}
                strokeWidth={gone ? 0.8 : 0.5}
                strokeDasharray={gone ? '1.5 1.5' : undefined}
              />
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-3 flex items-center gap-2 text-caption text-night-faint tabular-nums">
        <span>{strings.report.heatScale.cold}</span>
        <span
          aria-hidden="true"
          className="h-1.5 flex-1 rounded-full"
          style={{
            background: `linear-gradient(90deg, ${[0, 0.25, 0.6, 1].map((k) => heatColour(k)).join(', ')})`,
          }}
        />
        <span>{strings.report.heatScale.hot(max)}</span>
      </figcaption>
    </figure>
  );
}

interface Block {
  readonly key: string;
  readonly cell: number;
  readonly top: string;
  readonly left: string;
  readonly right: string;
}

function layout(island: Island): {
  blocks: Block[];
  box: { x: number; y: number; w: number; h: number };
} {
  const tiles = [...island.tiles].sort((a, b) => a.x + a.z - (b.x + b.z) || a.height - b.height);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const p = (x: number, y: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };
  const blocks = tiles.map((t) => {
    const cx = (t.x - t.z) * W;
    const cy = (t.x + t.z) * H - t.height * LEVEL;
    const drop = t.height * LEVEL + BASE;
    return {
      key: `${t.x},${t.z}`,
      cell: t.scenery === null ? t.cell : -1,
      top: [p(cx, cy - H), p(cx + W, cy), p(cx, cy + H), p(cx - W, cy)].join(' '),
      left: [p(cx - W, cy), p(cx, cy + H), p(cx, cy + H + drop), p(cx - W, cy + drop)].join(' '),
      right: [p(cx + W, cy), p(cx, cy + H), p(cx, cy + H + drop), p(cx + W, cy + drop)].join(' '),
    };
  });
  const pad = 2;
  return {
    blocks,
    box: { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 },
  };
}

import { useMemo } from 'react';
import { world } from '../app/palette.ts';
import type { Island } from '../maps/index.ts';

/** Half width and half height of a block top in the drawing, and the height of one level. */
const W = 10;
const H = 5;
const LEVEL = 6;
/** How far below its top a block's sides are drawn. */
const BASE = 4;

interface Face {
  readonly points: string;
  readonly fill: string;
}

function mix(a: string, b: string, t: number): string {
  const pa = Number.parseInt(a.slice(1), 16);
  const pb = Number.parseInt(b.slice(1), 16);
  const ch = (shift: number) =>
    Math.round(((pa >> shift) & 255) * (1 - t) + ((pb >> shift) & 255) * t);
  return `rgb(${ch(16)} ${ch(8)} ${ch(0)})`;
}

/**
 * A drawn miniature of an island, seen from the same side as the default camera:
 * every block as a small isometric prism, grass or paving on top, scenery in its
 * colour. It tells the islands apart at a glance in the map browser.
 */
export function IslandMiniature({
  island,
  className = '',
}: {
  island: Island;
  className?: string;
}) {
  const { faces, box } = useMemo(() => draw(island), [island]);
  return (
    <svg
      aria-hidden="true"
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      {faces.map((f, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
        <polygon key={i} points={f.points} fill={f.fill} />
      ))}
    </svg>
  );
}

function draw(island: Island): {
  faces: Face[];
  box: { x: number; y: number; w: number; h: number };
} {
  const tiles = [...island.tiles];
  const maxH = Math.max(...tiles.map((t) => t.height));
  // Far blocks first: the nearer ones are drawn over them.
  // The default camera looks from the +x, +z side: blocks with a larger x + z are nearer.
  const key = (x: number, z: number) => x + z;
  tiles.sort((a, b) => key(a.x, a.z) - key(b.x, b.z) || a.height - b.height);
  const faces: Face[] = [];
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
  for (const t of tiles) {
    // Screen position of the top's centre: nearer is lower, x - z grows to the right.
    const u = t.x + t.z;
    const v = t.x - t.z;
    const cx = v * W;
    const cy = u * H - t.height * LEVEL;
    const top = (dx: number, dy: number) => p(cx + dx, cy + dy);
    // Left and right sides, down to the foot of the island: drawn far to near, the nearer
    // blocks cover what they should.
    const drop = t.height * LEVEL + BASE;
    faces.push({
      points: [top(-W, 0), top(0, H), p(cx, cy + H + drop), p(cx - W, cy + drop)].join(' '),
      fill: mix(world.cliff.dark, world.cliff.under, 0.25),
    });
    faces.push({
      points: [top(W, 0), top(0, H), p(cx, cy + H + drop), p(cx + W, cy + drop)].join(' '),
      fill: world.cliff.light,
    });
    const lift = maxH > 0 ? t.height / maxH : 0;
    let fill: string;
    if (t.scenery === 'water') fill = world.water.shallow;
    else if (t.scenery === 'tree') fill = world.foliage.conifer;
    else if (t.scenery === 'bush') fill = world.foliage.bush;
    else if (t.scenery === 'ruin') fill = world.stone.dark;
    else if (t.dressing === 's') fill = world.stone.light;
    else fill = mix(world.grass.low, world.grass.high, lift);
    faces.push({ points: [top(0, -H), top(W, 0), top(0, H), top(-W, 0)].join(' '), fill });
    if (t.scenery === 'tree') {
      // A small cone over the block.
      faces.push({
        points: [p(cx, cy - 11), p(cx + 5, cy + 1), p(cx - 5, cy + 1)].join(' '),
        fill: world.foliage.coniferTip,
      });
    } else if (t.scenery === 'ruin') {
      faces.push({
        points: [
          p(cx - 3.5, cy - 7),
          p(cx + 3.5, cy - 7),
          p(cx + 3.5, cy + 1),
          p(cx - 3.5, cy + 1),
        ].join(' '),
        fill: world.stone.light,
      });
    }
  }
  const pad = 2;
  return {
    faces,
    box: { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 },
  };
}

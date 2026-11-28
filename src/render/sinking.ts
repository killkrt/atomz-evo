/**
 * The preview of a Pulverize on the cell under the pointer: the cell's column
 * shudders, breaks away and falls out of the island with its pawns, the hole
 * it leaves stays open a moment, then the column rises back into place and the
 * loop starts again. It says what the spell does before it is chosen.
 */

/** The phases of the loop, in seconds. */
export const SINK_PHASES = { shudder: 0.55, fall: 0.75, hold: 0.65, rise: 0.45 } as const;

/** Length of one loop, in seconds. */
export const SINK_CYCLE =
  SINK_PHASES.shudder + SINK_PHASES.fall + SINK_PHASES.hold + SINK_PHASES.rise;

/** How far the column falls, in world units. */
const DEPTH = 2.4;

/** Where the column is: how far it has dropped, how far it has narrowed (0–1) and its sideways shake. */
export interface SinkPose {
  readonly drop: number;
  readonly narrow: number;
  readonly shake: number;
}

/** The pose `t` seconds into the loop, scaled by `strength` (0–1, the preview easing in and out). */
export function sinkPose(t: number, strength: number, calm: boolean): SinkPose {
  if (calm) {
    // Reduced motion: no loop and no shake, the column stands sunk into its hole.
    return { drop: 0.9 * strength, narrow: 0.35 * strength, shake: 0 };
  }
  const { shudder, fall, hold } = SINK_PHASES;
  const p = ((t % SINK_CYCLE) + SINK_CYCLE) % SINK_CYCLE;
  let drop: number;
  let narrow: number;
  let shake = 0;
  if (p < shudder) {
    // It shudders harder and harder, settling a little as it cracks.
    const u = p / shudder;
    drop = 0.05 * u;
    narrow = 0;
    shake = 0.035 * u * Math.sin(p * 70);
  } else if (p < shudder + fall) {
    // It breaks away and falls, faster and faster, narrowing as it crumbles.
    const f = (p - shudder) / fall;
    drop = 0.05 + f * f * (DEPTH - 0.05);
    narrow = f;
  } else if (p < shudder + fall + hold) {
    drop = DEPTH;
    narrow = 1;
  } else {
    // Back into place, quick at first and gentle at the end.
    const r = (p - shudder - fall - hold) / SINK_PHASES.rise;
    const e = 1 - (1 - r) ** 3;
    drop = DEPTH * (1 - e);
    narrow = 1 - e;
  }
  return { drop: drop * strength, narrow: narrow * strength, shake: shake * strength };
}

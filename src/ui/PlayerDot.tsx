import { playerColors, playerSymbols } from '../app/palette.ts';
import { SYMBOL_PATHS } from '../render/symbols.ts';

/** A player's mark: their symbol in their colour, as on the board. */
export function PlayerDot({ player, size = 14 }: { player: number; size?: number }) {
  const colour = playerColors[player] ?? '#888';
  const symbol = playerSymbols[player] ?? 'circle';
  return (
    <svg
      aria-hidden="true"
      data-symbol={symbol}
      width={size + 4}
      height={size + 4}
      viewBox="-2 -2 28 28"
      className="inline-block shrink-0"
    >
      <path
        d={SYMBOL_PATHS[symbol]}
        fill={colour}
        stroke="rgb(34 48 44 / 0.35)"
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
    </svg>
  );
}

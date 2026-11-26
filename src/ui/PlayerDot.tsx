import { playerColors } from '../app/palette.ts';

export function PlayerDot({ player, size = 14 }: { player: number; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full"
      style={{
        width: size,
        height: size,
        background: playerColors[player],
        boxShadow: `0 0 0 3px ${playerColors[player]}33`,
      }}
    />
  );
}

import type { SeatKind } from '../../app/store.ts';
import { strings } from '../../app/strings.ts';
import { PlayerDot } from './PlayerDot.tsx';
import { Segmented } from './Segmented.tsx';

const kinds: readonly SeatKind[] = ['human', 'random', 'greedy'];

/** One seat of the match setup: the player's mark and who plays it. */
export function SeatCard({
  seat,
  kind,
  onChange,
}: {
  seat: number;
  kind: SeatKind;
  onChange: (kind: SeatKind) => void;
}) {
  return (
    <div
      data-testid={`seat-setup-${seat}`}
      className="rounded-card bg-surface/70 p-1.5 pt-2 ring-1 ring-line"
    >
      <div className="mb-1.5 flex items-center gap-2 px-1.5">
        <PlayerDot player={seat} size={16} />
        <span className="text-body font-semibold">{strings.playerName(seat)}</span>
      </div>
      <Segmented
        compact
        label={strings.seatLabel(seat)}
        value={kind}
        onChange={onChange}
        options={kinds.map((k) => ({
          value: k,
          label: strings.seatKindsShort[k],
          testId: `seat-${seat}-${k}`,
        }))}
      />
    </div>
  );
}

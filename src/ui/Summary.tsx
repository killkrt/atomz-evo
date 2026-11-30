import { useEffect, useRef, useState } from 'react';
import { controller } from '../app/controller.ts';
import { useSettings } from '../app/settings.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { Button } from './kit/Button.tsx';
import { Icon } from './kit/Icon.tsx';
import { PlayerDot } from './kit/PlayerDot.tsx';
import { useOccupy } from './occupy.ts';
import { Rise } from './Screen.tsx';

/** How long the board celebrates on its own before the match report comes in. */
const CELEBRATION_MS = 1700;

/**
 * The end of a match: the board celebrates, then the match report opens by
 * itself. Closed, it leaves a bar with the winner, the way back to the report
 * and the ways on.
 */
export function Summary() {
  const winner = useHud((s) => s.winner);
  const open = useHud((s) => s.reportOpen);
  const reduced = useSettings((s) => s.reducedMotion);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(
      () => {
        setShown(true);
        controller.openReport();
      },
      reduced ? 300 : CELEBRATION_MS,
    );
    return () => clearTimeout(id);
  }, [reduced]);
  if (winner < 0 || !shown || open) return null;
  return <EndBar winner={winner} />;
}

function EndBar({ winner }: { winner: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useOccupy(ref, 'bottom');
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-5 sm:p-6"
    >
      <Rise>
        <div
          data-testid="end-bar"
          className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-[26px] bg-panel-strong py-2 pr-2 pl-5 shadow-lift ring-1 ring-line backdrop-blur-md"
        >
          <PlayerDot player={winner} size={18} />
          <span className="mr-1 text-lead font-semibold">
            {strings.wins(strings.playerName(winner))}
          </span>
          <Button data-testid="open-report" onClick={() => controller.openReport()}>
            <Icon name="report" />
            {strings.report.open}
          </Button>
          <Button data-testid="end-menu" onClick={() => controller.quit()}>
            {strings.mainMenu}
          </Button>
          <Button variant="primary" onClick={() => controller.restart()}>
            {strings.playAgain}
          </Button>
        </div>
      </Rise>
    </div>
  );
}

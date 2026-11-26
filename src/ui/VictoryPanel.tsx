import { useRef } from 'react';
import { controller } from '../app/controller.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { Button } from './Button.tsx';
import { useOccupy } from './occupy.ts';
import { PlayerDot } from './PlayerDot.tsx';

export function VictoryPanel() {
  const { winner, turn } = useHud();
  const ref = useRef<HTMLDivElement>(null);
  useOccupy(ref, 'bottom');
  if (winner < 0) return null;
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-6"
    >
      <section
        role="dialog"
        aria-labelledby="victory-heading"
        data-testid="victory"
        className="pointer-events-auto flex w-full max-w-[440px] flex-col items-center gap-1 rounded-[28px] bg-panel-strong p-6 text-center shadow-[0_12px_40px_rgb(31_38_44/0.14)] ring-1 ring-line backdrop-blur-xl"
      >
        <PlayerDot player={winner} size={22} />
        <h2 id="victory-heading" className="mt-3 text-[24px] font-bold tracking-tight">
          {strings.wins(strings.playerName(winner))}
        </h2>
        <p className="text-[15px] text-ink-soft">{strings.afterTurns(turn)}</p>
        <div className="mt-5 flex w-full gap-2">
          <Button variant="primary" className="flex-1" onClick={() => controller.restart()}>
            {strings.playAgain}
          </Button>
          <Button className="flex-1" onClick={() => useHud.setState({ phase: 'setup' })}>
            {strings.newMatch}
          </Button>
        </div>
      </section>
    </div>
  );
}

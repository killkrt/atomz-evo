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
      {/* A compact bar, so the final board keeps most of the screen. */}
      <section
        role="dialog"
        aria-labelledby="victory-heading"
        data-testid="victory"
        className="pointer-events-auto flex w-full max-w-[620px] flex-wrap items-center gap-x-5 gap-y-3 rounded-[24px] bg-panel-strong px-5 py-4 shadow-[0_12px_40px_rgb(31_38_44/0.14)] ring-1 ring-line backdrop-blur-xl"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <PlayerDot player={winner} size={18} />
          <div className="min-w-0">
            <h2 id="victory-heading" className="text-[20px] font-bold leading-tight tracking-tight">
              {strings.wins(strings.playerName(winner))}
            </h2>
            <p className="text-[14px] text-ink-soft">{strings.afterTurns(turn)}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => controller.restart()}>
            {strings.playAgain}
          </Button>
          <Button onClick={() => controller.toSetup()}>{strings.newMatch}</Button>
        </div>
      </section>
    </div>
  );
}

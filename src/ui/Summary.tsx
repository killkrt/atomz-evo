import { useEffect, useState } from 'react';
import { controller } from '../app/controller.ts';
import { useSettings } from '../app/settings.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { CapturedChart } from './CapturedChart.tsx';
import { Button } from './kit/Button.tsx';
import { PlayerDot } from './kit/PlayerDot.tsx';
import { SidePanel } from './SidePanel.tsx';

/** How long the board celebrates on its own before the summary comes in. */
const CELEBRATION_MS = 1700;

/** The end of a match: who won and how, then the summary with its chart. */
export function Summary() {
  const { winner, winReason, turn, history, eliminated, outOnTurn, points, pawns, claims, mode } =
    useHud();
  const target = useHud((s) => s.target);
  const reduced = useSettings((s) => s.reducedMotion);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShown(true), reduced ? 300 : CELEBRATION_MS);
    return () => clearTimeout(id);
  }, [reduced]);
  if (winner < 0 || !shown) return null;
  const players = eliminated.length;
  return (
    <SidePanel
      labelledBy="victory-heading"
      testId="victory"
      role="dialog"
      fit
      header={
        <div className="flex min-w-0 flex-1 items-center gap-3 pt-1">
          <PlayerDot player={winner} size={30} />
          <div className="min-w-0">
            <h2 id="victory-heading" className="text-headline font-bold tracking-tight">
              {strings.wins(strings.playerName(winner))}
            </h2>
            <p className="text-small text-ink-soft">
              <span
                data-testid="win-reason"
                data-reason={winReason ?? undefined}
                className="mr-1.5 inline-flex rounded-full bg-ink/8 px-2 py-0.5 font-semibold text-ink"
              >
                {winReason ? strings.winReason[winReason] : ''}
              </span>
              {strings.afterTurns(turn)}
            </p>
          </div>
        </div>
      }
      footer={
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            className="min-w-[140px] flex-1"
            data-testid="play-again"
            onClick={() => controller.restart()}
          >
            {strings.playAgain}
          </Button>
          <Button
            className="flex-1"
            data-testid="summary-new-match"
            onClick={() => controller.showSetup()}
          >
            {strings.newMatch}
          </Button>
          <Button
            variant="quiet"
            className="flex-1"
            data-testid="summary-menu"
            onClick={() => controller.quit()}
          >
            {strings.mainMenu}
          </Button>
        </div>
      }
    >
      <h3 className="sr-only">{strings.summaryHeading}</h3>
      <CapturedChart
        history={history}
        players={players}
        target={mode === 'points' ? target : null}
      />
      <table className="mt-5 w-full border-collapse text-small" data-testid="summary-table">
        <thead>
          <tr className="text-left text-caption font-semibold uppercase tracking-[0.06em] text-ink-soft">
            <th scope="col" className="pb-2 font-semibold">
              {strings.columnPlayer}
            </th>
            <th scope="col" className="pb-2 font-semibold">
              {strings.columnResult}
            </th>
            <th scope="col" className="pb-2 text-right font-semibold">
              {strings.columnCaptured}
            </th>
            <th scope="col" className="pb-2 text-right font-semibold">
              {strings.columnPawns}
            </th>
            <th scope="col" className="pb-2 text-right font-semibold">
              {strings.columnSpells}
            </th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: players }, (_, p) => (
            <tr
              // biome-ignore lint/suspicious/noArrayIndexKey: one row per seat
              key={p}
              data-testid={`summary-row-${p}`}
              data-captured={points[p] ?? 0}
              className="border-t border-line"
            >
              <th scope="row" className="py-2 text-left font-semibold">
                <span className="flex items-center gap-2">
                  <PlayerDot player={p} size={12} />
                  {strings.playerName(p)}
                </span>
              </th>
              <td className="py-2 text-ink-soft">
                {p === winner
                  ? strings.resultWinner
                  : (outOnTurn[p] ?? -1) >= 0
                    ? strings.resultOut(outOnTurn[p] as number)
                    : strings.resultIn}
              </td>
              <td className="py-2 text-right font-semibold tabular-nums">{points[p] ?? 0}</td>
              <td className="py-2 text-right tabular-nums">{pawns[p] ?? 0}</td>
              <td className="py-2 text-right tabular-nums">{claims[p] ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </SidePanel>
  );
}

import { useRef } from 'react';
import { controller } from '../app/controller.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { Button } from './Button.tsx';
import { useOccupy } from './occupy.ts';
import { PlayerDot } from './PlayerDot.tsx';

export function Hud() {
  const { current, eliminated, phase, turn, chain, notice } = useHud();
  const playing = phase === 'playing';
  const headerRef = useRef<HTMLElement>(null);
  useOccupy(headerRef, 'top');
  return (
    <>
      <header
        ref={headerRef}
        className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-4 p-5"
      >
        <section
          aria-label={strings.playersInMatch}
          className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-[22px] bg-panel p-1.5 ring-1 ring-line backdrop-blur-md"
        >
          {eliminated.map((out, p) => {
            const active = playing && p === current;
            return (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: seats are fixed for the whole match
                key={p}
                data-testid={`seat-${p}`}
                data-active={active || undefined}
                data-out={out || undefined}
                className={`flex h-9 items-center gap-2 rounded-full px-3 text-[14px] font-medium transition-colors ${
                  active ? 'bg-white text-ink shadow-sm' : 'text-ink-soft'
                } ${out ? 'text-ink-soft' : ''}`}
              >
                <span className={out ? 'opacity-40' : ''}>
                  <PlayerDot player={p} size={12} />
                </span>
                {/* Short seat labels on narrow screens, so six seats fit on one row. */}
                <span className={`sr-only lg:not-sr-only ${out ? 'line-through' : ''}`}>
                  {strings.playerName(p)}
                </span>
                <span aria-hidden="true" className={`lg:hidden ${out ? 'line-through' : ''}`}>
                  {strings.playerShort(p)}
                </span>
                {out && (
                  <span className="rounded-full bg-ink/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink">
                    {strings.out}
                  </span>
                )}
              </div>
            );
          })}
        </section>
        {playing && (
          <div className="pointer-events-auto flex gap-2">
            <Button onClick={() => controller.restart()}>{strings.restart}</Button>
            <Button onClick={() => controller.toSetup()}>{strings.newMatch}</Button>
          </div>
        )}
      </header>
      {playing && <TurnBar current={current} turn={turn} chain={chain} notice={notice} />}
    </>
  );
}

const coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

function TurnBar({
  current,
  turn,
  chain,
  notice,
}: {
  current: number;
  turn: number;
  chain: boolean;
  notice: string | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useOccupy(ref, 'bottom');
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 p-6"
    >
      <output
        aria-live="polite"
        data-testid="turn"
        className="flex items-center gap-2.5 rounded-full bg-panel-strong px-5 py-2.5 text-[17px] font-semibold shadow-sm ring-1 ring-line backdrop-blur-md"
      >
        <PlayerDot player={current} />
        {chain ? (
          <span>{strings.chainReaction}</span>
        ) : (
          <>
            <span>
              {strings.playerName(current)}{' '}
              <span className="font-normal text-ink-soft">{strings.toPlay}</span>
            </span>
            <span className="ml-2 text-[13px] font-normal text-ink-soft tabular-nums">
              {strings.turnNumber(Math.floor(turn) + 1)}
            </span>
          </>
        )}
      </output>
      {/* One fixed-height line under the pill: a notice about the last move, else the
          controls hint. Its height never changes, so the camera framing stays still. */}
      <div className="flex h-8 items-center">
        {notice ? (
          <p
            data-testid="notice"
            className="rounded-full bg-ink px-4 py-1.5 text-[14px] font-semibold text-white shadow-sm"
          >
            {notice}
          </p>
        ) : (
          <p className={`text-[13px] text-ink-soft ${chain ? 'invisible' : ''}`}>
            {coarsePointer ? strings.controlsHintTouch : strings.controlsHintMouse}
          </p>
        )}
      </div>
    </div>
  );
}

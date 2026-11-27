import { useEffect, useRef, useState } from 'react';
import { controller } from '../app/controller.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { Button } from './Button.tsx';
import { useOccupy } from './occupy.ts';
import { PlayerDot } from './PlayerDot.tsx';
import { SettingsMenu } from './SettingsMenu.tsx';

export function Hud() {
  const { current, eliminated, phase, seats } = useHud();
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
            const bot = seats[p] !== undefined && seats[p] !== 'human';
            return (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: seats are fixed for the whole match
                key={p}
                data-testid={`seat-${p}`}
                data-active={active || undefined}
                data-out={out || undefined}
                data-bot={bot || undefined}
                className={`flex h-9 items-center gap-2 rounded-full px-3 text-[14px] font-medium transition-colors ${
                  active ? 'bg-white text-ink shadow-sm' : 'text-ink-soft'
                }`}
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
                {bot && (
                  <span className="rounded-full bg-ink/8 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                    {strings.botTag}
                  </span>
                )}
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
            <SettingsMenu />
            <Button
              aria-label={strings.resetView}
              title={strings.resetView}
              data-testid="reset-view"
              className="!px-0"
              onClick={() => controller.resetView()}
            >
              <ResetViewIcon />
            </Button>
            <Button onClick={() => controller.restart()}>{strings.restart}</Button>
            <Button onClick={() => controller.toSetup()}>{strings.newMatch}</Button>
          </div>
        )}
      </header>
      {playing && <TurnBar />}
    </>
  );
}

const coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

function TurnBar() {
  const { current, turn, chain, notice, thinking, pending, deadline, seats } = useHud();
  const ref = useRef<HTMLDivElement>(null);
  useOccupy(ref, 'bottom');
  const name = strings.playerName(current);
  const human = seats[current] === 'human';
  let hint: string;
  if (pending) hint = strings.spellEffect[pending];
  else hint = coarsePointer ? strings.controlsHintTouch : strings.controlsHintMouse;
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 p-6"
    >
      <output
        aria-live="polite"
        data-testid="turn"
        data-pending={pending ?? undefined}
        className={`flex items-center gap-2.5 rounded-full px-5 py-2.5 text-[17px] font-semibold shadow-sm ring-1 backdrop-blur-md ${
          pending ? 'bg-[#fff6dc] ring-[#e7c766]' : 'bg-panel-strong ring-line'
        }`}
      >
        <PlayerDot player={current} />
        {chain ? (
          <>
            <span>{strings.chainReaction}</span>
            <button
              type="button"
              data-testid="fast-forward"
              aria-label={strings.fastForward}
              title={strings.fastForward}
              onClick={() => controller.fastForward()}
              className="pointer-events-auto -my-2 -mr-3 ml-1 inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-full px-3 text-[14px] font-semibold text-ink-soft hover:bg-ink/8 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
            >
              <FastForwardIcon />
            </button>
          </>
        ) : (
          <>
            <span>
              {name}{' '}
              <span className="font-normal text-ink-soft">
                {pending ? '' : thinking || !human ? strings.thinking : strings.toPlay}
              </span>
              {pending && <span data-testid="aim">{strings.aimPrompt(pending)}</span>}
            </span>
            <span className="ml-2 text-[13px] font-normal text-ink-soft tabular-nums">
              {strings.turnNumber(Math.floor(turn) + 1)}
            </span>
            {deadline !== null && <Countdown deadline={deadline} />}
          </>
        )}
      </output>
      {/* One fixed-height line under the pill: a notice about the last move, else a hint.
          Its height never changes, so the camera framing stays still. */}
      <div className="flex h-8 items-center">
        {notice ? (
          <p
            data-testid="notice"
            className="rounded-full bg-ink px-4 py-1.5 text-[14px] font-semibold text-white shadow-sm"
          >
            {notice}
          </p>
        ) : (
          <p
            className={`text-[13px] text-ink-soft ${chain || (!human && !pending) ? 'invisible' : ''}`}
          >
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}

function Countdown({ deadline }: { deadline: number }) {
  const [left, setLeft] = useState(() => Math.max(0, deadline - performance.now()));
  useEffect(() => {
    const id = setInterval(() => setLeft(Math.max(0, deadline - performance.now())), 200);
    return () => clearInterval(id);
  }, [deadline]);
  const s = Math.ceil(left / 1000);
  return (
    <span
      data-testid="countdown"
      className={`ml-1 rounded-full px-2.5 py-0.5 text-[14px] font-semibold tabular-nums ${
        s <= 5 ? 'bg-[#e5484d] text-white' : 'bg-ink/8 text-ink'
      }`}
    >
      {strings.secondsLeft(s)}
    </span>
  );
}

function FastForwardIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M3 6.5v11l8-5.5zM12 6.5v11l8-5.5z" />
    </svg>
  );
}

/** A circling arrow around a dot: back to the default view. */
function ResetViewIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

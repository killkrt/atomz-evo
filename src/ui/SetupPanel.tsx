import { useRef } from 'react';
import { controller } from '../app/controller.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { MAX_PLAYERS, MIN_PLAYERS } from '../engine/index.ts';
import { testMaps } from '../maps/index.ts';
import { Button } from './Button.tsx';
import { useOccupy } from './occupy.ts';
import { PlayerDot } from './PlayerDot.tsx';

const playerOptions = Array.from(
  { length: MAX_PLAYERS - MIN_PLAYERS + 1 },
  (_, i) => MIN_PLAYERS + i,
);

export function SetupPanel() {
  const setup = useHud((s) => s.setup);
  const panelRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  useOccupy(panelRef, 'auto');
  useOccupy(titleRef, 'top');
  const choose = (patch: Partial<typeof setup>) => {
    const next = { ...setup, ...patch };
    useHud.setState({ setup: next });
    if (patch.mapId) controller.preview(patch.mapId);
  };
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-5 sm:p-8 lg:flex-row lg:items-center">
      <div ref={titleRef} className="pointer-events-none lg:self-start">
        <h1 className="text-[28px] font-bold tracking-tight">{strings.gameTitle}</h1>
        <p className="text-[15px] text-ink-soft">{strings.tagline}</p>
      </div>
      <section
        ref={panelRef}
        aria-labelledby="setup-heading"
        className="pointer-events-auto mx-auto w-full max-w-[560px] lg:mx-0 lg:max-w-[440px] rounded-[28px] bg-panel-strong p-6 shadow-[0_12px_40px_rgb(31_38_44/0.12)] ring-1 ring-line backdrop-blur-xl"
      >
        <h2 id="setup-heading" className="mb-5 text-[20px] font-semibold">
          {strings.setupHeading}
        </h2>
        <fieldset className="mb-5">
          <legend className="mb-2 text-[13px] font-medium uppercase tracking-wide text-ink-soft">
            {strings.playersLabel}
          </legend>
          <div className="flex gap-2">
            {playerOptions.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={setup.players === n}
                data-testid={`players-${n}`}
                onClick={() => choose({ players: n })}
                className={`flex h-12 min-w-12 flex-1 flex-col items-center justify-center rounded-2xl text-[17px] font-semibold ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-ink ${
                  setup.players === n
                    ? 'bg-accent text-white ring-accent'
                    : 'bg-white/70 text-ink ring-line hover:bg-white'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="mt-3 flex h-4 items-center gap-1.5" aria-hidden="true">
            {Array.from({ length: setup.players }, (_, p) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: one dot per seat
              <PlayerDot key={p} player={p} size={10} />
            ))}
          </div>
        </fieldset>
        <fieldset className="mb-6">
          <legend className="mb-2 text-[13px] font-medium uppercase tracking-wide text-ink-soft">
            {strings.mapLabel}
          </legend>
          <div className="flex flex-col gap-2">
            {testMaps.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={setup.mapId === m.id}
                data-testid={`map-${m.id}`}
                onClick={() => choose({ mapId: m.id })}
                className={`min-h-12 rounded-2xl px-4 py-3 text-left text-[15px] font-semibold ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-ink ${
                  setup.mapId === m.id
                    ? 'bg-accent text-white ring-accent'
                    : 'bg-white/70 text-ink ring-line hover:bg-white'
                }`}
              >
                {m.name}
              </button>
            ))}
          </div>
        </fieldset>
        <Button
          variant="primary"
          className="h-12 w-full text-[16px]"
          data-testid="start"
          onClick={() => controller.start(setup)}
        >
          {strings.startMatch}
        </Button>
      </section>
    </div>
  );
}

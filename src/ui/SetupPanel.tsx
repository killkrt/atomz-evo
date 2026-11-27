import { type ReactNode, useRef } from 'react';
import { controller, mapFor } from '../app/controller.ts';
import {
  type MatchSetup,
  RANDOM_CHOICE,
  type SeatKind,
  type SpellPacing,
  type SpellSetting,
  useHud,
} from '../app/store.ts';
import { strings } from '../app/strings.ts';
import type { BurstThreshold } from '../engine/index.ts';
import { MAX_PLAYERS, MIN_PLAYERS } from '../engine/index.ts';
import { curatedIslands } from '../maps/index.ts';
import { Button } from './Button.tsx';
import { useOccupy } from './occupy.ts';
import { PlayerDot } from './PlayerDot.tsx';
import { Segmented } from './Segmented.tsx';

const playerOptions = Array.from(
  { length: MAX_PLAYERS - MIN_PLAYERS + 1 },
  (_, i) => MIN_PLAYERS + i,
);
const seatKinds: readonly SeatKind[] = ['human', 'random', 'greedy'];
const timers = [0, 15, 30, 60];
const spellSettings: readonly SpellSetting[] = ['off', 'rare', 'normal', 'frequent'];

function fits(mapId: string, players: number): boolean {
  if (mapId === RANDOM_CHOICE) return true;
  const m = curatedIslands.find((i) => i.id === mapId);
  return m !== undefined && players >= m.minPlayers && players <= m.maxPlayers;
}

function newIslandSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] as number;
}

export function SetupPanel() {
  const setup = useHud((s) => s.setup);
  const islandName = useHud((s) => s.islandName);
  const panelRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  useOccupy(panelRef, 'auto');
  useOccupy(titleRef, 'top');

  const choose = (patch: Partial<MatchSetup>) => {
    let next: MatchSetup = { ...setup, ...patch };
    // An island that does not take this many players gives way to the first one that does.
    if (!fits(next.mapId, next.seats.length)) {
      const other = curatedIslands.find((m) => fits(m.id, next.seats.length));
      next = { ...next, mapId: other?.id ?? RANDOM_CHOICE };
    }
    useHud.setState({ setup: next });
    const islandChanged =
      next.mapId !== setup.mapId ||
      next.islandSeed !== setup.islandSeed ||
      (next.mapId === RANDOM_CHOICE && next.seats.length !== setup.seats.length);
    if (islandChanged || next.threshold !== setup.threshold) controller.preview(next);
  };

  const setPlayers = (n: number) => {
    const seats = Array.from({ length: n }, (_, i) => setup.seats[i] ?? 'greedy');
    choose({ seats });
  };

  const setSeat = (seat: number, kind: SeatKind) => {
    choose({ seats: setup.seats.map((k, i) => (i === seat ? kind : k)) });
  };

  const selected = setup.mapId === RANDOM_CHOICE ? null : mapFor(setup);

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between gap-3 p-4 sm:p-6 lg:flex-row lg:items-center">
      <div ref={titleRef} className="pointer-events-none lg:self-start">
        <h1 className="text-[28px] font-bold tracking-tight">{strings.gameTitle}</h1>
        <p className="text-[15px] text-ink-soft">{strings.tagline}</p>
      </div>
      <section
        ref={panelRef}
        aria-labelledby="setup-heading"
        className="pointer-events-auto mx-auto flex max-h-[70vh] w-full max-w-[640px] flex-col rounded-[28px] bg-panel-strong shadow-[0_12px_40px_rgb(31_38_44/0.12)] ring-1 ring-line backdrop-blur-xl lg:mx-0 lg:max-h-[calc(100vh-48px)] lg:max-w-[560px]"
      >
        <div className="setup-scroll min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-7">
          <h2 id="setup-heading" className="mb-3 text-[20px] font-semibold">
            {strings.setupHeading}
          </h2>

          <Field label={strings.playersLabel}>
            <Segmented
              label={strings.playersLabel}
              value={setup.seats.length}
              onChange={setPlayers}
              options={playerOptions.map((n) => ({ value: n, label: n, testId: `players-${n}` }))}
            />
          </Field>

          <Field label={strings.seatsLabel}>
            <div className="grid gap-x-3 gap-y-1.5 sm:grid-cols-2">
              {setup.seats.map((kind, seat) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: seats are positions
                  key={seat}
                  className="flex items-center gap-2"
                  data-testid={`seat-setup-${seat}`}
                >
                  <span
                    className="flex w-9 shrink-0 items-center justify-center"
                    title={strings.seatLabel(seat)}
                  >
                    <PlayerDot player={seat} size={14} />
                    <span className="sr-only">{strings.seatLabel(seat)}</span>
                  </span>
                  <div className="flex-1">
                    <Segmented
                      compact
                      label={strings.seatLabel(seat)}
                      value={kind}
                      onChange={(k) => setSeat(seat, k)}
                      options={seatKinds.map((k) => ({
                        value: k,
                        label: strings.seatKindsShort[k],
                        testId: `seat-${seat}-${k}`,
                      }))}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Field>

          <Field label={strings.mapLabel}>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {[
                ...curatedIslands.map((m) => ({ id: m.id, name: m.name })),
                { id: RANDOM_CHOICE, name: strings.randomIsland },
              ].map((m) => {
                const on = setup.mapId === m.id;
                const ok = fits(m.id, setup.seats.length);
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={on}
                    disabled={!ok}
                    data-testid={`map-${m.id}`}
                    onClick={() => choose({ mapId: m.id })}
                    className={`min-h-11 rounded-xl px-3 text-left text-[14px] font-semibold ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-35 ${
                      on
                        ? 'bg-accent text-white ring-accent'
                        : 'bg-white/70 text-ink ring-line hover:bg-white'
                    }`}
                  >
                    {m.name}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex min-h-11 items-center gap-2 text-[13px] text-ink-soft">
              {selected ? (
                <p>{selected.description}</p>
              ) : (
                <>
                  <p className="flex-1" data-testid="random-name">
                    {strings.randomIslandInfo(islandName)}
                  </p>
                  <Button
                    data-testid="new-island"
                    className="text-[13px]"
                    onClick={() => choose({ islandSeed: newIslandSeed() })}
                  >
                    {strings.newIsland}
                  </Button>
                </>
              )}
            </div>
          </Field>

          <div className="grid gap-x-3 sm:grid-cols-2">
            <Field label={strings.burstLabel}>
              <Segmented<BurstThreshold>
                compact
                label={strings.burstLabel}
                value={setup.threshold}
                onChange={(threshold) => choose({ threshold })}
                options={[
                  { value: 'over', label: strings.thresholdOver, testId: 'threshold-over' },
                  { value: 'at', label: strings.thresholdAt, testId: 'threshold-at' },
                ]}
              />
            </Field>
            <Field label={strings.pacingLabel}>
              <Segmented<SpellPacing>
                compact
                label={strings.pacingLabel}
                value={setup.pacing}
                onChange={(pacing) => choose({ pacing })}
                options={[
                  {
                    value: 'stay',
                    label: strings.pacingStay,
                    testId: 'pacing-stay',
                    disabled: setup.spells === 'off',
                  },
                  {
                    value: 'expire',
                    label: strings.pacingExpire,
                    testId: 'pacing-expire',
                    disabled: setup.spells === 'off',
                  },
                ]}
              />
            </Field>
            <Field label={strings.timerLabel}>
              <Segmented
                compact
                label={strings.timerLabel}
                value={setup.timer}
                onChange={(timer) => choose({ timer })}
                options={timers.map((t) => ({
                  value: t,
                  label: t === 0 ? strings.timerOff : strings.timerSeconds(t),
                  testId: `timer-${t}`,
                }))}
              />
            </Field>
            <Field label={strings.spellsLabel}>
              <Segmented
                compact
                label={strings.spellsLabel}
                value={setup.spells}
                onChange={(spells) => choose({ spells })}
                options={spellSettings.map((k) => ({
                  value: k,
                  label: strings.spellSettings[k],
                  testId: `spells-${k}`,
                }))}
              />
            </Field>
          </div>
          <p className="-mt-1 mb-2 text-[13px] leading-snug text-ink-soft" data-testid="rules-hint">
            {setup.threshold === 'over' ? strings.thresholdOverHint : strings.thresholdAtHint}{' '}
            {setup.spells === 'off'
              ? strings.spellsOffHint
              : setup.pacing === 'stay'
                ? strings.pacingStayHint
                : strings.pacingExpireHint}
          </p>
        </div>
        <div className="px-5 pt-0 pb-5">
          <Button
            variant="primary"
            className="h-12 w-full text-[16px]"
            data-testid="start"
            onClick={() => controller.start(setup)}
          >
            {strings.startMatch}
          </Button>
        </div>
      </section>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="mb-3.5">
      <legend className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-soft">
        {label}
      </legend>
      {children}
    </fieldset>
  );
}

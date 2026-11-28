import { type ReactNode, useEffect, useMemo } from 'react';
import { controller, fits, mapFor } from '../app/controller.ts';
import {
  aiSeat,
  type MatchSetup,
  parseAiSeat,
  RANDOM_CHOICE,
  type SeatKind,
  type SpellSetting,
  useHud,
} from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { MATCH_MODES, MAX_PLAYERS, MIN_PLAYERS, pointsTarget } from '../engine/index.ts';
import { curatedIslands, loadIsland } from '../maps/index.ts';
import { IslandMiniature } from './IslandMiniature.tsx';
import { Button } from './kit/Button.tsx';
import { Icon } from './kit/Icon.tsx';
import { Label } from './kit/Panel.tsx';
import { SeatCard } from './kit/SeatCard.tsx';
import { Segmented } from './kit/Segmented.tsx';
import { Screen } from './Screen.tsx';
import { SidePanel } from './SidePanel.tsx';
import { useAiChoices } from './useAiChoices.ts';

const playerOptions = Array.from(
  { length: MAX_PLAYERS - MIN_PLAYERS + 1 },
  (_, i) => MIN_PLAYERS + i,
);
const timers = [0, 15, 30, 60];
const spellSettings: readonly SpellSetting[] = ['off', 'rare', 'normal', 'frequent'];

/** Applies a change to the setup, keeping the island fit for the players, and shows the island. */
export function chooseSetup(patch: Partial<MatchSetup>): void {
  const setup = useHud.getState().setup;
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
  if (islandChanged) controller.preview(next);
}

export function newIslandSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] as number;
}

/** Match setup: mode, seats, island, timer and spells. */
export function SetupScreen() {
  const setup = useHud((s) => s.setup);
  const choices = useAiChoices();
  // A seat of an AI that is gone takes a built-in level instead; a step no longer kept, the latest.
  useEffect(() => {
    if (!choices.ready) return;
    const seats = useHud.getState().setup.seats;
    const fixed = seats.map((k) => {
      const ai = parseAiSeat(k);
      if (!ai) return k;
      const mine = choices.ais.find((a) => a.id === ai.id);
      const latest = mine?.steps[mine.steps.length - 1];
      if (!mine || !latest) return 'level3';
      return mine.steps.some((s) => s.number === ai.step) ? k : aiSeat(ai.id, latest.number);
    });
    if (fixed.some((k, i) => k !== seats[i])) chooseSetup({ seats: fixed });
  }, [choices]);
  const setPlayers = (n: number) => {
    const seats = Array.from({ length: n }, (_, i) => setup.seats[i] ?? 'greedy');
    chooseSetup({ seats });
  };
  const setSeat = (seat: number, kind: SeatKind) =>
    chooseSetup({ seats: setup.seats.map((k, i) => (i === seat ? kind : k)) });

  return (
    <Screen testId="setup-screen">
      <SidePanel
        labelledBy="setup-heading"
        testId="setup"
        header={
          <>
            <Button
              icon
              variant="quiet"
              aria-label={strings.back}
              data-testid="back"
              className="-ml-2"
              onClick={() => controller.showTitle()}
            >
              <Icon name="back" />
            </Button>
            <h2 id="setup-heading" className="text-title font-bold tracking-tight">
              {strings.setupHeading}
            </h2>
          </>
        }
        footer={
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            data-testid="start"
            onClick={() => controller.start(setup)}
          >
            {strings.startMatch}
          </Button>
        }
      >
        <Field label={strings.modeLabel}>
          <Segmented
            label={strings.modeLabel}
            value={setup.mode}
            onChange={(mode) => chooseSetup({ mode })}
            options={MATCH_MODES.map((m) => ({
              value: m,
              label: strings.modes[m],
              testId: `mode-${m}`,
            }))}
          />
          <p className="mt-1.5 text-small text-pretty text-ink-soft" data-testid="mode-hint">
            {strings.modeHint[setup.mode]}
          </p>
        </Field>

        <section className="mb-3.5" aria-label={strings.seatsLabel}>
          <div className="mb-2 grid grid-cols-[88px_1fr] items-center gap-x-3">
            <span className="text-small font-medium">{strings.playersLabel}</span>
            <Segmented
              compact
              label={strings.playersLabel}
              value={setup.seats.length}
              onChange={setPlayers}
              options={playerOptions.map((n) => ({ value: n, label: n, testId: `players-${n}` }))}
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {setup.seats.map((kind, seat) => (
              <SeatCard
                // biome-ignore lint/suspicious/noArrayIndexKey: seats are positions
                key={seat}
                seat={seat}
                kind={kind}
                choices={choices}
                onChange={(k) => setSeat(seat, k)}
              />
            ))}
          </div>
        </section>

        <Field label={strings.mapLabel}>
          <IslandCard setup={setup} />
        </Field>

        <Field label={strings.rulesLabel}>
          <div className="grid grid-cols-[88px_1fr] items-center gap-x-3 gap-y-2">
            <span className="text-small font-medium">{strings.timerLabel}</span>
            <Segmented
              compact
              label={strings.timerLabel}
              value={setup.timer}
              onChange={(timer) => chooseSetup({ timer })}
              options={timers.map((t) => ({
                value: t,
                label: t === 0 ? strings.timerOff : strings.timerSeconds(t),
                testId: `timer-${t}`,
              }))}
            />
            <span className="text-small font-medium">{strings.spellsLabel}</span>
            <Segmented
              compact
              label={strings.spellsLabel}
              value={setup.spells}
              onChange={(spells) => chooseSetup({ spells })}
              options={spellSettings.map((k) => ({
                value: k,
                label: strings.spellSettings[k],
                testId: `spells-${k}`,
              }))}
            />
          </div>
          <p className="mt-1.5 text-small text-pretty text-ink-soft" data-testid="rules-hint">
            {strings.spellsHint[setup.spells]}
          </p>
        </Field>
      </SidePanel>
    </Screen>
  );
}

/** The island chosen, with its miniature, and the way to the map browser. */
function IslandCard({ setup }: { setup: MatchSetup }) {
  const map = mapFor(setup);
  const island = useMemo(() => loadIsland(map), [map]);
  const random = setup.mapId === RANDOM_CHOICE;
  return (
    <div className="flex items-center gap-3 rounded-card bg-surface/70 px-3 py-2.5 ring-1 ring-line">
      <IslandMiniature island={island} className="h-14 w-20 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-body font-semibold" data-testid="island-name">
          {random ? strings.randomIsland : map.name}
        </p>
        <p className="text-small text-ink-soft" data-testid={random ? 'random-name' : undefined}>
          {random ? map.name : map.description}
        </p>
        {setup.mode === 'points' && (
          <p className="text-small font-medium text-ink">
            {strings.targetPoints(pointsTarget(island.board))}
          </p>
        )}
      </div>
      <Button data-testid="change-island" onClick={() => controller.showMaps()}>
        {strings.changeIsland}
      </Button>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="mb-3.5">
      <Label>{label}</Label>
      {children}
    </section>
  );
}

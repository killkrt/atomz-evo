import { useMemo } from 'react';
import { controller, fits, mapFor } from '../app/controller.ts';
import { type MatchSetup, RANDOM_CHOICE, useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { sound } from '../audio/sound.ts';
import { pointsTarget } from '../engine/index.ts';
import { curatedIslands, loadIsland, type MapDefinition } from '../maps/index.ts';
import { IslandMiniature } from './IslandMiniature.tsx';
import { Button } from './kit/Button.tsx';
import { Icon } from './kit/Icon.tsx';
import { Screen } from './Screen.tsx';
import { chooseSetup, newIslandSeed } from './SetupScreen.tsx';
import { SidePanel } from './SidePanel.tsx';

/**
 * The map browser: every curated island and the random one, as cards with a
 * drawn miniature. Choosing a card shows that island live behind the panel.
 */
export function MapBrowser() {
  const setup = useHud((s) => s.setup);
  const players = setup.seats.length;
  return (
    <Screen testId="maps-screen">
      <SidePanel
        labelledBy="maps-heading"
        testId="maps"
        header={
          <>
            <Button
              icon
              variant="quiet"
              aria-label={strings.back}
              data-testid="back"
              className="-ml-2"
              onClick={() => controller.showSetup()}
            >
              <Icon name="back" />
            </Button>
            <h2 id="maps-heading" className="text-title font-bold tracking-tight">
              {strings.mapsHeading}
            </h2>
          </>
        }
        footer={
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            data-testid="use-island"
            onClick={() => controller.showSetup()}
          >
            {strings.useIsland}
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-2.5">
          {curatedIslands.map((m) => (
            <MapCard key={m.id} map={m} setup={setup} ok={fits(m.id, players)} />
          ))}
          <RandomCard setup={setup} />
        </div>
      </SidePanel>
    </Screen>
  );
}

function MapCard({ map, setup, ok }: { map: MapDefinition; setup: MatchSetup; ok: boolean }) {
  const island = useMemo(() => loadIsland(map), [map]);
  const on = setup.mapId === map.id;
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={!ok}
      data-testid={`map-${map.id}`}
      onClick={() => {
        sound.ui('click');
        chooseSetup({ mapId: map.id });
      }}
      className={`flex flex-col rounded-card p-3 text-left ring-1 transition-[box-shadow,background-color] duration-150 disabled:opacity-70 disabled:bg-surface/30 ${
        on
          ? 'bg-surface shadow-lift ring-2 ring-accent'
          : 'bg-surface/60 ring-line hover:bg-surface/90'
      }`}
    >
      <IslandMiniature island={island} className="mb-2 h-[72px] w-full" />
      <span className="flex items-center gap-1.5 text-body font-semibold">
        {map.name}
        {on && (
          <span className="ml-auto text-ink">
            <Icon name="check" size={18} />
          </span>
        )}
      </span>
      <span className="mt-0.5 text-small text-ink-soft">{map.description}</span>
      <span className="mt-auto pt-2 text-caption font-medium text-ink">
        {ok
          ? strings.playersRange(map.minPlayers, map.maxPlayers)
          : strings.notForPlayers(setup.seats.length)}
        {setup.mode === 'points' && ` · ${strings.targetPoints(pointsTarget(island.board))}`}
      </span>
    </button>
  );
}

function RandomCard({ setup }: { setup: MatchSetup }) {
  const on = setup.mapId === RANDOM_CHOICE;
  const shown = on ? setup : { ...setup, mapId: RANDOM_CHOICE };
  const map = mapFor(shown);
  const island = useMemo(() => loadIsland(map), [map]);
  return (
    <div
      className={`flex flex-col rounded-card p-3 ring-1 transition-[box-shadow,background-color] duration-150 ${
        on ? 'bg-surface shadow-lift ring-2 ring-accent' : 'bg-surface/60 ring-line'
      }`}
    >
      <button
        type="button"
        aria-pressed={on}
        data-testid={`map-${RANDOM_CHOICE}`}
        onClick={() => {
          sound.ui('click');
          chooseSetup({ mapId: RANDOM_CHOICE });
        }}
        className="flex flex-col rounded-[12px] text-left"
      >
        <IslandMiniature island={island} className="mb-2 h-[72px] w-full" />
        <span className="flex items-center gap-1.5 text-body font-semibold">
          {strings.randomIsland}
          {on && (
            <span className="ml-auto">
              <Icon name="check" size={18} />
            </span>
          )}
        </span>
        <span className="mt-0.5 text-small text-ink-soft" data-testid="random-name">
          {map.name}
        </span>
        <span className="mt-1 text-caption text-ink-soft">{strings.randomIslandIdea}</span>
      </button>
      <Button
        data-testid="new-island"
        className="mt-2 w-full"
        onClick={() => chooseSetup({ mapId: RANDOM_CHOICE, islandSeed: newIslandSeed() })}
      >
        <Icon name="shuffle" size={18} />
        {strings.newIsland}
      </Button>
    </div>
  );
}

import { useEffect, useMemo, useRef } from 'react';
import { controller, fits, mapFor } from '../app/controller.ts';
import { useSettings } from '../app/settings.ts';
import { type MatchSetup, RANDOM_CHOICE, useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { sound } from '../audio/sound.ts';
import { pointsTarget } from '../engine/index.ts';
import {
  curatedIslands,
  isRegularMapId,
  levelsMax,
  loadIsland,
  type MapDefinition,
  normalizeRegular,
  parseRegularMapId,
  REGULAR_RELIEFS,
  REGULAR_SHAPES,
  REGULAR_SIZE,
  type RegularParams,
  type RegularShape,
  regularIsland,
  regularMapId,
  regularStallRisk,
  thicknessRange,
} from '../maps/index.ts';
import { IslandMiniature } from './IslandMiniature.tsx';
import { Button } from './kit/Button.tsx';
import { Icon } from './kit/Icon.tsx';
import { Label } from './kit/Panel.tsx';
import { Segmented } from './kit/Segmented.tsx';
import { Slider } from './kit/Slider.tsx';
import { Screen } from './Screen.tsx';
import { chooseSetup, newIslandSeed } from './SetupScreen.tsx';
import { SidePanel } from './SidePanel.tsx';

/**
 * The map browser: every curated island, the random one and the regular one,
 * as cards with a drawn miniature. Choosing a card shows that island live
 * behind the panel; the regular island opens its shape, size and relief below.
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
          <RegularCard setup={setup} />
        </div>
        {isRegularMapId(setup.mapId) && <RegularEditor />}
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

function RegularCard({ setup }: { setup: MatchSetup }) {
  const regular = regularOf(
    useHud((s) => s.regular),
    setup.mapId,
  );
  const on = isRegularMapId(setup.mapId);
  const map = regularIsland(regular);
  const island = useMemo(() => loadIsland(map), [map]);
  return (
    <button
      type="button"
      aria-pressed={on}
      data-testid="map-regular"
      onClick={() => {
        sound.ui('click');
        chooseSetup({ mapId: regularMapId(regular) });
      }}
      className={`flex flex-col rounded-card p-3 text-left ring-1 transition-[box-shadow,background-color] duration-150 ${
        on
          ? 'bg-surface shadow-lift ring-2 ring-accent'
          : 'bg-surface/60 ring-line hover:bg-surface/90'
      }`}
    >
      <IslandMiniature island={island} className="mb-2 h-[72px] w-full" />
      <span className="flex items-center gap-1.5 text-body font-semibold">
        {strings.regularIsland}
        {on && (
          <span className="ml-auto">
            <Icon name="check" size={18} />
          </span>
        )}
      </span>
      <span className="mt-0.5 text-small text-ink-soft" data-testid="regular-name">
        {map.name}
      </span>
      <span className="mt-1 text-caption text-ink-soft">{strings.regularIslandIdea}</span>
      <span className="mt-auto pt-2 text-caption font-medium text-ink">
        {strings.playersRange(map.minPlayers, map.maxPlayers)}
        {setup.mode === 'points' && ` · ${strings.targetPoints(pointsTarget(island.board))}`}
      </span>
    </button>
  );
}

/**
 * The regular island as the player set it. When the setup plays a regular
 * island set some other way (a resumed match, the debug interface), that one.
 */
function regularOf(regular: RegularParams, mapId: string): RegularParams {
  if (regularMapId(regular) === mapId) return regular;
  return parseRegularMapId(mapId) ?? regular;
}

/** Applies a change to the regular island and plays on it. */
function setRegular(patch: Partial<RegularParams>): void {
  const { regular, setup } = useHud.getState();
  const next = { ...regularOf(regular, setup.mapId), ...patch };
  useHud.setState({ regular: next });
  chooseSetup({ mapId: regularMapId(next) });
}

/** Shape, size and relief of the regular island. */
function RegularEditor() {
  const mapId = useHud((s) => s.setup.mapId);
  const classic = useHud((s) => s.setup.mode === 'classic');
  const regular = regularOf(
    useHud((s) => s.regular),
    mapId,
  );
  // What the island is built from: the choice brought within what this shape and size can take.
  const p = normalizeRegular(regular);
  const thickness = thicknessRange(p.shape, p.width, p.depth);
  const most = levelsMax(p, p.relief);
  // The editor opens below the cards: it comes into view as it opens.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const reduced = useSettings.getState().reducedMotion;
    ref.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'instant' : 'smooth' });
  }, []);
  return (
    <section
      ref={ref}
      className="mt-4 scroll-mb-6"
      aria-labelledby="regular-heading"
      data-testid="regular-editor"
    >
      <h3 id="regular-heading" className="sr-only">
        {strings.regularHeading}
      </h3>
      <Label>{strings.shapeLabel}</Label>
      <Segmented
        label={strings.shapeLabel}
        value={p.shape}
        onChange={(shape) => setRegular({ shape })}
        options={REGULAR_SHAPES.map((k) => ({
          value: k,
          label: (
            <>
              <ShapeGlyph shape={k} />
              <span className="sr-only">{strings.shapes[k]}</span>
            </>
          ),
          testId: `shape-${k}`,
        }))}
      />
      <div className="mt-3 grid grid-cols-[64px_1fr_28px] items-center gap-x-3">
        <Size
          label={strings.widthLabel}
          value={p.width}
          min={REGULAR_SIZE.min}
          max={REGULAR_SIZE.max}
          testId="regular-width"
          onChange={(width) => setRegular({ width })}
        />
        <Size
          label={strings.depthLabel}
          value={p.depth}
          min={REGULAR_SIZE.min}
          max={REGULAR_SIZE.max}
          testId="regular-depth"
          onChange={(depth) => setRegular({ depth })}
        />
        {thickness && (p.shape === 'cross' || p.shape === 'ring') && (
          <Size
            label={strings.thicknessLabel[p.shape]}
            value={p.thickness}
            min={thickness.min}
            max={thickness.max}
            testId="regular-thickness"
            onChange={(t) => setRegular({ thickness: t })}
          />
        )}
      </div>
      <div className="mt-3">
        <Label>{strings.reliefLabel}</Label>
        <Segmented
          compact
          label={strings.reliefLabel}
          value={p.relief}
          onChange={(relief) => setRegular({ relief })}
          options={REGULAR_RELIEFS.map((k) => ({
            value: k,
            label: strings.reliefs[k],
            disabled: k !== 'flat' && levelsMax(p, k) < 2,
            testId: `relief-${k}`,
          }))}
        />
        <p className="mt-1.5 text-small text-pretty text-ink-soft" data-testid="relief-hint">
          {strings.reliefHint[p.relief]}
        </p>
        {classic && regularStallRisk(p) && (
          <p
            className="mt-1.5 text-small font-medium text-pretty text-ink"
            data-testid="stall-risk"
          >
            {strings.stallRisk}
          </p>
        )}
      </div>
      {p.relief !== 'flat' && (
        <div className="mt-2 grid grid-cols-[64px_1fr_28px] items-center gap-x-3">
          <Size
            label={strings.levelsLabel}
            value={p.levels}
            min={2}
            max={most}
            testId="regular-levels"
            onChange={(levels) => setRegular({ levels })}
          />
        </div>
      )}
    </section>
  );
}

/** One row of the editor: a name, a slider and the number it is set to. */
function Size({
  label,
  value,
  min,
  max,
  testId,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  testId: string;
  onChange: (value: number) => void;
}) {
  return (
    <>
      <span className="text-small font-medium">{label}</span>
      <Slider
        label={label}
        value={value}
        min={min}
        max={Math.max(min, max)}
        disabled={max <= min}
        testId={testId}
        onChange={onChange}
      />
      <span
        className="text-right text-small font-semibold tabular-nums"
        data-testid={`${testId}-value`}
      >
        {value}
      </span>
    </>
  );
}

/** A small outline of a shape, for the shape choice. */
function ShapeGlyph({ shape }: { shape: RegularShape }) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinejoin: 'round' as const,
  };
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width={22} height={22}>
      {shape === 'rectangle' && <rect x={3} y={6} width={18} height={12} rx={1.5} {...common} />}
      {shape === 'oval' && <ellipse cx={12} cy={12} rx={9} ry={7} {...common} />}
      {shape === 'diamond' && <path d="M12 3 L21 12 L12 21 L3 12 Z" {...common} />}
      {shape === 'cross' && <path d="M9 3 H15 V9 H21 V15 H15 V21 H9 V15 H3 V9 H9 Z" {...common} />}
      {shape === 'ring' && (
        <>
          <rect x={3} y={4} width={18} height={16} rx={1.5} {...common} />
          <rect x={8} y={9} width={8} height={6} rx={0.5} {...common} />
        </>
      )}
    </svg>
  );
}

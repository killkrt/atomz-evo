import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GREEDY_RATING, RANDOM_RATING } from '../ai/evaluate.ts';
import type { Checkpoint } from '../ai/profile.ts';
import { controller, WATCH_MIN, WATCH_TOP } from '../app/controller.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { training, useTraining } from '../app/training.ts';
import { Button } from './kit/Button.tsx';
import { Icon } from './kit/Icon.tsx';
import { Slider } from './kit/Slider.tsx';
import { Screen } from './Screen.tsx';
import { SidePanel } from './SidePanel.tsx';

/** Slider positions: 0 to SPEED_TOP spans WATCH_MIN to WATCH_TOP evenly on a log scale; the end is the maximum. */
const SPEED_STEPS = 100;
const SPEED_TOP = 94;

export function speedAt(u: number): number {
  if (u > SPEED_TOP) return Number.POSITIVE_INFINITY;
  return WATCH_MIN * (WATCH_TOP / WATCH_MIN) ** (u / SPEED_TOP);
}

export function positionOf(speed: number): number {
  if (!Number.isFinite(speed)) return SPEED_STEPS;
  return Math.round((Math.log(speed / WATCH_MIN) / Math.log(WATCH_TOP / WATCH_MIN)) * SPEED_TOP);
}

/**
 * The training screen (M6): the island shows the AI playing itself, the match
 * the training finished last; a light panel holds start and pause, the speed,
 * the strength curve, the counters, the win rates and the steps reached.
 */
export function TrainingScreen() {
  const t = useTraining();
  const islandName = useHud((s) => s.islandName);
  const [speed, setSpeed] = useState(controller.watchingSpeed);
  const [watching, setWatching] = useState<{ island: string; players: number } | null>(null);
  useEffect(() => {
    const id = setInterval(() => {
      const m = controller.watchedMatch;
      setWatching(m ? { island: useHud.getState().islandName, players: m.players } : null);
      // The speed can also be set from outside the slider (the debug interface).
      setSpeed(controller.watchingSpeed);
    }, 500);
    return () => clearInterval(id);
  }, []);
  const last = t.history[t.history.length - 1];
  const running = t.status === 'running' || t.status === 'starting';
  const pausing = t.status === 'pausing';
  const started = t.history.length > 0 || t.matches > 0;
  return (
    <Screen testId="training-screen">
      <SidePanel
        labelledBy="training-heading"
        testId="training"
        fit
        header={
          <>
            <Button
              icon
              variant="quiet"
              aria-label={strings.back}
              data-testid="back"
              className="-ml-2"
              onClick={() => controller.showLab()}
            >
              <Icon name="back" />
            </Button>
            <h2
              id="training-heading"
              className="min-w-0 truncate text-title font-bold tracking-tight"
            >
              {strings.trainingHeading(t.name)}
            </h2>
          </>
        }
      >
        <div className="flex items-center gap-3">
          <Button
            variant="primary"
            size="lg"
            className="min-w-[180px]"
            data-testid="train-toggle"
            data-status={t.status}
            disabled={pausing}
            onClick={() => void (running ? training.pause() : training.start())}
          >
            <Icon name={running ? 'pause' : 'play'} />
            {pausing
              ? strings.pausingTraining
              : running
                ? strings.pauseTraining
                : started
                  ? strings.resumeTraining
                  : strings.startTraining}
          </Button>
          <p
            className="min-w-0 text-small text-ink-soft"
            aria-live="polite"
            data-testid="training-status"
          >
            {t.measuring
              ? strings.measuring
              : running && t.rate > 0
                ? strings.perMinute(t.rate)
                : ''}
          </p>
        </div>

        <div className="mt-4 grid grid-cols-[auto_1fr_auto] items-center gap-x-3">
          <span className="text-small font-medium">{strings.watchSpeed}</span>
          <Slider
            label={strings.watchSpeed}
            testId="watch-speed"
            min={0}
            max={SPEED_STEPS}
            value={positionOf(speed)}
            onChange={(u) => {
              const v = speedAt(u);
              setSpeed(v);
              controller.setWatchSpeed(v);
            }}
          />
          <span
            className="w-12 text-right text-body font-semibold tabular-nums"
            data-testid="watch-speed-value"
          >
            {strings.speedValue(speed)}
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat
            label={strings.matchesPlayed}
            value={t.matches.toLocaleString('en')}
            testId="stat-matches"
          />
          <Stat
            label={strings.timeTrained}
            value={strings.duration(t.seconds)}
            testId="stat-time"
          />
          <Stat
            label={strings.vsRandom}
            value={last ? `${Math.round(last.vsRandom * 100)}%` : '–'}
            testId="stat-random"
          />
          <Stat
            label={strings.vsGreedy}
            value={last ? `${Math.round(last.vsGreedy * 100)}%` : '–'}
            testId="stat-greedy"
          />
        </dl>

        <section className="mt-4" aria-labelledby="curve-heading">
          <h3 id="curve-heading" className="mb-1 text-small font-semibold">
            {strings.strengthCurve}
          </h3>
          <StrengthCurve history={t.history} />
        </section>

        <section className="mt-4" aria-labelledby="steps-heading">
          <h3 id="steps-heading" className="text-small font-semibold">
            {strings.stepsHeading}
          </h3>
          <p className="mb-2 text-small text-pretty text-ink-soft">{strings.stepsHint}</p>
          <ol className="flex flex-wrap gap-1.5" data-testid="steps">
            {t.steps.map((s, i) => {
              // The latest step is the one the AI plays at now: it is marked, and says so.
              const latest = i === t.steps.length - 1;
              return (
                <li
                  key={s.number}
                  data-testid={`step-${s.number}`}
                  data-latest={latest || undefined}
                  className={`flex items-baseline gap-1.5 rounded-full px-3 py-1.5 text-small ring-1 ${
                    latest ? 'bg-accent text-accent-ink ring-accent' : 'bg-surface/70 ring-line'
                  }`}
                >
                  <span className="font-semibold">{strings.stepName(s.number)}</span>
                  <span className="tabular-nums opacity-80">{strings.ratingShort(s.rating)}</span>
                  {latest && <span className="opacity-80">{strings.latestTag}</span>}
                </li>
              );
            })}
          </ol>
        </section>

        <p className="mt-4 text-small text-ink-soft" data-testid="watching">
          {watching
            ? strings.watching(watching.island || islandName, watching.players)
            : strings.waitingMatch}
        </p>
      </SidePanel>
      <NewStep step={t.newStep} />
    </Screen>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-card bg-surface/70 px-3 py-2 ring-1 ring-line">
      <dt className="text-[12px] font-medium text-ink-soft">{label}</dt>
      <dd className="text-lead font-semibold tabular-nums" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

/**
 * The moment a new step of strength is reached: a card over the island, for a few
 * seconds, with the step and its rating.
 */
function NewStep({ step }: { step: { number: number; key: number } | null }) {
  const steps = useTraining((t) => t.steps);
  const [shown, setShown] = useState<{ number: number; key: number } | null>(null);
  useEffect(() => {
    if (!step) return;
    setShown(step);
    const id = setTimeout(() => setShown(null), 4200);
    return () => clearTimeout(id);
  }, [step]);
  const rating = shown ? steps.find((s) => s.number === shown.number)?.rating : undefined;
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-[12vh] flex justify-center px-4 lg:right-[540px]"
      aria-live="polite"
    >
      <AnimatePresence mode="wait">
        {shown && (
          <motion.div
            key={shown.key}
            data-testid="new-step"
            initial={{ opacity: 0, y: -12, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-w-[240px] flex-col items-center rounded-card bg-panel-strong px-8 py-4 text-center shadow-panel ring-1 ring-line"
          >
            <span className="text-small font-semibold tracking-wide text-ink-soft uppercase">
              {strings.newStepTitle}
            </span>
            <span className="text-headline font-bold tracking-tight whitespace-nowrap">
              {strings.stepName(shown.number)}
            </span>
            {rating !== undefined && (
              <span className="text-body text-ink-soft">{strings.rating(rating)}</span>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const PAD = { left: 40, right: 16, top: 12, bottom: 26 };

/** A round step for an axis: 1, 2, 5, 10 … giving about `ticks` divisions. */
function niceStep(span: number, ticks: number): number {
  const raw = span / ticks;
  const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  for (const m of [1, 2, 5, 10]) if (raw <= m * mag) return m * mag;
  return 10 * mag;
}

/**
 * The rating at each checkpoint over the matches played, in the report's chart
 * language: one line in ink, a dot where a new step was reached, and the two
 * reference bots as dashed lines.
 */
export function StrengthCurve({
  history,
  height = 170,
}: {
  history: readonly Checkpoint[];
  height?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(400);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(220, Math.round(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height;
  const maxMatches = Math.max(1, ...history.map((c) => c.matches));
  const ratings = history.map((c) => c.rating);
  const lo = Math.min(RANDOM_RATING, ...ratings);
  const hiRaw = Math.max(GREEDY_RATING + 200, ...ratings);
  const yStep = niceStep(hiRaw - lo, 4);
  const yMin = Math.floor(lo / yStep) * yStep;
  const yMax = Math.ceil(hiRaw / yStep) * yStep;
  const x = (m: number) => PAD.left + (m / maxMatches) * (W - PAD.left - PAD.right);
  const y = (v: number) =>
    H - PAD.bottom - ((v - yMin) / (yMax - yMin)) * (H - PAD.top - PAD.bottom);
  const d = history
    .map((c, i) => `${i ? 'L' : 'M'}${x(c.matches).toFixed(1)},${y(c.rating).toFixed(1)}`)
    .join('');
  const yTicks: number[] = [];
  for (let v = yMin; v <= yMax; v += yStep) yTicks.push(v);
  const xStep = Math.max(1, niceStep(maxMatches, 3));
  const xTicks: number[] = [];
  if (history.length > 1) for (let m = 0; m <= maxMatches; m += xStep) xTicks.push(m);
  const description = strings.strengthDescription(
    history.map((c) => `${c.matches.toLocaleString('en')}: ${c.rating}`).join(', ') || '–',
  );
  return (
    <div ref={ref}>
      <svg
        role="img"
        aria-label={description}
        data-testid="strength-curve"
        data-points={history.length}
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block overflow-visible"
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(v)}
              y2={y(v)}
              stroke="rgb(34 48 44 / 0.1)"
            />
            <text
              x={PAD.left - 8}
              y={y(v) + 4}
              textAnchor="end"
              className="fill-ink-soft text-[11px] tabular-nums"
            >
              {v}
            </text>
          </g>
        ))}
        {[
          { v: RANDOM_RATING, label: strings.botKinds.random },
          { v: GREEDY_RATING, label: strings.botKinds.greedy },
        ].map((b) => (
          <g key={b.label}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(b.v)}
              y2={y(b.v)}
              stroke="rgb(34 48 44 / 0.45)"
              strokeDasharray="4 4"
            />
            <text
              x={W - PAD.right}
              y={y(b.v) - 5}
              textAnchor="end"
              className="fill-ink-soft text-[11px] font-semibold"
            >
              {b.label}
            </text>
          </g>
        ))}
        {xTicks.map((m) => (
          <text
            key={m}
            x={x(m)}
            y={H - 8}
            textAnchor="middle"
            className="fill-ink-soft text-[11px] tabular-nums"
          >
            {m.toLocaleString('en')}
          </text>
        ))}
        {history.length === 0 && (
          <text
            x={(PAD.left + W - PAD.right) / 2}
            y={H / 2}
            textAnchor="middle"
            className="fill-ink-soft text-[12px]"
          >
            {strings.curveEmpty}
          </text>
        )}
        {history.length > 0 && (
          <>
            <path
              d={d}
              fill="none"
              stroke="rgb(34 48 44 / 0.25)"
              strokeWidth={4.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={d}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth={2.6}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </>
        )}
        {history.map((c) =>
          c.step >= 0 ? (
            <circle
              key={c.matches}
              cx={x(c.matches)}
              cy={y(c.rating)}
              r={4.5}
              fill="var(--color-accent)"
              stroke="var(--color-surface)"
              strokeWidth={2}
            />
          ) : null,
        )}
      </svg>
    </div>
  );
}

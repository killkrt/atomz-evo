import { AnimatePresence, motion } from 'motion/react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { controller } from '../app/controller.ts';
import { playerColors } from '../app/palette.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import type { SpellKind } from '../engine/index.ts';
import { CapturedChart } from './CapturedChart.tsx';
import { Button } from './kit/Button.tsx';
import { Icon, SpellIcon } from './kit/Icon.tsx';
import { PlayerDot } from './kit/PlayerDot.tsx';
import { Toast } from './kit/Toast.tsx';
import { useOccupy } from './occupy.ts';
import { SoundButton } from './SoundControls.tsx';

const NOTICE_MS = 4500;

/** The match HUD: who plays, in what order, with what; the turn; spells; pause. */
export function Hud({ lesson = false }: { lesson?: boolean }) {
  const phase = useHud((s) => s.phase);
  const headerRef = useRef<HTMLElement>(null);
  useOccupy(headerRef, 'top');
  // The scores chart: open while the mouse points at the players, kept open by a tap or its button.
  const scores = phase === 'playing' && !lesson;
  const [pinned, setPinned] = useState(false);
  // A chart kept open closes on a tap anywhere else.
  useEffect(() => {
    if (!pinned) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.('[data-scores]')) setPinned(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [pinned]);
  return (
    <>
      <header
        ref={headerRef}
        className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-4 sm:p-5"
      >
        <PlayersBar scores={scores} pinned={pinned} onToggle={() => setPinned((v) => !v)} />
        {!lesson && phase === 'playing' && (
          <div className="pointer-events-auto flex shrink-0 gap-2">
            <Button
              icon
              data-scores
              aria-label={strings.showScores}
              title={strings.showScores}
              aria-pressed={pinned}
              data-testid="scores-toggle"
              onClick={() => setPinned((v) => !v)}
              className={pinned ? 'bg-surface ring-ink/30' : ''}
            >
              <Icon name="chart" />
            </Button>
            <Button
              icon
              aria-label={strings.report.open}
              title={strings.report.open}
              data-testid="report-toggle"
              onClick={() => controller.openReport()}
            >
              <Icon name="report" />
            </Button>
            <Button
              icon
              aria-label={strings.resetView}
              title={strings.resetView}
              data-testid="reset-view"
              onClick={() => controller.resetView()}
            >
              <ResetViewIcon />
            </Button>
            <SoundButton />
            <Button
              icon
              aria-label={strings.pause}
              title={strings.pause}
              data-testid="pause"
              onClick={() => controller.pause()}
            >
              <Icon name="pause" />
            </Button>
          </div>
        )}
      </header>
      {phase === 'playing' && <TurnBar lesson={lesson} />}
      {phase === 'playing' && !lesson && <SpellTray />}
      <AimFrame />
      {!lesson && <Handover />}
    </>
  );
}

/**
 * Every player in turn order: their mark, who plays them, whether they are
 * still in, their points. Pointing at the bar shows the scores of every player
 * over the turns; a tap on it, or the chart button beside pause, keeps them open.
 */
function PlayersBar({
  scores,
  pinned,
  onToggle,
}: {
  scores: boolean;
  pinned: boolean;
  onToggle: () => void;
}) {
  const { current, eliminated, phase, seats, mode, points, target, winner } = useHud();
  const playing = phase === 'playing';
  const [hovered, setHovered] = useState(false);
  const open = scores && (hovered || pinned);
  return (
    <div
      data-scores
      className="pointer-events-auto relative min-w-0"
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setHovered(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setHovered(false);
      }}
    >
      <section
        aria-label={strings.playersInMatch}
        className="flex min-w-0 flex-wrap items-center gap-1 rounded-[24px] bg-panel p-1.5 ring-1 ring-line backdrop-blur-md"
        onPointerUp={(e) => {
          // A tap on the bar shows the chart on touch screens, where there is no pointing.
          if (scores && e.pointerType !== 'mouse') onToggle();
        }}
      >
        {eliminated.map((out, p) => {
          const active = playing && p === current;
          const bot = seats[p] !== undefined && seats[p] !== 'human';
          const isAi = bot && seats[p] !== 'random' && seats[p] !== 'greedy';
          const score = points[p] ?? 0;
          const share = target > 0 ? Math.min(1, score / target) : 0;
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: seats are fixed for the whole match
              key={p}
              data-testid={`seat-${p}`}
              data-active={active || undefined}
              data-out={out || undefined}
              data-bot={bot || undefined}
              data-winner={winner === p || undefined}
              aria-current={active ? 'true' : undefined}
              className={`relative isolate flex h-11 items-center gap-2 rounded-full px-3 text-body font-medium transition-colors duration-200 ${
                active ? 'text-ink' : 'text-ink-soft'
              }`}
            >
              {/* The player to play: a pill that slides from seat to seat, underlined in their colour. */}
              {active && (
                <motion.span
                  layoutId="active-seat"
                  aria-hidden="true"
                  data-testid="active-seat"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 -z-10 rounded-full bg-surface shadow-lift"
                  style={{
                    boxShadow: `0 0 0 2px ${playerColors[p]}, 0 2px 10px -2px ${playerColors[p]}99`,
                  }}
                />
              )}
              <span className={out ? 'opacity-40' : ''}>
                <PlayerDot player={p} size={13} />
              </span>
              {/* Short seat labels on narrow screens, so six seats fit. */}
              <span className={`sr-only xl:not-sr-only ${out ? 'line-through' : ''}`}>
                {strings.playerName(p)}
              </span>
              <span aria-hidden="true" className={`xl:hidden ${out ? 'line-through' : ''}`}>
                {strings.playerShort(p)}
              </span>
              {bot && (
                <span className="rounded-full bg-ink/8 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                  {isAi ? strings.aiTag : strings.botTag}
                </span>
              )}
              {out && (
                <span className="rounded-full bg-ink/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink">
                  {strings.out}
                </span>
              )}
              {mode === 'points' && !out && (
                <span
                  className="flex items-center gap-1.5"
                  data-testid={`points-${p}`}
                  data-points={score}
                >
                  <span className="sr-only">{strings.pointsOf(score, target)}</span>
                  <span
                    aria-hidden="true"
                    className="relative h-2 w-10 overflow-hidden lg:w-14 rounded-full bg-ink/12"
                  >
                    <span
                      className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500"
                      style={{ width: `${share * 100}%`, background: playerColors[p] }}
                    />
                  </span>
                  <span aria-hidden="true" className="text-small tabular-nums text-ink">
                    {score}
                  </span>
                </span>
              )}
            </div>
          );
        })}
        {/* The target in words on wide screens; on narrow ones the bars show the way to it. */}
        {mode === 'points' && (
          <span
            className="sr-only px-2.5 text-small font-medium text-ink-soft lg:not-sr-only"
            data-testid="target"
          >
            {strings.targetPoints(target)}
          </span>
        )}
      </section>
      <AnimatePresence>
        {open && (
          <motion.div
            data-testid="scores"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="absolute top-full left-0 mt-2 w-[min(360px,calc(100vw-2rem))] rounded-card bg-panel-strong px-4 pt-3 pb-2 shadow-panel ring-1 ring-line backdrop-blur-xl"
          >
            <ScoresChart />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Every player's captured pawns (their points) after each turn so far. */
function ScoresChart() {
  const { history, seats, mode, target, points, eliminated, current } = useHud();
  // The target line only once someone is within reach of it: until then the scale follows
  // the scores, so the lines do not lie flat along the bottom; the title gives the target.
  const best = Math.max(0, ...points);
  const near = mode === 'points' && best >= target * 0.35;
  return (
    <CapturedChart
      history={history.length > 0 ? history : [seats.map(() => 0)]}
      players={seats.length}
      target={near ? target : null}
      title={strings.scoresTitle(mode, target)}
      descriptionOf={strings.scoresDescription}
      testId="scores-chart"
      height={130}
      eliminated={eliminated}
      current={current}
    />
  );
}

const coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** The line at the bottom: whose turn it is, the timer, the spell to aim, and the last notice. */
function TurnBar({ lesson }: { lesson: boolean }) {
  const { current, turn, chain, notice, thinking, pending, deadline, seats } = useHud();
  // The controls are explained in the first two rounds only.
  const early = turn < seats.length * 2;
  const ref = useRef<HTMLDivElement>(null);
  useOccupy(ref, 'bottom');
  const name = strings.playerName(current);
  const colour = playerColors[current] ?? '#888';
  const human = seats[current] === 'human';
  const [hidden, setHidden] = useState<number | null>(null);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setHidden(notice.key), NOTICE_MS);
    return () => clearTimeout(id);
  }, [notice]);
  const shownNotice = notice && notice.key !== hidden ? notice : null;
  const hint = coarsePointer ? strings.controlsHintTouch : strings.controlsHintMouse;
  if (lesson) return null;
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 p-5 sm:p-6"
    >
      <Toast text={shownNotice?.text ?? null} id={shownNotice?.key ?? 0} testId="notice" />
      <output
        aria-live="polite"
        data-testid="turn"
        data-pending={pending ?? undefined}
        data-player={current}
        className={`relative isolate flex min-h-12 max-w-full items-center gap-3 rounded-[26px] px-5 py-2.5 text-lead font-semibold shadow-lift backdrop-blur-md transition-[background-color,box-shadow] duration-300 ${
          pending ? 'spell-bar ring-1 ring-[var(--spell)] pl-3' : 'bg-panel-strong'
        }`}
        style={
          pending
            ? spellStyle(pending)
            : {
                // The player to play rings the bar in their colour.
                boxShadow: `0 0 0 2px ${colour}, 0 4px 16px -4px ${colour}88`,
              }
        }
      >
        {/* A sweep of the new player's colour across the bar as the turn passes to them. */}
        {!pending && !chain && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[26px]"
          >
            <motion.span
              key={`${current}-${turn}`}
              data-testid="turn-sweep"
              initial={{ x: '-100%', opacity: 1 }}
              animate={{ x: '100%', opacity: 0.6 }}
              transition={{ duration: 0.85, ease: [0.4, 0, 0.2, 1] }}
              className="absolute inset-0"
              style={{
                background: `linear-gradient(90deg, transparent, ${colour}66 45%, ${colour}66 55%, transparent)`,
              }}
            />
          </span>
        )}
        {pending ? (
          <SpellMedallion spell={pending} />
        ) : (
          <motion.span
            key={current}
            className="relative inline-flex"
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 460, damping: 20 }}
          >
            <PlayerDot player={current} />
          </motion.span>
        )}
        {chain ? (
          <>
            <span>{strings.chainReaction}</span>
            <button
              type="button"
              data-testid="fast-forward"
              aria-label={strings.fastForward}
              title={strings.fastForward}
              onClick={() => controller.fastForward()}
              className="pointer-events-auto -my-2 -mr-3 ml-1 inline-flex size-11 items-center justify-center rounded-full text-ink-soft hover:bg-ink/8 hover:text-ink"
            >
              <Icon name="fastForward" />
            </button>
          </>
        ) : pending ? (
          <span className="flex min-w-0 flex-col py-0.5 leading-tight">
            <span className="spell-caption text-caption font-semibold uppercase tracking-[0.08em]">
              {strings.spellActive}
            </span>
            <span>
              <span className="sr-only">{name} · </span>
              <span data-testid="aim">{strings.aimPrompt(pending)}</span>
            </span>
            <span className="text-small font-normal text-pretty text-ink-soft">
              {strings.spellEffect[pending]}
            </span>
          </span>
        ) : (
          <>
            <motion.span
              key={current}
              className="relative"
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            >
              {name}{' '}
              <span className="font-normal text-ink-soft">
                {thinking || !human ? strings.thinking : strings.toPlay}
              </span>
            </motion.span>
            <span className="relative text-small font-normal text-ink-soft tabular-nums">
              {strings.turnNumber(Math.floor(turn) + 1)}
            </span>
            {deadline !== null && <Countdown deadline={deadline} />}
          </>
        )}
      </output>
      {/* A fixed-height hint line, so the framing of the island stays still. */}
      <p
        className={`flex h-6 items-center rounded-full bg-panel px-3 text-small text-ink-soft backdrop-blur-md ${
          chain || !human || pending || !early ? 'invisible' : ''
        }`}
      >
        {hint}
      </p>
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
      className={`rounded-full px-2.5 py-0.5 text-body font-semibold tabular-nums transition-colors ${
        s <= 5 ? 'bg-danger text-accent-ink' : 'bg-ink/8 text-ink'
      }`}
    >
      <span aria-hidden="true">{strings.secondsLeft(s)}</span>
      <span className="sr-only">{strings.timeLeft(s)}</span>
    </span>
  );
}

/**
 * The spells on the island, with what each does and how long it stays. A card
 * the player has read folds away, with its check, into a round token in a row
 * under the cards; a tap on the token opens the card again. New spells come in
 * open.
 */
function SpellTray() {
  const spells = useHud((s) => s.spells);
  // Above the spell's medallion, which stands out of the top of the turn bar while it is aimed.
  const aiming = useHud((s) => s.pending !== null);
  // The spells folded away, by `cell-spell`. A key whose spell has gone does no harm: a spell
  // that comes back on the same cell is the same kind of reminder.
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const fold = (key: string, on: boolean) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  if (spells.length === 0) return null;
  const keyed = spells.map((s) => ({ ...s, key: `${s.cell}-${s.spell}` }));
  const open = keyed.filter((s) => !folded.has(s.key));
  const shut = keyed.filter((s) => folded.has(s.key));
  return (
    <aside
      aria-label={strings.spellsOnBoard}
      data-testid="spell-tray"
      className={`pointer-events-none absolute left-4 flex max-w-[280px] flex-col gap-1.5 sm:left-5 lg:bottom-6 ${
        aiming ? 'bottom-[172px]' : 'bottom-[132px]'
      }`}
    >
      <AnimatePresence initial={false}>
        {open.map((s) => (
          <motion.div
            key={s.key}
            layout
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -8 }}
            transition={{ duration: 0.22 }}
            data-testid="tray-spell"
            data-spell={s.spell}
            className="flex items-center gap-2.5 rounded-[18px] bg-panel py-1.5 pr-1 pl-1.5 ring-1 ring-line backdrop-blur-md"
          >
            <SpellIcon spell={s.spell} size={30} />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-small font-semibold">{strings.spellName(s.spell)}</span>
              <span className="block text-caption text-ink-soft">{strings.spellRule[s.spell]}</span>
              {s.turnsLeft !== null && (
                <span className="block text-caption text-ink-faint">
                  {strings.spellTurnsLeft(s.turnsLeft)}
                </span>
              )}
            </span>
            <button
              type="button"
              aria-label={strings.spellHide(s.spell)}
              title={strings.spellHide(s.spell)}
              data-testid="tray-spell-hide"
              onClick={() => fold(s.key, true)}
              className="pointer-events-auto flex size-11 shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-ink/8 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
            >
              <Icon name="check" size={18} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
      {shut.length > 0 && (
        <motion.div layout className="flex flex-wrap gap-1.5">
          <AnimatePresence initial={false}>
            {shut.map((s) => (
              <motion.button
                key={s.key}
                type="button"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{ duration: 0.18 }}
                aria-label={strings.spellShow(s.spell)}
                title={strings.spellShow(s.spell)}
                data-testid="tray-spell-folded"
                data-spell={s.spell}
                onClick={() => fold(s.key, false)}
                className="pointer-events-auto relative flex size-11 items-center justify-center rounded-full bg-panel ring-1 ring-line backdrop-blur-md focus-visible:outline-2 focus-visible:outline-ink"
              >
                <SpellIcon spell={s.spell} size={30} />
                {s.turnsLeft !== null && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 flex size-[18px] items-center justify-center rounded-full bg-ink text-[11px] font-semibold tabular-nums text-accent-ink"
                  >
                    {s.turnsLeft}
                  </span>
                )}
              </motion.button>
            ))}
          </AnimatePresence>
        </motion.div>
      )}
    </aside>
  );
}

/** The CSS variable `--spell`, the hue of a spell's magic, for the elements that take it on. */
function spellStyle(spell: SpellKind): CSSProperties {
  return { '--spell': `var(--spell-${spell})` } as CSSProperties;
}

/**
 * The spell waiting for its target, large: a medallion standing out of the top
 * of the turn bar, dropping into place as the spell is claimed, with a slow ring of runes turning round it
 * in the spell's hue.
 */
function SpellMedallion({ spell }: { spell: SpellKind }) {
  return (
    <motion.span
      key={spell}
      data-testid="spell-medallion"
      initial={{ scale: 1.7, opacity: 0, y: -24 }}
      animate={{ scale: 1, opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      className="relative -mt-12 -mb-4 grid size-[92px] shrink-0 place-items-center rounded-full bg-surface"
      style={{ boxShadow: '0 0 0 2px var(--spell), 0 6px 22px -4px var(--spell)' }}
    >
      {/* A ring of runes turning slowly: the spell waits for its target. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        className="rune-ring pointer-events-none absolute inset-[-10px] size-[112px]"
      >
        <circle
          cx="50"
          cy="50"
          r="47"
          fill="none"
          stroke="var(--spell)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray="1 7 9 7"
        />
      </svg>
      <SpellIcon spell={spell} size={80} />
    </motion.span>
  );
}

/**
 * While a spell waits for its target: a frame in the hue of the spell round
 * the whole view, so the change of mode is clear at a glance (the world is
 * muted by the renderer at the same time). It never takes the pointer.
 */
function AimFrame() {
  const spell = useHud((s) =>
    s.phase === 'playing' && s.pending !== null && !s.chain ? s.pending : null,
  );
  return (
    <AnimatePresence>
      {spell && (
        <motion.div
          data-testid="aim-frame"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="pointer-events-none absolute inset-0"
          style={{ boxShadow: `inset 0 0 0 3px var(--spell-${spell})` }}
        />
      )}
    </AnimatePresence>
  );
}

/**
 * The hand-over between two humans on one device: the next player's mark and
 * name, large, for a moment, and a thin frame in their colour round the screen.
 * It never blocks the board.
 */
function Handover() {
  const handover = useHud((s) => s.handover);
  // Gone as soon as the player acts (the next move clears it), or after a moment. Derived,
  // not copied into state, so a burst of moves never sets state from an effect.
  const [expired, setExpired] = useState(-1);
  useEffect(() => {
    if (!handover) return;
    const key = handover.key;
    const id = setTimeout(() => setExpired(key), 1500);
    return () => clearTimeout(id);
  }, [handover]);
  const shown = handover && handover.key !== expired ? handover : null;
  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          key={shown.key}
          data-testid="handover"
          data-player={shown.player}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          className="pointer-events-none absolute inset-0 grid place-items-center"
          style={{ boxShadow: `inset 0 0 0 5px ${playerColors[shown.player] ?? '#888'}b3` }}
        >
          <motion.div
            initial={{ scale: 0.94, y: 8 }}
            animate={{ scale: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="flex items-center gap-4 rounded-panel bg-panel-strong px-7 py-5 shadow-panel ring-1 ring-line backdrop-blur-xl"
          >
            <PlayerDot player={shown.player} size={40} />
            <div>
              <p className="text-caption font-semibold uppercase tracking-[0.08em] text-ink-soft">
                {strings.yourTurn}
              </p>
              <p className="text-headline font-bold tracking-tight">
                {strings.playerName(shown.player)}
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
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

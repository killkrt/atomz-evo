/**
 * How to play: a short interactive lesson on a tiny island (M5). Each step sets
 * up a position, marks the cells to play, and waits for the learner to do it;
 * the board then shows the rule at work. The steps teach the rules of concept §3
 * and §4 in the order a first match needs them.
 */

import { create } from 'zustand';
import type { MatchEvent, PositionSpec } from '../engine/index.ts';
import { lessonIsland } from '../maps/index.ts';
import { controller } from './controller.ts';
import { useHud } from './store.ts';

/** The cells of the lesson island, by grid position (see maps/lesson.ts). */
const C = {
  topBack: 0, // (0, 0) height 3
  topEdge: 1, // (1, 0) height 3
  stepEnd: 2, // (2, 0) height 2, under the tree's side
  topSide: 3, // (0, 1) height 3
  inner: 4, // (1, 1) height 2
  middle: 5, // (2, 1) height 2, four outlets
  east: 6, // (3, 1) height 2
  corner: 7, // (0, 2) height 2
  south: 8, // (1, 2) height 2
  southEast: 9, // (2, 2) height 2
  pit: 10, // (3, 2) height 1, no outlets
} as const;

export type LessonStepId = 'place' | 'burst' | 'capture' | 'downhill' | 'chain' | 'spell' | 'win';

export interface LessonStep {
  readonly id: LessonStepId;
  /** The position the step starts from; null starts on the empty island. */
  readonly spec: PositionSpec | null;
  /** Cells the learner may play to start the step, marked on the board; null lets any legal cell. */
  readonly cells: readonly number[] | null;
  /** Whether the events of a move show the rule the step teaches. */
  readonly done: (events: readonly MatchEvent[]) => boolean;
}

const two = { playerCount: 2, current: 0, played: [0, 1] } as const;

export const LESSON: readonly LessonStep[] = [
  {
    id: 'place',
    spec: null,
    cells: null,
    done: (e) => e.some((x) => x.type === 'placed'),
  },
  {
    id: 'burst',
    spec: {
      ...two,
      cells: [
        { cell: C.middle, owner: 0, count: 4 },
        { cell: C.topBack, owner: 1, count: 1 },
      ],
    },
    cells: [C.middle],
    done: (e) => e.some((x) => x.type === 'burst'),
  },
  {
    id: 'capture',
    spec: {
      ...two,
      cells: [
        { cell: C.inner, owner: 0, count: 2 },
        { cell: C.middle, owner: 1, count: 2 },
        { cell: C.south, owner: 1, count: 1 },
        { cell: C.topBack, owner: 1, count: 1 },
      ],
    },
    cells: [C.inner],
    done: (e) => e.some((x) => x.type === 'captured' && x.from === 1),
  },
  {
    id: 'downhill',
    spec: {
      ...two,
      cells: [
        { cell: C.topEdge, owner: 0, count: 3 },
        { cell: C.inner, owner: 1, count: 1 },
        { cell: C.stepEnd, owner: 1, count: 1 },
        { cell: C.south, owner: 1, count: 2 },
      ],
    },
    cells: [C.topEdge],
    done: (e) => e.some((x) => x.type === 'burst'),
  },
  {
    id: 'chain',
    spec: {
      ...two,
      cells: [
        { cell: C.middle, owner: 0, count: 4 },
        { cell: C.southEast, owner: 0, count: 3 },
        { cell: C.south, owner: 0, count: 3 },
        { cell: C.east, owner: 1, count: 1 },
        { cell: C.inner, owner: 1, count: 1 },
        { cell: C.corner, owner: 1, count: 1 },
        { cell: C.topSide, owner: 1, count: 2 },
      ],
    },
    cells: [C.middle],
    done: (e) => e.filter((x) => x.type === 'wave').length >= 2,
  },
  {
    id: 'spell',
    spec: {
      ...two,
      cells: [
        { cell: C.southEast, owner: 0, count: 1 },
        { cell: C.topBack, owner: 1, count: 2 },
        { cell: C.topSide, owner: 1, count: 2 },
        { cell: C.corner, owner: 1, count: 1 },
      ],
      spells: [{ cell: C.stepEnd, spell: 'convert' }],
    },
    cells: [C.stepEnd],
    done: (e) => e.some((x) => x.type === 'converted'),
  },
  {
    id: 'win',
    spec: {
      ...two,
      cells: [
        { cell: C.middle, owner: 0, count: 4 },
        { cell: C.inner, owner: 0, count: 1 },
        { cell: C.east, owner: 1, count: 2 },
      ],
    },
    cells: [C.middle],
    done: (e) => e.some((x) => x.type === 'won'),
  },
];

export interface LessonState {
  step: number;
  /** The learner has done what the step asks; the board has shown it. */
  done: boolean;
  /** A spell was claimed in this step and now waits to be aimed. */
  aiming: boolean;
}

export const useLesson = create<LessonState>(() => ({ step: 0, done: false, aiming: false }));

/** Starts the lesson from its first step. */
export function startLesson(): void {
  showStep(0);
}

/** Moves on to the next step, or leaves the lesson after the last one. */
export function nextStep(): void {
  const { step } = useLesson.getState();
  if (step + 1 < LESSON.length) showStep(step + 1);
  else leaveLesson();
}

/** Sets the current step up again, as it was. */
export function retryStep(): void {
  showStep(useLesson.getState().step);
}

/** Back to the title screen. */
export function leaveLesson(): void {
  controller.restrict = null;
  controller.onMoveShown = null;
  controller.quit();
}

export function showStep(index: number): void {
  const step = LESSON[index];
  if (!step) return;
  useLesson.setState({ step: index, done: false, aiming: false });
  controller.restrict = (cell) => {
    const s = controller.match;
    const { done } = useLesson.getState();
    if (!s || done || s.current !== 0) return false;
    // Aiming a spell: any target the engine allows.
    if (s.pending >= 0) return true;
    return step.cells === null || step.cells.includes(cell);
  };
  controller.onMoveShown = (events) => {
    if (step.done(events)) useLesson.setState({ done: true, aiming: false });
    else if (events.some((e) => e.type === 'targetRequested')) useLesson.setState({ aiming: true });
  };
  controller.load(lessonIsland.id, step.spec ?? { ...two, cells: [], played: [] });
  controller.hint(step.cells);
  useHud.setState({ screen: 'lesson' });
}

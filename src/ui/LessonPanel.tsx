import { motion } from 'motion/react';
import { useRef } from 'react';
import { LESSON, leaveLesson, nextStep, retryStep, useLesson } from '../app/lesson.ts';
import { strings } from '../app/strings.ts';
import { Button } from './kit/Button.tsx';
import { Icon, SpellIcon } from './kit/Icon.tsx';
import { Panel } from './kit/Panel.tsx';
import { useOccupy, useWide } from './occupy.ts';

/** The card of the lesson: the rule of the step, what to do, then what happened. */
export function LessonPanel() {
  const { step, done, aiming } = useLesson();
  const ref = useRef<HTMLDivElement>(null);
  const wide = useWide();
  useOccupy(ref, wide ? 'left' : 'bottom');
  const s = LESSON[step];
  if (!s) return null;
  const text = strings.lessonSteps[s.id];
  const last = step === LESSON.length - 1;
  return (
    <div className="pointer-events-none absolute inset-0 flex items-end justify-center p-4 sm:p-6 lg:items-center lg:justify-start">
      <div ref={ref} className="pointer-events-auto w-full max-w-[560px] lg:w-[400px]">
        <Panel
          aria-labelledby="lesson-heading"
          data-testid="lesson"
          data-step={s.id}
          data-done={done || undefined}
          className="p-5 sm:p-6"
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-caption font-semibold uppercase tracking-[0.08em] text-ink-soft">
              {strings.lessonHeading} · {strings.lessonStep(step + 1, LESSON.length)}
            </p>
            <Button
              icon
              variant="quiet"
              aria-label={strings.lessonExit}
              data-testid="lesson-exit"
              className="-my-2 -mr-2"
              onClick={() => leaveLesson()}
            >
              <Icon name="close" />
            </Button>
          </div>
          <ol aria-hidden="true" className="mb-4 flex gap-1.5">
            {LESSON.map((l, i) => (
              <li
                key={l.id}
                className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
                  i < step || (i === step && done)
                    ? 'bg-accent'
                    : i === step
                      ? 'bg-ink/30'
                      : 'bg-ink/10'
                }`}
              />
            ))}
          </ol>
          <motion.div
            key={`${s.id}-${done}-${aiming}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
          >
            <h2
              id="lesson-heading"
              className="flex items-center gap-2 text-title font-bold tracking-tight"
            >
              {s.id === 'spell' && <SpellIcon spell="convert" size={30} />}
              {text.title}
            </h2>
            <p className="mt-2 text-body text-ink" aria-live="polite" data-testid="lesson-text">
              {done ? (
                <>
                  <span className="font-semibold">{strings.lessonWell}</span> {text.after}
                </>
              ) : aiming && text.aim ? (
                text.aim
              ) : (
                text.body
              )}
            </p>
          </motion.div>
          <div className="mt-5 flex gap-2">
            <Button
              variant="primary"
              className="flex-1"
              data-testid="lesson-next"
              disabled={!done}
              onClick={() => nextStep()}
            >
              {last ? strings.lessonFinish : strings.lessonNext}
              {!last && <Icon name="forward" />}
            </Button>
            <Button data-testid="lesson-retry" onClick={() => retryStep()}>
              <Icon name="restart" />
              {strings.lessonRetry}
            </Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}

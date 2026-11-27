import { type KeyboardEvent, type ReactNode, useRef } from 'react';
import { sound } from '../../audio/sound.ts';

export interface SegmentOption<T extends string | number> {
  readonly value: T;
  readonly label: ReactNode;
  readonly disabled?: boolean;
  readonly testId?: string;
}

/**
 * A row of mutually exclusive choices, as a radio group: Tab enters it on the
 * choice made, the arrow keys move the choice, Tab leaves it. Every option is
 * at least 44 px tall.
 */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  compact = false,
}: {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  compact?: boolean;
}) {
  const group = useRef<HTMLDivElement>(null);
  const choose = (o: SegmentOption<T>) => {
    sound.ui('click');
    onChange(o.value);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const dir =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (dir === 0) return;
    e.preventDefault();
    const enabled = options.filter((o) => !o.disabled);
    const i = enabled.findIndex((o) => o.value === value);
    const next = enabled[(i + dir + enabled.length) % enabled.length];
    if (!next) return;
    choose(next);
    // Focus follows the choice.
    const index = options.indexOf(next);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[index]?.focus();
  };
  // A selected option that is disabled leaves the group reachable through its first enabled one.
  const focusable = options.some((o) => o.value === value && !o.disabled)
    ? value
    : options.find((o) => !o.disabled)?.value;
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="flex min-w-0 gap-1 rounded-control bg-ink/5 p-1"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a segmented control, styled as one row of buttons
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={o.value === focusable ? 0 : -1}
            disabled={o.disabled}
            data-testid={o.testId}
            onClick={() => choose(o)}
            className={`flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-[11px] px-2 font-semibold transition-colors duration-150 disabled:opacity-35 ${
              compact ? 'text-small' : 'text-body'
            } ${on ? 'bg-surface text-ink shadow-lift' : 'text-ink-soft hover:text-ink'}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

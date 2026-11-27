import type { ReactNode } from 'react';
import { sound } from '../audio/sound.ts';

export interface SegmentOption<T extends string | number> {
  readonly value: T;
  readonly label: ReactNode;
  readonly disabled?: boolean;
  readonly testId?: string;
}

/** A row of mutually exclusive choices. Every option is at least 44 px tall. */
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
  return (
    <fieldset
      aria-label={label}
      className="m-0 flex min-w-0 gap-1 rounded-2xl border-0 bg-ink/5 p-1"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={on}
            disabled={o.disabled}
            data-testid={o.testId}
            onClick={() => {
              sound.ui('click');
              onChange(o.value);
            }}
            className={`flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-xl px-2 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-35 ${
              compact ? 'text-[13px]' : 'text-[14px]'
            } ${on ? 'bg-white text-ink shadow-sm' : 'text-ink-soft hover:text-ink'}`}
          >
            {o.label}
          </button>
        );
      })}
    </fieldset>
  );
}

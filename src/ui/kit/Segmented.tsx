import { RadioGroup } from 'radix-ui';
import type { ReactNode } from 'react';
import { sound } from '../../audio/sound.ts';

export interface SegmentOption<T extends string | number> {
  readonly value: T;
  readonly label: ReactNode;
  readonly disabled?: boolean;
  readonly testId?: string;
}

/**
 * A row of mutually exclusive choices, as a radio group: arrow keys move the
 * choice, Tab leaves the group. Every option is at least 44 px tall.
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
  return (
    <RadioGroup.Root
      aria-label={label}
      value={String(value)}
      orientation="horizontal"
      loop
      onValueChange={(v) => {
        const o = options.find((x) => String(x.value) === v);
        if (!o) return;
        sound.ui('click');
        onChange(o.value);
      }}
      className="flex min-w-0 gap-1 rounded-control bg-ink/5 p-1"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <RadioGroup.Item
            key={String(o.value)}
            value={String(o.value)}
            disabled={o.disabled}
            data-testid={o.testId}
            className={`flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-[11px] px-2 font-semibold transition-colors duration-150 disabled:opacity-35 ${
              compact ? 'text-small' : 'text-body'
            } ${on ? 'bg-surface text-ink shadow-lift' : 'text-ink-soft hover:text-ink'}`}
          >
            {o.label}
          </RadioGroup.Item>
        );
      })}
    </RadioGroup.Root>
  );
}

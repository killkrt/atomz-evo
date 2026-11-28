import { Switch } from 'radix-ui';
import { useId } from 'react';
import { sound } from '../../audio/sound.ts';

/** An on/off switch with its label (and an optional hint) as one 44 px row. */
export function Toggle({
  label,
  hint,
  on,
  testId,
  onChange,
}: {
  label: string;
  hint?: string;
  on: boolean;
  testId?: string;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center gap-3">
      <label htmlFor={id} className="flex-1 cursor-pointer">
        <span className="block text-body font-medium">{label}</span>
        {hint && <span className="block text-small text-ink-soft">{hint}</span>}
      </label>
      <Switch.Root
        id={id}
        checked={on}
        data-testid={testId}
        onCheckedChange={(v) => {
          sound.ui('toggle');
          onChange(v);
        }}
        className="relative inline-flex h-11 w-14 shrink-0 cursor-pointer items-center rounded-full"
      >
        <span
          aria-hidden="true"
          className={`absolute inset-x-1 inset-y-2 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-ink/15'}`}
        />
        <Switch.Thumb className="relative ml-2 block size-5 rounded-full bg-surface shadow-lift transition-transform duration-150 data-[state=checked]:translate-x-[20px]" />
      </Switch.Root>
    </div>
  );
}

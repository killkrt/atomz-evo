import { Slider as Radix } from 'radix-ui';

/** A horizontal slider with a 44 px tall touch area. */
export function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  testId,
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  testId?: string;
  onChange: (value: number) => void;
  onCommit?: () => void;
}) {
  return (
    <Radix.Root
      value={[value]}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={(v) => onChange(v[0] ?? value)}
      onValueCommit={() => onCommit?.()}
      className="relative flex h-11 flex-1 touch-none items-center select-none data-[disabled]:opacity-40"
    >
      <Radix.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-ink/12">
        <Radix.Range className="absolute h-full rounded-full bg-accent" />
      </Radix.Track>
      <Radix.Thumb
        aria-label={label}
        data-testid={testId}
        className="block size-6 rounded-full bg-surface shadow-lift ring-1 ring-line-strong"
      />
    </Radix.Root>
  );
}

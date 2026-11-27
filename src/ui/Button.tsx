import type { ButtonHTMLAttributes } from 'react';
import { sound } from '../audio/sound.ts';

type Variant = 'primary' | 'quiet';

export function Button({
  variant = 'quiet',
  className = '',
  onClick,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const look =
    variant === 'primary'
      ? 'bg-accent text-white hover:bg-[#2c353d] active:bg-[#151a1e]'
      : 'bg-panel text-ink hover:bg-panel-strong active:bg-white backdrop-blur-md ring-1 ring-line';
  return (
    <button
      type="button"
      className={`inline-flex min-h-11 min-w-11 items-center whitespace-nowrap justify-center rounded-full px-5 text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-40 ${look} ${className}`}
      onClick={(e) => {
        sound.ui('click');
        onClick?.(e);
      }}
      {...props}
    />
  );
}

import { type ButtonHTMLAttributes, forwardRef } from 'react';
import { sound } from '../../audio/sound.ts';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet';
export type ButtonSize = 'md' | 'lg';

const looks: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-ink shadow-lift hover:bg-accent-hover active:bg-[#151d1a]',
  secondary:
    'bg-surface/80 text-ink ring-1 ring-line hover:bg-surface active:bg-surface backdrop-blur-md',
  quiet: 'text-ink hover:bg-ink/6 active:bg-ink/10',
};

const sizes: Record<ButtonSize, string> = {
  md: 'min-h-11 px-5 text-body gap-2',
  lg: 'min-h-14 px-7 text-lead gap-3',
};

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** A square button holding only an icon; give it an `aria-label`. */
  icon?: boolean;
};

/** The one button of the interface. Every size is at least 44 px tall. */
export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = 'secondary', size = 'md', icon = false, className = '', onClick, ...props },
  ref,
) {
  const shape = icon
    ? 'size-11 shrink-0 justify-center rounded-full p-0'
    : `${sizes[size]} rounded-full justify-center`;
  return (
    <button
      ref={ref}
      type="button"
      className={`inline-flex items-center whitespace-nowrap font-semibold transition-colors duration-150 disabled:pointer-events-none ${
        variant === 'primary'
          ? 'disabled:bg-ink/8 disabled:text-ink-faint disabled:shadow-none'
          : 'disabled:opacity-40'
      } ${shape} ${looks[variant]} ${className}`}
      onClick={(e) => {
        sound.ui('click');
        onClick?.(e);
      }}
      {...props}
    />
  );
});

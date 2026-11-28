import { forwardRef, type HTMLAttributes } from 'react';

/** A soft translucent card that sits in the sky: the surface of every screen. */
export const Panel = forwardRef<
  HTMLElement,
  HTMLAttributes<HTMLElement> & { as?: 'section' | 'div' | 'aside'; strong?: boolean }
>(function Panel({ as: Tag = 'section', strong = true, className = '', ...props }, ref) {
  return (
    <Tag
      ref={ref as never}
      className={`rounded-panel ring-1 ring-line backdrop-blur-xl ${
        strong ? 'bg-panel-strong shadow-panel' : 'bg-panel shadow-lift'
      } ${className}`}
      {...props}
    />
  );
});

/** A small caps label over a group of controls. */
export function Label({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <p
      id={id}
      className="mb-1.5 text-caption font-semibold uppercase tracking-[0.08em] text-ink-soft"
    >
      {children}
    </p>
  );
}

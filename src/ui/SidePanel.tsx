import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Panel } from './kit/Panel.tsx';
import { useOccupy } from './occupy.ts';
import { Rise } from './Screen.tsx';

/**
 * The panel of the menu screens and of the match summary: on the right on wide
 * screens, a sheet at the bottom on narrow ones, so the island keeps the rest.
 * A header, a body that scrolls when it has to, and a footer for the main action.
 */
export function SidePanel({
  labelledBy,
  header,
  children,
  footer,
  testId,
  role,
  fit = false,
}: {
  labelledBy: string;
  header: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
  role?: 'dialog';
  /** As tall as its content on wide screens, instead of the full height. */
  fit?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useOccupy(ref, 'auto');
  // When the body scrolls, the footer lifts off it with a soft edge, so more below shows.
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const check = () => setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
    check();
    el.addEventListener('scroll', check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    return () => {
      el.removeEventListener('scroll', check);
      ro.disconnect();
    };
  }, []);
  return (
    <div
      className={`pointer-events-none absolute inset-0 flex items-end justify-center p-4 sm:p-6 lg:justify-end ${
        fit ? 'lg:items-center' : 'lg:items-stretch'
      }`}
    >
      <div ref={ref} className="pointer-events-auto flex w-full max-w-[720px] lg:w-[500px]">
        <Rise from={18} className="flex w-full">
          <Panel
            aria-labelledby={labelledBy}
            data-testid={testId}
            role={role}
            className="flex max-h-[58vh] w-full flex-col lg:max-h-[calc(100vh-48px)]"
          >
            <div className="flex min-h-11 items-center gap-2 px-4 pt-4 pb-1 sm:px-5">{header}</div>
            <div
              ref={body}
              data-more={more || undefined}
              className="panel-scroll min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-5 sm:px-5"
            >
              <div>{children}</div>
            </div>
            {footer && (
              <div
                className={`relative px-4 pt-3 pb-4 transition-shadow duration-200 sm:px-5 sm:pb-5 ${
                  more ? 'shadow-[0_-12px_18px_-14px_rgb(31_42_38/0.35)]' : ''
                }`}
              >
                {footer}
              </div>
            )}
          </Panel>
        </Rise>
      </div>
    </div>
  );
}

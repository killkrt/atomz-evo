import { Dialog as Radix } from 'radix-ui';
import type { ReactNode } from 'react';
import { strings } from '../../app/strings.ts';
import { Icon } from './Icon.tsx';

/**
 * A modal dialog over the island: focus is trapped inside, Escape closes it,
 * and the island stays visible through a light scrim.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  testId,
  width = 420,
  closable = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  testId?: string;
  width?: number;
  closable?: boolean;
}) {
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 bg-scrim backdrop-blur-[2px] data-[state=open]:animate-scrim-in" />
        <Radix.Content
          data-testid={testId}
          style={{ width: `min(${width}px, calc(100vw - 32px))` }}
          className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-32px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-panel bg-panel-strong p-6 shadow-panel ring-1 ring-line backdrop-blur-xl data-[state=open]:animate-dialog-in"
          {...(description ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={(e) => {
            // Focus goes to the main action of the dialog, if it marks one.
            const main = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(
              '[data-autofocus]',
            );
            if (main) {
              e.preventDefault();
              main.focus();
            }
          }}
        >
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <Radix.Title className="text-title font-bold tracking-tight">{title}</Radix.Title>
              {description && (
                <Radix.Description className="mt-1 text-small text-ink-soft">
                  {description}
                </Radix.Description>
              )}
            </div>
            {closable && (
              <Radix.Close
                aria-label={strings.close}
                className="-mt-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-ink/6 hover:text-ink"
              >
                <Icon name="close" />
              </Radix.Close>
            )}
          </div>
          {children}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

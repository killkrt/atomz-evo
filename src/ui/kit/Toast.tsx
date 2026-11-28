import { AnimatePresence, motion } from 'motion/react';

/**
 * A short message that appears for a few seconds and goes. It is announced to
 * screen readers; it never takes the pointer.
 */
export function Toast({
  text,
  id,
  testId,
}: {
  text: string | null;
  id: number | string;
  testId?: string;
}) {
  return (
    <div aria-live="polite" className="flex h-9 items-center justify-center">
      <AnimatePresence mode="wait">
        {text && (
          <motion.p
            key={id}
            data-testid={testId}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-full bg-ink px-4 py-1.5 text-small font-semibold text-accent-ink shadow-lift"
          >
            {text}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

import { motion } from 'motion/react';
import type { ReactNode } from 'react';

/**
 * A screen of the interface over the island: it fades and settles in, and fades
 * out when the next one comes. Only the panels take the pointer; the rest lets
 * it through to the island.
 */
export function Screen({
  children,
  testId,
  label,
  hidden = false,
}: {
  children: ReactNode;
  testId: string;
  label?: string;
  /** Faded out under a full-screen layer (the match report), but kept mounted. */
  hidden?: boolean;
}) {
  return (
    <motion.div
      data-testid={testId}
      aria-label={label}
      role={label ? 'region' : undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: hidden ? 0 : 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="pointer-events-none absolute inset-0"
      aria-hidden={hidden || undefined}
    >
      {children}
    </motion.div>
  );
}

/** A panel that slides a little as it comes in. */
export function Rise({
  children,
  delay = 0,
  from = 14,
  className = '',
}: {
  children: ReactNode;
  delay?: number;
  from?: number;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: from }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: from / 2, transition: { duration: 0.16 } }}
      transition={{ duration: 0.34, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

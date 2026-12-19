import type { ReactNode } from 'react';

/**
 * A figure this page could not read, drawn the way a draughtsman marks what was not surveyed: hatched
 * (owner's pick 30, 2026-12-16), beside words that say so. Never a zero, and never for a read that is
 * still running: hatching means it was tried and did not come.
 */
export function NotRead({ children = 'not read' }: { children?: ReactNode }) {
  return (
    <span className="notread">
      <i aria-hidden="true" />
      {children}
    </span>
  );
}

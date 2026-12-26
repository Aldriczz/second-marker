import type { ReactNode } from 'react';

/** The black bar at the top of every page. */
export function TopBar({ children }: { children?: ReactNode }) {
  return (
    <header className="on-ink">
      <div className="page flex flex-wrap items-center gap-x-5 lg:gap-x-8">{children}</div>
    </header>
  );
}

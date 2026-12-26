import type { ReactNode } from 'react';

/** The dark ruler at the top of every page. Its edge is the only decoration in the application. */
export function TopBar({ children }: { children?: ReactNode }) {
  return (
    <header className="topbar ruler-edge">
      <div className="mx-auto flex max-w-[86rem] flex-wrap items-center gap-x-5 px-4 lg:gap-x-7 lg:px-8">{children}</div>
    </header>
  );
}

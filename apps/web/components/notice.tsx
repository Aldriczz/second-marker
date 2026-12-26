import type { ReactNode } from 'react';

interface NoticeProps {
  title: string;
  /** The level of the title. A page that is only this message needs an h1. */
  level?: 'h1' | 'h2';
  /** With the highlighter, for a page that failed and waits for the reader. */
  isProblem?: boolean;
  children: ReactNode;
  /** The next step. */
  action?: ReactNode;
}

/** A sheet that says why there is nothing else to see, and what comes next. */
export function Notice({ title, level: Heading = 'h1', isProblem = false, children, action }: NoticeProps) {
  return (
    <section className="sheet ruler-edge relative max-w-3xl p-6 pb-9 sm:p-10 sm:pb-12">
      <Heading className={`font-bold ${Heading === 'h1' ? 'text-2xl' : 'text-xl'}`}>
        {isProblem ? <span className="highlight">{title}</span> : title}
      </Heading>
      <div className="mt-3 max-w-prose text-soft">{children}</div>
      {action && <div className="mt-6">{action}</div>}
    </section>
  );
}

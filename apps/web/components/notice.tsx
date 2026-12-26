import type { ReactNode } from 'react';
import { Print } from './print';
import { Stage } from './stage';

interface NoticeProps {
  title: string;
  /** The level of the title. A page that is only this message needs an h1. */
  level?: 'h1' | 'h2';
  /** For a page that failed and waits for the reader. */
  isProblem?: boolean;
  children: ReactNode;
  /** The next step. */
  action?: ReactNode;
}

/** Says why there is nothing else to see, and what comes next. Below it both inks are equal: no gap. */
export function Notice({ title, level: Heading = 'h1', isProblem = false, children, action }: NoticeProps) {
  return (
    <Stage tall waits={isProblem} bleed={<Print first={100} second={100} max={100} className="mb-6 h-28 sm:mb-10 sm:h-40" />}>
      <section className="py-4 sm:py-10">
        <Heading className="loud-long max-w-[16ch]">{title}</Heading>
        <div className="mt-5 max-w-prose text-lg">{children}</div>
        {action && <div className="mt-7">{action}</div>}
      </section>
    </Stage>
  );
}

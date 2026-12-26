import type { ReactNode } from 'react';

interface StageProps {
  /** Something on this page waits for the reader. */
  waits?: boolean;
  /** From one edge of the window to the other, below the text. */
  bleed?: ReactNode;
  /** Fills the rest of the window, for a page without anything below. */
  tall?: boolean;
  children: ReactNode;
}

/** The field of colour at the top of a page: yellow when something waits, and calm when nothing does. */
export function Stage({ waits = false, bleed, tall = false, children }: StageProps) {
  return (
    <div className={`stage ${waits ? 'stage-waits' : ''} ${tall ? 'flex flex-1 flex-col justify-between' : ''}`}>
      <div className="page py-6 sm:py-8">{children}</div>
      {bleed}
    </div>
  );
}

import type { ReactNode } from 'react';
import { gapOnScale } from '@/lib/scale';

const percent = (points: number, max: number) => `${(points / max) * 100}%`;

interface PrintProps {
  first: number;
  second: number;
  max: number;
  /** Where the allowed part of the gap ends. Without it, or inside it, nothing is cut. */
  tolerance?: number;
  /** The height, and what else belongs to the place. */
  className?: string;
  children?: ReactNode;
}

/**
 * Two marks as two inks on each other. Black is what both gave, one colour is what only one gave. The
 * drawing is hidden from screen readers, because the marks are always in the text beside it.
 */
export function Print({ first, second, max, tolerance, className = 'h-12', children }: PrintProps) {
  const gap = gapOnScale(first, second, max, tolerance ?? max);
  return (
    <div className={`print ${className}`} aria-hidden={children ? undefined : true}>
      <span className="print-1" style={{ width: percent(first, max) }} />
      <span className="print-2" style={{ width: percent(second, max) }} />
      {gap.excess > 0 && (
        <span
          className={`h-4/5 w-[3px] -translate-x-1/2 bg-(--field,var(--color-sheet)) ${first > second ? 'top-0' : 'bottom-0'}`}
          style={{ left: `${gap.start + gap.allowed}%` }}
        />
      )}
      {children}
    </div>
  );
}

interface BigPrintProps {
  first: { name: string; points: number };
  second: { name: string; points: number };
  max: number;
  tolerance: number;
  /** The mark that counts in the end. The decision form moves this line while somebody types. */
  final?: number;
}

/** The one large drawing of a page. Its left edge is 0 and its right edge is the full mark. */
export function BigPrint({ first, second, max, tolerance, final }: BigPrintProps) {
  const both = Math.min(first.points, second.points);
  const gap = Math.abs(first.points - second.points);
  const legend = <GapLabel gap={gap} tolerance={tolerance} isFinal={final !== undefined} hasRoom={both / max < 0.84} />;
  // The gap is named on the side of the lower mark, because the room beside that bar is free.
  const isAbove = second.points > first.points;
  return (
    <div className="relative overflow-hidden">
      <MarkLabel {...first} max={max} pen="text-pen-1" className="flex-wrap-reverse items-end pb-1.5">
        {isAbove && legend}
      </MarkLabel>
      <div className="relative">
        <Print
          first={first.points}
          second={second.points}
          max={max}
          tolerance={final === undefined ? tolerance : undefined}
          className="prints-itself h-28 sm:h-36 lg:h-40 [@media(height<54rem)]:lg:h-32"
        >
          <p className={`print-label inset-0 items-center text-sheet ${labelRoom(both / max)}`}>
            <span className="page text-lg font-bold md:text-xl">
              Both gave <span className="marks font-extrabold">{both}</span>
            </span>
          </p>
        </Print>
        <div
          id={FINAL_LINE}
          hidden={final === undefined}
          aria-hidden="true"
          className="absolute -inset-y-2 w-1.5 -translate-x-1/2 border-x border-ink bg-sheet"
          style={{ left: percent(final ?? 0, max) }}
        />
      </div>
      <MarkLabel {...second} max={max} pen="text-pen-2" className="flex-wrap items-start pt-1.5">
        {!isAbove && legend}
      </MarkLabel>
    </div>
  );
}

/** Low marks leave a short black part, and white words must not run out of it. */
export function labelRoom(share: number): string {
  if (share >= 0.55) return 'flex';
  return share >= 0.3 ? 'hidden md:flex' : 'hidden';
}

interface GapLabelProps {
  gap: number;
  tolerance: number;
  isFinal: boolean;
  /** Without room beside the mark, the words get a row of their own. */
  hasRoom: boolean;
}

function GapLabel({ gap, tolerance, isFinal, hasRoom }: GapLabelProps) {
  if (gap === 0 && !isFinal) return null;
  return (
    <p
      className={`py-1 text-sm leading-tight sm:text-base sm:leading-snug ${hasRoom ? 'min-w-0 flex-1 basis-28 px-4 sm:basis-48 sm:pl-6' : 'page basis-full'}`}
    >
      {gap > 0 && (
        <span className="block font-bold sm:text-lg">
          Only one gave <span className="marks font-extrabold">{gap}</span>
        </span>
      )}
      {isFinal ? 'White line: final mark' : gap > tolerance && `Cut: the tolerance, ${tolerance}`}
    </p>
  );
}

/** The line of the final mark in the large drawing. */
export const FINAL_LINE = 'final-line';

interface MarkLabelProps {
  name: string;
  points: number;
  max: number;
  pen: string;
  className: string;
  /** What stands after the end of the ink. */
  children: ReactNode;
}

/** Ends where the ink ends. A low mark leaves too little room, and then the text starts at the edge. */
function MarkLabel({ name, points, max, pen, className, children }: MarkLabelProps) {
  return (
    <div className={`flex ${className}`}>
      <p
        className="flex w-(--end) min-w-fit max-w-[calc(100%-1rem)] flex-wrap items-baseline justify-end gap-x-3 pl-4"
        style={{ '--end': percent(points, max) } as React.CSSProperties}
      >
        <span className="min-w-0 font-bold [overflow-wrap:anywhere] sm:text-lg">{name}</span>
        <span className={`marks text-[clamp(2.5rem,1.6rem+3.6vw,5rem)] leading-none font-extrabold tracking-[-0.04em] ${pen}`}>
          {points}
        </span>
      </p>
      {children}
    </div>
  );
}

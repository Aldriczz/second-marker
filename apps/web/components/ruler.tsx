import type { ReactNode } from 'react';
import { gapOnScale } from '@/lib/scale';

interface RulerProps {
  first: number;
  second: number;
  max: number;
  /** Without a tolerance the whole gap is drawn plain. */
  tolerance?: number;
  tickEvery: number;
  /** Written under the middle of the gap. */
  children?: ReactNode;
}

/**
 * Two marks on one scale: the first above the line, the second below it. Position carries the
 * meaning as well as colour, so it reads the same without seeing red and green. The drawing is
 * hidden from screen readers, because the marks are always in the text beside it.
 */
export function Ruler({ first, second, max, tolerance, tickEvery, children }: RulerProps) {
  const gap = gapOnScale(first, second, max, tolerance ?? max);
  const ticks = Array.from({ length: Math.floor(max / tickEvery) + 1 }, (_, index) => index * tickEvery);
  const left = (points: number) => ({ left: `${(points / max) * 100}%` });
  // The allowed part is measured from the first mark, and what is left over reaches the second.
  const allowedFirst = first < second;
  const middle = gap.start + (gap.allowed + gap.excess) / 2;
  return (
    <div>
      <div className="relative h-9" aria-hidden="true">
        <div
          className="absolute top-3 h-3 bg-rule"
          style={{ left: `${allowedFirst ? gap.start : gap.start + gap.excess}%`, width: `${gap.allowed}%` }}
        />
        <div
          className="absolute top-3 h-3 bg-highlight"
          style={{ left: `${allowedFirst ? gap.start + gap.allowed : gap.start}%`, width: `${gap.excess}%` }}
        />
        <div className="absolute inset-x-0 top-[17px] h-[2px] bg-ink" />
        {ticks.map((tick) => (
          <div key={tick} className="absolute top-3.5 h-2 w-px bg-edge" style={left(tick)} />
        ))}
        <div className="absolute top-0 h-[18px] w-[5px] -translate-x-1/2 bg-pen-1" style={left(first)} />
        <div className="absolute top-[18px] h-[18px] w-[5px] -translate-x-1/2 bg-pen-2" style={left(second)} />
      </div>
      {children && (
        <p className="flex text-sm text-soft">
          {/* Two growing spacers put the text under the gap and still keep it inside the scale. */}
          <span style={{ flexGrow: middle }} />
          <span className="whitespace-nowrap">{children}</span>
          <span style={{ flexGrow: 100 - middle }} />
        </p>
      )}
    </div>
  );
}

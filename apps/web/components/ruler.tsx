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

const percent = (points: number, max: number) => `${(points / max) * 100}%`;
const ticksOf = (max: number, every: number) =>
  Array.from({ length: Math.floor(max / every) + 1 }, (_, index) => index * every);

/**
 * Two marks on one scale: the first above the line, the second below it. Position carries the
 * meaning as well as colour, so it reads the same without seeing red and green. The drawing is
 * hidden from screen readers, because the marks are always in the text beside it.
 */
export function Ruler({ first, second, max, tolerance, tickEvery, children }: RulerProps) {
  const gap = gapOnScale(first, second, max, tolerance ?? max);
  return (
    <div>
      <div className="relative h-11" aria-hidden="true">
        <Gap {...{ first, second, max, tolerance }} className="top-1/2 h-4 -translate-y-1/2" />
        <div className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-ink" />
        {ticksOf(max, tickEvery).map((tick) => (
          <div key={tick} className="absolute top-1/2 h-2.5 w-px -translate-1/2 bg-edge" style={{ left: percent(tick, max) }} />
        ))}
        <div className="absolute top-0 h-1/2 w-1.5 -translate-x-1/2 bg-pen-1" style={{ left: percent(first, max) }} />
        <div className="absolute bottom-0 h-1/2 w-1.5 -translate-x-1/2 bg-pen-2" style={{ left: percent(second, max) }} />
      </div>
      {children && (
        <Beside at={gap.start + (gap.allowed + gap.excess) / 2} className="text-sm whitespace-nowrap text-soft">
          {children}
        </Beside>
      )}
    </div>
  );
}

interface BigRulerProps {
  first: { name: string; points: number };
  second: { name: string; points: number };
  max: number;
  tolerance: number;
}

/** The one large drawing of a page: a real ruler, with a pen at its upper and one at its lower edge. */
export function BigRuler({ first, second, max, tolerance }: BigRulerProps) {
  const difference = Math.abs(first.points - second.points);
  // About ten numbers, whatever the maximum is, and five small parts between two of them.
  const step = [1, 2, 5, 10, 20, 50, 100].find((size) => size * 10 >= max) ?? 200;
  const parts = Array.from({ length: Math.floor((max * 5) / step) + 1 }, (_, index) => index);
  return (
    <div>
      <Beside at={(first.points / max) * 100}>
        <PenLabel {...first} pen="text-pen-1" />
      </Beside>
      <div className="@container relative mx-1 my-6" aria-hidden="true">
        <div className="relative h-14 border-2 border-ink bg-sheet">
          <Gap first={first.points} second={second.points} {...{ max, tolerance }} className="inset-y-0" isDrawn />
          {parts.map((part) => (
            <div
              key={part}
              className={`absolute top-0 w-px -translate-x-1/2 bg-ink ${part % 5 === 0 ? 'h-4' : 'h-2'}`}
              style={{ left: percent((part * step) / 5, max) }}
            />
          ))}
          {ticksOf(max, step)
            // Not where the two ends have their own numbers.
            .filter((tick) => tick > 0 && tick < max * 0.94)
            .map((tick) => (
              <span
                key={tick}
                // Every second number where there is no room for all of them.
                className={`marks absolute bottom-1 -translate-x-1/2 text-sm ${(tick / step) % 2 === 1 ? '@max-lg:hidden' : ''}`}
                style={{ left: percent(tick, max) }}
              >
                {tick}
              </span>
            ))}
          <span className="marks absolute bottom-1 left-1.5 text-sm">0</span>
          <span className="marks absolute right-1.5 bottom-1 text-sm">{max}</span>
          <div className="absolute bottom-full h-6 w-2 -translate-x-1/2 bg-pen-1" style={{ left: percent(first.points, max) }} />
          <div className="absolute top-full h-6 w-2 -translate-x-1/2 bg-pen-2" style={{ left: percent(second.points, max) }} />
        </div>
      </div>
      <Beside at={(second.points / max) * 100}>
        <PenLabel {...second} pen="text-pen-2" />
      </Beside>
      <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-rule pt-3 text-sm">
        <li className="flex items-center gap-2">
          <span className="h-3 w-5 border border-ink bg-rule" aria-hidden="true" />
          {tolerance} allowed
        </li>
        {difference > tolerance && (
          <li className="flex items-center gap-2 font-semibold">
            <span className="h-3 w-5 border border-ink bg-highlight" aria-hidden="true" />
            {difference - tolerance} over
          </li>
        )}
      </ul>
    </div>
  );
}

function PenLabel({ name, points, pen }: { name: string; points: number; pen: string }) {
  return (
    <span className="flex flex-wrap items-baseline justify-center gap-x-3">
      <span className={`marks text-2xl ${pen}`}>{points}</span>
      <span className="font-semibold">{name}</span>
    </span>
  );
}

interface GapProps {
  first: number;
  second: number;
  max: number;
  tolerance?: number;
  className: string;
  /** The part above the tolerance is drawn when the page opens. */
  isDrawn?: boolean;
}

/** The allowed part is measured from the first mark, and what is left over reaches the second. */
function Gap({ first, second, max, tolerance, className, isDrawn = false }: GapProps) {
  const gap = gapOnScale(first, second, max, tolerance ?? max);
  const allowedFirst = first < second;
  return (
    <>
      <div
        className={`absolute bg-rule ${className}`}
        style={{ left: `${allowedFirst ? gap.start : gap.start + gap.excess}%`, width: `${gap.allowed}%` }}
      />
      <div
        className={`absolute bg-highlight ${className} ${isDrawn ? 'grows' : ''}`}
        style={{
          left: `${allowedFirst ? gap.start + gap.allowed : gap.start}%`,
          width: `${gap.excess}%`,
          transformOrigin: allowedFirst ? 'left' : 'right',
        }}
      />
    </>
  );
}

/** Two growing spacers put the text at its place on the scale and still keep it inside. */
function Beside({ at, className = '', children }: { at: number; className?: string; children: ReactNode }) {
  return (
    <p className={`flex ${className}`}>
      <span style={{ flexGrow: at }} />
      <span>{children}</span>
      <span style={{ flexGrow: 100 - at }} />
    </p>
  );
}

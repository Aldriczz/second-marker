import type { AnalysisView, MarkerSignal } from '@contract';
import { niceLimit, place } from '@/lib/scale';

/**
 * One drawing for all markers: the zero and the grey band run through every row. The order is the
 * alphabet, because this is not a ranking. The drawing is hidden from screen readers. Every number in it
 * is also written beside it.
 */
export function MarkerSignals({ analysis }: { analysis: AnalysisView }) {
  const { markers, maxTotal } = analysis;
  const smallest = maxTotal * SMALLEST_LEANING;
  const leaningLimit = niceLimit(Math.max(smallest * 2, ...markers.flatMap((m) => [-(m.leaningLow ?? 0), m.leaningHigh ?? 0])));
  const scatterLimit = niceLimit(Math.max(1, ...markers.map((m) => m.scatter ?? 0)));
  return (
    <>
      <div className={`${COLUMNS} hidden border-b-4 border-ink pt-6 pb-2 font-bold md:grid`} aria-hidden="true">
        <p>Marker</p>
        <div>
          <p>Strict or lenient, in points</p>
          <Axis ends={[`−${leaningLimit} strict`, '0', `lenient +${leaningLimit}`]} />
        </div>
        <div className="xl:col-start-4">
          <p>Scatter, in points</p>
          <Axis ends={['0', String(scatterLimit)]} />
        </div>
      </div>
      <ul className="divide-y divide-rule border-b-2 border-ink max-md:border-t-4 max-md:border-t-ink">
        {markers.map((marker) => (
          <li key={marker.id} className={`${COLUMNS} max-md:py-5`}>
            <div className="md:py-5">
              <p className="text-xl font-bold md:max-lg:text-lg">{marker.name}</p>
              <p className="text-sm text-soft">
                {marker.compared} compared, with {marker.partners} {marker.partners === 1 ? 'partner' : 'partners'}
              </p>
            </div>
            <Leaning marker={marker} limit={leaningLimit} smallest={smallest} />
            <Scatter marker={marker} limit={scatterLimit} />
          </li>
        ))}
      </ul>
    </>
  );
}

const COLUMNS =
  'grid gap-x-8 gap-y-4 md:grid-cols-[9rem_minmax(0,3fr)_minmax(0,2fr)] lg:grid-cols-[13rem_minmax(0,3fr)_minmax(0,2fr)] xl:grid-cols-[14.5rem_minmax(0,5fr)_14rem_minmax(0,3fr)_11rem]';
// Below 1280 px the words stand under the drawing. On a wider screen they get a column of their own, and
// then the zero and the band run from the first marker to the last one.
const PLOT_AND_TEXT = 'md:py-5 xl:contents';
const DRAWING = 'relative h-9 xl:h-full xl:min-h-18';
const BESIDE = 'mt-1 xl:mt-0 xl:self-center xl:py-3';
// The same share of the maximum as in the analysis service. Less than this is never a signal.
const SMALLEST_LEANING = 0.02;

const round = (value: number) => (Math.round(value * 10) / 10).toFixed(1);
const signed = (value: number) => (round(value) === '0.0' || round(value) === '-0.0' ? '0.0' : `${value > 0 ? '+' : '−'}${round(Math.abs(value))}`);

function Leaning({ marker, limit, smallest }: { marker: MarkerSignal; limit: number; smallest: number }) {
  if (marker.leaning === null) return <NotEnough label="Strict or lenient" />;
  const [low, high] = [marker.leaningLow!, marker.leaningHigh!];
  const at = (value: number) => place(value, -limit, limit);
  const isSignal = marker.leaningSignal === 'strict' || marker.leaningSignal === 'lenient';
  return (
    <div className={PLOT_AND_TEXT}>
      <Label>Strict or lenient</Label>
      <div className={DRAWING} aria-hidden="true" title={`${signed(marker.leaning)}, 95% interval ${signed(low)} to ${signed(high)}`}>
        <span className="absolute inset-y-0 bg-calm" style={{ left: `${at(-smallest)}%`, width: `${at(smallest) - at(-smallest)}%` }} />
        <span className="absolute inset-y-0 w-px bg-ink" style={{ left: `${at(0)}%` }} />
        <span
          className={`absolute top-1/2 -translate-y-1/2 border-2 border-ink ${isSignal ? 'h-8 bg-highlight' : 'h-4 bg-sheet'}`}
          style={{ left: `${at(low)}%`, width: `${at(high) - at(low)}%` }}
        />
        <span
          className={`absolute top-1/2 w-2 -translate-1/2 bg-ink ${isSignal ? 'h-9' : 'h-7'}`}
          style={{ left: `${at(marker.leaning)}%` }}
        />
      </div>
      <div className="md:hidden" aria-hidden="true">
        <Axis ends={[`−${limit} strict`, '0', `lenient +${limit}`]} />
      </div>
      <p className={BESIDE}>
        {isSignal ? (
          <strong className="highlight ml-0">
            To check: {round(Math.abs(marker.leaning))} points {marker.leaningSignal === 'strict' ? 'lower' : 'higher'}
          </strong>
        ) : (
          <>No signal, {signed(marker.leaning)}</>
        )}
        <span className="text-soft">
          , likely between {signed(low)} and {signed(high)}
        </span>
      </p>
    </div>
  );
}

function Scatter({ marker, limit }: { marker: MarkerSignal; limit: number }) {
  if (marker.scatter === null) return <NotEnough label="Scatter" />;
  const isSignal = marker.scatterSignal === 'inconsistent';
  return (
    <div className={PLOT_AND_TEXT}>
      <Label>Scatter</Label>
      <div className={`${DRAWING} flex items-center border-l-2 border-ink`} aria-hidden="true">
        <span
          className={`border-2 border-l-0 border-ink ${isSignal ? 'h-8 bg-highlight' : 'h-4 bg-calm'}`}
          style={{ width: `${place(marker.scatter, 0, limit)}%` }}
        />
      </div>
      <div className="md:hidden" aria-hidden="true">
        <Axis ends={['0', String(limit)]} />
      </div>
      <p className={BESIDE}>
        {isSignal ? (
          <strong className="highlight ml-0">To check: usually {round(marker.scatter)} points off</strong>
        ) : round(marker.scatter) === '0.0' ? (
          // Chance can make the estimate zero. That is a limit of the method, not a marker without errors.
          'No signal, too small to measure'
        ) : (
          <>No signal, usually {round(marker.scatter)} points off</>
        )}
      </p>
    </div>
  );
}

function NotEnough({ label }: { label: string }) {
  return (
    <div className="md:py-5 xl:col-span-2 xl:self-center">
      <Label>{label}</Label>
      <p>Not enough data yet</p>
    </div>
  );
}

/** The heading of the column on a wide screen. On a phone each row needs its own. */
function Label({ children }: { children: string }) {
  return <p className="text-sm font-bold md:sr-only">{children}</p>;
}

function Axis({ ends }: { ends: string[] }) {
  return (
    // Equal columns, so that the zero stands in the middle whatever the words beside it are.
    <p className="grid auto-cols-fr grid-flow-col text-sm font-normal">
      {ends.map((end) => (
        <span key={end} className="text-center first:text-left last:text-right">
          {end}
        </span>
      ))}
    </p>
  );
}

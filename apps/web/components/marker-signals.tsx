import type { AnalysisView, MarkerSignal } from '@contract';
import { niceLimit, place } from '@/lib/scale';

/**
 * One row for each marker, in the order of the alphabet, because this is not a ranking. The two
 * drawings are hidden from screen readers. Every number in them is also written beside them.
 */
export function MarkerSignals({ analysis }: { analysis: AnalysisView }) {
  const { markers, maxTotal } = analysis;
  const smallest = maxTotal * SMALLEST_LEANING;
  const leaningLimit = niceLimit(Math.max(smallest * 2, ...markers.flatMap((m) => [-(m.leaningLow ?? 0), m.leaningHigh ?? 0])));
  const scatterLimit = niceLimit(Math.max(1, ...markers.map((m) => m.scatter ?? 0)));
  return (
    <div className="sheet">
      <div className={`${COLUMNS} hidden border-b-2 border-ink py-3 text-sm font-semibold text-soft md:grid`} aria-hidden="true">
        <p>Marker</p>
        <div>
          <p>Strict or lenient, in points</p>
          <Axis ends={[`−${leaningLimit} strict`, '0', `lenient +${leaningLimit}`]} />
        </div>
        <div>
          <p>Scatter, in points</p>
          <Axis ends={['0', String(scatterLimit)]} />
        </div>
      </div>
      <ul className="divide-y divide-rule">
        {markers.map((marker) => (
          <li key={marker.id} className={`${COLUMNS} py-4`}>
            <div>
              <p className="font-semibold">{marker.name}</p>
              <p className="text-sm text-soft">
                {marker.compared} compared, with {marker.partners} {marker.partners === 1 ? 'partner' : 'partners'}
              </p>
            </div>
            <Leaning marker={marker} limit={leaningLimit} smallest={smallest} />
            <Scatter marker={marker} limit={scatterLimit} />
          </li>
        ))}
      </ul>
    </div>
  );
}

const COLUMNS =
  'grid gap-x-8 gap-y-3 px-4 sm:px-6 md:grid-cols-[9rem_minmax(0,3fr)_minmax(0,2fr)] md:items-start lg:grid-cols-[13rem_minmax(0,3fr)_minmax(0,2fr)] lg:gap-x-12';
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
    <div>
      <Label>Strict or lenient</Label>
      <div className="relative h-7" aria-hidden="true" title={`${signed(marker.leaning)}, 95% interval ${signed(low)} to ${signed(high)}`}>
        <span className="absolute inset-y-0 bg-shade" style={{ left: `${at(-smallest)}%`, width: `${at(smallest) - at(-smallest)}%` }} />
        <span className="absolute inset-x-0 top-1/2 h-px bg-rule" />
        {[-limit, -limit / 2, 0, limit / 2, limit].map((tick) => (
          <span
            key={tick}
            className={`absolute w-px bg-edge ${tick === 0 ? 'inset-y-0' : 'inset-y-2.5'}`}
            style={{ left: tick === limit ? 'calc(100% - 1px)' : `${at(tick)}%` }}
          />
        ))}
        <span className="absolute top-1/2 h-1 -translate-y-1/2 bg-ink" style={{ left: `${at(low)}%`, width: `${at(high) - at(low)}%` }} />
        <span
          className={`absolute top-1/2 size-4 -translate-1/2 rounded-full border-2 border-ink ${isSignal ? 'bg-highlight' : 'bg-sheet'}`}
          style={{ left: `${at(marker.leaning)}%` }}
        />
      </div>
      <div className="md:hidden" aria-hidden="true">
        <Axis ends={[`−${limit} strict`, '0', `lenient +${limit}`]} />
      </div>
      <p className="text-sm">
        {isSignal ? (
          <strong className="highlight">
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
    <div>
      <Label>Scatter</Label>
      <div className="flex h-7 items-center border-l border-edge" aria-hidden="true">
        <span
          className={`h-4 border border-ink ${isSignal ? 'bg-highlight' : 'bg-rule'}`}
          style={{ width: `${place(marker.scatter, 0, limit)}%` }}
        />
      </div>
      <div className="md:hidden" aria-hidden="true">
        <Axis ends={['0', String(limit)]} />
      </div>
      <p className="text-sm">
        {isSignal ? (
          <strong className="highlight">To check: usually {round(marker.scatter)} points off</strong>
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
    <div className="text-sm text-soft">
      <Label>{label}</Label>
      <p>Not enough data yet</p>
    </div>
  );
}

/** The heading of the column on a wide screen. On a phone each row needs its own. */
function Label({ children }: { children: string }) {
  return <p className="text-sm font-semibold text-soft md:sr-only">{children}</p>;
}

function Axis({ ends }: { ends: string[] }) {
  return (
    // Equal columns, so that the zero stands in the middle whatever the words beside it are.
    <p className="grid auto-cols-fr grid-flow-col text-sm font-normal text-soft">
      {ends.map((end) => (
        <span key={end} className="text-center first:text-left last:text-right">
          {end}
        </span>
      ))}
    </p>
  );
}

import type { Progress as ProgressCounts, SubmissionStatus } from '@contract';

export const PART_FILL: Record<SubmissionStatus, string> = {
  final: 'bg-ink',
  review: 'bg-highlight',
  marking: 'bg-edge',
  unassigned: 'bg-sheet',
};
const LABEL: Record<SubmissionStatus, string> = {
  final: 'final',
  review: 'need a decision',
  marking: 'being marked',
  unassigned: 'without markers',
};
const ORDER: SubmissionStatus[] = ['final', 'review', 'marking', 'unassigned'];
const partsOf = (progress: ProgressCounts) => ORDER.filter((part) => progress[part] > 0);

/** One bar for all submissions. The counts must stand beside it, because this is hidden from screen readers. */
export function ProgressBar({ progress }: { progress: ProgressCounts }) {
  return (
    <div className="flex h-10 border-2 border-ink" aria-hidden="true">
      {partsOf(progress).map((part) => (
        <div
          key={part}
          className={`${PART_FILL[part]} basis-0 not-first:border-l-2 not-first:border-ink`}
          style={{ flexGrow: progress[part] }}
        />
      ))}
    </div>
  );
}

/** The bar with its counts written out below it. */
export function Progress({ progress }: { progress: ProgressCounts }) {
  const parts = partsOf(progress);
  if (parts.length === 0) return <p>No submissions yet</p>;
  return (
    <div>
      <ProgressBar progress={progress} />
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {parts.map((part) => (
          <li key={part} className="flex items-center gap-2 whitespace-nowrap">
            <span className={`size-3.5 border-2 border-ink ${PART_FILL[part]}`} aria-hidden="true" />
            <span>
              <span className="marks">{progress[part].toLocaleString('en-GB')}</span> {LABEL[part]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

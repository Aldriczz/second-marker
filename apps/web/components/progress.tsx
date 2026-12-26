import type { Progress as ProgressCounts } from '@contract';

const PARTS = [
  { key: 'final', label: 'final', fill: 'bg-ink' },
  { key: 'review', label: 'need a decision', fill: 'bg-highlight' },
  { key: 'marking', label: 'being marked', fill: 'bg-edge' },
  { key: 'unassigned', label: 'without markers', fill: 'bg-sheet' },
] as const;

/** One bar for all submissions, with the counts written out below it. */
export function Progress({ progress }: { progress: ProgressCounts }) {
  const total = PARTS.reduce((sum, part) => sum + progress[part.key], 0);
  if (total === 0) return <p className="text-soft">No submissions yet</p>;
  return (
    <div>
      <div className="flex h-5 border border-ink" aria-hidden="true">
        {PARTS.filter((part) => progress[part.key] > 0).map((part) => (
          <div
            key={part.key}
            className={`${part.fill} not-first:border-l not-first:border-ink`}
            style={{ width: `${(progress[part.key] / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {PARTS.filter((part) => progress[part.key] > 0).map((part) => (
          <li key={part.key} className="flex items-center gap-2 whitespace-nowrap">
            <span className={`size-3 border border-ink ${part.fill}`} aria-hidden="true" />
            <span>
              <span className="marks">{progress[part.key]}</span> {part.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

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
  if (total === 0) return <p className="text-sm text-soft">No submissions yet</p>;
  return (
    <div>
      <div className="flex h-4 border border-ink" aria-hidden="true">
        {PARTS.filter((part) => progress[part.key] > 0).map((part) => (
          <div
            key={part.key}
            className={`${part.fill} not-first:border-l not-first:border-ink`}
            style={{ width: `${(progress[part.key] / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
        {PARTS.filter((part) => progress[part.key] > 0).map((part) => (
          <li key={part.key} className="flex items-center gap-1.5 whitespace-nowrap">
            <span className={`size-2.5 border border-ink ${part.fill}`} aria-hidden="true" />
            {progress[part.key]} {part.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

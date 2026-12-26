import type { ImportRejection, ImportSummary } from '@contract';
import { place } from '@/lib/scale';

/**
 * The file from its first row at the left edge to its last one at the right. Ink covers the rows that are
 * done, and each rejected row is a hole, so a block of bad rows looks different from a few scattered ones.
 */
export function ImportTape({ entry, rejections }: { entry: ImportSummary; rejections: ImportRejection[] }) {
  const { totalRows, processedRows, addedRows, rejectedRows } = entry;
  const done = place(processedRows, 0, totalRows);
  // The last step does not glide, because the text beside it already says that nothing is left.
  const motion = entry.status === 'running' ? 'transition-[width] duration-500 motion-reduce:transition-none' : '';
  // The first row of the file is row 2. The list can be shorter than the number of rejected rows.
  const hasEveryHole = rejections.length === rejectedRows;
  return (
    <div>
      <div
        role="progressbar"
        aria-label={`Rows of ${entry.fileName}`}
        aria-valuemin={0}
        aria-valuemax={totalRows}
        aria-valuenow={processedRows}
        aria-valuetext={`${processedRows} of ${totalRows} rows, ${addedRows} added, ${rejectedRows} rejected`}
        className="relative h-28 border-y-2 border-ink sm:h-36"
      >
        <div className={`h-full bg-ink ${motion}`} style={{ width: `${done}%` }} />
        {hasEveryHole &&
          rejections.map((rejection) => (
            <span
              key={rejection.row}
              className="absolute inset-y-0 min-w-1 bg-(--field)"
              style={{ left: `${place(rejection.row - 2, 0, totalRows)}%`, width: `${100 / totalRows}%` }}
            />
          ))}
      </div>
      <p className="page flex justify-between py-2 text-sm">
        <span>Black rows are in. A hole is a rejected row.</span>
        <span className="marks">{totalRows.toLocaleString('en-GB')} rows</span>
      </p>
    </div>
  );
}

import type { ImportRejection, ImportSummary } from '@contract';
import { place } from '@/lib/scale';

/**
 * The file as a measuring tape. Ink covers the rows that are done, and a highlighted notch stands at
 * the place of each rejected row, so a block of bad rows looks different from a few scattered ones.
 */
export function ImportTape({ entry, rejections }: { entry: ImportSummary; rejections: ImportRejection[] }) {
  const { totalRows, processedRows, addedRows, rejectedRows } = entry;
  const done = place(processedRows, 0, totalRows);
  // The last step does not glide, because the text beside it already says that nothing is left.
  const motion = entry.status === 'running' ? 'transition-[width] duration-500 motion-reduce:transition-none' : '';
  // The first row of the file is row 2. The list can be shorter than the number of rejected rows.
  const hasEveryNotch = rejections.length === rejectedRows;
  return (
    <div>
      <div
        role="progressbar"
        aria-label={`Rows of ${entry.fileName}`}
        aria-valuemin={0}
        aria-valuemax={totalRows}
        aria-valuenow={processedRows}
        aria-valuetext={`${processedRows} of ${totalRows} rows, ${addedRows} added, ${rejectedRows} rejected`}
        className="relative h-9 border border-ink bg-sheet"
      >
        <div
          className={`h-full bg-ink ${motion}`}
          style={{ width: `${done}%` }}
        />
        {Array.from({ length: 9 }, (_, n) => (
          <span
            key={n}
            className={`absolute bottom-0 w-px bg-edge ${n === 4 ? 'h-3.5' : 'h-2'}`}
            style={{ left: `${(n + 1) * 10}%` }}
          />
        ))}
        {hasEveryNotch &&
          rejections.map((rejection) => (
            <span
              key={rejection.row}
              className="absolute top-0 h-5 w-[3px] -translate-x-1/2 bg-highlight"
              style={{ left: `${place(rejection.row - 1.5, 0, totalRows)}%` }}
            />
          ))}
      </div>
      <div className="marks mt-1 flex justify-between text-sm text-soft" aria-hidden="true">
        <span>row 1</span>
        <span>{totalRows.toLocaleString('en-GB')}</span>
      </div>
    </div>
  );
}

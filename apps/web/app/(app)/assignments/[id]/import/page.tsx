import type { Metadata } from 'next';
import Link from 'next/link';
import type { ImportSummary } from '@contract';
import { AssignmentHeading } from '@/components/assignment-heading';
import { ImportTape } from '@/components/import-tape';
import { UploadForm } from '@/components/upload-form';
import { api, read } from '@/lib/api';
import { amount, formatDateTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Import' };

const REJECTIONS_LISTED = 10;

export default async function ImportPage({ params }: PageProps<'/assignments/[id]/import'>) {
  const { id } = await params;
  const { assignmentTitle, course, imports, rejections } = await read(
    api.GET('/api/assignments/{id}/imports', { params: { path: { id } } }),
  );
  const [newest, ...earlier] = imports;
  return (
    <>
      <AssignmentHeading id={id} course={course} title={assignmentTitle} />
      <div className="mt-8 grid items-start gap-x-8 gap-y-10 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-labelledby="upload">
          <h2 id="upload" className="mb-3 text-lg font-bold md:mt-1.5">
            Import submissions
          </h2>
          <UploadForm assignmentId={id} />
        </section>

        {newest ? (
          <section aria-labelledby="newest" className="min-w-0">
            <h2 id="newest" className="mb-3 text-xl font-bold">
              {HEADLINE[newest.status](newest)}
            </h2>
            <div className="sheet grid gap-5 p-4 sm:p-6">
              <p className="flex flex-wrap justify-between gap-x-6 text-sm text-soft">
                <span className="min-w-0 break-words">{newest.fileName}</span>
                <time dateTime={newest.createdAt}>{formatDateTime(newest.createdAt)}</time>
              </p>
              {newest.message && <p className="border-2 border-ink bg-highlight px-3 py-2 font-semibold">{newest.message}</p>}
              {newest.totalRows > 0 && (
                <>
                  <ImportTape entry={newest} rejections={rejections} />
                  <Counts entry={newest} />
                </>
              )}
            </div>
            {rejections.length > 0 && (
              <>
                <div className="mt-8 mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                  <h2 className="text-xl font-bold">
                    <span className="highlight">Rejected rows</span>
                  </h2>
                  <a href={`/api/assignments/${id}/imports/${newest.id}/rejected.csv`} className="button button-plain" download>
                    Download {amount(newest.rejectedRows, 'rejected row')} (CSV)
                  </a>
                </div>
                <div className="sheet overflow-x-auto" tabIndex={0} role="region" aria-label="Table of rejected rows">
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col" className="number">
                          Row
                        </th>
                        <th scope="col">Reference</th>
                        <th scope="col">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rejections.slice(0, REJECTIONS_LISTED).map((rejection) => (
                        <tr key={rejection.row}>
                          <td className="number w-16">{rejection.row}</td>
                          <td className="marks">{rejection.reference || <span className="text-soft">empty</span>}</td>
                          <td className="whitespace-normal">{rejection.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {newest.rejectedRows > REJECTIONS_LISTED && (
                  <p className="mt-2 text-sm text-soft">
                    The first {REJECTIONS_LISTED} of {newest.rejectedRows.toLocaleString('en-GB')}. The file has all of them.
                  </p>
                )}
              </>
            )}
            {newest.status === 'finished' && newest.addedRows > 0 && (
              <p className="mt-6">
                <Link href={`/assignments/${id}/allocation`} className="button">
                  Plan who marks them
                </Link>
              </p>
            )}
            {earlier.length > 0 && <Earlier imports={earlier} />}
          </section>
        ) : (
          <section aria-labelledby="none">
            <h2 id="none" className="mb-3 text-xl font-bold">
              No imports yet
            </h2>
            <p className="sheet p-5 text-soft sm:p-6">
              The import runs in the background. You can leave this page, and come back to see how far it is
              and which rows were refused.
            </p>
          </section>
        )}
      </div>
    </>
  );
}

const HEADLINE: Record<ImportSummary['status'], (entry: ImportSummary) => string> = {
  queued: (entry) => `${amount(entry.totalRows, 'row')} waiting for the worker`,
  running: (entry) => `Importing, ${amount(entry.totalRows - entry.processedRows, 'row')} to go`,
  finished: (entry) => `${amount(entry.addedRows, 'submission')} added`,
  failed: () => 'The import stopped',
};

function Counts({ entry }: { entry: ImportSummary }) {
  const counts = [
    ['added', entry.addedRows],
    ['rejected', entry.rejectedRows],
    ['to go', entry.totalRows - entry.processedRows],
  ] as const;
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-2">
      {counts.map(([label, value]) => (
        <div key={label} className="flex items-baseline gap-2">
          <dt className="order-last text-soft">{label}</dt>
          <dd className={`marks text-xl ${label === 'rejected' && value > 0 ? 'highlight' : ''}`}>
            {value.toLocaleString('en-GB')}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Earlier({ imports }: { imports: ImportSummary[] }) {
  return (
    <section aria-labelledby="earlier" className="mt-10">
      <h2 id="earlier" className="mb-3 text-lg font-bold">
        Earlier imports
      </h2>
      <ul className="sheet divide-y divide-rule">
        {imports.map((entry) => (
          <li key={entry.id} className="flex flex-wrap justify-between gap-x-6 px-4 py-3 text-sm sm:px-6">
            <span className="min-w-0 break-words">{entry.fileName}</span>
            <span className="text-soft">
              {entry.status === 'failed' ? 'stopped' : `${entry.addedRows.toLocaleString('en-GB')} added, ${entry.rejectedRows.toLocaleString('en-GB')} rejected`},{' '}
              {formatDateTime(entry.createdAt)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

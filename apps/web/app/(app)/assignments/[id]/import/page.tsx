import type { Metadata } from 'next';
import Link from 'next/link';
import type { ImportSummary } from '@contract';
import { AssignmentHeading } from '@/components/assignment-heading';
import { ImportTape } from '@/components/import-tape';
import { Stage } from '@/components/stage';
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
      {newest ? (
        <section aria-labelledby="newest">
          <Stage
            waits={newest.status === 'failed' || newest.rejectedRows > 0}
            bleed={newest.totalRows > 0 && <ImportTape entry={newest} rejections={rejections} />}
          >
            <h2 id="newest" className="loud-long">
              {HEADLINE[newest.status](newest)}
            </h2>
            {newest.message && <p className="mt-4 max-w-prose text-lg font-bold">{newest.message}</p>}
            <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-10 gap-y-2">
              {newest.totalRows > 0 && <Counts entry={newest} />}
              <p className="min-w-0 break-words">
                {newest.fileName}, <time dateTime={newest.createdAt}>{formatDateTime(newest.createdAt)}</time>
              </p>
            </div>
          </Stage>
        </section>
      ) : (
        <Stage>
          <h2 className="loud-long">No imports yet</h2>
          <p className="mt-4 max-w-prose text-lg">
            The import runs in the background. You can leave this page, and come back to see how far it is and
            which rows were refused.
          </p>
        </Stage>
      )}

      <div className="page grid items-start gap-x-14 gap-y-12 py-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {newest && (rejections.length > 0 || newest.addedRows > 0 || earlier.length > 0) && (
          <div className="grid min-w-0 gap-12">
            {newest.status === 'finished' && newest.addedRows > 0 && (
              <p>
                <Link href={`/assignments/${id}/allocation`} className="button min-h-14 text-lg">
                  Plan who marks them
                </Link>
              </p>
            )}
            {rejections.length > 0 && (
              <section aria-labelledby="rejected">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                  <h2 id="rejected" className="text-2xl font-extrabold">
                    Rejected rows
                  </h2>
                  <a href={`/api/assignments/${id}/imports/${newest.id}/rejected.csv`} className="button button-plain" download>
                    Download {amount(newest.rejectedRows, 'rejected row')} (CSV)
                  </a>
                </div>
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table of rejected rows">
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Row</th>
                        <th scope="col">Reference</th>
                        <th scope="col">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rejections.slice(0, REJECTIONS_LISTED).map((rejection) => (
                        <tr key={rejection.row}>
                          <td className="marks w-20 text-xl">{rejection.row}</td>
                          <td className="marks">
                            {rejection.reference || <span className="font-normal text-soft">empty</span>}
                          </td>
                          <td>{rejection.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {newest.rejectedRows > REJECTIONS_LISTED && (
                  <p className="mt-3">
                    The first {REJECTIONS_LISTED} of {newest.rejectedRows.toLocaleString('en-GB')}. The file has all of them.
                  </p>
                )}
              </section>
            )}
            {earlier.length > 0 && <Earlier imports={earlier} />}
          </div>
        )}
        <section aria-labelledby="upload" className="min-w-0 max-w-xl border-t-4 border-ink pt-4">
          <h2 id="upload" className="mb-4 text-xl font-bold">
            Import submissions
          </h2>
          <UploadForm assignmentId={id} />
        </section>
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

/** The headline of a finished import already has the first number, and then nothing is left to read. */
function Counts({ entry }: { entry: ImportSummary }) {
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-2">
      {entry.status !== 'finished' && <Count label="added" value={entry.addedRows} />}
      <Count label="rejected" value={entry.rejectedRows} />
      {entry.status === 'failed' && <Count label="not read" value={entry.totalRows - entry.processedRows} />}
    </dl>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="order-last">{label}</dt>
      <dd className="marks text-2xl font-extrabold">{value.toLocaleString('en-GB')}</dd>
    </div>
  );
}

function Earlier({ imports }: { imports: ImportSummary[] }) {
  return (
    <section aria-labelledby="earlier">
      <h2 id="earlier" className="mb-3 text-xl font-bold">
        Earlier imports
      </h2>
      <ul className="divide-y divide-rule border-y-2 border-ink">
        {imports.map((entry) => (
          <li key={entry.id} className="flex flex-wrap justify-between gap-x-6 py-3">
            <span className="min-w-0 break-words">{entry.fileName}</span>
            <span>
              {entry.status === 'failed' ? 'stopped' : `${entry.addedRows.toLocaleString('en-GB')} added, ${entry.rejectedRows.toLocaleString('en-GB')} rejected`},{' '}
              {formatDateTime(entry.createdAt)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

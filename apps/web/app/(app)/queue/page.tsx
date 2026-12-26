import type { Metadata } from 'next';
import Link from 'next/link';
import type { QueueItem } from '@contract';
import { Notice } from '@/components/notice';
import { api, read } from '@/lib/api';
import { OUTCOME_LABEL } from '@/lib/format';

export const metadata: Metadata = { title: 'My marking' };

export default async function QueuePage() {
  const queue = await read(api.GET('/api/queue'));
  const open = queue.filter((item) => item.outcome === 'open');
  const done = queue.filter((item) => item.outcome !== 'open');
  const next = open.find((item) => item.linesMarked > 0) ?? open[0];

  if (queue.length === 0) {
    return (
      <Notice title="Nothing to mark yet">
        <p>Submissions appear here when a coordinator assigns them to you. You can leave this page open.</p>
      </Notice>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">
          {open.length === 0 ? 'You have marked everything' : `${open.length} left to mark`}
        </h1>
        {next && (
          <Link href={`/submissions/${next.submissionId}/mark`} className="button">
            {next.linesMarked > 0 ? 'Continue with' : 'Start with'} {next.reference}
          </Link>
        )}
      </div>

      {[...Map.groupBy(open, (item) => `${item.assignmentTitle}, ${item.course}`)].map(([assignment, items]) => (
        <section key={assignment} className="mt-8" aria-label={assignment}>
          <h2 className="text-lg font-bold">
            {items[0]!.assignmentTitle}
            <span className="font-normal text-soft">, {items[0]!.course}</span>
          </h2>
          <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] sm:gap-3">
            {items.map((item) => (
              <Slip key={item.submissionId} item={item} />
            ))}
          </ul>
        </section>
      ))}

      {done.length > 0 && (
        <section className="mt-12" aria-labelledby="done">
          <h2 id="done" className="mb-3 text-xl font-bold">
            Submitted
          </h2>
          <div className="sheet relative overflow-x-auto" tabIndex={0} role="region" aria-label="Table of submitted marks">
            <table className="table table-slips" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Reference
                  </th>
                  <th scope="col" role="columnheader">
                    Assignment
                  </th>
                  <th scope="col" role="columnheader">
                    Status
                  </th>
                  <th scope="col" role="columnheader" className="number">
                    Your mark
                  </th>
                  <th scope="col" role="columnheader" className="number">
                    Final mark
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {done.map((item) => (
                  <tr key={item.submissionId} role="row">
                    <td role="cell" className="marks">
                      <Link
                        href={
                          item.outcome === 'waiting'
                            ? `/submissions/${item.submissionId}/mark`
                            : `/submissions/${item.submissionId}`
                        }
                        className="-my-2 inline-flex min-h-11 items-center"
                      >
                        {item.reference}
                      </Link>
                    </td>
                    <td role="cell" className="text-sm text-soft">
                      {item.assignmentTitle}
                    </td>
                    <td
                      role="cell"
                      // On a phone the final mark already says that it is final.
                      className={`text-sm ${item.finalMark === null ? 'max-md:order-last max-md:col-span-2' : 'max-md:hidden'}`}
                    >
                      {OUTCOME_LABEL[item.outcome]}
                    </td>
                    <td role="cell" className="number" data-label="Your mark">
                      {item.ownTotal}
                    </td>
                    <td role="cell" className="number font-bold" data-label="Final">
                      {item.finalMark}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

/** One sheet of the pile. The link covers all of it, and one box is filled for each line with points. */
function Slip({ item }: { item: QueueItem }) {
  return (
    <li className="sheet relative p-3 focus-within:outline-3 focus-within:outline-offset-2 hover:border-ink sm:p-4">
      <Link
        href={`/submissions/${item.submissionId}/mark`}
        className="marks text-lg font-semibold outline-none after:absolute after:inset-0"
      >
        {item.reference}
      </Link>
      <div className="mt-2 flex gap-1" aria-hidden="true">
        {Array.from({ length: item.linesTotal }, (_, index) => (
          <span key={index} className={`h-2.5 max-w-6 flex-1 border border-ink ${index < item.linesMarked ? 'bg-ink' : ''}`} />
        ))}
      </div>
      <p className="mt-2 text-sm text-soft">
        {item.linesMarked === 0
          ? 'Not started'
          : `${item.linesMarked} of ${item.linesTotal} lines, ${item.ownTotal} points so far`}
      </p>
    </li>
  );
}

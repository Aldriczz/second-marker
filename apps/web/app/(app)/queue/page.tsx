import type { Metadata } from 'next';
import Link from 'next/link';
import type { QueueItem } from '@contract';
import { LineBar } from '@/components/line-bar';
import { Notice } from '@/components/notice';
import { Stage } from '@/components/stage';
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
      <Stage waits={open.length > 0}>
        <h1 className="loud">{open.length === 0 ? 'You have marked everything' : `${open.length} left to mark`}</h1>
        {next && (
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href={`/submissions/${next.submissionId}/mark`} className="button min-h-14 px-7 text-lg">
              {next.linesMarked > 0 ? 'Continue with' : 'Start with'} {next.reference}
            </Link>
            <p>
              {next.assignmentTitle}, {next.course}
            </p>
          </div>
        )}
      </Stage>

      <div className="page pt-4 pb-14">
        {[...Map.groupBy(open, (item) => `${item.assignmentTitle}, ${item.course}`)].map(([assignment, items]) => (
          <section
            key={assignment}
            className="grid gap-x-12 gap-y-4 py-8 lg:grid-cols-[17rem_minmax(0,1fr)]"
            aria-label={assignment}
          >
            <div>
              <h2 className="text-xl font-bold">{items[0]!.assignmentTitle}</h2>
              <p className="mt-1 text-soft">{items[0]!.course}</p>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:gap-4">
              {items.map((item) => (
                <Slip key={item.submissionId} item={item} />
              ))}
            </ul>
          </section>
        ))}

      {done.length > 0 && (
        <section className="mt-8" aria-labelledby="done">
          <h2 id="done" className="mb-4 text-2xl font-extrabold">
            Submitted
          </h2>
          <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Table of submitted marks">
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
                        className="-my-2 inline-flex min-h-11 items-center text-lg"
                      >
                        {item.reference}
                      </Link>
                    </td>
                    <td role="cell">
                      {item.assignmentTitle}
                    </td>
                    <td
                      role="cell"
                      // On a phone the final mark already says that it is final.
                      className={`${item.finalMark === null ? 'max-md:order-last max-md:col-span-2' : 'max-md:hidden'}`}
                    >
                      {OUTCOME_LABEL[item.outcome]}
                    </td>
                    <td role="cell" className="number text-lg" data-label="Your mark">
                      {item.ownTotal}
                    </td>
                    <td role="cell" className="number text-lg font-extrabold" data-label="Final">
                      {item.finalMark}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      </div>
    </>
  );
}

/** One sheet of the pile. The link covers all of it, and one part of the bar is filled for each line with points. */
function Slip({ item }: { item: QueueItem }) {
  return (
    <li className="sheet relative flex min-h-36 flex-col p-4 focus-within:outline-3 focus-within:outline-offset-3 hover:bg-shade active:bg-calm sm:min-h-44">
      <Link
        href={`/submissions/${item.submissionId}/mark`}
        className="marks text-xl no-underline outline-none after:absolute after:inset-0"
      >
        {item.reference}
      </Link>
      <p className="mt-1 mb-4 text-sm">
        {item.linesMarked === 0
          ? 'Not started'
          : `${item.linesMarked} of ${item.linesTotal} lines, ${item.ownTotal} points so far`}
      </p>
      <LineBar
        className="mt-auto h-4"
        lines={Array.from({ length: item.linesTotal }, (_, index) => ({
          key: index,
          max: 1,
          points: index < item.linesMarked ? 1 : 0,
        }))}
      />
    </li>
  );
}

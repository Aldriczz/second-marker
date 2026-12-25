import type { Metadata } from 'next';
import Link from 'next/link';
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
      <div className="sheet max-w-xl p-6">
        <h1 className="text-xl font-bold">Nothing to mark yet</h1>
        <p className="mt-2 text-soft">Submissions appear here when a coordinator assigns them to you.</p>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-bold">
          {open.length === 0 ? 'You have marked everything' : `${open.length} left to mark`}
        </h1>
        {next && (
          <Link href={`/submissions/${next.submissionId}/mark`} className="button">
            {next.linesMarked > 0 ? 'Continue with' : 'Start with'} {next.reference}
          </Link>
        )}
      </div>

      {open.length > 0 && (
        <ul className="sheet mt-4 divide-y divide-rule">
          {open.map((item) => (
            <li
              key={item.submissionId}
              className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-4 px-4 py-2 sm:grid-cols-[5rem_minmax(0,1fr)_auto]"
            >
              <Link
                href={`/submissions/${item.submissionId}/mark`}
                className="marks row-span-2 inline-flex min-h-11 items-center justify-self-start text-lg font-semibold sm:row-span-1"
              >
                {item.reference}
              </Link>
              <p className="text-sm text-soft">
                {item.assignmentTitle}, {item.course}
              </p>
              <p className="text-sm">
                {item.linesMarked === 0
                  ? 'Not started'
                  : `${item.linesMarked} of ${item.linesTotal} lines, ${item.ownTotal} points so far`}
              </p>
            </li>
          ))}
        </ul>
      )}

      {done.length > 0 && (
        <section className="mt-8" aria-labelledby="done">
          <h2 id="done" className="mb-2 text-lg font-bold">
            Submitted
          </h2>
          <div className="sheet overflow-x-auto" tabIndex={0} role="region" aria-label="Table of submitted marks">
            <table className="table min-w-[34rem]">
              <thead>
                <tr>
                  <th scope="col">Reference</th>
                  <th scope="col" className="number">
                    Your mark
                  </th>
                  <th scope="col" className="number">
                    Final mark
                  </th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {done.map((item) => (
                  <tr key={item.submissionId}>
                    <td className="marks">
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
                    <td className="number">{item.ownTotal}</td>
                    <td className="number font-bold">{item.finalMark}</td>
                    <td className="text-sm">{OUTCOME_LABEL[item.outcome]}</td>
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

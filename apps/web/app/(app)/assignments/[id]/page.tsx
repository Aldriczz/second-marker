import type { Metadata } from 'next';
import Link from 'next/link';
import type { AssignmentDetail, SubmissionRow, SubmissionStatus } from '@contract';
import { AddSubmissionForm } from '@/components/add-submission-form';
import { AllocateForm } from '@/components/allocate-form';
import { AttachFile } from '@/components/attach-file';
import { AssignmentHeading } from '@/components/assignment-heading';
import { FileLink } from '@/components/file-link';
import { Progress } from '@/components/progress';
import { Ruler } from '@/components/ruler';
import { api, read } from '@/lib/api';
import { amount, MARK_STATE_LABEL, points, STATUS_LABEL } from '@/lib/format';

export const metadata: Metadata = { title: 'Assignment' };

const FILTERS: SubmissionStatus[] = ['review', 'marking', 'unassigned', 'final'];

export default async function AssignmentPage({ params, searchParams }: PageProps<'/assignments/[id]'>) {
  const { id } = await params;
  const asked = await searchParams;
  const filter = FILTERS.find((entry) => entry === asked.status) ?? null;
  const search = typeof asked.search === 'string' ? asked.search.trim().slice(0, 40) : '';
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(asked.page), 10) || 1));
  const [assignment, markers] = await Promise.all([
    read(
      api.GET('/api/assignments/{id}', {
        params: { path: { id }, query: { status: filter ?? undefined, search, page } },
      }),
    ),
    read(api.GET('/api/markers')),
  ]);
  const { progress, reviews, unassigned } = assignment;
  const total = progress.unassigned + progress.marking + progress.review + progress.final;

  return (
    <>
      <AssignmentHeading id={id} course={assignment.course} title={assignment.title}>
        {progress.final > 0 && (
          <a href={`/api/assignments/${id}/final-marks.csv`} className="button button-plain" download>
            Download {progress.final} final marks (CSV)
          </a>
        )}
      </AssignmentHeading>
      <div className="mt-4">
        <Progress progress={progress} />
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="grid min-w-0 gap-8">
          <section aria-labelledby="reviews" className="min-w-0">
            <h2 id="reviews" className="mb-2 text-lg font-bold">
              {reviews.length === 0 ? (
                'Nothing needs your decision'
              ) : (
                <span className="highlight">
                  {progress.review} {progress.review === 1 ? 'needs' : 'need'} your decision
                </span>
              )}
            </h2>
            {reviews.length === 0 ? (
              <p className="sheet p-4 text-soft">
                A submission comes here when its two marks are more than {points(assignment.tolerance)} apart
                {assignment.lineTolerance !== null &&
                  `, or one rubric line by more than ${assignment.lineTolerance}% of its maximum`}
                .
              </p>
            ) : (
              <Reviews reviews={reviews} assignment={assignment} />
            )}
            {progress.review > reviews.length && (
              <p className="mt-2 text-sm">
                These {reviews.length} are the furthest apart.{' '}
                <Link href={`/assignments/${id}?status=review#submissions`}>Show all {progress.review}</Link>
              </p>
            )}
          </section>

          <section aria-labelledby="submissions" className="min-w-0">
            <h2 id="submissions" className="text-lg font-bold">
              All submissions
            </h2>
            {total === 0 ? (
              <p className="sheet mt-2 p-4 text-soft">
                No submissions yet. <Link href={`/assignments/${id}/import`}>Import a CSV file</Link>, or add them one by one.
              </p>
            ) : (
              <>
                <nav aria-label="Filter submissions" className="flex flex-wrap gap-x-5">
                  <FilterLink id={id} current={filter} value={null} search={search} label="All" count={total} />
                  {FILTERS.map((entry) => (
                    <FilterLink
                      key={entry}
                      id={id}
                      current={filter}
                      value={entry}
                      search={search}
                      label={STATUS_LABEL[entry]}
                      count={progress[entry]}
                    />
                  ))}
                </nav>
                <Search id={id} filter={filter} search={search} />
                <Submissions rows={assignment.submissions} search={search} />
                <Pages id={id} filter={filter} search={search} assignment={assignment} />
              </>
            )}
          </section>
        </div>

        <div className="grid min-w-0 gap-6">
          {unassigned.length > 0 && (
            <section aria-labelledby="allocate">
              <h2 id="allocate" className="mb-2 text-lg font-bold">
                {amount(progress.unassigned, 'submission')} without markers
              </h2>
              <p className="mb-3">
                <Link href={`/assignments/${id}/allocation`}>Plan them all at once</Link>, or choose two people for a few
                {progress.unassigned > unassigned.length && ` of the first ${unassigned.length}`} here.
              </p>
              <AllocateForm
                // A fresh form after each round, without the choices of the last one.
                key={unassigned.map((row) => row.id).join()}
                assignmentId={id}
                submissions={unassigned}
                markers={markers}
              />
            </section>
          )}
          <section aria-labelledby="add">
            <h2 id="add" className="mb-2 text-lg font-bold">
              Add a submission
            </h2>
            <AddSubmissionForm assignmentId={id} />
          </section>
          <section aria-labelledby="rubric">
            <h2 id="rubric" className="mb-2 text-lg font-bold">
              Rubric
            </h2>
            <p className="mb-2 text-sm text-soft">
              Out of {assignment.maxTotal}. Marks up to {points(assignment.tolerance)} apart are averaged
              {assignment.lineTolerance !== null &&
                `, unless one line differs by more than ${assignment.lineTolerance}% of its maximum`}
              .
            </p>
            <ol className="sheet divide-y divide-rule">
              {assignment.rubric.map((line) => (
                <li key={line.id} className="flex justify-between gap-4 px-4 py-2">
                  <div>
                    <p className="font-semibold">{line.title}</p>
                    <p className="text-sm text-soft">{line.guidance}</p>
                  </div>
                  <p className="marks">{line.maxPoints}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}

interface ListQuery {
  status: SubmissionStatus | null;
  search: string;
  page?: number;
}

/** Leaves out what is not set, so the address stays short. */
function listQuery({ status, search, page = 1 }: ListQuery): string {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (search) query.set('search', search);
  if (page > 1) query.set('page', String(page));
  return query.toString();
}

function Search({ id, filter, search }: { id: string; filter: SubmissionStatus | null; search: string }) {
  return (
    <form action={`/assignments/${id}`} role="search" className="mt-2 flex flex-wrap items-center gap-2">
      {filter && <input type="hidden" name="status" value={filter} />}
      <label htmlFor="search" className="font-semibold">
        Reference
      </label>
      <input
        key={search}
        id="search"
        type="search"
        name="search"
        maxLength={40}
        autoComplete="off"
        defaultValue={search}
        className="field w-0! min-w-32 flex-1 sm:max-w-64"
      />
      <button type="submit" className="button button-plain">
        Find
      </button>
    </form>
  );
}

interface PagesProps {
  id: string;
  filter: SubmissionStatus | null;
  search: string;
  assignment: AssignmentDetail;
}

function Pages({ id, filter, search, assignment: { page, pages, matching } }: PagesProps) {
  if (pages === 1) return null;
  const to = (target: number) => `/assignments/${id}?${listQuery({ status: filter, search, page: target })}`;
  return (
    <nav aria-label="Pages" className="mt-2 flex flex-wrap items-center gap-x-6">
      {page > 1 && (
        <Link href={to(page - 1)} scroll={false} className="inline-flex min-h-11 items-center">
          Previous
        </Link>
      )}
      <p className="text-sm text-soft">
        Page {page} of {pages}, {amount(matching, 'submission')}
      </p>
      {page < pages && (
        <Link href={to(page + 1)} scroll={false} className="inline-flex min-h-11 items-center">
          Next
        </Link>
      )}
    </nav>
  );
}

function Reviews({ reviews, assignment }: { reviews: SubmissionRow[]; assignment: AssignmentDetail }) {
  return (
    <ol className="sheet divide-y divide-rule">
      {reviews.map((row) => {
        const [first, second] = row.marks;
        return (
          <li
            key={row.id}
            className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 px-4 py-2.5 sm:grid-cols-[8.5rem_minmax(0,1fr)_auto]"
          >
            <div>
              <Link href={`/submissions/${row.id}`} className="marks inline-flex min-h-11 items-center text-lg font-semibold">
                {row.reference}
              </Link>
              <p className="-mt-2 text-sm text-soft">
                {points(row.difference!)} apart
                {/* In a review because of single lines, which the drawing of the totals cannot show. */}
                {row.difference! <= assignment.tolerance && ', but the lines differ'}
              </p>
            </div>
            <div className="order-last col-span-2 sm:order-none sm:col-span-1">
              <p className="flex flex-wrap justify-between gap-x-4 text-sm">
                <span>
                  {first!.markerName} <span className="marks text-pen-1">{first!.total}</span>
                </span>
                <span>
                  {second!.markerName} <span className="marks text-pen-2">{second!.total}</span>
                </span>
              </p>
              <Ruler
                first={first!.total!}
                second={second!.total!}
                max={assignment.maxTotal}
                tolerance={assignment.tolerance}
                tickEvery={10}
              />
            </div>
            <Link
              href={`/submissions/${row.id}`}
              className="button button-plain"
              aria-label={`Compare the marks of ${row.reference}`}
            >
              Compare
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

interface FilterLinkProps {
  id: string;
  current: SubmissionStatus | null;
  value: SubmissionStatus | null;
  search: string;
  label: string;
  count: number;
}

function FilterLink({ id, current, value, search, label, count }: FilterLinkProps) {
  return (
    <Link
      href={`/assignments/${id}?${listQuery({ status: value, search })}`}
      scroll={false}
      aria-current={current === value ? 'true' : undefined}
      className="inline-flex min-h-11 items-center border-b-4 border-transparent no-underline hover:border-edge aria-[current]:border-ink aria-[current]:font-semibold"
    >
      {label} ({count})
    </Link>
  );
}

function Submissions({ rows, search }: { rows: SubmissionRow[]; search: string }) {
  if (rows.length === 0) {
    return (
      <p className="sheet mt-2 p-4 text-soft">
        {search ? `No submission here has "${search}" in its reference.` : 'No submission has this status now.'}
      </p>
    );
  }
  // relative, or the hidden text in the table makes the whole page wider on a phone.
  return (
    <div className="sheet relative mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="Table of submissions">
      <table className="table min-w-[38rem]">
        <thead>
          <tr>
            <th scope="col">Reference</th>
            <th scope="col">Status</th>
            <th scope="col" className="number">
              Apart
            </th>
            <th scope="col" className="number">
              Final
            </th>
            <th scope="col">First mark</th>
            <th scope="col">Second mark</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="marks">
                {row.difference === null ? (
                  row.reference
                ) : (
                  <Link href={`/submissions/${row.id}`} className="-my-2 inline-flex min-h-11 items-center">
                    {row.reference}
                  </Link>
                )}
              </td>
              <td className="text-sm whitespace-nowrap">
                {row.status === 'review' ? (
                  <span className="highlight">{STATUS_LABEL.review}</span>
                ) : row.method ? (
                  `Final, ${row.method === 'average' ? 'average' : 'decided'}`
                ) : row.status === 'unassigned' ? (
                  <span className="-my-2 flex flex-wrap items-center gap-x-5">
                    {STATUS_LABEL.unassigned}
                    {row.hasFile && <FileLink submissionId={row.id} reference={row.reference} />}
                    <AttachFile submissionId={row.id} reference={row.reference} hasFile={row.hasFile} />
                  </span>
                ) : (
                  STATUS_LABEL[row.status]
                )}
              </td>
              <td className="number">{row.difference}</td>
              <td className="number font-bold">{row.finalMark}</td>
              <MarkCell mark={row.marks[0]} pen="text-pen-1" />
              <MarkCell mark={row.marks[1]} pen="text-pen-2" />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarkCell({ mark, pen }: { mark: SubmissionRow['marks'][number] | undefined; pen: string }) {
  if (!mark) return <td />;
  return (
    <td>
      {mark.total !== null && <span className={`marks mr-2 inline-block w-11 ${pen}`}>{mark.total}</span>}
      <span className="text-sm">
        {mark.markerName}
        {mark.total === null && <span className="text-soft">, {MARK_STATE_LABEL[mark.state]}</span>}
      </span>
    </td>
  );
}

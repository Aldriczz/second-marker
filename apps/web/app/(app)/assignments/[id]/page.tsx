import type { Metadata } from 'next';
import Link from 'next/link';
import type { AssignmentDetail, SubmissionRow, SubmissionStatus } from '@contract';
import { AddSubmissionForm } from '@/components/add-submission-form';
import { AllocateForm } from '@/components/allocate-form';
import { AttachFile } from '@/components/attach-file';
import { AssignmentHeading } from '@/components/assignment-heading';
import { FileLink } from '@/components/file-link';
import { Print } from '@/components/print';
import { PART_FILL, ProgressBar } from '@/components/progress';
import { Stage } from '@/components/stage';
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
      <AssignmentHeading id={id} course={assignment.course} title={assignment.title} />

      <section aria-labelledby="reviews">
        <Stage waits={reviews.length > 0}>
          <h2 id="reviews" className="loud">
            {reviews.length === 0
              ? 'Nothing needs your decision'
              : `${progress.review.toLocaleString('en-GB')} ${progress.review === 1 ? 'needs' : 'need'} your decision`}
          </h2>
          <p className="mt-4 max-w-prose sm:text-lg">
            A submission comes here when its two marks are more than {points(assignment.tolerance)} apart
            {assignment.lineTolerance !== null &&
              `, or one rubric line by more than ${assignment.lineTolerance}% of its maximum`}
            .
          </p>
        </Stage>
        {reviews.length > 0 && (
          <div className="page">
            <Reviews reviews={reviews} assignment={assignment} />
            {progress.review > reviews.length && (
              <p className="mt-4">
                These {reviews.length} are the furthest apart.{' '}
                <Link href={`/assignments/${id}?status=review#submissions`}>Show all {progress.review}</Link>
              </p>
            )}
          </div>
        )}
      </section>

      <div className="page mt-14 grid items-start gap-x-14 gap-y-14 pb-16 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-labelledby="submissions" className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <h2 id="submissions" className="text-2xl font-extrabold">
              All submissions
            </h2>
            {progress.final > 0 && (
              <a href={`/api/assignments/${id}/final-marks.csv`} className="button button-plain" download>
                Download {progress.final} final marks (CSV)
              </a>
            )}
          </div>
          {total === 0 ? (
            <div className="mt-5 border-t-4 border-ink pt-5">
              <p>No submissions yet. Import a CSV file, or add them one by one.</p>
              <Link href={`/assignments/${id}/import`} className="button mt-4">
                Import a CSV file
              </Link>
            </div>
          ) : (
            <>
              <div className="mt-5">
                <ProgressBar progress={progress} />
              </div>
              <nav aria-label="Filter submissions" className="mt-2 flex flex-wrap gap-1.5">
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
              <Submissions rows={assignment.submissions} search={search} max={assignment.maxTotal} />
              <Pages id={id} filter={filter} search={search} assignment={assignment} />
            </>
          )}
        </section>

        <div className="grid min-w-0 gap-12">
          {unassigned.length > 0 && (
            <section aria-labelledby="allocate" className="border-t-4 border-ink pt-4">
              <h2 id="allocate" className="text-xl font-bold">
                {amount(progress.unassigned, 'submission')} without markers
              </h2>
              <p className="mt-2 mb-4">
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
          <section aria-labelledby="add" className="border-t-4 border-ink pt-4">
            <h2 id="add" className="mb-4 text-xl font-bold">
              Add a submission
            </h2>
            <AddSubmissionForm assignmentId={id} />
          </section>
          <section aria-labelledby="rubric" className="border-t-4 border-ink pt-4">
            <h2 id="rubric" className="text-xl font-bold">
              Rubric, out of {assignment.maxTotal}
            </h2>
            <ol className="mt-2 divide-y divide-rule">
              {assignment.rubric.map((line) => (
                <li key={line.id} className="flex items-baseline justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="font-bold">{line.title}</p>
                    <p className="text-sm text-soft">{line.guidance}</p>
                  </div>
                  <p className="marks text-xl">{line.maxPoints}</p>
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
    <form action={`/assignments/${id}`} role="search" className="mt-4 flex flex-wrap items-center gap-2">
      {filter && <input type="hidden" name="status" value={filter} />}
      <label htmlFor="search" className="font-bold">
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
        className="field w-0! min-w-32 flex-1 sm:max-w-80"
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
    <nav aria-label="Pages" className="mt-3 flex flex-wrap items-center gap-x-6">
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

const REVIEW_COLUMNS = 'xl:grid-cols-[9.5rem_15rem_minmax(0,1fr)_auto] xl:gap-x-8';

function Reviews({ reviews, assignment }: { reviews: SubmissionRow[]; assignment: AssignmentDetail }) {
  return (
    <>
      <p className="border-b-2 border-ink pt-5 pb-3 font-bold xl:pl-[28.5rem]">
        Black: both gave it. Colour: only one did.
      </p>
      <ol className="divide-y-2 divide-ink border-b-2 border-ink">
        {reviews.map((row, index) => {
          const [first, second] = row.marks;
          return (
            <li key={row.id} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 py-4 ${REVIEW_COLUMNS}`}>
              <p className="leading-tight">
                <span
                  className={`marks mr-1 leading-[0.85] font-extrabold tracking-[-0.05em] ${String(row.difference).length > 4 ? 'text-[2.5rem]' : 'text-[clamp(3rem,2.4rem+1.6vw,4rem)]'}`}
                >
                  {row.difference}
                </span>{' '}
                <span className="xl:block xl:pt-1.5">
                  {row.difference === 1 ? 'point' : 'points'} apart
                  {/* In a review because of single lines, which the drawing of the totals cannot show. */}
                  {row.difference! <= assignment.tolerance && ', but the lines differ'}
                </span>
              </p>
              {/* In the order of the drawing: the first mark above, the second below. */}
              <div className="min-w-0 max-xl:order-2 max-xl:col-span-2 max-xl:flex max-xl:flex-wrap max-xl:gap-x-6">
                <Link href={`/submissions/${row.id}`} className="marks thumb">
                  {row.reference}
                </Link>
                <MarkOf name={first!.markerName} total={first!.total!} pen="text-pen-1" />
                <MarkOf name={second!.markerName} total={second!.total!} pen="text-pen-2" />
              </div>
              <Print
                first={first!.total!}
                second={second!.total!}
                max={assignment.maxTotal}
                tolerance={assignment.tolerance}
                className="h-14 bg-shade max-xl:order-3 max-xl:col-span-2 xl:h-18"
              />
              <Link
                href={`/submissions/${row.id}`}
                // The furthest apart is the first in the list, and the one to begin with.
                className={`button ${index === 0 ? '' : 'button-plain'}`}
                aria-label={`Compare the marks of ${row.reference}`}
              >
                Compare
              </Link>
            </li>
          );
        })}
      </ol>
    </>
  );
}

function MarkOf({ name, total, pen }: { name: string; total: number; pen: string }) {
  return (
    <p className="flex max-w-full items-baseline gap-x-2">
      <span className={`marks xl:w-11 ${pen}`}>{total}</span>
      <span className="min-w-0 break-words">{name}</span>
    </p>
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
      // Filled instead of underlined: on a phone these wrap, and a line would hang between two rows.
      className="inline-flex min-h-11 items-center gap-2 border-2 border-transparent px-2.5 text-sm no-underline hover:border-edge active:bg-rule aria-[current]:border-ink aria-[current]:font-bold"
    >
      {value && <span className={`size-3.5 border-2 border-ink ${PART_FILL[value]}`} aria-hidden="true" />}
      {label} ({count})
    </Link>
  );
}

function Submissions({ rows, search, max }: { rows: SubmissionRow[]; search: string; max: number }) {
  if (rows.length === 0) {
    return (
      <p className="mt-5 border-t-4 border-ink pt-4">
        {search ? `No submission here has "${search}" in its reference.` : 'No submission has this status now.'}
      </p>
    );
  }
  // relative, or the hidden text in the table makes the whole page wider on a phone.
  return (
    <div className="relative mt-5 overflow-x-auto" tabIndex={0} role="region" aria-label="Table of submissions">
      <table className="table table-slips" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">
              Reference
            </th>
            <th scope="col" role="columnheader">
              Status
            </th>
            <th scope="col" role="columnheader">
              First mark
            </th>
            <th scope="col" role="columnheader">
              Second mark
            </th>
            <th scope="col" role="columnheader" className="number">
              Apart
            </th>
            <th scope="col" role="columnheader" className="number">
              Final
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr key={row.id} role="row">
              <td role="cell" className="marks whitespace-nowrap">
                {row.difference === null ? (
                  row.reference
                ) : (
                  <Link href={`/submissions/${row.id}`} className="-my-2 inline-flex min-h-11 items-center">
                    {row.reference}
                  </Link>
                )}
              </td>
              <td role="cell" className="text-sm md:whitespace-nowrap">
                {row.status === 'review' ? (
                  <span className="highlight font-bold">{STATUS_LABEL.review}</span>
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
              <MarkCell mark={row.marks[0]} pen="text-pen-1" />
              <MarkCell mark={row.marks[1]} pen="text-pen-2" />
              <td role="cell" className="number" data-label="Apart">
                {row.difference !== null && (
                  <span className="inline-flex items-center gap-3">
                    <Print
                      first={row.marks[0]!.total!}
                      second={row.marks[1]!.total!}
                      max={max}
                      className="h-6 w-28 bg-shade max-xl:hidden"
                    />
                    <span className="xl:min-w-9">{row.difference}</span>
                  </span>
                )}
              </td>
              <td role="cell" className="number text-lg font-extrabold" data-label="Final">
                {row.finalMark}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarkCell({ mark, pen }: { mark: SubmissionRow['marks'][number] | undefined; pen: string }) {
  if (!mark) return <td role="cell" />;
  return (
    <td role="cell">
      <span className="flex items-baseline gap-2">
        {mark.total !== null && <span className={`marks shrink-0 md:w-11 ${pen}`}>{mark.total}</span>}
        <span className="text-sm">
          {mark.markerName}
          {mark.total === null && <span className="text-soft">, {MARK_STATE_LABEL[mark.state]}</span>}
        </span>
      </span>
    </td>
  );
}

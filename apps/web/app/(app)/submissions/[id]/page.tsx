import type { Metadata } from 'next';
import Link from 'next/link';
import type { ComparisonView, FinalMark, RubricLine } from '@contract';
import { Correction } from '@/components/correction';
import { DecisionForm } from '@/components/decision-form';
import { FileLink } from '@/components/file-link';
import { History } from '@/components/history';
import { Ruler } from '@/components/ruler';
import { api, ApiError, read } from '@/lib/api';
import { formatDateTime, points } from '@/lib/format';

export const metadata: Metadata = { title: 'Two marks compared' };

export default async function ComparisonPage({ params }: PageProps<'/submissions/[id]'>) {
  const { id } = await params;
  const user = await read(api.GET('/api/auth/me'));
  let view: ComparisonView;
  try {
    view = await read(api.GET('/api/submissions/{id}/comparison', { params: { path: { id } } }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return <NotYet />;
    throw error;
  }

  const [first, second] = view.marks;
  if (!first || !second) throw new Error('A comparison needs two marks.');
  const isCoordinator = user.role === 'coordinator';
  const needsDecision = view.status === 'review';

  const lines = view.rubric.map((line) => {
    const firstLine = first.lines.find((entry) => entry.rubricLineId === line.id);
    const secondLine = second.lines.find((entry) => entry.rubricLineId === line.id);
    const pair = [firstLine?.points ?? 0, secondLine?.points ?? 0] as const;
    return {
      line,
      first: { points: pair[0], comment: firstLine?.comment ?? '' },
      second: { points: pair[1], comment: secondLine?.comment ?? '' },
      gap: Math.abs(pair[0] - pair[1]),
    };
  });
  const widest = lines.reduce((a, b) => (b.gap > a.gap ? b : a));
  const isFarApart = (lineId: string) =>
    view.linesFarApart.length > 0 ? view.linesFarApart.includes(lineId) : lineId === widest.line.id;
  const longestLine = Math.max(...view.rubric.map((line) => line.maxPoints));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <p className="text-sm text-soft">
            {isCoordinator ? (
              <Link href={`/assignments/${view.assignmentId}`} className="thumb">
                {view.assignmentTitle}
              </Link>
            ) : (
              view.assignmentTitle
            )}
            , {view.course}
          </p>
          <h1 className="mt-1 text-xl font-bold">
            {view.reference}:{' '}
            {view.difference === 0 && view.linesFarApart.length === 0 && 'both marks are the same'}
            {view.difference === 0 && view.linesFarApart.length > 0 && (
              <span className={needsDecision ? 'highlight' : undefined}>the same total, but different marks</span>
            )}
            {view.difference > 0 && (
              <>
                the marks are{' '}
                <span className={needsDecision ? 'highlight' : undefined}>
                  {points(view.difference)} apart
                </span>
              </>
            )}
          </h1>
          <p className="mt-1 text-soft">
            {verdict(view)}
            {widest.gap > 0 && ` The widest gap is ${widest.line.title}, ${points(widest.gap)}.`}
          </p>
        </div>
        {view.nextReviewId && (
          <Link href={`/submissions/${view.nextReviewId}`} className="button button-plain">
            Next open review
          </Link>
        )}
      </div>

      <section className="sheet mt-4" aria-label="Marks for each rubric line">
        <div className="hidden items-end border-b-2 border-ink lg:grid lg:grid-cols-[13rem_minmax(0,1fr)_4.75rem_17rem_4.75rem_minmax(0,1fr)]">
          <p className="px-4 py-2 text-sm text-soft">Rubric line</p>
          <p className="col-span-2 border-b-4 border-pen-1 px-4 pt-3 pb-1.5 text-right font-semibold">
            {first.markerName}
          </p>
          <p className="py-2 text-sm text-soft">Points, on one scale</p>
          <p className="col-span-2 border-b-4 border-pen-2 px-4 pt-3 pb-1.5 font-semibold">{second.markerName}</p>
        </div>
        <div className="grid grid-cols-2 border-b-2 border-ink lg:hidden">
          <p className="border-b-4 border-pen-1 px-4 py-2 font-semibold">{first.markerName}</p>
          <p className="border-b-4 border-pen-2 px-2 py-2 font-semibold">{second.markerName}</p>
        </div>

        <ol>
          {lines.map((entry) => (
            <LineRow
              key={entry.line.id}
              {...entry}
              names={[first.markerName, second.markerName]}
              rulerWidth={(entry.line.maxPoints / longestLine) * 100}
              isMarked={needsDecision && isFarApart(entry.line.id)}
            />
          ))}
        </ol>

        <div className="grid grid-cols-2 items-center gap-x-4 gap-y-1 border-t-2 border-ink px-4 py-3 lg:gap-x-0 lg:grid-cols-[13rem_minmax(0,1fr)_4.75rem_17rem_4.75rem_minmax(0,1fr)] lg:px-0">
          <h2 className="col-span-2 font-bold lg:col-span-1 lg:px-4">
            Total <span className="font-normal text-soft">out of {view.maxTotal}</span>
          </h2>
          <p className="marks order-2 text-xl text-pen-1 lg:order-none lg:col-span-2 lg:px-4 lg:text-right">
            <span className="sr-only">{first.markerName}: </span>
            {first.total}
          </p>
          <div className="col-span-2 lg:col-span-1">
            <Ruler
              first={first.total}
              second={second.total}
              max={view.maxTotal}
              tolerance={view.tolerance}
              tickEvery={10}
            >
              {view.difference > view.tolerance
                ? `${view.tolerance} allowed, ${view.difference - view.tolerance} over`
                : `${points(view.difference)}, ${view.tolerance} allowed`}
            </Ruler>
          </div>
          <p className="marks order-3 text-xl text-pen-2 lg:order-none lg:col-span-2 lg:px-4">
            <span className="sr-only">{second.markerName}: </span>
            {second.total}
          </p>
        </div>
      </section>

      {needsDecision && isCoordinator && (
        <DecisionForm submissionId={view.submissionId} average={view.average} maxTotal={view.maxTotal} />
      )}
      {needsDecision && !isCoordinator && (
        <p className="sheet mt-4 p-4">The coordinator will read both marks and decide.</p>
      )}
      {view.finalMark && <Outcome view={view} finalMark={view.finalMark} canCorrect={isCoordinator} />}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="work">
          <h2 id="work" className="mb-2 text-lg font-bold">
            The submitted work
          </h2>
          <div className="sheet p-5">
            <p className="max-w-[70ch] whitespace-pre-line break-words">{view.work}</p>
            {view.hasFile && <FileLink submissionId={view.submissionId} reference={view.reference} />}
          </div>
        </section>
        {view.history && <History events={view.history} />}
      </div>
    </>
  );
}

function verdict(view: ComparisonView): string {
  const lines = view.rubric.filter((line) => view.linesFarApart.includes(line.id)).map((line) => `"${line.title}"`);
  const isOver = view.difference > view.tolerance;
  if (!isOver && lines.length === 0) {
    const mark = view.finalMark?.corrections.length ? 'the average was the first final mark' : 'the final mark is the average';
    return `The tolerance is ${view.tolerance}, so ${mark}.`;
  }
  const reason = isOver
    ? `The tolerance is ${view.tolerance}`
    : `The totals are close, but the marks for ${new Intl.ListFormat('en').format(lines)} are more than ${view.lineTolerance}% of the maximum apart`;
  return `${reason}, so ${view.status === 'review' ? 'this needs a decision' : 'the coordinator decided'}.`;
}

interface LineRowProps {
  line: RubricLine;
  first: { points: number; comment: string };
  second: { points: number; comment: string };
  gap: number;
  names: [string, string];
  rulerWidth: number;
  isMarked: boolean;
}

function LineRow({ line, first, second, gap, names, rulerWidth, isMarked }: LineRowProps) {
  return (
    <li className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-rule px-4 py-3 last:border-b-0 lg:grid-cols-[13rem_minmax(0,1fr)_4.75rem_17rem_4.75rem_minmax(0,1fr)] lg:gap-x-0 lg:px-0">
      <h2 className="col-span-2 font-semibold lg:col-span-1 lg:px-4">
        {line.title} <span className="text-sm font-normal whitespace-nowrap text-soft">max {line.maxPoints}</span>
      </h2>

      <div className="order-2 lg:order-none lg:col-span-2 lg:grid lg:grid-cols-[minmax(0,1fr)_4.75rem]">
        <p className="marks text-lg text-pen-1 lg:order-2 lg:pr-4 lg:text-right">
          <span className="sr-only">{names[0]}: </span>
          {first.points}
        </p>
        <p className="text-sm break-words lg:order-1 lg:pt-1 lg:pl-4">{first.comment}</p>
      </div>

      <div className="col-span-2 lg:col-span-1">
        <div style={{ width: `${rulerWidth}%` }}>
          <Ruler first={first.points} second={second.points} max={line.maxPoints} tickEvery={5}>
            <span className={isMarked ? 'highlight font-semibold text-ink' : undefined}>
              {gap === 0 ? 'same' : points(gap)}
            </span>
          </Ruler>
        </div>
      </div>

      <div className="order-3 lg:order-none lg:col-span-2 lg:grid lg:grid-cols-[4.75rem_minmax(0,1fr)]">
        <p className="marks text-lg text-pen-2 lg:pl-4">
          <span className="sr-only">{names[1]}: </span>
          {second.points}
        </p>
        <p className="text-sm break-words lg:pt-1 lg:pr-4">{second.comment}</p>
      </div>
    </li>
  );
}

interface OutcomeProps {
  view: ComparisonView;
  finalMark: FinalMark;
  canCorrect: boolean;
}

function Outcome({ view, finalMark, canCorrect }: OutcomeProps) {
  return (
    <section className="sheet mt-4 p-4" aria-labelledby="final">
      <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
        <h2 id="final" className="font-bold">
          Final mark{' '}
          <span className="marks ml-2 text-xl">
            {finalMark.points}
            <span className="text-base text-soft"> / {view.maxTotal}</span>
          </span>
        </h2>
        {finalMark.method === 'average' ? (
          <p className="text-soft">The average of both marks, set {formatDateTime(finalMark.decidedAt)}.</p>
        ) : (
          <div className="max-w-[75ch]">
            <p>{finalMark.reason}</p>
            <p className="text-sm text-soft">
              {finalMark.decidedBy}, {formatDateTime(finalMark.decidedAt)}
            </p>
          </div>
        )}
      </div>
      {finalMark.corrections.length > 0 && (
        <ul className="mt-3 border-t border-rule pt-2 text-sm" aria-label="Corrections">
          {finalMark.corrections.map((correction, index) => (
            <li key={correction.correctedAt}>
              Corrected from <span className="marks">{correction.oldPoints}</span> to{' '}
              <span className="marks">{correction.newPoints}</span> by {correction.correctedBy},{' '}
              {formatDateTime(correction.correctedAt)}
              {/* The newest reason is already above, as the reason of the mark. */}
              {index < finalMark.corrections.length - 1 && `: ${correction.reason}`}
            </li>
          ))}
        </ul>
      )}
      {canCorrect && (
        <Correction
          submissionId={view.submissionId}
          finalMark={finalMark}
          average={view.average}
          maxTotal={view.maxTotal}
        />
      )}
    </section>
  );
}

function NotYet() {
  return (
    <div className="sheet max-w-xl p-6">
      <h1 className="text-xl font-bold">There is nothing to compare yet</h1>
      <p className="mt-2 text-soft">
        Both markers must submit first. Until then nobody can open the marks, so that neither marker
        is influenced by the other.
      </p>
      <Link href="/" className="button mt-4">
        Go to my start page
      </Link>
    </div>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import type { ComparisonView, FinalMark, RubricLine } from '@contract';
import { Correction } from '@/components/correction';
import { DecisionForm } from '@/components/decision-form';
import { FileLink } from '@/components/file-link';
import { History } from '@/components/history';
import { Notice } from '@/components/notice';
import { BigPrint, Print } from '@/components/print';
import { Stage } from '@/components/stage';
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
      <Stage
        waits={needsDecision && isCoordinator}
        bleed={
          <section aria-label="Both totals" className="pb-5">
            <BigPrint
              first={{ name: first.markerName, points: first.total }}
              second={{ name: second.markerName, points: second.total }}
              max={view.maxTotal}
              tolerance={view.tolerance}
              final={view.finalMark?.points}
            />
          </section>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
          <p className="min-w-0">
            {isCoordinator ? (
              <Link href={`/assignments/${view.assignmentId}`} className="thumb font-bold">
                {view.assignmentTitle}
              </Link>
            ) : (
              <span className="font-bold">{view.assignmentTitle}</span>
            )}
            , {view.course}
          </p>
          {view.nextReviewId && (
            <Link href={`/submissions/${view.nextReviewId}`} className="button button-plain">
              Next open review
            </Link>
          )}
        </div>
        <div className="mt-4 grid items-end [@media(height<54rem)]:lg:mt-1 gap-x-12 gap-y-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <h1>
            <span className="block pb-1 text-xl font-bold">
              {view.reference}:{view.difference > 0 && ' the marks are'}
            </span>{' '}
            {view.difference > 0 ? (
              // Half a point makes the line longer, and then it would take two rows.
              <span className={`${Number.isInteger(view.difference) ? 'loud' : 'loud-long'} block`}>{points(view.difference)} apart</span>
            ) : (
              <span className="loud-long block">
                {view.linesFarApart.length > 0 ? 'the same total, but different marks' : 'both marks are the same'}
              </span>
            )}
          </h1>
          <div className="max-w-prose xl:pb-2">
            <p className="font-bold sm:text-lg">
              {verdict(view)}
              {widest.gap > 0 && ` The widest gap is ${widest.line.title}, ${points(widest.gap)}.`}
            </p>
          </div>
        </div>
      </Stage>

      {view.finalMark && <Outcome view={view} finalMark={view.finalMark} canCorrect={isCoordinator} />}

      <section className="page" aria-label="Marks for each rubric line">
        <ol className="divide-y-2 divide-ink">
          {lines.map((entry) => (
            <LineRow
              key={entry.line.id}
              {...entry}
              names={[first.markerName, second.markerName]}
              width={(entry.line.maxPoints / longestLine) * 100}
              isMarked={needsDecision && isFarApart(entry.line.id)}
            />
          ))}
        </ol>
      </section>

      {needsDecision && isCoordinator && (
        <div className="on-ink py-4 lg:sticky lg:bottom-0 lg:z-10">
          <div className="page">
            <DecisionForm submissionId={view.submissionId} average={view.average} maxTotal={view.maxTotal} />
          </div>
        </div>
      )}
      {needsDecision && !isCoordinator && (
        <p className="on-ink py-6 text-lg font-bold">
          <span className="page block">The coordinator will read both marks and decide.</span>
        </p>
      )}

      <div className="stage py-10 lg:py-14">
        <div className="page grid items-start gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section aria-labelledby="work" className="min-w-0">
            <h2 id="work" className="mb-5 text-2xl font-extrabold">
              The submitted work
            </h2>
            <div className="bg-sheet p-5 sm:p-10">
              <p className="work">{view.work}</p>
              {view.hasFile && <FileLink submissionId={view.submissionId} reference={view.reference} />}
            </div>
          </section>
          {view.history && <History events={view.history} />}
        </div>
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
  /** The share of the longest line, so that one point is equally wide in all of them. */
  width: number;
  isMarked: boolean;
}

/** The large drawing again, in small: the first marker writes above the ink and the second below it. */
function LineRow({ line, first, second, gap, names, width, isMarked }: LineRowProps) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 py-6 sm:gap-x-6 lg:grid-cols-[15rem_minmax(0,1fr)_9rem] lg:gap-x-10">
      <div>
        <h2 className="text-xl font-bold">{line.title}</h2>
        <p className="mt-1 text-sm text-soft">max {line.maxPoints}</p>
      </div>
      <p className="order-last text-right max-lg:order-none">
        <span className={isMarked ? 'highlight inline-block py-1' : undefined}>
          {gap === 0 ? (
            <span className="text-xl font-bold">same</span>
          ) : (
            <>
              <span className="marks text-[2rem] leading-none sm:text-[2.5rem] font-extrabold tracking-[-0.04em]">{gap}</span>{' '}
              {gap === 1 ? 'point' : 'points'}
            </>
          )}
        </span>
      </p>
      <div className="min-w-0 max-lg:col-span-2">
        <Note name={names[0]} {...first} pen="text-pen-1" />
        <div className="my-1.5 bg-shade" style={{ width: `${width}%` }}>
          <Print first={first.points} second={second.points} max={line.maxPoints} className="h-10" />
        </div>
        <Note name={names[1]} {...second} pen="text-pen-2" />
      </div>
    </li>
  );
}

function Note({ name, points: given, comment, pen }: { name: string; points: number; comment: string; pen: string }) {
  return (
    <p className="flex items-baseline gap-x-3">
      <span className="sr-only">{name}: </span>
      <span className={`marks min-w-[2.3em] shrink-0 text-xl ${pen}`}>{given}</span>
      <span className="min-w-0 break-words">{comment}</span>
    </p>
  );
}

interface OutcomeProps {
  view: ComparisonView;
  finalMark: FinalMark;
  canCorrect: boolean;
}

function Outcome({ view, finalMark, canCorrect }: OutcomeProps) {
  return (
    <section className="on-ink py-6" aria-labelledby="final">
      <div className="page">
        <div className="grid items-center gap-x-14 gap-y-3 lg:grid-cols-[auto_minmax(0,1fr)]">
          <h2 id="final" className="text-xl font-bold">
            Final mark{' '}
            <span className="marks text-[clamp(3rem,2rem+4vw,5.5rem)] leading-none font-extrabold tracking-[-0.045em] lg:ml-3">
              {finalMark.points}
            </span>
            <span className="marks text-mist"> / {view.maxTotal}</span>
          </h2>
          <div className="max-w-[75ch]">
            <p className="sm:text-lg">
              {finalMark.method === 'average' ? 'The average of both marks.' : finalMark.reason}
            </p>
            <p className="mt-1 text-sm text-mist">
              {finalMark.method === 'average' ? 'Set' : `${finalMark.decidedBy},`} {formatDateTime(finalMark.decidedAt)}
            </p>
          </div>
        </div>
        {finalMark.corrections.length > 0 && (
          <ul className="mt-4 border-t border-edge pt-3 text-sm" aria-label="Corrections">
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
      </div>
    </section>
  );
}

function NotYet() {
  return (
    <Notice
      title="There is nothing to compare yet"
      action={
        <Link href="/" className="button">
          Go to my start page
        </Link>
      }
    >
      <p>
        Both markers must submit first. Until then nobody can open the marks, so that neither marker
        is influenced by the other.
      </p>
    </Notice>
  );
}

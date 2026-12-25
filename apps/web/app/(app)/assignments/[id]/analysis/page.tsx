import type { Metadata } from 'next';
import Link from 'next/link';
import type { AnalysisView } from '@contract';
import { AssignmentHeading } from '@/components/assignment-heading';
import { MarkerSignals } from '@/components/marker-signals';
import { api, ApiError, read } from '@/lib/api';
import { amount, points } from '@/lib/format';
import { place } from '@/lib/scale';

export const metadata: Metadata = { title: 'Marker analysis' };

export default async function AnalysisPage({ params }: PageProps<'/assignments/[id]/analysis'>) {
  const { id } = await params;
  const analysis = await read(api.GET('/api/assignments/{id}/analysis', { params: { path: { id } } })).catch((error: unknown) => {
    if (error instanceof ApiError && [422, 503].includes(error.status)) return error;
    throw error;
  });
  if (analysis instanceof ApiError) {
    const { course, assignmentTitle } = await read(api.GET('/api/assignments/{id}/allocation', { params: { path: { id } } }));
    return (
      <>
        <AssignmentHeading id={id} course={course} title={assignmentTitle} />
        <section className="sheet mt-6 max-w-2xl p-5">
          {analysis.status === 422 ? (
            <>
              <h2 className="text-lg font-bold">Too many submissions</h2>
              <p className="mt-2 text-soft">{analysis.message} Marking, imports and reviews are not affected.</p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-bold">The analysis does not answer</h2>
              <p className="mt-2 text-soft">
                It runs as a separate service, and that service is not reachable now. Marking, imports and
                reviews are not affected. Load this page again in a minute.
              </p>
            </>
          )}
        </section>
      </>
    );
  }
  return (
    <>
      <AssignmentHeading id={id} course={analysis.course} title={analysis.assignmentTitle} />
      {analysis.markers.length === 0 ? (
        <section className="sheet mt-6 max-w-2xl p-5">
          <h2 className="text-lg font-bold">Nothing to compare yet</h2>
          <p className="mt-2 text-soft">
            This page uses submissions where both marks are in. It starts to say something when a marker has 10
            of them.
          </p>
        </section>
      ) : (
        <Analysis analysis={analysis} id={id} />
      )}
    </>
  );
}

function Analysis({ analysis, id }: { analysis: AnalysisView; id: string }) {
  const isClear = (signal: string) => signal === 'no_signal';
  const signals = analysis.markers.flatMap((marker) =>
    [marker.leaningSignal, marker.scatterSignal].filter((signal) => !isClear(signal) && signal !== 'not_enough_data'),
  );
  const isPreliminary = analysis.submissions < analysis.total;
  const isTooEarly = analysis.markers.every((marker) => marker.leaningSignal === 'not_enough_data');
  return (
    <>
      <div className="mt-6 flex flex-wrap items-baseline gap-x-8 gap-y-2">
        <h2 className="text-lg font-bold">
          {isTooEarly ? (
            'Not enough data yet'
          ) : signals.length === 0 ? (
            'No signals'
          ) : (
            <span className="highlight">{amount(signals.length, 'signal')} to check</span>
          )}
        </h2>
        <p className="max-w-3xl text-soft">
          A signal is a reason to read some marks together. It is not a judgement of a person, and it can be
          wrong.
        </p>
      </div>
      {isPreliminary && (
        <p className="mt-2 max-w-4xl">
          <strong>Preliminary.</strong> {analysis.submissions.toLocaleString('en-GB')} of {amount(analysis.total, 'submission')} have both
          marks. Signals come and go until all of them have, and every extra look is one more chance of a false
          one. Decide when marking is finished.
        </p>
      )}
      <div className="mt-3">
        <MarkerSignals analysis={analysis} />
      </div>
      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Agreement analysis={analysis} />
        <section aria-labelledby="reading">
          <h2 id="reading" className="mb-2 text-lg font-bold">
            How to read this
          </h2>
          <div className="grid max-w-prose gap-3">
            <p>
              Only the difference between two marks for the same work is used. A marker who got weaker work does
              not look strict because of it.
            </p>
            <p>
              <strong>0</strong> is the middle marker of this assignment, not a correct mark. The line is where the
              true value probably lies. It is a little too short when there are only a few markers and they are very
              different. The grey band is too small to matter: less than {points(analysis.maxTotal * 0.02)}.
            </p>
            <p>
              <strong>Scatter</strong> is what is left after the leaning is taken away. Someone can be right on
              average and still far off on single submissions.
            </p>
            <p>
              &quot;No signal&quot; with a long line means that a leaning could still be there. A signal can also
              be chance. In tests with invented marks and nobody different, about one analysis in twenty showed
              one, and more when somebody looked again and again before the end.
            </p>
            <p>
              Next step: <Link href={`/assignments/${id}?status=review`}>read the open reviews</Link> together, or
              mark one submission as a group and compare.
            </p>
          </div>
        </section>
      </div>
    </>
  );
}

function Agreement({ analysis }: { analysis: AnalysisView }) {
  const { agreement } = analysis;
  return (
    <section aria-labelledby="agreement">
      <h2 id="agreement" className="mb-2 text-lg font-bold">
        How much do the marks agree?
      </h2>
      <div className="sheet grid gap-3 p-4">
        {agreement ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="marks text-2xl">{agreement.icc.toFixed(2)}</span>
              <span className="text-soft">
                of 1, likely between {agreement.iccLow.toFixed(2)} and {agreement.iccHigh.toFixed(2)}
              </span>
            </p>
            <div className="relative h-4 border border-ink" aria-hidden="true">
              <div className="h-full bg-ink" style={{ width: `${place(agreement.icc, 0, 1)}%` }} />
            </div>
            <p className="text-sm text-soft">
              The share of the differences between marks that comes from the work itself (intraclass correlation).
              The rest is the marker and chance. Half of the {amount(analysis.submissions, 'submission')} have two marks{' '}
              {points(agreement.typicalDifference)} apart or less.
            </p>
          </>
        ) : (
          <p className="text-soft">
            Not enough data yet. This needs 30 submissions with both marks, and there {analysis.submissions === 1 ? 'is' : 'are'}{' '}
            {analysis.submissions}.
          </p>
        )}
      </div>
    </section>
  );
}

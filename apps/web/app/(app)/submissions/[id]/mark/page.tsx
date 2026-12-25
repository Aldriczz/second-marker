import type { Metadata } from 'next';
import Link from 'next/link';
import { FileLink } from '@/components/file-link';
import { MarkingWorkspace } from '@/components/marking/workspace';
import type { QueueItem } from '@contract';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'Marking' };

export default async function MarkingPage({ params }: PageProps<'/submissions/[id]/mark'>) {
  const { id } = await params;
  const [sheet, queue, user] = await Promise.all([
    read(api.GET('/api/submissions/{id}/mark', { params: { path: { id } } })),
    read(api.GET('/api/queue')),
    read(api.GET('/api/auth/me')),
  ]);
  const open = queue.filter((item) => item.outcome === 'open');
  const place = open.findIndex((item) => item.submissionId === id);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <p className="text-sm text-soft">
          <Link href="/queue" className="thumb">
            My marking
          </Link>, {sheet.assignmentTitle}, {sheet.course}
        </p>
        {place !== -1 && (
          <nav aria-label="Sheets to mark" className="flex items-center gap-4 text-sm">
            <Neighbour item={open[place - 1]} label="Previous" />
            <span>
              {place + 1} of {open.length} left
            </span>
            <Neighbour item={open[place + 1]} label="Next" />
          </nav>
        )}
      </div>
      <h1 className="mt-1 text-xl font-bold">
        {sheet.outcome === 'open' ? 'Mark' : 'Your mark for'} {sheet.reference}
      </h1>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="work" className="lg:sticky lg:top-4">
          <h2 id="work" className="sr-only">
            The submitted work
          </h2>
          {sheet.hasFile && (
            <p className="sheet border-b-0! px-5 py-1 lg:px-7">
              <FileLink submissionId={sheet.submissionId} reference={sheet.reference} />
            </p>
          )}
          <div
            className="sheet p-5 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:p-7"
            tabIndex={0}
            role="region"
            aria-label="Text of the submitted work"
          >
            <p className="max-w-[70ch] whitespace-pre-line break-words">{sheet.work}</p>
          </div>
        </section>
        {/* The key gives the next submission its own store instead of the state of this one. */}
        <MarkingWorkspace key={sheet.submissionId} sheet={sheet} userId={user.id} />
      </div>
    </>
  );
}

function Neighbour({ item, label }: { item: QueueItem | undefined; label: string }) {
  if (!item) return null;
  return (
    <Link
      href={`/submissions/${item.submissionId}/mark`}
      aria-label={`${label}, ${item.reference}`}
      className="inline-flex min-h-11 items-center"
    >
      {label}
    </Link>
  );
}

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
  const isOpen = sheet.outcome === 'open';
  return (
    <>
      <div className="on-ink">
        <div className="page flex flex-wrap items-end justify-between gap-x-10 gap-y-1 border-t border-edge pt-3 pb-2 lg:pb-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-extrabold">
              {isOpen ? 'Mark' : 'Your mark for'} {sheet.reference}
            </h1>
            <p className="mt-1 text-sm text-mist">
              {sheet.assignmentTitle}, {sheet.course}
            </p>
          </div>
          {place !== -1 && (
            <nav aria-label="Sheets to mark" className="flex items-center gap-5">
              <Neighbour item={open[place - 1]} label="Previous" />
              <span className="marks">
                {place + 1} of {open.length} left
              </span>
              <Neighbour item={open[place + 1]} label="Next" />
            </nav>
          )}
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="stage page-left max-lg:pr-(--page-side)">
          <section aria-labelledby="work" className="py-4 lg:sticky lg:top-0 lg:py-8 lg:pr-8">
            <h2 id="work" className="sr-only">
              The submitted work
            </h2>
            {sheet.hasFile && (
              <p className="mb-2 font-bold">
                <FileLink submissionId={sheet.submissionId} reference={sheet.reference} />
              </p>
            )}
            <div
              className="bg-sheet p-5 sm:p-10 lg:max-h-[calc(100dvh-4rem)] lg:overflow-y-auto"
              tabIndex={0}
              role="region"
              aria-label="Text of the submitted work"
            >
              <p className="work">{sheet.work}</p>
            </div>
          </section>
        </div>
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

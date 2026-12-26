import type { HistoryEvent } from '@contract';
import { formatDateTime, points } from '@/lib/format';

export function History({ events }: { events: HistoryEvent[] }) {
  return (
    <section aria-labelledby="history">
      <h2 id="history" className="mb-3 text-xl font-bold">
        History
      </h2>
      <ol className="sheet divide-y divide-rule">
        {groupSaves(events).map((group) => (
          <li key={group[0]!.id} className="flex justify-between gap-4 px-4 py-3 text-sm sm:px-5">
            <div className="min-w-0 break-words">
              <p className="font-semibold">{group[0]!.actorName}</p>
              {group.map((event) => (
                <p key={event.id}>{describe(event)}</p>
              ))}
            </div>
            <time dateTime={group[0]!.createdAt} className="shrink-0 text-soft">
              {formatDateTime(group[0]!.createdAt)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Everything saved in one transaction has the same time, and is shown as one entry. */
function groupSaves(events: HistoryEvent[]): HistoryEvent[][] {
  return [...Map.groupBy(events, (event) => event.createdAt).values()];
}

function describe(event: HistoryEvent): string {
  switch (event.kind) {
    case 'allocated':
      return 'Assigned two markers';
    case 'points_changed':
      if (event.newPoints === null) return `Cleared ${event.lineTitle}, was ${event.oldPoints}`;
      if (event.oldPoints === null) return `Gave ${event.newPoints} for ${event.lineTitle}`;
      return `Changed ${event.lineTitle} from ${event.oldPoints} to ${event.newPoints}`;
    case 'mark_submitted':
      return `Submitted ${event.newPoints}`;
    case 'averaged':
      return `Final mark ${event.newPoints}, the average of both marks`;
    case 'review_opened':
      return `Review opened, the marks were ${points(event.newPoints ?? 0)} apart${event.note ? `, and far apart on ${event.note}` : ''}`;
    case 'settled':
      return `Set the final mark to ${event.newPoints}`;
    case 'corrected':
      return `Corrected the final mark from ${event.oldPoints} to ${event.newPoints}`;
  }
}

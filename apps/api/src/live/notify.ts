import type { LiveEvent } from '../contract.ts';
import type { Queryable } from '../db.ts';

export const CHANNEL = 'live';

export interface Notice {
  userId: string;
  event: LiveEvent;
}

/**
 * Tells people that something of theirs has changed. PostgreSQL delivers it when the transaction of
 * this client commits, and never when it rolls back.
 *
 * Who is told matters as much as what: a marker who hears that a submission changed before their own
 * mark is in would know that the other mark is in.
 */
export async function notify(db: Queryable, userIds: string[], event: LiveEvent): Promise<void> {
  // One message for each person. A list of many people could pass the limit of 8,000 bytes.
  const notices = userIds.map((userId): string => JSON.stringify({ userId, event } satisfies Notice));
  await db.query('select pg_notify($1, notice) from unnest($2::text[]) notice', [CHANNEL, notices]);
}

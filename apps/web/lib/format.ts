import type { MarkerOutcome, MarkState, SubmissionStatus } from '@contract';

// The lab works in one place, so times are shown in that zone and not in the zone of the server.
const TIME_ZONE = 'Asia/Jakarta';
const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));

export const STATUS_LABEL: Record<SubmissionStatus, string> = {
  unassigned: 'No markers yet',
  marking: 'Being marked',
  review: 'Needs your decision',
  final: 'Final',
};

export const MARK_STATE_LABEL: Record<MarkState, string> = {
  not_started: 'not started',
  started: 'started',
  submitted: 'submitted',
};

export const OUTCOME_LABEL: Record<MarkerOutcome, string> = {
  open: 'To mark',
  waiting: 'Submitted, waiting for the other mark',
  review: 'Submitted, the coordinator decides',
  final: 'Final',
};

export const points = (value: number) => `${value} ${value === 1 ? 'point' : 'points'}`;

export const amount = (count: number, thing: string) =>
  `${count.toLocaleString('en-GB')} ${thing}${count === 1 ? '' : 's'}`;

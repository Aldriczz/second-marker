// The shapes that travel over HTTP, once. Each schema does three things: it gives the TypeScript type, it
// is the answer in the OpenAPI document, and it filters what leaves the API. A field that is missing
// here is not sent, also when a query returned it by mistake.
import { z } from 'zod';
import { SUBMISSION_STATUSES } from './rules.ts';

const id = z.uuid();
const count = z.int();
const time = z.iso.datetime();

export const Role = z.enum(['coordinator', 'marker']).meta({ id: 'Role' });
export type Role = z.infer<typeof Role>;

export const SubmissionStatus = z.enum(SUBMISSION_STATUSES).meta({ id: 'SubmissionStatus' });
export type SubmissionStatus = z.infer<typeof SubmissionStatus>;

export const Created = z.object({ id }).meta({ id: 'Created' });
export type Created = z.infer<typeof Created>;

export const CurrentUser = z.object({ id, name: z.string(), email: z.string(), role: Role }).meta({ id: 'CurrentUser' });
export type CurrentUser = z.infer<typeof CurrentUser>;

export const Marker = z.object({ id, name: z.string() }).meta({ id: 'Marker' });
export type Marker = z.infer<typeof Marker>;

export const Person = CurrentUser.extend({
  state: z.enum(['active', 'invited']).describe('"invited" means that no password has been chosen yet.'),
}).meta({ id: 'Person' });
export type Person = z.infer<typeof Person>;

export const RubricLine = z
  .object({ id, title: z.string(), guidance: z.string(), maxPoints: z.number() })
  .meta({ id: 'RubricLine' });
export type RubricLine = z.infer<typeof RubricLine>;

export const Progress = z
  .object({ unassigned: count, marking: count, review: count, final: count })
  .meta({ id: 'Progress' });
export type Progress = z.infer<typeof Progress>;

const lineTolerance = z
  .int()
  .nullable()
  .describe('How far one rubric line may differ, in percent of its maximum. Null looks at the total only.');

export const AssignmentSummary = z
  .object({ id, course: z.string(), title: z.string(), tolerance: z.number(), lineTolerance, progress: Progress })
  .meta({ id: 'AssignmentSummary' });
export type AssignmentSummary = z.infer<typeof AssignmentSummary>;

export const MarkState = z.enum(['not_started', 'started', 'submitted']).meta({ id: 'MarkState' });
export type MarkState = z.infer<typeof MarkState>;

export const FinalMethod = z.enum(['average', 'decision']).meta({ id: 'FinalMethod' });
export type FinalMethod = z.infer<typeof FinalMethod>;

export const SubmissionRow = z
  .object({
    id,
    reference: z.string(),
    status: SubmissionStatus,
    marks: z
      .array(z.object({ markerName: z.string(), state: MarkState, total: z.number().nullable() }))
      .describe('Totals stay null until both marks are submitted.'),
    difference: z.number().nullable(),
    finalMark: z.number().nullable(),
    method: FinalMethod.nullable(),
    hasFile: z.boolean(),
  })
  .meta({ id: 'SubmissionRow' });
export type SubmissionRow = z.infer<typeof SubmissionRow>;

export const AssignmentDetail = AssignmentSummary.extend({
  maxTotal: z.number(),
  rubric: z.array(RubricLine),
  reviews: z
    .array(SubmissionRow)
    .describe('The open reviews with the largest differences. progress.review says how many there are.'),
  unassigned: z
    .array(z.object({ id, reference: z.string() }))
    .describe('The first submissions without markers, for the form that assigns two people by hand.'),
  submissions: z.array(SubmissionRow).describe('One page of the submissions that match the filter and the search.'),
  matching: count,
  page: count,
  pages: count,
}).meta({ id: 'AssignmentDetail' });
export type AssignmentDetail = z.infer<typeof AssignmentDetail>;

export const Upload = z
  .object({
    id,
    url: z.string().describe('Send the file here with PUT, once, within ten minutes.'),
    contentType: z.string().describe('The header Content-Type of that request.'),
  })
  .meta({ id: 'Upload' });
export type Upload = z.infer<typeof Upload>;

export const ImportStatus = z
  .enum(['queued', 'running', 'finished', 'failed'])
  .meta({ id: 'ImportStatus' });
export type ImportStatus = z.infer<typeof ImportStatus>;

export const ImportSummary = z
  .object({
    id,
    fileName: z.string(),
    status: ImportStatus,
    totalRows: count,
    processedRows: count,
    addedRows: count,
    rejectedRows: count,
    message: z.string().nullable().describe('Why the import failed, in words for the coordinator.'),
    createdAt: time,
    finishedAt: time.nullable(),
  })
  .meta({ id: 'ImportSummary' });
export type ImportSummary = z.infer<typeof ImportSummary>;

export const ImportRejection = z
  .object({ row: count, reference: z.string(), reason: z.string() })
  .meta({ id: 'ImportRejection' });
export type ImportRejection = z.infer<typeof ImportRejection>;

export const ImportView = z
  .object({
    assignmentTitle: z.string(),
    course: z.string(),
    imports: z.array(ImportSummary).describe('Newest first.'),
    rejections: z
      .array(ImportRejection)
      .describe('The first rejected rows of the newest import. The CSV file has all of them.'),
  })
  .meta({ id: 'ImportView' });
export type ImportView = z.infer<typeof ImportView>;

export const MarkerWorkload = Marker.extend({ assigned: count, submitted: count }).meta({ id: 'MarkerWorkload' });
export type MarkerWorkload = z.infer<typeof MarkerWorkload>;

export const PairCount = z.object({ first: id, second: id, count }).meta({ id: 'PairCount' });
export type PairCount = z.infer<typeof PairCount>;

export const AllocationView = z
  .object({
    assignmentTitle: z.string(),
    course: z.string(),
    unassigned: count.describe('Submissions without markers.'),
    markers: z.array(MarkerWorkload),
    pairs: z
      .array(PairCount)
      .describe('How often two markers already share a submission. The two ids are in alphabetical order.'),
  })
  .meta({ id: 'AllocationView' });
export type AllocationView = z.infer<typeof AllocationView>;

export const AllocationPreview = z
  .object({
    seed: count,
    hash: z.string(),
    submissions: count,
    added: z.array(z.object({ markerId: id, count })),
    pairs: z.array(PairCount),
  })
  .meta({
    id: 'AllocationPreview',
    description: 'What would be stored. Sending the seed and the hash back stores exactly this plan, or nothing.',
  });
export type AllocationPreview = z.infer<typeof AllocationPreview>;

export const MarkerSignal = Marker.extend({
  compared: count.describe('Submissions where both marks are in.'),
  partners: count,
  leaningSignal: z.enum(['strict', 'lenient', 'no_signal', 'not_enough_data']),
  leaning: z.number().nullable().describe('Points above or below the middle marker, with a 95% interval.'),
  leaningLow: z.number().nullable(),
  leaningHigh: z.number().nullable(),
  scatterSignal: z.enum(['inconsistent', 'no_signal', 'not_enough_data']),
  scatter: z.number().nullable(),
}).meta({ id: 'MarkerSignal' });
export type MarkerSignal = z.infer<typeof MarkerSignal>;

export const AnalysisView = z
  .object({
    assignmentTitle: z.string(),
    course: z.string(),
    maxTotal: z.number(),
    submissions: count.describe(
      'Submissions with both marks. While this is less than the total, the result is preliminary.',
    ),
    total: count,
    markers: z.array(MarkerSignal),
    agreement: z
      .object({ icc: z.number(), iccLow: z.number(), iccHigh: z.number(), typicalDifference: z.number() })
      .nullable(),
  })
  .meta({ id: 'AnalysisView' });
export type AnalysisView = z.infer<typeof AnalysisView>;

export const LiveEvent = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('refresh') }),
    z.object({ type: z.literal('queue') }),
    z.object({ type: z.literal('assignment'), id }),
  ])
  .meta({
    id: 'LiveEvent',
    description:
      'Names what to read again and never carries content, so the normal routes stay the only place that decides who sees a mark.',
  });
export type LiveEvent = z.infer<typeof LiveEvent>;

export const MarkerOutcome = z.enum(['open', 'waiting', 'review', 'final']).meta({
  id: 'MarkerOutcome',
  description: '"waiting" means that the marker has submitted and the other mark is not in yet.',
});
export type MarkerOutcome = z.infer<typeof MarkerOutcome>;

export const QueueItem = z
  .object({
    submissionId: id,
    reference: z.string(),
    course: z.string(),
    assignmentTitle: z.string(),
    linesMarked: count,
    linesTotal: count,
    ownTotal: z.number(),
    maxTotal: z.number(),
    outcome: MarkerOutcome,
    finalMark: z.number().nullable(),
  })
  .meta({ id: 'QueueItem' });
export type QueueItem = z.infer<typeof QueueItem>;

export const MarkLine = z
  .object({ rubricLineId: id, points: z.number().nullable(), comment: z.string() })
  .meta({ id: 'MarkLine' });
export type MarkLine = z.infer<typeof MarkLine>;

export const MarkingSheet = z
  .object({
    submissionId: id,
    reference: z.string(),
    work: z.string(),
    hasFile: z.boolean(),
    course: z.string(),
    assignmentTitle: z.string(),
    rubric: z.array(RubricLine),
    lines: z.array(MarkLine),
    version: count.describe('Goes up with every save. Send it with the next one.'),
    outcome: MarkerOutcome,
    nextSubmissionId: id.nullable(),
  })
  .meta({ id: 'MarkingSheet' });
export type MarkingSheet = z.infer<typeof MarkingSheet>;

export const HistoryKind = z
  .enum(['allocated', 'points_changed', 'mark_submitted', 'averaged', 'review_opened', 'settled', 'corrected'])
  .meta({ id: 'HistoryKind' });
export type HistoryKind = z.infer<typeof HistoryKind>;

export const HistoryEvent = z
  .object({
    // A bigint, which PostgreSQL sends as text.
    id: z.string(),
    kind: HistoryKind,
    actorName: z.string().nullable(),
    lineTitle: z.string().nullable(),
    oldPoints: z.number().nullable(),
    newPoints: z.number().nullable(),
    note: z.string().nullable(),
    createdAt: time,
  })
  .meta({ id: 'HistoryEvent' });
export type HistoryEvent = z.infer<typeof HistoryEvent>;

export const Correction = z
  .object({
    oldPoints: z.number(),
    newPoints: z.number(),
    reason: z.string(),
    correctedBy: z.string(),
    correctedAt: time,
  })
  .meta({ id: 'Correction' });
export type Correction = z.infer<typeof Correction>;

export const FinalMark = z
  .object({
    points: z.number(),
    method: FinalMethod,
    reason: z.string().nullable(),
    decidedBy: z.string().nullable(),
    decidedAt: time,
    corrections: z.array(Correction).describe('Oldest first. Both markers can read them.'),
  })
  .meta({ id: 'FinalMark' });
export type FinalMark = z.infer<typeof FinalMark>;

export const ComparisonView = z
  .object({
    submissionId: id,
    assignmentId: id,
    reference: z.string(),
    work: z.string(),
    hasFile: z.boolean(),
    course: z.string(),
    assignmentTitle: z.string(),
    tolerance: z.number(),
    lineTolerance,
    linesFarApart: z.array(id).describe('The rubric lines that differ by more than the line tolerance.'),
    maxTotal: z.number(),
    status: SubmissionStatus,
    rubric: z.array(RubricLine),
    marks: z.array(z.object({ markerName: z.string(), total: z.number(), lines: z.array(MarkLine) })),
    difference: z.number(),
    average: z.number(),
    finalMark: FinalMark.nullable(),
    history: z
      .array(HistoryEvent)
      .nullable()
      .describe('Null for a marker: draft changes of the other marker are not theirs to read.'),
    nextReviewId: id.nullable().describe('The next open review of the same assignment. Always null for a marker.'),
  })
  .meta({ id: 'ComparisonView' });
export type ComparisonView = z.infer<typeof ComparisonView>;

export const SavedDraft = z.object({ version: count }).meta({ id: 'SavedDraft' });
export type SavedDraft = z.infer<typeof SavedDraft>;

export const SubmitResult = z.object({ outcome: MarkerOutcome }).meta({ id: 'SubmitResult' });
export type SubmitResult = z.infer<typeof SubmitResult>;

export const Health = z.object({ status: z.literal('ok') }).meta({ id: 'Health' });
export type Health = z.infer<typeof Health>;

export const Problem = z
  .object({ statusCode: z.int(), message: z.union([z.string(), z.array(z.string())]) })
  .meta({ id: 'Problem', description: 'The answer of every refused request.' });
export type Problem = z.infer<typeof Problem>;

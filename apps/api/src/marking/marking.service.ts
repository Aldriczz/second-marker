import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type pg from 'pg';
import type {
  ComparisonView,
  Correction,
  CurrentUser,
  FinalMark,
  HistoryEvent,
  HistoryKind,
  MarkerOutcome,
  MarkingSheet,
  MarkLine,
  QueueItem,
  RubricLine,
  SavedDraft,
  SubmissionStatus,
  SubmitResult,
} from '../contract.ts';
import { Db, type Queryable } from '../db.ts';
import { HAS_FILE } from '../files/files.service.ts';
import { notify } from '../live/notify.ts';
import {
  canSeeBothMarks,
  compareMarks,
  isFarApart,
  isValidFinalMark,
  isValidPoints,
  type LinePair,
  needsReview,
  nextStatus,
} from '../rules.ts';
import type { CorrectionInput, LinesInput, SettlementInput } from './marking.schemas.ts';

interface OwnMark {
  id: string;
  assignment_id: string;
  created_by: string;
  status: SubmissionStatus;
  submitted: boolean;
  version: number;
}

@Injectable()
export class MarkingService {
  constructor(@Inject(Db) private readonly db: Db) {}

  async queue(markerId: string): Promise<QueueItem[]> {
    const rows = await this.db.rows<Omit<QueueItem, 'outcome'> & { status: SubmissionStatus; submitted: boolean }>(
      `select s.id as "submissionId", s.reference, a.course, a.title as "assignmentTitle", s.status,
              m.submitted_at is not null as submitted,
              count(l.points)::int as "linesMarked",
              count(r.id)::int as "linesTotal",
              coalesce(sum(l.points), 0) as "ownTotal",
              sum(r.max_points) as "maxTotal",
              f.points as "finalMark"
       from mark m
       join submission s on s.id = m.submission_id
       join assignment a on a.id = s.assignment_id
       join rubric_line r on r.assignment_id = a.id
       left join mark_line l on l.mark_id = m.id and l.rubric_line_id = r.id
       left join final_mark f on f.submission_id = s.id
       where m.marker_id = $1
       group by m.id, s.id, a.id, f.submission_id
       order by a.created_at, s.reference`,
      [markerId],
    );
    return rows.map(({ status, submitted, ...item }) => ({ ...item, outcome: outcomeFor(status, submitted) }));
  }

  async sheet(markerId: string, submissionId: string): Promise<MarkingSheet> {
    const mark = await this.findOwnMark(this.db.pool, markerId, submissionId);
    const [submission] = await this.db.rows<{
      reference: string;
      work: string;
      course: string;
      title: string;
      has_file: boolean;
    }>(
      `select s.reference, s.work, a.course, a.title, ${HAS_FILE}
       from submission s join assignment a on a.id = s.assignment_id where s.id = $1`,
      [submissionId],
    );
    const rubric = await this.rubric(this.db.pool, mark.assignment_id);
    const saved = await this.markLines(mark.id);
    const [next] = await this.db.rows<{ id: string }>(
      `select s.id from mark m join submission s on s.id = m.submission_id
       join assignment a on a.id = s.assignment_id
       where m.marker_id = $1 and m.submitted_at is null and s.id <> $2
       order by a.created_at, s.reference limit 1`,
      [markerId, submissionId],
    );
    return {
      submissionId,
      reference: submission!.reference,
      work: submission!.work,
      hasFile: submission!.has_file,
      course: submission!.course,
      assignmentTitle: submission!.title,
      rubric,
      lines: rubric.map(
        (line) =>
          saved.find((entry) => entry.rubricLineId === line.id) ?? {
            rubricLineId: line.id,
            points: null,
            comment: '',
          },
      ),
      version: mark.version,
      outcome: outcomeFor(mark.status, mark.submitted),
      nextSubmissionId: next?.id ?? null,
    };
  }

  /** The lines may be a part of the rubric. The other lines stay as they are. */
  saveDraft(markerId: string, submissionId: string, { version, lines }: LinesInput): Promise<SavedDraft> {
    return this.db.transaction(async (client) => {
      const mark = await this.lockOpenMark(client, markerId, submissionId, version);
      await this.writeLines(client, mark, markerId, submissionId, lines);
      // The other marker is not told, here or below, until both marks are in.
      await notify(client, [mark.created_by], { type: 'assignment', id: mark.assignment_id });
      return { version: version + 1 };
    });
  }

  submit(markerId: string, submissionId: string, { version, lines }: LinesInput): Promise<SubmitResult> {
    return this.db.transaction(async (client) => {
      const mark = await this.lockOpenMark(client, markerId, submissionId, version);
      const rubric = await this.writeLines(client, mark, markerId, submissionId, lines);
      if (lines.length !== rubric.length || lines.some((line) => line.points === null)) {
        throw new BadRequestException('Give points on every rubric line before you submit.');
      }
      const total = lines.reduce((sum, line) => sum + line.points!, 0);
      await client.query('update mark set submitted_at = now(), total = $2 where id = $1', [mark.id, total]);
      await addEvent(client, submissionId, markerId, 'mark_submitted', { newPoints: total });

      const status = await this.compareWhenBothAreIn(client, submissionId, mark.status);
      await notify(client, [mark.created_by], { type: 'assignment', id: mark.assignment_id });
      if (canSeeBothMarks(status)) await this.notifyMarkers(client, submissionId);
      return { outcome: outcomeFor(status, true) };
    });
  }

  /** Runs inside the transaction of the second mark, while the submission row is locked. */
  private async compareWhenBothAreIn(
    client: pg.PoolClient,
    submissionId: string,
    status: SubmissionStatus,
  ): Promise<SubmissionStatus> {
    const { rows: totals } = await client.query<{ total: number }>(
      `select total from mark where submission_id = $1 and submitted_at is not null order by position`,
      [submissionId],
    );
    const [first, second] = totals;
    if (!first || !second) return status;

    const { rows } = await client.query<{ tolerance: number; line_tolerance: number | null }>(
      `select a.tolerance, a.line_tolerance
       from assignment a join submission s on s.assignment_id = a.id where s.id = $1`,
      [submissionId],
    );
    const { tolerance, line_tolerance: lineTolerance } = rows[0]!;
    const { average, difference } = compareMarks(first.total, second.total);
    const farApart = await this.linesFarApart(client, submissionId, lineTolerance);
    if (needsReview(difference, tolerance, farApart.length)) {
      // The titles stay in the history, which is append-only, and say why the review is there.
      const note = farApart.map((line) => line.title).join(', ');
      await addEvent(client, submissionId, null, 'review_opened', { newPoints: difference, ...(note && { note }) });
      return this.moveOn(client, submissionId, status, 'marks_differ');
    }
    await client.query(
      `insert into final_mark (submission_id, points, method) values ($1, $2, 'average')`,
      [submissionId, average],
    );
    await addEvent(client, submissionId, null, 'averaged', { newPoints: average });
    return this.moveOn(client, submissionId, status, 'marks_agree');
  }

  private async linesFarApart(
    db: Queryable,
    submissionId: string,
    lineTolerance: number | null,
  ): Promise<{ id: string; title: string }[]> {
    const { rows } = await db.query<LinePair & { id: string; title: string }>(
      `select r.id, r.title, r.max_points as "maxPoints", l1.points as first, l2.points as second
       from mark m1
       join mark m2 on m2.submission_id = m1.submission_id and m2.position = 2
       join mark_line l1 on l1.mark_id = m1.id
       join mark_line l2 on l2.mark_id = m2.id and l2.rubric_line_id = l1.rubric_line_id
       join rubric_line r on r.id = l1.rubric_line_id
       where m1.submission_id = $1 and m1.position = 1 order by r.position`,
      [submissionId],
    );
    return rows.filter((line) => isFarApart(line, lineTolerance));
  }

  async comparison(user: CurrentUser, submissionId: string): Promise<ComparisonView> {
    const [submission] = await this.db.rows<{
      assignment_id: string;
      reference: string;
      work: string;
      status: SubmissionStatus;
      course: string;
      title: string;
      tolerance: number;
      line_tolerance: number | null;
      has_file: boolean;
    }>(
      `select s.assignment_id, s.reference, s.work, s.status, a.course, a.title, a.tolerance, a.line_tolerance, ${HAS_FILE}
       from submission s join assignment a on a.id = s.assignment_id
       where s.id = $1 and (
         a.created_by = $2
         or exists (select 1 from mark m where m.submission_id = s.id and m.marker_id = $2)
       )`,
      [submissionId, user.id],
    );
    if (!submission) throw new NotFoundException('Submission not found.');
    if (!canSeeBothMarks(submission.status)) {
      throw new ConflictException('The marks can be compared when both markers have submitted.');
    }

    const rubric = await this.rubric(this.db.pool, submission.assignment_id);
    const marks = await this.db.rows<{ id: string; name: string }>(
      `select m.id, u.name from mark m join app_user u on u.id = m.marker_id
       where m.submission_id = $1 order by m.position`,
      [submissionId],
    );
    const views = [];
    for (const mark of marks) {
      const lines = await this.markLines(mark.id);
      const total = lines.reduce((sum, line) => sum + (line.points ?? 0), 0);
      views.push({ markerName: mark.name, total, lines });
    }
    const { difference, average } = compareMarks(views[0]!.total, views[1]!.total);
    const farApart = await this.linesFarApart(this.db.pool, submissionId, submission.line_tolerance);
    const isCoordinator = user.role === 'coordinator';
    return {
      submissionId,
      assignmentId: submission.assignment_id,
      reference: submission.reference,
      work: submission.work,
      hasFile: submission.has_file,
      course: submission.course,
      assignmentTitle: submission.title,
      tolerance: submission.tolerance,
      lineTolerance: submission.line_tolerance,
      linesFarApart: farApart.map((line) => line.id),
      maxTotal: rubric.reduce((total, line) => total + line.maxPoints, 0),
      status: submission.status,
      rubric,
      marks: views,
      difference,
      average,
      finalMark: await this.finalMark(submissionId),
      history: isCoordinator ? await this.history(submissionId) : null,
      nextReviewId: isCoordinator ? await this.nextReview(submission.assignment_id, submission.reference) : null,
    };
  }

  settle(coordinatorId: string, submissionId: string, input: SettlementInput): Promise<void> {
    return this.db.transaction(async (client) => {
      const submission = await this.lockOwnSubmission(client, coordinatorId, submissionId);
      await this.moveOn(client, submissionId, submission.status, 'settle');
      await this.checkFinalMark(client, submission.assignment_id, input.points);
      await client.query(
        `insert into final_mark (submission_id, points, method, reason, decided_by)
         values ($1, $2, 'decision', $3, $4)`,
        [submissionId, input.points, input.reason, coordinatorId],
      );
      await addEvent(client, submissionId, coordinatorId, 'settled', {
        newPoints: input.points,
        note: input.reason,
      });
      await notify(client, [coordinatorId], { type: 'assignment', id: submission.assignment_id });
      await this.notifyMarkers(client, submissionId);
    });
  }

  /** The old mark stays in the history, and both markers can read why it changed. */
  correct(coordinatorId: string, submissionId: string, input: CorrectionInput): Promise<void> {
    return this.db.transaction(async (client) => {
      const submission = await this.lockOwnSubmission(client, coordinatorId, submissionId);
      if (!nextStatus(submission.status, 'correct')) {
        throw new ConflictException('This submission has no final mark yet.');
      }
      const { rows } = await client.query<{ points: number }>(
        'select points from final_mark where submission_id = $1',
        [submissionId],
      );
      const oldPoints = rows[0]!.points;
      if (oldPoints !== input.previousPoints) {
        throw new ConflictException(`The final mark was changed to ${oldPoints} meanwhile. Look at it first.`);
      }
      if (oldPoints === input.points) throw new BadRequestException(`The final mark is already ${oldPoints}.`);
      await this.checkFinalMark(client, submission.assignment_id, input.points);
      // Before the update, because a trigger looks for this entry.
      await addEvent(client, submissionId, coordinatorId, 'corrected', {
        oldPoints,
        newPoints: input.points,
        note: input.reason,
      });
      await client.query(
        `update final_mark set points = $2, method = 'decision', reason = $3, decided_by = $4, decided_at = now()
         where submission_id = $1`,
        [submissionId, input.points, input.reason, coordinatorId],
      );
      await notify(client, [coordinatorId], { type: 'assignment', id: submission.assignment_id });
      await this.notifyMarkers(client, submissionId);
    });
  }

  private async lockOwnSubmission(
    client: pg.PoolClient,
    coordinatorId: string,
    submissionId: string,
  ): Promise<{ status: SubmissionStatus; assignment_id: string }> {
    const { rows } = await client.query<{ status: SubmissionStatus; assignment_id: string }>(
      `select s.status, s.assignment_id from submission s join assignment a on a.id = s.assignment_id
       where s.id = $1 and a.created_by = $2 for update of s`,
      [submissionId, coordinatorId],
    );
    if (!rows[0]) throw new NotFoundException('Submission not found.');
    return rows[0];
  }

  private async checkFinalMark(client: pg.PoolClient, assignmentId: string, points: number): Promise<void> {
    const rubric = await this.rubric(client, assignmentId);
    const maxTotal = rubric.reduce((total, line) => total + line.maxPoints, 0);
    if (!isValidFinalMark(points, maxTotal)) {
      throw new BadRequestException(`The final mark must be between 0 and ${maxTotal}, in steps of 0.25.`);
    }
  }

  /** Only after both marks are in. Before that, the message itself would give the other mark away. */
  private async notifyMarkers(client: pg.PoolClient, submissionId: string): Promise<void> {
    const { rows } = await client.query<{ marker_id: string }>(
      'select marker_id from mark where submission_id = $1',
      [submissionId],
    );
    await notify(client, rows.map((row) => row.marker_id), { type: 'queue' });
  }

  private async moveOn(
    client: pg.PoolClient,
    submissionId: string,
    from: SubmissionStatus,
    event: 'marks_agree' | 'marks_differ' | 'settle',
  ): Promise<SubmissionStatus> {
    const status = nextStatus(from, event);
    if (!status) throw new ConflictException('This submission has no open review.');
    await client.query('update submission set status = $2 where id = $1', [submissionId, status]);
    return status;
  }

  /**
   * Locks the submission, not the mark. The two markers write to different mark rows, so only a
   * row they share makes the second one wait and then see what the first one stored.
   */
  private async lockOpenMark(
    client: pg.PoolClient,
    markerId: string,
    submissionId: string,
    version: number,
  ): Promise<OwnMark> {
    await client.query('select 1 from submission where id = $1 for update', [submissionId]);
    const mark = await this.findOwnMark(client, markerId, submissionId);
    if (mark.submitted) throw new ConflictException('You have already submitted this mark.');
    if (mark.version !== version) throw new ConflictException('This mark was changed in another window.');
    return mark;
  }

  private async findOwnMark(db: Queryable, markerId: string, submissionId: string): Promise<OwnMark> {
    const { rows } = await db.query<OwnMark>(
      `select m.id, s.assignment_id, a.created_by, s.status, m.submitted_at is not null as submitted, m.version
       from mark m join submission s on s.id = m.submission_id join assignment a on a.id = s.assignment_id
       where m.submission_id = $1 and m.marker_id = $2`,
      [submissionId, markerId],
    );
    if (!rows[0]) throw new NotFoundException('Submission not found.');
    return rows[0];
  }

  /** Stores the lines, and one history entry for each line whose points changed. */
  private async writeLines(
    client: pg.PoolClient,
    mark: OwnMark,
    markerId: string,
    submissionId: string,
    lines: MarkLine[],
  ): Promise<RubricLine[]> {
    const rubric = await this.rubric(client, mark.assignment_id);
    await client.query('update mark set version = version + 1 where id = $1', [mark.id]);
    const { rows: saved } = await client.query<{ rubric_line_id: string; points: number | null }>(
      'select rubric_line_id, points from mark_line where mark_id = $1',
      [mark.id],
    );
    for (const line of lines) {
      const rubricLine = rubric.find((entry) => entry.id === line.rubricLineId);
      if (!rubricLine) throw new BadRequestException('A line does not belong to this rubric.');
      if (line.points !== null && !isValidPoints(line.points, rubricLine.maxPoints)) {
        throw new BadRequestException(
          `${rubricLine.title}: give 0 to ${rubricLine.maxPoints} points, in steps of 0.5.`,
        );
      }
      await client.query(
        `insert into mark_line (mark_id, rubric_line_id, points, comment) values ($1, $2, $3, $4)
         on conflict (mark_id, rubric_line_id) do update set points = excluded.points, comment = excluded.comment`,
        [mark.id, line.rubricLineId, line.points, line.comment],
      );
      const oldPoints = saved.find((entry) => entry.rubric_line_id === line.rubricLineId)?.points ?? null;
      if (oldPoints !== line.points) {
        await addEvent(client, submissionId, markerId, 'points_changed', {
          rubricLineId: line.rubricLineId,
          oldPoints,
          newPoints: line.points,
        });
      }
    }
    return rubric;
  }

  private async rubric(db: Queryable, assignmentId: string): Promise<RubricLine[]> {
    const { rows } = await db.query<RubricLine>(
      `select id, title, guidance, max_points as "maxPoints"
       from rubric_line where assignment_id = $1 order by position`,
      [assignmentId],
    );
    return rows;
  }

  private markLines(markId: string): Promise<MarkLine[]> {
    return this.db.rows<MarkLine>(
      `select l.rubric_line_id as "rubricLineId", l.points, l.comment
       from mark_line l join rubric_line r on r.id = l.rubric_line_id
       where l.mark_id = $1 order by r.position`,
      [markId],
    );
  }

  private async finalMark(submissionId: string): Promise<FinalMark | null> {
    const [row] = await this.db.rows<Omit<FinalMark, 'corrections'>>(
      `select f.points, f.method, f.reason, u.name as "decidedBy", f.decided_at as "decidedAt"
       from final_mark f left join app_user u on u.id = f.decided_by where f.submission_id = $1`,
      [submissionId],
    );
    if (!row) return null;
    const corrections = await this.db.rows<Correction>(
      `select e.old_points as "oldPoints", e.new_points as "newPoints", e.note as reason,
              u.name as "correctedBy", e.created_at as "correctedAt"
       from mark_event e join app_user u on u.id = e.actor_id
       where e.submission_id = $1 and e.kind = 'corrected' order by e.id`,
      [submissionId],
    );
    return { ...row, corrections };
  }

  private history(submissionId: string): Promise<HistoryEvent[]> {
    return this.db.rows<HistoryEvent>(
      `select e.id, e.kind, u.name as "actorName", r.title as "lineTitle", e.old_points as "oldPoints",
              e.new_points as "newPoints", e.note, e.created_at as "createdAt"
       from mark_event e
       left join app_user u on u.id = e.actor_id
       left join rubric_line r on r.id = e.rubric_line_id
       where e.submission_id = $1 order by e.id`,
      [submissionId],
    );
  }

  /** The next open review after this one in reference order, or the first when this is the last. */
  private async nextReview(assignmentId: string, reference: string): Promise<string | null> {
    const [row] = await this.db.rows<{ id: string }>(
      `select id from submission
       where assignment_id = $1 and status = 'review' and reference <> $2
       order by reference < $2, reference limit 1`,
      [assignmentId, reference],
    );
    return row?.id ?? null;
  }
}

/** Never tells a marker that the other mark is in before their own is submitted. */
function outcomeFor(status: SubmissionStatus, submitted: boolean): MarkerOutcome {
  if (!submitted) return 'open';
  return status === 'review' || status === 'final' ? status : 'waiting';
}

async function addEvent(
  client: pg.PoolClient,
  submissionId: string,
  actorId: string | null,
  kind: HistoryKind,
  details: { rubricLineId?: string; oldPoints?: number | null; newPoints?: number | null; note?: string },
): Promise<void> {
  await client.query(
    `insert into mark_event (submission_id, actor_id, kind, rubric_line_id, old_points, new_points, note)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      submissionId,
      actorId,
      kind,
      details.rubricLineId ?? null,
      details.oldPoints ?? null,
      details.newPoints ?? null,
      details.note ?? null,
    ],
  );
}

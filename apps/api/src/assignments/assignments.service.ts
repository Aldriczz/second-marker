import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import pg from 'pg';
import type {
  AssignmentDetail,
  AssignmentSummary,
  FinalMethod,
  Marker,
  MarkState,
  Progress,
  RubricLine,
  SubmissionRow,
  SubmissionStatus,
} from '../contract.ts';
import { toCsv } from '../csv.ts';
import { Db } from '../db.ts';
import { HAS_FILE } from '../files/files.service.ts';
import { notify } from '../live/notify.ts';
import { canSeeBothMarks, compareMarks, nextStatus } from '../rules.ts';
import type { AllocationInput, AssignmentInput, PageInput, SubmissionInput } from './assignments.schemas.ts';

const UNIQUE_VIOLATION = '23505';
const PAGE_SIZE = 50;
const REVIEWS_SHOWN = 10;
const UNASSIGNED_SHOWN = 50;

interface AssignmentRecord {
  id: string;
  course: string;
  title: string;
  tolerance: number;
  lineTolerance: number | null;
}

interface MarkRecord {
  submission_id: string;
  reference: string;
  status: SubmissionStatus;
  marker_id: string | null;
  marker_name: string | null;
  submitted: boolean;
  started: boolean;
  total: number | null;
  final_points: number | null;
  method: FinalMethod | null;
  has_file: boolean;
}

@Injectable()
export class AssignmentsService {
  constructor(@Inject(Db) private readonly db: Db) {}

  markers(): Promise<Marker[]> {
    return this.db.rows<Marker>(`select id, name from app_user where role = 'marker' order by name`);
  }

  async list(coordinatorId: string): Promise<AssignmentSummary[]> {
    const rows = await this.db.rows<AssignmentRecord & Progress>(
      `select a.id, a.course, a.title, a.tolerance, a.line_tolerance as "lineTolerance",
              count(s.id) filter (where s.status = 'unassigned')::int as unassigned,
              count(s.id) filter (where s.status = 'marking')::int as marking,
              count(s.id) filter (where s.status = 'review')::int as review,
              count(s.id) filter (where s.status = 'final')::int as final
       from assignment a left join submission s on s.assignment_id = a.id
       where a.created_by = $1
       group by a.id order by a.created_at desc`,
      [coordinatorId],
    );
    return rows.map(({ unassigned, marking, review, final, ...assignment }) => ({
      ...assignment,
      progress: { unassigned, marking, review, final },
    }));
  }

  create(coordinatorId: string, input: AssignmentInput): Promise<{ id: string }> {
    return this.db.transaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `insert into assignment (created_by, course, title, tolerance, line_tolerance)
         values ($1, $2, $3, $4, $5) returning id`,
        [coordinatorId, input.course, input.title, input.tolerance, input.lineTolerance],
      );
      const id = rows[0]!.id;
      for (const [position, line] of input.rubric.entries()) {
        await client.query(
          `insert into rubric_line (assignment_id, position, title, guidance, max_points)
           values ($1, $2, $3, $4, $5)`,
          [id, position, line.title, line.guidance, line.maxPoints],
        );
      }
      return { id };
    });
  }

  /** The counts are for the whole assignment. The lists are parts of it, because it can be large. */
  async detail(coordinatorId: string, assignmentId: string, query: PageInput): Promise<AssignmentDetail> {
    const assignment = await this.findOwn(coordinatorId, assignmentId);
    const rubric = await this.db.rows<RubricLine>(
      `select id, title, guidance, max_points as "maxPoints"
       from rubric_line where assignment_id = $1 order by position`,
      [assignmentId],
    );
    const progress = await this.progress(assignmentId);
    // A % or _ in the search is a letter to look for, not a pattern.
    const pattern = `%${query.search.replace(/[\\%_]/g, '\\$&')}%`;
    const filter = [assignmentId, query.status ?? null, pattern];
    const where = `assignment_id = $1 and ($2::text is null or status = $2) and reference ilike $3`;
    const [count] = await this.db.rows<{ matching: number }>(
      `select count(*)::int as matching from submission where ${where}`,
      filter,
    );
    const pages = Math.max(1, Math.ceil(count!.matching / PAGE_SIZE));
    const page = Math.min(query.page, pages);
    const shown = await this.db.rows<{ id: string }>(
      `select id from submission where ${where} order by reference limit ${PAGE_SIZE} offset $4`,
      [...filter, (page - 1) * PAGE_SIZE],
    );
    const reviews = await this.db.rows<{ id: string }>(
      `select s.id from submission s
       join mark first on first.submission_id = s.id and first.position = 1
       join mark second on second.submission_id = s.id and second.position = 2
       where s.assignment_id = $1 and s.status = 'review'
       order by abs(first.total - second.total) desc, s.reference limit ${REVIEWS_SHOWN}`,
      [assignmentId],
    );
    return {
      ...assignment,
      rubric,
      maxTotal: rubric.reduce((total, line) => total + line.maxPoints, 0),
      progress,
      reviews: await this.submissionRows(reviews),
      unassigned: await this.db.rows(
        `select id, reference from submission where assignment_id = $1 and status = 'unassigned'
         order by reference limit ${UNASSIGNED_SHOWN}`,
        [assignmentId],
      ),
      submissions: await this.submissionRows(shown),
      matching: count!.matching,
      page,
      pages,
    };
  }

  async addSubmission(
    coordinatorId: string,
    assignmentId: string,
    input: SubmissionInput,
  ): Promise<{ id: string }> {
    await this.findOwn(coordinatorId, assignmentId);
    try {
      const [row] = await this.db.rows<{ id: string }>(
        'insert into submission (assignment_id, reference, work) values ($1, $2, $3) returning id',
        [assignmentId, input.reference, input.work],
      );
      await notify(this.db.pool, [coordinatorId], { type: 'assignment', id: assignmentId });
      return row!;
    } catch (error) {
      if (error instanceof pg.DatabaseError && error.code === UNIQUE_VIOLATION) {
        throw new ConflictException(`${input.reference} is already in this assignment.`);
      }
      throw error;
    }
  }

  async allocate(coordinatorId: string, assignmentId: string, input: AllocationInput): Promise<void> {
    await this.findOwn(coordinatorId, assignmentId);
    await this.db.transaction(async (client) => {
      const markers = await client.query(
        `select id from app_user where id = any($1) and role = 'marker'`,
        [input.markerIds],
      );
      if (markers.rowCount !== 2) throw new BadRequestException('Choose two people who are markers.');

      // Always locked in the same order, so two allocations cannot wait for each other.
      const submissions = await client.query<{ id: string; status: SubmissionStatus }>(
        `select id, status from submission
         where id = any($1) and assignment_id = $2 order by id for update`,
        [input.submissionIds, assignmentId],
      );
      if (submissions.rowCount !== input.submissionIds.length) {
        throw new NotFoundException('A submission was not found in this assignment.');
      }
      for (const submission of submissions.rows) {
        const status = nextStatus(submission.status, 'allocate');
        if (!status) throw new ConflictException('A submission already has its markers.');
        await client.query('update submission set status = $2 where id = $1', [submission.id, status]);
        for (const [index, markerId] of input.markerIds.entries()) {
          await client.query(
            'insert into mark (submission_id, marker_id, position) values ($1, $2, $3)',
            [submission.id, markerId, index + 1],
          );
        }
        await client.query(
          `insert into mark_event (submission_id, actor_id, kind) values ($1, $2, 'allocated')`,
          [submission.id, coordinatorId],
        );
      }
      await notify(client, input.markerIds, { type: 'queue' });
      await notify(client, [coordinatorId], { type: 'assignment', id: assignmentId });
    });
  }

  async finalMarksCsv(coordinatorId: string, assignmentId: string): Promise<string> {
    await this.findOwn(coordinatorId, assignmentId);
    const rows = await this.db.rows<{
      reference: string;
      first_name: string;
      first_total: number;
      second_name: string;
      second_total: number;
      points: number;
      method: FinalMethod;
      reason: string | null;
    }>(
      `select s.reference, u1.name as first_name, m1.total as first_total,
              u2.name as second_name, m2.total as second_total, f.points, f.method, f.reason
       from submission s
       join final_mark f on f.submission_id = s.id
       join mark m1 on m1.submission_id = s.id and m1.position = 1
       join mark m2 on m2.submission_id = s.id and m2.position = 2
       join app_user u1 on u1.id = m1.marker_id
       join app_user u2 on u2.id = m2.marker_id
       where s.assignment_id = $1 order by s.reference`,
      [assignmentId],
    );
    return toCsv([
      ['reference', 'marker 1', 'mark 1', 'marker 2', 'mark 2', 'difference', 'final mark', 'method', 'reason'],
      ...rows.map((row) => [
        row.reference,
        row.first_name,
        row.first_total,
        row.second_name,
        row.second_total,
        Math.abs(row.first_total - row.second_total),
        row.points,
        row.method,
        row.reason ?? '',
      ]),
    ]);
  }

  /** An assignment of someone else answers 404, so an id does not tell whether it exists. */
  async findOwn(coordinatorId: string, assignmentId: string): Promise<AssignmentRecord> {
    const [assignment] = await this.db.rows<AssignmentRecord>(
      'select id, course, title, tolerance, line_tolerance as "lineTolerance" from assignment where id = $1 and created_by = $2',
      [assignmentId, coordinatorId],
    );
    if (!assignment) throw new NotFoundException('Assignment not found.');
    return assignment;
  }

  private async progress(assignmentId: string): Promise<Progress> {
    const rows = await this.db.rows<{ status: SubmissionStatus; count: number }>(
      'select status, count(*)::int as count from submission where assignment_id = $1 group by status',
      [assignmentId],
    );
    const progress: Progress = { unassigned: 0, marking: 0, review: 0, final: 0 };
    for (const { status, count } of rows) progress[status] = count;
    return progress;
  }

  /** The submissions with their marks, in the order in which they were asked for. */
  private async submissionRows(chosen: { id: string }[]): Promise<SubmissionRow[]> {
    const ids = chosen.map((row) => row.id);
    const records = await this.db.rows<MarkRecord>(
      `select s.id as submission_id, s.reference, s.status,
              m.marker_id, u.name as marker_name,
              m.submitted_at is not null as submitted, m.total,
              exists (select 1 from mark_line l where l.mark_id = m.id and l.points is not null) as started,
              f.points as final_points, f.method,
              ${HAS_FILE}
       from submission s
       left join mark m on m.submission_id = s.id
       left join app_user u on u.id = m.marker_id
       left join final_mark f on f.submission_id = s.id
       where s.id = any($1) order by m.position`,
      [ids],
    );
    const bySubmission = Map.groupBy(records, (record) => record.submission_id);
    return ids.map((id) => toSubmissionRow(bySubmission.get(id)!));
  }
}

function toSubmissionRow(records: MarkRecord[]): SubmissionRow {
  const [first, second] = records as [MarkRecord, MarkRecord | undefined];
  const visible = canSeeBothMarks(first.status);
  // A submission without markers has one record, with no marker in it.
  const marks = records.filter((record) => record.marker_id !== null);
  return {
    id: first.submission_id,
    reference: first.reference,
    status: first.status,
    marks: marks.map((mark) => ({
      markerName: mark.marker_name!,
      state: markState(mark),
      total: visible ? mark.total : null,
    })),
    difference: visible ? compareMarks(first.total!, second!.total!).difference : null,
    finalMark: first.final_points,
    method: first.method,
    hasFile: first.has_file,
  };
}

function markState(mark: MarkRecord): MarkState {
  if (mark.submitted) return 'submitted';
  return mark.started ? 'started' : 'not_started';
}

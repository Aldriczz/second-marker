import { Inject, Injectable, Logger, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { AssignmentsService } from '../assignments/assignments.service.ts';
import type { AnalysisView } from '../contract.ts';
import { Db } from '../db.ts';
import { Redis } from '../redis.ts';
import { analyses } from '../telemetry/metrics.ts';
import { inChildSpan, traceHeaders } from '../telemetry/tracing.ts';
import { canSeeBothMarks, SUBMISSION_STATUSES } from '../rules.ts';

const TIMEOUT = 10_000;
// The same number as in service.py.
const MAX_SUBMISSIONS = 20_000;
// Raise it when method.py gives other answers than before.
const METHOD_VERSION = 1;
const KEEP_SECONDS = 24 * 60 * 60;

// Another program wrote this, so it is checked like any other input.
const answerSchema = z.object({
  submissions: z.number(),
  markers: z.array(
    z.object({
      id: z.string(),
      compared: z.number(),
      partners: z.number(),
      leaningSignal: z.enum(['strict', 'lenient', 'no_signal', 'not_enough_data']),
      leaning: z.number().nullable(),
      leaningLow: z.number().nullable(),
      leaningHigh: z.number().nullable(),
      scatterSignal: z.enum(['inconsistent', 'no_signal', 'not_enough_data']),
      scatter: z.number().nullable(),
    }),
  ),
  agreement: z
    .object({ icc: z.number(), iccLow: z.number(), iccHigh: z.number(), typicalDifference: z.number() })
    .nullable(),
});

const VISIBLE = SUBMISSION_STATUSES.filter(canSeeBothMarks);

/**
 * A submitted mark never changes and a submission never goes away, so the number of submissions with both
 * marks says which data an answer was made from. An old answer has another key, and nothing has to be deleted.
 */
const keyOf = (assignmentId: string, done: number) =>
  `second-marker:analysis:v${METHOD_VERSION}:${assignmentId}:${done}`;

type Answer = z.infer<typeof answerSchema>;

/** Asks the Python service who is stricter and who is less consistent. */
@Injectable()
export class AnalysisService {
  private readonly logger = new Logger(AnalysisService.name);

  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(AssignmentsService) private readonly assignments: AssignmentsService,
    @Inject(Redis) private readonly redis: Redis,
  ) {}

  async view(coordinatorId: string, assignmentId: string): Promise<AnalysisView> {
    const assignment = await this.assignments.findOwn(coordinatorId, assignmentId);
    const [facts] = await this.db.rows<{ max: number; total: number; done: number }>(
      `select (select sum(max_points) from rubric_line where assignment_id = $1) as max,
              count(*)::int as total, (count(*) filter (where status = any($2)))::int as done
       from submission where assignment_id = $1`,
      [assignmentId, VISIBLE],
    );
    const kept = await this.kept(assignmentId, facts!.done);
    analyses.inc({ source: kept ? 'redis' : 'calculated' });
    const { markers, ...answer } = kept ?? (await this.calculate(assignmentId, facts!.max));
    // Neither the service nor Redis has a name. The names are added here.
    const people = await this.db.rows<{ id: string; name: string }>(
      'select id, name from app_user where id = any($1) order by name',
      [markers.map((marker) => marker.id)],
    );
    return {
      ...answer,
      assignmentTitle: assignment.title,
      course: assignment.course,
      maxTotal: facts!.max,
      total: facts!.total,
      markers: people.map((person) => ({ ...markers.find((marker) => marker.id === person.id)!, ...person })),
    };
  }

  private async calculate(assignmentId: string, maxTotal: number): Promise<Answer> {
    // A mark that is still hidden is not sent. It would show in the result.
    const rows = await this.db.rows<{ first: string; first_total: number; second: string; second_total: number }>(
      `select m1.marker_id as first, m1.total as first_total, m2.marker_id as second, m2.total as second_total
       from submission s
       join mark m1 on m1.submission_id = s.id and m1.position = 1
       join mark m2 on m2.submission_id = s.id and m2.position = 2
       where s.assignment_id = $1 and s.status = any($2) limit $3`,
      [assignmentId, VISIBLE, MAX_SUBMISSIONS + 1],
    );
    if (rows.length > MAX_SUBMISSIONS) {
      throw new UnprocessableEntityException('The analysis can compare at most 20,000 submissions of one assignment.');
    }
    const answer = await this.ask({
      maxTotal,
      submissions: rows.map((row) => ({
        first: { marker: row.first, points: row.first_total },
        second: { marker: row.second, points: row.second_total },
      })),
    });
    await this.redis.attempt((client) =>
      client.set(keyOf(assignmentId, rows.length), JSON.stringify(answer), {
        expiration: { type: 'EX', value: KEEP_SECONDS },
      }),
    );
    return answer;
  }

  /** The caller has checked that the assignment belongs to the person who asks. */
  private async kept(assignmentId: string, done: number): Promise<Answer | undefined> {
    return this.redis.attempt(async (client) => {
      const text = await client.get(keyOf(assignmentId, done));
      return text === null ? undefined : answerSchema.parse(JSON.parse(text));
    });
  }

  private async ask(body: object): Promise<Answer> {
    try {
      return await inChildSpan('analysis service', {}, async () => {
        const response = await fetch(`${process.env.ANALYSIS_URL ?? 'http://127.0.0.1:3102'}/analyse`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...traceHeaders() },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT),
        });
        if (!response.ok) throw new Error(`The analysis service answered ${response.status}`);
        return answerSchema.parse(await response.json());
      });
    } catch (error) {
      this.logger.error(error);
      throw new ServiceUnavailableException('The analysis service does not answer. Everything else still works.');
    }
  }
}

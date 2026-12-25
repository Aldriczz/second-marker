import { createHash, randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { idSchema } from '../assignments/assignments.schemas.ts';
import { AssignmentsService } from '../assignments/assignments.service.ts';
import type { AllocationPreview, AllocationView, MarkerWorkload, PairCount } from '../contract.ts';
import { Db, type Queryable } from '../db.ts';
import { notify } from '../live/notify.ts';
import { pairKey, planAllocation } from './plan.ts';

const MAX_SEED = 2 ** 31;

const markerIdsSchema = z
  .array(idSchema)
  .min(2, 'needs at least two people')
  .max(60)
  .refine((ids) => new Set(ids).size === ids.length, 'has the same person twice');

export const previewSchema = z.object({ markerIds: markerIdsSchema });
export const confirmSchema = previewSchema.extend({
  seed: z.int().min(0).max(MAX_SEED),
  hash: z.hash('sha256'),
});

/** Two plans have the same hash only when each submission gets the same two people in the same order. */
function hashPlan(submissions: { id: string }[], plan: [string, string][]): string {
  return createHash('sha256').update(JSON.stringify([submissions.map((row) => row.id), plan])).digest('hex');
}

@Injectable()
export class AllocationService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(AssignmentsService) private readonly assignments: AssignmentsService,
  ) {}

  async view(coordinatorId: string, assignmentId: string): Promise<AllocationView> {
    const assignment = await this.assignments.findOwn(coordinatorId, assignmentId);
    const [row] = await this.db.rows<{ count: number }>(
      `select count(*)::int as count from submission where assignment_id = $1 and status = 'unassigned'`,
      [assignmentId],
    );
    const markers = await this.db.rows<MarkerWorkload>(
      `select u.id, u.name, count(s.id)::int as assigned,
              count(s.id) filter (where m.submitted_at is not null)::int as submitted
       from app_user u
       left join mark m on m.marker_id = u.id
       left join submission s on s.id = m.submission_id and s.assignment_id = $1
       where u.role = 'marker' group by u.id order by u.name`,
      [assignmentId],
    );
    return {
      assignmentTitle: assignment.title,
      course: assignment.course,
      unassigned: row!.count,
      markers,
      pairs: await this.pairs(this.db.pool, assignmentId),
    };
  }

  /** Makes a plan and stores nothing. The seed lets confirm() make the same plan again. */
  async preview(
    coordinatorId: string,
    assignmentId: string,
    markerIds: string[],
    seed = randomInt(MAX_SEED),
  ): Promise<AllocationPreview> {
    await this.assignments.findOwn(coordinatorId, assignmentId);
    await this.checkMarkers(this.db.pool, markerIds);
    const submissions = await this.db.rows<{ id: string }>(
      `select id from submission where assignment_id = $1 and status = 'unassigned' order by id`,
      [assignmentId],
    );
    if (submissions.length === 0) throw new ConflictException('Every submission already has its markers.');
    const pairs = await this.pairs(this.db.pool, assignmentId);
    const plan = await planAllocation(submissions.length, markerIds, pairs, seed);

    const added = new Map(markerIds.map((id) => [id, 0]));
    const met = new Map(pairs.map((pair) => [pairKey(pair.first, pair.second), { ...pair }]));
    for (const [first, second] of plan) {
      added.set(first, added.get(first)! + 1);
      added.set(second, added.get(second)! + 1);
      const key = pairKey(first, second);
      const [low, high] = [first, second].sort() as [string, string];
      const pair = met.get(key) ?? { first: low, second: high, count: 0 };
      met.set(key, { ...pair, count: pair.count + 1 });
    }
    return {
      seed,
      hash: hashPlan(submissions, plan),
      submissions: submissions.length,
      added: [...added].map(([markerId, count]) => ({ markerId, count })),
      pairs: [...met.values()],
    };
  }

  async confirm(coordinatorId: string, assignmentId: string, input: z.infer<typeof confirmSchema>): Promise<void> {
    await this.assignments.findOwn(coordinatorId, assignmentId);
    await this.db.transaction(async (client) => {
      await this.checkMarkers(client, input.markerIds);
      // Locked in the order of the id, like the allocation by hand, so the two never wait in a circle.
      const { rows: submissions } = await client.query<{ id: string }>(
        `select id from submission where assignment_id = $1 and status = 'unassigned' order by id for update`,
        [assignmentId],
      );
      const pairs = await this.pairs(client, assignmentId);
      const plan = await planAllocation(submissions.length, input.markerIds, pairs, input.seed);
      // Any other allocation or import since the preview gives another plan than the one that was shown.
      if (hashPlan(submissions, plan) !== input.hash) {
        throw new ConflictException('The submissions have changed since this plan was made. Make a new plan.');
      }

      const ids = submissions.map((row) => row.id);
      await client.query(
        `insert into mark (submission_id, marker_id, position)
         select row.submission_id, marker.id, marker.position
         from unnest($1::uuid[], $2::uuid[], $3::uuid[]) as row (submission_id, first_id, second_id)
         cross join lateral (values (first_id, 1), (second_id, 2)) as marker (id, position)`,
        [ids, plan.map(([first]) => first), plan.map(([, second]) => second)],
      );
      await client.query(`update submission set status = 'marking' where id = any($1)`, [ids]);
      await client.query(
        `insert into mark_event (submission_id, actor_id, kind) select id, $2, 'allocated' from unnest($1::uuid[]) id`,
        [ids, coordinatorId],
      );
      await notify(client, input.markerIds, { type: 'queue' });
      await notify(client, [coordinatorId], { type: 'assignment', id: assignmentId });
    });
  }

  private async checkMarkers(db: Queryable, markerIds: string[]): Promise<void> {
    const { rowCount } = await db.query(`select 1 from app_user where id = any($1) and role = 'marker'`, [markerIds]);
    if (rowCount !== markerIds.length) throw new BadRequestException('Choose people who are markers.');
  }

  private async pairs(db: Queryable, assignmentId: string): Promise<PairCount[]> {
    const { rows } = await db.query<PairCount>(
      `select least(a.marker_id, b.marker_id) as first, greatest(a.marker_id, b.marker_id) as second,
              count(*)::int as count
       from submission s
       join mark a on a.submission_id = s.id and a.position = 1
       join mark b on b.submission_id = s.id and b.position = 2
       where s.assignment_id = $1 group by 1, 2 order by 1, 2`,
      [assignmentId],
    );
    return rows;
  }
}

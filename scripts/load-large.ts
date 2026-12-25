// Fills an empty database with one large assignment, straight through SQL. The demo data goes through
// the services instead. Here only the amount matters, and 5,000 submissions one by one take too long.
import { randomBytes, createHash } from 'node:crypto';
import pg from 'pg';

export interface LargeData {
  assignmentId: string;
  coordinatorCookie: string;
  markerCookie: string;
  /** Submissions that the measured marker can open. */
  openForMarker: string;
  finalSubmission: string;
}

const COOKIE = 'second_marker_session';

async function session(client: pg.Client, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await client.query(
    `insert into session (token_hash, user_id, expires_at) values ($1, $2, now() + interval '2 hours')`,
    [createHash('sha256').update(token).digest('hex'), userId],
  );
  return `${COOKIE}=${token}`;
}

export async function loadLarge(submissions = 5000, markers = 20): Promise<LargeData> {
  const client = new pg.Client();
  await client.connect();
  try {
    const one = async (sql: string, params: unknown[] = []) =>
      (await client.query<{ id: string }>(sql, params)).rows[0]!.id;
    await client.query('select setseed(0.5)');
    const coordinator = await one(
      `insert into app_user (email, name, role, password_hash)
       values ('load@example.com', 'Load Coordinator', 'coordinator', 'none') returning id`,
    );
    await client.query(
      `insert into app_user (email, name, role, password_hash)
       select 'load-' || n || '@example.com', 'Marker ' || lpad(n::text, 2, '0'), 'marker', 'none'
       from generate_series(1, $1::int) n`,
      [markers],
    );
    const assignmentId = await one(
      `insert into assignment (created_by, course, title, tolerance)
       values ($1, 'Load', 'Large assignment', 8) returning id`,
      [coordinator],
    );
    await client.query(
      `insert into rubric_line (assignment_id, position, title, max_points)
       select $1, n, 'Line ' || n, 20 from generate_series(0, 4) n`,
      [assignmentId],
    );
    // 70% final, 6% in review, 18% being marked, 6% without markers.
    await client.query(
      `insert into submission (assignment_id, reference, work, status)
       select $1, 'L-' || lpad(n::text, 5, '0'), repeat('An invented answer about tables and keys. ', 48),
              case when n % 50 < 35 then 'final' when n % 50 < 38 then 'review'
                   when n % 50 < 47 then 'marking' else 'unassigned' end
       from generate_series(1, $2::int) n`,
      [assignmentId, submissions],
    );
    await client.query(
      `with numbered as (
         select id, row_number() over (order by name) - 1 as n from app_user where email like 'load-%'
       ), sub as (
         select id, status, row_number() over (order by reference) as n from submission where assignment_id = $1
       )
       insert into mark (submission_id, marker_id, position)
       select sub.id, numbered.id, p.position
       from sub cross join (values (1), (2)) p(position)
       join numbered on numbered.n = case p.position when 1 then sub.n % $2::int
                        else (sub.n + 1 + (sub.n / $2::int) % ($2::int - 1)) % $2::int end
       where sub.status <> 'unassigned'`,
      [assignmentId, markers],
    );
    // Where one mark is still missing, half of the first markers are done.
    await client.query(
      `insert into mark_line (mark_id, rubric_line_id, points, comment)
       select m.id, r.id,
              case s.status when 'review' then case m.position when 1 then 17 else 13 end
                            else 14 + floor(random() * 3) / 2 end,
              'An invented comment.'
       from mark m join submission s on s.id = m.submission_id
       join rubric_line r on r.assignment_id = s.assignment_id
       where s.status in ('final', 'review') or (m.position = 1 and right(s.reference, 5)::int % 2 = 0)`,
    );
    await client.query(
      `update mark m set submitted_at = now(), total = line.total
       from (select mark_id, sum(points) as total from mark_line group by mark_id) line
       where line.mark_id = m.id`,
    );
    await client.query(
      `insert into final_mark (submission_id, points, method)
       select s.id, sum(l.points) / 2, 'average'
       from submission s join mark m on m.submission_id = s.id join mark_line l on l.mark_id = m.id
       where s.status = 'final' group by s.id`,
    );
    await client.query('analyze');
    const open = (
      await client.query<{ id: string; marker_id: string }>(
        `select s.id, m.marker_id from mark m join submission s on s.id = m.submission_id
         where s.status = 'marking' and m.submitted_at is null order by s.reference limit 1`,
      )
    ).rows[0]!;
    return {
      assignmentId,
      coordinatorCookie: await session(client, coordinator),
      markerCookie: await session(client, open.marker_id),
      openForMarker: open.id,
      finalSubmission: await one(`select id from submission where status = 'final' order by reference limit 1`),
    };
  } finally {
    await client.end();
  }
}

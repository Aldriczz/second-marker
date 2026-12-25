import { runner } from 'node-pg-migrate';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ownerConfig } from './helpers.ts';

// Its own database, because the other tests need the finished schema.
const server = new pg.Client(ownerConfig());
const client = new pg.Client({ ...ownerConfig(), database: 'migration_test' });

beforeAll(async () => {
  await server.connect();
  await server.query('create database migration_test');
  await client.connect();
});
afterAll(async () => {
  await client.end();
  await server.query('drop database migration_test');
  await server.end();
});

const up = (count: number) =>
  runner({
    dbClient: client,
    dir: `${import.meta.dirname}/../migrations`,
    migrationsTable: 'migration',
    direction: 'up',
    count,
    log: () => {},
  });

it('0002 gives every mark that is already submitted its total, and leaves drafts alone', async () => {
  await up(1);
  await client.query(`
    insert into app_user (id, email, name, role, password_hash) values
      ('00000000-0000-0000-0000-00000000000a', 'a@example.com', 'A', 'marker', ''),
      ('00000000-0000-0000-0000-00000000000b', 'b@example.com', 'B', 'marker', '');
    insert into assignment (id, created_by, course, title, tolerance)
      values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'C', 'T', 5);
    insert into rubric_line (id, assignment_id, position, title, max_points) values
      ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', 1, 'One', 60),
      ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000001', 2, 'Two', 40);
    insert into submission (id, assignment_id, reference, work, status)
      values ('00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000001', 'S-1', 'x', 'marking');
    insert into mark (id, submission_id, marker_id, position, submitted_at) values
      ('00000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-00000000000a', 1, now()),
      ('00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-00000000000b', 2, null);
    insert into mark_line (mark_id, rubric_line_id, points) values
      ('00000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000011', 40.5),
      ('00000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000012', 31),
      ('00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-000000000011', 12);
  `);
  await up(1);
  const { rows } = await client.query('select position, total::float8 as total from mark order by position');
  expect(rows).toEqual([
    { position: 1, total: 71.5 },
    { position: 2, total: null },
  ]);
});

it('0003 to 0006 keep accounts, marks and history, and end the imports that cannot go on', async () => {
  await client.query(`
    insert into submission (id, assignment_id, reference, work, status)
      values ('00000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000001', 'S-2', 'x', 'final');
    insert into final_mark (submission_id, points, method) values ('00000000-0000-0000-0000-000000000022', 60, 'average');
    insert into mark_event (submission_id, kind, new_points) values ('00000000-0000-0000-0000-000000000022', 'averaged', 60);
    insert into login_attempt (email, ip) values ('a@example.com', '127.0.0.1');
    insert into import (assignment_id, created_by, file_name, status, total_rows)
      select '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', status || '.csv', status, 10
      from unnest(array['uploading', 'queued', 'running', 'finished', 'failed']) status;
    insert into import_chunk (import_id, position, data) select id, 1, 'x' from import;
  `);
  await up(4);
  const read = async (sql: string) => (await client.query(sql)).rows;
  expect(await read('select email, password_hash from app_user order by email')).toEqual([
    { email: 'a@example.com', password_hash: '' },
    { email: 'b@example.com', password_hash: '' },
  ]);
  expect(await read('select position, total::float8 as total, version from mark order by position')).toEqual([
    { position: 1, total: 71.5, version: 0 },
    { position: 2, total: null, version: 0 },
  ]);
  // The markers of this assignment worked under the rule about the total only.
  expect(await read('select tolerance::float8 as tolerance, line_tolerance from assignment')).toEqual([
    { tolerance: 5, line_tolerance: null },
  ]);
  expect(await read(`select file_name, status, message is null as "noMessage", file_id from import order by file_name`)).toEqual([
    { file_name: 'failed.csv', status: 'failed', noMessage: true, file_id: null },
    { file_name: 'finished.csv', status: 'finished', noMessage: true, file_id: null },
    { file_name: 'queued.csv', status: 'failed', noMessage: false, file_id: null },
    { file_name: 'running.csv', status: 'failed', noMessage: false, file_id: null },
  ]);

  const correct = `update final_mark set points = 61 where submission_id = '00000000-0000-0000-0000-000000000022'`;
  await expect(client.query(correct)).rejects.toThrow('without a correction');
  await client.query(`
    begin;
    insert into mark_event (submission_id, kind, old_points, new_points)
      values ('00000000-0000-0000-0000-000000000022', 'corrected', 60, 61);
    ${correct};
    commit`);
  expect(await read('select points::float8 as points from final_mark')).toEqual([{ points: 61 }]);
  expect(await read('select kind from mark_event order by id')).toEqual([{ kind: 'averaged' }, { kind: 'corrected' }]);
});

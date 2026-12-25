import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Db } from '../src/db.ts';

// The tests sign in as the user that the API has in production.
let db: Db;
beforeAll(() => {
  db = new Db();
});
afterAll(() => db.pool.end());

describe('the database user of the API', () => {
  it.each([
    'alter table mark_event disable trigger mark_event_append_only',
    'drop trigger mark_event_append_only on mark_event',
    'truncate mark_event',
    'update mark_event set new_points = 100',
    'delete from mark_event',
    'delete from mark',
    'delete from final_mark',
    'update final_mark set submission_id = submission_id',
    'update mark set marker_id = marker_id',
    `update submission set work = 'changed'`,
    `update app_user set role = 'coordinator'`,
    'delete from app_user',
    'drop table submission',
    'create table public.mine (id int)',
    'set role postgres',
    `copy app_user to program 'cat'`,
  ])('may not: %s', async (statement) => {
    await expect(db.rows(statement)).rejects.toThrow(/permission denied|must be owner|not permitted/);
  });

  it('has no role with more rights', async () => {
    const [me] = await db.rows(
      `select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls,
              (select count(*)::int from pg_auth_members where member = r.oid) as memberships
       from pg_roles r where rolname = current_user`,
    );
    expect(me).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolbypassrls: false, memberships: 0 });
  });
});

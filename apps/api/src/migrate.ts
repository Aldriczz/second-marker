import { runner } from 'node-pg-migrate';
import pg from 'pg';
import { prepareQueue } from './queue.ts';

/** The user that the API and the worker sign in with. The migrations make it and give it its rights. */
export const APP_USER = 'second_marker_app';

export async function migrate(): Promise<void> {
  const client = new pg.Client();
  await client.connect();
  try {
    await runner({
      dbClient: client,
      dir: `${import.meta.dirname}/../migrations`,
      migrationsTable: 'migration',
      direction: 'up',
      singleTransaction: true,
    });
    await prepareQueue();
    // The queue makes its own tables, so their rights cannot be in our migrations.
    await client.query(`
      grant usage on schema pgboss to ${APP_USER};
      grant select, insert, update, delete on all tables in schema pgboss to ${APP_USER};
      grant usage, select on all sequences in schema pgboss to ${APP_USER};
      grant execute on all functions in schema pgboss to ${APP_USER}`);
    const password = process.env.APP_DB_PASSWORD;
    if (password) {
      // Not a query parameter, because this kind of statement does not take one.
      await client.query(`alter role ${APP_USER} login password ${pg.escapeLiteral(password)}`);
    } else {
      console.warn(`APP_DB_PASSWORD is not set, so nobody can sign in as ${APP_USER}.`);
    }
  } finally {
    await client.end();
  }
}

if (import.meta.main) await migrate();

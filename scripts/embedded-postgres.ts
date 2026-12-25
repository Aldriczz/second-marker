import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { asyncExitHook } from 'exit-hook';

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });
}

/** Starts a real PostgreSQL server with an empty database, and points the PG* variables at it. */
export async function startEmbeddedPostgres(): Promise<{ stop: () => Promise<void> }> {
  const directory = await mkdtemp(join(tmpdir(), 'second-marker-db-'));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: directory,
    port,
    user: 'postgres',
    password: 'local-only',
    // The files are deleted below instead, because Windows needs a few tries.
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
    onLog: () => {},
  });
  const stop = async () => {
    await server.stop();
    await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  };
  // Runs after Ctrl+C. Without it every stopped demo would leave its database on the disk.
  asyncExitHook(stop, { wait: 10_000 });

  await server.initialise();
  await server.start();
  await server.createDatabase('second_marker');
  Object.assign(process.env, {
    PGHOST: '127.0.0.1',
    PGPORT: String(port),
    PGUSER: 'postgres',
    PGPASSWORD: 'local-only',
    PGDATABASE: 'second_marker',
    // For migrate.ts, which gives this password to the user of the apps.
    APP_DB_PASSWORD: 'local-app',
  });
  return { stop };
}

/** Signs in as the user of the apps from now on. Call it after the migrations. */
export function useAppUser(): void {
  Object.assign(process.env, {
    OWNER_USER: process.env.PGUSER,
    OWNER_PASSWORD: process.env.PGPASSWORD,
    PGUSER: 'second_marker_app',
    PGPASSWORD: process.env.APP_DB_PASSWORD,
  });
}

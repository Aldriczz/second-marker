import { freePort, startEmbeddedPostgres, useAppUser } from '../../../scripts/embedded-postgres.ts';
import { startStorage } from '../../../scripts/storage.ts';
import { migrate } from '../src/migrate.ts';

export default async function setup() {
  const database = await startEmbeddedPostgres();
  await migrate();
  // The tests run with the rights that the API has in production. "owner" in helpers.ts has more.
  useAppUser();
  const storage = await startStorage(String(await freePort()));
  return async () => {
    storage.kill();
    await database.stop();
  };
}

import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { inChildSpan } from './telemetry/tracing.ts';

// The driver returns numeric as text, because a numeric can hold more digits than a JavaScript
// number. Every numeric here is a multiple of 0.25 below 10,000, which a number holds exactly.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);

/** Times stay text, as they are in the answers of the API. Only our connections: pg-boss expects dates. */
const types = new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (value) => new Date(value).toISOString());

export type Queryable = Pick<pg.Pool, 'query'>;

@Injectable()
export class Db implements OnApplicationShutdown {
  // The driver reads PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE and PGSSLMODE by itself.
  readonly pool = new pg.Pool({ max: 10, types });

  private readonly logger = new Logger(Db.name);

  constructor() {
    // An idle connection that breaks must not end the process. The pool replaces it.
    this.pool.on('error', (error) => this.logger.error('An idle database connection failed', error));
  }

  async rows<Row extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<Row[]> {
    // The statement has $1 where a value goes, so it says nothing about a person.
    const attributes = { 'db.system.name': 'postgresql', 'db.query.text': sql.replace(/\s+/g, ' ').trim() };
    return inChildSpan('query', attributes, async () => (await this.pool.query<Row>(sql, params)).rows);
  }

  transaction<Result>(work: (client: pg.PoolClient) => Promise<Result>): Promise<Result> {
    return inChildSpan('transaction', { 'db.system.name': 'postgresql' }, () => this.commitOrRollBack(work));
  }

  private async commitOrRollBack<Result>(work: (client: pg.PoolClient) => Promise<Result>): Promise<Result> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const result = await work(client);
      await client.query('commit');
      client.release();
      return result;
    } catch (error) {
      // When the rollback itself fails the connection is broken, so the pool must drop it.
      await client.query('rollback').then(
        () => client.release(),
        (rollbackError: Error) => client.release(rollbackError),
      );
      throw error;
    }
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }
}

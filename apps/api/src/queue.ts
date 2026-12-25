import { Injectable, Logger, type BeforeApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { SpanKind } from '@opentelemetry/api';
import { type Db as BossDatabase, type JobWithMetadata, PgBoss } from 'pg-boss';
import type { Queryable } from './db.ts';
import { jobSeconds } from './telemetry/metrics.ts';
import { continueTrace, inSpan, traceHeaders } from './telemetry/tracing.ts';

export const IMPORT_QUEUE = 'import';
export interface ImportJob {
  importId: string;
}

export const MAIL_QUEUE = 'mail';
/** No token is in here. The worker makes it, so a link is never stored in plain text. */
export type MailJob = { kind: 'invitation' | 'password-changed'; userId: string } | { kind: 'reset'; email: string };

// The heartbeat finds a worker that died. 10 seconds is the shortest that pg-boss allows.
const IMPORT_QUEUE_OPTIONS = {
  // One waiting or running job for each singletonKey, so sending a job twice is harmless.
  policy: 'exclusive',
  retryLimit: 5,
  retryDelay: 2,
  retryBackoff: true,
  heartbeatSeconds: 10,
  expireInSeconds: 30 * 60,
} as const;

/** The worker continues the trace of the request that sent the job. */
type Traced<Job> = Job & { trace: Record<string, string> };

const MAIL_QUEUE_OPTIONS = {
  policy: 'standard',
  retryLimit: 5,
  retryDelay: 10,
  retryBackoff: true,
  // A job can name the address that somebody typed, so it does not stay for long.
  deleteAfterSeconds: 60 * 60,
} as const;
const ONE_RESET_MAIL_SECONDS = 5 * 60;
const WORK_OPTIONS = { pollingIntervalSeconds: 1, includeMetadata: true } as const;

/** Never the text: a mail server quotes the address in it. */
function kindOfError(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  return 'code' in error && typeof error.code === 'string' ? error.code : error.name;
}

/** Lets pg-boss write inside a transaction of ours. Good for send() only, which is one statement. */
const inTransaction = (client: Queryable): BossDatabase => ({
  executeSql: async (sql, values) => ({ rows: (await client.query(sql, values)).rows }),
});

/** Creates the tables of pg-boss and the queue. Runs with the migrations, not when an app starts. */
export async function prepareQueue(): Promise<void> {
  const boss = new PgBoss({ max: 1, supervise: false, schedule: false });
  boss.on('error', (error) => console.error('The job queue reported an error', error));
  await boss.start();
  try {
    for (const [name, options] of Object.entries({
      [IMPORT_QUEUE]: IMPORT_QUEUE_OPTIONS,
      [MAIL_QUEUE]: MAIL_QUEUE_OPTIONS,
    })) {
      if (await boss.getQueue(name)) {
        const { policy: _, ...changeable } = options;
        await boss.updateQueue(name, changeable);
      } else {
        await boss.createQueue(name, options);
      }
    }
  } finally {
    await boss.stop({ graceful: false });
  }
}

/** The job queue. It lives in PostgreSQL, so a job can be saved in the transaction it belongs to. */
@Injectable()
export class JobQueue implements OnModuleInit, BeforeApplicationShutdown {
  // Its own connections, so a busy API cannot stop the heartbeat of a job.
  private readonly boss = new PgBoss({
    max: 2,
    migrate: false,
    createSchema: false,
    schedule: false,
    // Every process looks for jobs whose worker died. pg-boss lets one of them do it at a time.
    superviseIntervalSeconds: 5,
    monitorIntervalSeconds: 5,
  });

  private readonly logger = new Logger(JobQueue.name);

  constructor() {
    this.boss.on('error', (error) => this.logger.error('The job queue reported an error', error));
  }

  async onModuleInit() {
    await this.boss.start();
  }

  /** With a client, the job exists only when the transaction of that client commits. */
  async sendImport(importId: string, client?: Queryable): Promise<void> {
    const job: Traced<ImportJob> = { importId, trace: traceHeaders() };
    await this.boss.send(IMPORT_QUEUE, job, {
      singletonKey: importId,
      ...(client && { db: inTransaction(client) }),
    });
  }

  /** With oncePer, further jobs with the same value are dropped for five minutes, without a word. */
  async sendMail(job: MailJob, { client, oncePer }: { client?: Queryable; oncePer?: string } = {}): Promise<void> {
    await this.boss.send(MAIL_QUEUE, { ...job, trace: traceHeaders() }, {
      ...(oncePer && { singletonKey: oncePer, singletonSeconds: ONE_RESET_MAIL_SECONDS }),
      ...(client && { db: inTransaction(client) }),
    });
  }

  async workMails(handle: (job: MailJob) => Promise<void>): Promise<void> {
    await this.boss.work<Traced<MailJob>, void, typeof WORK_OPTIONS>(MAIL_QUEUE, WORK_OPTIONS, async ([job]) => {
      await this.observe(job!, () => handle(job!.data));
    });
  }

  async workImports(handle: (importId: string) => Promise<void>): Promise<void> {
    await this.boss.work<Traced<ImportJob>, void, typeof WORK_OPTIONS>(IMPORT_QUEUE, WORK_OPTIONS, async ([job]) => {
      await this.observe(job!, () => handle(job!.data.importId));
    });
  }

  private async observe(job: JobWithMetadata<Traced<object>>, work: () => Promise<void>): Promise<void> {
    const { name: queue, data, retryCount, retryLimit } = job;
    const start = performance.now();
    let outcome = 'failed';
    try {
      await continueTrace(data.trace, () => inSpan(`job ${queue}`, { kind: SpanKind.CONSUMER }, work));
      outcome = 'done';
    } catch (error) {
      if (retryCount >= retryLimit) {
        this.logger.error(`A job of the queue "${queue}" was given up: ${kindOfError(error)}`);
      }
      throw error;
    } finally {
      jobSeconds.observe({ queue, outcome }, (performance.now() - start) / 1000);
    }
  }

  // Earlier than onApplicationShutdown, where the database connections end.
  async beforeApplicationShutdown() {
    await this.boss.stop({ graceful: true, timeout: 20_000 });
  }
}

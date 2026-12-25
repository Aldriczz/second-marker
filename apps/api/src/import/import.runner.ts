import { Inject, Injectable, Logger } from '@nestjs/common';
import type pg from 'pg';
import { Db } from '../db.ts';
import { Storage } from '../files/storage.ts';
import { notify } from '../live/notify.ts';
import { JobQueue } from '../queue.ts';
import { readRows, rowProblem, type SubmissionRow } from './csv-rows.ts';

const STARTS_WITHOUT_PROGRESS = 5;

/** Does the work of one import. It runs in the worker, and never in the API. */
@Injectable()
export class ImportRunner {
  /** Rows for each transaction. See the measurements in README.md. */
  batchSize = 500;
  private readonly logger = new Logger('Import');

  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(JobQueue) private readonly queue: JobQueue,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  /** Safe to run twice, also at the same time, and safe to stop at any moment. */
  async run(importId: string): Promise<void> {
    const start = await this.start(importId);
    if (!start) return;
    let stored = start.rows;
    let batch: SubmissionRow[] = [];
    let position = 0;
    for await (const row of readRows(this.storage.readFile(start.fileId))) {
      position++;
      if (position <= stored) continue;
      batch.push(row);
      if (batch.length < this.batchSize) continue;
      if (!(await this.store(importId, stored, batch))) return;
      stored += batch.length;
      batch = [];
    }
    if (batch.length > 0) await this.store(importId, stored, batch);
  }

  /** Returns the file and how many rows are stored already, or null when there is nothing left to do. */
  private async start(importId: string): Promise<{ fileId: string; rows: number } | null> {
    const [row] = await this.db.rows<{ file_id: string; processed_rows: number; attempts: number }>(
      `update import set status = 'running', attempts = attempts + 1
       where id = $1 and status in ('queued', 'running') returning file_id, processed_rows, attempts`,
      [importId],
    );
    if (!row) return null;
    if (row.attempts <= STARTS_WITHOUT_PROGRESS) return { fileId: row.file_id, rows: row.processed_rows };
    this.logger.error(`Import ${importId} was given up after row ${row.processed_rows + 1}`);
    await this.end(
      importId,
      `The import stopped ${STARTS_WITHOUT_PROGRESS} times after row ${row.processed_rows + 1}. The rows before it are stored.`,
    );
    return null;
  }

  /**
   * Stores one batch and the new position in one transaction, so a crash can never leave one without
   * the other. Returns false when another worker has already stored this batch.
   */
  private store(importId: string, expected: number, batch: SubmissionRow[]): Promise<boolean> {
    return this.db.transaction(async (client) => {
      const { rows } = await client.query<{
        assignment_id: string;
        created_by: string;
        processed_rows: number;
        total_rows: number;
        status: string;
      }>(
        'select assignment_id, created_by, processed_rows, total_rows, status from import where id = $1 for update',
        [importId],
      );
      const current = rows[0];
      if (current?.status !== 'running' || current.processed_rows !== expected) return false;

      const problems = new Map(batch.map((row) => [row, rowProblem(row)]));
      const good = batch.filter((row) => problems.get(row) === null);
      const added = await this.addSubmissions(client, importId, current.assignment_id, good);
      const taken = good.filter((row) => !added.has(row));
      const fromThisFile = await this.addedByThisImport(client, importId, taken);
      const rejected = batch.filter((row) => !added.has(row));
      await client.query(
        `insert into import_rejection (import_id, row_number, reference, reason)
         select $1, * from unnest($2::int[], $3::text[], $4::text[])`,
        [
          importId,
          rejected.map((row) => row.row),
          // Only shown again, so it is cut, and cleaned of the character that cannot be stored.
          rejected.map((row) => row.reference.replaceAll('\0', '').slice(0, 80)),
          rejected.map(
            (row) =>
              problems.get(row) ??
              (fromThisFile.has(row.reference)
                ? 'reference appears earlier in this file'
                : 'reference is already in this assignment'),
          ),
        ],
      );

      const isLast = expected + batch.length === current.total_rows;
      await client.query(
        `update import
         set processed_rows = processed_rows + $2, added_rows = added_rows + $3, attempts = 0,
             status = case when $4 then 'finished' else status end,
             finished_at = case when $4 then now() end
         where id = $1`,
        [importId, batch.length, added.size, isLast],
      );
      if (isLast) await this.letGoOfFile(client, importId);
      await notify(client, [current.created_by], { type: 'assignment', id: current.assignment_id });
      return true;
    });
  }

  /** Adds the rows in one statement. Returns those that were new. */
  private async addSubmissions(
    client: pg.PoolClient,
    importId: string,
    assignmentId: string,
    rows: SubmissionRow[],
  ): Promise<Set<SubmissionRow>> {
    // Sorted, so that two imports into one assignment wait for each other and never in a circle.
    const { rows: inserted } = await client.query<{ reference: string }>(
      `insert into submission (assignment_id, import_id, reference, work)
       select $1, $2, reference, work
       from unnest($3::text[], $4::text[]) with ordinality as row (reference, work, position)
       order by reference, position
       on conflict (assignment_id, reference) do nothing returning reference`,
      [assignmentId, importId, rows.map((row) => row.reference), rows.map((row) => row.work)],
    );
    const isNew = new Set(inserted.map((row) => row.reference));
    // When a reference is twice in this batch, the first row was added. delete() is true only once.
    return new Set(rows.filter((row) => isNew.delete(row.reference)));
  }

  private async addedByThisImport(client: pg.PoolClient, importId: string, rows: SubmissionRow[]): Promise<Set<string>> {
    if (rows.length === 0) return new Set();
    const { rows: found } = await client.query<{ reference: string }>(
      'select reference from submission where import_id = $1 and reference = any($2)',
      [importId, rows.map((row) => row.reference)],
    );
    return new Set(found.map((row) => row.reference));
  }

  private end(importId: string, message: string): Promise<void> {
    return this.db.transaction(async (client) => {
      const { rows } = await client.query<{ assignment_id: string; created_by: string }>(
        `update import set status = 'failed', message = $2, finished_at = now()
         where id = $1 and status in ('queued', 'running') returning assignment_id, created_by`,
        [importId, message],
      );
      await this.letGoOfFile(client, importId);
      if (rows[0]) await notify(client, [rows[0].created_by], { type: 'assignment', id: rows[0].assignment_id });
    });
  }

  /** FilesService.sweep() deletes it a little later. */
  private async letGoOfFile(client: pg.PoolClient, importId: string): Promise<void> {
    await client.query(
      `update stored_file set state = 'unused' where id = (select file_id from import where id = $1)`,
      [importId],
    );
  }

  /**
   * Finds imports that nothing is working on: the job was lost, or it used up its retries. The queue
   * allows one job for each import, so a job for a healthy import is refused there.
   */
  async sweep(): Promise<void> {
    const unfinished = await this.db.rows<{ id: string }>(
      `select id from import where status in ('queued', 'running')`,
    );
    for (const { id } of unfinished) await this.queue.sendImport(id);
  }
}

import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportRunner } from '../src/import/import.runner.ts';
import { MAX_ROWS } from '../src/import/csv-rows.ts';
import { JobQueue } from '../src/queue.ts';
import { Storage } from '../src/files/storage.ts';
import { sendFile, TestApi, type TestUser } from './helpers.ts';

// The only file that starts a worker. The files run side by side on one database, and a worker takes
// every import that it finds.
let api: TestApi;
let runner: ImportRunner;
let coordinator: TestUser;
let assignmentId: string;
let worker: ChildProcess | null = null;

beforeAll(async () => {
  api = await TestApi.start();
});
afterAll(() => api.stop());

beforeEach(async () => {
  runner = new ImportRunner(api.db, api.app.get(JobQueue), api.app.get(Storage));
  coordinator = await api.user('coordinator');
  assignmentId = (await api.submission(coordinator)).assignment.id; // It already has S-001.
});
afterEach(async () => {
  worker?.kill('SIGKILL');
  worker = null;
  // Nothing of one test may be waiting when the next one starts a worker.
  await api.db.rows(`update import set status = 'failed' where status not in ('finished', 'failed')`);
  await api.db.rows(`delete from pgboss.job where name = 'import'`);
});

const file = (rows: number, start = 1) =>
  `reference,work\n${Array.from({ length: rows }, (_, n) => `C-${String(n + start).padStart(5, '0')},Answer ${n + start}\n`).join('')}`;

/** The three steps of a browser: ask for an address, send the file there, and say that it is there. */
async function upload(body: string | Buffer) {
  const size = Buffer.byteLength(body);
  const started = await api
    .post(`/api/assignments/${assignmentId}/import-uploads`, coordinator, { name: 'answers.csv', size })
    .expect(201);
  await sendFile(started.body, body);
  return api.post(`/api/assignments/${assignmentId}/imports`, coordinator, { uploadId: started.body.id });
}

const fileState = async (importId: string) =>
  (
    await api.db.rows<{ state: string }>(
      'select f.state from stored_file f join import i on i.file_id = f.id where i.id = $1',
      [importId],
    )
  )[0]!.state;

async function uploaded(body: string): Promise<string> {
  const response = await upload(body);
  expect(response.status, response.text).toBe(202);
  return response.body.id;
}

const stored = async () =>
  (
    await api.db.rows<{ reference: string }>(
      'select reference from submission where assignment_id = $1 and import_id is not null order by reference',
      [assignmentId],
    )
  ).map((row) => row.reference);

const view = async () => (await api.get(`/api/assignments/${assignmentId}/imports`, coordinator).expect(200)).body;

async function until(condition: () => Promise<boolean>, seconds = 60) {
  const end = Date.now() + seconds * 1000;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error(`Not true after ${seconds} seconds`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** The same program that runs in production, as its own process. */
function startWorker() {
  worker = spawn(process.execPath, ['dist/worker.js'], { cwd: `${import.meta.dirname}/..`, stdio: 'ignore' });
  return worker;
}

describe('uploading a file', () => {
  it('counts the rows, saves the job with the import, and adds nothing yet', async () => {
    const id = await uploaded(file(1200));
    expect((await view()).imports).toMatchObject([
      { id, fileName: 'answers.csv', status: 'queued', totalRows: 1200, processedRows: 0 },
    ]);
    const jobs = await api.db.rows('select data from pgboss.job where singleton_key = $1', [id]);
    expect(jobs).toMatchObject([{ data: { importId: id } }]);
    expect(await stored()).toEqual([]);
  });

  it('refuses a file that cannot be read, and leaves nothing behind', async () => {
    const refusal = async (body: string) => {
      const response = await upload(body);
      expect(response.status).toBe(422);
      return response.body.message;
    };
    expect(await refusal('name,answer\nA,B\n')).toMatch(/first line/);
    expect(await refusal('reference,work\n')).toMatch(/no rows/);
    expect(await refusal('reference,work\nS-9,"open\n')).toMatch(/quote/);
    expect(await refusal(`reference,work\n${'S,x\n'.repeat(MAX_ROWS + 1)}`)).toMatch(/more than 20,000 rows/);
    expect((await view()).imports).toEqual([]);
    // The sweep takes them away when their signed addresses have expired.
    const states = await api.db.rows('select distinct state from stored_file where assignment_id = $1', [assignmentId]);
    expect(states).toEqual([{ state: 'uploading' }]);
  });
});

describe('importing', () => {
  it('adds every good row, and gives a row number and a reason for the others', async () => {
    runner.batchSize = 3;
    const id = await uploaded(
      `reference,work\nN-1,One\nN-2,Two\nS-001,Already there\nN-1,Again in another batch\n,No reference\nN-4,\nN-5,Five\nN-5,Twice in one batch\n"${'R'.repeat(41)}",Long\n`,
    );
    await runner.run(id);
    expect(await stored()).toEqual(['N-1', 'N-2', 'N-5']);
    const { imports, rejections } = await view();
    expect(imports).toMatchObject([
      { status: 'finished', totalRows: 9, processedRows: 9, addedRows: 3, rejectedRows: 6 },
    ]);
    expect(rejections).toEqual([
      { row: 4, reference: 'S-001', reason: 'reference is already in this assignment' },
      { row: 5, reference: 'N-1', reason: 'reference appears earlier in this file' },
      { row: 6, reference: '', reason: 'reference is required' },
      { row: 7, reference: 'N-4', reason: 'work is required' },
      { row: 9, reference: 'N-5', reason: 'reference appears earlier in this file' },
      { row: 10, reference: 'R'.repeat(41), reason: 'reference is longer than 40 characters' },
    ]);
    expect(await fileState(id)).toBe('unused');
  });

  it('lets a spreadsheet open the rejected rows without running them', async () => {
    const id = await uploaded('reference,work\n"=HYPERLINK(""http://example.com"")",\n@SUM(A1),\n+1,\n-1,\n');
    await runner.run(id);
    const csv = await api.get(`/api/assignments/${assignmentId}/imports/${id}/rejected.csv`, coordinator).expect(200);
    expect(csv.headers['content-disposition']).toContain('attachment');
    const cells = csv.text.trim().split('\r\n').slice(1).map((line) => line.replace(/^"\d+",/, ''));
    expect(cells).toHaveLength(4);
    for (const cell of cells) expect(cell).toMatch(/^"'[=@+-]/);
  });

  it('does not show the rejected rows to another coordinator, or under another assignment', async () => {
    const id = await uploaded('reference,work\nS-001,Again\n');
    await runner.run(id);
    const other = await api.user('coordinator');
    await api.get(`/api/assignments/${assignmentId}/imports/${id}/rejected.csv`, other).expect(404);
    const theirs = (await api.submission(other)).assignment.id;
    const response = await api.get(`/api/assignments/${theirs}/imports/${id}/rejected.csv`, other).expect(200);
    expect(response.text).toBe('\uFEFF"row","reference","reason"\r\n');
  });

  it('the same file twice adds nothing the second time', async () => {
    await runner.run(await uploaded(file(700)));
    const second = await uploaded(file(700));
    await runner.run(second);
    expect(await stored()).toHaveLength(700);
    expect((await view()).imports[0]).toMatchObject({ id: second, status: 'finished', addedRows: 0, rejectedRows: 700 });
  });
});

describe('when things go wrong', () => {
  it('a job that runs twice, one after the other, changes nothing', async () => {
    const id = await uploaded(file(700));
    await runner.run(id);
    const before = await view();
    await runner.run(id);
    expect(await view()).toEqual(before);
  });

  it('a job that runs three times at once adds each row once and rejects none', async () => {
    runner.batchSize = 50;
    const id = await uploaded(file(1000));
    await Promise.all([runner.run(id), runner.run(id), runner.run(id)]);
    // Two of them stopped as soon as they saw that they were behind. The last one always finishes.
    expect(await stored()).toHaveLength(1000);
    expect((await view()).imports[0]).toMatchObject({ status: 'finished', addedRows: 1000, rejectedRows: 0 });
  });

  it('a worker that is killed inside a batch loses nothing, and the next one finishes the import', async () => {
    await uploaded(file(3000));
    // Another transaction holds the reference of row 1,700. The worker stops there, in its fourth batch.
    const blocker = await api.db.pool.connect();
    await blocker.query('begin');
    await blocker.query(`insert into submission (assignment_id, reference, work) values ($1, 'C-01700', 'x')`, [assignmentId]);
    try {
      const first = startWorker();
      await until(async () => {
        const [row] = await api.db.rows<{ blocked: number }>(
          `select count(*)::int as blocked from pg_stat_activity
           where datname = current_database() and query like 'insert into submission%' and cardinality(pg_blocking_pids(pid)) > 0`,
        );
        return row!.blocked === 1;
      });
      first.kill('SIGKILL');
      await once(first, 'exit');
    } finally {
      await blocker.query('rollback');
      blocker.release();
    }
    expect((await view()).imports[0]).toMatchObject({ status: 'running', processedRows: 1500, addedRows: 1500 });
    expect(await stored()).toHaveLength(1500);

    // Nothing tells the new worker about the old one. It learns of the job when the heartbeat stays away.
    startWorker();
    await until(async () => (await view()).imports[0].status === 'finished');
    expect((await view()).imports[0]).toMatchObject({ addedRows: 3000, rejectedRows: 0 });
    const references = await stored();
    expect(references).toHaveLength(3000);
    expect(new Set(references).size).toBe(3000);
  }, 90_000);

  it('an import whose job is lost is found and finished', async () => {
    const id = await uploaded(file(10));
    await api.db.rows('delete from pgboss.job where singleton_key = $1', [id]);
    startWorker(); // It sweeps when it starts, and then every 30 seconds.
    await until(async () => (await view()).imports[0].status === 'finished');
    expect(await stored()).toHaveLength(10);
  });

  it('the sweep does not add a second job for a healthy import', async () => {
    const id = await uploaded(file(10));
    await runner.sweep();
    await runner.sweep();
    expect(await api.db.rows('select 1 from pgboss.job where singleton_key = $1', [id])).toHaveLength(1);
  });

  it('an import that never gets further is given up, logged, and says where it stopped', async () => {
    const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const id = await uploaded(file(10));
    await api.db.rows('update import set attempts = 5, processed_rows = 4, added_rows = 4 where id = $1', [id]);
    await runner.run(id);
    const [failed] = (await view()).imports;
    expect(failed).toMatchObject({ status: 'failed', message: expect.stringMatching(/after row 5/) });
    expect(await fileState(id)).toBe('unused');
    expect(errors.mock.calls).toEqual([[`Import ${id} was given up after row 5`]]);
    errors.mockRestore();
  });

  it('when the transaction fails after the job was sent, neither the import nor the job exists', async () => {
    const queue = api.app.get(JobQueue);
    const original = queue.sendImport.bind(queue);
    let sent = '';
    queue.sendImport = async (id, client) => {
      await original(id, client);
      sent = id;
      throw new Error('The connection broke here');
    };
    try {
      expect((await upload(file(5))).status).toBe(500);
    } finally {
      queue.sendImport = original;
    }
    expect(sent).not.toBe('');
    expect((await view()).imports).toEqual([]);
    expect(await api.db.rows('select 1 from pgboss.job where singleton_key = $1', [sent])).toEqual([]);
  });
});

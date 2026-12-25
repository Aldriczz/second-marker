// npm run measure: starts everything on an invented assignment of 5,000 submissions and times the main
// requests one after the other. The first requests are thrown away, because they warm up the server.
// Then it imports files with 5,000 rows. Close other programs first, and run it twice.
import { type ChildProcess, spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import pg from 'pg';
import { startAnalysisService } from './analysis-service.ts';
import { startEmbeddedPostgres, useAppUser } from './embedded-postgres.ts';
import { loadLarge } from './load-large.ts';
import { startStorage } from './storage.ts';
import { toCsv } from '../apps/api/src/csv.ts';
import type { AllocationPreview, ImportView, Upload } from '../apps/api/src/contract.ts';
import type { Db } from '../apps/api/src/db.ts';
import type { Storage } from '../apps/api/src/files/storage.ts';
import type { ImportRunner } from '../apps/api/src/import/import.runner.ts';

const root = `${import.meta.dirname}/..`;
const WARM_UP = 5;
const RUNS = 30;
const API_PORT = '3131';
const WEB_PORT = '3130';
const ANALYSIS_PORT = '3132';
const STORAGE_PORT = '3133';
const api = `http://127.0.0.1:${API_PORT}/api`;
const web = `http://localhost:${WEB_PORT}`;
const IMPORT_ROWS = 5000;
const IMPORT_RUNS = 5;

const percentile = (sorted: number[], share: number) =>
  sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)]!;

function summary(times: number[]) {
  const sorted = times.toSorted((a, b) => a - b);
  const round = (value: number) => Math.round(value * 10) / 10;
  return { 'median ms': round(percentile(sorted, 0.5)), 'p95 ms': round(percentile(sorted, 0.95)) };
}

async function time(url: string, cookie: string) {
  const times: number[] = [];
  let bytes = 0;
  for (let run = 0; run < WARM_UP + RUNS; run++) {
    const start = performance.now();
    const response = await fetch(url, { headers: { cookie } });
    bytes = (await response.arrayBuffer()).byteLength;
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    if (run >= WARM_UP) times.push(performance.now() - start);
  }
  return { ...summary(times), KB: Math.round(bytes / 1024) };
}

const importFile = toCsv([
  ['reference', 'work'],
  ...Array.from({ length: IMPORT_ROWS }, (_, n) => [`I-${n}`, 'An invented answer about tables and keys. '.repeat(48)]),
]);

async function addAssignment(cookie: string): Promise<string> {
  const created = await fetch(`${api}/assignments`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      course: 'Load',
      title: 'Measured',
      tolerance: 5,
      lineTolerance: 50,
      rubric: [{ title: 'Line', guidance: '', maxPoints: 100 }],
    }),
  });
  return ((await created.json()) as { id: string }).id;
}

/** Uploads the file into a new assignment, the way a browser does it. */
async function upload(cookie: string): Promise<{ id: string; assignmentId: string }> {
  const assignmentId = await addAssignment(cookie);
  const post = (path: string, body: object) =>
    fetch(`${web}/api/assignments/${assignmentId}/${path}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const started = await post('import-uploads', { name: 'load.csv', size: Buffer.byteLength(importFile) });
  const { id, url, contentType } = (await started.json()) as Upload;
  await fetch(url, { method: 'PUT', headers: { 'content-type': contentType }, body: importFile });
  const response = await post('imports', { uploadId: id });
  if (response.status !== 202) throw new Error(`The upload answered ${response.status}: ${await response.text()}`);
  return { id: ((await response.json()) as { id: string }).id, assignmentId };
}

/** Only the work of the worker, with different batch sizes. No worker may run at the same time. */
async function timeBatches(cookie: string) {
  const load = (path: string) => import(new URL(`../apps/api/dist/${path}`, import.meta.url).href) as Promise<unknown>;
  const { Db: Database } = (await load('db.js')) as { Db: typeof Db };
  const { ImportRunner: Runner } = (await load('import/import.runner.js')) as { ImportRunner: typeof ImportRunner };
  const { Storage: Files } = (await load('files/storage.js')) as { Storage: typeof Storage };
  const db = new Database();
  const results: Record<string, unknown> = {};
  for (const size of [1, 50, 500, 2500]) {
    const times: number[] = [];
    for (let run = 0; run <= IMPORT_RUNS; run++) {
      const { id } = await upload(cookie);
      // run() does not use the queue.
      const runner = new Runner(db, null as never, new Files());
      runner.batchSize = size;
      const start = performance.now();
      await runner.run(id);
      if (run > 0) times.push(performance.now() - start);
    }
    results[`Worker: ${IMPORT_ROWS} rows, ${size} in each transaction`] = summary(times);
  }
  await db.pool.end();
  return results;
}

/** From the first byte of the upload until the import says that it is finished. */
async function timeImports(cookie: string) {
  const [uploads, totals]: [number[], number[]] = [[], []];
  for (let run = 0; run <= IMPORT_RUNS; run++) {
    const start = performance.now();
    const { assignmentId } = await upload(cookie);
    const uploaded = performance.now() - start;
    for (;;) {
      const response = await fetch(`${api}/assignments/${assignmentId}/imports`, { headers: { cookie } });
      const [entry] = ((await response.json()) as ImportView).imports;
      if (entry?.status === 'finished' && entry.addedRows === IMPORT_ROWS) break;
      if (entry?.status === 'failed') throw new Error(entry.message ?? 'The import failed.');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (run === 0) continue;
    uploads.push(uploaded);
    totals.push(performance.now() - start);
  }
  return {
    [`Import: upload of ${Math.round(importFile.length / 2 ** 20)} MB`]: summary(uploads),
    'Import: upload until finished': summary(totals),
  };
}

/** Plans and stores a whole assignment, and asks the API for its health all the time. */
async function timeAllocation(cookie: string, submissions: number, markers: number) {
  const db = new pg.Client();
  await db.connect();
  const added = await db.query<{ id: string }>(
    `insert into app_user (email, name, role, password_hash)
     select 'plan-' || gen_random_uuid() || '@example.com', 'Marker', 'marker', '' from generate_series(1, $1::int) returning id`,
    [markers],
  );
  const markerIds = added.rows.map((row) => row.id);
  const [plans, confirmations, waits]: [number[], number[], number[]] = [[], [], []];
  for (let run = 0; run < IMPORT_RUNS; run++) {
    const id = await addAssignment(cookie);
    await db.query(
      `insert into submission (assignment_id, reference, work) select $1, 'P-' || n, 'x' from generate_series(1, $2::int) n`,
      [id, submissions],
    );
    const post = (path: string, body: object) =>
      fetch(`${api}/assignments/${id}/allocation${path}`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    let isDone = false;
    const health = (async () => {
      while (!isDone) {
        const start = performance.now();
        await (await fetch(`${api}/health`)).arrayBuffer();
        waits.push(performance.now() - start);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    })();
    const start = performance.now();
    const { seed, hash } = (await (await post('/preview', { markerIds })).json()) as AllocationPreview;
    const planned = performance.now();
    const stored = await post('', { markerIds, seed, hash });
    if (stored.status !== 204) throw new Error(`The allocation answered ${stored.status}`);
    plans.push(planned - start);
    confirmations.push(performance.now() - planned);
    isDone = true;
    await health;
  }
  await db.end();
  const name = `${submissions} submissions, ${markers} markers`;
  return {
    [`Allocation, plan: ${name}`]: summary(plans),
    [`Allocation, store: ${name}`]: summary(confirmations),
    [`Longest wait of another request: ${name}`]: { 'median ms': Math.round(Math.max(...waits)) },
  };
}

async function answers(url: string): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt++) {
    if ((await fetch(url).catch(() => null))?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${url} did not answer in 30 seconds.`);
}

const database = await startEmbeddedPostgres();
const apps: ChildProcess[] = [];
try {
  const migration = spawn(process.execPath, ['apps/api/dist/migrate.js'], { cwd: root, stdio: 'inherit' });
  await new Promise<void>((resolve, reject) =>
    migration.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Migration ended with ${code}`)))),
  );
  const data = await loadLarge();
  apps.push(await startStorage(STORAGE_PORT));
  // The API is measured with the rights that it has in production.
  useAppUser();
  const env = { ...process.env, API_PORT, API_HOST: '127.0.0.1', API_URL: `http://127.0.0.1:${API_PORT}`, ANALYSIS_URL: `http://127.0.0.1:${ANALYSIS_PORT}`, COOKIE_SECURE: 'false' };
  const start = (script: string, args: string[], cwd: string) =>
    apps.push(spawn(process.execPath, [script, ...args], { cwd, env, stdio: 'inherit' }));
  start('apps/api/dist/main.js', [], root);
  start('../../node_modules/next/dist/bin/next', ['start', '-H', 'localhost', '-p', WEB_PORT], `${root}/apps/web`);
  const analysis = startAnalysisService(ANALYSIS_PORT);
  if (analysis) apps.push(analysis);
  await answers(`${api}/health`);
  await answers(`${web}/login`);

  if (analysis) await answers(`http://127.0.0.1:${ANALYSIS_PORT}/health`);

  const requests: [name: string, url: string, cookie: string][] = [
    ['API: list of assignments', `${api}/assignments`, data.coordinatorCookie],
    ['API: dashboard', `${api}/assignments/${data.assignmentId}`, data.coordinatorCookie],
    ['Page: dashboard', `${web}/assignments/${data.assignmentId}`, data.coordinatorCookie],
    ['API: final marks as CSV', `${api}/assignments/${data.assignmentId}/final-marks.csv`, data.coordinatorCookie],
    ['API: compare two marks', `${api}/submissions/${data.finalSubmission}/comparison`, data.coordinatorCookie],
    ['API: queue of a marker', `${api}/queue`, data.markerCookie],
    ['Page: queue of a marker', `${web}/queue`, data.markerCookie],
    ['API: marking sheet', `${api}/submissions/${data.openForMarker}/mark`, data.markerCookie],
    ['API: search in the submissions', `${api}/assignments/${data.assignmentId}?search=49&page=2`, data.coordinatorCookie],
  ];
  if (analysis) {
    requests.push(['API: marker analysis', `${api}/assignments/${data.assignmentId}/analysis`, data.coordinatorCookie]);
    requests.push(['Page: marker analysis', `${web}/assignments/${data.assignmentId}/analysis`, data.coordinatorCookie]);
  }
  const results: Record<string, unknown> = {};
  for (const [name, url, cookie] of requests) results[name] = await time(url, cookie);
  Object.assign(results, await timeAllocation(data.coordinatorCookie, 5000, 20));
  Object.assign(results, await timeAllocation(data.coordinatorCookie, 20_000, 60));
  Object.assign(results, await timeBatches(data.coordinatorCookie));
  start('apps/api/dist/worker.js', [], root);
  Object.assign(results, await timeImports(data.coordinatorCookie));
  console.log(`${cpus()[0]!.model.trim()}, ${Math.round(totalmem() / 2 ** 30)} GB, Node ${process.version}, ${RUNS} runs for each request, ${IMPORT_RUNS} for each import`);
  console.table(results);
  if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(results, null, 2));
} finally {
  for (const app of apps) app.kill();
  await database.stop();
}
process.exit(0);

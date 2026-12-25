// npm run demo: a temporary database, invented data, the web app, the API, the worker and the marker
// analysis. Ctrl+C stops all of them and removes the database.
import { type ChildProcess, spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startAnalysisService } from './analysis-service.ts';
import { startEmbeddedPostgres, useAppUser } from './embedded-postgres.ts';
import { startStorage } from './storage.ts';

const root = `${import.meta.dirname}/..`;
const webPort = process.env.WEB_PORT ?? '3100';
const apiPort = process.env.API_PORT ?? '3101';
const analysisPort = process.env.ANALYSIS_PORT ?? '3102';
// For Prometheus: http://127.0.0.1:3104/metrics
const metricsPorts = [process.env.API_METRICS_PORT ?? '3104', process.env.WORKER_METRICS_PORT ?? '3105'];
const storagePort = process.env.STORAGE_PORT ?? '3103';
// The demo sends no mail. Each one becomes a text file in this folder.
const outbox = resolve(root, 'outbox');
const env = () => ({
  ...process.env,
  API_PORT: apiPort,
  // Only this computer can reach the demo, because everyone knows its passwords.
  API_HOST: '127.0.0.1',
  API_URL: `http://127.0.0.1:${apiPort}`,
  ANALYSIS_URL: `http://127.0.0.1:${analysisPort}`,
  COOKIE_SECURE: 'false',
  DEMO: 'true',
  API_DOCS: 'true',
  APP_URL: `http://localhost:${webPort}`,
  MAIL_OUTBOX: outbox,
});

function run(script: string, args: string[] = [], cwd = root, more: NodeJS.ProcessEnv = {}): ChildProcess {
  return spawn(process.execPath, [script, ...args], { cwd, env: { ...env(), ...more }, stdio: 'inherit' });
}

function finished(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Exit code ${code}`))));
  });
}

async function answers(url: string): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt++) {
    const response = await fetch(url).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${url} did not answer in 30 seconds.`);
}

console.log('Starting a temporary PostgreSQL server');
const database = await startEmbeddedPostgres();
await rm(outbox, { recursive: true, force: true });
const apps: ChildProcess[] = [];
let isStopping = false;

function stopApps() {
  isStopping = true;
  for (const app of apps) app.kill();
}

// The exit hook in embedded-postgres.ts stops the database and then ends this process.
process.on('SIGINT', stopApps);
process.on('SIGTERM', stopApps);

async function giveUp(): Promise<void> {
  // The apps also end after Ctrl+C. The exit hook is at work then, and must not be cut short.
  if (isStopping) return;
  stopApps();
  await database.stop();
  process.exit(1);
}

/** The demo ends when one of them ends, so that nobody looks at half of it without knowing. */
function keep(app: ChildProcess) {
  apps.push(app);
  app.once('exit', () => void giveUp());
}

try {
  keep(await startStorage(storagePort));
  await finished(run('apps/api/dist/migrate.js'));
  await finished(run('apps/api/dist/seed.js'));
  // From here on with the few rights that the apps have in production.
  useAppUser();
  const analysis = startAnalysisService(analysisPort);
  if (analysis) keep(analysis);
  keep(run('apps/api/dist/main.js', [], root, { METRICS_PORT: metricsPorts[0] }));
  keep(run('apps/api/dist/worker.js', [], root, { METRICS_PORT: metricsPorts[1] }));
  await answers(`http://127.0.0.1:${apiPort}/api/health`);
  if (analysis) await answers(`http://127.0.0.1:${analysisPort}/health`);
  // Last, so that everything works as soon as a page opens.
  keep(run('../../node_modules/next/dist/bin/next', ['start', '-H', 'localhost', '-p', webPort], `${root}/apps/web`));
  await answers(`http://localhost:${webPort}/login`);
  console.log(`\nSecond Marker is ready on http://localhost:${webPort}. Press Ctrl+C to stop.\n`);
} catch (error) {
  if (!isStopping) console.error(error);
  await giveUp();
}

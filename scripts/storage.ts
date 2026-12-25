import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';

const directory = `${import.meta.dirname}/storage`;
const python = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
const BUCKET = 'second-marker';
const REGION = 'us-east-1';

/**
 * Starts an imitation of S3 (moto) that keeps its files in memory, makes the bucket, and points the
 * storage variables at it. It does not check signatures, so it proves nothing about them.
 */
export async function startStorage(port: string): Promise<ChildProcess> {
  const install = spawnSync('uv', ['sync', '--frozen', '--quiet'], {
    cwd: directory,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (install.status !== 0) throw new Error('The file storage needs uv: https://docs.astral.sh/uv');
  const server = spawn(`${directory}/${python}`, ['-m', 'moto.server', '-H', '127.0.0.1', '-p', port], {
    cwd: directory,
    stdio: 'ignore',
  });
  const endpoint = `http://127.0.0.1:${port}`;
  // These replace a real account that this computer may be signed in to.
  Object.assign(process.env, {
    AWS_ACCESS_KEY_ID: 'local',
    AWS_SECRET_ACCESS_KEY: 'local',
    AWS_SESSION_TOKEN: '',
    AWS_REGION: REGION,
    S3_BUCKET: BUCKET,
    S3_ENDPOINT: endpoint,
    STORAGE_ORIGIN: endpoint,
  });
  try {
    await answers(endpoint, server);
    const client = new S3Client({ endpoint, forcePathStyle: true });
    await client.send(new CreateBucketCommand({ Bucket: BUCKET }));
  } catch (error) {
    server.kill();
    throw error;
  }
  return server;
}

async function answers(url: string, server: ChildProcess): Promise<void> {
  for (let attempt = 0; attempt < 240 && server.exitCode === null; attempt++) {
    if ((await fetch(url).catch(() => null))?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 125));
  }
  throw new Error('The file storage did not start.');
}

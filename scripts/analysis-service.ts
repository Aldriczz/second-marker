import { type ChildProcess, spawn, spawnSync } from 'node:child_process';

const directory = `${import.meta.dirname}/../apps/analysis`;
const python = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';

/**
 * Installs the Python packages into apps/analysis/.venv, and starts the service. Returns null without
 * uv. The web app then says that the analysis does not answer, and everything else works.
 */
export function startAnalysisService(port: string): ChildProcess | null {
  // --inexact keeps the packages for the tests, when they are there.
  const install = spawnSync('uv', ['sync', '--frozen', '--no-dev', '--inexact', '--quiet'], {
    cwd: directory,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (install.status !== 0) {
    console.warn('\nThe marker analysis is not running. It needs uv: https://docs.astral.sh/uv\n');
    return null;
  }
  // Not "uv run", because stopping uv on Windows would leave the Python process behind.
  return spawn(
    `${directory}/${python}`,
    ['-m', 'uvicorn', 'service:app', '--host', '127.0.0.1', '--port', port, '--log-level', 'warning'],
    { cwd: directory, stdio: 'inherit' },
  );
}

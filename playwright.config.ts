import { defineConfig, devices } from '@playwright/test';

// Its own ports, so a demo that is already running is left alone.
const WEB_PORT = '3120';
const API_PORT = '3121';
const ANALYSIS_PORT = '3122';
const STORAGE_PORT = '3123';
const API_METRICS_PORT = '3124';
const WORKER_METRICS_PORT = '3125';
// e2e/telemetry.spec.ts listens here. Before and after it, the traces go nowhere.
export const COLLECTOR_PORT = 3126;

export default defineConfig({
  testDir: 'e2e',
  // The tests share one database and each file changes it, so they run one after the other.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } } }],
  webServer: {
    command: 'npm run demo',
    url: `http://localhost:${WEB_PORT}/login`,
    env: {
      WEB_PORT,
      API_PORT,
      ANALYSIS_PORT,
      STORAGE_PORT,
      API_METRICS_PORT,
      WORKER_METRICS_PORT,
      OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${COLLECTOR_PORT}`,
    },
    // The command builds everything first, which takes longer on a small runner.
    timeout: 300_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  },
});
